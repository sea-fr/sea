import { isSafeUrl } from '@sea/shared';
import { normalizeBasePath } from './contracts';
import { SeaRouterError } from './errors';
import { applyBasePath, parseLocation } from './matcher';
import type { HistoryAdapter, RouteLocation, ScrollPosition } from './types';

interface HistoryEntryState {
  readonly __seaKey?: string;
  readonly userState?: unknown;
}

function generateEntryKey(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

export interface BrowserHistoryOptions {
  readonly base?: string;
  readonly window?: Window;
}

/**
 * Browser History API adapter supporting pushState, replaceState, popstate,
 * base path prefixing, and per-entry scroll position tracking keys.
 */
export function createBrowserHistory(options: BrowserHistoryOptions = {}): HistoryAdapter {
  const win = options.window ?? (typeof window !== 'undefined' ? window : undefined);
  if (!win) {
    throw new SeaRouterError(
      'ROUTER_CONTEXT_MISSING',
      'createBrowserHistory() requires a browser Window object. Use createMemoryHistory() in SSR or headless environments.'
    );
  }

  const base = normalizeBasePath(options.base);

  const readLocation = (): RouteLocation => {
    const raw = `${win.location.pathname}${win.location.search}${win.location.hash}`;
    return parseLocation(raw, base);
  };

  const toBrowserUrl = (fullPath: string): string => {
    const parsed = parseLocation(fullPath, '/');
    const prefixedPath = applyBasePath(parsed.pathname, base);
    return `${prefixedPath}${parsed.search}${parsed.hash}`;
  };

  return {
    currentLocation: readLocation,

    push(fullPath: string, state?: unknown): void {
      if (!isSafeUrl(fullPath)) {
        throw new SeaRouterError('INVALID_ROUTE_PATH', `Unsafe navigation URL blocked: "${fullPath}".`);
      }
      const nextUrl = toBrowserUrl(fullPath);
      const entryState: HistoryEntryState = {
        __seaKey: generateEntryKey(),
        userState: state,
      };
      win.history.pushState(entryState, '', nextUrl);
    },

    replace(fullPath: string, state?: unknown): void {
      if (!isSafeUrl(fullPath)) {
        throw new SeaRouterError('INVALID_ROUTE_PATH', `Unsafe navigation URL blocked: "${fullPath}".`);
      }
      const nextUrl = toBrowserUrl(fullPath);
      const existing = win.history.state as HistoryEntryState | null;
      const entryState: HistoryEntryState = {
        __seaKey: existing?.__seaKey ?? generateEntryKey(),
        userState: state,
      };
      win.history.replaceState(entryState, '', nextUrl);
    },

    go(delta: number): void {
      win.history.go(delta);
    },

    listen(listener: (location: RouteLocation, state: unknown) => void): () => void {
      const handlePopState = (event: PopStateEvent): void => {
        const entryState = event.state as HistoryEntryState | null;
        listener(readLocation(), entryState?.userState);
      };
      win.addEventListener('popstate', handlePopState);
      return () => {
        win.removeEventListener('popstate', handlePopState);
      };
    },
  };
}

export interface MemoryHistoryOptions {
  readonly base?: string;
}

interface MemoryEntry {
  location: RouteLocation;
  state: unknown;
  key: string;
}

/**
 * In-memory HistoryAdapter for SSR, Bun/Node tests, and isolated router instances.
 */
export function createMemoryHistory(
  initialUrl = '/',
  options: MemoryHistoryOptions = {}
): HistoryAdapter & { readonly entries: readonly RouteLocation[]; readonly index: number } {
  const base = normalizeBasePath(options.base);
  const stack: MemoryEntry[] = [
    {
      location: parseLocation(initialUrl, base),
      state: undefined,
      key: generateEntryKey(),
    },
  ];
  let currentIndex = 0;
  const listeners = new Set<(location: RouteLocation, state: unknown) => void>();

  const notify = (entry: MemoryEntry): void => {
    for (const listener of listeners) {
      listener(entry.location, entry.state);
    }
  };

  return {
    get entries(): readonly RouteLocation[] {
      return stack.map((e) => e.location);
    },
    get index(): number {
      return currentIndex;
    },
    currentLocation(): RouteLocation {
      return stack[currentIndex]!.location;
    },
    push(fullPath: string, state?: unknown): void {
      if (!isSafeUrl(fullPath)) {
        throw new SeaRouterError('INVALID_ROUTE_PATH', `Unsafe navigation URL blocked: "${fullPath}".`);
      }
      const nextLocation = parseLocation(fullPath, base);
      stack.splice(currentIndex + 1);
      stack.push({
        location: nextLocation,
        state,
        key: generateEntryKey(),
      });
      currentIndex = stack.length - 1;
    },
    replace(fullPath: string, state?: unknown): void {
      if (!isSafeUrl(fullPath)) {
        throw new SeaRouterError('INVALID_ROUTE_PATH', `Unsafe navigation URL blocked: "${fullPath}".`);
      }
      const nextLocation = parseLocation(fullPath, base);
      const prev = stack[currentIndex];
      stack[currentIndex] = {
        location: nextLocation,
        state,
        key: prev?.key ?? generateEntryKey(),
      };
    },
    go(delta: number): void {
      if (delta === 0) return;
      const targetIndex = Math.max(0, Math.min(stack.length - 1, currentIndex + delta));
      if (targetIndex === currentIndex) return;
      currentIndex = targetIndex;
      notify(stack[currentIndex]!);
    },
    listen(listener: (location: RouteLocation, state: unknown) => void): () => void {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

export function captureWindowScroll(win: Window): ScrollPosition {
  return {
    x: win.scrollX ?? 0,
    y: win.scrollY ?? 0,
  };
}

export function getHistoryEntryKey(win: Window): string {
  const st = win.history.state as HistoryEntryState | null;
  if (st?.__seaKey) return st.__seaKey;
  return `${win.location.pathname}${win.location.search}`;
}

export function restoreWindowScroll(
  win: Window,
  hash: string,
  targetScroll?: ScrollPosition | false
): void {
  if (targetScroll === false) return;
  if (targetScroll) {
    win.scrollTo?.(targetScroll.x, targetScroll.y);
    return;
  }
  if (hash && hash.length > 1) {
    const id = hash.slice(1);
    const el = win.document?.getElementById(id);
    if (el && typeof el.scrollIntoView === 'function') {
      el.scrollIntoView();
      return;
    }
  }
  win.scrollTo?.(0, 0);
}
