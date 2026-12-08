'use strict';

/**
 * Spine 骨骼文件（二进制 .skel / 文本 .json）版本标签的读取与原地改写。
 *
 * 二进制格式（skeleton-binary，Spine 3.x / 4.x 相同）：
 *   文件开头依次是 hash 字符串、version 字符串，两者都用 Spine 的变长整数编码：
 *     写入的长度 = UTF-8 字节数 + 1（0 表示 null，1 表示空串）
 *   例如 "3.8.75" 的长度字段是 7，其后紧跟 6 个 UTF-8 字节。
 *
 * 只改 version 这一个字段，其余字节一个都不动；长度变化时重算长度前缀，
 * 并把后面的数据整体后移/前移。
 */

const BOM = [0xef, 0xbb, 0xbf];

function toBuffer(input) {
  if (Buffer.isBuffer(input)) return input;
  if (input instanceof Uint8Array) {
    return Buffer.from(input.buffer, input.byteOffset, input.byteLength);
  }
  if (typeof input === 'string') return Buffer.from(input, 'utf8');
  throw new TypeError('toBuffer: 需要 Buffer / Uint8Array / string');
}

/** 读取 Spine 变长整数（低 7 位一组，最高位为续读标志）。 */
function readVarint(buf, offset) {
  let value = 0;
  let shift = 0;
  let size = 0;
  for (;;) {
    if (offset + size >= buf.length) {
      throw new RangeError('文件在长度字段处意外结束');
    }
    const byte = buf[offset + size];
    size += 1;
    value += (byte & 0x7f) * Math.pow(2, shift);
    if ((byte & 0x80) === 0) break;
    shift += 7;
    if (size > 8) throw new RangeError('变长整数过长，可能不是 Spine 二进制文件');
  }
  return { value, size };
}

/** 把整数编码成 Spine 变长整数。 */
function writeVarint(value) {
  if (!Number.isInteger(value) || value < 0) {
    throw new RangeError('writeVarint: 只接受非负整数');
  }
  const bytes = [];
  let n = value;
  do {
    let byte = n % 128;
    n = Math.floor(n / 128);
    if (n > 0) byte |= 0x80;
    bytes.push(byte);
  } while (n > 0);
  return Buffer.from(bytes);
}

/**
 * 读取一个 Spine 字符串。
 * @returns {{text: string|null, prefixStart: number, contentStart: number, contentEnd: number, next: number}}
 */
function readSpineString(buf, offset) {
  const { value, size } = readVarint(buf, offset);
  const prefixStart = offset;
  const contentStart = offset + size;
  if (value === 0) {
    return { text: null, prefixStart, contentStart, contentEnd: contentStart, next: contentStart };
  }
  const byteCount = value - 1;
  const contentEnd = contentStart + byteCount;
  if (contentEnd > buf.length) {
    throw new RangeError('文件在字符串内容处意外结束');
  }
  return {
    text: buf.toString('utf8', contentStart, contentEnd),
    prefixStart,
    contentStart,
    contentEnd,
    next: contentEnd,
  };
}

/** 编码一个 Spine 字符串（含长度前缀）。 */
function encodeSpineString(text) {
  if (text === null) return Buffer.from([0]);
  const body = Buffer.from(String(text), 'utf8');
  return Buffer.concat([writeVarint(body.length + 1), body]);
}

/** 判断文件是文本 JSON 还是二进制骨骼。 */
function detectFormat(buf) {
  const buffer = toBuffer(buf);
  let i = 0;
  if (buffer.length >= 3 && buffer[0] === BOM[0] && buffer[1] === BOM[1] && buffer[2] === BOM[2]) {
    i = 3;
  }
  while (i < buffer.length) {
    const c = buffer[i];
    if (c === 0x20 || c === 0x09 || c === 0x0a || c === 0x0d) {
      i += 1;
      continue;
    }
    if (c === 0x7b || c === 0x5b) return 'json';
    break;
  }
  return buffer.length > 0 ? 'binary' : 'unknown';
}

/** 二进制骨骼的头部信息。 */
function inspectBinary(buf) {
  const buffer = toBuffer(buf);
  const hash = readSpineString(buffer, 0);
  const version = readSpineString(buffer, hash.next);
  return {
    format: 'binary',
    hash: hash.text,
    version: version.text,
    payloadOffset: version.next,
    versionSpan: { prefixStart: version.prefixStart, contentStart: version.contentStart, contentEnd: version.contentEnd },
  };
}

/* ------------------------------------------------------------------ *
 * JSON：定位 "skeleton" 对象里的 "spine"（或 "version"）字符串的区间
 * ------------------------------------------------------------------ */

function isWs(ch) {
  return ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r';
}

/**
 * 极简 JSON 扫描器：只收集字符串值的路径与区间，用于精确替换某一处文本，
 * 不做完整反序列化，从而保住原文件的缩进与格式。
 */
