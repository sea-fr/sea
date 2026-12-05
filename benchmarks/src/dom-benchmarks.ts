import { eachBlock, listen, setAttr, template, setText, insertText, child, sibling } from '@sea/dom';
import { effect, flushSync, mount, signal, type Signal } from '@sea/runtime';
import { runBenchmark, type BenchmarkMetric } from './harness';

interface RowItem {
  id: number;
  label: string;
}

const ADJECTIVES = [
  'pretty', 'large', 'big', 'small', 'tall', 'short', 'long', 'handsome',
  'plain', 'quaint', 'clean', 'elegant', 'easy', 'angry', 'crazy', 'calm',
  'fancy', 'fierce', 'gentle', 'happy', 'jolly', 'lazy', 'lively', 'nice',
];
const COLOURS = [
  'red', 'yellow', 'blue', 'green', 'pink', 'brown', 'purple', 'white',
  'amber', 'orange', 'cyan', 'emerald', 'teal', 'slate', 'indigo', 'rose',
];
const NOUNS = [
  'table', 'chair', 'house', 'bbq', 'desk', 'car', 'pony', 'cookie',
  'sandwich', 'burger', 'pizza', 'mouse', 'keyboard', 'screen', 'laptop', 'device',
];

let nextId = 1;

export function buildData(count: number): RowItem[] {
  const data = new Array<RowItem>(count);
  for (let i = 0; i < count; i++) {
    const adj = ADJECTIVES[Math.floor(Math.random() * ADJECTIVES.length)]!;
    const col = COLOURS[Math.floor(Math.random() * COLOURS.length)]!;
    const noun = NOUNS[Math.floor(Math.random() * NOUNS.length)]!;
    data[i] = {
      id: nextId++,
      label: `${adj} ${col} ${noun}`,
    };
  }
  return data;
}

export interface DomBenchmarkApp {
  data: Signal<RowItem[]>;
  selected: Signal<number | null>;
  container: HTMLElement;
  unmount: () => void;
}

export function createDomBenchmarkApp(initialData: RowItem[] = []): DomBenchmarkApp {
  const container = document.createElement('div');
  const data = signal<RowItem[]>(initialData);
  const selected = signal<number | null>(null);

  const rowTmpl = template(
    '<tr><td class="col-md-1"><!></td><td class="col-md-4"><a><!></a></td><td class="col-md-1"><a><span class="remove">x</span></a></td><td class="col-md-6"></td></tr>'
  );

  const App = () => {
    const table = document.createElement('table');
    table.className = 'table table-hover table-striped test-data';
    const tbody = document.createElement('tbody');
    table.appendChild(tbody);
    const anchor = document.createComment('');
    tbody.appendChild(anchor);

    eachBlock<RowItem>(
      anchor,
      () => data.get(),
      (item) => item.id,
      (itemSig) => {
        const frag = rowTmpl();
        const row = child(frag) as HTMLTableRowElement;
        const c1 = child(row) as HTMLElement;
        const idAnchor = child(c1) as Comment;
        const c2 = sibling(c1) as HTMLElement;
        const a1 = child(c2) as HTMLAnchorElement;
        const labelAnchor = child(a1) as Comment;
        const c3 = sibling(c2) as HTMLElement;
        const a2 = child(c3) as HTMLAnchorElement;

        const idText = insertText(idAnchor);
        const labelText = insertText(labelAnchor);

        // Bind ID and label reactively
        effect(() => {
          setText(idText, String(itemSig.get().id));
        });
        effect(() => {
          setText(labelText, itemSig.get().label);
        });

        // Selection class toggle reactively
        effect(() => {
          setAttr(row, 'class', selected.get() === itemSig.get().id ? 'danger' : '');
        });

        listen(a1, 'click', () => {
          selected.set(itemSig.get().id);
        });

        listen(a2, 'click', () => {
          const id = itemSig.get().id;
          data.set(data.get().filter((r) => r.id !== id));
        });

        return frag;
      }
    );

    return table;
  };

  const app = mount(App, container);

  return {
    data,
    selected,
    container,
    unmount: app.unmount,
  };
}

