import { createOptimistic, effect, signal } from '@sea/reactivity';
import {
  createHydrateHandle,
  dynamicComponent,
  errorBoundary,
  findMatchingOpenMarker,
  getHydrationScope,
  ifBlock,
  renderSlot,
  type SlotsMap,
} from '@sea/dom';
import type { SeaComponent } from '@sea/types';
import {
  isRouterDevMode,
  renderDevRouteErrorElement,
  type RouteErrorDevContext,
} from './dev';
import {
  actionData,
  currentRoute,
  getActiveRouter,
  invalidate,
  invalidateAll,
  isNavigating,
  isRevalidating,
  isSubmitting,
  loaderData,
  params,
  query,
  revalidate,
  routeError,
  submit,
} from './engine';
import { SeaRouterError } from './errors';
import { buildPath, parseLocation } from './matcher';
import { getRouterSsrDelegate } from './ssr-bridge';
import type {
  AwaitProps,
  FormProps,
  LinkProps,
  MatchedRoute,
  RouteParams,
  RouteQuery,
  Router,
  RouterViewProps,
} from './types';

function requireRouter(provided?: Router, caller = 'RouterView'): Router {
  const router = provided ?? getActiveRouter();
  if (!router) {
    throw new SeaRouterError(
      'ROUTER_CONTEXT_MISSING',
      `${caller} requires an active router. Pass a router prop or call createRouter() first.`
    );
  }
  return router;
}

function createDefaultNotFoundView(router: Router): SeaComponent<Record<string, unknown>> {
  return function DefaultNotFoundView(): HTMLElement {
    const container = document.createElement('div');
    container.className = 'sea-router-not-found';
    const heading = document.createElement('h1');
    heading.textContent = '404 - Not Found';
    const text = document.createElement('p');
    effect(() => {
      const match = router.currentRoute();
      text.textContent = `No route matches "${match.location.pathname}".`;
    });
    container.appendChild(heading);
    container.appendChild(text);
    return container;
  };
}

function defaultErrorComponent(
  err: unknown,
  reset: () => void,
  ctx?: RouteErrorDevContext
): HTMLElement {
  if (isRouterDevMode()) {
    return renderDevRouteErrorElement(err, reset, ctx);
  }
  const container = document.createElement('div');
  container.className = 'sea-router-error';
  const heading = document.createElement('h2');
  heading.textContent = 'Route Error';
  const text = document.createElement('p');
  text.textContent = err instanceof Error ? err.message : String(err);
  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = 'Retry';
  button.onclick = () => reset();
  container.appendChild(heading);
  container.appendChild(text);
  container.appendChild(button);
  return container;
}

function isClosingMarker(node: Node | null): node is Comment {
  return node !== null && node.nodeType === 8 && (node as Comment).data === ']';
}

function findTrailingCloseMarkerBefore(endNode: Node): Comment | null {
  let cursor = endNode.previousSibling;
  while (cursor && cursor.nodeType === 3 && !(cursor.nodeValue ?? '').trim()) {
    cursor = cursor.previousSibling;
  }
  return isClosingMarker(cursor) ? cursor : null;
}

function findTrailingCloseMarkerInside(parent: Node): Comment | null {
  let cursor = parent.lastChild;
  while (cursor && cursor.nodeType === 3 && !(cursor.nodeValue ?? '').trim()) {
    cursor = cursor.previousSibling;
  }
  return isClosingMarker(cursor) ? cursor : null;
}

