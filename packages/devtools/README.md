# `@sea/devtools`

Official interactive developer tools for **Sea Framework**, providing real-time Signal Graph (DAG) inspection, reactive dependency mapping, live state mutation, timeline event recording, and cycle diagnostics.

## Installation

```bash
npm install -D @sea/devtools
```

## Features

- **Signal Graph (Visual DAG)**: Interactive directed acyclic graph visualizer organizing Signals -> Computeds -> Effects with Bezier connection curves and real-time pulse glow animations.
- **Node Inspector & Live Edit**: Click any signal node to inspect its dependencies, observers, and mutate its value in real time to observe downstream UI updates.
- **State Table**: Tabular view of all active signals with inline toggles, numeric steppers, and snapshot/rollback capabilities.
- **Reactivity Timeline**: Chronological log of `signal:write`, `computed:evaluate`, `effect:run`, and batch flush events with execution duration.
- **Acyclic & Health Diagnostics**: Verifies the dependency graph is acyclic and glitch-free.
- **Keyboard Shortcut**: Press `Ctrl+Shift+D` (or `Cmd+Shift+D`) to toggle the DevTools panel.

## Usage

```ts
import { attachDevTools } from '@sea/devtools';

// Automatically mounts floating badge & overlay in dev mode
attachDevTools();
```

Or mount headlessly for custom tooling / browser extensions:

```ts
import { getReactiveGraphSnapshot, mutateSignal, onDevToolsEvent } from '@sea/devtools';

const snapshot = getReactiveGraphSnapshot();
console.log('Active signals:', snapshot.stats.totalSignals);

onDevToolsEvent((event) => {
  console.log(`[Reactivity Event] ${event.type}:`, event);
});
```

## Repository

Part of [Sea Framework](https://github.com/sea-fr/sea) · MIT License.
