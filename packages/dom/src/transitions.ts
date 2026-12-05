import { getOwner, onCleanup, type Owner } from '@sea/reactivity';

export type EasingFn = (t: number) => number;

export interface TransitionConfig {
  delay?: number;
  duration?: number;
  easing?: EasingFn;
  css?: (t: number, u: number) => string;
  tick?: (t: number, u: number) => void;
}

export type TransitionFn<P = Record<string, unknown>> = (
  node: Element,
  params?: P
) => TransitionConfig;

export interface AnimationConfig {
  delay?: number;
  duration?: number;
  easing?: EasingFn;
  css?: (t: number, u: number) => string;
  tick?: (t: number, u: number) => void;
}

export type AnimateFn<P = Record<string, unknown>> = (
  node: Element,
  ctx: { from: DOMRect; to: DOMRect },
  params?: P
) => AnimationConfig;

export interface FadeParams {
  delay?: number;
  duration?: number;
  easing?: EasingFn;
}

export interface FlyParams {
  delay?: number;
  duration?: number;
  easing?: EasingFn;
  x?: number | string;
  y?: number | string;
  opacity?: number;
}

export interface ScaleParams {
  delay?: number;
  duration?: number;
  easing?: EasingFn;
  start?: number;
  opacity?: number;
}

export interface SlideParams {
  delay?: number;
  duration?: number;
  easing?: EasingFn;
  axis?: 'x' | 'y';
}

export interface FlipParams {
  delay?: number;
  duration?: number | ((len: number) => number);
  easing?: EasingFn;
}

export interface TransitionOptions {
  local?: boolean;
}

const linear: EasingFn = (t) => t;
const cubicOut: EasingFn = (t) => 1 - Math.pow(1 - t, 3);

function splitCssUnit(value: number | string | undefined, fallbackUnit = 'px'): [number, string] {
  if (typeof value === 'number') return [value, fallbackUnit];
  if (typeof value === 'string') {
    const m = /^(-?[\d.]+)([a-z%]*)$/i.exec(value.trim());
    if (m) return [Number(m[1]), m[2] || fallbackUnit];
  }
  return [0, fallbackUnit];
}

function getComputedStyleSafe(node: Element): CSSStyleDeclaration | null {
  if (typeof getComputedStyle === 'function') {
    try {
      return getComputedStyle(node);
    } catch {
      return null;
    }
  }
  return null;
}

export function fade(node: Element, params: FadeParams = {}): TransitionConfig {
  const style = getComputedStyleSafe(node);
  const targetOpacity = style && style.opacity ? Number(style.opacity) || 1 : 1;
  return {
    delay: params.delay ?? 0,
    duration: params.duration ?? 200,
    easing: params.easing ?? linear,
    css: (t) => `opacity: ${t * targetOpacity}`,
  };
}

export function fly(node: Element, params: FlyParams = {}): TransitionConfig {
  const style = getComputedStyleSafe(node);
  const targetOpacity = style && style.opacity ? Number(style.opacity) || 1 : 1;
  const baseTransform =
    style && style.transform && style.transform !== 'none' ? style.transform : '';
  const [xVal, xUnit] = splitCssUnit(params.x ?? 0);
  const [yVal, yUnit] = splitCssUnit(params.y ?? 0);
  const startOpacity = params.opacity ?? 0;
  const dOpacity = targetOpacity * (1 - startOpacity);

  return {
    delay: params.delay ?? 0,
    duration: params.duration ?? 300,
    easing: params.easing ?? cubicOut,
    css: (t, u) =>
      `transform: ${baseTransform} translate(${u * xVal}${xUnit}, ${u * yVal}${yUnit}); opacity: ${
        targetOpacity - dOpacity * u
      }`,
  };
}

export function scale(node: Element, params: ScaleParams = {}): TransitionConfig {
  const style = getComputedStyleSafe(node);
  const targetOpacity = style && style.opacity ? Number(style.opacity) || 1 : 1;
  const baseTransform =
    style && style.transform && style.transform !== 'none' ? style.transform : '';
  const start = params.start ?? 0;
  const startOpacity = params.opacity ?? 0;
  const sDiff = 1 - start;
  const oDiff = targetOpacity * (1 - startOpacity);

  return {
    delay: params.delay ?? 0,
    duration: params.duration ?? 250,
    easing: params.easing ?? cubicOut,
    css: (_t, u) =>
      `transform: ${baseTransform} scale(${1 - sDiff * u}); opacity: ${
        targetOpacity - oDiff * u
      }`,
  };
}

