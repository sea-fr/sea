// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest';
import {
  attachRef,
  awaitBlock,
  bindableProp,
  bindChecked,
  bindGroup,
  bindProp,
  bindSize,
  bindValue,
  context,
  dynamicComponent,
  eachBlock,
  errorBoundary,
  fade,
  flip,
  ifBlock,
  injectStyle,
  insertText,
  listen,
  delegate,
  mergeProps,
  mountComponent,
  portal,
  rawHtml,
  registerAnimate,
  registerTransition,
  renderSlot,
  restProps,
  setAttr,
  setProp,
  setSpread,
  setStyle,
  setText,
  syncDelegatedRoots,
  template,
  toggleClass,
  useAction,
} from '@sea/dom';
import { createRoot, effect, flushSync, onCleanup, signal } from '@sea/reactivity';

describe('@sea/dom primitives', () => {
  it('clones hoisted HTML and SVG templates and updates text nodes', () => {
    const htmlTmpl = template('<div class="box"><!></div>');
    const frag = htmlTmpl();
    const div = frag.firstChild as HTMLDivElement;
    const anchor = div.firstChild as Comment;
    const text = insertText(anchor);
    setText(text, 'Hello Sea');
    expect(div.textContent).toBe('Hello Sea');
    expect(div.outerHTML).toBe('<div class="box">Hello Sea<!----></div>');

    const svgTmpl = template('<circle cx="5" cy="5" r="4"></circle>', true);
    const svgFrag = svgTmpl();
    const circle = svgFrag.firstChild as Element;
    expect(circle.namespaceURI).toBe('http://www.w3.org/2000/svg');
    expect(circle.tagName.toLowerCase()).toBe('circle');
  });

  it('handles attributes, properties, XSS-unsafe URLs, classes, styles, and spreads', () => {
    const el = document.createElement('a');
    setAttr(el, 'href', 'https://sea.dev');
    expect(el.getAttribute('href')).toBe('https://sea.dev');

    setAttr(el, 'href', 'javascript:alert(1)');
    expect(el.hasAttribute('href')).toBe(false);

    setAttr(el, 'disabled', true);
    expect(el.getAttribute('disabled')).toBe('');
    setAttr(el, 'disabled', false);
    expect(el.hasAttribute('disabled')).toBe(false);

    const input = document.createElement('input');
    setProp(input, 'value', 'hello');
    setProp(input, 'checked', true);
    expect(input.value).toBe('hello');
    expect(input.checked).toBe(true);

    toggleClass(el, 'active', true);
    expect(el.classList.contains('active')).toBe(true);
    toggleClass(el, 'active', false);
    expect(el.classList.contains('active')).toBe(false);

    setStyle(el, 'color', 'teal');
    expect(el.style.getPropertyValue('color')).toBe('teal');
    setStyle(el, 'color', null);
    expect(el.style.getPropertyValue('color')).toBe('');

    const onClick = vi.fn();
    createRoot((dispose) => {
      setSpread(el, { 'data-id': '1', onclick: onClick });
      expect(el.getAttribute('data-id')).toBe('1');
      el.click();
      expect(onClick).toHaveBeenCalledTimes(1);

      setSpread(el, { 'data-id': '2' });
      expect(el.getAttribute('data-id')).toBe('2');
      el.click();
      expect(onClick).toHaveBeenCalledTimes(1);
      dispose();
    });

    // aria-* boolean attributes must serialize explicitly as "true" / "false", never empty string or removed on false
    const toggleBtn = document.createElement('button');
    const expanded = signal(false);
    let ariaDispose!: () => void;
    createRoot((d) => {
      ariaDispose = d;
      effect(() => {
        setAttr(toggleBtn, 'aria-expanded', expanded.get());
        setAttr(toggleBtn, 'aria-hidden', !expanded.get());
      });
    });
    expect(toggleBtn.getAttribute('aria-expanded')).toBe('false');
    expect(toggleBtn.getAttribute('aria-hidden')).toBe('true');

    flushSync(() => expanded.set(true));
    expect(toggleBtn.getAttribute('aria-expanded')).toBe('true');
    expect(toggleBtn.getAttribute('aria-hidden')).toBe('false');

    setAttr(toggleBtn, 'aria-expanded', null);
    expect(toggleBtn.hasAttribute('aria-expanded')).toBe(false);
    setAttr(toggleBtn, 'aria-checked', 'mixed');
    expect(toggleBtn.getAttribute('aria-checked')).toBe('mixed');
    setSpread(toggleBtn, { 'aria-disabled': false, 'aria-pressed': true });
    expect(toggleBtn.getAttribute('aria-disabled')).toBe('false');
    expect(toggleBtn.getAttribute('aria-pressed')).toBe('true');
    ariaDispose();
  });

  it('attaches events with modifiers and removes listeners on cleanup', () => {
    const parent = document.createElement('div');
    const child = document.createElement('button');
    parent.appendChild(child);

    const parentFn = vi.fn();
    const selfFn = vi.fn();
    const childFn = vi.fn();

    let dispose!: () => void;
    createRoot((d) => {
      dispose = d;
      listen(parent, 'click', parentFn);
      listen(parent, 'click', selfFn, { self: true });
      listen(child, 'click', childFn, { preventDefault: true, stopPropagation: true });
    });

    const ev = new MouseEvent('click', { bubbles: true, cancelable: true });
    child.dispatchEvent(ev);
    expect(ev.defaultPrevented).toBe(true);
    expect(childFn).toHaveBeenCalledTimes(1);
    expect(parentFn).not.toHaveBeenCalled();
    expect(selfFn).not.toHaveBeenCalled();

    parent.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(selfFn).toHaveBeenCalledTimes(1);

    dispose();
    child.click();
    expect(childFn).toHaveBeenCalledTimes(1);
  });

  it('switches ifBlock branches and disposes previous branch effects', () => {
    const container = document.createElement('div');
    const anchor = document.createComment('');
    container.appendChild(anchor);

    const branch = signal(0);
    const cleaned = vi.fn();

    let dispose!: () => void;
    createRoot((d) => {
      dispose = d;
      ifBlock(anchor, () => branch.get(), [
        () => {
          onCleanup(cleaned);
          const span = document.createElement('span');
          span.textContent = 'A';
          return span;
        },
        () => {
          const p = document.createElement('p');
          p.textContent = 'B';
          return p;
        },
      ]);
    });

    expect(container.textContent).toBe('A');
    flushSync(() => branch.set(1));
    expect(cleaned).toHaveBeenCalledTimes(1);
    expect(container.textContent).toBe('B');

    flushSync(() => branch.set(-1));
    expect(container.textContent).toBe('');
    dispose();
  });

  it('reconciles keyed eachBlock with LIS preserving DOM identity and :else fallback', () => {
    const ul = document.createElement('ul');
    const anchor = document.createComment('');
    ul.appendChild(anchor);

    const rows = signal([
      { id: 'a', label: 'Alpha' },
      { id: 'b', label: 'Beta' },
      { id: 'c', label: 'Gamma' },
    ]);

    const itemCleanups: string[] = [];

    createRoot(() => {
      eachBlock(
        anchor,
        () => rows.get(),
        (item) => item.id,
        (itemSig, indexSig) => {
          const li = document.createElement('li');
          const txt = document.createTextNode('');
          li.appendChild(txt);
          const id = itemSig.peek().id;
          onCleanup(() => itemCleanups.push(id));
          effect(() => {
            txt.nodeValue = `${indexSig.get()}:${itemSig.get().label}`;
          });
          return li;
        },
        () => {
          const empty = document.createElement('li');
          empty.textContent = 'EMPTY';
          return empty;
        }
      );
    });

    const getLis = () => Array.from(ul.querySelectorAll('li'));
    const [liA, liB, liC] = getLis();
    expect(getLis().map((el) => el.textContent)).toEqual(['0:Alpha', '1:Beta', '2:Gamma']);

    // Reorder [c, a, b] + insert d -> liA, liB, liC MUST be the exact same DOM Element instances!
    flushSync(() => {
      rows.set([
        { id: 'c', label: 'Gamma' },
        { id: 'a', label: 'Alpha' },
        { id: 'd', label: 'Delta' },
        { id: 'b', label: 'Beta' },
      ]);
    });

    const afterReorder = getLis();
    expect(afterReorder).toHaveLength(4);
    expect(afterReorder[0]).toBe(liC);
    expect(afterReorder[1]).toBe(liA);
    expect(afterReorder[3]).toBe(liB);

    // Clear all -> renders :else and disposes removed items
    flushSync(() => rows.set([]));
    expect(ul.textContent).toBe('EMPTY');
    expect(itemCleanups.sort()).toEqual(['a', 'b', 'c', 'd']);

    // Repopulate -> removes :else
    flushSync(() => rows.set([{ id: 'x', label: 'Xray' }]));
    expect(getLis().map((el) => el.textContent)).toEqual(['0:Xray']);
  });

  it('supports mountComponent, dynamicComponent, slots, context, attachRef, rawHtml, and errorBoundary', () => {
    const container = document.createElement('div');
    const anchor = document.createComment('');
    container.appendChild(anchor);

    const ThemeCtx = context<string>('theme', 'light');
    const divRef: { current: Element | null } = { current: null };
    const shouldFail = signal(true);

    const ChildA = (props: { label: string }, slots?: Record<string, () => Node>) => {
      const wrap = document.createElement('div');
      wrap.textContent = `A(${ThemeCtx.inject()}):${props.label}:`;
      const slotAnchor = document.createComment('');
      wrap.appendChild(slotAnchor);
      renderSlot(slotAnchor, slots, 'default', () => document.createTextNode('fallback'));
      return wrap;
    };

    const ChildB = () => {
      const el = document.createElement('span');
      el.textContent = 'B';
      return el;
    };

    const active = signal<typeof ChildA | typeof ChildB>(ChildA);

    let dispose!: () => void;
    createRoot((d) => {
      dispose = d;
      ThemeCtx.provide('dark');

      const box = document.createElement('section');
      attachRef(box, divRef);
      container.appendChild(box);

      const rawAnchor = document.createComment('');
      box.appendChild(rawAnchor);
      rawHtml(rawAnchor, () => '<b>bold</b>');

      const compAnchor = document.createComment('');
      box.appendChild(compAnchor);
      mountComponent(
        compAnchor,
        ChildA,
        { label: 'hi' },
        { default: () => document.createTextNode('slotted') }
      );

      const dynAnchor = document.createComment('');
      box.appendChild(dynAnchor);
      dynamicComponent(dynAnchor, () => active.get(), { label: 'dyn' });

      const errAnchor = document.createComment('');
      box.appendChild(errAnchor);
      errorBoundary(
        errAnchor,
        () => {
          if (shouldFail.peek()) throw new Error('Boom');
          return document.createTextNode('Recovered');
        },
        (err, reset) => {
          const btn = document.createElement('button');
          btn.textContent = `Err:${(err as Error).message}`;
          btn.onclick = () => {
            shouldFail.set(false);
            reset();
          };
          return btn;
        }
      );
    });

    expect(divRef.current).not.toBeNull();
    expect(container.innerHTML).toContain('<b>bold</b>');
    expect(container.textContent).toContain('A(dark):hi:slotted');
    expect(container.textContent).toContain('A(dark):dyn:fallback');
    expect(container.textContent).toContain('Err:Boom');

    flushSync(() => active.set(ChildB));
    expect(container.textContent).toContain('B');

    container.querySelector('button')!.click();
    expect(container.textContent).toContain('Recovered');

    dispose();
    expect(divRef.current).toBeNull();
  });

  it('merges ordered reactive props, deduplicates injected styles, resolves fragment refs, and catches reactive effect throws in errorBoundary', () => {
    // 1. Ordered mergeProps + dynamic keys + restProps
    const extra = signal<Record<string, unknown>>({ title: 'FromSpread', role: 'button' });
    const merged = mergeProps(
      { title: 'Initial', id: 'x1' },
      () => extra.get(),
      { title: 'FinalOverride' }
    );
    expect(merged.title).toBe('FinalOverride');
    expect(merged.role).toBe('button');
    expect(merged.id).toBe('x1');

    flushSync(() => extra.set({ role: 'tab', 'aria-pressed': 'true' }));
    expect(Object.keys(merged)).toContain('aria-pressed');
    expect(merged['aria-pressed']).toBe('true');

    const forwarded = restProps(merged, ['id']);
    expect('id' in forwarded).toBe(false);
    expect(forwarded.role).toBe('tab');

    // 2. injectStyle deduplication
    document.head.innerHTML = '';
    injectStyle('sea-test-1', '.box { color: red; }');
    injectStyle('sea-test-1', '.box { color: red; }');
    expect(document.head.querySelectorAll('style[data-sea-style="sea-test-1"]')).toHaveLength(1);

    // 3. DocumentFragment ref resolution on mountComponent & dynamicComponent
    const host = document.createElement('div');
    const anchor1 = document.createComment('');
    const anchor2 = document.createComment('');
    host.append(anchor1, anchor2);

    const fragRef: { current: Element | null } = { current: null };
    const dynRef: { current: Element | null } = { current: null };

    const FragCompA = () => {
      const frag = document.createDocumentFragment();
      const sec = document.createElement('section');
      sec.textContent = 'FragA';
      frag.appendChild(sec);
      return frag;
    };
    const FragCompB = () => {
      const aside = document.createElement('aside');
      aside.textContent = 'FragB';
      return aside;
    };

    const currentDyn = signal<() => Node>(FragCompA);
    let dispose!: () => void;
    createRoot((d) => {
      dispose = d;
      mountComponent(anchor1, FragCompA, {}, {}, fragRef);
      dynamicComponent(anchor2, () => currentDyn.get(), {}, {}, dynRef);
    });

    expect(fragRef.current?.tagName).toBe('SECTION');
    expect(dynRef.current?.tagName).toBe('SECTION');

    flushSync(() => currentDyn.set(FragCompB));
    expect(dynRef.current?.tagName).toBe('ASIDE');

    dispose();
    expect(fragRef.current).toBeNull();
    expect(dynRef.current).toBeNull();

    // 4. errorBoundary catching reactive effect error on subsequent state change + reset
    const errHost = document.createElement('div');
    const errAnchor = document.createComment('');
    errHost.appendChild(errAnchor);
    const explode = signal(false);

    createRoot((d) => {
      dispose = d;
      errorBoundary(
        errAnchor,
        () => {
          const p = document.createElement('p');
          effect(() => {
            if (explode.get()) throw new Error('ReactiveBoom');
            p.textContent = 'Healthy';
          });
          return p;
        },
        (err, reset) => {
          const btn = document.createElement('button');
          btn.textContent = `Caught:${(err as Error).message}`;
          btn.onclick = () => {
            explode.set(false);
            reset();
          };
          return btn;
        }
      );
    });

    expect(errHost.textContent).toBe('Healthy');
    flushSync(() => explode.set(true));
    expect(errHost.textContent).toBe('Caught:ReactiveBoom');
    errHost.querySelector('button')!.click();
    expect(errHost.textContent).toBe('Healthy');
    dispose();
  });

  it('handles awaitBlock states, stale race cancellation, and forwarding unhandled rejections to errorBoundary', async () => {
    const container = document.createElement('div');
    const awaitAnchor = document.createComment('');
    const boundaryAnchor = document.createComment('');
    container.append(awaitAnchor, boundaryAnchor);

    let resolveFirst!: (val: string) => void;
    let resolveSecond!: (val: string) => void;
    const p1 = new Promise<string>((r) => {
      resolveFirst = r;
    });
    const p2 = new Promise<string>((r) => {
      resolveSecond = r;
    });

    const currentPromise = signal<Promise<string>>(p1);

    let dispose!: () => void;
    createRoot((d) => {
      dispose = d;
      awaitBlock(awaitAnchor, () => currentPromise.get(), {
        pending: () => document.createTextNode('Loading...'),
        then: (v) => document.createTextNode(`Done:${v}`),
        catch: (e) => document.createTextNode(`Err:${(e as Error).message}`),
      });

      errorBoundary(
        boundaryAnchor,
        () => {
          const innerAnchor = document.createComment('');
          const wrap = document.createElement('span');
          wrap.appendChild(innerAnchor);
          awaitBlock(innerAnchor, () => Promise.reject(new Error('UnhandledAsync')), {
            pending: () => document.createTextNode('Wait...'),
            then: (v) => document.createTextNode(String(v)),
          });
          return wrap;
        },
        (err) => document.createTextNode(`BoundaryCaught:${(err as Error).message}`)
      );
    });

    expect(container.textContent).toContain('Loading...');
    // Supersede p1 with p2 before p1 settles
    flushSync(() => currentPromise.set(p2));
    resolveFirst('Stale');
    await Promise.resolve();
    await Promise.resolve();
    expect(container.textContent).toContain('Loading...');

    resolveSecond('Fresh');
    await Promise.resolve();
    await Promise.resolve();
    expect(container.textContent).toContain('Done:Fresh');
    expect(container.textContent).toContain('BoundaryCaught:UnhandledAsync');
    dispose();
  });

  it('coordinates intro/outro transitions on ifBlock removal and FLIP animations on keyed eachBlock reorder', async () => {
    // 1. Transition intro + outro delay in ifBlock
    const host = document.createElement('div');
    const anchor = document.createComment('');
    host.appendChild(anchor);
    const show = signal(true);
    const events: string[] = [];

    let dispose!: () => void;
    createRoot((d) => {
      dispose = d;
      ifBlock(anchor, () => (show.get() ? 0 : -1), [
        () => {
          const box = document.createElement('div');
          box.textContent = 'AnimatedBox';
          box.addEventListener('introstart', () => events.push('introstart'));
          box.addEventListener('introend', () => events.push('introend'));
          box.addEventListener('outrostart', () => events.push('outrostart'));
          box.addEventListener('outroend', () => events.push('outroend'));
          registerTransition(box, 'both', fade, () => ({ duration: 20 }));
          return box;
        },
      ]);
    });

    expect(host.textContent).toBe('AnimatedBox');
    expect(events).toContain('introstart');

    // Trigger exit -> element should stay in DOM during outro and be removed after completion
    flushSync(() => show.set(false));
    expect(events).toContain('outrostart');
    expect(host.textContent).toBe('AnimatedBox');

    await new Promise((r) => setTimeout(r, 60));
    expect(events).toContain('outroend');
    expect(host.textContent).toBe('');
    dispose();

    // 2. FLIP animation on keyed eachBlock reorder
    const ul = document.createElement('ul');
    const listAnchor = document.createComment('');
    ul.appendChild(listAnchor);
    const rows = signal([
      { id: '1', label: 'First' },
      { id: '2', label: 'Second' },
    ]);
    let flipCalls = 0;

    createRoot((d) => {
      dispose = d;
      eachBlock(
        listAnchor,
        () => rows.get(),
        (r) => r.id,
        (itemSig) => {
          const li = document.createElement('li');
          li.textContent = itemSig.peek().label;
          li.getBoundingClientRect = () => {
            const idx = li.parentElement ? Array.from(li.parentElement.children).indexOf(li) : 0;
            const top = idx * 40;
            return {
              x: 0,
              y: top,
              top,
              left: 0,
              right: 100,
              bottom: top + 30,
              width: 100,
              height: 30,
              toJSON: () => ({}),
            } as DOMRect;
          };
          registerAnimate(li, (node, ctx, params) => {
            flipCalls++;
            return flip(node, ctx, { duration: 10, ...(params as object) });
          });
          return li;
        }
      );
    });

    flushSync(() => {
      rows.set([
        { id: '2', label: 'Second' },
        { id: '1', label: 'First' },
      ]);
    });
    expect(flipCalls).toBeGreaterThan(0);
    dispose();
  });

  it('teleports nodes into target container, supports disabled inline toggle, preserves context/error boundary, and cleans up', () => {
    document.body.innerHTML = '<div id="app"></div><div id="portal-target"></div>';
    const appHost = document.getElementById('app')!;
    const targetHost = document.getElementById('portal-target')!;
    const anchor = document.createComment('');
    appHost.appendChild(anchor);

    const MsgCtx = context<string>('portal-msg', 'default');
    const disabled = signal(false);
    const cleaned = vi.fn();

    let dispose!: () => void;
    createRoot((d) => {
      dispose = d;
      MsgCtx.provide('FromAncestor');
      portal(
        anchor,
        () => '#portal-target',
        () => {
          onCleanup(cleaned);
          const div = document.createElement('div');
          div.className = 'teleported';
          div.textContent = MsgCtx.inject();
          return div;
        },
        () => disabled.get()
      );
    });

    expect(targetHost.querySelector('.teleported')?.textContent).toBe('FromAncestor');
    expect(appHost.querySelector('.teleported')).toBeNull();

    // Toggle disabled -> renders inline in appHost and clears targetHost
    flushSync(() => disabled.set(true));
    expect(targetHost.querySelector('.teleported')).toBeNull();
    expect(appHost.querySelector('.teleported')?.textContent).toBe('FromAncestor');

    // Re-enable -> teleports back to targetHost
    flushSync(() => disabled.set(false));
    expect(targetHost.querySelector('.teleported')?.textContent).toBe('FromAncestor');
    expect(appHost.querySelector('.teleported')).toBeNull();

    dispose();
    expect(targetHost.querySelector('.teleported')).toBeNull();
    expect(cleaned).toHaveBeenCalled();
  });

  it('supports two-way bindings (bindValue, bindChecked, bindGroup, bindProp, bindSize) and bindableProp with mergeProps', () => {
    const textVal = signal('Ada');
    const numVal = signal<number | null>(10);
    const checkedVal = signal(false);
    const radioVal = signal('a');
    const multiVal = signal<string[]>(['one']);
    const selectMultiVal = signal<string[]>(['js', 'ts']);
    const detailsOpen = signal(false);

    const textInput = document.createElement('input');
    const numInput = document.createElement('input');
    numInput.type = 'number';
    const checkInput = document.createElement('input');
    checkInput.type = 'checkbox';
    const radioA = document.createElement('input');
    radioA.type = 'radio';
    radioA.value = 'a';
    const radioB = document.createElement('input');
    radioB.type = 'radio';
    radioB.value = 'b';
    const cbOne = document.createElement('input');
    cbOne.type = 'checkbox';
    cbOne.value = 'one';
    const cbTwo = document.createElement('input');
    cbTwo.type = 'checkbox';
    cbTwo.value = 'two';
    const multiSelect = document.createElement('select');
    multiSelect.multiple = true;
    multiSelect.innerHTML = '<option value="js">JS</option><option value="ts">TS</option><option value="sea">Sea</option>';
    const details = document.createElement('details');

    let dispose!: () => void;
    createRoot((d) => {
      dispose = d;
      bindValue(textInput, () => textVal.get(), (v) => textVal.set(String(v)));
      bindValue(numInput, () => numVal.get(), (v) => numVal.set(v as number | null));
      bindValue(multiSelect, () => selectMultiVal.get(), (v) => selectMultiVal.set(v as string[]));
      bindChecked(checkInput, () => checkedVal.get(), (v) => checkedVal.set(v));
      bindGroup(radioA, () => radioVal.get(), (v) => radioVal.set(String(v)));
      bindGroup(radioB, () => radioVal.get(), (v) => radioVal.set(String(v)));
      bindGroup(cbOne, () => multiVal.get(), (v) => multiVal.set(v as string[]));
      bindGroup(cbTwo, () => multiVal.get(), (v) => multiVal.set(v as string[]));
      bindProp(details, 'open', () => detailsOpen.get(), (v) => detailsOpen.set(Boolean(v)));
    });

    expect(textInput.value).toBe('Ada');
    textInput.value = 'Lovelace';
    textInput.dispatchEvent(new Event('input'));
    expect(textVal.get()).toBe('Lovelace');

    numInput.value = '42';
    numInput.dispatchEvent(new Event('input'));
    expect(numVal.get()).toBe(42);
    numInput.value = '';
    numInput.dispatchEvent(new Event('input'));
    expect(numVal.get()).toBeNull();

    expect(multiSelect.options[0]!.selected).toBe(true);
    expect(multiSelect.options[2]!.selected).toBe(false);
    multiSelect.options[0]!.selected = false;
    multiSelect.options[2]!.selected = true;
    multiSelect.dispatchEvent(new Event('change'));
    expect(selectMultiVal.get()).toEqual(['ts', 'sea']);

    checkInput.checked = true;
    checkInput.dispatchEvent(new Event('change'));
    expect(checkedVal.get()).toBe(true);

    expect(radioA.checked).toBe(true);
    radioB.checked = true;
    radioB.dispatchEvent(new Event('change'));
    expect(radioVal.get()).toBe('b');

    expect(cbOne.checked).toBe(true);
    expect(cbTwo.checked).toBe(false);
    cbTwo.checked = true;
    cbTwo.dispatchEvent(new Event('change'));
    expect(multiVal.get()).toEqual(['one', 'two']);

    details.open = true;
    details.dispatchEvent(new Event('toggle'));
    expect(detailsOpen.get()).toBe(true);

    // bindableProp with getter/setter pair forwarded through mergeProps
    const parentQuery = signal('sea');
    const mergedProps = mergeProps(
      { extra: 1 },
      {
        get query() {
          return parentQuery.get();
        },
        set query(v: string) {
          parentQuery.set(v);
        },
      }
    );
    const childQuery = bindableProp<string>(mergedProps, 'query', () => 'default');
    expect(childQuery.get()).toBe('sea');
    childQuery.set('ocean');
    expect(parentQuery.get()).toBe('ocean');
    expect(childQuery.get()).toBe('ocean');

    // Unbound standalone bindableProp falls back to local override
    const standalone = bindableProp<string>({}, 'query', () => 'fallback');
    expect(standalone.get()).toBe('fallback');
    standalone.set('local');
    expect(standalone.get()).toBe('local');

    // bindSize smoke check
    const sized = document.createElement('div');
    Object.defineProperty(sized, 'clientWidth', { value: 320, configurable: true });
    let measured = 0;
    bindSize(sized, 'clientWidth', (w) => {
      measured = w;
    });
    return Promise.resolve().then(() => {
      expect(measured).toBe(320);
      dispose();
    });
  });

  it('supports useAction lifecycle, class/style object normalization without stomping directives, and ergonomic event modifiers', () => {
    const btn = document.createElement('button');
    const param = signal('v1');
    const dynamicClasses = signal<unknown>(['base', { active: true }]);
    const toggleFlag = signal(true);
    const events: string[] = [];

    const actionFn = vi.fn((node: HTMLElement, text: string) => {
      node.setAttribute('data-tip', text);
      return {
        update(next: string) {
          events.push(`update:${next}`);
          node.setAttribute('data-tip', next);
        },
        destroy() {
          events.push('destroy');
        },
      };
    });

    const onEnter = vi.fn();
    const onEscape = vi.fn();

    let dispose!: () => void;
    createRoot((d) => {
      dispose = d;
      useAction(btn, actionFn, () => param.get());
      toggleClass(btn, 'directive-cls', toggleFlag.get());
      effect(() => {
        setAttr(btn, 'class', dynamicClasses.get());
      });
      setStyle(btn, 'color', 'crimson', true);
      setAttr(btn, 'style', { backgroundColor: 'navy' });
      listen(btn, 'keydown', onEnter, { ctrl: true, enter: true, prevent: true, stop: true });
      listen(btn, 'keydown', onEscape, { esc: true });
    });

    expect(btn.getAttribute('data-tip')).toBe('v1');
    flushSync(() => param.set('v2'));
    expect(btn.getAttribute('data-tip')).toBe('v2');
    expect(events).toContain('update:v2');

    // class array/object + toggleClass composition
    expect(btn.classList.contains('base')).toBe(true);
    expect(btn.classList.contains('active')).toBe(true);
    expect(btn.classList.contains('directive-cls')).toBe(true);
    flushSync(() => dynamicClasses.set({ base: false, next: true }));
    expect(btn.classList.contains('next')).toBe(true);
    expect(btn.classList.contains('directive-cls')).toBe(true);

    // style object + !important directive preservation
    expect(btn.style.getPropertyValue('background-color')).toBe('navy');
    expect(btn.style.getPropertyValue('color')).toBe('crimson');
    expect(btn.style.getPropertyPriority('color')).toBe('important');

    // Keyboard modifier guards
    btn.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', ctrlKey: false, cancelable: true }));
    expect(onEnter).not.toHaveBeenCalled();

    const ctrlEnter = new KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true, cancelable: true });
    btn.dispatchEvent(ctrlEnter);
    expect(ctrlEnter.defaultPrevented).toBe(true);
    expect(onEnter).toHaveBeenCalledTimes(1);

    btn.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(onEscape).toHaveBeenCalledTimes(1);

    dispose();
    expect(events).toContain('destroy');
  });

  it('exposes dedicated modular subpaths @sea/dom/transitions and @sea/dom/actions', async () => {
    const transitions = await import('@sea/dom/transitions');
    expect(typeof transitions.fade).toBe('function');
    expect(typeof transitions.fly).toBe('function');
    expect(typeof transitions.scale).toBe('function');
    expect(typeof transitions.slide).toBe('function');
    expect(typeof transitions.flip).toBe('function');

    const actions = await import('@sea/dom/actions');
    expect(typeof actions.useAction).toBe('function');

    const node = document.createElement('div');
    let actionRan = false;
    let destroyed = false;
    const testAction = (el: HTMLElement) => {
      actionRan = true;
      expect(el).toBe(node);
      return {
        destroy: () => {
          destroyed = true;
        },
      };
    };

    const dispose = createRoot((d) => {
      actions.useAction(node, testAction, undefined);
      return d;
    });

    expect(actionRan).toBe(true);
    expect(destroyed).toBe(false);
    dispose();
    expect(destroyed).toBe(true);
  });

  it('supports high-performance centralized event delegation and explicit delegate() helper', () => {
    const host = document.createElement('div');
    document.body.appendChild(host);

    const clickedIds: number[] = [];
    const rowCount = 50;

    createRoot((dispose) => {
      for (let i = 0; i < rowCount; i++) {
        const btn = document.createElement('button');
        btn.setAttribute('data-id', String(i));
        listen(btn, 'click', () => {
          clickedIds.push(i);
        });
        host.appendChild(btn);
      }

      const buttons = host.querySelectorAll('button');
      expect(buttons.length).toBe(rowCount);

      buttons[5]?.click();
      buttons[42]?.click();
      expect(clickedIds).toEqual([5, 42]);

      dispose();
      buttons[10]?.click();
      expect(clickedIds).toEqual([5, 42]);
    });

    // Test explicit container delegation
    const list = document.createElement('ul');
    host.appendChild(list);

    let delegatedPayload: string | null = null;
    const cleanupDelegate = createRoot((d) => {
      delegate(list, 'click', 'li[data-key]', (e, matched) => {
        delegatedPayload = matched.getAttribute('data-key');
      });
      return d;
    });

    const li1 = document.createElement('li');
    li1.setAttribute('data-key', 'item-alpha');
    const span = document.createElement('span');
    span.textContent = 'Alpha';
    li1.appendChild(span);
    list.appendChild(li1);

    span.click();
    expect(delegatedPayload).toBe('item-alpha');

    cleanupDelegate();
    host.remove();
  });

  it('supports eachBlock fast-paths: 1-arg renderItem, fast sole-child clear vs sibling preservation, unkeyed resize, and nested outros', async () => {
    // 1. Sole-child fast clear + 1-arg renderItem + no-structural-change update
    const soleUl = document.createElement('ul');
    const soleAnchor = document.createComment('');
    soleUl.appendChild(soleAnchor);

    const keyedRows = signal([
      { id: 1, label: 'One' },
      { id: 2, label: 'Two' },
      { id: 3, label: 'Three' },
    ]);
    const soleCleanups: number[] = [];

    createRoot(() => {
      eachBlock(
        soleAnchor,
        () => keyedRows.get(),
        (item) => item.id,
        (itemSig) => {
          const li = document.createElement('li');
          const id = itemSig.peek().id;
          onCleanup(() => soleCleanups.push(id));
          effect(() => {
            li.textContent = itemSig.get().label;
          });
          return li;
        }
      );
    });

    const firstLi = soleUl.querySelector('li')!;
    expect(Array.from(soleUl.querySelectorAll('li')).map((n) => n.textContent)).toEqual([
      'One',
      'Two',
      'Three',
    ]);

    // Update label with same keys (hits prefix/no-structural-change fast-path)
    flushSync(() => {
      keyedRows.set([
        { id: 1, label: 'One!' },
        { id: 2, label: 'Two' },
        { id: 3, label: 'Three' },
      ]);
    });
    expect(soleUl.querySelector('li')).toBe(firstLi);
    expect(firstLi.textContent).toBe('One!');

    // Clear all -> triggers sole-child textContent = '' fast-path while disposing owners
    flushSync(() => keyedRows.set([]));
    expect(soleUl.querySelectorAll('li')).toHaveLength(0);
    expect(soleCleanups.sort()).toEqual([1, 2, 3]);

    // Repopulate after fast clear -> markers still intact
    flushSync(() => keyedRows.set([{ id: 4, label: 'Four' }]));
    expect(Array.from(soleUl.querySelectorAll('li')).map((n) => n.textContent)).toEqual(['Four']);

    // 2. Clear when siblings surround eachBlock (must preserve header and footer)
    const box = document.createElement('div');
    const header = document.createElement('header');
    header.textContent = 'HDR';
    const footer = document.createElement('footer');
    footer.textContent = 'FTR';
    const midAnchor = document.createComment('');
    box.append(header, midAnchor, footer);

    const unkeyed = signal(['A', 'B', 'C']);
    createRoot(() => {
      eachBlock(
        midAnchor,
        () => unkeyed.get(),
        null,
        (itemSig) => {
          const span = document.createElement('span');
          effect(() => {
            span.textContent = itemSig.get();
          });
          return span;
        }
      );
    });
    expect(box.textContent).toBe('HDRABCFTR');

    // Unkeyed grow + shrink + clear
    flushSync(() => unkeyed.set(['X', 'Y', 'Z', 'W']));
    expect(box.textContent).toBe('HDRXYZWFTR');
    flushSync(() => unkeyed.set(['P']));
    expect(box.textContent).toBe('HDRPFTR');
    flushSync(() => unkeyed.set([]));
    expect(box.textContent).toBe('HDRFTR');
    expect(box.firstChild).toBe(header);
    expect(box.lastChild).toBe(footer);

    // 3. Non-local outro inside nested ifBlock -> eachBlock still executes via linkTransitionOwnerChain
    const nestedHost = document.createElement('div');
    const ifAnchor = document.createComment('');
    nestedHost.appendChild(ifAnchor);
    const visible = signal(true);
    const nestedEvents: string[] = [];

    createRoot(() => {
      ifBlock(ifAnchor, () => (visible.get() ? 0 : -1), [
        () => {
          const wrap = document.createElement('div');
          const eAnchor = document.createComment('');
          wrap.appendChild(eAnchor);
          eachBlock(
            eAnchor,
            () => ['row-1'],
            (x) => x,
            (itemSig) => {
              const p = document.createElement('p');
              p.textContent = itemSig.peek();
              p.addEventListener('outroend', () => nestedEvents.push('row-outroend'));
              registerTransition(p, 'out', fade, () => ({ duration: 15 }));
              return p;
            }
          );
          return wrap;
        },
      ]);
    });

    flushSync(() => visible.set(false));
    await new Promise((r) => setTimeout(r, 50));
    expect(nestedEvents).toContain('row-outroend');
    expect(nestedHost.textContent).toBe('');
  });

  it('adopts cloned templates into active document and syncs delegated events for inert-doc nodes and ShadowRoots', () => {
    const tmplFn = template('<button type="button"><span>Tap</span></button>');
    const frag = tmplFn();
    const btn = frag.firstElementChild as HTMLButtonElement;
    expect(btn.ownerDocument).toBe(document);

    const inertDoc = document.implementation.createHTMLDocument('inert');
    Object.defineProperty(inertDoc, 'defaultView', { value: null, configurable: true });
    const inertBtn = inertDoc.createElement('button');
    const inertSpan = inertDoc.createElement('span');
    inertBtn.appendChild(inertSpan);

    let clicks = 0;
    let dispose!: () => void;
    createRoot((d) => {
      dispose = d;
      listen(inertBtn, 'click', () => {
        clicks++;
      });
    });

    const host = document.createElement('div');
    document.body.appendChild(host);
    host.appendChild(inertBtn);
    syncDelegatedRoots(host);

    inertSpan.dispatchEvent(new MouseEvent('click', { bubbles: true, composed: true }));
    expect(clicks).toBe(1);

    if (typeof host.attachShadow === 'function') {
      const shadowHost = document.createElement('div');
      document.body.appendChild(shadowHost);
      const shadow = shadowHost.attachShadow({ mode: 'open' });
      const shadowBtn = document.createElement('button');
      let shadowClicks = 0;
      createRoot((d) => {
        const prevDispose = dispose;
        dispose = () => {
          d();
          prevDispose();
        };
        listen(shadowBtn, 'click', () => {
          shadowClicks++;
        });
      });
      shadow.appendChild(shadowBtn);
      syncDelegatedRoots(shadowBtn);
      shadowBtn.dispatchEvent(new MouseEvent('click', { bubbles: true, composed: true }));
      expect(shadowClicks).toBe(1);
      shadowHost.remove();
    }

    dispose();
    host.remove();
  });

  it('throws descriptive dev-mode guard errors naming component, template, and attribute when setAttr, listen, or bindValue receive non-Element nodes', () => {
    const textNode = document.createTextNode('   ');
    const commentNode = document.createComment('anchor');
    const frag = document.createDocumentFragment();

    // 1. Explicit dev metadata on setAttr, listen, bindValue
    expect(() =>
      setAttr(textNode as unknown as Element, 'class', 'active', {
        component: 'ProfileCard',
        template: '<button class={cls}>',
      })
    ).toThrow(/setAttr\(\).*attribute "class".*component "ProfileCard".*template: "<button class=\{cls\}>".*Text/);

    expect(() =>
      listen(commentNode, 'click', () => {}, undefined, {
        component: 'Navbar',
        template: '<a onclick={go}>',
      })
    ).toThrow(/listen\(\).*attribute "on:click".*component "Navbar".*template: "<a onclick=\{go\}>".*Comment/);

    expect(() =>
      bindValue(frag as unknown as Element, () => 'x', () => {}, {
        component: 'SearchInput',
        template: '<input bind:value={q} />',
      })
    ).toThrow(/bindValue\(\).*attribute "bind:value".*component "SearchInput".*template: "<input bind:value=\{q\} \/>".*DocumentFragment/);

    // Non-object / null target
    expect(() =>
      setAttr(null as unknown as Element, 'href', '/docs', {
        component: 'DocLink',
        template: '<a href={url}>',
      })
    ).toThrow(/setAttr\(\).*href.*DocLink.*<a href=\{url\}>.*null/);

    // 2. Automatic context propagation from mountComponent + template() without explicit devMeta
    const host = document.createElement('div');
    const anchor = document.createComment('');
    host.appendChild(anchor);
    const brokenTmpl = template('<div class="wrap"><span>ok</span></div>');

    function BrokenOffsetCard() {
      const f = brokenTmpl();
      const wrongTextNode = document.createTextNode('oops');
      setAttr(wrongTextNode as unknown as Element, 'data-role', 'card');
      return f;
    }

    expect(() =>
      createRoot(() => {
        mountComponent(anchor, BrokenOffsetCard, {});
      })
    ).toThrow(/setAttr\(\).*attribute "data-role".*component "BrokenOffsetCard".*template: "<div class=\\"wrap\\"><span>ok<\/span><\/div>".*Text/);

    // 3. Disabled in production mode (__SEA_DEV__ = false)
    const g = globalThis as { __SEA_DEV__?: boolean };
    const prevFlag = g.__SEA_DEV__;
    g.__SEA_DEV__ = false;
    try {
      expect(() => setAttr(textNode as unknown as Element, 'id', 'x')).toThrow(TypeError);
    } finally {
      if (prevFlag === undefined) {
        delete g.__SEA_DEV__;
      } else {
        g.__SEA_DEV__ = prevFlag;
      }
    }
  });
});