export function runDomBenchmarks(): BenchmarkMetric[] {
  const metrics: BenchmarkMetric[] = [];

  // 1. Create 1,000 rows
  metrics.push(
    runBenchmark(
      'DOM: Create 1,000 rows',
      'DOM',
      () => {
        const app = createDomBenchmarkApp();
        flushSync(() => {
          app.data.set(buildData(1000));
        });
        app.unmount();
      },
      { warmupRuns: 2, sampleRuns: 5, opsPerRun: 1000 }
    ) as BenchmarkMetric
  );

  // 2. Replace 1,000 rows
  {
    const app = createDomBenchmarkApp(buildData(1000));
    metrics.push(
      runBenchmark(
        'DOM: Replace 1,000 rows',
        'DOM',
        () => {
          flushSync(() => {
            app.data.set(buildData(1000));
          });
        },
        { warmupRuns: 2, sampleRuns: 5, opsPerRun: 1000 }
      ) as BenchmarkMetric
    );
    app.unmount();
  }

  // 3. Update every 10th row
  {
    const app = createDomBenchmarkApp(buildData(1000));
    metrics.push(
      runBenchmark(
        'DOM: Update every 10th row',
        'DOM',
        () => {
          flushSync(() => {
            const rows = [...app.data.get()];
            for (let i = 0; i < rows.length; i += 10) {
              const r = rows[i]!;
              rows[i] = { ...r, label: r.label + ' !!!' };
            }
            app.data.set(rows);
          });
        },
        { warmupRuns: 2, sampleRuns: 5, opsPerRun: 100 }
      ) as BenchmarkMetric
    );
    app.unmount();
  }

  // 4. Select row
  {
    const app = createDomBenchmarkApp(buildData(1000));
    let targetIdx = 10;
    metrics.push(
      runBenchmark(
        'DOM: Select row',
        'DOM',
        () => {
          flushSync(() => {
            const rows = app.data.get();
            targetIdx = (targetIdx + 37) % rows.length;
            app.selected.set(rows[targetIdx]!.id);
          });
        },
        { warmupRuns: 2, sampleRuns: 10, opsPerRun: 1 }
      ) as BenchmarkMetric
    );
    app.unmount();
  }

  // 5. Swap 2 rows (row 4 and row 992)
  {
    const app = createDomBenchmarkApp(buildData(1000));
    metrics.push(
      runBenchmark(
        'DOM: Swap 2 rows (4 & 992)',
        'DOM',
        () => {
          flushSync(() => {
            const rows = [...app.data.get()];
            const tmp = rows[4]!;
            rows[4] = rows[992]!;
            rows[992] = tmp;
            app.data.set(rows);
          });
        },
        { warmupRuns: 2, sampleRuns: 10, opsPerRun: 2 }
      ) as BenchmarkMetric
    );
    app.unmount();
  }

  // 6. Remove row
  {
    const app = createDomBenchmarkApp(buildData(1000));
    metrics.push(
      runBenchmark(
        'DOM: Remove single row',
        'DOM',
        () => {
          flushSync(() => {
            const rows = app.data.get();
            if (rows.length > 500) {
              app.data.set(rows.filter((_, idx) => idx !== 500));
            } else {
              app.data.set(buildData(1000));
            }
          });
        },
        { warmupRuns: 2, sampleRuns: 10, opsPerRun: 1 }
      ) as BenchmarkMetric
    );
    app.unmount();
  }

  // 7. Append 1,000 rows
  {
    const app = createDomBenchmarkApp(buildData(1000));
    metrics.push(
      runBenchmark(
        'DOM: Append 1,000 rows',
        'DOM',
        () => {
          flushSync(() => {
            app.data.set([...app.data.get(), ...buildData(1000)]);
          });
          // Reset to 1,000 for next sample
          flushSync(() => {
            app.data.set(app.data.get().slice(0, 1000));
          });
        },
        { warmupRuns: 2, sampleRuns: 5, opsPerRun: 1000 }
      ) as BenchmarkMetric
    );
    app.unmount();
  }

  // 8. Clear all rows
  {
    metrics.push(
      runBenchmark(
        'DOM: Clear 1,000 rows',
        'DOM',
        () => {
          const app = createDomBenchmarkApp(buildData(1000));
          flushSync(() => {
            app.data.set([]);
          });
          app.unmount();
        },
        { warmupRuns: 2, sampleRuns: 5, opsPerRun: 1000 }
      ) as BenchmarkMetric
    );
  }

  // 9. Create 10,000 rows stress test
  metrics.push(
    runBenchmark(
      'DOM: Create 10,000 rows (Stress)',
      'DOM',
      () => {
        const app = createDomBenchmarkApp();
        flushSync(() => {
          app.data.set(buildData(10000));
        });
        app.unmount();
      },
      { warmupRuns: 1, sampleRuns: 3, opsPerRun: 10000 }
    ) as BenchmarkMetric
  );

  return metrics;
}
