import {
  renderToString,
  ssrAttr,
  ssrClassAttr,
  ssrComponent,
  ssrEach,
  ssrIf,
  ssrText,
} from '@sea/server';
import { runBenchmark, type BenchmarkMetric } from './harness';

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

interface ProductItem {
  id: number;
  name: string;
  price: number;
  inStock: boolean;
  tags: string[];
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
  out += '</ul>';

  out += ssrComponent(SimpleCard, { title: 'Store Summary', count: props.products.length });
  out += '</section>';
  return out;
}

export function runSsrBenchmarks(): BenchmarkMetric[] {
  const metrics: BenchmarkMetric[] = [];

  // 1. Simple component SSR throughput (10,000 renders)
  metrics.push(
    runBenchmark(
      'SSR: Simple Component (10k renders)',
      'SSR',
      () => {
        for (let i = 0; i < 10_000; i++) {
          renderToString(() => SimpleCard({ title: 'Welcome to Sea', count: i }));
        }
      },
      { warmupRuns: 2, sampleRuns: 5, opsPerRun: 10_000 }
    ) as BenchmarkMetric
  );

  // 2. Complex nested component tree with 100 items each (1,000 renders)
  const sampleProducts: ProductItem[] = Array.from({ length: 100 }, (_, idx) => ({
    id: idx + 1,
    name: `High-Performance Widget ${idx + 1}`,
    price: 19.99 + (idx % 50),
    inStock: idx % 3 !== 0,
    tags: ['fast', 'reactive', 'typed'],
  }));

  metrics.push(
    runBenchmark(
      'SSR: Complex Tree 100-Item Loop (1k renders)',
      'SSR',
      () => {
        for (let i = 0; i < 1_000; i++) {
          renderToString(() =>
            ComplexCatalog({ storeName: 'Sea Production Store', products: sampleProducts })
          );
        }
      },
      { warmupRuns: 2, sampleRuns: 5, opsPerRun: 1_000 }
    ) as BenchmarkMetric
  );

  return metrics;
}
