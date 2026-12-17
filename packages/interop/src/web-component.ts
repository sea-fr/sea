import { effect, onCleanup, signal, untrack, type Signal } from '@sea/reactivity';
import { mount, type ComponentFn, type MountedApp, type SlotsMap } from '@sea/runtime';

export interface DefineSeaElementOptions<P extends Record<string, unknown> = Record<string, unknown>> {
  /** Prop names bridged between element attributes/properties and Sea component props. */
  props?: ReadonlyArray<Extract<keyof P, string>>;
  /** CustomEvent names emitted when the Sea component calls `on<Event>(detail)`. */
  events?: ReadonlyArray<string>;
  /** Initial default prop values. */
  defaults?: Partial<P>;
  /** Attach an open Shadow DOM (`{ mode: 'open' }` by default), or `false` for Light DOM. */
  shadow?: boolean | ShadowRootInit;
  /** Optional CSS stylesheet injected into the ShadowRoot when Shadow DOM is active. */
  styles?: string;
  /** Map Sea component `<slot>` outlets into native Shadow DOM `<slot>` elements. Defaults to `true` when Shadow DOM is enabled. */
  nativeSlots?: boolean;
}

function toKebabCase(name: string): string {
  return name.replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase();
}

function coerceAttributeValue(raw: string | null, fallback: unknown): unknown {
  if (raw === null) return fallback;
  if (typeof fallback === 'boolean') {
    return raw !== 'false';
  }
  if (typeof fallback === 'number') {
    const num = Number(raw);
    return Number.isNaN(num) ? fallback : num;
  }
  return raw;
}

export type SeaCustomElementClass = {
  new (): HTMLElement;
  readonly observedAttributes: string[];
};

export function defineSeaElement<P extends Record<string, unknown> = Record<string, unknown>>(
  tagName: string,
  Component: ComponentFn<P>,
  options: DefineSeaElementOptions<P> = {}
): SeaCustomElementClass {
  const propNames = options.props ?? [];
  const eventNames = options.events ?? [];
  const defaults = options.defaults ?? ({} as Partial<P>);
  const attrToProp = new Map<string, string>();
  const observed: string[] = [];

  for (const propName of propNames) {
    attrToProp.set(propName, propName);
    observed.push(propName);
    const kebab = toKebabCase(propName);
    if (kebab !== propName) {
      attrToProp.set(kebab, propName);
      observed.push(kebab);
    }
  }

  class SeaCustomElement extends HTMLElement {
    static readonly observedAttributes = observed;

    readonly #signals = new Map<string, Signal<unknown>>();
    #app: MountedApp | null = null;
    #shadowHost: ShadowRoot | null = null;
    #styleEl: HTMLStyleElement | null = null;

    constructor() {
      super();
      for (const propName of propNames) {
        if (Object.prototype.hasOwnProperty.call(this, propName)) {
          const initial = (this as unknown as Record<string, unknown>)[propName];
          delete (this as unknown as Record<string, unknown>)[propName];
          this.#getSignal(propName).set(initial);
        }
      }
    }

    #getSignal(propName: string): Signal<unknown> {
      let sig = this.#signals.get(propName);
      if (!sig) {
        sig = signal<unknown>(defaults[propName as keyof P]);
        this.#signals.set(propName, sig);
      }
      return sig;
    }

    getPropValue(propName: string): unknown {
      return this.#getSignal(propName).get();
    }

    setPropValue(propName: string, value: unknown): void {
      this.#getSignal(propName).set(value);
    }

    connectedCallback(): void {
      if (this.#app) return;

      const useShadow = options.shadow !== false;
      let mountTarget: HTMLElement | ShadowRoot = this;

      if (useShadow) {
        if (!this.#shadowHost) {
          this.#shadowHost =
            this.shadowRoot ??
            this.attachShadow(
              typeof options.shadow === 'object' ? options.shadow : { mode: 'open' }
            );
        }
        if (options.styles && !this.#styleEl) {
          this.#styleEl = document.createElement('style');
          this.#styleEl.textContent = options.styles;
          this.#shadowHost.appendChild(this.#styleEl);
        }
        mountTarget = this.#shadowHost;
      }

      for (const attrName of observed) {
        if (this.hasAttribute(attrName)) {
          const propName = attrToProp.get(attrName)!;
          this.#getSignal(propName).set(
            coerceAttributeValue(this.getAttribute(attrName), defaults[propName as keyof P])
          );
        }
      }

      const propBag = {} as P;
      for (const propName of propNames) {
        const sig = this.#getSignal(propName);
        Object.defineProperty(propBag, propName, {
          enumerable: true,
          configurable: true,
          get: () => sig.get(),
        });
      }

      for (const evName of eventNames) {
        const handlerProp = `on${evName}`;
        Object.defineProperty(propBag, handlerProp, {
          enumerable: true,
          configurable: true,
          value: (detail: unknown) => {
            this.dispatchEvent(
              new CustomEvent(evName, {
                detail,
                bubbles: true,
                composed: true,
              })
            );
          },
        });
      }

      const useNativeSlots = options.nativeSlots ?? useShadow;
      const slotsBridge = useNativeSlots
        ? (new Proxy(
            {},
            {
              get(_target, slotKey) {
                if (typeof slotKey !== 'string') return undefined;
                return () => {
                  const slotEl = document.createElement('slot');
                  if (slotKey !== 'default') {
                    slotEl.setAttribute('name', slotKey);
                  }
                  return slotEl;
                };
              },
            }
          ) as Record<string, () => Node>)
        : {};

      this.#app = mount(
        Component as ComponentFn<Record<string, unknown>>,
        mountTarget,
        propBag,
        slotsBridge
      );
    }

    attributeChangedCallback(name: string, oldValue: string | null, newValue: string | null): void {
      if (oldValue === newValue) return;
      const propName = attrToProp.get(name);
      if (!propName) return;
      this.#getSignal(propName).set(
        coerceAttributeValue(newValue, defaults[propName as keyof P])
      );
    }

    disconnectedCallback(): void {
      if (this.#app) {
        this.#app.unmount();
        this.#app = null;
      }
    }
  }

  for (const propName of propNames) {
    Object.defineProperty(SeaCustomElement.prototype, propName, {
      enumerable: true,
      configurable: true,
      get(this: SeaCustomElement): unknown {
        return this.getPropValue(propName);
      },
      set(this: SeaCustomElement, value: unknown): void {
        this.setPropValue(propName, value);
      },
    });
  }

  if (typeof customElements !== 'undefined' && !customElements.get(tagName)) {
    customElements.define(tagName, SeaCustomElement);
  }

  return SeaCustomElement as unknown as SeaCustomElementClass;
}

