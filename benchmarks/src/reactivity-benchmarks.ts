import {
  batch,
  computed,
  createRoot,
  effect,
  flushSync,
  signal,
} from '@sea/reactivity';
import { runBenchmark, type BenchmarkMetric } from './harness';

export function runReactivityBenchmarks(): BenchmarkMetric[] {
  const metrics: BenchmarkMetric[] = [];

  // 1. Raw signal writes & reads (100,000 operations)
  metrics.push(
    runBenchmark(
      'Reactivity: 100k Signal Writes/Reads',
      'Reactivity',
      () => {
        const s = signal(0);
        for (let i = 0; i < 100_000; i++) {
          s.set(i);
          s.get();
        }
      },
      { warmupRuns: 2, sampleRuns: 5, opsPerRun: 100_000 }
    ) as BenchmarkMetric
  );

  // 2. Diamond graph dependency resolution (1 source -> 2 computeds -> 1 computed output)
  metrics.push(
    runBenchmark(
      'Reactivity: Diamond Graph (10k updates)',
      'Reactivity',
      () => {
        createRoot((dispose) => {
          const root = signal(1);
          const left = computed(() => root.get() * 2);
          const right = computed(() => root.get() * 3);
          const out = computed(() => left.get() + right.get());

          let runs = 0;
          effect(() => {
            out.get();
            runs++;
          });

          for (let i = 0; i < 10_000; i++) {
            flushSync(() => {
              root.set(i);
            });
          }

          if (runs < 10_000) {
            throw new Error(`Glitch or skipped run in diamond graph: ${runs}`);
          }
          dispose();
        });
      },
      { warmupRuns: 2, sampleRuns: 5, opsPerRun: 10_000 }
    ) as BenchmarkMetric
  );

  // 3. Deep dependency chain (100-level derived signal propagation, 1,000 updates)
  metrics.push(
    runBenchmark(
      'Reactivity: Deep 100-Level Chain (1k updates)',
      'Reactivity',
      () => {
        createRoot((dispose) => {
          const depth = 100;
          const root = signal(1);
          let current: { get(): number } = root;

          for (let i = 0; i < depth; i++) {
            const parent = current;
            current = computed(() => parent.get() + 1);
          }

          const leaf = current;
          let lastVal = 0;
          effect(() => {
            lastVal = leaf.get();
          });

          for (let i = 0; i < 1_000; i++) {
            flushSync(() => {
              root.set(i);
            });
          }

          if (lastVal !== 999 + depth) {
            throw new Error(`Chain leaf mismatch: got ${lastVal}, expected ${999 + depth}`);
          }
          dispose();
        });
      },
      { warmupRuns: 2, sampleRuns: 5, opsPerRun: 1_000 }
    ) as BenchmarkMetric
  );

  // 4. Dynamic dependency toggling (conditional branches changing subscriptions, 10,000 toggles)
  metrics.push(
    runBenchmark(
      'Reactivity: Dynamic Conditional Toggles (10k)',
      'Reactivity',
      () => {
        createRoot((dispose) => {
          const cond = signal(true);
          const sigA = signal('A');
          const sigB = signal('B');

          const derived = computed(() => (cond.get() ? sigA.get() : sigB.get()));
          let observed = '';
          effect(() => {
            observed = derived.get();
          });

          for (let i = 0; i < 10_000; i++) {
            flushSync(() => {
              cond.set(i % 2 === 0);
              if (i % 2 === 0) {
                sigA.set(`A${i}`);
              } else {
                sigB.set(`B${i}`);
              }
            });
          }

          if (!observed) throw new Error('Dynamic toggle empty');
          dispose();
        });
      },
      { warmupRuns: 2, sampleRuns: 5, opsPerRun: 10_000 }
    ) as BenchmarkMetric
  );

  // 5. Batching throughput (10,000 writes in single batch -> 1 effect execution)
  metrics.push(
    runBenchmark(
      'Reactivity: Batched Updates (10k writes/batch)',
      'Reactivity',
      () => {
        createRoot((dispose) => {
          const s = signal(0);
          let effectTriggers = 0;
          effect(() => {
            s.get();
            effectTriggers++;
          });

          for (let b = 0; b < 10; b++) {
            flushSync(() => {
              batch(() => {
                for (let i = 0; i < 1_000; i++) {
                  s.set(b * 1000 + i);
                }
              });
            });
          }

          // Initial run (1) + 10 batched flushes = 11 triggers
          if (effectTriggers !== 11) {
            throw new Error(`Batching failed: expected 11 triggers, got ${effectTriggers}`);
          }
          dispose();
        });
      },
      { warmupRuns: 2, sampleRuns: 5, opsPerRun: 10_000 }
    ) as BenchmarkMetric
  );

  return metrics;
}
