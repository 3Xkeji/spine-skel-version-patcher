'use strict';

const test = require('node:test');
const assert = require('node:assert');

const {
  classify,
  detectFormat,
  encodeSpineString,
  inspectSkel,
  patchSkelBuffer,
  readSpineString,
  readVarint,
  scanJsonStringSpans,
  writeVarint,
} = require('../src/patch');
const { buildBinarySkel, buildJsonSkel } = require('./helpers');

test('变长整数：写入与读取互为逆运算', () => {
  [0, 1, 2, 126, 127, 128, 129, 300, 16383, 16384, 100000].forEach((value) => {
    const buf = writeVarint(value);
    const back = readVarint(buf, 0);
    assert.strictEqual(back.value, value, 'value ' + value);
    assert.strictEqual(back.size, buf.length, 'size ' + value);
  });
});

test('变长整数：127 是单字节上界，128 需要两字节', () => {
  assert.strictEqual(writeVarint(127).length, 1);
  assert.strictEqual(writeVarint(128).length, 2);
});

test('Spine 字符串：长度前缀是字节数 +1', () => {
  const encoded = encodeSpineString('3.8.75');
  assert.strictEqual(encoded[0], 7, '长度前缀应为 7');
  assert.strictEqual(encoded.length, 7);
  assert.strictEqual(encoded.subarray(1).toString('utf8'), '3.8.75');
});

test('Spine 字符串：null 与空串的编码约定', () => {
  assert.deepStrictEqual([...encodeSpineString(null)], [0]);
  assert.deepStrictEqual([...encodeSpineString('')], [1]);
  const buf = Buffer.from([0, 1]);
  assert.strictEqual(readSpineString(buf, 0).text, null);
  const second = readSpineString(buf, 1);
  assert.strictEqual(second.text, '');
  assert.strictEqual(second.next, 2);
});

test('Spine 字符串：中文按 UTF-8 字节数计长', () => {
  const encoded = encodeSpineString('骨骼');
  // 6 字节 + 1
  assert.strictEqual(encoded[0], 7);
  const back = readSpineString(encoded, 0);
  assert.strictEqual(back.text, '骨骼');
  assert.strictEqual(back.next, encoded.length);
});

test('格式识别：二进制与 JSON（含 BOM、空白）', () => {
  assert.strictEqual(detectFormat(buildBinarySkel('hash', '3.8.75', [1, 2, 3])), 'binary');
  assert.strictEqual(detectFormat(Buffer.from('  {"skeleton":{}}', 'utf8')), 'json');
  assert.strictEqual(detectFormat(Buffer.from('\uFEFF{"skeleton":{}}', 'utf8')), 'json');
  assert.strictEqual(detectFormat(Buffer.from([0x0a, 0x09, 0x7b, 0x7d])), 'json');
});

test('二进制骨骼：读取 hash 与版本', () => {
  const buffer = buildBinarySkel('d41d8cd9', '3.8.75', [0x00, 0x01, 0xff]);
  const info = inspectSkel(buffer);
  assert.strictEqual(info.format, 'binary');
  assert.strictEqual(info.hash, 'd41d8cd9');
  assert.strictEqual(info.version, '3.8.75');
  assert.strictEqual(info.error, null);
});

test('二进制骨骼：3.8.75 → 3.8.96 只替换版本字节', () => {
  const payload = Buffer.from([0x00, 0x7f, 0xff, 0x80, 0x2a]);
  const original = buildBinarySkel('hash1234', '3.8.75', payload);
  const result = patchSkelBuffer(original, { targetVersion: '3.8.96', sourceVersions: ['3.8.75'] });

  assert.strictEqual(result.changed, true);
  assert.strictEqual(result.oldVersion, '3.8.75');
  assert.strictEqual(result.newVersion, '3.8.96');
  assert.strictEqual(result.hash, 'hash1234');
  assert.strictEqual(result.buffer.length, original.length, '等长替换不应改变文件长度');

  const info = inspectSkel(result.buffer);
  assert.strictEqual(info.version, '3.8.96');
  assert.strictEqual(info.hash, 'hash1234');

  // 版本之后的数据必须完全一致
  const payloadOffset = original.length - payload.length;
  assert.ok(result.buffer.subarray(payloadOffset).equals(payload));
});

test('二进制骨骼：目标版本更长时整体后移且数据不丢', () => {
  const payload = Buffer.from([9, 8, 7, 6]);
  const original = buildBinarySkel('h', '3.8.75', payload);
  const result = patchSkelBuffer(original, { targetVersion: '3.8.100', sourceVersions: ['3.8.75'] });

  assert.strictEqual(result.changed, true);
  assert.strictEqual(result.buffer.length, original.length + 1);
  const info = inspectSkel(result.buffer);
  assert.strictEqual(info.version, '3.8.100');
  assert.ok(result.buffer.subarray(result.buffer.length - payload.length).equals(payload));
});

test('二进制骨骼：超长版本串触发多字节长度前缀', () => {
  const longVersion = '9' + 'x'.repeat(200);
  const payload = Buffer.from([0xde, 0xad]);
  const original = buildBinarySkel('h', '3.8.75', payload);
  const result = patchSkelBuffer(original, { targetVersion: longVersion, sourceVersions: ['3.8.75'] });

  assert.strictEqual(result.changed, true);
  assert.strictEqual(inspectSkel(result.buffer).version, longVersion);
  // 201 字节 → 前缀 202，需要 2 字节；原来 1 字节，所以净增 202-201=... 计算偏移
  const tail = result.buffer.subarray(result.buffer.length - payload.length);
  assert.ok(tail.equals(payload));
});

