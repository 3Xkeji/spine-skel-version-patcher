'use strict';

const { t } = require('./i18n');
const { formatBytes, shortHash } = require('./util');

function escapeHtml(value) {
  return String(value === undefined || value === null ? '' : value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function statusLabel(lang, status) {
  const map = {
    fixed: 'status.fixed',
    fixable: 'status.fixable',
    already: 'status.already',
    unsupported: 'status.unsupported',
    error: 'status.error',
  };
  return t(lang, map[status] || 'status.error');
}

function formatLabel(lang, format) {
  if (format === 'binary') return t(lang, 'format.binary');
  if (format === 'json') return t(lang, 'format.json');
  return t(lang, 'format.unknown');
}

function row(label, value, extraClass) {
  return (
    '<div class="row"><span class="k">' +
    escapeHtml(label) +
    '</span><span class="v' +
    (extraClass ? ' ' + extraClass : '') +
    '">' +
    value +
    '</span></div>'
  );
}

/**
 * 生成版本面板 HTML。
 * @param {{lang: string, nonce: string, cspSource: string, state: object}} input
 */
function buildPanelHtml(input) {
  const lang = input.lang;
  const state = input.state || {};
  const file = state.file || {};
  const nonce = input.nonce;
  const htmlLang = lang === 'zh-cn' ? 'zh-CN' : 'en';

  const status = state.status || 'error';
  const canFix = status === 'fixable';
  const canRestore = Boolean(state.backup && state.backup.exists);
  const current = state.currentVersion || '—';
  const target = state.targetVersion || '—';

  const messageHtml = state.message
    ? '<div class="msg ' + escapeHtml(state.message.kind || 'ok') + '">' + escapeHtml(state.message.text) + '</div>'
    : '';

  const backupText = canRestore
    ? '<code>' + escapeHtml(shortPath(state.backup.path)) + '</code>'
    : '<span class="muted">' + escapeHtml(t(lang, 'label.noBackup')) + '</span>';

  return `<!DOCTYPE html>
<html lang="${htmlLang}">
<head>
<meta charset="UTF-8" />
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'nonce-${nonce}'; script-src 'nonce-${nonce}'; img-src ${input.cspSource};" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>${escapeHtml(t(lang, 'viewerTitleFallback'))}</title>
<style nonce="${nonce}">
  :root { color-scheme: light dark; }
  body {
    margin: 0; padding: 24px;
    font-family: var(--vscode-font-family);
    font-size: var(--vscode-font-size);
    color: var(--vscode-foreground);
    background: var(--vscode-editor-background);
  }
  .wrap { max-width: 760px; margin: 0 auto; }
  header { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; margin-bottom: 4px; }
  h1 { font-size: 1.15em; margin: 0; font-weight: 600; word-break: break-all; }
  .badge {
    font-size: 0.8em; padding: 2px 8px; border-radius: 999px;
    border: 1px solid var(--vscode-panel-border, rgba(128,128,128,.35));
  }
  .badge.fixed, .badge.already { border-color: var(--vscode-testing-iconPassed, #3fb950); color: var(--vscode-testing-iconPassed, #3fb950); }
  .badge.fixable { border-color: var(--vscode-charts-yellow, #d29922); color: var(--vscode-charts-yellow, #d29922); }
  .badge.error, .badge.unsupported { border-color: var(--vscode-errorForeground, #f85149); color: var(--vscode-errorForeground, #f85149); }
  .path { font-size: 0.85em; opacity: .7; margin: 0 0 18px; word-break: break-all; }
  .card {
    border: 1px solid var(--vscode-panel-border, rgba(128,128,128,.3));
    border-radius: 8px; padding: 14px 16px; margin-bottom: 16px;
  }
  .version { display: flex; align-items: center; gap: 14px; justify-content: center; padding: 6px 0 2px; }
  .version .from { font-family: var(--vscode-editor-font-family); font-size: 1.5em; opacity: .75; }
  .version .arrow { font-size: 1.3em; opacity: .55; }
  .version .to { font-family: var(--vscode-editor-font-family); font-size: 1.5em; font-weight: 600; color: var(--vscode-textLink-foreground); }
  .version .same { font-family: var(--vscode-editor-font-family); font-size: 1.5em; }
  .row { display: flex; gap: 12px; padding: 4px 0; border-top: 1px solid var(--vscode-panel-border, rgba(128,128,128,.16)); }
  .row:first-child { border-top: none; }
  .row .k { flex: 0 0 96px; opacity: .65; }
  .row .v { flex: 1; word-break: break-all; }
  code { font-family: var(--vscode-editor-font-family); font-size: .95em; }
  .muted { opacity: .55; }
  .msg { border-radius: 6px; padding: 10px 12px; margin: 0 0 16px; border-left: 3px solid var(--vscode-textLink-foreground); background: var(--vscode-textBlockQuote-background, rgba(128,128,128,.1)); }
  .msg.warn { border-left-color: var(--vscode-charts-yellow, #d29922); }
  .msg.error { border-left-color: var(--vscode-errorForeground, #f85149); }
  .actions { display: flex; gap: 8px; flex-wrap: wrap; margin-bottom: 16px; }
  button {
    font-family: inherit; font-size: .95em; padding: 7px 14px; border-radius: 4px; cursor: pointer;
    border: 1px solid var(--vscode-button-border, transparent);
    background: var(--vscode-button-secondaryBackground, rgba(128,128,128,.2));
    color: var(--vscode-button-secondaryForeground, var(--vscode-foreground));
  }
  button:hover:not(:disabled) { background: var(--vscode-button-secondaryHoverBackground, rgba(128,128,128,.3)); }
  button.primary { background: var(--vscode-button-background); color: var(--vscode-button-foreground); }
  button.primary:hover:not(:disabled) { background: var(--vscode-button-hoverBackground); }
  button:disabled { opacity: .45; cursor: default; }
  details { font-size: .88em; opacity: .8; }
  summary { cursor: pointer; }
  details p { margin: 8px 0 0; line-height: 1.55; }
  footer { display: flex; justify-content: flex-end; margin-top: 8px; }
  footer button { font-size: .85em; padding: 4px 10px; }
</style>
</head>
<body>
<div class="wrap">
  <header>
    <h1>${escapeHtml(file.name || 'skeleton')}</h1>
    <span class="badge ${escapeHtml(status)}">${escapeHtml(statusLabel(lang, status))}</span>
  </header>
  <p class="path">${escapeHtml(file.path || '')}</p>

  ${messageHtml}

  <div class="card">
    <div class="version">
      ${
        current === target
          ? '<span class="same">' + escapeHtml(current) + '</span>'
          : '<span class="from">' + escapeHtml(current) + '</span><span class="arrow">→</span><span class="to">' + escapeHtml(target) + '</span>'
      }
    </div>
  </div>

  <div class="card">
    ${row(t(lang, 'label.format'), escapeHtml(formatLabel(lang, file.format)))}
    ${row(t(lang, 'label.size'), escapeHtml(formatBytes(file.size)))}
    ${row(t(lang, 'label.hash'), '<code>' + escapeHtml(shortHash(file.hash, 12)) + '</code>')}
    ${row(t(lang, 'label.current'), '<code>' + escapeHtml(current) + '</code>')}
    ${row(t(lang, 'label.target'), '<code>' + escapeHtml(target) + '</code>')}
    ${row(t(lang, 'label.backup'), backupText)}
  </div>

  <div class="actions">
    <button id="fix" class="primary" ${canFix ? '' : 'disabled'}>${escapeHtml(t(lang, 'action.fix'))}</button>
    <button id="restore" ${canRestore ? '' : 'disabled'}>${escapeHtml(t(lang, 'action.restore'))}</button>
    <button id="reveal">${escapeHtml(t(lang, 'action.reveal'))}</button>
    <button id="refresh">${escapeHtml(t(lang, 'action.refresh'))}</button>
  </div>

  <details>
    <summary>${escapeHtml(t(lang, 'warn.title'))}</summary>
    <p>${escapeHtml(t(lang, 'warn.skinBug'))}</p>
  </details>

  <footer>
    <button id="lang" title="${escapeHtml(t(lang, 'action.switchLanguage'))}">${escapeHtml(t(lang, 'lang.other'))}</button>
  </footer>
</div>
<script nonce="${nonce}">
  const vscode = acquireVsCodeApi();
  const bind = (id, type) => {
    const el = document.getElementById(id);
    if (!el) return;
    el.addEventListener('click', () => vscode.postMessage({ type }));
  };
  bind('fix', 'fix');
  bind('restore', 'restore');
  bind('reveal', 'reveal');
  bind('refresh', 'refresh');
  bind('lang', 'toggleLanguage');
</script>
</body>
</html>`;
}

function shortPath(filePath) {
  if (!filePath) return '';
  const normalized = String(filePath).replace(/\\/g, '/');
  const parts = normalized.split('/');
  if (parts.length <= 3) return normalized;
  return '…/' + parts.slice(-2).join('/');
}

module.exports = { buildPanelHtml, escapeHtml, formatLabel, statusLabel };
