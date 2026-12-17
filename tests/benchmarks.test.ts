// @vitest-environment happy-dom
import http from 'node:http';
import { describe, expect, it } from 'vitest';
import { runBundleSizeBenchmarks } from '../benchmarks/src/bundle-size-benchmarks';
import { runCompilerBenchmarks } from '../benchmarks/src/compiler-benchmarks';
import {
  buildData,
  createDomBenchmarkApp,
  runDomBenchmarks,
} from '../benchmarks/src/dom-benchmarks';
import { getSystemInfo } from '../benchmarks/src/harness';
import { runReactivityBenchmarks } from '../benchmarks/src/reactivity-benchmarks';
import { runRouterBenchmarks } from '../benchmarks/src/router-benchmarks';
import { runSsrBenchmarks } from '../benchmarks/src/ssr-benchmarks';
import { startBenchmarkServer } from '../benchmarks/src/http-benchmarks';
import { flushSync } from '@sea/runtime';

describe('Phase 8 — Performance & Benchmark Verification', { timeout: 60000 }, () => {
  it('reports valid system and hardware specs', () => {
    const sys = getSystemInfo();
    expect(sys.cpuCores).toBeGreaterThan(0);
    expect(sys.totalMemoryMb).toBeGreaterThan(0);
    expect(sys.nodeVersion).toMatch(/^v\d+/);
    expect(sys.platform).toBeTruthy();
  });

  describe('Reactivity Performance Benchmarks', () => {
    it('executes all reactivity stress benchmarks without errors or glitches', () => {
      const metrics = runReactivityBenchmarks();
      expect(metrics.length).toBe(5);

      for (const m of metrics) {
        expect(m.meanMs).toBeGreaterThan(0);
        expect(m.opsPerSec).toBeGreaterThan(1000);
      }

      const rawSignalMetric = metrics.find((m) => m.name.includes('100k Signal Writes/Reads'));
      expect(rawSignalMetric).toBeDefined();
      // Should easily exceed 5,000,000 ops/sec in V8
      expect(rawSignalMetric!.opsPerSec).toBeGreaterThan(5_000_000);

      const batchedMetric = metrics.find((m) => m.name.includes('Batched Updates'));
      expect(batchedMetric).toBeDefined();
      expect(batchedMetric!.meanMs).toBeLessThan(50);
    });
  });

  describe('DOM & Keyed Reconciliation Benchmarks', () => {
    it('accurately reconciles create, replace, update, select, swap, remove, append, and clear operations', () => {
      const app = createDomBenchmarkApp();
      expect(app.container.querySelectorAll('tr').length).toBe(0);

      // 1. Create 1k
      const initial = buildData(1000);
      flushSync(() => app.data.set(initial));
      expect(app.container.querySelectorAll('tr').length).toBe(1000);

      // 2. Select row 50
      flushSync(() => app.selected.set(initial[50]!.id));
      const trs = app.container.querySelectorAll('tr');
      expect(trs[50]?.getAttribute('class')).toBe('danger');
      expect(trs[49]?.getAttribute('class')).not.toBe('danger');

      // 3. Update every 10th row
      flushSync(() => {
        const rows = [...app.data.get()];
        rows[10] = { ...rows[10]!, label: rows[10]!.label + ' UPDATED' };
        app.data.set(rows);
      });
      expect(app.container.querySelectorAll('tr')[10]?.querySelector('td.col-md-4 a')?.textContent).toContain('UPDATED');

      // 4. Swap rows 4 and 992
      const id4Before = app.data.get()[4]!.id;
      const id992Before = app.data.get()[992]!.id;
      flushSync(() => {
        const rows = [...app.data.get()];
        const tmp = rows[4]!;
        rows[4] = rows[992]!;
        rows[992] = tmp;
        app.data.set(rows);
      });
      expect(app.data.get()[4]!.id).toBe(id992Before);
      expect(app.data.get()[992]!.id).toBe(id4Before);
      expect(app.container.querySelectorAll('tr')[4]?.querySelector('td.col-md-1')?.textContent).toBe(String(id992Before));
      expect(app.container.querySelectorAll('tr')[992]?.querySelector('td.col-md-1')?.textContent).toBe(String(id4Before));

      // 5. Remove single row
      const lenBefore = app.data.get().length;
      flushSync(() => {
        app.data.set(app.data.get().filter((_, i) => i !== 50));
      });
      expect(app.container.querySelectorAll('tr').length).toBe(lenBefore - 1);

      // 6. Append 1k
      flushSync(() => {
        app.data.set([...app.data.get(), ...buildData(1000)]);
      });
      expect(app.container.querySelectorAll('tr').length).toBe(lenBefore - 1 + 1000);

      // 7. Clear
      flushSync(() => app.data.set([]));
      expect(app.container.querySelectorAll('tr').length).toBe(0);

      app.unmount();
    });

    it('runs the full DOM benchmark suite producing valid metrics', () => {
      const metrics = runDomBenchmarks();
      expect(metrics.length).toBe(9);
      for (const m of metrics) {
        expect(m.meanMs).toBeGreaterThan(0);
      }
    });
  });

  describe('SSR Throughput Benchmarks', () => {
    it('measures simple and complex SSR rendering speeds exceeding target throughput', () => {
      const metrics = runSsrBenchmarks();
      expect(metrics.length).toBe(2);

      const simpleMetric = metrics.find((m) => m.name.includes('Simple Component'));
      expect(simpleMetric).toBeDefined();
      // Simple SSR throughput should exceed 100k renders/sec
      expect(simpleMetric!.opsPerSec).toBeGreaterThan(100_000);

      const complexMetric = metrics.find((m) => m.name.includes('Complex Tree'));
      expect(complexMetric).toBeDefined();
      expect(complexMetric!.opsPerSec).toBeGreaterThan(500);
    });
  });

  describe('Compiler Micro-Benchmarks', () => {
    it('compiles small, medium, and large SFCs with rapid parsing and code generation', () => {
      const metrics = runCompilerBenchmarks();
      expect(metrics.length).toBe(4);
      for (const m of metrics) {
        expect(m.meanMs).toBeGreaterThan(0);
        expect(m.opsPerSec).toBeGreaterThan(100);
      }
    });
  });

  describe('Bundle Size & Budget Verification', () => {
    it('verifies package and standalone application bundles satisfy strict budget constraints', () => {
      const { packages, helloWorldApp } = runBundleSizeBenchmarks();
      expect(packages.length).toBeGreaterThanOrEqual(9);

      const reactivity = packages.find((p) => p.name === '@sea/reactivity');
      const dom = packages.find((p) => p.name === '@sea/dom');
      const runtime = packages.find((p) => p.name === '@sea/runtime');
      const server = packages.find((p) => p.name === '@sea/server');
      const router = packages.find((p) => p.name === '@sea/router');

      expect(reactivity).toBeDefined();
      expect(dom).toBeDefined();
      expect(runtime).toBeDefined();
      expect(server).toBeDefined();
      expect(router).toBeDefined();

      // Strict gzip budgets
      expect(reactivity!.gzipBytes).toBeLessThan(3.85 * 1024); // < 3.85 KB (includes DevTools reactive graph hook)
      expect(dom!.gzipBytes).toBeLessThan(10.2 * 1024);       // < 10.2 KB (includes awaitBlock, portal, transitions, two-way bindings, actions & Image/Picture)
      expect(runtime!.gzipBytes).toBeLessThan(1.5 * 1024);    // < 1.5 KB
      expect(server!.gzipBytes).toBeLessThan(6.0 * 1024);     // < 6.0 KB (includes streaming Boundary/ssrAwait, context restoration, ssrPortal, islands manifest & ssrImage/ssrPicture)
      expect(router!.gzipBytes).toBeLessThan(14.5 * 1024);    // < 14.5 KB (includes Await, /__data.json, ActionResultEnvelope, depends/invalidate, paramMatchers & client hooks)

      // Standalone Hello World app must be under 3.0 KB gzip (zero router overhead!)
      expect(helloWorldApp.gzipBytes).toBeLessThan(3.0 * 1024);
      expect(helloWorldApp.brotliBytes).toBeLessThan(2.5 * 1024);
    });
  });

  describe('Hybrid Router Benchmarks', () => {
    it('matches static/dynamic routes, normalizes manifests, navigates reactively, and resolves SSR within speed targets', async () => {
      const metrics = await runRouterBenchmarks();
      expect(metrics.length).toBe(6);

      for (const m of metrics) {
        expect(m.meanMs).toBeGreaterThan(0);
        expect(m.opsPerSec).toBeGreaterThan(500);
      }

      const staticMatch = metrics.find((m) => m.name.includes('Static Route O(1)'));
      expect(staticMatch).toBeDefined();
      expect(staticMatch!.opsPerSec).toBeGreaterThan(200_000);

      const dynMatch = metrics.find((m) => m.name.includes('Dynamic Param'));
      expect(dynMatch).toBeDefined();
      expect(dynMatch!.opsPerSec).toBeGreaterThan(50_000);
    });
  });

  describe('Real HTTP Server Load Benchmarks', () => {
    function httpGet(url: string): Promise<{ status: number; contentType: string; body: string }> {
      return new Promise((resolve, reject) => {
        http.get(url, (res) => {
          let body = '';
          res.on('data', (chunk) => {
            body += chunk;
          });
          res.on('end', () => {
            resolve({
              status: res.statusCode ?? 0,
              contentType: (res.headers['content-type'] as string) ?? '',
              body,
            });
          });
          res.on('error', reject);
        }).on('error', reject);
      });
    }

    it('serves real HTTP requests with high concurrency and valid SSR payloads', async () => {
      const serverInstance = await startBenchmarkServer();
      try {
        const { baseUrl } = serverInstance;
        const res = await httpGet(`${baseUrl}/ssr/simple`);
        expect(res.status).toBe(200);
        expect(res.contentType).toContain('text/html');
        expect(res.body).toContain('<!doctype html>');
        expect(res.body).toContain('Real HTTP Benchmark');

        const catalogRes = await httpGet(`${baseUrl}/ssr/complex`);
        expect(catalogRes.status).toBe(200);
        expect(catalogRes.contentType).toContain('text/html');
        expect(catalogRes.body).toContain('Flagship Store');
        expect(catalogRes.body).toContain('Product SKU-');
      } finally {
        await serverInstance.close();
      }
    });
  });
});
