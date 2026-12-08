'use strict';

const test = require('node:test');
const assert = require('node:assert');

const { globToRegExp, matchesAny, formatBytes, shortHash, isSkeletonFile, basename } = require('../src/util');

test('glob：* 不跨目录，** 跨目录', () => {
  assert.ok(globToRegExp('*.skel').test('hero.skel'));
  assert.ok(!globToRegExp('*.skel').test('assets/hero.skel'));
  assert.ok(globToRegExp('**/*.skel').test('assets/hero.skel'));
  assert.ok(globToRegExp('**/*.skel').test('hero.skel'));
});

test('glob：排除规则匹配真实路径（含 Windows 反斜杠）', () => {
  const exclude = ['**/node_modules/**', '**/.git/**'];
  assert.ok(matchesAny('c:\\proj\\node_modules\\x\\a.skel', exclude));
  assert.ok(matchesAny('c:/proj/.git/a.skel', exclude));
  assert.ok(!matchesAny('c:/proj/assets/a.skel', exclude));
});

test('glob：? 只匹配单个非分隔符字符', () => {
  assert.ok(globToRegExp('a?.skel').test('ab.skel'));
  assert.ok(!globToRegExp('a?.skel').test('abc.skel'));
});

test('格式化：字节数', () => {
  assert.strictEqual(formatBytes(512), '512 B');
  assert.strictEqual(formatBytes(2048), '2.0 KB');
  assert.strictEqual(formatBytes(5 * 1024 * 1024), '5.0 MB');
  assert.strictEqual(formatBytes(undefined), '0 B');
});

test('格式化：hash 截断', () => {
  assert.strictEqual(shortHash('abcdefghijkl', 8), 'abcdefgh…');
  assert.strictEqual(shortHash('abc', 8), 'abc');
  assert.strictEqual(shortHash(null), '—');
});

test('文件名判断：三种骨骼扩展名都算', () => {
  ['hero.skel', 'hero.SKEL', 'hero.skel.bytes', 'hero.skel.json', 'c:/a/hero.skel'].forEach((p) => {
    assert.ok(isSkeletonFile(p), p);
  });
  ['hero.png', 'hero.json', 'hero.skel.bak'].forEach((p) => {
    assert.ok(!isSkeletonFile(p), p);
  });
});

test('basename：两种斜杠都支持', () => {
  assert.strictEqual(basename('c:/a/b.skel'), 'b.skel');
  assert.strictEqual(basename('c:\\a\\b.skel'), 'b.skel');
});
