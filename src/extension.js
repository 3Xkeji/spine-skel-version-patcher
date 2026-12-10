'use strict';

const vscode = require('vscode');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const { classify, inspectSkel, patchSkelBuffer } = require('./patch');
const { resolveLanguage, t } = require('./i18n');
const { buildPanelHtml } = require('./panelHtml');
const { formatBytes, matchesAny, isSkeletonFile } = require('./util');
const detect = require('./detect');

const VIEW_TYPE = 'spineSkel.versionPanel';
const OUTPUT_NAME = 'Spine skel';
const BACKUP_SUFFIX = '.bak';
const SKEL_GLOBS = ['**/*.skel', '**/*.skel.bytes', '**/*.skel.json'];

/** @type {vscode.OutputChannel} */
let channel;
/** @type {vscode.StatusBarItem} */
let statusBar;
/** @type {Set<object>} */
const sessions = new Set();

function readConfig() {
  const config = vscode.workspace.getConfiguration('spineSkel');
  return {
    targetVersion: String(config.get('targetVersion', '3.8.96') || '3.8.96').trim(),
    sourceVersions: config.get('sourceVersions', ['3.8.75']) || [],
    autoFixOnOpen: config.get('autoFixOnOpen', true) !== false,
    createBackup: config.get('createBackup', true) !== false,
    exclude: config.get('exclude', ['**/node_modules/**', '**/.git/**']) || [],
    language: String(config.get('language', 'auto') || 'auto'),
    autoDetectProjectVersion: config.get('autoDetectProjectVersion', true) !== false,
    notifyOnFix: config.get('notifyOnFix', true) !== false,
  };
}

function currentLanguage() {
  const config = readConfig();
  return resolveLanguage({ setting: config.language, vscodeLanguage: vscode.env.language });
}

function tr(key, params) {
  return t(currentLanguage(), key, params);
}

function log(line) {
  if (!channel) return;
  const stamp = new Date().toLocaleString(vscode.env.language && vscode.env.language.toLowerCase().startsWith('zh') ? 'zh-CN' : 'en-US');
  channel.appendLine('[' + stamp + '] ' + line);
}

function backupUriFor(uri) {
  return uri.with({ path: uri.path + BACKUP_SUFFIX });
}

async function readBytes(uri) {
  if (uri.scheme !== 'file') throw new Error('只支持本地文件：' + uri.toString());
  return fs.promises.readFile(uri.fsPath);
}

async function exists(filePath) {
  try {
    await fs.promises.access(filePath);
    return true;
  } catch (error) {
    return false;
  }
}

/** 先写临时文件再改名，避免中断时留下半个文件。 */
async function writeBytesAtomic(uri, bytes) {
  const target = uri.fsPath;
  const tmp = target + '.spine-tmp-' + crypto.randomBytes(4).toString('hex');
  await fs.promises.writeFile(tmp, bytes);
  try {
    await fs.promises.rename(tmp, target);
  } catch (error) {
    await fs.promises.rm(tmp, { force: true });
    throw error;
  }
}

/**
 * 修复一个文件。
 * @returns {Promise<{changed: boolean, status: string, oldVersion?: string|null, newVersion?: string,
 *                    reason?: string|null, backupUri?: vscode.Uri|null, uri: vscode.Uri}>}
 */
async function fixUri(uri) {
  const config = readConfig();
  const bytes = await readBytes(uri);
  const result = patchSkelBuffer(bytes, {
    targetVersion: config.targetVersion,
    sourceVersions: config.sourceVersions,
  });

  if (!result.changed) {
    log('跳过 ' + uri.fsPath + '：' + (result.reason || result.status));
    return { uri, changed: false, status: result.status, oldVersion: result.oldVersion, newVersion: result.newVersion, reason: result.reason };
  }

  let backup = null;
  if (config.createBackup) {
    const candidate = backupUriFor(uri);
    if (!(await exists(candidate.fsPath))) {
      await fs.promises.writeFile(candidate.fsPath, bytes);
      backup = candidate;
      log('备份 ' + candidate.fsPath);
    } else {
      backup = candidate;
    }
  }

  await writeBytesAtomic(uri, result.buffer);
  log('修复 ' + uri.fsPath + '：' + result.oldVersion + ' → ' + result.newVersion + '（' + formatBytes(bytes.length) + '）');

  updateStatusBar(result.oldVersion, result.newVersion);

  return {
    uri,
    changed: true,
    status: 'fixed',
    oldVersion: result.oldVersion,
    newVersion: result.newVersion,
    reason: null,
    backupUri: backup,
  };
}

