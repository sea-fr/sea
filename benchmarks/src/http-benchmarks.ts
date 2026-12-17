import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { performance } from 'node:perf_hooks';
import {
  renderDocumentToReadableStream,
  renderToDocument,
  ssrAttr,
  ssrClassAttr,
  ssrEach,
  ssrIf,
  ssrText,
} from '@sea/server';
import type { BenchmarkMetric } from './harness';

interface ProductItem {
  id: number;
  name: string;
  price: number;
  inStock: boolean;
  tags: string[];
}

function SimpleCard(props: { title: string; count: number }): string {
  let out = '<div class="card">';
  out += '<h2>';
  out += ssrText(props.title);
  out += '</h2>';
  out += '<p>Count: ';
  out += ssrText(props.count);
  out += '</p>';
  out += '</div>';
  return out;
}

function ComplexCatalog(props: { storeName: string; products: ProductItem[] }): string {
  let out = '<section class="catalog" data-sea-scope="c123">';
  out += '<header><h1>';
  out += ssrText(props.storeName);
  out += '</h1></header>';

  out += '<ul class="product-list">';
  out += ssrEach(
    props.products,
    (itemSig, indexSig) => {
      const p = itemSig.get();
      const i = indexSig.get();
      let row = '<li';
      row += ssrClassAttr('item', [['out-of-stock', !p.inStock]]);
      row += ssrAttr('data-id', p.id);
      row += '>';
      row += `<span>#${ssrText(i + 1)}: ${ssrText(p.name)}</span>`;
      row += `<strong>$${ssrText(p.price.toFixed(2))}</strong>`;

      row += ssrIf(
        p.inStock ? 0 : 1,
        [
          () => '<span class="badge in">Available</span>',
          () => '<span class="badge out">Sold Out</span>',
        ]
      );

      row += '</li>';
      return row;
    },
    () => '<li>No products in catalog</li>'
  );
  out += '</ul></section>';
  return out;
}

function generateProducts(count: number): ProductItem[] {
  const items: ProductItem[] = [];
  for (let i = 1; i <= count; i++) {
    items.push({
      id: i,
      name: `Product SKU-${i * 137}`,
      price: (i * 9.99) % 500 + 1,
      inStock: i % 4 !== 0,
      tags: ['benchmark', 'sea', i % 2 === 0 ? 'even' : 'odd'],
    });
  }
  return items;
}

const catalogProducts = generateProducts(100);

export interface HttpBenchmarkServer {
  server: http.Server;
  baseUrl: string;
  close: () => Promise<void>;
}

export function startBenchmarkServer(): Promise<HttpBenchmarkServer> {
  return new Promise((resolve, reject) => {
    const server = http.createServer(async (req, res) => {
      const url = req.url ?? '/';

      if (url === '/api/ping') {
        const body = JSON.stringify({ ok: true, timestamp: Date.now() });
        res.writeHead(200, {
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(body),
          Connection: 'keep-alive',
        });
        res.end(body);
        return;
      }

      if (url === '/ssr/simple') {
        const html = renderToDocument({
          component: SimpleCard,
          props: { title: 'Real HTTP Benchmark', count: 42 },
          title: 'Sea Simple SSR',
        });
        res.writeHead(200, {
          'Content-Type': 'text/html; charset=utf-8',
          'Content-Length': Buffer.byteLength(html),
          Connection: 'keep-alive',
        });
        res.end(html);
        return;
      }

      if (url === '/ssr/complex') {
        const html = renderToDocument({
          component: ComplexCatalog,
          props: { storeName: 'Flagship Store', products: catalogProducts },
          title: 'Sea Complex Catalog SSR',
        });
        res.writeHead(200, {
          'Content-Type': 'text/html; charset=utf-8',
          'Content-Length': Buffer.byteLength(html),
          Connection: 'keep-alive',
        });
        res.end(html);
        return;
      }

      if (url === '/ssr/stream') {
        const stream = renderDocumentToReadableStream({
          component: SimpleCard,
          props: { title: 'Streaming SSR Benchmark', count: 99 },
          title: 'Sea Streaming SSR',
        });
        const reader = stream.getReader();
        res.writeHead(200, {
          'Content-Type': 'text/html; charset=utf-8',
          'Transfer-Encoding': 'chunked',
          Connection: 'keep-alive',
        });
        try {
          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            res.write(value);
          }
        } finally {
          res.end();
        }
        return;
      }

      res.writeHead(404, { 'Content-Type': 'text/plain' });
      res.end('Not Found');
    });

    server.listen(0, '127.0.0.1', () => {
      const addr = server.address() as AddressInfo;
      const baseUrl = `http://127.0.0.1:${addr.port}`;
      resolve({
        server,
        baseUrl,
        close: () =>
          new Promise<void>((resClose) => {
            server.closeAllConnections?.();
            server.close(() => resClose());
          }),
      });
    });

    server.on('error', reject);
  });
}

interface LoadTestOptions {
  name: string;
  url: string;
  concurrency: number;
  totalRequests: number;
  warmupRequests: number;
}

function sendHttpRequest(
  url: string,
  agent: http.Agent
): Promise<{ statusCode: number; durationMs: number; bytes: number }> {
  return new Promise((resolve, reject) => {
    const start = performance.now();
    const req = http.get(url, { agent }, (res) => {
      let bytes = 0;
      res.on('data', (chunk) => {
        bytes += chunk.length;
      });
      res.on('end', () => {
        const durationMs = performance.now() - start;
        resolve({
          statusCode: res.statusCode ?? 0,
          durationMs,
          bytes,
        });
      });
      res.on('error', reject);
    });
    req.on('error', reject);
  });
}

