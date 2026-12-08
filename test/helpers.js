'use strict';

const { encodeSpineString, writeVarint } = require('../src/patch');

/** 拼一个最小的二进制骨骼：hash + version + payload。 */
function buildBinarySkel(hash, version, payload) {
  return Buffer.concat([encodeSpineString(hash), encodeSpineString(version), Buffer.from(payload || [])]);
}

/** 拼一个最小的文本骨骼。 */
function buildJsonSkel(version, options) {
  const opts = options || {};
  const key = opts.key || 'spine';
  const indent = opts.indent === undefined ? '  ' : opts.indent;
  const body = {
    skeleton: {
      hash: opts.hash || 'abcdef0123456789',
      [key]: version,
      x: -200,
      y: 0,
      width: 640,
      height: 480,
    },
    bones: [{ name: 'root' }, { name: 'hip', parent: 'root' }],
  };
  const text = JSON.stringify(body, null, indent);
  return Buffer.from(opts.bom ? '\uFEFF' + text : text, 'utf8');
}

module.exports = { buildBinarySkel, buildJsonSkel };
