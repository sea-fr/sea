// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest';
import { compile } from '@sea/compiler';
import * as SeaDom from '@sea/dom';
import * as SeaReactivity from '@sea/reactivity';
import { mount, signal, flushSync, type ComponentFn } from '@sea/runtime';
import {
  adaptCustomElement,
  createActionAdapter,
  createMountAdapter,
  createReactAdapter,
  defineSeaElement,
} from '@sea/interop';

function compileViewToFn(sfc: string, filename = 'Test.sea'): ComponentFn {
  const res = compile(sfc, { filename, sourceMaps: false, cssMode: 'inject' });
  const errors = res.diagnostics.filter((d) => d.severity === 'error');
  if (errors.length > 0) {
    throw new Error(errors.map((e) => e.message).join('\n'));
  }

  const paramNames: string[] = [];
  const paramValues: unknown[] = [];
  const body = res.code
    .replace(
      /import\s*\{([^}]+)\}\s*from\s*'@sea\/reactivity';\n?/g,
      (_m, specs: string) => {
        for (const spec of specs.split(',')) {
          const [imported, alias] = spec.trim().split(/\s+as\s+/);
          paramNames.push((alias ?? imported)!.trim());
          paramValues.push((SeaReactivity as Record<string, unknown>)[imported!.trim()]);
        }
        return '';
      }
    )
    .replace(
      /import\s*\{([^}]+)\}\s*from\s*'@sea\/dom';\n?/g,
      (_m, specs: string) => {
        for (const spec of specs.split(',')) {
          const [imported, alias] = spec.trim().split(/\s+as\s+/);
          paramNames.push((alias ?? imported)!.trim());
          paramValues.push((SeaDom as Record<string, unknown>)[imported!.trim()]);
        }
        return '';
      }
    )
    .replace(/export\s+default\s+function\s+([a-zA-Z_$][\w$]*)/, 'return function $1');

  return new Function(...paramNames, body)(...paramValues) as ComponentFn;
}

