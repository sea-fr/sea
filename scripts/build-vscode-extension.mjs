import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';
import * as esbuild from 'esbuild';

const scriptsDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(scriptsDir, '..');
const defaultExtensionDir = path.join(repoRoot, 'editors', 'vscode');

export const DEFAULT_PUBLISHER = 'sea-fr';
export const DEFAULT_OUT_DIR = '.release-artifacts';

const PRETTIER_EMBEDDED_PLUGINS = [
  'acorn.mjs',
  'babel.mjs',
  'estree.mjs',
  'html.mjs',
  'postcss.mjs',
  'typescript.mjs',
];

export function parseVscodeBuildArgs(argv) {
  let outDir = DEFAULT_OUT_DIR;
  let outFile = '';
  let publisher = DEFAULT_PUBLISHER;
  let skipVsix = false;
  let preRelease = false;
  let quiet = false;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--out-dir' && argv[i + 1]) {
      outDir = argv[++i];
    } else if (arg.startsWith('--out-dir=')) {
      outDir = arg.slice('--out-dir='.length);
    } else if (arg === '--out' && argv[i + 1]) {
      outFile = argv[++i];
    } else if (arg.startsWith('--out=')) {
      outFile = arg.slice('--out='.length);
    } else if (arg === '--publisher' && argv[i + 1]) {
      publisher = argv[++i];
    } else if (arg.startsWith('--publisher=')) {
      publisher = arg.slice('--publisher='.length);
    } else if (arg === '--skip-vsix') {
      skipVsix = true;
    } else if (arg === '--pre-release') {
      preRelease = true;
    } else if (arg === '--quiet') {
      quiet = true;
    }
  }

  return { outDir, outFile, publisher, skipVsix, preRelease, quiet };
}

// ============================================================================
// Pure Node PNG Generator (128x128 RGBA Sea Framework Icon)
// ============================================================================

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

export function crc32(buf) {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc = CRC32_TABLE[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcInput = Buffer.concat([typeBuf, data]);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(crcInput), 0);
  return Buffer.concat([lenBuf, crcInput, crcBuf]);
}

function cubicBezier(p0, p1, p2, p3, steps = 36) {
  const pts = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const u = 1 - t;
    const tt = t * t;
    const uu = u * u;
    const uuu = uu * u;
    const ttt = tt * t;
    pts.push({
      x: uuu * p0.x + 3 * uu * t * p1.x + 3 * u * tt * p2.x + ttt * p3.x,
      y: uuu * p0.y + 3 * uu * t * p1.y + 3 * u * tt * p2.y + ttt * p3.y,
    });
  }
  return pts;
}

const upperWaveCurves = [
  { p0: { x: 6.5, y: 14.5 }, p1: { x: 9.2, y: 10.1 }, p2: { x: 13.8, y: 8.4 }, p3: { x: 18.6, y: 9.8 } },
  { p0: { x: 18.6, y: 9.8 }, p1: { x: 21.6, y: 10.7 }, p2: { x: 23.8, y: 11.4 }, p3: { x: 25.8, y: 10.4 } },
  { p0: { x: 25.8, y: 10.4 }, p1: { x: 24.2, y: 14.6 }, p2: { x: 20.1, y: 16.5 }, p3: { x: 15.2, y: 15.1 } },
  { p0: { x: 15.2, y: 15.1 }, p1: { x: 12.2, y: 14.2 }, p2: { x: 9.4, y: 14.3 }, p3: { x: 6.5, y: 14.5 } },
];

const upperPoly = [];
for (const c of upperWaveCurves) {
  const pts = cubicBezier(c.p0, c.p1, c.p2, c.p3, 36);
  if (upperPoly.length > 0) pts.shift();
  upperPoly.push(...pts);
}

const lowerWaveCurves = [
  { p0: { x: 6.2, y: 21.4 }, p1: { x: 8.4, y: 17.6 }, p2: { x: 12.6, y: 16.2 }, p3: { x: 17.2, y: 17.6 } },
  { p0: { x: 17.2, y: 17.6 }, p1: { x: 20.5, y: 18.6 }, p2: { x: 23.1, y: 18.2 }, p3: { x: 25.5, y: 16.8 } },
  { p0: { x: 25.5, y: 16.8 }, p1: { x: 23.8, y: 21.4 }, p2: { x: 19.4, y: 23.6 }, p3: { x: 14.2, y: 22.1 } },
  { p0: { x: 14.2, y: 22.1 }, p1: { x: 11.1, y: 21.2 }, p2: { x: 8.7, y: 21.2 }, p3: { x: 6.2, y: 21.4 } },
];