/** 用备份覆盖回原文件。 */
async function restoreUri(uri) {
  const backup = backupUriFor(uri);
  if (!(await exists(backup.fsPath))) {
    return { restored: false, backupUri: backup };
  }
  const bytes = await fs.promises.readFile(backup.fsPath);
  await writeBytesAtomic(uri, bytes);
  log('还原 ' + uri.fsPath + ' ← ' + backup.fsPath);
  return { restored: true, backupUri: backup };
}

function buildState(uri, bytes, status, message) {
  const info = inspectSkel(bytes);
  const backup = backupUriFor(uri);
  const backupExists = fs.existsSync(backup.fsPath);
  return {
    file: {
      name: path.basename(uri.fsPath),
      path: uri.fsPath,
      format: info.format,
      size: bytes.length,
      hash: info.hash,
    },
    currentVersion: info.version,
    targetVersion: readConfig().targetVersion,
    status,
    backup: { exists: backupExists, path: backup.fsPath },
    message: message || null,
    error: info.error || null,
  };
}

/** 只读自定义编辑器的文档对象；不承载内容，读写都在扩展侧按需进行。 */
class SkeletonDocument {
  constructor(uri) {
    this.uri = uri;
  }

  dispose() {
    // 无需释放资源
  }
}

class SkeletonEditorProvider {
  static register(context) {
    const provider = new SkeletonEditorProvider();
    const registration = vscode.window.registerCustomEditorProvider(VIEW_TYPE, provider, {
      webviewOptions: { retainContextWhenHidden: true },
      supportsMultipleEditorsPerDocument: false,
    });
    context.subscriptions.push(registration);
    return registration;
  }

  /**
   * VS Code 的自定义编辑器契约（CustomReadonlyEditorProvider）要求先 openCustomDocument，
   * 返回的文档再交给 resolveCustomEditor。缺了它 VS Code 会直接抛
   * "provider.openCustomDocument is not a function"。
   */
  openCustomDocument(uri) {
    return new SkeletonDocument(uri);
  }

  async resolveCustomEditor(document, panel) {
    const session = { uri: document.uri, panel, document };
    sessions.add(session);
    panel.webview.options = { enableScripts: true };
    panel.onDidDispose(() => sessions.delete(session));
    panel.webview.onDidReceiveMessage(async (message) => {
      try {
        await this.handleMessage(session, message);
      } catch (error) {
        log('面板操作失败：' + (error && error.message ? error.message : String(error)));
        vscode.window.showErrorMessage(tr('msg.fixFailed', { message: error.message }));
      }
    });
    await this.refresh(session, { autoFix: readConfig().autoFixOnOpen });
  }

  async handleMessage(session, message) {
    switch (message && message.type) {
      case 'fix': {
        const result = await fixUri(session.uri);
        if (result.changed) {
          await this.refresh(session, {
            autoFix: false,
            status: 'fixed',
            message: { kind: 'ok', text: tr('msg.fixedOk', { from: result.oldVersion, to: result.newVersion }) },
          });
          if (readConfig().notifyOnFix) notifyFixed(session.uri, result);
        } else {
          await this.refresh(session, { autoFix: false });
        }
        break;
      }
      case 'restore': {
        const result = await restoreUri(session.uri);
        if (result.restored) {
          await this.refresh(session, {
            autoFix: false,
            message: { kind: 'ok', text: tr('msg.restored', { file: path.basename(session.uri.fsPath) }) },
          });
        } else {
          await this.refresh(session, {
            autoFix: false,
            message: { kind: 'warn', text: tr('msg.restoreMissing', { file: path.basename(result.backupUri.fsPath) }) },
          });
        }
        break;
      }
      case 'reveal':
        await vscode.commands.executeCommand('revealFileInOS', session.uri);
        break;
      case 'refresh':
        await this.refresh(session, { autoFix: false });
        break;
      case 'toggleLanguage':
        await toggleLanguage();
        break;
      default:
        break;
    }
  }