function scanJsonStringSpans(text) {
  const spans = [];
  let i = 0;

  function skipWs() {
    while (i < text.length && isWs(text[i])) i += 1;
  }

  function readStringBody() {
    // 调用时 i 指向起始引号
    const start = i;
    i += 1;
    while (i < text.length) {
      const ch = text[i];
      if (ch === '\\') {
        i += 2;
        continue;
      }
      if (ch === '"') {
        i += 1;
        return { contentStart: start + 1, contentEnd: i - 1 };
      }
      i += 1;
    }
    throw new SyntaxError('JSON 字符串没有闭合');
  }

  function parseValue(path) {
    skipWs();
    if (i >= text.length) throw new SyntaxError('JSON 意外结束');
    const ch = text[i];
    if (ch === '{') {
      parseObject(path);
      return;
    }
    if (ch === '[') {
      parseArray(path);
      return;
    }
    if (ch === '"') {
      const span = readStringBody();
      spans.push({ path, ...span, value: text.slice(span.contentStart, span.contentEnd) });
      return;
    }
    while (i < text.length && !isWs(text[i]) && text[i] !== ',' && text[i] !== '}' && text[i] !== ']') {
      i += 1;
    }
  }

  function parseObject(path) {
    i += 1; // '{'
    skipWs();
    if (text[i] === '}') {
      i += 1;
      return;
    }
    for (;;) {
      skipWs();
      if (text[i] !== '"') throw new SyntaxError('JSON 对象缺少键名');
      const keySpan = readStringBody();
      const key = text.slice(keySpan.contentStart, keySpan.contentEnd);
      skipWs();
      if (text[i] !== ':') throw new SyntaxError('JSON 对象缺少冒号');
      i += 1;
      parseValue(path.concat(key));
      skipWs();
      if (text[i] === ',') {
        i += 1;
        continue;
      }
      if (text[i] === '}') {
        i += 1;
        return;
      }
      throw new SyntaxError('JSON 对象缺少逗号或右花括号');
    }
  }

  function parseArray(path) {
    i += 1; // '['
    skipWs();
    if (text[i] === ']') {
      i += 1;
      return;
    }
    let index = 0;
    for (;;) {
      parseValue(path.concat(index));
      index += 1;
      skipWs();
      if (text[i] === ',') {
        i += 1;
        continue;
      }
      if (text[i] === ']') {
        i += 1;
        return;
      }
      throw new SyntaxError('JSON 数组缺少逗号或右方括号');
    }
  }

  parseValue([]);
  return spans;
}

/** 文本骨骼的头部信息；找不到 skeleton.spine 时回退到 skeleton.version。 */
function inspectJson(buf) {
  const raw = toBuffer(buf);
  const hadBom = raw.length >= 3 && raw[0] === BOM[0] && raw[1] === BOM[1] && raw[2] === BOM[2];
  let text = raw.toString('utf8');
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);

  let parsed = null;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    // 解析失败也要尽量给出信息，交给上层报告
  }

  const spans = scanJsonStringSpans(text);
  const pick = (key) =>
    spans.find((span) => span.path.length === 2 && span.path[0] === 'skeleton' && span.path[1] === key);

  const spineSpan = pick('spine') || pick('version');
  const hashSpan = pick('hash');

  let version = spineSpan ? spineSpan.value : undefined;
  if (version === undefined && parsed && parsed.skeleton) {
    version = parsed.skeleton.spine !== undefined ? parsed.skeleton.spine : parsed.skeleton.version;
  }

  return {
    format: 'json',
    hash: hashSpan ? hashSpan.value : parsed && parsed.skeleton ? parsed.skeleton.hash : undefined,
    version: version === undefined ? null : String(version),
    span: spineSpan ? { contentStart: spineSpan.contentStart, contentEnd: spineSpan.contentEnd } : null,
    hadBom,
    text,
    parsed,
  };
}

/** 读取头部信息（不修改文件）。 */
function inspectSkel(input) {
  const buffer = toBuffer(input);
  if (buffer.length === 0) {
    return { format: 'unknown', hash: null, version: null, error: '文件是空的' };
  }
  const format = detectFormat(buffer);
  try {
    if (format === 'json') {
      const info = inspectJson(buffer);
      return { format: 'json', hash: info.hash === undefined ? null : info.hash, version: info.version, error: null };
    }
    if (format === 'binary') {
      const info = inspectBinary(buffer);
      return { format: 'binary', hash: info.hash, version: info.version, error: null };
    }
    return { format: 'unknown', hash: null, version: null, error: '无法识别的文件格式' };
  } catch (error) {
    return { format, hash: null, version: null, error: error.message };
  }
}

