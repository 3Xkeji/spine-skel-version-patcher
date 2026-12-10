'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const { createHarness, createUri, openCustomEditor, stubVscode, makeTempDir } = require('./vscode-stub');
const { buildBinarySkel, buildJsonSkel } = require('./helpers');
const { inspectSkel } = require('../src/patch');

const WORK_DIR = makeTempDir('spine-e2e');

function freshExtension(harness, language) {
  const restore = stubVscode(harness.vscode);
  const resolved = require.resolve('../src/extension.js');
  delete require.cache[resolved];
  const extension = require('../src/extension.js');
  restore();
  const context = { subscriptions: [], extensionPath: WORK_DIR, extensionUri: createUri(WORK_DIR) };
  extension.activate(context);
  if (language) harness.vscode.env.language = language;
  return extension;
}

function writeFile(name, bytes) {
  const full = path.join(WORK_DIR, name);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, bytes);
  return full;
}

function makePanel() {
  const panel = {
    webview: {
      options: {},
      html: '',
      cspSource: 'vscode-webview://test',
      messageHandler: null,
      onDidReceiveMessage(handler) {
        this.messageHandler = handler;
        return { dispose() {} };
      },
      async postMessage() {},
    },
    disposeHandler: null,
    onDidDispose(handler) {
      this.disposeHandler = handler;
      return { dispose() {} };
    },
    dispose() {
      if (this.disposeHandler) this.disposeHandler();
    },
  };
  return panel;
}

test('激活：注册自定义编辑器、六个命令与状态栏', () => {
  const harness = createHarness();
  freshExtension(harness);

  assert.strictEqual(harness.state.registeredEditors.length, 1);
  assert.strictEqual(harness.state.registeredEditors[0].viewType, 'spineSkel.versionPanel');
  assert.strictEqual(harness.state.registeredEditors[0].providerOptions.webviewOptions.retainContextWhenHidden, true);

  ['spineSkel.fixCurrent', 'spineSkel.fixWorkspace', 'spineSkel.scanWorkspace', 'spineSkel.restoreBackup', 'spineSkel.showLog', 'spineSkel.toggleLanguage'].forEach(
    (id) => assert.ok(harness.state.commands.has(id), '缺少命令 ' + id)
  );
  assert.ok(harness.state.statusBar, '应创建状态栏项');
  assert.match(harness.state.statusBar.text, /Spine/);
  assert.ok(harness.state.channel.lines.length > 0, '应有启动日志');
});

test('自定义编辑器：实现 VS Code 要求的 openCustomDocument 契约', async () => {
  const harness = createHarness({ settings: { autoFixOnOpen: false } });
  freshExtension(harness);
  const provider = harness.state.registeredEditors[0].provider;

  assert.strictEqual(typeof provider.openCustomDocument, 'function', '缺了它 VS Code 会抛 openCustomDocument is not a function');
  assert.strictEqual(typeof provider.resolveCustomEditor, 'function');

  const file = writeFile('assets/contract.skel', buildBinarySkel('h', '3.8.75', [1]));
  const document = await provider.openCustomDocument(createUri(file), { backUpId: undefined }, { isCancellationRequested: false });
  assert.ok(document.uri, 'CustomDocument 必须带 uri');
  assert.strictEqual(typeof document.dispose, 'function', 'CustomDocument 必须实现 dispose');
  assert.doesNotThrow(() => document.dispose());
});

test('契约校验本身有效：缺 openCustomDocument 的 provider 会被当场抓住', async () => {
  await assert.rejects(() => openCustomEditor({ resolveCustomEditor() {} }, createUri('x.skel'), makePanel()), /openCustomDocument/);
});

test('打开 .skel：自动把 3.8.75 改成 3.8.96，并留下 .bak 备份', async () => {
  const harness = createHarness({ settings: { notifyOnFix: false } });
  freshExtension(harness);
  const file = writeFile('assets/hero.skel', buildBinarySkel('deadbeef', '3.8.75', [0x00, 0x2a, 0xff]));
  const provider = harness.state.registeredEditors[0].provider;
  const panel = makePanel();

  await openCustomEditor(provider, createUri(file), panel);

  const patched = fs.readFileSync(file);
  assert.strictEqual(inspectSkel(patched).version, '3.8.96');
  assert.strictEqual(inspectSkel(patched).hash, 'deadbeef');

  const backup = fs.readFileSync(file + '.bak');
  assert.strictEqual(inspectSkel(backup).version, '3.8.75', '备份必须是原始内容');

  assert.match(panel.webview.html, /3\.8\.96/);
  assert.match(panel.webview.html, /打开时自动修复完成：3\.8\.75 → 3\.8\.96/);
  assert.match(panel.webview.html, /已修复/);
});

