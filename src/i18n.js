'use strict';

/**
 * 文案字典与语言判定。
 * 面板 / 通知 / 日志走这里（跟随 spineSkel.language，可被面板上的按钮切换）；
 * 扩展名、命令标题、设置项描述走 package.nls*.json（跟随 VS Code 显示语言）。
 */

const ZH = {
  'lang.name': '中文',
  'lang.other': 'English',
  'viewerTitleFallback': 'Spine 骨骼版本面板',
  'action.switchLanguage': '切换到 English',
  'warn.title': '为什么官方要屏蔽 3.8.75',

  'status.fixed': '已修复',
  'status.fixable': '可修复',
  'status.already': '无需修复',
  'status.unsupported': '版本不在替换列表',
  'status.error': '无法识别',

  'format.binary': '二进制 .skel',
  'format.json': '文本 .json',
  'format.unknown': '未知',

  'label.file': '文件',
  'label.format': '格式',
  'label.size': '大小',
  'label.hash': 'hash',
  'label.current': '当前版本',
  'label.target': '目标版本',
  'label.status': '状态',
  'label.backup': '备份',
  'label.noBackup': '无备份',
  'label.arrow': '→',

  'action.fix': '立即修复',
  'action.restore': '从备份还原',
  'action.reveal': '在文件夹中显示',
  'action.refresh': '重新检测',
  'action.copyPath': '复制路径',
  'action.openPanel': '用版本面板打开',

  'msg.fixedOk': '已把版本标签从 {from} 改成 {to}。',
  'msg.autoFixed': '打开时自动修复完成：{from} → {to}。',
  'msg.alreadyOk': '版本已经是 {version}，不需要修复。',
  'msg.unsupported': '当前版本 {version} 不在待替换列表里，可在设置 spineSkel.sourceVersions 中添加。',
  'msg.error': '无法处理该文件：{message}',
  'msg.noFile': '请先在资源管理器里选中一个 .skel / .skel.bytes / .skel.json 文件。',
  'msg.fixFailed': '修复失败：{message}',
  'msg.languageSwitched': '面板语言已切换为 {language}。',
  'msg.detectedVersion': '从项目里识别到 Spine 运行时 {version}，是否把它作为修复目标版本？',
  'msg.detectedApplied': '目标版本已设为 {version}。',
  'msg.workspaceDone': '扫描 {scanned} 个文件，修复 {fixed} 个。',
  'msg.workspaceNothing': '工作区里没有找到 skel 文件。',
  'msg.restored': '已从备份还原 {file}。',
  'msg.restoreMissing': '没有找到备份文件 {file}。',
  'msg.restoreFailed': '还原失败：{message}',
  'msg.backupCreated': '已备份到 {file}',

  'warn.skinBug':
    '提示：官方屏蔽 3.8.75 不只是版本号洁癖——该版本导出器在 skins/换装数据上有已知问题，官方建议用较新的 3.8（如 3.8.99）重新导出。改标签能让文件通过检查并加载，但使用了复杂皮肤的项目仍可能缺附件；本插件适合「只有旧资源、需要临时验证」的场景。',

  'scan.placeholder': '选择要处理的 skel 文件（可用方向键浏览）',
  'scan.fixAll': '修复全部可修复的文件',
  'scan.nothing': '没有需要修复的文件',
  'scan.detail': '{format} · 当前 {version} · {status}',

  'notify.fixedTitle': 'Spine 版本已修复',
  'notify.workspaceTitle': 'Spine 批量修复完成',
  'notify.openLog': '查看日志',
  'notify.undo': '还原',
  'notify.later': '以后再说',

  'statusbar.ready': 'Spine 骨骼版本修复',
  'statusbar.last': '上次修复：{from} → {to}',
  'statusbar.tooltip': '点击扫描工作区的 skel 文件',
};