function renderLevel(
  router: Router,
  depth: number,
  fallback: SeaComponent<Record<string, unknown>> | undefined,
  defaultNotFound: SeaComponent<Record<string, unknown>>
): Node {
  const getCompForLevel = (): SeaComponent<Record<string, unknown>> | null | undefined => {
    const match = router.currentRoute();
    const resolved = match.resolved ?? router.getResolvedComponents(match.route);
    const layouts = resolved.layouts;

    if (depth < layouts.length) {
      return layouts[depth];
    }

    if (depth === layouts.length) {
      const transitionErr = router.error();
      if (transitionErr !== null && transitionErr !== undefined) {
        return () => {
          throw transitionErr;
        };
      }
      return resolved.component ?? fallback ?? defaultNotFound;
    }

    return null;
  };

  const levelSlots: SlotsMap = {
    default: () => renderLevel(router, depth + 1, fallback, defaultNotFound),
  };

  const buildErrorFallback = (err: unknown, reset: () => void): unknown => {
    const errMatch = router.currentRoute();
    const errFullPath = errMatch.location.fullPath;
    const initialTransitionErr = router.error();
    const resolved = errMatch.resolved ?? router.getResolvedComponents(errMatch.route);

    let didReset = false;
    const safeReset = (): void => {
      if (didReset) return;
      didReset = true;
      reset();
    };

    const handleReset = (): void => {
      const activeErr = router.error();
      if (activeErr !== null && activeErr !== undefined) {
        void router.revalidate().then(
          () => safeReset(),
          () => safeReset()
        );
        return;
      }
      safeReset();
    };

    let isFirstRun = true;
    effect(() => {
      const nextMatch = router.currentRoute();
      const nextErr = router.error();
      if (isFirstRun) {
        isFirstRun = false;
        return;
      }
      if (
        nextMatch.location.fullPath !== errFullPath ||
        (initialTransitionErr != null && nextErr !== initialTransitionErr)
      ) {
        safeReset();
      }
    });

    if (resolved.errorBoundary) {
      return resolved.errorBoundary({ error: err, reset: handleReset });
    }
    const phase: RouteErrorDevContext['phase'] =
      initialTransitionErr != null && err === initialTransitionErr
        ? 'loader/guard'
        : depth < resolved.layouts.length
          ? 'layout'
          : 'page';
    const targetComp =
      phase === 'layout' ? resolved.layouts[depth] : resolved.component;
    const targetEntry =
      phase === 'layout' ? errMatch.route.layoutChain[depth] : errMatch.route.component;

    return defaultErrorComponent(err, handleReset, {
      routePath: errMatch.route.fullPath,
      fullPath: errFullPath,
      phase,
      component: targetComp,
      componentId: targetEntry?.id,
      sourceFile: targetEntry?.sourceFile,
    });
  };

  const hydrateScope = getHydrationScope();
  if (hydrateScope) {
    const boundaryEnd = findTrailingCloseMarkerBefore(hydrateScope.end);
    const boundaryStart = boundaryEnd ? findMatchingOpenMarker(boundaryEnd) : null;
    if (boundaryStart && boundaryEnd) {
      errorBoundary(
        boundaryEnd,
        () => {
          const innerScope = getHydrationScope();
          const dynEnd = innerScope ? findTrailingCloseMarkerBefore(innerScope.end) : null;
          const dynStart = dynEnd ? findMatchingOpenMarker(dynEnd) : null;
          if (innerScope && dynStart && dynEnd) {
            dynamicComponent(dynEnd, getCompForLevel, {}, levelSlots);
            return createHydrateHandle(innerScope.start, innerScope.end) as unknown as Node;
          }
          const levelFrag = document.createDocumentFragment();
          const levelAnchor = document.createComment(`sea-router-comp-${depth}`);
          levelFrag.appendChild(levelAnchor);
          dynamicComponent(levelAnchor, getCompForLevel, {}, levelSlots);
          return levelFrag;
        },
        buildErrorFallback
      );
      return createHydrateHandle(hydrateScope.start, hydrateScope.end) as unknown as Node;
    }
  }

  const frag = document.createDocumentFragment();
  const anchor = document.createComment(`sea-router-depth-${depth}`);
  frag.appendChild(anchor);

  const mountBody = (): Node => {
    const levelFrag = document.createDocumentFragment();
    const levelAnchor = document.createComment(`sea-router-comp-${depth}`);
    levelFrag.appendChild(levelAnchor);
    dynamicComponent(levelAnchor, getCompForLevel, {}, levelSlots);
    return levelFrag;
  };

  errorBoundary(anchor, mountBody, buildErrorFallback);

  return frag;
}