function normalizeVersions(list) {
  if (!Array.isArray(list)) return [];
  return list.map((v) => String(v).trim()).filter((v) => v.length > 0);
}

/**
 * 判断某个文件是否需要修复。
 * @param {{version: string|null, error?: string}} info
 * @param {{targetVersion: string, sourceVersions?: string[]}} options
 * @returns {'fixable'|'already'|'unsupported'|'error'}
 */
function classify(info, options) {
  if (!info || info.error) return 'error';
  if (!info.version) return 'error';
  const target = String(options.targetVersion).trim();
  if (info.version === target) return 'already';
  const sources = normalizeVersions(options.sourceVersions);
  if (sources.length === 0) return 'fixable';
  return sources.indexOf(info.version) >= 0 ? 'fixable' : 'unsupported';
}

/**
 * 生成修复后的 Buffer。
 * @param {Buffer|Uint8Array} input
 * @param {{targetVersion: string, sourceVersions?: string[], force?: boolean}} options
 * @returns {{changed: boolean, format: string, hash: string|null, oldVersion: string|null,
 *            newVersion: string, status: string, reason: string|null, buffer: Buffer|null}}
 */
function patchSkelBuffer(input, options) {
  const buffer = toBuffer(input);
  const targetVersion = String(options.targetVersion || '').trim();
  if (!targetVersion) throw new TypeError('patchSkelBuffer: 缺少 targetVersion');

  const info = inspectSkel(buffer);
  const status = classify(info, options);

  if (status === 'error') {
    return {
      changed: false,
      format: info.format,
      hash: info.hash,
      oldVersion: info.version,
      newVersion: targetVersion,
      status,
      reason: info.error || '无法读取版本标签',
      buffer: null,
    };
  }
  if (status === 'already') {
    return {
      changed: false,
      format: info.format,
      hash: info.hash,
      oldVersion: info.version,
      newVersion: targetVersion,
      status,
      reason: '已经是目标版本',
      buffer: null,
    };
  }
  if (status === 'unsupported' && !options.force) {
    return {
      changed: false,
      format: info.format,
      hash: info.hash,
      oldVersion: info.version,
      newVersion: targetVersion,
      status,
      reason: '该版本不在待替换列表中',
      buffer: null,
    };
  }

  const patched =
    info.format === 'json'
      ? patchJsonBuffer(buffer, targetVersion)
      : patchBinaryBuffer(buffer, targetVersion);

  return {
    changed: true,
    format: info.format,
    hash: info.hash,
    oldVersion: info.version,
    newVersion: targetVersion,
    status: 'fixed',
    reason: null,
    buffer: patched,
  };
}

function patchBinaryBuffer(buffer, targetVersion) {
  const info = inspectBinary(buffer);
  const encoded = encodeSpineString(targetVersion);
  const head = buffer.subarray(0, info.versionSpan.prefixStart);
  const tail = buffer.subarray(info.versionSpan.contentEnd + 0 /* contentEnd 即 next */);
  const result = Buffer.concat([head, encoded, tail]);

  // 自检：重新解析，确认版本已改、其余字节一致
  const check = inspectBinary(result);
  if (check.version !== targetVersion) {
    throw new Error('自检失败：写入后版本标签不是目标版本');
  }
  const tailOriginal = buffer.subarray(info.versionSpan.contentEnd);
  const tailPatched = result.subarray(check.versionSpan.contentEnd);
  if (!tailOriginal.equals(tailPatched)) {
    throw new Error('自检失败：版本字段之后的数据发生了偏移');
  }
  if (check.hash !== info.hash) {
    throw new Error('自检失败：hash 被破坏');
  }
  return result;
}

function patchJsonBuffer(buffer, targetVersion) {
  const info = inspectJson(buffer);
  if (!info.span) {
    throw new Error('自检失败：没有找到 skeleton 的版本字段');
  }
  const text = info.text;
  const next = text.slice(0, info.span.contentStart) + targetVersion + text.slice(info.span.contentEnd);

  let parsed;
  try {
    parsed = JSON.parse(next);
  } catch (error) {
    throw new Error('自检失败：改写后不是合法 JSON（' + error.message + '）');
  }
  const after = parsed && parsed.skeleton ? parsed.skeleton.spine !== undefined ? parsed.skeleton.spine : parsed.skeleton.version : undefined;
  if (String(after) !== targetVersion) {
    throw new Error('自检失败：写入后版本标签不是目标版本');
  }

  const bom = info.hadBom ? '\uFEFF' : '';
  return Buffer.from(bom + next, 'utf8');
}

module.exports = {
  detectFormat,
  encodeSpineString,
  inspectBinary,
  inspectJson,
  inspectSkel,
  classify,
  patchSkelBuffer,
  readSpineString,
  readVarint,
  scanJsonStringSpans,
  writeVarint,
};
