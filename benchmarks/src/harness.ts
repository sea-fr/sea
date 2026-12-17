import os from 'node:os';
import { performance } from 'node:perf_hooks';

export interface SystemInfo {
  cpuModel: string;
  cpuCores: number;
  totalMemoryMb: number;
  platform: string;
  arch: string;
  nodeVersion: string;
  v8Version: string;
}

export function getSystemInfo(): SystemInfo {
  const cpus = os.cpus();
  const cpuModel = cpus.length > 0 ? cpus[0]!.model.trim() : 'Unknown CPU';
  return {
    cpuModel,
    cpuCores: cpus.length,
    totalMemoryMb: Math.round(os.totalmem() / (1024 * 1024)),
    platform: os.platform(),
    arch: os.arch(),
    nodeVersion: process.version,
    v8Version: process.versions.v8,
  };
}

export interface BenchmarkOptions {
  /** Number of unmeasured warm-up runs. Defaults to 2. */
  warmupRuns?: number;
  /** Number of measured sample runs. Defaults to 5. */
  sampleRuns?: number;
  /** Operations per run (for calculating ops/sec). Defaults to 1. */
  opsPerRun?: number;
}

export interface BenchmarkMetric {
  name: string;
  category: 'DOM' | 'Reactivity' | 'SSR' | 'Compiler' | 'Router' | 'Bundle' | 'HTTP';
  samplesMs: number[];
  meanMs: number;
  medianMs: number;
  minMs: number;
  maxMs: number;
  stdDevMs: number;
  opsPerSec: number;
  heapDeltaMb: number;
  details?: Record<string, string | number>;
}

export function runBenchmark(
  name: string,
  category: BenchmarkMetric['category'],
  fn: () => void | Promise<void>,
  options: BenchmarkOptions = {}
): Promise<BenchmarkMetric> | BenchmarkMetric {
  const warmup = options.warmupRuns ?? 2;
  const samples = options.sampleRuns ?? 5;
  const opsPerRun = options.opsPerRun ?? 1;

  // Detect async vs sync
  const testRes = fn();
  if (testRes && typeof (testRes as Promise<void>).then === 'function') {
    return (async () => {
      await testRes;
      // Remaining warmup
      for (let i = 1; i < warmup; i++) {
        await fn();
      }

      if (globalThis.gc) {
        globalThis.gc();
      }

      const heapBefore = process.memoryUsage ? process.memoryUsage().heapUsed : 0;
      const sampleTimings: number[] = [];

      for (let i = 0; i < samples; i++) {
        const start = performance.now();
        await fn();
        const end = performance.now();
        sampleTimings.push(end - start);
      }

      const heapAfter = process.memoryUsage ? process.memoryUsage().heapUsed : 0;
      const heapDeltaMb = Math.max(0, (heapAfter - heapBefore) / (1024 * 1024));

      return calculateMetrics(name, category, sampleTimings, opsPerRun, heapDeltaMb);
    })();
  }

  // Synchronous execution path
  for (let i = 1; i < warmup; i++) {
    fn();
  }

  if (globalThis.gc) {
    globalThis.gc();
  }

  const heapBefore = process.memoryUsage ? process.memoryUsage().heapUsed : 0;
  const sampleTimings: number[] = [];

  for (let i = 0; i < samples; i++) {
    const start = performance.now();
    fn();
    const end = performance.now();
    sampleTimings.push(end - start);
  }

  const heapAfter = process.memoryUsage ? process.memoryUsage().heapUsed : 0;
  const heapDeltaMb = Math.max(0, (heapAfter - heapBefore) / (1024 * 1024));

  return calculateMetrics(name, category, sampleTimings, opsPerRun, heapDeltaMb);
}

function calculateMetrics(
  name: string,
  category: BenchmarkMetric['category'],
  samples: number[],
  opsPerRun: number,
  heapDeltaMb: number
): BenchmarkMetric {
  const sorted = [...samples].sort((a, b) => a - b);
  const sum = sorted.reduce((acc, val) => acc + val, 0);
  const meanMs = sum / sorted.length;
  const medianMs =
    sorted.length % 2 === 0
      ? (sorted[sorted.length / 2 - 1]! + sorted[sorted.length / 2]!) / 2
      : sorted[Math.floor(sorted.length / 2)]!;
  const minMs = sorted[0]!;
  const maxMs = sorted[sorted.length - 1]!;

  const variance =
    sorted.reduce((acc, val) => acc + Math.pow(val - meanMs, 2), 0) / sorted.length;
  const stdDevMs = Math.sqrt(variance);
  const opsPerSec = meanMs > 0 ? (opsPerRun * 1000) / meanMs : 0;

  return {
    name,
    category,
    samplesMs: sorted,
    meanMs,
    medianMs,
    minMs,
    maxMs,
    stdDevMs,
    opsPerSec,
    heapDeltaMb,
  };
}

export function formatMarkdownTable(metrics: BenchmarkMetric[]): string {
  const lines: string[] = [
    '| Benchmark | Category | Mean (ms) | Median (ms) | Min (ms) | Max (ms) | Ops / sec | Heap Δ (MB) |',
    '| :--- | :--- | :---: | :---: | :---: | :---: | :---: | :---: |',
  ];

  for (const m of metrics) {
    const opsStr =
      m.opsPerSec >= 1000
        ? `${(m.opsPerSec / 1000).toFixed(1)}k`
        : m.opsPerSec.toFixed(0);
    lines.push(
      `| **${m.name}** | ${m.category} | ${m.meanMs.toFixed(2)} | ${m.medianMs.toFixed(2)} | ${m.minMs.toFixed(2)} | ${m.maxMs.toFixed(2)} | ${opsStr} | ${m.heapDeltaMb.toFixed(2)} |`
    );
  }

  return lines.join('\n');
}