function requireDom(caller: string): void {
  if (typeof document === 'undefined') {
    throw new SeaRouterError(
      'ROUTER_CONTEXT_MISSING',
      `${caller}() requires a DOM. Import "@sea/router/server" for SSR.`
    );
  }
}

function findHydratedElement<T extends Element>(
  hydrateScope: ReturnType<typeof getHydrationScope>,
  tagName: string
): T | null {
  if (!hydrateScope) return null;
  let cursor = hydrateScope.start.nextSibling;
  while (cursor && cursor !== hydrateScope.end && cursor.nodeType === 3 && !(cursor.nodeValue ?? '').trim()) {
    cursor = cursor.nextSibling;
  }
  return cursor && cursor !== hydrateScope.end && cursor.nodeType === 1 && (cursor as Element).tagName === tagName
    ? (cursor as T)
    : null;
}

function mountAttrAndSlots(
  el: HTMLElement,
  hydrated: boolean,
  props: Record<string, unknown>,
  reservedKeys: Set<string>,
  slots: SlotsMap | undefined,
  slotComment: string
): void {
  if (!hydrated) {
    if (props.id) el.id = String(props.id);
    if (props.target) (el as HTMLAnchorElement).target = String(props.target);
    if (props.style) el.setAttribute('style', String(props.style));
    if (props.class) el.className = String(props.class);
    for (const [key, val] of Object.entries(props)) {
      if (!reservedKeys.has(key) && val !== undefined && val !== null) {
        el.setAttribute(key, String(val));
      }
    }
    if (slots?.default) {
      const anchor = document.createComment(slotComment);
      el.appendChild(anchor);
      renderSlot(anchor, slots, 'default');
    } else if (props.children !== undefined) {
      if (props.children instanceof Node) el.appendChild(props.children);
      else el.textContent = String(props.children);
    }
  } else if (slots?.default) {
    const slotClose = findTrailingCloseMarkerInside(el);
    if (slotClose) renderSlot(slotClose, slots, 'default');
  }
}

/**
 * Renders the active matched route and its persistent nested layout hierarchy.
 * Supports `<slot />` composition inside layouts without virtual DOM diffing.
 */
export function RouterView(props?: RouterViewProps): Node {
  const ssrDelegate = getRouterSsrDelegate();
  if (ssrDelegate?.isSsrActive()) {
    return ssrDelegate.renderRouterView(props) as unknown as Node;
  }
  requireDom('RouterView');

  const router = requireRouter(props?.router, 'RouterView');

  // Trigger initial route readiness when mounting directly on lazy/guarded/loader routes
  const current = router.currentRoute();
  const hasLoaderOrGuard =
    Boolean(current.route.loader) || current.route.guardChain.length > 0;
  const hasUnresolvedLazy =
    !current.resolved?.component &&
    (current.route.component?.kind === 'lazy' ||
      current.route.layoutChain.some((l) => l.kind === 'lazy'));
  if (
    hasUnresolvedLazy ||
    (current.data === undefined && router.error() == null && hasLoaderOrGuard)
  ) {
    void router.isReady().catch(() => {});
  }

  return renderLevel(router, 0, props?.fallback, createDefaultNotFoundView(router));
}

/**
 * Optional accessible link component supporting active/exact-active classes,
 * prefetching, programmatic options (replace), and standard anchor attributes.
 */
