# `@sea/testing`

Official testing utilities for **Sea Framework** components, fine-grained signals, SSR & Out-of-Order Streaming, Selective Islands, routing, and SeaKit actions.

## Installation

```bash
npm install -D @sea/testing happy-dom
```

## Features

- **Component Mounting & Hydration**: `render()`, `renderSea()`, `renderSsr()`, `renderSsrSea()`, `cleanup()`
- **Accessible DOM Queries**: `getByText`, `getByRole`, `getByTestId`, `getByLabelText`, `getByPlaceholderText`, plus `queryBy*`, `getAllBy*`, `queryAllBy*`, and async `findBy*` variants
- **Events & Reactive Flush**: `fireEvent`, `userEvent`, `waitFor`, `nextTick`, `act` with automatic `flushSync()`
- **Router Testing**: `mockRouter()` for isolated in-memory route/loader/param testing
- **Streaming SSR & SeaKit Helpers**: `readStream()`, `streamToString()`, `createTestRequestEvent()`, `testAction()`, `testHandler()`

## Example

```ts
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, renderSea } from '@sea/testing';

afterEach(cleanup);

describe('Counter.sea', () => {
  it('increments reactively on click', async () => {
    const view = renderSea(`
      <script lang="ts">
        let count = state(0);
      </script>
      <template>
        <button onclick={() => count++}>Count: {count}</button>
      </template>
    `);

    const btn = view.getByRole('button', { name: /Count: 0/i });
    await fireEvent.click(btn);
    expect(btn.textContent).toContain('Count: 1');
  });
});