const EN = {
  'lang.name': 'English',
  'lang.other': '中文',
  'viewerTitleFallback': 'Spine Skeleton Version Panel',
  'action.switchLanguage': 'Switch to 中文',
  'warn.title': 'Why 3.8.75 is blocked',

  'status.fixed': 'Patched',
  'status.fixable': 'Fixable',
  'status.already': 'Up to date',
  'status.unsupported': 'Version not in list',
  'status.error': 'Unrecognized',

  'format.binary': 'Binary .skel',
  'format.json': 'Text .json',
  'format.unknown': 'Unknown',

  'label.file': 'File',
  'label.format': 'Format',
  'label.size': 'Size',
  'label.hash': 'hash',
  'label.current': 'Current version',
  'label.target': 'Target version',
  'label.status': 'Status',
  'label.backup': 'Backup',
  'label.noBackup': 'none',
  'label.arrow': '→',

  'action.fix': 'Fix now',
  'action.restore': 'Restore from backup',
  'action.reveal': 'Reveal in folder',
  'action.refresh': 'Re-scan',
  'action.copyPath': 'Copy path',
  'action.openPanel': 'Open with version panel',

  'msg.fixedOk': 'Version tag changed from {from} to {to}.',
  'msg.autoFixed': 'Patched on open: {from} → {to}.',
  'msg.alreadyOk': 'Version is already {version}; nothing to do.',
  'msg.unsupported': 'Version {version} is not in the replace list; add it to spineSkel.sourceVersions.',
  'msg.error': 'Cannot handle this file: {message}',
  'msg.noFile': 'Select a .skel / .skel.bytes / .skel.json file in the Explorer first.',
  'msg.fixFailed': 'Patch failed: {message}',
  'msg.languageSwitched': 'Panel language switched to {language}.',
  'msg.detectedVersion': 'Detected Spine runtime {version} in this project. Use it as the patch target?',
  'msg.detectedApplied': 'Target version set to {version}.',
  'msg.workspaceDone': 'Scanned {scanned} file(s), patched {fixed}.',
  'msg.workspaceNothing': 'No skeleton files found in this workspace.',
  'msg.restored': 'Restored {file} from backup.',
  'msg.restoreMissing': 'No backup file {file} was found.',
  'msg.restoreFailed': 'Restore failed: {message}',
  'msg.backupCreated': 'Backed up to {file}',

  'warn.skinBug':
    'Note: blocking 3.8.75 is not just version pedantry — that exporter has known skin/attachment bugs, and the official advice is to re-export with a newer 3.8 build (e.g. 3.8.99). Rewriting the tag lets the file pass the check and load, but projects with complex skins may still lose attachments. This extension is meant for "old assets only, temporary verification" cases.',

  'scan.placeholder': 'Pick a skeleton file to work on',
  'scan.fixAll': 'Fix every fixable file',
  'scan.nothing': 'Nothing needs fixing',
  'scan.detail': '{format} · {version} · {status}',

  'notify.fixedTitle': 'Spine version patched',
  'notify.workspaceTitle': 'Spine batch patch finished',
  'notify.openLog': 'Show log',
  'notify.undo': 'Restore',
  'notify.later': 'Later',

  'statusbar.ready': 'Spine skeleton version patcher',
  'statusbar.last': 'Last patch: {from} → {to}',
  'statusbar.tooltip': 'Click to scan the workspace for skeleton files',
};

const DICTIONARIES = { 'zh-cn': ZH, en: EN };

/** 把任意写法归一成 'zh-cn' / 'en'。 */
function normalizeLanguage(raw) {
  const value = String(raw || '').toLowerCase();
  if (value.startsWith('zh')) return 'zh-cn';
  return 'en';
}

/**
 * 决定当前语言：显式设置优先，否则跟随 VS Code 显示语言。
 * @param {{setting?: string, vscodeLanguage?: string}} input
 */
function resolveLanguage(input) {
  const setting = String((input && input.setting) || 'auto').toLowerCase();
  if (setting === 'zh-cn' || setting === 'en') return setting;
  return normalizeLanguage(input && input.vscodeLanguage);
}

/** 取文案并替换 {placeholder}。 */
function t(lang, key, params) {
  const dict = DICTIONARIES[normalizeLanguage(lang)] || EN;
  let text = Object.prototype.hasOwnProperty.call(dict, key) ? dict[key] : key;
  if (params) {
    text = String(text).replace(/\{(\w+)\}/g, (match, name) =>
      Object.prototype.hasOwnProperty.call(params, name) ? String(params[name]) : match
    );
  }
  return text;
}

module.exports = { DICTIONARIES, normalizeLanguage, resolveLanguage, t };