export function Link(props: LinkProps, slots?: SlotsMap): HTMLAnchorElement {
  const ssrDelegate = getRouterSsrDelegate();
  if (ssrDelegate?.isSsrActive()) {
    return ssrDelegate.renderLink(
      props,
      slots as Record<string, () => unknown> | undefined
    ) as unknown as HTMLAnchorElement;
  }
  requireDom('Link');

  const router = getActiveRouter();
  const hydrateScope = getHydrationScope();
  const hydratedAnchor = findHydratedElement<HTMLAnchorElement>(hydrateScope, 'A');

  const a = hydratedAnchor ?? document.createElement('a');

  const rawTarget = props.to ?? props.href ?? '';
  const isExternal =
    /^https?:\/\//i.test(rawTarget) ||
    rawTarget.startsWith('//') ||
    rawTarget.startsWith('mailto:') ||
    rawTarget.startsWith('tel:');
  const trimmedTarget = rawTarget.trim();
  const isHashOnly = !isExternal && trimmedTarget.startsWith('#');

  const base = router ? router.base : '/';
  let targetPath = rawTarget;

  if (!isExternal && rawTarget && !isHashOnly) {
    targetPath = buildPath(rawTarget, {
      params: props.params,
      query: props.query,
      hash: props.hash,
    });
  } else if (isHashOnly) {
    targetPath = props.hash
      ? props.hash.startsWith('#')
        ? props.hash
        : `#${props.hash}`
      : trimmedTarget;
  }

  let hrefVal = targetPath;
  if (!isExternal && !isHashOnly && router && base !== '/') {
    if (!hrefVal.startsWith(base)) {
      const cleanBase = base.replace(/\/+$/, '');
      const cleanPath = hrefVal.startsWith('/') ? hrefVal : `/${hrefVal}`;
      hrefVal = `${cleanBase}${cleanPath}`;
    }
  }

  if (!hydratedAnchor) {
    a.setAttribute('href', hrefVal || '#');
    if (props.rel) a.rel = props.rel;
    if (props.download !== undefined) a.setAttribute('download', props.download);
    if (props.title) a.title = props.title;
  }
  mountAttrAndSlots(
    a,
    Boolean(hydratedAnchor),
    props as Record<string, unknown>,
    new Set([
      'to', 'href', 'params', 'query', 'hash', 'replace', 'class',
      'activeClass', 'exactActiveClass', 'ariaCurrent', 'prefetch',
      'viewTransition', 'target', 'rel', 'download', 'title', 'id', 'style',
      'scroll', 'scrollBehavior', 'children',
    ]),
    slots,
    'sea-link-slot'
  );

  if (!isExternal && router) {
    a.addEventListener('click', (e: MouseEvent) => {
      if (e.defaultPrevented) return;
      if (e.button !== 0 || e.metaKey || e.altKey || e.ctrlKey || e.shiftKey) return;
      if (props.target && props.target !== '_self') return;
      if (props.download !== undefined) return;

      e.preventDefault();
      void router
        .navigate(targetPath, {
          replace: props.replace,
          viewTransition: props.viewTransition,
          scroll: props.scroll,
          scrollBehavior: props.scrollBehavior,
        })
        .catch(() => {});
    });

    if (!isHashOnly) {
      if (props.prefetch === 'mount') {
        void router.prefetch(targetPath);
      } else if (props.prefetch === 'hover') {
        const onHover = () => {
          void router.prefetch(targetPath);
        };
        a.addEventListener('mouseenter', onHover, { once: true });
        a.addEventListener('focus', onHover, { once: true });
      }
    }

    const activeClass = props.activeClass ?? 'router-link-active';
    const exactActiveClass = props.exactActiveClass ?? 'router-link-exact-active';
    const baseClass = props.class ?? '';
    const parsedTarget = isHashOnly ? null : parseLocation(targetPath, base);

    effect(() => {
      const current = router.currentRoute();
      const currentPath = current.location.pathname;
      const isExact = isHashOnly
        ? current.location.hash === targetPath
        : currentPath === parsedTarget!.pathname;
      const isActive = isHashOnly
        ? isExact
        : isExact ||
          (parsedTarget!.pathname !== '/' && currentPath.startsWith(`${parsedTarget!.pathname}/`));

      const classes = new Set(baseClass.split(/\s+/).filter(Boolean));
      if (isActive && activeClass) {
        for (const c of activeClass.split(/\s+/).filter(Boolean)) {
          classes.add(c);
        }
      }
      if (isExact && exactActiveClass) {
        for (const c of exactActiveClass.split(/\s+/).filter(Boolean)) {
          classes.add(c);
        }
      }

      a.className = Array.from(classes).join(' ');

      if (isExact) {
        a.setAttribute('aria-current', props.ariaCurrent ?? 'page');
      } else {
        a.removeAttribute('aria-current');
      }
    });
  }

  if (hydratedAnchor && hydrateScope) {
    return createHydrateHandle(
      hydrateScope.start,
      hydrateScope.end
    ) as unknown as HTMLAnchorElement;
  }

  return a;
}

