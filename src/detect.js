'use strict';

/**
 * 从项目里的若干文本中识别 Spine 运行时版本，用于建议 spineSkel.targetVersion。
 *
 * 支持的来源：
 *  - Unity 的 Packages/manifest.json（com.esotericsoftware.spine.* 依赖，或 git 依赖的 #3.8.99 / ?path=...）
 *  - spine-unity 包的 package.json（"version": "3.8.99"）
 *  - node_modules 里 @esotericsoftware/spine-core 等包的 package.json
 *
 * 只接受 3.8.x：二进制骨骼格式跨大版本不兼容，把 3.8 文件的标签改成 4.x 会解析失败。
 */

const VERSION_RE = /(?:^|[^0-9.])([34]\.\d{1,2}\.\d{1,2})(?![0-9])/g;

function isSpinePackageName(name) {
  if (!name) return false;
  const n = String(name).toLowerCase();
  return (
    n.indexOf('com.esotericsoftware.spine') >= 0 ||
    n.indexOf('spine-unity') >= 0 ||
    n.indexOf('spine-csharp') >= 0 ||
    n.indexOf('@esotericsoftware/spine') >= 0 ||
    n.indexOf('spine-core') >= 0
  );
}

function collectVersions(text) {
  const out = [];
  if (typeof text !== 'string') return out;
  let match;
  VERSION_RE.lastIndex = 0;
  while ((match = VERSION_RE.exec(text)) !== null) {
    out.push(match[1]);
  }
  return out;
}

/** 解析 Unity manifest.json：返回 { name, version } 形式的候选。 */
function parseUnityManifest(jsonText) {
  const candidates = [];
  let parsed;
  try {
    parsed = JSON.parse(jsonText);
  } catch (error) {
    return candidates;
  }
  const deps = (parsed && parsed.dependencies) || {};
  Object.keys(deps).forEach((name) => {
    if (!isSpinePackageName(name)) return;
    const raw = String(deps[name] || '');
    const versions = collectVersions(raw);
    if (versions.length > 0) {
      candidates.push({ name, version: versions[versions.length - 1], source: 'Packages/manifest.json' });
    }
  });
  return candidates;
}

/** 解析某个 package.json：它是 Spine 相关包时给出它的 version。 */
function parsePackageJson(jsonText) {
  const candidates = [];
  let parsed;
  try {
    parsed = JSON.parse(jsonText);
  } catch (error) {
    return candidates;
  }
  if (!parsed || typeof parsed !== 'object') return candidates;
  if (!isSpinePackageName(parsed.name)) return candidates;
  const versions = collectVersions(String(parsed.version || ''));
  if (versions.length > 0) {
    candidates.push({ name: parsed.name, version: versions[0], source: 'package.json' });
  }
  return candidates;
}

function versionParts(version) {
  return String(version)
    .split('.')
    .map((part) => parseInt(part, 10) || 0);
}

/** 按语义版本排序（降序）。 */
function compareVersions(a, b) {
  const pa = versionParts(a);
  const pb = versionParts(b);
  for (let i = 0; i < 3; i += 1) {
    const diff = (pa[i] || 0) - (pb[i] || 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

/**
 * 选出可用作目标版本的 3.8.x（且不小于 3.8.76，因为 3.8.76 起才放开 3.8.75 的拦截）。
 * @param {Array<{version: string}>} candidates
 * @param {{family?: string, minimum?: string}} [options]
 * @returns {{version: string, name?: string, source?: string}|null}
 */
function pickTarget(candidates, options) {
  const family = (options && options.family) || '3.8';
  const minimum = (options && options.minimum) || '3.8.76';
  const usable = (candidates || [])
    .filter((item) => item && typeof item.version === 'string')
    .filter((item) => item.version.indexOf(family + '.') === 0)
    .filter((item) => compareVersions(item.version, minimum) >= 0)
    .sort((a, b) => compareVersions(b.version, a.version));
  return usable.length > 0 ? usable[0] : null;
}

/** 检测结果里是否全是更高大版本（3.8 文件无法沿用）。 */
function hasIncompatibleOnly(candidates) {
  const list = (candidates || []).filter((item) => item && item.version);
  if (list.length === 0) return false;
  return list.every((item) => item.version.indexOf('3.8.') !== 0);
}

module.exports = {
  collectVersions,
  compareVersions,
  hasIncompatibleOnly,
  isSpinePackageName,
  parsePackageJson,
  parseUnityManifest,
  pickTarget,
  versionParts,
};