export interface AdaptCustomElementOptions<P extends object = Record<string, unknown>> {
  /** Prop names assigned as JS properties on the custom element rather than HTML attributes. */
  properties?: ReadonlyArray<Extract<keyof P, string>>;
  /** Explicit CustomEvent names mapped from `on<Event>` callback props (preserving casing/hyphens). */
  events?: ReadonlyArray<string>;
  /** Convert camelCase attribute prop names to kebab-case. Defaults to `true`. */
  kebabCaseAttributes?: boolean;
  /** Project default Sea `<slot>` children inside the custom element. Defaults to `true`. */
  renderDefaultSlot?: boolean;
}

function resolveEventName(propKey: string, explicitEvents: ReadonlyArray<string>): string | null {
  if (propKey.startsWith('on:') && propKey.length > 3) {
    return propKey.slice(3);
  }
  if (!propKey.startsWith('on') || propKey.length <= 2) {
    return null;
  }
  const suffix = propKey.slice(2);
  const lowerSuffix = suffix.toLowerCase();
  const kebabSuffix = toKebabCase(suffix);
  for (const ev of explicitEvents) {
    const norm = ev.toLowerCase();
    if (norm === lowerSuffix || norm === kebabSuffix) {
      return ev;
    }
  }
  return lowerSuffix;
}

/**
 * Wraps any external Custom Element / Web Component tag into a typed Sea component
 * with reactive property/attribute syncing and `on<Event>` listener bridging.
 */
export function adaptCustomElement<P extends object = Record<string, unknown>>(
  tagName: string,
  options: AdaptCustomElementOptions<P> = {}
): ComponentFn<P> {
  const propSet = new Set<string>(options.properties ?? []);
  const explicitEvents = options.events ?? [];
  const kebabAttrs = options.kebabCaseAttributes ?? true;
  const renderSlot = options.renderDefaultSlot ?? true;

  return (props: P, slots?: SlotsMap): Node => {
    const el = document.createElement(tagName);
    const activeListeners = new Map<string, EventListener>();
    const prevAttrs = new Set<string>();

    if (renderSlot && slots?.default) {
      const slotContent = untrack(() => slots.default?.());
      if (slotContent) {
        el.appendChild(slotContent);
      }
    }

    effect(() => {
      const nextAttrs = new Set<string>();
      const seenEventKeys = new Set<string>();

      for (const key of Object.keys(props)) {
        const val = (props as Record<string, unknown>)[key];
        const eventName = resolveEventName(key, explicitEvents);

        if (eventName && (typeof val === 'function' || activeListeners.has(eventName))) {
          seenEventKeys.add(eventName);
          const prevFn = activeListeners.get(eventName);
          if (prevFn !== val) {
            if (prevFn) {
              el.removeEventListener(eventName, prevFn);
              activeListeners.delete(eventName);
            }
            if (typeof val === 'function') {
              const listener = val as EventListener;
              el.addEventListener(eventName, listener);
              activeListeners.set(eventName, listener);
            }
          }
          continue;
        }

        if (key === 'style') {
          if (typeof val === 'string') {
            el.setAttribute('style', val);
          } else if (val && typeof val === 'object') {
            Object.assign(el.style, val);
          } else {
            el.removeAttribute('style');
          }
          continue;
        }

        if (key === 'class' || key === 'className') {
          if (val) {
            el.setAttribute('class', String(val));
          } else {
            el.removeAttribute('class');
          }
          continue;
        }

        if (
          propSet.has(key) ||
          (typeof val === 'object' && val !== null) ||
          typeof val === 'function' ||
          (key in el && typeof val !== 'string')
        ) {
          (el as unknown as Record<string, unknown>)[key] = val;
          continue;
        }

        const attrName = kebabAttrs ? toKebabCase(key) : key;
        if (val === null || val === undefined || val === false) {
          el.removeAttribute(attrName);
        } else if (val === true) {
          el.setAttribute(attrName, '');
          nextAttrs.add(attrName);
        } else {
          el.setAttribute(attrName, String(val));
          nextAttrs.add(attrName);
        }
      }

      for (const oldAttr of prevAttrs) {
        if (!nextAttrs.has(oldAttr)) {
          el.removeAttribute(oldAttr);
        }
      }
      prevAttrs.clear();
      for (const attr of nextAttrs) {
        prevAttrs.add(attr);
      }

      for (const [ev, listener] of Array.from(activeListeners.entries())) {
        if (!seenEventKeys.has(ev)) {
          el.removeEventListener(ev, listener);
          activeListeners.delete(ev);
        }
      }
    });

    onCleanup(() => {
      for (const [ev, listener] of activeListeners) {
        el.removeEventListener(ev, listener);
      }
      activeListeners.clear();
    });

    return el;
  };
}