export function useRouter(): Router {
  return requireRouter(undefined, 'useRouter');
}

export function useCurrentRoute(): MatchedRoute {
  return currentRoute();
}

export function useParams(): RouteParams;
export function useParams(key: string): string | undefined;
export function useParams(key?: string): RouteParams | string | undefined {
  return key !== undefined ? params(key) : params();
}

export function useQuery(): RouteQuery;
export function useQuery(key: string): string | string[] | undefined;
export function useQuery(key?: string): RouteQuery | string | string[] | undefined {
  return key !== undefined ? query(key) : query();
}

export function useIsNavigating(): boolean {
  return isNavigating();
}

export function useRouteError(): unknown {
  return routeError();
}

export function useLoaderData<T = unknown>(): T {
  return loaderData<T>();
}

export function useRevalidate(): () => Promise<boolean> {
  const router = getActiveRouter();
  if (router) {
    return () => router.revalidate();
  }
  return () => revalidate();
}

export function useActionData<T = unknown>(): T | undefined {
  return actionData<T>();
}

export function useIsSubmitting(): boolean {
  return isSubmitting();
}

export function useIsRevalidating(): boolean {
  return isRevalidating();
}

export function useOptimistic<T, A = unknown>(
  source: () => T,
  updateFn: (current: T, action: A) => T
): [getter: () => T, update: (action: A) => () => void, pendingCount: () => number] {
  return createOptimistic(source, updateFn);
}

export { invalidate, invalidateAll };

export function useSubmit(): (
  target: HTMLFormElement | FormData,
  options?: import('./types').SubmitOptions
) => Promise<unknown> {
  const router = getActiveRouter();
  if (router) {
    return (target, options) => router.submit(target, options);
  }
  return (target, options) => submit(target, options);
}

/**
 * Progressive enhancement `<Form />` component integrating with `@sea/router`.
 * GET submissions serialize form fields into URL search params; POST/PUT/PATCH/DELETE
 * trigger router actions and automatically revalidate active route loaders.
 */
export function Form(props: FormProps, slots?: SlotsMap): HTMLFormElement {
  const ssrDelegate = getRouterSsrDelegate();
  if (ssrDelegate?.isSsrActive() && ssrDelegate.renderForm) {
    return ssrDelegate.renderForm(
      props,
      slots as Record<string, () => unknown> | undefined
    ) as unknown as HTMLFormElement;
  }
  requireDom('Form');

  const router = getActiveRouter();
  const hydrateScope = getHydrationScope();
  const hydratedForm = findHydratedElement<HTMLFormElement>(hydrateScope, 'FORM');
  const form = hydratedForm ?? document.createElement('form');
  const methodAttr = (props.method ?? 'post').toLowerCase();

  if (!hydratedForm) {
    if (props.action) form.setAttribute('action', props.action);
    form.setAttribute('method', methodAttr);
    if (props.encType) form.setAttribute('enctype', props.encType);
  }
  mountAttrAndSlots(
    form,
    Boolean(hydratedForm),
    props as Record<string, unknown>,
    new Set([
      'action', 'method', 'replace', 'revalidate', 'onAction',
      'onSubmit', 'resetOnSuccess', 'class', 'id', 'style', 'target', 'encType', 'children',
    ]),
    slots,
    'sea-form-slot'
  );

  form.addEventListener('submit', (e: SubmitEvent) => {
    if (props.target && props.target !== '_self') return;
    if (e.defaultPrevented) return;

    const formData = new FormData(form);
    if (props.onSubmit) {
      const customResult = props.onSubmit(e, formData);
      if (customResult === false || e.defaultPrevented) {
        e.preventDefault();
        return;
      }
    }

    if (!router) return;
    e.preventDefault();

    void router
      .submit(form, {
        action: props.action,
        method: props.method,
        replace: props.replace,
        revalidate: props.revalidate,
        onAction: props.onAction,
        resetOnSuccess: props.resetOnSuccess,
        invalidate: props.invalidate,
        optimistic: props.optimistic,
      })
      .then((res) => {
        const isFailure =
          typeof res === 'object' &&
          res !== null &&
          (res as { __seaActionFailure?: boolean }).__seaActionFailure === true;
        if (props.resetOnSuccess && !isFailure) {
          form.reset();
        }
      })
      .catch(() => {});
  });

  if (hydratedForm && hydrateScope) {
    return createHydrateHandle(
      hydrateScope.start,
      hydrateScope.end
    ) as unknown as HTMLFormElement;
  }

  return form;
}

