import { isSafeUrl } from '@sea/shared';

export interface AnchorInterceptorOptions {
  readonly base: string;
  readonly window?: Window;
  readonly root?: Document | Element;
  readonly onNavigate: (fullPath: string) => void;
}

/**
 * Determines whether clicking an `<a>` element should be intercepted by the SPA router,
 * strictly preserving native browser behavior for external links, target=_blank, download,
 * modifier keys, cross-origin URLs, explicit native opt-outs, and same-page hashes.
 */
export function shouldInterceptAnchorClick(
  event: MouseEvent,
  anchor: HTMLAnchorElement,
  base: string,
  win: Window
): boolean {
  if (event.defaultPrevented) return false;
  if (event.button !== 0) return false;
  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return false;

  if (anchor.hasAttribute('download')) return false;
  const target = anchor.getAttribute('target');
  if (target && target.trim().toLowerCase() !== '_self') return false;

  const rel = anchor.getAttribute('rel');
  if (rel && /\bexternal\b/i.test(rel)) return false;

  if (anchor.hasAttribute('data-native') || anchor.hasAttribute('data-sea-reload')) {
    return false;
  }

  const rawHref = anchor.getAttribute('href');
  if (!rawHref) return false;
  if (!isSafeUrl(rawHref)) return false;

  // Hash-only link (`#section`) should keep native browser anchor scrolling
  if (rawHref.startsWith('#')) return false;

  // Non-HTTP(S) schemes such as mailto:, tel:, sms:, blob:
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(rawHref) && !/^https?:/i.test(rawHref)) {
    return false;
  }

  let resolvedUrl: URL;
  try {
    resolvedUrl = new URL(rawHref, win.location.href);
  } catch {
    return false;
  }

  if (resolvedUrl.origin !== win.location.origin) {
    return false;
  }

  // Respect router base path scope
  if (base !== '/') {
    if (resolvedUrl.pathname !== base && !resolvedUrl.pathname.startsWith(`${base}/`)) {
      return false;
    }
  }

  // Same pathname + search with a hash should allow native hash jump without re-running route transition
  if (
    resolvedUrl.pathname === win.location.pathname &&
    resolvedUrl.search === win.location.search &&
    resolvedUrl.hash !== ''
  ) {
    return false;
  }

  return true;
}

function findAnchorElement(target: EventTarget | null): HTMLAnchorElement | null {
  let curr = target as Node | null;
  while (curr) {
    if (curr.nodeType === 1 && (curr as Element).tagName === 'A') {
      return curr as HTMLAnchorElement;
    }
    curr = curr.parentNode;
  }
  return null;
}

/**
 * Installs a single delegated click listener on `document` (or a custom root element)
 * to intercept internal `<a href="...">` clicks cleanly.
 */
export function installAnchorInterceptor(options: AnchorInterceptorOptions): () => void {
  const win = options.window ?? (typeof window !== 'undefined' ? window : undefined);
  const root = options.root ?? win?.document;
  if (!win || !root) {
    return () => {};
  }

  const handleClick = (rawEvent: Event): void => {
    const event = rawEvent as MouseEvent;
    const anchor = findAnchorElement(event.target);
    if (!anchor) return;

    if (!shouldInterceptAnchorClick(event, anchor, options.base, win)) {
      return;
    }

    const rawHref = anchor.getAttribute('href');
    if (!rawHref) return;

    const resolvedUrl = new URL(rawHref, win.location.href);
    const fullPath = `${resolvedUrl.pathname}${resolvedUrl.search}${resolvedUrl.hash}`;

    event.preventDefault();
    options.onNavigate(fullPath);
  };

  root.addEventListener('click', handleClick);
  return () => {
    root.removeEventListener('click', handleClick);
  };
}
