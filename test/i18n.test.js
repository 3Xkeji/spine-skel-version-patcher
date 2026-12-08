'use strict';

const test = require('node:test');
const assert = require('node:assert');

const { DICTIONARIES, normalizeLanguage, resolveLanguage, t } = require('../src/i18n');

test('语言归一：中文的各种写法都归到 zh-cn', () => {
  ['zh', 'zh-cn', 'zh-CN', 'zh-hans', 'ZH'].forEach((value) => {
    assert.strictEqual(normalizeLanguage(value), 'zh-cn', value);
  });
});

test('语言归一：其余一律英文', () => {
  ['en', 'en-us', 'ja', '', null, undefined].forEach((value) => {
    assert.strictEqual(normalizeLanguage(value), 'en', String(value));
  });
});

test('语言判定：显式设置优先于 VS Code 语言', () => {
  assert.strictEqual(resolveLanguage({ setting: 'en', vscodeLanguage: 'zh-cn' }), 'en');
  assert.strictEqual(resolveLanguage({ setting: 'zh-cn', vscodeLanguage: 'en' }), 'zh-cn');
  assert.strictEqual(resolveLanguage({ setting: 'auto', vscodeLanguage: 'zh-cn' }), 'zh-cn');
  assert.strictEqual(resolveLanguage({ setting: 'auto', vscodeLanguage: 'en' }), 'en');
  assert.strictEqual(resolveLanguage({}), 'en');
});

test('文案：占位符替换', () => {
  assert.strictEqual(t('zh-cn', 'msg.fixedOk', { from: '3.8.75', to: '3.8.96' }), '已把版本标签从 3.8.75 改成 3.8.96。');
  assert.strictEqual(t('en', 'msg.fixedOk', { from: 'a', to: 'b' }), 'Version tag changed from a to b.');
});

test('文案：缺失的占位符保持原样，未知 key 回退为 key 本身', () => {
  assert.strictEqual(t('en', 'msg.fixedOk', { from: 'a' }), 'Version tag changed from a to {to}.');
  assert.strictEqual(t('en', 'no.such.key'), 'no.such.key');
});

test('文案：中英字典的键完全一致', () => {
  const zhKeys = Object.keys(DICTIONARIES['zh-cn']).sort();
  const enKeys = Object.keys(DICTIONARIES.en).sort();
  assert.deepStrictEqual(zhKeys, enKeys, '两种语言必须一一对应，避免出现 %key% 或英文回退');
});

test('文案：两种语言里都没有残留占位符键名', () => {
  ['zh-cn', 'en'].forEach((lang) => {
    Object.keys(DICTIONARIES[lang]).forEach((key) => {
      assert.ok(key.indexOf('%') === -1, lang + ' 的键 ' + key + ' 不应带 %');
    });
  });
});
