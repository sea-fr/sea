import { compile, parseSfc, parseTemplate } from '@sea/compiler';
import { runBenchmark, type BenchmarkMetric } from './harness';

const SMALL_SFC = `
<script lang="ts">
  let count = state(0);
</script>
<template>
  <button onclick={() => count++}>{count}</button>
</template>
<style>
  button { color: teal; }
</style>
`;

const MEDIUM_SFC = `
<script lang="ts">
  interface Todo {
    id: number;
    title: string;
    completed: boolean;
  }
  let { title = 'Todos' }: { title?: string } = props();
  let todos = state<Todo[]>([
    { id: 1, title: 'Learn Sea', completed: true },
    { id: 2, title: 'Build fast app', completed: false }
  ]);
  const activeCount = derive(() => todos.filter(t => !t.completed).length);

  function toggle(id: number) {
    todos = todos.map(t => t.id === id ? { ...t, completed: !t.completed } : t);
  }
</script>
<template>
  <section class="todoapp">
    <header><h1>{title} ({activeCount})</h1></header>
    <ul>
      {#each todos as todo (todo.id)}
        <li class:done={todo.completed}>
          <input type="checkbox" checked={todo.completed} onchange={() => toggle(todo.id)} />
          <span>{todo.title}</span>
        </li>
      {:else}
        <li>No todos!</li>
      {/each}
    </ul>
  </section>
</template>
<style>
  .todoapp { font-family: sans-serif; }
  .done span { text-decoration: line-through; opacity: 0.6; }
</style>
`;

const LARGE_SFC = `
<script lang="ts">
  interface UserProfile {
    id: string;
    name: string;
    role: string;
    tags: string[];
    settings: {
      theme: 'dark' | 'light';
      notifications: boolean;
    };
  }

  let { initialUsers = [] }: { initialUsers?: UserProfile[] } = props();
  let users = state<UserProfile[]>(initialUsers);
  let searchQuery = state('');
  let selectedId = state<string | null>(null);

  const filteredUsers = derive(() => {
    const q = searchQuery.toLowerCase();
    if (!q) return users;
    return users.filter(u => u.name.toLowerCase().includes(q) || u.role.toLowerCase().includes(q));
  });

  const selectedUser = derive(() => {
    return users.find(u => u.id === selectedId) ?? null;
  });

  function selectUser(id: string) {
    selectedId = id;
  }

  function toggleRole(id: string) {
    users = users.map(u => u.id === id ? { ...u, role: u.role === 'admin' ? 'member' : 'admin' } : u);
  }
</script>

<template>
  <div class="user-management-dashboard">
    <header class="top-nav">
      <h2>Team Directory ({filteredUsers.length})</h2>
      <input
        type="search"
        placeholder="Filter members..."
        value={searchQuery}
        oninput={(e) => { searchQuery = (e.target as HTMLInputElement).value; }}
      />
    </header>

    <div class="main-layout">
      <aside class="sidebar">
        <ul>
          {#each filteredUsers as u (u.id)}
            <li class:active={selectedId === u.id} onclick={() => selectUser(u.id)}>
              <strong>{u.name}</strong>
              <small class="badge">{u.role}</small>
              <button onclick|stopPropagation={() => toggleRole(u.id)}>Toggle Role</button>
            </li>
          {:else}
            <li class="empty-notice">No matching team members found.</li>
          {/each}
        </ul>
      </aside>

      <main class="detail-pane">
        {#if selectedUser}
          <h3>Profile: {selectedUser.name}</h3>
          <p>Role: {selectedUser.role}</p>
          <div class="tags">
            {#each selectedUser.tags as tag}
              <span class="tag-pill">{tag}</span>
            {/each}
          </div>
        {:else}
          <p class="placeholder">Select a member from the sidebar to inspect details.</p>
        {/if}
      </main>
    </div>
  </div>
</template>

<style>
  .user-management-dashboard { display: flex; flex-direction: column; }
  .top-nav { display: flex; justify-content: space-between; padding: 12px; border-bottom: 1px solid #ccc; }
  .main-layout { display: grid; grid-template-columns: 320px 1fr; gap: 16px; padding: 16px; }
  .sidebar ul { list-style: none; margin: 0; padding: 0; }
  .sidebar li { padding: 8px; border-radius: 4px; cursor: pointer; }
  .sidebar li.active { background: #e0f2fe; }
  .detail-pane { padding: 16px; background: #fff; }
  .tag-pill { display: inline-block; padding: 2px 6px; background: #f1f5f9; border-radius: 9999px; }
</style>
`;

export function runCompilerBenchmarks(): BenchmarkMetric[] {
  const metrics: BenchmarkMetric[] = [];

  // 1. SFC block extraction micro-benchmark (1,000 parses)
  metrics.push(
    runBenchmark(
      'Compiler: SFC Block Extraction (1k parses)',
      'Compiler',
      () => {
        for (let i = 0; i < 1_000; i++) {
          parseSfc(MEDIUM_SFC, 'Todo.sea');
        }
      },
      { warmupRuns: 2, sampleRuns: 5, opsPerRun: 1_000 }
    ) as BenchmarkMetric
  );

  // 2. Full compilation of Small SFC (1,000 compiles)
  metrics.push(
    runBenchmark(
      'Compiler: Small Component Compile (1k)',
      'Compiler',
      () => {
        for (let i = 0; i < 1_000; i++) {
          compile(SMALL_SFC, { filename: 'Button.sea', sourceMaps: false });
        }
      },
      { warmupRuns: 2, sampleRuns: 5, opsPerRun: 1_000 }
    ) as BenchmarkMetric
  );

  // 3. Full compilation of Medium SFC (TodoApp) (500 compiles)
  metrics.push(
    runBenchmark(
      'Compiler: Medium Component Compile (500)',
      'Compiler',
      () => {
        for (let i = 0; i < 500; i++) {
          compile(MEDIUM_SFC, { filename: 'Todo.sea', sourceMaps: true });
        }
      },
      { warmupRuns: 2, sampleRuns: 5, opsPerRun: 500 }
    ) as BenchmarkMetric
  );

  // 4. Full compilation of Large SFC (Dashboard) (200 compiles)
  metrics.push(
    runBenchmark(
      'Compiler: Large Dashboard SFC (200)',
      'Compiler',
      () => {
        for (let i = 0; i < 200; i++) {
          compile(LARGE_SFC, { filename: 'Dashboard.sea', sourceMaps: true });
        }
      },
      { warmupRuns: 2, sampleRuns: 5, opsPerRun: 200 }
    ) as BenchmarkMetric
  );

  return metrics;
}
