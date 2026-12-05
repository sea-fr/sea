# `@sea/interop`

Optional Web Component publishing (`defineSeaElement`) and external UI library adapters (`createMountAdapter`, `createReactAdapter`) for **Sea Framework**. Kept completely separate from `@sea/runtime` so apps that do not use custom element exports or third-party widgets pay **0 bytes**.

## Installation

```bash
npm install @sea/interop
```

## Usage

### Publish a `.sea` Component as a Web Component

```ts
import { defineSeaElement } from '@sea/interop';
import Badge from './Badge.sea';

defineSeaElement('sea-badge', Badge, {
  props: ['label', 'tone'],
  shadow: true,
});
```

### Wrap Imperative DOM Widgets or React Components

```ts
import { createMountAdapter } from '@sea/interop';

export const ChartWidget = createMountAdapter<{ series: number[] }>({
  mount(container, props) {
    // Initialize third-party library cleanly and return handle
    return { destroy: () => {} };
  },
  update(handle, nextProps) {},
  unmount(handle) {
    handle.destroy();
  },
});
```

## Repository

Part of [Sea Framework](https://github.com/sea-fr/sea) · MIT License.
