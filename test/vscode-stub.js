'use strict';

/**
 * 极简 vscode API 桩：够跑通本扩展的激活、自定义编辑器、命令与文件读写。
 * 文件 IO 走真实 fs，这样端到端测的是真磁盘上的字节。
 */

const fs = require('fs');
const path = require('path');

class Uri {
  constructor(fsPath) {
    this.scheme = 'file';
    this.fsPath = fsPath;
    this.path = String(fsPath).replace(/\\/g, '/');
  }

  toString() {
    return 'file:///' + this.path;
  }

  with(change) {
    return new Uri(change && change.path ? change.path : this.fsPath);
  }

  static file(fsPath) {
    return new Uri(fsPath);
  }

  static parse(value) {
    return new Uri(String(value));
  }
}

function createUri(fsPath) {
  return new Uri(fsPath);
}

/** 把 `**` / `*` / `?` 转成正则，用于 findFiles 桩。 */
function globToRegExp(glob) {
  let out = '';
  let i = 0;
  const pattern = String(glob).replace(/\\/g, '/');
  while (i < pattern.length) {
    const ch = pattern[i];
    if (ch === '*') {
      if (pattern[i + 1] === '*') {
        if (pattern[i + 2] === '/') {
          out += '(?:.*/)?';
          i += 3;
        } else {
          out += '.*';
          i += 2;
        }
      } else {
        out += '[^/]*';
        i += 1;
      }
      continue;
    }
    if (ch === '?') {
      out += '[^/]';
      i += 1;
      continue;
    }
    out += /[.*+?^${}()|[\]\\]/.test(ch) ? '\\' + ch : ch;
    i += 1;
  }
  return new RegExp('^' + out + '$');
}

function createHarness(options) {
  const opts = options || {};
  const settings = Object.assign(
    {
      targetVersion: '3.8.96',
      sourceVersions: ['3.8.75'],
      autoFixOnOpen: true,
      createBackup: true,
      exclude: ['**/node_modules/**'],
      language: 'zh-cn',
      autoDetectProjectVersion: false,
      notifyOnFix: false,
    },
    opts.settings || {}
  );

  const state = {
    registeredEditors: [],
    commands: new Map(),
    messages: [],
    statusBar: null,
    channel: null,
    quickPickItems: null,
    navigated: [],
  };

  const vscode = {
    Uri,
    createUri,
    StatusBarAlignment: { Left: 1, Right: 2 },
    ConfigurationTarget: { Global: 1, Workspace: 2 },
    ViewColumn: { One: 1, Active: -1 },
    env: { language: opts.vscodeLanguage || 'zh-cn' },
    workspace: {
      workspaceFolders: opts.workspaceFolders === undefined ? [{ uri: createUri('c:/project'), name: 'project', index: 0 }] : opts.workspaceFolders,
      getConfiguration(section) {
        return {
          get(key, fallback) {
            const full = section ? section + '.' + key : key;
            const plainKey = key;
            if (Object.prototype.hasOwnProperty.call(settings, plainKey)) return settings[plainKey];
            if (Object.prototype.hasOwnProperty.call(settings, full)) return settings[full];
            return fallback;
          },
          async update(key, value) {
            settings[key] = value;
          },
        };
      },
      async findFiles(glob) {
        const files = opts.files || [];
        const re = globToRegExp(glob);
        return files
          .map((p) => String(p).replace(/\\/g, '/'))
          .filter((p) => re.test(path.basename(p)) || re.test(p))
          .map((p) => new Uri(p));
      },
      asRelativePath(uri) {
        return path.basename(uri.fsPath);
      },
      onDidChangeConfiguration() {
        return { dispose() {} };
      },
    },
    window: {
      activeTextEditor: undefined,
      createOutputChannel(name) {
        const channel = {
          name,
          lines: [],
          appendLine(line) {
            this.lines.push(line);
          },
          show() {
            state.messages.push({ type: 'showLog' });
          },
          dispose() {},
        };
        state.channel = channel;
        return channel;
      },
      createStatusBarItem() {
        const item = {
          text: '',
          tooltip: '',
          command: '',
          show() {
            this.visible = true;
          },
          hide() {
            this.visible = false;
          },
          dispose() {},
        };
        state.statusBar = item;
        return item;
      },
      registerCustomEditorProvider(viewType, provider, providerOptions) {
        state.registeredEditors.push({ viewType, provider, providerOptions });
        return { dispose() {} };
      },
      async showInformationMessage(message, ...actions) {
        state.messages.push({ type: 'info', message, actions });
        return undefined;
      },
      async showWarningMessage(message, ...actions) {
        state.messages.push({ type: 'warning', message, actions });
        return undefined;
      },
      async showErrorMessage(message, ...actions) {
        state.messages.push({ type: 'error', message, actions });
        return undefined;
      },
      async showQuickPick(items, quickPickOptions) {
        state.quickPickItems = items;
        state.quickPickOptions = quickPickOptions;
        if (!items || items.length === 0) return undefined;
        if (opts.pickFirst) return items.find((item) => !item.action) || items[0];
        return undefined;
      },
    },
    commands: {
      registerCommand(id, handler) {
        state.commands.set(id, handler);
        return { dispose() {} };
      },
      async executeCommand(id, ...args) {
        state.navigated.push({ id, args });
        return undefined;
      },
    },
  };

  return { vscode, state, settings };
}

/** 在 require 缓存里把 'vscode' 换成桩，返回卸载函数。 */
function stubVscode(vscodeStub) {
  const Module = require('module');
  const originalResolve = Module._resolveFilename;
  const originalLoad = Module._load;
  Module._load = function patched(request, parent, isMain) {
    if (request === 'vscode') return vscodeStub;
    return originalLoad.apply(this, arguments);
  };
  Module._resolveFilename = originalResolve;
  return function restore() {
    Module._load = originalLoad;
  };
}

function makeTempDir(prefix) {
  const dir = path.join(require('os').tmpdir(), (prefix || 'spine-e2e') + '-' + Math.random().toString(16).slice(2));
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

/**
 * 按 VS Code 的真实契约打开自定义编辑器：
 * 先 openCustomDocument(uri, openContext, token)，把返回的文档交给 resolveCustomEditor。
 * 这样「少实现 openCustomDocument」这类错误在测试里就会失败，而不是等到用户双击文件时。
 */
async function openCustomEditor(provider, uri, panel) {
  if (typeof provider.openCustomDocument !== 'function') {
    throw new Error('自定义编辑器缺少 openCustomDocument（VS Code 会报 provider.openCustomDocument is not a function）');
  }
  const token = { isCancellationRequested: false };
  const document = await provider.openCustomDocument(uri, { backUpId: undefined }, token);
  if (!document || !document.uri) {
    throw new Error('openCustomDocument 必须返回带 uri 的 CustomDocument');
  }
  if (typeof document.dispose !== 'function') {
    throw new Error('CustomDocument 必须实现 dispose()');
  }
  if (typeof provider.resolveCustomEditor !== 'function') {
    throw new Error('自定义编辑器缺少 resolveCustomEditor');
  }
  await provider.resolveCustomEditor(document, panel, token);
  return document;
}

module.exports = { openCustomEditor, createHarness, createUri, stubVscode, makeTempDir };