test('打开 .skel：autoFixOnOpen=false 时只显示不改文件', async () => {
  const harness = createHarness({ settings: { autoFixOnOpen: false } });
  freshExtension(harness);
  const file = writeFile('assets/idle.skel', buildBinarySkel('h', '3.8.75', [1]));
  const provider = harness.state.registeredEditors[0].provider;
  const panel = makePanel();

  await openCustomEditor(provider, createUri(file), panel);

  assert.strictEqual(inspectSkel(fs.readFileSync(file)).version, '3.8.75');
  assert.strictEqual(fs.existsSync(file + '.bak'), false);
  assert.match(panel.webview.html, /可修复/);
});

test('面板消息：fix 手动修复、restore 还原、refresh 重新检测', async () => {
  const harness = createHarness({ settings: { autoFixOnOpen: false } });
  freshExtension(harness);
  const file = writeFile('assets/manual.skel', buildBinarySkel('h', '3.8.75', [7, 7]));
  const provider = harness.state.registeredEditors[0].provider;
  const panel = makePanel();
  await openCustomEditor(provider, createUri(file), panel);

  await panel.webview.messageHandler({ type: 'fix' });
  assert.strictEqual(inspectSkel(fs.readFileSync(file)).version, '3.8.96');
  assert.match(panel.webview.html, /已修复/);

  await panel.webview.messageHandler({ type: 'restore' });
  assert.strictEqual(inspectSkel(fs.readFileSync(file)).version, '3.8.75');
  assert.match(panel.webview.html, /已从备份还原/);

  await panel.webview.messageHandler({ type: 'refresh' });
  assert.match(panel.webview.html, /可修复/);
});

test('面板消息：reveal 调起 revealFileInOS', async () => {
  const harness = createHarness({ settings: { autoFixOnOpen: false } });
  freshExtension(harness);
  const file = writeFile('assets/reveal.skel', buildBinarySkel('h', '3.8.75', [1]));
  const provider = harness.state.registeredEditors[0].provider;
  const panel = makePanel();
  await openCustomEditor(provider, createUri(file), panel);

  await panel.webview.messageHandler({ type: 'reveal' });
  assert.ok(harness.state.navigated.some((call) => call.id === 'revealFileInOS'));
});

test('面板消息：toggleLanguage 切到英文并重绘', async () => {
  const harness = createHarness({ settings: { autoFixOnOpen: false, language: 'zh-cn' } });
  freshExtension(harness);
  const file = writeFile('assets/lang.skel', buildBinarySkel('h', '3.8.75', [1]));
  const provider = harness.state.registeredEditors[0].provider;
  const panel = makePanel();
  await openCustomEditor(provider, createUri(file), panel);
  assert.match(panel.webview.html, /立即修复/);

  await panel.webview.messageHandler({ type: 'toggleLanguage' });
  assert.strictEqual(harness.settings.language, 'en');
  assert.match(panel.webview.html, /Fix now/);
  assert.ok(!/立即修复/.test(panel.webview.html));
});

test('JSON 骨骼：打开时同样能自动修复', async () => {
  const harness = createHarness();
  freshExtension(harness);
  const file = writeFile('assets/hero.skel.json', buildJsonSkel('3.8.75'));
  const provider = harness.state.registeredEditors[0].provider;
  const panel = makePanel();

  await openCustomEditor(provider, createUri(file), panel);

  const text = fs.readFileSync(file, 'utf8');
  assert.strictEqual(JSON.parse(text).skeleton.spine, '3.8.96');
  assert.ok(text.includes('\n  "skeleton"'), '缩进风格应保持');
});

test('命令 fixCurrent：带资源参数时直接修该文件', async () => {
  const harness = createHarness();
  freshExtension(harness);
  const file = writeFile('assets/ctx.skel', buildBinarySkel('h', '3.8.75', [2]));
  await harness.state.commands.get('spineSkel.fixCurrent')(createUri(file));
  assert.strictEqual(inspectSkel(fs.readFileSync(file)).version, '3.8.96');
});

test('命令 fixCurrent：已是最新版本时提示而不改文件', async () => {
  const harness = createHarness();
  freshExtension(harness);
  const file = writeFile('assets/ok.skel', buildBinarySkel('h', '3.8.96', [2]));
  const before = fs.readFileSync(file);
  await harness.state.commands.get('spineSkel.fixCurrent')(createUri(file));
  assert.ok(fs.readFileSync(file).equals(before));
  assert.ok(harness.state.messages.some((message) => message.type === 'info' && /3\.8\.96/.test(message.message)));
});