const lowerPoly = [];
for (const c of lowerWaveCurves) {
  const pts = cubicBezier(c.p0, c.p1, c.p2, c.p3, 36);
  if (lowerPoly.length > 0) pts.shift();
  lowerPoly.push(...pts);
}

function getBBox(poly) {
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const p of poly) {
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
  }
  return { minX, maxX, minY, maxY };
}

const upperBBox = getBBox(upperPoly);
const lowerBBox = getBBox(lowerPoly);

function pointInPolygon(px, py, poly, bbox) {
  if (px < bbox.minX || px > bbox.maxX || py < bbox.minY || py > bbox.maxY) return false;
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i].x, yi = poly[i].y;
    const xj = poly[j].x, yj = poly[j].y;
    const intersect = ((yi > py) !== (yj > py)) &&
      (px < (xj - xi) * (py - yi) / (yj - yi) + xi);
    if (intersect) inside = !inside;
  }
  return inside;
}

/**
 * Generates a crisp, vector-accurate RGBA PNG emblem matching the official
 * Sea brand logo in the website navbar (#071426 ocean badge, #22D3EE cyan stroke,
 * #38BDF8 upper wave, #06B6D4 lower wave, and #A5F3FC glowing accent dot).
 */
export function generateSeaIconPng(width = 128, height = 128) {
  const raw = Buffer.alloc(height * (1 + width * 4));
  const SS = 4;
  const totalSamples = SS * SS;

  for (let Y = 0; Y < height; Y++) {
    const rowStart = Y * (1 + width * 4);
    raw[rowStart] = 0; // PNG filter type 0

    for (let X = 0; X < width; X++) {
      let rAcc = 0;
      let gAcc = 0;
      let bAcc = 0;
      let aAcc = 0;

      for (let sy = 0; sy < SS; sy++) {
        for (let sx = 0; sx < SS; sx++) {
          const x = (X + (sx + 0.5) / SS) * (32 / width);
          const y = (Y + (sy + 0.5) / SS) * (32 / height);

          // 1. Check rounded rectangle: center (16, 16), half-size 14.5, radius 8
          const qx = Math.max(Math.abs(x - 16) - 6.5, 0);
          const qy = Math.max(Math.abs(y - 16) - 6.5, 0);
          const dCorner = Math.hypot(qx, qy) - 8;

          // Stroke width = 1.25 centered on border -> half-width = 0.625
          const strokeHalf = 0.625;
          if (dCorner > strokeHalf) {
            continue;
          }

          // A. Glowing Accent Circle: cx 24.2, cy 8.2, r 1.5 -> #A5F3FC (165, 243, 252)
          const dCircle = Math.hypot(x - 24.2, y - 8.2) - 1.5;
          if (dCircle <= 0) {
            rAcc += 165;
            gAcc += 243;
            bAcc += 252;
            aAcc += 1.0;
            continue;
          }

          // B. Lower wave: #06B6D4 (6, 182, 212)
          if (y >= 16.0 && pointInPolygon(x, y, lowerPoly, lowerBBox)) {
            rAcc += 6;
            gAcc += 182;
            bAcc += 212;
            aAcc += 1.0;
            continue;
          }

          // C. Upper wave: #38BDF8 (56, 189, 248)
          if (y <= 17.0 && pointInPolygon(x, y, upperPoly, upperBBox)) {
            rAcc += 56;
            gAcc += 189;
            bAcc += 248;
            aAcc += 1.0;
            continue;
          }

          // D. Background and Stroke:
          // Base background: #071426 (7, 20, 38)
          // Stroke: #22D3EE (34, 211, 238) with opacity 0.4
          if (dCorner <= -strokeHalf) {
            // Pure inner fill (#071426)
            rAcc += 7;
            gAcc += 20;
            bAcc += 38;
            aAcc += 1.0;
          } else if (dCorner <= 0) {
            // Inner half of stroke: stroke blended at 0.4 over #071426
            rAcc += 18;
            gAcc += 96;
            bAcc += 118;
            aAcc += 1.0;
          } else {
            // Outer half of stroke: stroke at 0.4 over transparent canvas
            rAcc += 34 * 0.4;
            gAcc += 211 * 0.4;
            bAcc += 238 * 0.4;
            aAcc += 0.4;
          }
        }
      }

      const idx = rowStart + 1 + X * 4;
      const avgAlpha = aAcc / totalSamples;
      if (avgAlpha <= 0.001) {
        raw[idx] = 0;
        raw[idx + 1] = 0;
        raw[idx + 2] = 0;
        raw[idx + 3] = 0;
      } else {
        raw[idx] = Math.min(255, Math.round(rAcc / aAcc));
        raw[idx + 1] = Math.min(255, Math.round(gAcc / aAcc));
        raw[idx + 2] = Math.min(255, Math.round(bAcc / aAcc));
        raw[idx + 3] = Math.min(255, Math.round(avgAlpha * 255));
      }
    }
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0; // compression
  ihdr[11] = 0; // filter
  ihdr[12] = 0; // interlace

  const compressed = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', compressed),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

// ============================================================================
// Pure Node OPC / PKZIP Writer & Reader for .vsix Archives
// ============================================================================

function toDosTimeDate(date = new Date()) {
  const year = Math.max(1980, date.getUTCFullYear());
  const dosTime =
    ((date.getUTCHours() & 0x1f) << 11) |
    ((date.getUTCMinutes() & 0x3f) << 5) |
    ((date.getUTCSeconds() >> 1) & 0x1f);
  const dosDate =
    (((year - 1980) & 0x7f) << 9) |
    (((date.getUTCMonth() + 1) & 0x0f) << 5) |
    (date.getUTCDate() & 0x1f);
  return { dosTime, dosDate };
}

export function createZipArchive(entries) {
  const localChunks = [];
  const centralChunks = [];
  let offset = 0;
  const { dosTime, dosDate } = toDosTimeDate(new Date('2026-12-04T00:00:00Z'));

  for (const item of entries) {
    const cleanName = item.name.replace(/\\/g, '/').replace(/^\/+/, '');
    const nameBuf = Buffer.from(cleanName, 'utf8');
    const uncompressed = Buffer.isBuffer(item.data) ? item.data : Buffer.from(item.data);
    const compressed = zlib.deflateRawSync(uncompressed, { level: 9 });
    const useStore = compressed.length >= uncompressed.length;
    const method = useStore ? 0 : 8;
    const payload = useStore ? uncompressed : compressed;
    const crc = crc32(uncompressed);

    // Local File Header (30 bytes + filename)
    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0);
    localHeader.writeUInt16LE(20, 4); // version needed
    localHeader.writeUInt16LE(0x0800, 6); // UTF-8 flag
    localHeader.writeUInt16LE(method, 8);
    localHeader.writeUInt16LE(dosTime, 10);
    localHeader.writeUInt16LE(dosDate, 12);
    localHeader.writeUInt32LE(crc, 14);
    localHeader.writeUInt32LE(payload.length, 18);
    localHeader.writeUInt32LE(uncompressed.length, 22);
    localHeader.writeUInt16LE(nameBuf.length, 26);
    localHeader.writeUInt16LE(0, 28); // extra len

    localChunks.push(localHeader, nameBuf, payload);

    // Central Directory Header (46 bytes + filename)
    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0);
    centralHeader.writeUInt16LE(0x031e, 4); // version made by (Unix)
    centralHeader.writeUInt16LE(20, 6);
    centralHeader.writeUInt16LE(0x0800, 8);
    centralHeader.writeUInt16LE(method, 10);
    centralHeader.writeUInt16LE(dosTime, 12);
    centralHeader.writeUInt16LE(dosDate, 14);
    centralHeader.writeUInt32LE(crc, 16);
    centralHeader.writeUInt32LE(payload.length, 20);
    centralHeader.writeUInt32LE(uncompressed.length, 24);
    centralHeader.writeUInt16LE(nameBuf.length, 28);
    centralHeader.writeUInt16LE(0, 30); // extra len
    centralHeader.writeUInt16LE(0, 32); // comment len
    centralHeader.writeUInt16LE(0, 34); // disk number
    centralHeader.writeUInt16LE(0, 36); // internal attrs
    centralHeader.writeUInt32LE((0o100644 << 16) >>> 0, 38); // external attrs
    centralHeader.writeUInt32LE(offset, 42);

    centralChunks.push(centralHeader, nameBuf);
    offset += localHeader.length + nameBuf.length + payload.length;
  }

  const centralDirBuf = Buffer.concat(centralChunks);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralDirBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localChunks, centralDirBuf, eocd]);
}