export function slide(node: Element, params: SlideParams = {}): TransitionConfig {
  const style = getComputedStyleSafe(node);
  const axis = params.axis ?? 'y';
  const isX = axis === 'x';
  const dimProp = isX ? 'width' : 'height';
  const rect = typeof node.getBoundingClientRect === 'function' ? node.getBoundingClientRect() : null;
  const rawDim = isX
    ? (parseFloat(style?.width || '') || rect?.width || 0)
    : (parseFloat(style?.height || '') || rect?.height || 0);
  const opacity = style && style.opacity ? Number(style.opacity) || 1 : 1;

  return {
    delay: params.delay ?? 0,
    duration: params.duration ?? 250,
    easing: params.easing ?? cubicOut,
    css: (t) =>
      `overflow: hidden; opacity: ${Math.min(t * 20, 1) * opacity}; ${dimProp}: ${t * rawDim}px;`,
  };
}

export function flip(
  _node: Element,
  { from, to }: { from: DOMRect; to: DOMRect },
  params: FlipParams = {}
): AnimationConfig {
  const dx = from.left - to.left;
  const dy = from.top - to.top;
  const d = Math.sqrt(dx * dx + dy * dy);
  const duration =
    typeof params.duration === 'function' ? params.duration(d) : (params.duration ?? Math.sqrt(d) * 120);

  return {
    delay: params.delay ?? 0,
    duration,
    easing: params.easing ?? cubicOut,
    css: (_t, u) => `transform: translate(${u * dx}px, ${u * dy}px);`,
  };
}

function dispatchTransitionEvent(node: Element, name: string): void {
  if (typeof node.dispatchEvent !== 'function') return;
  try {
    const ev =
      typeof CustomEvent === 'function' ? new CustomEvent(name) : new Event(name);
    node.dispatchEvent(ev);
  } catch {
    // ignore dispatch failures in constrained DOMs
  }
}

function parseCssStringToKeyframe(css: string): Record<string, string> {
  const frame: Record<string, string> = {};
  const parts = css.split(';');
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i]!.trim();
    if (!part) continue;
    const colon = part.indexOf(':');
    if (colon <= 0) continue;
    const rawProp = part.slice(0, colon).trim();
    const val = part.slice(colon + 1).trim();
    const camelProp = rawProp.replace(/-([a-z])/g, (_, ch: string) => ch.toUpperCase());
    frame[camelProp] = val;
  }
  return frame;
}