async function runHttpWorkerPool(
  url: string,
  agent: http.Agent,
  totalRequests: number,
  concurrency: number
): Promise<number[]> {
  const latencies: number[] = [];
  let remaining = totalRequests;

  async function worker(): Promise<void> {
    while (remaining > 0) {
      remaining--;
      const res = await sendHttpRequest(url, agent);
      if (res.statusCode !== 200) {
        throw new Error(`HTTP request failed with status ${res.statusCode}`);
      }
      latencies.push(res.durationMs);
    }
  }

  const workers = Array.from({ length: concurrency }, () => worker());
  await Promise.all(workers);
  return latencies;
}

export async function measureHttpThroughput(opts: LoadTestOptions): Promise<BenchmarkMetric> {
  const agent = new http.Agent({
    keepAlive: true,
    maxSockets: opts.concurrency * 2,
    keepAliveMsecs: 10000,
  });

  try {
    // 1. Warm-up phase
    if (opts.warmupRequests > 0) {
      await runHttpWorkerPool(opts.url, agent, opts.warmupRequests, Math.min(opts.concurrency, 10));
    }

    if (globalThis.gc) {
      globalThis.gc();
    }

    const heapBefore = process.memoryUsage ? process.memoryUsage().heapUsed : 0;
    const startTotal = performance.now();

    // 2. Measured load phase
    const latencies = await runHttpWorkerPool(
      opts.url,
      agent,
      opts.totalRequests,
      opts.concurrency
    );

    const endTotal = performance.now();
    const totalTimeMs = endTotal - startTotal;

    const heapAfter = process.memoryUsage ? process.memoryUsage().heapUsed : 0;
    const heapDeltaMb = Math.max(0, (heapAfter - heapBefore) / (1024 * 1024));

    // Sort latencies for percentile calculation
    latencies.sort((a, b) => a - b);
    const sum = latencies.reduce((acc, v) => acc + v, 0);
    const meanMs = sum / latencies.length;
    const medianMs =
      latencies.length % 2 === 0
        ? (latencies[latencies.length / 2 - 1]! + latencies[latencies.length / 2]!) / 2
        : latencies[Math.floor(latencies.length / 2)]!;
    const minMs = latencies[0] ?? 0;
    const maxMs = latencies[latencies.length - 1] ?? 0;

    const p95 = latencies[Math.floor(latencies.length * 0.95)] ?? maxMs;
    const p99 = latencies[Math.floor(latencies.length * 0.99)] ?? maxMs;

    const variance =
      latencies.reduce((acc, v) => acc + Math.pow(v - meanMs, 2), 0) / latencies.length;
    const stdDevMs = Math.sqrt(variance);
    const opsPerSec = totalTimeMs > 0 ? (opts.totalRequests * 1000) / totalTimeMs : 0;

    return {
      name: opts.name,
      category: 'HTTP',
      samplesMs: latencies,
      meanMs,
      medianMs,
      minMs,
      maxMs,
      stdDevMs,
      opsPerSec,
      heapDeltaMb,
      details: {
        p50: Number(medianMs.toFixed(3)),
        p95: Number(p95.toFixed(3)),
        p99: Number(p99.toFixed(3)),
        concurrency: opts.concurrency,
        totalRequests: opts.totalRequests,
      },
    };
  } finally {
    agent.destroy();
  }
}

export async function runHttpBenchmarks(): Promise<BenchmarkMetric[]> {
  const serverInstance = await startBenchmarkServer();
  const metrics: BenchmarkMetric[] = [];

  try {
    const { baseUrl } = serverInstance;

    // 1. JSON Endpoint Baseline
    const jsonMetric = await measureHttpThroughput({
      name: 'HTTP: JSON Baseline (/api/ping)',
      url: `${baseUrl}/api/ping`,
      concurrency: 25,
      totalRequests: 2000,
      warmupRequests: 200,
    });
    metrics.push(jsonMetric);

    // 2. SSR Simple Page
    const simpleMetric = await measureHttpThroughput({
      name: 'HTTP: SSR Simple Document (/ssr/simple)',
      url: `${baseUrl}/ssr/simple`,
      concurrency: 25,
      totalRequests: 2000,
      warmupRequests: 200,
    });
    metrics.push(simpleMetric);

    // 3. SSR Complex Catalog (100 rows with each, if, classAttr)
    const complexMetric = await measureHttpThroughput({
      name: 'HTTP: SSR Complex Catalog 100-Items (/ssr/complex)',
      url: `${baseUrl}/ssr/complex`,
      concurrency: 20,
      totalRequests: 800,
      warmupRequests: 100,
    });
    metrics.push(complexMetric);

    // 4. SSR Streaming Document
    const streamMetric = await measureHttpThroughput({
      name: 'HTTP: SSR Streaming Chunked (/ssr/stream)',
      url: `${baseUrl}/ssr/stream`,
      concurrency: 20,
      totalRequests: 800,
      warmupRequests: 100,
    });
    metrics.push(streamMetric);
  } finally {
    await serverInstance.close();
  }

  return metrics;
}
