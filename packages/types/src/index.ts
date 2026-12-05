export type SlotFn = () => Node;

export type SlotsMap = Record<string, SlotFn>;

export type SeaComponent<
  P extends object = Record<string, unknown>,
  S extends SlotsMap = SlotsMap,
> = (props: P, slots?: S) => Node;

export type ComponentProps<C> = C extends (props: infer P, ...args: never[]) => Node
  ? P
  : C extends SeaComponent<infer P, SlotsMap>
    ? P
    : never;

export type ComponentSlots<C> = C extends (props: never, slots?: infer S) => Node
  ? NonNullable<S>
  : C extends SeaComponent<object, infer S>
    ? S
    : never;

export interface RefObject<T = Element> {
  current: T | null;
}

export type RefCallback<T = Element> = (target: T | null) => void;

export type RefTarget<T = Element> = RefObject<T> | RefCallback<T>;

export interface ContextHandle<T> {
  provide(value: T): void;
  inject(): T;
}

export interface MountedApp {
  unmount(): void;
}

export interface EventModifiers {
  preventDefault?: boolean;
  prevent?: boolean;
  stopPropagation?: boolean;
  stop?: boolean;
  stopImmediate?: boolean;
  stopImmediatePropagation?: boolean;
  once?: boolean;
  capture?: boolean;
  passive?: boolean;
  self?: boolean;
  enter?: boolean;
  escape?: boolean;
  esc?: boolean;
  space?: boolean;
  tab?: boolean;
  up?: boolean;
  down?: boolean;
  left?: boolean;
  right?: boolean;
  backspace?: boolean;
  delete?: boolean;
  ctrl?: boolean;
  shift?: boolean;
  alt?: boolean;
  meta?: boolean;
  cmd?: boolean;
}

export type EventHandler<E extends Event = Event> = (event: E) => void;

export interface ActionReturn<P = unknown> {
  update?: (params: P) => void;
  destroy?: () => void;
}

export type ActionFn<T extends Element = Element, P = undefined> = (
  node: T,
  params: P
) => ActionReturn<P> | void;

export type ClassBindingMap = Record<string, boolean | null | undefined>;

export type StyleBindingValue = string | number | boolean | null | undefined;

export type ErrorFallback = (error: unknown, reset: () => void) => Node | string | null | undefined;
export type ErrorHandler = (error: unknown, reset: () => void) => void;

export type PortalTarget =
  | string
  | Element
  | DocumentFragment
  | { current: Element | null }
  | null
  | undefined;

export interface TransitionConfig {
  delay?: number;
  duration?: number;
  easing?: (t: number) => number;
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
  easing?: (t: number) => number;
  css?: (t: number, u: number) => string;
  tick?: (t: number, u: number) => void;
}

export type AnimateFn<P = Record<string, unknown>> = (
  node: Element,
  ctx: { from: DOMRect; to: DOMRect },
  params?: P
) => AnimationConfig;

export interface ImageProps {
  readonly src: string;
  readonly alt?: string;
  readonly width?: number | string;
  readonly height?: number | string;
  readonly srcset?: string;
  readonly sizes?: string;
  readonly widths?: readonly number[];
  readonly priority?: boolean;
  readonly loading?: 'lazy' | 'eager';
  readonly decoding?: 'async' | 'sync' | 'auto';
  readonly placeholder?: 'blur' | 'empty';
  readonly blurDataURL?: string;
  readonly class?: string;
  readonly style?: string;
  readonly aspectRatio?: number | string;
  readonly onLoad?: (e: Event) => void;
  readonly onError?: (e: Event) => void;
  readonly [key: string]: unknown;
}

export interface PictureSource {
  readonly srcset: string;
  readonly type?: string;
  readonly media?: string;
  readonly sizes?: string;
  readonly width?: number | string;
  readonly height?: number | string;
}

export interface PictureProps extends ImageProps {
  readonly sources?: readonly PictureSource[];
}

export interface SeaSfcPrimitives {
  state<T>(initialValue: T): T;
  derive<T>(computation: () => T): T;
  effect(fn: () => void | (() => void)): () => void;
  props<T extends object = Record<string, unknown>>(): T;
  bindable<T = undefined>(defaultValue?: T): T;
  ref<T = Element>(initial?: T | null): RefObject<T>;
  context<T>(key: symbol | string, defaultValue?: T): ContextHandle<T>;
  optimistic<T, A = unknown>(
    source: () => T,
    updateFn: (current: T, action: A) => T
  ): [() => T, (action: A) => () => void];
}

/**
 * Identity helper preserving strong TypeScript prop and slot inference for component factories.
 */
export function defineComponent<
  P extends object = Record<string, unknown>,
  S extends SlotsMap = SlotsMap,
>(component: SeaComponent<P, S>): SeaComponent<P, S> {
  return component;
}

export type CustomElementProps<P extends object = Record<string, unknown>> = P & {
  slot?: string;
  part?: string;
  exportparts?: string;
  children?: unknown;
};

export interface MountAdapterConfig<
  P extends object = Record<string, unknown>,
  THandle = unknown,
> {
  mount(container: HTMLElement, props: P): THandle;
  update?(handle: THandle, props: P): void;
  unmount?(handle: THandle, container: HTMLElement): void;
}