function toDomNode(val: unknown): Node {
  if (val === null || val === undefined || val === false) {
    return document.createTextNode('');
  }
  if (val instanceof Node) {
    return val;
  }
  return document.createTextNode(String(val));
}

function isPromiseLike<T>(val: unknown): val is PromiseLike<T> {
  return (
    val !== null &&
    (typeof val === 'object' || typeof val === 'function') &&
    typeof (val as { then?: unknown }).then === 'function'
  );
}

/**
 * Universal asynchronous boundary `<Await />`.
 * Streams out-of-order HTML chunks during SSR and updates reactively on the client.
 */
export function Await<T = unknown>(
  props: AwaitProps<T>,
  slots?: Record<string, (...args: unknown[]) => unknown>
): Node {
  const ssrDelegate = getRouterSsrDelegate();
  if (ssrDelegate?.isSsrActive() && ssrDelegate.renderAwait) {
    return ssrDelegate.renderAwait(
      props as AwaitProps<unknown>,
      slots
    ) as unknown as Node;
  }
  requireDom('Await');

  const stateSig = signal<{
    status: 'pending' | 'resolved' | 'rejected';
    value?: T;
    error?: unknown;
  }>(
    isPromiseLike<T>(props.resolve)
      ? { status: 'pending' }
      : { status: 'resolved', value: props.resolve as T }
  );

  let cancelled = false;
  if (isPromiseLike<T>(props.resolve)) {
    Promise.resolve(props.resolve).then(
      (val) => {
        if (!cancelled) stateSig.set({ status: 'resolved', value: val });
      },
      (err) => {
        if (!cancelled) stateSig.set({ status: 'rejected', error: err });
      }
    );
  }

  const frag = document.createDocumentFragment();
  const anchor = document.createComment('sea-await');
  frag.appendChild(anchor);

  const renderPending = (): Node => {
    if (props.pending) return toDomNode(props.pending());
    if (slots?.pending) return toDomNode(slots.pending());
    return document.createTextNode('');
  };

  const renderThen = (): Node => {
    const val = stateSig.peek().value as T;
    if (props.then) return toDomNode(props.then(val));
    if (slots?.then) return toDomNode(slots.then(val));
    if (slots?.default) return toDomNode(slots.default(val));
    return document.createTextNode(val == null ? '' : String(val));
  };

  const renderCatch = (): Node => {
    const err = stateSig.peek().error;
    if (props.catch) return toDomNode(props.catch(err));
    if (slots?.catch) return toDomNode(slots.catch(err));
    return document.createTextNode(
      err instanceof Error ? err.message : String(err ?? 'Error')
    );
  };

  ifBlock(
    anchor,
    () => {
      const s = stateSig.get();
      if (s.status === 'pending') return 0;
      if (s.status === 'resolved') return 1;
      return 2;
    },
    [renderPending, renderThen, renderCatch]
  );

  return frag;
}

