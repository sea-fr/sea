# `@sea/runtime`

Public component runtime (`~1.04 KB` gzip) for **Sea Framework**, exposing `mount`, `hydrate`, `unmount`, `onMount`, `.sea` TypeScript primitive surfaces (`state`, `derive`, `props`, `bindable`, `ref`), and re-exporting core reactivity, context, transitions, and `<Image>` / `<Picture>` helpers.

## Installation

```bash
npm install @sea/runtime
```

## Usage

```ts
import { mount } from '@sea/runtime';
import App from './App.sea';

const app = mount(App, document.getElementById('app')!);
// app.unmount();
```

For server-rendered markup:

```ts
import { hydrate } from '@sea/runtime';
import App from './App.sea';

hydrate(App, document.getElementById('app')!);
```

For zero-shell **Selective Islands** (`<Component client:load|idle|visible|media|only>`):

```ts
import { hydrateIslands, island } from '@sea/runtime/islands';

const handle = hydrateIslands({
  islands: {
    Counter: island(() => import('./Counter.sea')),
    Chart: island(() => import('./Chart.sea')),
  },
  rootMargin: '50px',
});
```

## Repository

Part of [Sea Framework](https://github.com/sea-fr/sea) · MIT License.