test('已是目标版本：不修改文件', () => {
  const original = buildBinarySkel('h', '3.8.96', [1]);
  const result = patchSkelBuffer(original, { targetVersion: '3.8.96', sourceVersions: ['3.8.75'] });
  assert.strictEqual(result.changed, false);
  assert.strictEqual(result.status, 'already');
  assert.strictEqual(result.buffer, null);
});

test('版本不在待替换列表：默认跳过，force 可强制', () => {
  const original = buildBinarySkel('h', '3.9.0', [1]);
  const skipped = patchSkelBuffer(original, { targetVersion: '3.8.96', sourceVersions: ['3.8.75'] });
  assert.strictEqual(skipped.changed, false);
  assert.strictEqual(skipped.status, 'unsupported');

  const forced = patchSkelBuffer(original, { targetVersion: '3.8.96', sourceVersions: ['3.8.75'], force: true });
  assert.strictEqual(forced.changed, true);
  assert.strictEqual(inspectSkel(forced.buffer).version, '3.8.96');
});

test('空文件与截断文件：给出错误而不是崩溃', () => {
  assert.strictEqual(inspectSkel(Buffer.alloc(0)).error, '文件是空的');

  const truncated = Buffer.from([0x09, 0x33]); // 声称有 8 字节内容
  const info = inspectSkel(truncated);
  assert.strictEqual(info.version, null);
  assert.ok(/意外结束/.test(info.error));

  const result = patchSkelBuffer(truncated, { targetVersion: '3.8.96' });
  assert.strictEqual(result.changed, false);
  assert.strictEqual(result.status, 'error');
  assert.strictEqual(result.buffer, null);
});

test('classify：可修复 / 已是最新 / 不在列表 / 错误', () => {
  const options = { targetVersion: '3.8.96', sourceVersions: ['3.8.75'] };
  assert.strictEqual(classify({ version: '3.8.75' }, options), 'fixable');
  assert.strictEqual(classify({ version: '3.8.96' }, options), 'already');
  assert.strictEqual(classify({ version: '3.9.0' }, options), 'unsupported');
  assert.strictEqual(classify({ version: null, error: 'x' }, options), 'error');
  // 列表为空表示"任何版本都改"
  assert.strictEqual(classify({ version: '3.9.0' }, { targetVersion: '3.8.96', sourceVersions: [] }), 'fixable');
});

test('JSON 骨骼：定位 skeleton.spine 且保留缩进与其余字段', () => {
  const original = buildJsonSkel('3.8.75');
  const before = original.toString('utf8');
  const result = patchSkelBuffer(original, { targetVersion: '3.8.96', sourceVersions: ['3.8.75'] });

  assert.strictEqual(result.changed, true);
  assert.strictEqual(result.format, 'json');
  const after = result.buffer.toString('utf8');
  assert.strictEqual(after, before.replace('"3.8.75"', '"3.8.96"'), '除版本外文本必须逐字一致');
  assert.strictEqual(JSON.parse(after).skeleton.spine, '3.8.96');
  assert.strictEqual(JSON.parse(after).bones.length, 2);
});

test('JSON 骨骼：兼容用 version 作键的文件', () => {
  const original = buildJsonSkel('3.8.75', { key: 'version' });
  const result = patchSkelBuffer(original, { targetVersion: '3.8.96', sourceVersions: ['3.8.75'] });
  assert.strictEqual(result.changed, true);
  assert.strictEqual(JSON.parse(result.buffer.toString('utf8')).skeleton.version, '3.8.96');
});

test('JSON 骨骼：保留 BOM', () => {
  const original = buildJsonSkel('3.8.75', { bom: true });
  const result = patchSkelBuffer(original, { targetVersion: '3.8.96', sourceVersions: ['3.8.75'] });
  assert.strictEqual(result.buffer[0], 0xef);
  assert.strictEqual(result.buffer[1], 0xbb);
  assert.strictEqual(result.buffer[2], 0xbf);
  assert.strictEqual(inspectSkel(result.buffer).version, '3.8.96');
});

test('JSON 骨骼：数组嵌套里的同名字符串不会被误改', () => {
  const text = JSON.stringify(
    {
      skeleton: { hash: 'h', spine: '3.8.75' },
      skins: [{ attachments: { default: { name: '3.8.75' } } }],
    },
    null,
    2
  );
  const result = patchSkelBuffer(Buffer.from(text, 'utf8'), { targetVersion: '3.8.96', sourceVersions: ['3.8.75'] });
  const parsed = JSON.parse(result.buffer.toString('utf8'));
  assert.strictEqual(parsed.skeleton.spine, '3.8.96');
  assert.strictEqual(parsed.skins[0].attachments.default.name, '3.8.75', '其它位置的同名文本必须原样保留');
});

test('JSON 扫描器：能收集字符串路径', () => {
  const spans = scanJsonStringSpans('{"a":{"b":"c"},"d":["e"]}');
  const paths = spans.map((span) => span.path.join('.'));
  assert.deepStrictEqual(paths.sort(), ['a.b', 'd.0']);
});

test('JSON 骨骼：缺少版本字段时报错', () => {
  const buffer = Buffer.from('{"skeleton":{"hash":"h"}}', 'utf8');
  const info = inspectSkel(buffer);
  assert.strictEqual(info.version, null);
  const result = patchSkelBuffer(buffer, { targetVersion: '3.8.96' });
  assert.strictEqual(result.changed, false);
  assert.strictEqual(result.status, 'error');
});
