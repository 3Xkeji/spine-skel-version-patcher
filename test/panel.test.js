'use strict';

const test = require('node:test');
const assert = require('node:assert');

const { buildPanelHtml } = require('../src/panelHtml');

const NONCE = 'test-nonce-123';

function baseState(overrides) {
  return Object.assign(
    {
      file: { name: 'hero.skel', path: 'c:/project/assets/hero.skel', format: 'binary', size: 2048, hash: 'abcdef0123456789abcdef' },
      currentVersion: '3.8.75',
      targetVersion: '3.8.96',
      status: 'fixable',
      backup: { exists: false, path: 'c:/project/assets/hero.skel.bak' },
      message: null,
    },
    overrides || {}
  );
}

function render(lang, state) {
  return buildPanelHtml({ lang, nonce: NONCE, cspSource: 'vscode-webview://x', state: state || baseState() });
}

test('面板：html lang 跟随语言', () => {
  assert.ok(render('zh-cn').includes('<html lang="zh-CN">'));
  assert.ok(render('en').includes('<html lang="en">'));
});

test('面板：CSP 只放行带 nonce 的内联脚本与样式', () => {
  const html = render('zh-cn');
  assert.ok(html.includes("default-src 'none'"));
  assert.ok(html.includes("script-src 'nonce-" + NONCE + "'"));
  assert.ok(html.includes("style-src 'nonce-" + NONCE + "'"));
  assert.ok(!/unsafe-inline/.test(html), '不应出现 unsafe-inline');
  assert.ok(html.includes('<script nonce="' + NONCE + '">'));
  assert.ok(html.includes('<style nonce="' + NONCE + '">'));
});

test('面板：中文文案与版本箭头', () => {
  const html = render('zh-cn');
  assert.ok(html.includes('立即修复'));
  assert.ok(html.includes('从备份还原'));
  assert.ok(html.includes('3.8.75'));
  assert.ok(html.includes('3.8.96'));
  assert.ok(html.includes('→'));
  assert.ok(html.includes('可修复'));
});

test('面板：英文界面不出现中文文案（语言切换按钮上标注「中文」是唯一例外）', () => {
  const html = render('en');
  assert.ok(html.includes('Fix now'));
  assert.ok(html.includes('Restore from backup'));
  const withoutLangButton = html.replace(/<button id="lang"[\s\S]*?<\/button>/, '');
  assert.ok(!/[一-龥]/.test(withoutLangButton), '英文面板里不应出现中文字符');
});

test('面板：不存在 %占位符% 残留', () => {
  ['zh-cn', 'en'].forEach((lang) => {
    const html = render(lang);
    assert.ok(!/%[a-zA-Z0-9._]+%/.test(html), lang + ' 面板出现未替换的占位符');
  });
});

test('面板：可修复时修复按钮可用，无备份时还原按钮禁用', () => {
  const html = render('zh-cn');
  assert.ok(/<button id="fix" class="primary" >/.test(html));
  assert.ok(/<button id="restore" disabled>/.test(html));
});

test('面板：不需要修复时禁用修复按钮并显示同一版本', () => {
  const html = render('zh-cn', baseState({ status: 'already', currentVersion: '3.8.96' }));
  assert.ok(/<button id="fix" class="primary" disabled>/.test(html));
  assert.ok(html.includes('无需修复'));
  assert.ok(html.includes('<span class="same">3.8.96</span>'));
});

test('面板：有备份时还原按钮可用并显示备份路径', () => {
  const html = render('zh-cn', baseState({ backup: { exists: true, path: 'c:/project/assets/hero.skel.bak' } }));
  assert.ok(/<button id="restore" >/.test(html));
  assert.ok(html.includes('hero.skel.bak'));
});

test('面板：错误状态给出提示文案', () => {
  const html = render('en', baseState({ status: 'error', message: { kind: 'error', text: 'Cannot handle this file: bad header' } }));
  assert.ok(html.includes('class="msg error"'));
  assert.ok(html.includes('bad header'));
  assert.ok(/<button id="fix" class="primary" disabled>/.test(html));
});

test('面板：文件名与路径做 HTML 转义', () => {
  const html = render('en', baseState({ file: { name: '<script>alert(1)</script>', path: 'c:/x/&y.skel', format: 'binary', size: 1, hash: 'h' } }));
  assert.ok(!html.includes('<script>alert(1)</script>'));
  assert.ok(html.includes('&lt;script&gt;alert(1)&lt;/script&gt;'));
  assert.ok(html.includes('&amp;y.skel'));
});

test('面板：五个按钮都绑定了消息', () => {
  const html = render('en');
  ['fix', 'restore', 'reveal', 'refresh', 'lang'].forEach((id) => {
    assert.ok(html.includes("bind('" + id + "'"), '缺少 ' + id + ' 的绑定');
  });
  assert.ok(html.includes('acquireVsCodeApi'));
});

test('面板：大小与 hash 做了可读化', () => {
  const html = render('en', baseState({ file: { name: 'a.skel', path: 'x', format: 'binary', size: 2048, hash: '1234567890abcdef' } }));
  assert.ok(html.includes('2.0 KB'));
  assert.ok(html.includes('1234567890ab…'));
});