  async refresh(session, options) {
    const opts = options || {};
    const bytes = await readBytes(session.uri);
    const config = readConfig();
    let info = inspectSkel(bytes);
    let status = opts.status || classify(info, config);
    let message = opts.message || null;

    if (opts.autoFix && status === 'fixable') {
      const result = await fixUri(session.uri);
      if (result.changed) {
        const freshBytes = await readBytes(session.uri);
        info = inspectSkel(freshBytes);
        status = 'fixed';
        message = { kind: 'ok', text: tr('msg.autoFixed', { from: result.oldVersion, to: result.newVersion }) };
        if (config.notifyOnFix) notifyFixed(session.uri, result);
        return this.render(session, buildState(session.uri, freshBytes, status, message));
      }
    }

    if (!message) {
      if (status === 'already') message = { kind: 'ok', text: tr('msg.alreadyOk', { version: info.version }) };
      else if (status === 'unsupported') message = { kind: 'warn', text: tr('msg.unsupported', { version: info.version }) };
      else if (status === 'error') message = { kind: 'error', text: tr('msg.error', { message: info.error || '' }) };
    }

    return this.render(session, buildState(session.uri, bytes, status, message));
  }

  render(session, state) {
    const nonce = crypto.randomBytes(16).toString('base64');
    session.state = state;
    session.panel.webview.html = buildPanelHtml({
      lang: currentLanguage(),
      nonce,
      cspSource: session.panel.webview.cspSource || '',
      state,
    });
  }
}

function notifyFixed(uri, result) {
  vscode.window
    .showInformationMessage(
      tr('notify.fixedTitle') + ' ' + path.basename(uri.fsPath) + ' ' + result.oldVersion + ' → ' + result.newVersion,
      tr('notify.openLog')
    )
    .then((choice) => {
      if (choice) channel.show();
    });
}

function updateStatusBar(from, to) {
  if (!statusBar) return;
  statusBar.text = '$(check) ' + (from && to ? tr('statusbar.last', { from, to }) : tr('statusbar.ready'));
  statusBar.tooltip = tr('statusbar.tooltip');
  statusBar.show();
}

async function findSkeletonFiles() {
  const config = readConfig();
  const seen = new Map();
  for (const glob of SKEL_GLOBS) {
    let found = [];
    try {
      found = await vscode.workspace.findFiles(glob, '**/node_modules/**', 5000);
    } catch (error) {
      found = [];
    }
    found.forEach((uri) => {
      if (!seen.has(uri.fsPath) && !matchesAny(uri.fsPath, config.exclude)) seen.set(uri.fsPath, uri);
    });
  }
  return Array.from(seen.values());
}

function resolveTargetUri(candidate) {
  if (candidate instanceof vscode.Uri) return candidate;
  if (candidate && candidate.resourceUri instanceof vscode.Uri) return candidate.resourceUri;
  if (vscode.window.activeTextEditor) return vscode.window.activeTextEditor.document.uri;
  for (const session of sessions) return session.uri;
  return null;
}

async function pickSkeletonFile(files) {
  const items = [];
  for (const uri of files) {
    let bytes;
    try {
      bytes = await readBytes(uri);
    } catch (error) {
      continue;
    }
    const info = inspectSkel(bytes);
    items.push({
      label: vscode.workspace.asRelativePath(uri),
      description: info.version || '?',
      detail: tr('scan.detail', {
        format: info.format,
        version: info.version || '?',
        status: tr('status.' + classify(info, readConfig())),
      }),
      uri,
    });
  }
  if (items.length === 0) return null;
  const picked = await vscode.window.showQuickPick(items, { placeHolder: tr('scan.placeholder') });
  return picked ? picked.uri : null;
}

