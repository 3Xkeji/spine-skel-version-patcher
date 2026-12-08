'use strict';

/**
 * 无依赖的 VSIX 打包脚本（不需要 vsce，也不需要联网）。
 *   node tools/make-vsix.js
 * 产物：spine-skel-version-patcher-<version>.vsix
 */

const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const ROOT = path.resolve(__dirname, '..');
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));

/* ---------- 文案解析：把 package.json 里的 %key% 换成 package.nls.json 的值 ---------- */

function loadNls(name) {
  const file = path.join(ROOT, name);
  return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {};
}

const nls = loadNls('package.nls.json');

function localize(value) {
  if (typeof value !== 'string') return value;
  return value.replace(/%([\w.]+)%/g, (match, key) => (nls[key] !== undefined ? nls[key] : match));
}

function escapeXml(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/* ---------- 文件清单 ---------- */

const INCLUDE = ['package.json', 'README.md', 'CHANGELOG.md', 'LICENSE', 'icon.png', 'package.nls.json', 'package.nls.zh-cn.json'];

function collectFiles() {
  const files = [];
  INCLUDE.forEach((name) => {
    const full = path.join(ROOT, name);
    if (fs.existsSync(full) && fs.statSync(full).isFile()) files.push(name);
  });
  const srcDir = path.join(ROOT, 'src');
  fs.readdirSync(srcDir)
    .filter((name) => name.endsWith('.js'))
    .sort()
    .forEach((name) => files.push('src/' + name));
  return files;
}

/* ---------- VSIX 元数据 ---------- */

const VERSION = pkg.version;
const PUBLISHER = pkg.publisher;
const IDENTITY_ID = pkg.name;
const DISPLAY_NAME = localize(pkg.displayName);
const DESCRIPTION = localize(pkg.description);
const ENGINE = (pkg.engines && pkg.engines.vscode) || '^1.75.0';

const MANIFEST = `<?xml version="1.0" encoding="utf-8"?>
<PackageManifest Version="2.0.0" xmlns="http://schemas.microsoft.com/developer/vsx-schema/2011" xmlns:d="http://schemas.microsoft.com/developer/vsx-schema-design/2011">
  <Metadata>
    <Identity Language="en-US" Id="${escapeXml(IDENTITY_ID)}" Version="${escapeXml(VERSION)}" Publisher="${escapeXml(PUBLISHER)}" />
    <DisplayName>${escapeXml(DISPLAY_NAME)}</DisplayName>
    <Description xml:space="preserve">${escapeXml(DESCRIPTION)}</Description>
    <Tags>${escapeXml((pkg.keywords || []).join(','))}</Tags>
    <Categories>${escapeXml((pkg.categories || []).join(','))}</Categories>
    <GalleryFlags>Public</GalleryFlags>
    <Properties>
      <Property Id="Microsoft.VisualStudio.Code.Manifest" Value="extension/package.json" />
      <Property Id="Microsoft.VisualStudio.Code.Engine" Value="${escapeXml(ENGINE)}" />
      <Property Id="Microsoft.VisualStudio.Code.ExtensionDependencies" Value="" />
      <Property Id="Microsoft.VisualStudio.Code.ExtensionPack" Value="" />
      <Property Id="Microsoft.VisualStudio.Code.ExtensionKind" Value="workspace" />
    </Properties>
  </Metadata>
  <Installation>
    <InstallationTarget Id="Microsoft.VisualStudio.Code" />
  </Installation>
  <Dependencies />
  <Assets>
    <Asset Type="Microsoft.VisualStudio.Code.Manifest" Path="extension/package.json" Addressable="true" />
    <Asset Type="Microsoft.VisualStudio.Services.Content.Details" Path="extension/README.md" Addressable="true" />
    <Asset Type="Microsoft.VisualStudio.Services.Content.Changelog" Path="extension/CHANGELOG.md" Addressable="true" />
    <Asset Type="Microsoft.VisualStudio.Services.Content.License" Path="extension/LICENSE" Addressable="true" />
  </Assets>
</PackageManifest>
`;

const CONTENT_TYPES = `<?xml version="1.0" encoding="utf-8"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="json" ContentType="application/json" />
  <Default Extension="js" ContentType="application/javascript" />
  <Default Extension="md" ContentType="text/markdown" />
  <Default Extension="xml" ContentType="text/xml" />
  <Default Extension="vsixmanifest" ContentType="text/xml" />
  <Default Extension="png" ContentType="image/png" />
  <Default Extension="txt" ContentType="text/plain" />
  <Default Extension="LICENSE" ContentType="text/plain" />
</Types>
`;

/* ---------- 最小 ZIP 写入器 ---------- */

const CRC_TABLE = (() => {
  const table = new Int32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c;
  }
  return table;
})();

