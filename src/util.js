'use strict';

/** 通用小工具：glob 匹配、大小格式化、路径处理。 */

/** 把 `**`、`*`、`?` 形式的 glob 转成正则（大小写不敏感，按 / 归一）。 */
function globToRegExp(pattern) {
  let p = String(pattern).replace(/\\/g, '/');
  if (p.startsWith('./')) p = p.slice(2);
  let out = '';
  for (let i = 0; i < p.length; i += 1) {
    const ch = p[i];
    if (ch === '*') {
      if (p[i + 1] === '*') {
        // ** 跨目录；紧跟 / 时整体吞掉
        if (p[i + 2] === '/') {
          out += '(?:[^/]*(?:/|$))*';
          i += 2;
        } else {
          out += '.*';
          i += 1;
        }
      } else {
        out += '[^/]*';
      }
    } else if (ch === '?') {
      out += '[^/]';
    } else if ('\\^$.|+()[]{}'.indexOf(ch) >= 0) {
      out += '\\' + ch;
    } else {
      out += ch;
    }
  }
  return new RegExp('^' + out + '$', 'i');
}

function normalizePath(p) {
  return String(p).replace(/\\/g, '/');
}

/** 路径是否命中任一 glob。 */
function matchesAny(filePath, patterns) {
  const target = normalizePath(filePath);
  return (patterns || []).some((pattern) => globToRegExp(pattern).test(target));
}

function formatBytes(bytes) {
  const n = Number(bytes) || 0;
  if (n < 1024) return n + ' B';
  if (n < 1024 * 1024) return (n / 1024).toFixed(1) + ' KB';
  return (n / (1024 * 1024)).toFixed(1) + ' MB';
}

/** 二进制 hash 往往很长，面板只显示前 8 位。 */
function shortHash(hash, max) {
  const limit = max || 8;
  if (!hash) return '—';
  return hash.length > limit ? hash.slice(0, limit) + '…' : hash;
}

function basename(filePath) {
  const p = normalizePath(filePath);
  const idx = p.lastIndexOf('/');
  return idx >= 0 ? p.slice(idx + 1) : p;
}

/** 判断文件名是否是骨骼文件（.skel / .skel.bytes / .skel.json）。 */
function isSkeletonFile(filePath) {
  return /\.skel(\.bytes|\.json)?$/i.test(normalizePath(filePath));
}

module.exports = {
  globToRegExp,
  matchesAny,
  normalizePath,
  formatBytes,
  shortHash,
  basename,
  isSkeletonFile,
};