async function fixCurrentCommand(candidate) {
  const config = readConfig();
  let uri = resolveTargetUri(candidate);
  if (!uri) {
    const files = await findSkeletonFiles();
    if (files.length === 0) {
      vscode.window.showWarningMessage(tr('msg.workspaceNothing'));
      return;
    }
    uri = await pickSkeletonFile(files);
    if (!uri) return;
  }
  if (!isSkeletonFile(uri.fsPath)) {
    vscode.window.showWarningMessage(tr('msg.noFile'));
    return;
  }

  try {
    const result = await fixUri(uri);
    if (!result.changed) {
      if (result.status === 'already') {
        vscode.window.showInformationMessage(tr('msg.alreadyOk', { version: result.oldVersion }));
      } else if (result.status === 'unsupported') {
        vscode.window.showWarningMessage(tr('msg.unsupported', { version: result.oldVersion }));
      } else {
        vscode.window.showErrorMessage(tr('msg.error', { message: result.reason || '' }));
      }
      return;
    }
    if (config.notifyOnFix) notifyFixed(uri, result);
    await refreshSessionsFor(uri);
  } catch (error) {
    log('修复失败：' + error.message);
    vscode.window.showErrorMessage(tr('msg.fixFailed', { message: error.message }));
  }
}

async function fixWorkspaceCommand() {
  const files = await findSkeletonFiles();
  if (files.length === 0) {
    vscode.window.showWarningMessage(tr('msg.workspaceNothing'));
    return;
  }
  let fixed = 0;
  let scanned = 0;
  for (const uri of files) {
    scanned += 1;
    try {
      const result = await fixUri(uri);
      if (result.changed) fixed += 1;
    } catch (error) {
      log('修复失败 ' + uri.fsPath + '：' + error.message);
    }
  }
  vscode.window
    .showInformationMessage(tr('msg.workspaceDone', { scanned, fixed }), tr('notify.openLog'))
    .then((choice) => {
      if (choice) channel.show();
    });
  refreshAllSessions().catch(() => undefined);
}

async function scanWorkspaceCommand() {
  const files = await findSkeletonFiles();
  if (files.length === 0) {
    vscode.window.showWarningMessage(tr('msg.workspaceNothing'));
    return;
  }
  const items = [];
  let fixable = 0;
  for (const uri of files) {
    let info;
    try {
      info = inspectSkel(await readBytes(uri));
    } catch (error) {
      info = { format: 'unknown', version: null, error: error.message };
    }
    const status = classify(info, readConfig());
    if (status === 'fixable') fixable += 1;
    items.push({
      label: vscode.workspace.asRelativePath(uri),
      description: info.version || '?',
      detail: tr('scan.detail', { format: info.format, version: info.version || '?', status: tr('status.' + status) }),
      uri,
      status,
    });
  }

  const fixAll = {
    label: '$(wrench) ' + tr('scan.fixAll') + (fixable > 0 ? ' (' + fixable + ')' : ''),
    alwaysShow: true,
    action: 'fixAll',
  };
  const picked = await vscode.window.showQuickPick([fixAll].concat(items), { placeHolder: tr('scan.placeholder') });
  if (!picked) return;
  if (picked.action === 'fixAll') {
    await fixWorkspaceCommand();
    return;
  }
  await vscode.commands.executeCommand('vscode.openWith', picked.uri, VIEW_TYPE);
}

async function restoreCommand(candidate) {
  let uri = resolveTargetUri(candidate);
  if (!uri) {
    const files = await findSkeletonFiles();
    uri = await pickSkeletonFile(files);
    if (!uri) return;
  }
  try {
    const result = await restoreUri(uri);
    if (result.restored) {
      vscode.window.showInformationMessage(tr('msg.restored', { file: path.basename(uri.fsPath) }));
      await refreshSessionsFor(uri);
    } else {
      vscode.window.showWarningMessage(tr('msg.restoreMissing', { file: path.basename(result.backupUri.fsPath) }));
    }
  } catch (error) {
    vscode.window.showErrorMessage(tr('msg.restoreFailed', { message: error.message }));
  }
}

async function toggleLanguage() {
  const config = vscode.workspace.getConfiguration('spineSkel');
  const next = currentLanguage() === 'zh-cn' ? 'en' : 'zh-cn';
  await config.update('language', next, vscode.ConfigurationTarget.Global);
  await refreshAllSessions();
  vscode.window.showInformationMessage(tr('msg.languageSwitched', { language: next === 'zh-cn' ? '中文' : 'English' }));
  updateStatusBar();
}

