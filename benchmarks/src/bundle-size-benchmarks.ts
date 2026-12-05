import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';
import esbuild from 'esbuild';
import type { BenchmarkMetric } from './harness';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

export interface PackageSizeInfo {
  name: string;
  rawBytes: number;
  minBytes: number;
  gzipBytes: number;
  brotliBytes: number;
}

export function measureBufferSizes(code: string): {
  rawBytes: number;
  minBytes: number;
  gzipBytes: number;
  brotliBytes: number;
} {
  const rawBytes = Buffer.byteLength(code, 'utf8');
  const minified = esbuild.transformSync(code, {
    loader: 'js',
    minify: true,
    target: 'es2022',
  }).code;
  const minBytes = Buffer.byteLength(minified, 'utf8');
  const gzipBytes = zlib.gzipSync(minified, { level: 9 }).length;
  const brotliBytes = zlib.brotliCompressSync
    ? zlib.brotliCompressSync(minified).length
    : 0;

  return { rawBytes, minBytes, gzipBytes, brotliBytes };
}

export function runBundleSizeBenchmarks(): {
  packages: PackageSizeInfo[];
  metrics: BenchmarkMetric[];
  helloWorldApp: PackageSizeInfo;
} {
  const packageNames = [
    'reactivity',
    'dom',
    'runtime',
    'server',
    'compiler',
    'interop',
    'router',
    'shared',
    'types',
  ];

  const packages: PackageSizeInfo[] = [];

  for (const name of packageNames) {
    const distFile = path.join(repoRoot, 'packages', name, 'dist', 'index.mjs');
    if (!fs.existsSync(distFile)) continue;
    const content = fs.readFileSync(distFile, 'utf8');
    const sizes = measureBufferSizes(content);
    packages.push({
      name: `@sea/${name}`,
      ...sizes,
    });
  }

  // Measure a standalone minimal "Hello World" application bundle
  const helloWorldEntry = `
import { mount, signal } from '@sea/runtime';

function Hello() {
  const count = signal(0);
  const div = document.createElement('div');
  div.textContent = 'Hello Sea';
  return div;
}

mount(Hello, document.body);
`;

  const bundled = esbuild.buildSync({
    stdin: {
      contents: helloWorldEntry,
      resolveDir: path.join(repoRoot, 'packages', 'runtime'),
      loader: 'ts',
    },
    bundle: true,
    minify: true,
    treeShaking: true,
    format: 'esm',
    target: 'es2022',
    write: false,
  });

  const helloCode = bundled.outputFiles[0]!.text;
  const helloSizes = measureBufferSizes(helloCode);
  const helloWorldApp: PackageSizeInfo = {
    name: 'Standalone Hello World App',
    ...helloSizes,
  };

  const toMetric = (metricName: string, info: PackageSizeInfo): BenchmarkMetric => ({
    name: metricName,
    category: 'Bundle',
    samplesMs: [info.gzipBytes],
    meanMs: info.gzipBytes / 1024,
    medianMs: info.minBytes / 1024,
    minMs: info.brotliBytes / 1024,
    maxMs: info.rawBytes / 1024,
    stdDevMs: 0,
    opsPerSec: 0,
    heapDeltaMb: 0,
    details: {
      rawKb: (info.rawBytes / 1024).toFixed(2),
      minKb: (info.minBytes / 1024).toFixed(2),
      gzipKb: (info.gzipBytes / 1024).toFixed(2),
      brotliKb: (info.brotliBytes / 1024).toFixed(2),
    },
  });

  const metrics: BenchmarkMetric[] = [
    ...packages.map((pkg) => toMetric(`Bundle: ${pkg.name}`, pkg)),
    toMetric('Bundle: Standalone Hello World', helloWorldApp),
  ];

  return { packages, metrics, helloWorldApp };
}
