'use strict';

/**
 * 生成演示用骨骼文件与面板预览页（纯本地，不联网）。
 *   node tools/make-demo.js
 * 产物：
 *   demo/hero.skel        二进制，版本 3.8.75（拿来在 VS Code 里双击试）
 *   demo/hero.skel.json   文本骨骼，版本 3.8.75
 *   preview/panel-*.html  固定状态的面板预览（可直接用浏览器打开看外观）
 */

const fs = require('fs');
const path = require('path');

const { encodeSpineString, inspectSkel } = require('../src/patch');
const { buildPanelHtml } = require('../src/panelHtml');

const ROOT = path.resolve(__dirname, '..');
const DEMO = path.join(ROOT, 'demo');
const PREVIEW = path.join(ROOT, 'preview');

fs.mkdirSync(DEMO, { recursive: true });
fs.mkdirSync(PREVIEW, { recursive: true });

/* 演示骨骼：hash + "3.8.75" + 一小段假的二进制负载 */
const payload = Buffer.from([
  0x00, 0x00, 0x80, 0x3f, // 1.0f
  0x00, 0x00, 0x00, 0x40, // 2.0f
  0x01, 0x02, 0x03, 0x04, 0x05,
]);
const skeleton = Buffer.concat([
  encodeSpineString('demo-hash-0001'),
  encodeSpineString('3.8.75'),
  payload,
]);
fs.writeFileSync(path.join(DEMO, 'hero.skel'), skeleton);

const jsonSkeleton = {
  skeleton: { hash: 'demo-hash-0002', spine: '3.8.75', x: -200, y: 0, width: 640, height: 480 },
  bones: [{ name: 'root' }, { name: 'hip', parent: 'root' }],
  slots: [{ name: 'body', bone: 'hip' }],
  skins: [{ name: 'default', attachments: {} }],
  animations: { idle: { bones: { root: {} } } },
};
fs.writeFileSync(path.join(DEMO, 'hero.skel.json'), JSON.stringify(jsonSkeleton, null, 2) + '\n');

/* 面板预览 */
const baseFile = { name: 'hero.skel', path: 'F:/project/Assets/Spine/hero.skel', format: 'binary', size: skeleton.length, hash: 'demo-hash-0001' };

const scenarios = [
  {
    name: 'panel-zh-fixable',
    lang: 'zh-cn',
    state: {
      file: baseFile,
      currentVersion: '3.8.75',
      targetVersion: '3.8.96',
      status: 'fixable',
      backup: { exists: false, path: 'F:/project/Assets/Spine/hero.skel.bak' },
      message: { kind: 'warn', text: '当前版本 3.8.75 在待替换列表中，点击「立即修复」即可完成。' },
    },
  },
  {
    name: 'panel-zh-fixed',
    lang: 'zh-cn',
    state: {
      file: { name: 'hero.skel', path: 'F:/project/Assets/Spine/hero.skel', format: 'binary', size: skeleton.length, hash: 'demo-hash-0001' },
      currentVersion: '3.8.96',
      targetVersion: '3.8.96',
      status: 'fixed',
      backup: { exists: true, path: 'F:/project/Assets/Spine/hero.skel.bak' },
      message: { kind: 'ok', text: '打开时自动修复完成：3.8.75 → 3.8.96。' },
    },
  },
  {
    name: 'panel-en-fixable',
    lang: 'en',
    state: {
      file: baseFile,
      currentVersion: '3.8.75',
      targetVersion: '3.8.96',
      status: 'fixable',
      backup: { exists: false, path: 'F:/project/Assets/Spine/hero.skel.bak' },
      message: { kind: 'warn', text: 'Version 3.8.75 is in the replace list; click "Fix now".' },
    },
  },
  {
    name: 'panel-en-fixed',
    lang: 'en',
    state: {
      file: baseFile,
      currentVersion: '3.8.96',
      targetVersion: '3.8.96',
      status: 'fixed',
      backup: { exists: true, path: 'F:/project/Assets/Spine/hero.skel.bak' },
      message: { kind: 'ok', text: 'Patched on open: 3.8.75 → 3.8.96.' },
    },
  },
];

scenarios.forEach((scenario) => {
  const html = buildPanelHtml({ lang: scenario.lang, nonce: 'preview-nonce', cspSource: 'vscode-resource:', state: scenario.state })
    // 预览页没有 VS Code 宿主，替换掉 API 获取，避免控制台报错
    .replace('acquireVsCodeApi()', '({ postMessage() {} })');
  fs.writeFileSync(path.join(PREVIEW, scenario.name + '.html'), html);
});

console.log('演示文件：');
console.log('  demo/hero.skel        ' + JSON.stringify(inspectSkel(fs.readFileSync(path.join(DEMO, 'hero.skel')))));
console.log('  demo/hero.skel.json   ' + JSON.stringify(inspectSkel(fs.readFileSync(path.join(DEMO, 'hero.skel.json')))));
console.log('预览页：');
fs.readdirSync(PREVIEW).forEach((name) => console.log('  preview/' + name));