export function readZipEntries(zipBuffer) {
  let eocdOffset = -1;
  for (let i = zipBuffer.length - 22; i >= Math.max(0, zipBuffer.length - 65558); i--) {
    if (zipBuffer.readUInt32LE(i) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset < 0) {
    throw new Error('Invalid ZIP/VSIX archive: missing End of Central Directory');
  }

  const entryCount = zipBuffer.readUInt16LE(eocdOffset + 10);
  let cursor = zipBuffer.readUInt32LE(eocdOffset + 16);
  const out = new Map();

  for (let i = 0; i < entryCount; i++) {
    if (zipBuffer.readUInt32LE(cursor) !== 0x02014b50) {
      throw new Error(`Invalid ZIP central directory signature at offset ${cursor}`);
    }
    const method = zipBuffer.readUInt16LE(cursor + 10);
    const compressedSize = zipBuffer.readUInt32LE(cursor + 20);
    const nameLen = zipBuffer.readUInt16LE(cursor + 28);
    const extraLen = zipBuffer.readUInt16LE(cursor + 30);
    const commentLen = zipBuffer.readUInt16LE(cursor + 32);
    const localOffset = zipBuffer.readUInt32LE(cursor + 42);
    const name = zipBuffer.slice(cursor + 46, cursor + 46 + nameLen).toString('utf8');
    cursor += 46 + nameLen + extraLen + commentLen;

    const lfhNameLen = zipBuffer.readUInt16LE(localOffset + 26);
    const lfhExtraLen = zipBuffer.readUInt16LE(localOffset + 28);
    const dataStart = localOffset + 30 + lfhNameLen + lfhExtraLen;
    const compressedSlice = zipBuffer.slice(dataStart, dataStart + compressedSize);
    const data = method === 0 ? compressedSlice : zlib.inflateRawSync(compressedSlice);
    out.set(name, data);
  }

  return out;
}

// ============================================================================
// OPC Manifest & Package Normalization
// ============================================================================

function escapeXml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function buildVscodeManifest(sourcePkg, publisher = DEFAULT_PUBLISHER) {
  const pkg = JSON.parse(JSON.stringify(sourcePkg));
  pkg.publisher = publisher || pkg.publisher || DEFAULT_PUBLISHER;

  // Strip workspace:* dependencies & dev scripts because dist/extension.js is fully self-contained
  if (pkg.dependencies && typeof pkg.dependencies === 'object') {
    const nextDeps = {};
    for (const [k, v] of Object.entries(pkg.dependencies)) {
      if (!String(v).startsWith('workspace:') && !k.startsWith('@sea/')) {
        nextDeps[k] = v;
      }
    }
    if (Object.keys(nextDeps).length > 0) {
      pkg.dependencies = nextDeps;
    } else {
      delete pkg.dependencies;
    }
  }
  delete pkg.devDependencies;
  delete pkg.scripts;

  return pkg;
}

export function buildContentTypesXml() {
  return [
    '<?xml version="1.0" encoding="utf-8"?>',
    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">',
    '  <Default Extension=".vsixmanifest" ContentType="text/xml" />',
    '  <Default Extension=".json" ContentType="application/json" />',
    '  <Default Extension=".code-snippets" ContentType="application/json" />',
    '  <Default Extension=".js" ContentType="application/javascript" />',
    '  <Default Extension=".mjs" ContentType="application/javascript" />',
    '  <Default Extension=".png" ContentType="image/png" />',
    '  <Default Extension=".md" ContentType="text/markdown" />',
    '  <Default Extension="" ContentType="application/octet-stream" />',
    '</Types>',
    '',
  ].join('\n');
}

export function buildExtensionVsixManifest(pkgJson, options = {}) {
  const preRelease = Boolean(options.preRelease);
  const categories = Array.isArray(pkgJson.categories) ? pkgJson.categories.join(',') : '';
  const tags = Array.isArray(pkgJson.keywords) ? pkgJson.keywords.join(',') : '';
  const engine = pkgJson.engines?.vscode ?? '^1.75.0';
  const repoUrl = pkgJson.repository?.url ?? 'https://github.com/sea-fr/sea.git';
  const homepage = pkgJson.homepage ?? 'https://github.com/sea-fr/sea#readme';
  const bugsUrl = pkgJson.bugs?.url ?? 'https://github.com/sea-fr/sea/issues';

  return [
    '<?xml version="1.0" encoding="utf-8"?>',
    '<PackageManifest Version="2.0.0" xmlns="http://schemas.microsoft.com/developer/vsx-schema/2011" xmlns:d="http://schemas.microsoft.com/developer/vsx-schema-design/2011">',
    '  <Metadata>',
    `    <Identity Language="en-US" Id="${escapeXml(pkgJson.name)}" Version="${escapeXml(pkgJson.version)}" Publisher="${escapeXml(pkgJson.publisher)}" />`,
    `    <DisplayName>${escapeXml(pkgJson.displayName ?? pkgJson.name)}</DisplayName>`,
    `    <Description xml:space="preserve">${escapeXml(pkgJson.description ?? '')}</Description>`,
    tags ? `    <Tags>${escapeXml(tags)}</Tags>` : '',
    categories ? `    <Categories>${escapeXml(categories)}</Categories>` : '',
    '    <GalleryFlags>Public</GalleryFlags>',
    '    <Properties>',
    `      <Property Id="Microsoft.VisualStudio.Code.Engine" Value="${escapeXml(engine)}" />`,
    '      <Property Id="Microsoft.VisualStudio.Code.ExtensionDependencies" Value="" />',
    '      <Property Id="Microsoft.VisualStudio.Code.ExtensionPack" Value="" />',
    '      <Property Id="Microsoft.VisualStudio.Code.ExtensionKind" Value="workspace" />',
    '      <Property Id="Microsoft.VisualStudio.Services.Links.Source" Value="' + escapeXml(repoUrl) + '" />',
    '      <Property Id="Microsoft.VisualStudio.Services.Links.Getstarted" Value="' + escapeXml(homepage) + '" />',
    '      <Property Id="Microsoft.VisualStudio.Services.Links.Support" Value="' + escapeXml(bugsUrl) + '" />',
    '      <Property Id="Microsoft.VisualStudio.Services.Icons.Default" Value="extension/images/sea-icon.png" />',
    preRelease
      ? '      <Property Id="Microsoft.VisualStudio.Code.PreRelease" Value="true" />'
      : '',
    '    </Properties>',
    '    <License>extension/LICENSE</License>',
    '    <Icon>extension/images/sea-icon.png</Icon>',
    '  </Metadata>',
    '  <Installation>',
    `    <InstallationTarget Id="Microsoft.VisualStudio.Code" Version="${escapeXml(engine)}" />`,
    '  </Installation>',
    '  <Dependencies />',
    '  <Assets>',
    '    <Asset Type="Microsoft.VisualStudio.Code.Manifest" Path="extension/package.json" Addressable="true" />',
    '    <Asset Type="Microsoft.VisualStudio.Services.Content.Details" Path="extension/README.md" Addressable="true" />',
    '    <Asset Type="Microsoft.VisualStudio.Services.Content.Changelog" Path="extension/CHANGELOG.md" Addressable="true" />',
    '    <Asset Type="Microsoft.VisualStudio.Services.Content.License" Path="extension/LICENSE" Addressable="true" />',
    '    <Asset Type="Microsoft.VisualStudio.Services.Icons.Default" Path="extension/images/sea-icon.png" Addressable="true" />',
    '  </Assets>',
    '</PackageManifest>',
    '',
  ]
    .filter(Boolean)
    .join('\n');
}

function collectExtensionPayloadFiles(extDir) {
  const includeRelPaths = [
    'README.md',
    'CHANGELOG.md',
    'LICENSE',
    'language-configuration.json',
    'images/sea-icon.png',
    'syntaxes/sea.tmLanguage.json',
    'snippets/sea.code-snippets',
    'dist/extension.js',
    'dist/server.js',
  ];

  const distPluginsDir = path.join(extDir, 'dist', 'plugins');
  if (fs.existsSync(distPluginsDir)) {
    for (const file of fs.readdirSync(distPluginsDir).sort()) {
      if (file.endsWith('.mjs') || file.endsWith('.js')) {
        includeRelPaths.push(`dist/plugins/${file}`);
      }
    }
  }

  return includeRelPaths.map((relPath) => {
    const absPath = path.join(extDir, relPath);
    if (!fs.existsSync(absPath)) {
      throw new Error(`Missing required VS Code extension asset: editors/vscode/${relPath}`);
    }
    return {
      relPath,
      data: fs.readFileSync(absPath),
    };
  });
}

function resolvePrettierEsmPluginAlias() {
  return {
    name: 'sea-vscode-workspace-and-prettier',
    setup(build) {
      const workspaceAliases = {
        '@sea/shared': path.join(repoRoot, 'packages', 'shared', 'src', 'index.ts'),
        '@sea/compiler': path.join(repoRoot, 'packages', 'compiler', 'src', 'index.ts'),
        'prettier-plugin-sea': path.join(repoRoot, 'packages', 'prettier-plugin', 'src', 'index.ts'),
        '@sea/language-server': path.join(repoRoot, 'packages', 'language-server', 'src', 'index.ts'),
        prettier: path.join(repoRoot, 'node_modules', 'prettier', 'index.mjs'),
        'prettier/doc': path.join(repoRoot, 'node_modules', 'prettier', 'doc.mjs'),
      };

      for (const [pkgName, targetPath] of Object.entries(workspaceAliases)) {
        const escaped = pkgName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        build.onResolve({ filter: new RegExp(`^${escaped}$`) }, () => ({
          path: targetPath,
        }));
      }
    },
  };
}

export async function buildVscodeExtension(rawOpts = {}) {
  const opts = {
    extensionDir: defaultExtensionDir,
    outDir: DEFAULT_OUT_DIR,
    outFile: '',
    publisher: DEFAULT_PUBLISHER,
    skipVsix: false,
    preRelease: false,
    quiet: false,
    ...rawOpts,
  };

  const extDir = path.resolve(repoRoot, opts.extensionDir);
  const pkgPath = path.join(extDir, 'package.json');
  const sourcePkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
  const normalizedPkg = buildVscodeManifest(sourcePkg, opts.publisher);

  // 1. Ensure LICENSE & 128x128 PNG icon exist
  const rootLicense = path.join(repoRoot, 'LICENSE');
  const extLicense = path.join(extDir, 'LICENSE');
  if (!fs.existsSync(extLicense) && fs.existsSync(rootLicense)) {
    fs.copyFileSync(rootLicense, extLicense);
  }

  const iconFile = path.join(extDir, 'images', 'sea-icon.png');
  fs.mkdirSync(path.dirname(iconFile), { recursive: true });
  fs.writeFileSync(iconFile, generateSeaIconPng(128, 128));

  const svgIconFile = path.join(extDir, 'images', 'sea-icon.svg');
  fs.writeFileSync(
    svgIconFile,
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32" fill="none">
  <rect x="1.5" y="1.5" width="29" height="29" rx="8" fill="#071426" stroke="#22D3EE" stroke-opacity="0.4" stroke-width="1.25" />
  <path d="M6.5 14.5C9.2 10.1 13.8 8.4 18.6 9.8C21.6 10.7 23.8 11.4 25.8 10.4C24.2 14.6 20.1 16.5 15.2 15.1C12.2 14.2 9.4 14.3 6.5 14.5Z" fill="#38BDF8" />
  <path d="M6.2 21.4C8.4 17.6 12.6 16.2 17.2 17.6C20.5 18.6 23.1 18.2 25.5 16.8C23.8 21.4 19.4 23.6 14.2 22.1C11.1 21.2 8.7 21.2 6.2 21.4Z" fill="#06B6D4" />
  <circle cx="24.2" cy="8.2" r="1.5" fill="#A5F3FC" />
</svg>
`
  );

  // 2. Bundle self-contained VS Code extension + companion stdio LSP server with zero workspace:* deps
  const distDir = path.join(extDir, 'dist');
  fs.rmSync(distDir, { recursive: true, force: true });
  fs.mkdirSync(distDir, { recursive: true });

  const plugin = resolvePrettierEsmPluginAlias();

  const cjsImportMetaConfig = {
    banner: {
      js: 'var __seaImportMetaUrl = typeof __filename === "string" ? require("node:url").pathToFileURL(__filename).href : "file:///sea-vscode.js";',
    },
    define: {
      'import.meta.url': '__seaImportMetaUrl',
    },
  };

  await Promise.all([
    esbuild.build({
      entryPoints: [path.join(extDir, 'src', 'extension.ts')],
      outfile: path.join(distDir, 'extension.js'),
      bundle: true,
      platform: 'node',
      format: 'cjs',
      target: 'node18',
      minify: true,
      external: ['vscode'],
      plugins: [plugin],
      logLevel: 'silent',
      ...cjsImportMetaConfig,
    }),
    esbuild.build({
      entryPoints: [path.join(repoRoot, 'packages', 'language-server', 'src', 'bin.ts')],
      outfile: path.join(distDir, 'server.js'),
      bundle: true,
      platform: 'node',
      format: 'cjs',
      target: 'node18',
      minify: true,
      plugins: [plugin],
      logLevel: 'silent',
      ...cjsImportMetaConfig,
    }),
  ]);

  // 3. Copy Prettier built-in parser plugins required by prettier-plugin-sea textToDoc()
  const prettierPluginsSrc = path.join(repoRoot, 'node_modules', 'prettier', 'plugins');
  const prettierPluginsDest = path.join(distDir, 'plugins');
  fs.mkdirSync(prettierPluginsDest, { recursive: true });
  for (const pluginFile of PRETTIER_EMBEDDED_PLUGINS) {
    const src = path.join(prettierPluginsSrc, pluginFile);
    if (fs.existsSync(src)) {
      fs.copyFileSync(src, path.join(prettierPluginsDest, pluginFile));
    }
  }

  if (opts.skipVsix) {
    if (!opts.quiet) {
      console.log(
        `[build-vscode] Bundled standalone extension -> editors/vscode/dist/extension.js & server.js (publisher=${normalizedPkg.publisher})`
      );
    }
    return {
      publisher: normalizedPkg.publisher,
      name: normalizedPkg.name,
      version: normalizedPkg.version,
      extensionId: `${normalizedPkg.publisher}.${normalizedPkg.name}`,
      distDir,
      vsixPath: null,
      sha256: null,
    };
  }

  // 4. Assemble OPC .vsix package archive cleanly
  const targetOutFile = opts.outFile
    ? path.resolve(repoRoot, opts.outFile)
    : path.resolve(
        repoRoot,
        opts.outDir,
        `${normalizedPkg.name}-${normalizedPkg.version}.vsix`
      );
  fs.mkdirSync(path.dirname(targetOutFile), { recursive: true });

  const payloadFiles = collectExtensionPayloadFiles(extDir);
  const zipEntries = [
    { name: '[Content_Types].xml', data: Buffer.from(buildContentTypesXml(), 'utf8') },
    {
      name: 'extension.vsixmanifest',
      data: Buffer.from(buildExtensionVsixManifest(normalizedPkg, { preRelease: opts.preRelease }), 'utf8'),
    },
    {
      name: 'extension/package.json',
      data: Buffer.from(`${JSON.stringify(normalizedPkg, null, 2)}\n`, 'utf8'),
    },
    ...payloadFiles.map((item) => ({
      name: `extension/${item.relPath}`,
      data: item.data,
    })),
  ];

  const vsixBuffer = createZipArchive(zipEntries);
  fs.writeFileSync(targetOutFile, vsixBuffer);

  const sha256 = crypto.createHash('sha256').update(vsixBuffer).digest('hex');
  fs.writeFileSync(
    `${targetOutFile}.sha256`,
    `${sha256}  ${path.basename(targetOutFile)}\n`,
    'utf8'
  );

  if (!opts.quiet) {
    const kb = (vsixBuffer.length / 1024).toFixed(1);
    console.log(
      `[build-vscode] Packaged ${normalizedPkg.publisher}.${normalizedPkg.name}@${normalizedPkg.version} (${kb} KB, ${zipEntries.length} entries) -> ${path.relative(repoRoot, targetOutFile)}`
    );
  }

  return {
    publisher: normalizedPkg.publisher,
    name: normalizedPkg.name,
    version: normalizedPkg.version,
    extensionId: `${normalizedPkg.publisher}.${normalizedPkg.name}`,
    distDir,
    vsixPath: targetOutFile,
    bytes: vsixBuffer.length,
    entryCount: zipEntries.length,
    sha256,
  };
}

const isMainModule =
  process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMainModule) {
  await buildVscodeExtension(parseVscodeBuildArgs(process.argv.slice(2)));
}