test('命令 fixWorkspace：批量修复并汇总', async () => {
  const a = path.join(WORK_DIR, 'batch/a.skel');
  const b = path.join(WORK_DIR, 'batch/b.skel.bytes');
  const c = path.join(WORK_DIR, 'batch/c.skel');
  writeFile('batch/a.skel', buildBinarySkel('h1', '3.8.75', [1]));
  writeFile('batch/b.skel.bytes', buildBinarySkel('h2', '3.8.75', [2]));
  writeFile('batch/c.skel', buildBinarySkel('h3', '3.8.96', [3]));

  const harness = createHarness({ files: [a, b, c] });
  freshExtension(harness);

  await harness.state.commands.get('spineSkel.fixWorkspace')();

  assert.strictEqual(inspectSkel(fs.readFileSync(a)).version, '3.8.96');
  assert.strictEqual(inspectSkel(fs.readFileSync(b)).version, '3.8.96');
  assert.strictEqual(inspectSkel(fs.readFileSync(c)).version, '3.8.96', '已是目标版本的保持不变');
  const done = harness.state.messages.find((message) => message.type === 'info' && /修复/.test(message.message));
  assert.ok(done, '应有汇总提示');
  assert.match(done.message, /扫描 3 个文件，修复 2 个/);
});

test('命令 restoreBackup：没有备份时给出警告', async () => {
  const harness = createHarness();
  freshExtension(harness);
  const file = writeFile('assets/nobak.skel', buildBinarySkel('h', '3.8.96', [1]));
  await harness.state.commands.get('spineSkel.restoreBackup')(createUri(file));
  assert.ok(harness.state.messages.some((message) => message.type === 'warning' && /备份/.test(message.message)));
});

test('命令 scanWorkspace：列出文件并提供「修复全部」', async () => {
  const a = path.join(WORK_DIR, 'scan/a.skel');
  writeFile('scan/a.skel', buildBinarySkel('h', '3.8.75', [1]));
  const harness = createHarness({ files: [a] });
  freshExtension(harness);

  await harness.state.commands.get('spineSkel.scanWorkspace')();
  const items = harness.state.quickPickItems;
  assert.ok(Array.isArray(items) && items.length === 2, '应有「修复全部」+ 1 个文件');
  assert.strictEqual(items[0].action, 'fixAll');
  assert.match(items[0].label, /修复全部可修复的文件/);
  assert.match(items[1].description, /3\.8\.75/);
});

test('容错：非骨骼扩展名拒绝处理', async () => {
  const harness = createHarness();
  freshExtension(harness);
  const file = writeFile('assets/readme.txt', Buffer.from('hello'));
  await harness.state.commands.get('spineSkel.fixCurrent')(createUri(file));
  assert.ok(harness.state.messages.some((message) => message.type === 'warning' && /skel/.test(message.message)));
});

test('容错：损坏文件在面板里显示错误而不是抛异常', async () => {
  const harness = createHarness();
  freshExtension(harness);
  const file = writeFile('assets/broken.skel', Buffer.from([0x09, 0x33, 0x33]));
  const provider = harness.state.registeredEditors[0].provider;
  const panel = makePanel();
  await openCustomEditor(provider, createUri(file), panel);
  assert.match(panel.webview.html, /无法识别/);
  assert.strictEqual(inspectSkel(fs.readFileSync(file)).version, null, '坏文件不应被改写');
});

test('备份策略：已有 .bak 时不覆盖', async () => {
  const harness = createHarness();
  freshExtension(harness);
  const file = writeFile('assets/keep.skel', buildBinarySkel('h', '3.8.75', [1]));
  fs.writeFileSync(file + '.bak', Buffer.from('原始备份内容'));

  const provider = harness.state.registeredEditors[0].provider;
  await openCustomEditor(provider, createUri(file), makePanel());

  assert.strictEqual(fs.readFileSync(file + '.bak', 'utf8'), '原始备份内容');
  assert.strictEqual(inspectSkel(fs.readFileSync(file)).version, '3.8.96');
});

test('配置：自定义目标版本与待替换版本列表', async () => {
  const harness = createHarness({ settings: { targetVersion: '3.8.99', sourceVersions: ['3.8.75', '3.8.80'] } });
  freshExtension(harness);
  const file = writeFile('assets/custom.skel', buildBinarySkel('h', '3.8.80', [1]));
  const provider = harness.state.registeredEditors[0].provider;
  await openCustomEditor(provider, createUri(file), makePanel());
  assert.strictEqual(inspectSkel(fs.readFileSync(file)).version, '3.8.99');
});

test('排除规则：node_modules 里的文件不参与批量修复', async () => {
  const inside = path.join(WORK_DIR, 'proj/node_modules/pkg/x.skel');
  const outside = path.join(WORK_DIR, 'proj/assets/y.skel');
  writeFile('proj/node_modules/pkg/x.skel', buildBinarySkel('h', '3.8.75', [1]));
  writeFile('proj/assets/y.skel', buildBinarySkel('h', '3.8.75', [1]));

  const harness = createHarness({ files: [inside, outside], settings: { exclude: ['**/node_modules/**'] } });
  freshExtension(harness);
  await harness.state.commands.get('spineSkel.fixWorkspace')();

  assert.strictEqual(inspectSkel(fs.readFileSync(inside)).version, '3.8.75', '被排除的文件不应改动');
  assert.strictEqual(inspectSkel(fs.readFileSync(outside)).version, '3.8.96');
});
