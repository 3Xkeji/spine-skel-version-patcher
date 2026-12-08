'use strict';

const test = require('node:test');
const assert = require('node:assert');

const detect = require('../src/detect');

test('识别：Unity manifest.json 里直接写版本号', () => {
  const text = JSON.stringify({
    dependencies: {
      'com.unity.collab-proxy': '2.0.0',
      'com.esotericsoftware.spine.spine-unity': '3.8.99',
    },
  });
  const found = detect.parseUnityManifest(text);
  assert.deepStrictEqual(found.map((item) => item.version), ['3.8.99']);
});

test('识别：Unity git 依赖里的 ?path= 与 #版本', () => {
  const text = JSON.stringify({
    dependencies: {
      'com.esotericsoftware.spine.spine-unity':
        'https://github.com/EsotericSoftware/spine-runtimes.git?path=spine-unity/Assets/Spine#3.8.99',
    },
  });
  assert.deepStrictEqual(detect.parseUnityManifest(text).map((item) => item.version), ['3.8.99']);
});

test('识别：无关依赖被忽略', () => {
  const text = JSON.stringify({ dependencies: { 'com.unity.textmeshpro': '3.0.6' } });
  assert.deepStrictEqual(detect.parseUnityManifest(text), []);
});

test('识别：manifest 不是合法 JSON 时不抛异常', () => {
  assert.deepStrictEqual(detect.parseUnityManifest('{not json'), []);
});

test('识别：spine-unity 的 package.json', () => {
  const text = JSON.stringify({ name: 'com.esotericsoftware.spine.spine-unity', version: '3.8.99' });
  assert.deepStrictEqual(detect.parsePackageJson(text).map((item) => item.version), ['3.8.99']);
});

test('识别：@esotericsoftware/spine-core 的 package.json', () => {
  const text = JSON.stringify({ name: '@esotericsoftware/spine-core', version: '4.2.33' });
  assert.deepStrictEqual(detect.parsePackageJson(text).map((item) => item.version), ['4.2.33']);
});

test('识别：普通包的 package.json 不算候选', () => {
  assert.deepStrictEqual(detect.parsePackageJson(JSON.stringify({ name: 'lodash', version: '4.17.21' })), []);
});

test('挑选：只接受 3.8.76 及以上，取最高版本', () => {
  const candidates = [{ version: '3.8.75' }, { version: '3.8.99' }, { version: '3.8.80' }];
  assert.strictEqual(detect.pickTarget(candidates).version, '3.8.99');
});

test('挑选：3.8.75 本身不算可用目标（改了也没意义）', () => {
  assert.strictEqual(detect.pickTarget([{ version: '3.8.75' }]), null);
});

test('挑选：4.x 不会被选中（跨大版本格式不兼容）', () => {
  const candidates = [{ version: '4.2.33' }, { version: '3.8.99' }];
  assert.strictEqual(detect.pickTarget(candidates).version, '3.8.99');
  assert.strictEqual(detect.pickTarget([{ version: '4.2.33' }]), null);
});

test('挑选：空输入返回 null', () => {
  assert.strictEqual(detect.pickTarget([]), null);
  assert.strictEqual(detect.pickTarget(null), null);
});

test('挑选：hasIncompatibleOnly 用于提示"项目用的是 4.x"', () => {
  assert.strictEqual(detect.hasIncompatibleOnly([{ version: '4.2.33' }]), true);
  assert.strictEqual(detect.hasIncompatibleOnly([{ version: '4.2.33' }, { version: '3.8.99' }]), false);
  assert.strictEqual(detect.hasIncompatibleOnly([]), false);
});

test('版本比较：按段位数值比较而不是字典序', () => {
  assert.ok(detect.compareVersions('3.8.100', '3.8.99') > 0);
  assert.ok(detect.compareVersions('3.8.99', '3.8.99') === 0);
  assert.ok(detect.compareVersions('4.0.0', '3.8.99') > 0);
});

test('collectVersions：从混杂文本里取出 3.x/4.x 版本', () => {
  assert.deepStrictEqual(detect.collectVersions('spine 3.8.99 and 4.2.33'), ['3.8.99', '4.2.33']);
  assert.deepStrictEqual(detect.collectVersions('no version here'), []);
});
