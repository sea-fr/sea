import { createRequire } from 'node:module';

const cleanupCallbacks = new Set<() => void>();
let managedWindow: { close?: () => void } | null = null;

export function registerTestCleanup(fn: () => void): () => void {
  cleanupCallbacks.add(fn);
  return () => {
    cleanupCallbacks.delete(fn);
  };
}

/**
 * Ensures `window` and `document` exist in the current test runtime.
 * If already running inside `happy-dom` / `jsdom` (e.g. `@vitest-environment happy-dom`),
 * reuses the active global DOM without overwriting it.
 */
export function setupTestDom(url = 'http://localhost/'): Document {
  if (typeof globalThis.document !== 'undefined' && typeof globalThis.window !== 'undefined') {
    return globalThis.document;
  }

  const req = createRequire(import.meta.url);
  let HappyWindow: new (opts?: { url?: string }) => Record<string, unknown>;
  try {
    const mod = req('happy-dom') as {
      Window?: new (opts?: { url?: string }) => Record<string, unknown>;
    };
    if (!mod.Window) {
      throw new Error('happy-dom Window export missing');
    }
    HappyWindow = mod.Window;
  } catch (err) {
    throw new Error(
      `@sea/testing requires a DOM environment. Configure "// @vitest-environment happy-dom" or install "happy-dom": ${
        err instanceof Error ? err.message : String(err)
      }`
    );
  }

  const win = new HappyWindow({ url });
  managedWindow = win as { close?: () => void };

  const assignGlobal = (key: string, value: unknown): void => {
    try {
      Object.defineProperty(globalThis, key, {
        configurable: true,
        writable: true,
        value,
      });
    } catch {
      (globalThis as Record<string, unknown>)[key] = value;
    }
  };

  assignGlobal('window', win);
  assignGlobal('document', win.document);
  assignGlobal('navigator', win.navigator);
  assignGlobal('location', win.location);
  assignGlobal('HTMLElement', win.HTMLElement);
  assignGlobal('Element', win.Element);
  assignGlobal('Node', win.Node);
  assignGlobal('Event', win.Event);
  assignGlobal('CustomEvent', win.CustomEvent);
  assignGlobal('MouseEvent', win.MouseEvent);
  assignGlobal('KeyboardEvent', win.KeyboardEvent);
  assignGlobal('InputEvent', win.InputEvent);
  assignGlobal('DocumentFragment', win.DocumentFragment);
  assignGlobal('DOMParser', win.DOMParser);

  return win.document as Document;
}

/**
 * Unmounts all active renders and cleans mounted containers. Call inside `afterEach(cleanup)`.
 */
export function cleanup(): void {
  const callbacks = Array.from(cleanupCallbacks);
  cleanupCallbacks.clear();
  for (const fn of callbacks) {
    try {
      fn();
    } catch {
      // keep cleaning remaining instances
    }
  }
  if (typeof globalThis.document !== 'undefined' && globalThis.document.body) {
    globalThis.document.body.innerHTML = '';
  }
}

export function teardownTestDom(): void {
  cleanup();
  if (managedWindow?.close) {
    try {
      managedWindow.close();
    } catch {
      // ignore close errors
    }
  }
  managedWindow = null;
}