function crc32(buffer) {
  let crc = -1;
  for (let i = 0; i < buffer.length; i += 1) {
    crc = CRC_TABLE[(crc ^ buffer[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ -1) >>> 0;
}

function dosDateTime(date) {
  const time = (date.getHours() << 11) | (date.getMinutes() << 5) | Math.floor(date.getSeconds() / 2);
  const day = ((date.getFullYear() - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate();
  return { time, day };
}

function buildZip(entries) {
  const chunks = [];
  const central = [];
  let offset = 0;
  const stamp = dosDateTime(new Date());

  entries.forEach((entry) => {
    const nameBuf = Buffer.from(entry.name, 'utf8');
    const raw = entry.data;
    const compressed = zlib.deflateRawSync(raw, { level: 9 });
    const useDeflate = compressed.length < raw.length;
    const payload = useDeflate ? compressed : raw;
    const method = useDeflate ? 8 : 0;
    const crc = crc32(raw);

    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6); // UTF-8 文件名
    local.writeUInt16LE(method, 8);
    local.writeUInt16LE(stamp.time, 10);
    local.writeUInt16LE(stamp.day, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(payload.length, 18);
    local.writeUInt32LE(raw.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    local.writeUInt16LE(0, 28);

    chunks.push(local, nameBuf, payload);

    const header = Buffer.alloc(46);
    header.writeUInt32LE(0x02014b50, 0);
    header.writeUInt16LE(20, 4);
    header.writeUInt16LE(20, 6);
    header.writeUInt16LE(0x0800, 8);
    header.writeUInt16LE(method, 10);
    header.writeUInt16LE(stamp.time, 12);
    header.writeUInt16LE(stamp.day, 14);
    header.writeUInt32LE(crc, 16);
    header.writeUInt32LE(payload.length, 20);
    header.writeUInt32LE(raw.length, 24);
    header.writeUInt16LE(nameBuf.length, 28);
    header.writeUInt16LE(0, 30);
    header.writeUInt16LE(0, 32);
    header.writeUInt16LE(0, 34);
    header.writeUInt16LE(0, 36);
    header.writeUInt32LE(0, 38);
    header.writeUInt32LE(offset, 42);

    central.push(header, nameBuf);
    offset += local.length + nameBuf.length + payload.length;
  });

  const centralBuf = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(0, 4);
  end.writeUInt16LE(0, 6);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(centralBuf.length, 12);
  end.writeUInt32LE(offset, 16);
  end.writeUInt16LE(0, 20);

  return Buffer.concat([Buffer.concat(chunks), centralBuf, end]);
}

/* ---------- 主流程 ---------- */

function main() {
  const entries = [
    { name: '[Content_Types].xml', data: Buffer.from(CONTENT_TYPES, 'utf8') },
    { name: 'extension.vsixmanifest', data: Buffer.from(MANIFEST, 'utf8') },
  ];

  const files = collectFiles();
  files.forEach((relative) => {
    entries.push({ name: 'extension/' + relative, data: fs.readFileSync(path.join(ROOT, relative)) });
  });

  const zip = buildZip(entries);
  const output = path.join(ROOT, IDENTITY_ID + '-' + VERSION + '.vsix');
  fs.writeFileSync(output, zip);

  console.log('已生成 ' + path.basename(output) + '（' + zip.length + ' 字节，' + entries.length + ' 个条目）');
  console.log('内容：');
  entries.forEach((entry) => console.log('  ' + entry.name));
}

main();
