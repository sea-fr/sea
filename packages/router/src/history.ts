import { isSafeUrl } from '@sea/shared';
import { normalizeBasePath } from './contracts';
import { SeaRouterError } from './errors';
import { applyBasePath, parseLocation } from './matcher';
import type {
  HistoryAdapter,
  RouteLocation,
  ScrollBehaviorMode,
  ScrollOffset,
  ScrollPosition,
  ScrollRestoreOptions,
} from './types';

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
  const st = win.history?.state as HistoryEntryState | null | undefined;
  if (st && typeof st === 'object' && typeof st.__seaKey === 'string' && st.__seaKey) {
    return st.__seaKey;
  }
  return `${win.location.pathname}${win.location.search}`;
}

export function ensureHistoryEntryKey(win: Window): string {
  const st = win.history?.state as HistoryEntryState | null | undefined;
  if (st && typeof st === 'object' && typeof st.__seaKey === 'string' && st.__seaKey) {
    return st.__seaKey;
  }
  const key = generateEntryKey();
  if (typeof win.history?.replaceState === 'function') {
    try {
      const nextState: HistoryEntryState = {
        __seaKey: key,
        userState: st ?? undefined,
      };
      win.history.replaceState(nextState, '', win.location.href);
      return key;
    } catch {
      // fall through if history.replaceState is restricted
    }
  }
  return getHistoryEntryKey(win);
}

function resolveScrollBehavior(
  win: Window,
  requested?: ScrollBehaviorMode
): ScrollBehavior {
  const desired = requested ?? 'smooth';
  if (desired === 'instant') return 'instant';
  if (desired === 'auto') return 'auto';
  try {
    if (win.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches) {
      return 'auto';
    }
  } catch {
    // ignore matchMedia errors
  }
  return 'smooth';
}

function normalizeOffset(offset?: number | ScrollOffset): { top: number; left: number } {
  if (typeof offset === 'number' && Number.isFinite(offset)) {
    return { top: offset, left: 0 };
  }
  if (offset && typeof offset === 'object') {
    return {
      top: typeof offset.top === 'number' && Number.isFinite(offset.top) ? offset.top : 0,
      left: typeof offset.left === 'number' && Number.isFinite(offset.left) ? offset.left : 0,
    };
  }
  return { top: 0, left: 0 };
}

export function findHashTargetElement(
  doc: Document | undefined,
  hash: string
): Element | null {
  if (!doc || !hash || hash === '#') return null;
  const rawId = hash.startsWith('#') ? hash.slice(1) : hash;
  if (!rawId) return null;

  let decodedId = rawId;
  try {
    decodedId = decodeURIComponent(rawId);
  } catch {
    decodedId = rawId;
  }

  const byDecoded = doc.getElementById?.(decodedId) ?? null;
  if (byDecoded) return byDecoded;

  if (decodedId !== rawId) {
    const byRaw = doc.getElementById?.(rawId) ?? null;
    if (byRaw) return byRaw;
  }

  if (typeof doc.getElementsByName === 'function') {
    try {
      const byName = doc.getElementsByName(decodedId);
      if (byName && byName.length > 0) {
        return byName[0] ?? null;
      }
    } catch {
      // Fall back to safe tag scan when getElementsByName constructs an unescaped selector
    }
  }

  if (typeof doc.getElementsByTagName === 'function') {
    const anchors = doc.getElementsByTagName('a');
    for (let i = 0; i < anchors.length; i++) {
      const a = anchors[i];
      if (a && (a.getAttribute('name') === decodedId || a.getAttribute('name') === rawId)) {
        return a;
      }
    }
  }

  return null;
}

export function scrollToHashTarget(
  win: Window,
  hash: string,
  options?: ScrollRestoreOptions
): boolean {
  if (!hash || hash.length <= 1) return false;
  const behavior = resolveScrollBehavior(win, options?.behavior ?? 'smooth');
  const el = findHashTargetElement(win.document, hash);

  if (!el) {
    if (hash.toLowerCase() === '#top') {
      if (behavior === 'smooth' && typeof win.scrollTo === 'function') {
        win.scrollTo({ left: 0, top: 0, behavior: 'smooth' });
      } else {
        win.scrollTo?.(0, 0);
      }
      return true;
    }
    return false;
  }

  const offset = normalizeOffset(options?.offset);
  if (
    (offset.top !== 0 || offset.left !== 0) &&
    typeof el.getBoundingClientRect === 'function' &&
    typeof win.scrollTo === 'function'
  ) {
    const rect = el.getBoundingClientRect();
    const top = Math.max(0, rect.top + (win.scrollY ?? 0) - offset.top);
    const left = Math.max(0, rect.left + (win.scrollX ?? 0) - offset.left);
    if (behavior === 'smooth') {
      win.scrollTo({ left, top, behavior: 'smooth' });
    } else {
      win.scrollTo(left, top);
    }
    return true;
  }

  if (typeof el.scrollIntoView === 'function') {
    el.scrollIntoView({ behavior, block: 'start' });
    return true;
  }

  return false;
}

export function restoreWindowScroll(
  win: Window,
  hash: string,
  targetScroll?: ScrollPosition | boolean,
  options?: ScrollRestoreOptions
): void {
  if (targetScroll === false) return;
  if (targetScroll && typeof targetScroll === 'object') {
    if (options?.behavior === 'smooth' && typeof win.scrollTo === 'function') {
      win.scrollTo({ left: targetScroll.x, top: targetScroll.y, behavior: 'smooth' });
    } else {
      win.scrollTo?.(targetScroll.x, targetScroll.y);
    }
    return;
  }
  if (hash && hash.length > 1) {
    if (scrollToHashTarget(win, hash, options)) {
      return;
    }
  }
  if (options?.behavior === 'smooth' && typeof win.scrollTo === 'function') {
    win.scrollTo({ left: 0, top: 0, behavior: 'smooth' });
  } else {
    win.scrollTo?.(0, 0);
  }
}
