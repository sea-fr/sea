# `@sea/vite-plugin`

Official Vite plugin for **Sea Framework**, providing `.sea` compilation, scoped virtual CSS modules, stateful Component & CSS-only HMR, automatic `src/pages/` file-based routing (`virtual:sea-router`, `virtual:sea-routes`), `@sea/env/*` security boundaries, fullstack dev SSR middleware, and static image query optimization (`?optimize`, `?meta`, `?lqip`).

## Installation

```bash
npm install -D @sea/vite-plugin
```

## Configuration (`vite.config.ts`)

```ts
import { defineConfig } from 'vite';
import sea from '@sea/vite-plugin';

export default defineConfig({
  plugins: [sea()],
});
```

## Repository

Part of [Sea Framework](https://github.com/sea-fr/sea) · MIT License.
