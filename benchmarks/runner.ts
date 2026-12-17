#!/usr/bin/env node
import { GlobalWindow } from 'happy-dom';
import { runBundleSizeBenchmarks } from './src/bundle-size-benchmarks.ts';
import { runCompilerBenchmarks } from './src/compiler-benchmarks.ts';
import { formatMarkdownTable, getSystemInfo } from './src/harness.ts';
import { runHttpBenchmarks } from './src/http-benchmarks.ts';
import { runReactivityBenchmarks } from './src/reactivity-benchmarks.ts';
import { runRouterBenchmarks } from './src/router-benchmarks.ts';
import { runSsrBenchmarks } from './src/ssr-benchmarks.ts';

// Register Happy DOM globals for DOM benchmarks
const happyWindow = new GlobalWindow();
const g = globalThis as Record<string, unknown>;
g.window = happyWindow;
g.document = happyWindow.document;
g.DocumentFragment = happyWindow.DocumentFragment;
g.Node = happyWindow.Node;
g.Element = happyWindow.Element;
g.HTMLElement = happyWindow.HTMLElement;
g.HTMLTableRowElement = happyWindow.HTMLTableRowElement;
g.HTMLAnchorElement = happyWindow.HTMLAnchorElement;
g.customElements = happyWindow.customElements;
g.CustomEvent = happyWindow.CustomEvent;

const args = process.argv.slice(2);
const filter = (args[0] ?? '').toLowerCase();

const sys = getSystemInfo();
console.log('='.repeat(78));
console.log('🌊 SEA FRAMEWORK — OFFICIAL BENCHMARK SUITE');
console.log('='.repeat(78));
console.log(`Node: ${sys.nodeVersion} (V8 ${sys.v8Version}) | OS: ${sys.platform} (${sys.arch})`);
console.log(`CPU:  ${sys.cpuModel} (${sys.cpuCores} cores) | Memory: ${sys.totalMemoryMb} MB`);
console.log('='.repeat(78));
console.log('');

const allMetrics = [];

// 1. Reactivity Benchmarks
if (!filter || filter.includes('react') || filter === 'all') {
  console.log('⚡ Running Reactivity Benchmarks...');
  const reactMetrics = runReactivityBenchmarks();
  allMetrics.push(...reactMetrics);
}

// 2. DOM Benchmarks
if (!filter || filter.includes('dom') || filter === 'all') {
  console.log('🖥️  Running DOM & Keyed Reconciliation Benchmarks...');
  const { runDomBenchmarks } = await import('./src/dom-benchmarks.ts');
  const domMetrics = runDomBenchmarks();
  allMetrics.push(...domMetrics);
}

// 3. SSR Benchmarks
if (!filter || filter.includes('ssr') || filter.includes('server') || filter === 'all') {
  console.log('🚀 Running SSR Throughput Benchmarks...');
  const ssrMetrics = runSsrBenchmarks();
  allMetrics.push(...ssrMetrics);
}

// 4. Compiler Benchmarks
if (!filter || filter.includes('comp') || filter === 'all') {
  console.log('⚙️  Running Compiler Micro-Benchmarks...');
  const compMetrics = runCompilerBenchmarks();
  allMetrics.push(...compMetrics);
}

// 5. Router Benchmarks
if (!filter || filter.includes('rout') || filter === 'all') {
  console.log('🧭 Running Hybrid Router Benchmarks...');
  const routerMetrics = await runRouterBenchmarks();
  allMetrics.push(...routerMetrics);
}

// 6. Bundle Size Benchmarks
if (!filter || filter.includes('bundle') || filter.includes('size') || filter === 'all') {
  console.log('📦 Auditing Package & Application Bundle Sizes...');
  const { packages, metrics, helloWorldApp } = runBundleSizeBenchmarks();
  allMetrics.push(...metrics);

  console.log('\n--- BUNDLE SIZE AUDIT ---');
  for (const pkg of packages) {
    const rawKb = (pkg.rawBytes / 1024).toFixed(2);
    const minKb = (pkg.minBytes / 1024).toFixed(2);
    const gzipKb = (pkg.gzipBytes / 1024).toFixed(2);
    const brotliKb = (pkg.brotliBytes / 1024).toFixed(2);
    console.log(
      `  • ${pkg.name.padEnd(20)} : raw ${rawKb.padStart(6)} KB | min ${minKb.padStart(6)} KB | gzip ${gzipKb.padStart(5)} KB | brotli ${brotliKb.padStart(5)} KB`
    );
  }
  const hRaw = (helloWorldApp.rawBytes / 1024).toFixed(2);
  const hMin = (helloWorldApp.minBytes / 1024).toFixed(2);
  const hGzip = (helloWorldApp.gzipBytes / 1024).toFixed(2);
  const hBrotli = (helloWorldApp.brotliBytes / 1024).toFixed(2);
  console.log(
    `  ⭐ ${helloWorldApp.name.padEnd(20)} : raw ${hRaw.padStart(6)} KB | min ${hMin.padStart(6)} KB | gzip ${hGzip.padStart(5)} KB | brotli ${hBrotli.padStart(5)} KB`
  );
  console.log('');
}

// 7. HTTP Load Benchmarks
if (!filter || filter.includes('http') || filter === 'all') {
  console.log('🌐 Running Real HTTP Server Load Benchmarks...');
  const httpMetrics = await runHttpBenchmarks();
  allMetrics.push(...httpMetrics);

  console.log('\n--- HTTP LATENCY PERCENTILES ---');
  for (const m of httpMetrics) {
    if (m.details) {
      console.log(
        `  • ${m.name.padEnd(48)} : p50 ${String(m.details.p50).padStart(6)} ms | p95 ${String(m.details.p95).padStart(6)} ms | p99 ${String(m.details.p99).padStart(6)} ms | ${m.opsPerSec.toFixed(0)} req/s`
      );
    }
  }
  console.log('');
}

console.log('--- DETAILED RESULTS (High-Resolution performance.now()) ---\n');
console.log(formatMarkdownTable(allMetrics));
console.log('\n✅ Benchmark suite completed successfully.');
