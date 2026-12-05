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

/**
 * Generates a crisp 128x128 RGBA PNG emblem (dark ocean navy rounded badge + cyan wave curve)
 * so VS Code Marketplace (`sea-icon.png`) validates offline and without image tools.
 */
export function generateSeaIconPng(width = 128, height = 128) {
  const raw = Buffer.alloc(height * (1 + width * 4));
  const halfW = (width - 1) / 2;
  const halfH = (height - 1) / 2;
  const cornerRadius = width * 0.22;

  for (let y = 0; y < height; y++) {
    const rowStart = y * (1 + width * 4);
    raw[rowStart] = 0; // filter type 0
    const ny = (y / (height - 1)) * 2 - 1;

    for (let x = 0; x < width; x++) {
      const nx = (x / (width - 1)) * 2 - 1;
      const dx = Math.max(Math.abs(x - halfW) - (halfW - cornerRadius), 0);
      const dy = Math.max(Math.abs(y - halfH) - (halfH - cornerRadius), 0);
      const edgeDist = Math.hypot(dx, dy) - cornerRadius;

      const idx = rowStart + 1 + x * 4;
      if (edgeDist > 0.75) {
        raw[idx] = 0;
        raw[idx + 1] = 0;
        raw[idx + 2] = 0;
        raw[idx + 3] = 0;
        continue;
      }

      const alpha = edgeDist > -0.75 ? Math.round(255 * Math.max(0, Math.min(1, 0.75 - edgeDist))) : 255;

      // Deep ocean navy gradient background
      const t = (nx + 1) * 0.25 + (ny + 1) * 0.25;
      let r = Math.round(9 + t * 10);
      let g = Math.round(17 + t * 24);
      let b = Math.round(30 + t * 38);

      // Upper cyan crest wave + lower teal wave
      const wave1 = Math.sin(nx * 2.8 - 0.3) * 0.16 - 0.12;
      const wave2 = Math.sin(nx * 2.8 + 0.5) * 0.16 + 0.22;
      const distWave1 = Math.abs(ny - wave1);
      const distWave2 = Math.abs(ny - wave2);

      if (Math.abs(nx) < 0.72) {
        if (distWave1 < 0.095) {
          const wAlpha = Math.min(1, (0.095 - distWave1) / 0.03);
          r = Math.round(r * (1 - wAlpha) + 34 * wAlpha);
          g = Math.round(g * (1 - wAlpha) + 211 * wAlpha);
          b = Math.round(b * (1 - wAlpha) + 238 * wAlpha);
        } else if (distWave2 < 0.085) {
          const wAlpha = Math.min(1, (0.085 - distWave2) / 0.03);
          r = Math.round(r * (1 - wAlpha) + 14 * wAlpha);
          g = Math.round(g * (1 - wAlpha) + 165 * wAlpha);
          b = Math.round(b * (1 - wAlpha) + 233 * wAlpha);
        }
      }

      raw[idx] = r;
      raw[idx + 1] = g;
      raw[idx + 2] = b;
      raw[idx + 3] = alpha;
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
  if (!fs.existsSync(iconFile)) {
    fs.mkdirSync(path.dirname(iconFile), { recursive: true });
    fs.writeFileSync(iconFile, generateSeaIconPng(128, 128));
  }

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
