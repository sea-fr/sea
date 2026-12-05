# `@sea/server`

Zero-DOM Server-Side Rendering (SSR) engine for **Sea Framework** (`~2.39 KB` gzip), featuring request-isolated context stacks, XSS-safe HTML/attribute/URL escaping, hydration markers (`<!--[-->` / `<!--]-->`), streaming HTML5 `ReadableStream` rendering, and SeaKit request event utilities (`@sea/server/kit`).

## Installation

```bash
npm install @sea/server
```

## Entry Points

- `@sea/server` — `renderToString`, `renderToDocument`, `renderToReadableStream`, `renderDocumentToReadableStream` (`nonce`, `timeoutMs`, `onShellReady`, `onAllReady`, `onTimeout`), `runInRequestContext`, `ssrText`, `ssrIf`, `ssrEach`, `ssrAwait`, `ssrPortal`, `ssrBoundary`, `ssrImage`, `ssrPicture`
- `@sea/server/islands` — Selective Islands SSR (`ssrIsland`, `serializeIslandProps`) for `<Component client:load|idle|visible|media|only />`
- `@sea/server/kit` — Request helpers (`createRequestEvent`, `createCookies`, `json`, `text`, `redirect`, `error`, `fail`, `sequence`)

## Usage

```ts
import { renderDocumentToReadableStream } from '@sea/server';
import App from './App.ssr.mjs';

const stream = renderDocumentToReadableStream({
  component: App,
  title: 'Sea App',
  clientScript: '/assets/client.js',
  nonce: 'csp-nonce-value',
  timeoutMs: 5000,
  onShellReady: () => console.log('Shell flushed'),
  onAllReady: () => console.log('All deferred blocks resolved'),
});
```

### Selective Islands SSR (`@sea/server/islands`)

```ts
import { ssrIsland } from '@sea/server/islands';
import Counter from './Counter.ssr.mjs';

const html = ssrIsland(
  'Counter',
  () => Counter({ initial: 5 }),
  { initial: 5 },
  { strategy: 'visible', rootMargin: '100px' }
);
```

## Repository

Part of [Sea Framework](https://github.com/sea-fr/sea) · MIT License.