describe('@sea/interop', () => {
  it('defines reactive Shadow DOM custom elements with attributes, properties, events, and native <slot>', () => {
    const BadgeComp = compileViewToFn(`
<script lang="ts">
  interface Props {
    userName?: string;
    count?: number;
    onbump?: (next: number) => void;
  }
  let { userName = 'Guest', count = 0, onbump }: Props = props();
</script>
<template>
  <div class="badge">
    <slot name="icon"></slot>
    <span class="label">{userName}:{count}</span>
    <button onclick={() => onbump && onbump(count + 1)}>+</button>
  </div>
</template>
`, 'SeaBadge.sea');

    defineSeaElement('sea-test-badge', BadgeComp as ComponentFn<Record<string, unknown>>, {
      props: ['userName', 'count'],
      events: ['bump'],
      defaults: { userName: 'Guest', count: 0 },
      styles: '.badge { display: inline-flex; }',
    });

    const el = document.createElement('sea-test-badge') as HTMLElement & {
      userName: string;
      count: number;
    };
    el.setAttribute('user-name', 'Ada');
    el.setAttribute('count', '3');

    const icon = document.createElement('em');
    icon.setAttribute('slot', 'icon');
    icon.textContent = '*';
    el.appendChild(icon);

    const onBump = vi.fn();
    el.addEventListener('bump', (e) => onBump((e as CustomEvent).detail));

    document.body.appendChild(el);

    expect(el.shadowRoot).not.toBeNull();
    expect(el.shadowRoot!.querySelector('style')?.textContent).toContain('display: inline-flex');
    expect(el.shadowRoot!.querySelector('.label')?.textContent).toBe('Ada:3');
    expect(el.shadowRoot!.querySelector('slot[name="icon"]')).not.toBeNull();

    // Update via DOM attribute
    el.setAttribute('user-name', 'Grace');
    flushSync();
    expect(el.shadowRoot!.querySelector('.label')?.textContent).toBe('Grace:3');

    // Update via JS property
    el.count = 10;
    flushSync();
    expect(el.shadowRoot!.querySelector('.label')?.textContent).toBe('Grace:10');

    // Event emission across shadow boundary
    el.shadowRoot!.querySelector('button')!.click();
    expect(onBump).toHaveBeenCalledWith(11);

    el.remove();
  });

  it('wraps external imperative widgets with reactive updates and deterministic unmount via createMountAdapter', () => {
    const lifecycle: string[] = [];

    const ChartWidget = createMountAdapter<{ title: string; values: number[] }, { el: HTMLElement }>({
      mount(container, props) {
        lifecycle.push(`mount:${props.title}:${props.values.join(',')}`);
        const p = document.createElement('p');
        p.textContent = `${props.title}=[${props.values.join(',')}]`;
        container.appendChild(p);
        return { el: p };
      },
      update(handle, props) {
        lifecycle.push(`update:${props.title}:${props.values.join(',')}`);
        handle.el.textContent = `${props.title}=[${props.values.join(',')}]`;
      },
      unmount(handle) {
        lifecycle.push('unmount');
        handle.el.remove();
      },
    });

    const titleSig = signal('Sales');
    const valuesSig = signal([1, 2]);

    const Host: ComponentFn = () => {
      const frag = document.createDocumentFragment();
      const anchor = document.createComment('');
      frag.appendChild(anchor);
      SeaDom.mountComponent(anchor, ChartWidget, {
        get title() {
          return titleSig.get();
        },
        get values() {
          return valuesSig.get();
        },
      });
      return frag;
    };

    const host = document.createElement('div');
    const app = mount(Host, host);
    expect(host.textContent).toBe('Sales=[1,2]');
    expect(lifecycle).toEqual(['mount:Sales:1,2']);

    flushSync(() => {
      valuesSig.set([4, 5, 6]);
    });
    expect(host.textContent).toBe('Sales=[4,5,6]');
    expect(lifecycle).toEqual(['mount:Sales:1,2', 'update:Sales:4,5,6']);

    app.unmount();
    expect(lifecycle).toEqual(['mount:Sales:1,2', 'update:Sales:4,5,6', 'unmount']);
  });

  it('bridges user-provided React & react-dom/client via optional createReactAdapter without core runtime bloat', () => {
    const renders: Array<{ name: string; count: number }> = [];
    let unmounted = false;

    const fakeReact = {
      createElement(type: unknown, props: Record<string, unknown> | null) {
        return { type, props };
      },
    };
    const fakeReactDomClient = {
      createRoot(container: HTMLElement) {
        return {
          render(element: unknown) {
            const el = element as {
              type: (p: { name: string; count: number }) => string;
              props: { name: string; count: number };
            };
            renders.push({ ...el.props });
            container.textContent = el.type(el.props);
          },
          unmount() {
            unmounted = true;
          },
        };
      },
    };

    const withReact = createReactAdapter(fakeReact, fakeReactDomClient);
    const ReactGreeting = (p: { name: string; count: number }) => `React(${p.name}:${p.count})`;
    const SeaGreeting = withReact<{ name: string; count: number }>(ReactGreeting);

    const countSig = signal(1);
    const Wrapper: ComponentFn = () => {
      const wrap = document.createElement('section');
      const anchor = document.createComment('');
      wrap.appendChild(anchor);
      SeaDom.mountComponent(anchor, SeaGreeting, {
        name: 'Sea',
        get count() {
          return countSig.get();
        },
      });
      return wrap;
    };

    const host = document.createElement('div');
    const app = mount(Wrapper, host);
    expect(host.textContent).toBe('React(Sea:1)');

    flushSync(() => countSig.set(7));
    expect(host.textContent).toBe('React(Sea:7)');
    expect(renders).toEqual([
      { name: 'Sea', count: 1 },
      { name: 'Sea', count: 7 },
    ]);

    app.unmount();
    expect(unmounted).toBe(true);
  });

  it('wraps vanilla JS DOM libraries into reactive Sea use:action via createActionAdapter', () => {
    const events: string[] = [];

    const chartAction = createActionAdapter<HTMLDivElement, { label: string; value: number }, { node: HTMLDivElement }>({
      mount(node, params) {
        events.push(`mount:${params.label}:${params.value}`);
        node.textContent = `${params.label}=${params.value}`;
        return { node };
      },
      update(handle, params) {
        events.push(`update:${params.label}:${params.value}`);
        handle.node.textContent = `${params.label}=${params.value}`;
      },
      destroy(handle) {
        events.push('destroy');
        handle.node.textContent = '';
      },
    });

    const el = document.createElement('div');
    const action = chartAction(el, { label: 'CPU', value: 42 });
    expect(el.textContent).toBe('CPU=42');

    action?.update?.({ label: 'CPU', value: 88 });
    expect(el.textContent).toBe('CPU=88');

    action?.destroy?.();
    expect(el.textContent).toBe('');
    expect(events).toEqual(['mount:CPU:42', 'update:CPU:88', 'destroy']);

    // Without update(), createActionAdapter falls back to destroy + remount
    const remountAction = createActionAdapter<HTMLDivElement, number, number>({
      mount(node, val) {
        events.push(`m:${val}`);
        node.textContent = String(val);
        return val;
      },
      destroy(val) {
        events.push(`d:${val}`);
      },
    });
    const inst = remountAction(el, 1);
    inst?.update?.(2);
    inst?.destroy?.();
    expect(events.slice(-4)).toEqual(['m:1', 'd:1', 'm:2', 'd:2']);
  });

  it('consumes external Custom Elements reactively via adaptCustomElement', () => {
    class ExtMeterElement extends HTMLElement {
      dataPayload: unknown = null;
      connectedCallback(): void {
        this.setAttribute('data-connected', 'true');
      }
    }
    if (!customElements.get('ext-meter')) {
      customElements.define('ext-meter', ExtMeterElement);
    }

    const Meter = adaptCustomElement<{
      maxCount: number;
      active: boolean;
      dataPayload: { items: number[] };
      onMeterSelect?: (e: CustomEvent<number>) => void;
    }>('ext-meter', {
      properties: ['dataPayload'],
      events: ['meter-select'],
    });

    const maxSig = signal(10);
    const activeSig = signal(true);
    const payloadSig = signal({ items: [1, 2] });
    const onSelect = vi.fn();

    const Wrapper: ComponentFn = () => {
      const wrap = document.createElement('div');
      const anchor = document.createComment('');
      wrap.appendChild(anchor);
      SeaDom.mountComponent(anchor, Meter, {
        get maxCount() {
          return maxSig.get();
        },
        get active() {
          return activeSig.get();
        },
        get dataPayload() {
          return payloadSig.get();
        },
        onMeterSelect: (e: CustomEvent<number>) => onSelect(e.detail),
      });
      return wrap;
    };

    const host = document.createElement('div');
    document.body.appendChild(host);
    const app = mount(Wrapper, host);

    const el = host.querySelector('ext-meter') as ExtMeterElement;
    expect(el).not.toBeNull();
    expect(el.getAttribute('max-count')).toBe('10');
    expect(el.hasAttribute('active')).toBe(true);
    expect(el.dataPayload).toEqual({ items: [1, 2] });

    flushSync(() => {
      maxSig.set(25);
      activeSig.set(false);
      payloadSig.set({ items: [3, 4, 5] });
    });
    expect(el.getAttribute('max-count')).toBe('25');
    expect(el.hasAttribute('active')).toBe(false);
    expect(el.dataPayload).toEqual({ items: [3, 4, 5] });

    el.dispatchEvent(new CustomEvent('meter-select', { detail: 99 }));
    expect(onSelect).toHaveBeenCalledWith(99);

    app.unmount();
    el.dispatchEvent(new CustomEvent('meter-select', { detail: 100 }));
    expect(onSelect).toHaveBeenCalledTimes(1);
    host.remove();
  });
});