async function refreshSessionsFor(uri) {
  const provider = new SkeletonEditorProvider();
  const pending = [];
  sessions.forEach((session) => {
    if (session.uri.fsPath === uri.fsPath) {
      pending.push(provider.refresh(session, { autoFix: false }).catch((error) => log('刷新面板失败：' + error.message)));
    }
  });
  await Promise.all(pending);
}

async function refreshAllSessions() {
  const provider = new SkeletonEditorProvider();
  const pending = [];
  sessions.forEach((session) => {
    pending.push(provider.refresh(session, { autoFix: false }).catch(() => undefined));
  });
  await Promise.all(pending);
  updateStatusBar();
}

/** 启动时从项目里猜一下运行时版本，供用户一键采用。 */
async function detectProjectVersion() {
  if (!vscode.workspace.workspaceFolders) return;
  const candidates = [];
  const tryFind = async (glob, limit) => {
    try {
      return await vscode.workspace.findFiles(glob, '**/node_modules/**', limit);
    } catch (error) {
      return [];
    }
  };

  for (const uri of await tryFind('**/Packages/manifest.json', 10)) {
    try {
      candidates.push(...detect.parseUnityManifest(await fs.promises.readFile(uri.fsPath, 'utf8')));
    } catch (error) {
      /* 忽略不可读的文件 */
    }
  }
  for (const glob of ['**/spine-unity/package.json', '**/spine-core/package.json', '**/node_modules/@esotericsoftware/*/package.json']) {
    for (const uri of await tryFind(glob, 10)) {
      try {
        candidates.push(...detect.parsePackageJson(await fs.promises.readFile(uri.fsPath, 'utf8')));
      } catch (error) {
        /* 同上 */
      }
    }
  }

  const best = detect.pickTarget(candidates);
  if (!best) return;
  const config = readConfig();
  if (best.version === config.targetVersion) return;

  const choice = await vscode.window.showInformationMessage(
    tr('msg.detectedVersion', { version: best.version }),
    tr('action.fix'),
    tr('notify.later')
  );
  if (choice === tr('action.fix')) {
    await vscode.workspace.getConfiguration('spineSkel').update('targetVersion', best.version, vscode.ConfigurationTarget.Global);
    vscode.window.showInformationMessage(tr('msg.detectedApplied', { version: best.version }));
    await refreshAllSessions();
  }
}

function activate(context) {
  channel = vscode.window.createOutputChannel(OUTPUT_NAME);
  context.subscriptions.push(channel);
  log('Spine skel 版本修复已启动，目标版本 ' + readConfig().targetVersion);

  statusBar = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 90);
  statusBar.command = 'spineSkel.scanWorkspace';
  context.subscriptions.push(statusBar);
  updateStatusBar();

  SkeletonEditorProvider.register(context);

  context.subscriptions.push(
    vscode.commands.registerCommand('spineSkel.fixCurrent', (candidate) => fixCurrentCommand(candidate)),
    vscode.commands.registerCommand('spineSkel.fixWorkspace', () => fixWorkspaceCommand()),
    vscode.commands.registerCommand('spineSkel.scanWorkspace', () => scanWorkspaceCommand()),
    vscode.commands.registerCommand('spineSkel.restoreBackup', (candidate) => restoreCommand(candidate)),
    vscode.commands.registerCommand('spineSkel.showLog', () => channel.show()),
    vscode.commands.registerCommand('spineSkel.toggleLanguage', () => toggleLanguage())
  );

  const watcher = vscode.workspace.onDidChangeConfiguration((event) => {
    if (event.affectsConfiguration('spineSkel')) refreshAllSessions().catch(() => undefined);
  });
  context.subscriptions.push(watcher);

  if (readConfig().autoDetectProjectVersion) {
    detectProjectVersion().catch((error) => log('识别项目版本失败：' + error.message));
  }
}

function deactivate() {
  sessions.clear();
}

module.exports = { activate, deactivate, __internals: { fixUri, restoreUri, buildState, SkeletonDocument, SkeletonEditorProvider } };