function runConfigAnimation(
  node: Element,
  config: TransitionConfig | AnimationConfig,
  direction: 'in' | 'out',
  eventPrefix: 'intro' | 'outro' | null
): { promise: Promise<void>; cancel: () => void } {
  const delay = Math.max(0, config.delay ?? 0);
  const duration = Math.max(0, config.duration ?? 250);
  const easing = config.easing ?? linear;
  const isIn = direction === 'in';

  if (eventPrefix) dispatchTransitionEvent(node, `${eventPrefix}start`);

  if (duration === 0 && delay === 0) {
    const t = isIn ? 1 : 0;
    config.tick?.(t, 1 - t);
    if (eventPrefix) dispatchTransitionEvent(node, `${eventPrefix}end`);
    return {
      promise: Promise.resolve(),
      cancel: () => {},
    };
  }

  let cancelled = false;
  let timerId: ReturnType<typeof setTimeout> | null = null;
  let rafId: number | null = null;
  let waapiAnim: Animation | null = null;
  let resolvePromise: () => void = () => {};

  const promise = new Promise<void>((resolve) => {
    resolvePromise = resolve;
  });

  const finish = (): void => {
    if (cancelled) return;
    cancelled = true;
    if (eventPrefix) dispatchTransitionEvent(node, `${eventPrefix}end`);
    resolvePromise();
  };

  const cancel = (): void => {
    if (cancelled) return;
    cancelled = true;
    if (timerId !== null) clearTimeout(timerId);
    if (rafId !== null && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(rafId);
    if (waapiAnim) {
      try {
        waapiAnim.cancel();
      } catch {
        // ignore
      }
    }
    resolvePromise();
  };

  // Try WAAPI when `css` is provided and `element.animate` is supported
  const canWaapi =
    Boolean(config.css) && typeof (node as Element & { animate?: unknown }).animate === 'function';

  if (canWaapi && config.css && !config.tick) {
    const steps = 6;
    const keyframes: Record<string, string>[] = [];
    for (let i = 0; i <= steps; i++) {
      const progress = i / steps;
      const eased = easing(progress);
      const t = isIn ? eased : 1 - eased;
      keyframes.push(parseCssStringToKeyframe(config.css(t, 1 - t)));
    }
    try {
      waapiAnim = (node as Element).animate(keyframes, {
        duration,
        delay,
        fill: 'none',
      });
      waapiAnim.finished?.catch(() => {});
      waapiAnim.onfinish = finish;
      waapiAnim.oncancel = () => {
        cancelled = true;
        resolvePromise();
      };
      return { promise, cancel };
    } catch {
      waapiAnim = null;
    }
  }

  // Fallback timer / rAF progression for `tick` or non-WAAPI environments
  const applyProgress = (rawProgress: number): void => {
    const clamped = Math.min(1, Math.max(0, rawProgress));
    const eased = easing(clamped);
    const t = isIn ? eased : 1 - eased;
    const u = 1 - t;
    config.tick?.(t, u);
    if (config.css && node instanceof HTMLElement) {
      const stylePairs = parseCssStringToKeyframe(config.css(t, u));
      for (const [k, v] of Object.entries(stylePairs)) {
        (node.style as unknown as Record<string, string>)[k] = v;
      }
    }
  };

  const initialT = isIn ? 0 : 1;
  config.tick?.(initialT, 1 - initialT);

  const startLoop = (): void => {
    if (cancelled) return;
    if (typeof requestAnimationFrame === 'function' && typeof performance !== 'undefined') {
      const startTime = performance.now();
      const step = (now: number): void => {
        if (cancelled) return;
        const p = duration <= 0 ? 1 : (now - startTime) / duration;
        applyProgress(p);
        if (p < 1) {
          rafId = requestAnimationFrame(step);
        } else {
          finish();
        }
      };
      rafId = requestAnimationFrame(step);
    } else {
      timerId = setTimeout(() => {
        if (cancelled) return;
        applyProgress(1);
        finish();
      }, duration);
    }
  };

  if (delay > 0) {
    timerId = setTimeout(startLoop, delay);
  } else {
    startLoop();
  }

  return { promise, cancel };
}

interface OutroEntry {
  run: () => Promise<void>;
  local: boolean;
}

interface AnimateEntry {
  fn: AnimateFn<any>;
  getParams?: () => unknown;
}

const subOwners = new WeakMap<Owner, Set<Owner>>();
const ownerOutros = new WeakMap<Owner, Set<OutroEntry>>();
const ownerAnimateNodes = new WeakMap<Owner, Set<Element>>();
const nodeAnimates = new WeakMap<Element, AnimateEntry>();

export function attachTransitionOwner(parentOwner: Owner | null, childOwner: Owner): void {
  if (!parentOwner) return;
  let set = subOwners.get(parentOwner);
  if (!set) {
    set = new Set();
    subOwners.set(parentOwner, set);
  }
  set.add(childOwner);
  onCleanup(() => {
    set!.delete(childOwner);
  });
}

function collectOutros(
  owner: Owner | null,
  includeLocal: boolean,
  out: Array<() => Promise<void>>
): void {
  if (!owner) return;
  const entries = ownerOutros.get(owner);
  if (entries) {
    for (const entry of entries) {
      if (includeLocal || !entry.local) {
        out.push(entry.run);
      }
    }
  }
  const subs = subOwners.get(owner);
  if (subs) {
    for (const sub of subs) {
      collectOutros(sub, false, out);
    }
  }
}

export function hasBlockOutros(owner: Owner | null): boolean {
  if (!owner) return false;
  const list: Array<() => Promise<void>> = [];
  collectOutros(owner, true, list);
  return list.length > 0;
}

export function runBlockOutros(owner: Owner | null): Promise<void> {
  if (!owner) return Promise.resolve();
  const list: Array<() => Promise<void>> = [];
  collectOutros(owner, true, list);
  if (list.length === 0) return Promise.resolve();
  return Promise.all(list.map((fn) => fn())).then(() => undefined);
}

export function registerTransition<P = Record<string, unknown>>(
  node: Element,
  direction: 'both' | 'in' | 'out',
  fn: TransitionFn<P>,
  getParams?: () => P,
  options?: TransitionOptions
): void {
  let activeCancel: (() => void) | null = null;

  if (direction === 'both' || direction === 'in') {
    const cfg = fn(node, getParams ? getParams() : undefined);
    const anim = runConfigAnimation(node, cfg, 'in', 'intro');
    activeCancel = anim.cancel;
    onCleanup(() => {
      activeCancel?.();
      activeCancel = null;
    });
  }

  if (direction === 'both' || direction === 'out') {
    const owner = getOwner();
    if (owner) {
      let set = ownerOutros.get(owner);
      if (!set) {
        set = new Set();
        ownerOutros.set(owner, set);
      }
      const entry: OutroEntry = {
        local: Boolean(options?.local),
        run: () => {
          activeCancel?.();
          const cfg = fn(node, getParams ? getParams() : undefined);
          const anim = runConfigAnimation(node, cfg, 'out', 'outro');
          activeCancel = anim.cancel;
          return anim.promise;
        },
      };
      set.add(entry);
      onCleanup(() => {
        set!.delete(entry);
        activeCancel?.();
        activeCancel = null;
      });
    }
  }
}

export function registerAnimate<P = Record<string, unknown>>(
  node: Element,
  fn: AnimateFn<P>,
  getParams?: () => P
): void {
  nodeAnimates.set(node, { fn: fn as AnimateFn<any>, getParams });
  const owner = getOwner();
  if (owner) {
    let set = ownerAnimateNodes.get(owner);
    if (!set) {
      set = new Set();
      ownerAnimateNodes.set(owner, set);
    }
    set.add(node);
    onCleanup(() => {
      set!.delete(node);
      nodeAnimates.delete(node);
    });
  }
}

function collectOwnerAnimateNodes(owner: Owner, out: Element[]): void {
  const direct = ownerAnimateNodes.get(owner);
  if (direct) {
    for (const el of direct) out.push(el);
  }
  const subs = subOwners.get(owner);
  if (subs) {
    for (const sub of subs) collectOwnerAnimateNodes(sub, out);
  }
}

export function captureFlipRects(owners: Iterable<Owner>): Map<Element, DOMRect> {
  const rects = new Map<Element, DOMRect>();
  for (const owner of owners) {
    const nodes: Element[] = [];
    collectOwnerAnimateNodes(owner, nodes);
    for (let i = 0; i < nodes.length; i++) {
      const el = nodes[i]!;
      if (typeof el.getBoundingClientRect === 'function') {
        rects.set(el, el.getBoundingClientRect());
      }
    }
  }
  return rects;
}

export function playFlipAnimations(beforeRects: Map<Element, DOMRect>): void {
  if (beforeRects.size === 0) return;
  for (const [el, from] of beforeRects) {
    if (!el.parentNode || typeof el.getBoundingClientRect !== 'function') continue;
    const entry = nodeAnimates.get(el);
    if (!entry) continue;
    const to = el.getBoundingClientRect();
    if (
      Math.abs(from.left - to.left) < 0.01 &&
      Math.abs(from.top - to.top) < 0.01 &&
      Math.abs(from.width - to.width) < 0.01 &&
      Math.abs(from.height - to.height) < 0.01
    ) {
      continue;
    }
    const cfg = entry.fn(el, { from, to }, entry.getParams?.());
    runConfigAnimation(el, cfg, 'in', null);
  }
}
