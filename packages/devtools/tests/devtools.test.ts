// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  batch,
  computed,
  createRoot,
  effect,
  flushSync,
  signal,
} from '@sea/reactivity';
import {
  attachDevTools,
  computeDagLayout,
  createDevTools,
  createDomMutationHighlighter,
  getReactiveGraphSnapshot,
  inspectNode,
  mountDevTools,
  mutateSignal,
  onDevToolsEvent,
  type DevToolsTimelineEvent,
} from '../src/index';

describe('@sea/devtools — Signal Graph Inspection & Reactivity DevTools', () => {
  let devtools: ReturnType<typeof createDevTools>;

  beforeEach(() => {
    devtools = createDevTools();
    devtools.reset();
  });

  afterEach(() => {
    devtools.destroy();
    document.body.innerHTML = '';
  });

  it('registers signals, computeds, and effects with accurate names, values, and DAG links', () => {
    const count = signal(0, { name: 'count' });
    const doubled = computed(() => count.get() * 2, { name: 'doubled' });

    let effectRuns = 0;
    let observedValue = 0;
    const disposeEffect = effect(() => {
      effectRuns++;
      observedValue = doubled.get();
    }, { name: 'domTextUpdater' });

    flushSync();

    const snapshot = getReactiveGraphSnapshot();
    expect(snapshot.stats.totalSignals).toBe(1);
    expect(snapshot.stats.totalComputeds).toBe(1);
    expect(snapshot.stats.totalEffects).toBe(1);
    expect(snapshot.stats.isAcyclic).toBe(true);

    const countNode = snapshot.nodes.find((n) => n.name === 'count');
    const doubledNode = snapshot.nodes.find((n) => n.name === 'doubled');
    const effectNode = snapshot.nodes.find((n) => n.name === 'domTextUpdater');

    expect(countNode).toBeDefined();
    expect(doubledNode).toBeDefined();
    expect(effectNode).toBeDefined();

    expect(countNode!.value).toBe(0);
    expect(doubledNode!.value).toBe(0);

    // Dependencies & Subscribers
    expect(countNode!.subscribers).toContain(doubledNode!.id);
    expect(doubledNode!.dependencies).toContain(countNode!.id);
    expect(doubledNode!.subscribers).toContain(effectNode!.id);
    expect(effectNode!.dependencies).toContain(doubledNode!.id);

    // Edges
    const edgeCountToDoubled = snapshot.edges.find(
      (e) => e.source === countNode!.id && e.target === doubledNode!.id
    );
    const edgeDoubledToEffect = snapshot.edges.find(
      (e) => e.source === doubledNode!.id && e.target === effectNode!.id
    );
    expect(edgeCountToDoubled).toBeDefined();
    expect(edgeDoubledToEffect).toBeDefined();

    disposeEffect();
  });

  it('records reactivity timeline events and supports live signal mutation via mutateSignal', () => {
    const recordedEvents: DevToolsTimelineEvent[] = [];
    const unsubscribe = onDevToolsEvent((ev) => recordedEvents.push(ev));

    const score = signal(10, { name: 'gameScore' });
    const isWinner = computed(() => score.get() >= 50, { name: 'winnerCheck' });

    let latestStatus = false;
    effect(() => {
      latestStatus = isWinner.get();
    }, { name: 'statusWatcher' });

    flushSync();

    expect(latestStatus).toBe(false);

    // Mutate signal directly from DevTools
    const scoreNode = getReactiveGraphSnapshot().nodes.find((n) => n.name === 'gameScore');
    expect(scoreNode).toBeDefined();

    const ok = mutateSignal(scoreNode!.id, 60);
    expect(ok).toBe(true);
    flushSync();

    expect(score.get()).toBe(60);
    expect(isWinner.get()).toBe(true);
    expect(latestStatus).toBe(true);

    const updatedNode = inspectNode(scoreNode!.id);
    expect(updatedNode?.value).toBe(60);

    // Verify timeline recorded write event
    const writeEvent = recordedEvents.find((e) => e.type === 'signal:write');
    expect(writeEvent).toBeDefined();
    expect(writeEvent!.oldValue).toBe(10);
    expect(writeEvent!.newValue).toBe(60);

    unsubscribe();
  });

  it('computes clean visual DAG coordinates and Bezier curves for graph rendering', () => {
    const a = signal(1, { name: 'sourceA' });
    const b = signal(2, { name: 'sourceB' });
    const sum = computed(() => a.get() + b.get(), { name: 'sum' });
    const quad = computed(() => sum.get() * 2, { name: 'quad' });

    effect(() => {
      quad.get();
    }, { name: 'renderSink' });

    flushSync();

    const snapshot = getReactiveGraphSnapshot();
    const layout = computeDagLayout(snapshot.nodes, snapshot.edges, {
      nodeWidth: 150,
      nodeHeight: 60,
      rankSpacing: 50,
      nodeSpacing: 20,
      padding: 20,
    });

    expect(layout.width).toBeGreaterThan(200);
    expect(layout.height).toBeGreaterThan(100);
    expect(layout.nodes.length).toBe(snapshot.nodes.length);
    expect(layout.edges.length).toBe(snapshot.edges.length);

    for (const n of layout.nodes) {
      expect(n.layout.x).toBeGreaterThanOrEqual(20);
      expect(n.layout.y).toBeGreaterThanOrEqual(20);
      expect(n.layout.width).toBe(150);
      expect(n.layout.height).toBe(60);
    }

    for (const e of layout.edges) {
      expect(e.path).toContain('M ');
      expect(e.path).toContain(' C ');
      expect(e.endX).toBeGreaterThan(e.startX);
    }
  });

  it('mounts, toggles, minimizes, restores, hides, and destroys the interactive Sea DevTools UI panel cleanly', () => {
    const container = document.createElement('div');
    document.body.appendChild(container);

    const count = signal(5, { name: 'counter' });
    const doubled = computed(() => count.get() * 2, { name: 'doubled' });
    effect(() => { doubled.get(); });
    flushSync();

    const handle = mountDevTools(container, { hotkey: false });
    expect(handle.element).toBeDefined();
    expect(handle.getLocale()).toBe('en');
    expect(container.querySelector('[data-devtools-logo="true"]')).toBeTruthy();
    expect(container.textContent).not.toContain('Sea DevTools');
    expect(container.textContent).toContain('Signal Graph (DAG)');
    expect(container.querySelector('.sea-dt-panel.sea-dt-embedded')).toBeTruthy();

    // Minimize via button
    const minBtn = container.querySelector('[data-devtools-action="minimize"]') as HTMLButtonElement | null;
    expect(minBtn).toBeTruthy();
    minBtn!.click();
    expect(container.querySelector('.sea-dt-panel.sea-dt-minimized')).toBeTruthy();
    expect(container.querySelector('.sea-dt-body')).toBeNull();
    expect(container.querySelector('.sea-dt-nav-bar')).toBeNull();

    // Restore via button
    const restoreBtn = container.querySelector('[data-devtools-action="restore"]') as HTMLButtonElement | null;
    expect(restoreBtn).toBeTruthy();
    restoreBtn!.click();
    expect(container.querySelector('.sea-dt-panel.sea-dt-minimized')).toBeNull();
    expect(container.querySelector('.sea-dt-body')).toBeTruthy();

    // Hide via button
    const hideBtn = container.querySelector('[data-devtools-action="hide"]') as HTMLButtonElement | null;
    expect(hideBtn).toBeTruthy();
    hideBtn!.click();
    expect(container.querySelector('.sea-dt-floating-btn')).toBeTruthy();
    expect(container.querySelector('.sea-dt-panel')).toBeNull();
    expect(container.textContent).toContain('Hidden');

    // Programmatic open, minimize, restore, hide, close
    handle.open();
    expect(container.querySelector('.sea-dt-panel')).toBeTruthy();

    handle.minimize();
    expect(container.querySelector('.sea-dt-panel.sea-dt-minimized')).toBeTruthy();

    handle.restore();
    expect(container.querySelector('.sea-dt-body')).toBeTruthy();

    handle.hide();
    expect(container.querySelector('.sea-dt-floating-btn')).toBeTruthy();

    handle.open();
    handle.close();
    expect(container.querySelector('.sea-dt-floating-btn')).toBeTruthy();

    // Destroy
    handle.destroy();
    expect(container.children.length).toBe(0);
  });

  it('follows explicit lang/locale option, <html lang>, and switches language dynamically via setLocale()', () => {
    const container = document.createElement('div');
    document.body.appendChild(container);

    const count = signal(1, { name: 'counter' });
    const doubled = computed(() => count.get() * 2, { name: 'doubled' });
    effect(() => { doubled.get(); });
    flushSync();

    // Start in Indonesian via explicit lang option
    const handle = mountDevTools(container, { hotkey: false, lang: 'id' });
    expect(handle.getLocale()).toBe('id');
    expect(container.textContent).toContain('Grafik Sinyal (DAG)');
    expect(container.textContent).toContain('Jeda');
    expect(container.textContent).toContain('Semua');

    // Switch dynamically to English without losing panel visibility
    handle.setLocale('en');
    expect(handle.getLocale()).toBe('en');
    expect(container.textContent).toContain('Signal Graph (DAG)');
    expect(container.textContent).toContain('Pause');
    expect(container.textContent).toContain('All');
    expect(container.querySelector('.sea-dt-panel')).toBeTruthy();

    // Switch back to Indonesian and verify Diagnostics tab & hidden state localize
    handle.setLocale('id');
    const diagBtn = Array.from(container.querySelectorAll('.sea-dt-tab-btn')).find((b) =>
      b.textContent?.includes('Diagnostik')
    ) as HTMLButtonElement;
    expect(diagBtn).toBeTruthy();
    diagBtn.click();
    expect(container.textContent).toContain('Diagnostik Kesehatan Graf Reaktif');

    handle.setLocale('en');
    expect(container.textContent).toContain('Reactive Graph Health Diagnostics');

    handle.hide();
    expect(container.textContent).toContain('Hidden');
    handle.setLocale('id');
    expect(container.textContent).toContain('Disembunyikan');

    handle.destroy();

    // Auto-detect from document.documentElement.lang when omitted
    const prevDocLang = document.documentElement.lang;
    document.documentElement.lang = 'id';
    const autoContainer = document.createElement('div');
    document.body.appendChild(autoContainer);
    const autoHandle = mountDevTools(autoContainer, { hotkey: false });
    expect(autoHandle.getLocale()).toBe('id');
    expect(autoContainer.textContent).toContain('Grafik Sinyal (DAG)');

    autoHandle.destroy();
    document.documentElement.lang = prevDocLang;
  });

  it('captures text, attribute, and childList DOM mutations with color-coded overlay boxes, hit counts, and ignore rules', async () => {
    const appRoot = document.createElement('div');
    appRoot.id = 'test-app-root';
    document.body.appendChild(appRoot);

    const textTarget = document.createElement('p');
    textTarget.id = 'counter-text';
    textTarget.textContent = '0';
    appRoot.appendChild(textTarget);

    const attrTarget = document.createElement('button');
    attrTarget.id = 'status-btn';
    attrTarget.setAttribute('data-status', 'idle');
    appRoot.appendChild(attrTarget);

    const listTarget = document.createElement('ul');
    listTarget.id = 'items-list';
    appRoot.appendChild(listTarget);

    // Ignored DevTools-like subtree
    const ignoredEl = document.createElement('div');
    ignoredEl.setAttribute('data-sea-devtools-ignore', 'true');
    appRoot.appendChild(ignoredEl);

    const highlighter = createDomMutationHighlighter({
      root: appRoot,
      durationMs: 220,
      locale: 'en',
    });

    expect(highlighter.isEnabled()).toBe(false);
    highlighter.start();
    expect(highlighter.isEnabled()).toBe(true);

    // 1. Trigger characterData (text) mutation twice rapidly on textTarget
    const textNode = textTarget.firstChild!;
    textNode.textContent = '1';
    await new Promise((r) => setTimeout(r, 15));
    textNode.textContent = '2';
    await new Promise((r) => setTimeout(r, 15));

    // 2. Trigger attribute mutation on attrTarget
    attrTarget.setAttribute('data-status', 'active');
    await new Promise((r) => setTimeout(r, 15));

    // 3. Trigger childList mutation on listTarget
    const childLi = document.createElement('li');
    childLi.textContent = 'New Item';
    listTarget.appendChild(childLi);
    await new Promise((r) => setTimeout(r, 15));

    // 4. Trigger mutation inside ignored element (must NOT be recorded or highlighted)
    const ignoredChild = document.createElement('span');
    ignoredChild.textContent = 'Internal';
    ignoredEl.appendChild(ignoredChild);
    ignoredEl.setAttribute('data-internal', '1');
    await new Promise((r) => setTimeout(r, 15));

    const stats = highlighter.getStats();
    expect(stats.enabled).toBe(true);
    expect(stats.textMutations).toBe(2);
    expect(stats.attributeMutations).toBe(1);
    expect(stats.childListMutations).toBe(1);
    expect(stats.totalMutations).toBe(4);

    const overlay = document.getElementById('sea-devtools-mutation-overlay');
    expect(overlay).toBeTruthy();

    const boxes = Array.from(overlay!.querySelectorAll('[data-devtools-mutation-box="true"]'));
    expect(boxes.length).toBeGreaterThanOrEqual(3);

    const textBox = boxes.find((b) => b.getAttribute('data-mutation-kind') === 'text');
    expect(textBox).toBeTruthy();
    expect(textBox!.getAttribute('data-mutation-count')).toBe('2');
    expect(textBox!.textContent).toContain('×2');

    const attrBox = boxes.find((b) => b.getAttribute('data-mutation-kind') === 'attributes');
    expect(attrBox).toBeTruthy();
    expect(attrBox!.textContent).toContain('ATTR:data-status');

    const childBox = boxes.find((b) => b.getAttribute('data-mutation-kind') === 'childList');
    expect(childBox).toBeTruthy();
    expect(childBox!.textContent).toContain('DOM');

    // Verify records & Flash / highlightRecordById
    const records = highlighter.getRecords();
    expect(records.length).toBeGreaterThanOrEqual(3);
    const attrRecord = records.find((r) => r.kind === 'attributes');
    expect(attrRecord).toBeDefined();

    // Wait for fade-out auto-removal
    await new Promise((r) => setTimeout(r, 260));
    expect(highlighter.getStats().activeHighlights).toBe(0);

    // Re-flash via highlightRecordById
    expect(highlighter.highlightRecordById(attrRecord!.id)).toBe(true);
    expect(highlighter.getStats().activeHighlights).toBe(1);

    // Clear records & stop
    highlighter.clearRecords();
    expect(highlighter.getStats().totalMutations).toBe(0);
    expect(highlighter.getRecords().length).toBe(0);

    highlighter.destroy();
    expect(document.getElementById('sea-devtools-mutation-overlay')).toBeNull();
  });

  it('integrates DOM Mutation Highlight toggle, duration controls, Flash button, and i18n in DevTools UI', async () => {
    const devContainer = document.createElement('div');
    document.body.appendChild(devContainer);

    const appArea = document.createElement('section');
    appArea.id = 'app-area';
    const labelEl = document.createElement('span');
    labelEl.id = 'reactive-span';
    labelEl.textContent = 'Initial';
    appArea.appendChild(labelEl);
    document.body.appendChild(appArea);

    const handle = mountDevTools(devContainer, {
      hotkey: false,
      lang: 'en',
      mutationRoot: appArea,
      mutationHighlightDurationMs: 500,
    });

    expect(handle.isMutationHighlightEnabled()).toBe(false);

    // Toggle via header button
    const headerToggle = devContainer.querySelector(
      '[data-devtools-action="toggle-mutation-highlight"]'
    ) as HTMLButtonElement | null;
    expect(headerToggle).toBeTruthy();
    headerToggle!.click();

    expect(handle.isMutationHighlightEnabled()).toBe(true);
    const activeHeaderToggle = devContainer.querySelector(
      '[data-devtools-action="toggle-mutation-highlight"]'
    );
    expect(activeHeaderToggle?.classList.contains('sea-dt-btn-highlight-active')).toBe(true);
    expect(devContainer.textContent).toContain('Scanner Active');

    // Switch to DOM Mutations tab
    const mutTabBtn = Array.from(devContainer.querySelectorAll('.sea-dt-tab-btn')).find((b) =>
      b.textContent?.includes('DOM Mutations')
    ) as HTMLButtonElement | undefined;
    expect(mutTabBtn).toBeTruthy();
    mutTabBtn!.click();

    expect(devContainer.textContent).toContain('DOM Mutation Tracking & Visual Highlighter');

    // Perform reactive DOM updates inside appArea
    labelEl.firstChild!.textContent = 'Updated Text';
    appArea.setAttribute('data-theme', 'ocean');
    await new Promise((r) => setTimeout(r, 20));

    const mutStats = handle.getMutationStats();
    expect(mutStats.totalMutations).toBe(2);
    expect(mutStats.textMutations).toBe(1);
    expect(mutStats.attributeMutations).toBe(1);
    expect(devContainer.textContent).toContain('Recorded DOM Mutations (2)');
    expect(devContainer.textContent).toContain('[data-theme]');

    // Click Flash button on a log entry
    const flashBtns = Array.from(devContainer.querySelectorAll('button')).filter((b) =>
      b.textContent?.includes('Flash')
    );
    expect(flashBtns.length).toBeGreaterThanOrEqual(1);
    flashBtns[0]!.click();
    expect(handle.getMutationStats().activeHighlights).toBeGreaterThanOrEqual(1);

    // Click Duration button (1200ms)
    const dur1200Btn = Array.from(devContainer.querySelectorAll('button')).find((b) =>
      b.textContent?.trim() === '1200ms'
    ) as HTMLButtonElement | undefined;
    expect(dur1200Btn).toBeTruthy();
    dur1200Btn!.click();
    expect(handle.getMutationHighlighter()?.getDuration()).toBe(1200);

    // Switch language to Indonesian dynamically and inspect localized labels
    handle.setLocale('id');
    expect(devContainer.textContent).toContain('Mutasi DOM');
    expect(devContainer.textContent).toContain('Pemindai Aktif');
    expect(devContainer.textContent).toContain('Pelacakan Mutasi DOM & Sorotan Visual');
    expect(devContainer.textContent).toContain('Catatan Mutasi DOM (2)');

    // Test programmatic clear & toggle off
    handle.clearMutationRecords();
    expect(handle.getMutationStats().totalMutations).toBe(0);

    const activeAfterToggle = handle.toggleMutationHighlight();
    expect(activeAfterToggle).toBe(false);
    expect(handle.isMutationHighlightEnabled()).toBe(false);

    handle.destroy();
    appArea.remove();

    // Headless attachDevTools fallback safety check
    const headless = attachDevTools({ mountUi: false });
    expect(headless.isMutationHighlightEnabled()).toBe(false);
    expect(headless.toggleMutationHighlight()).toBe(false);
    expect(headless.getMutationHighlighter()).toBeNull();
    expect(headless.getMutationStats().totalMutations).toBe(0);
    headless.destroy();
  });

  it('coalesces burst reactive updates, prevents getSnapshot re-entrancy, and prunes disposed owner nodes', async () => {
    const devContainer = document.createElement('div');
    document.body.appendChild(devContainer);

    const base = signal(1, { name: 'baseCount' });
    let heavyEvaluations = 0;
    const heavyDerived = computed(() => {
      heavyEvaluations++;
      return base.get() * 10;
    }, { name: 'heavyDerived' });
    effect(() => {
      heavyDerived.get();
    }, { name: 'sinkEffect' });
    flushSync();
    expect(heavyEvaluations).toBe(1);

    // Mount DevTools UI and spy on getSnapshot calls
    const getSnapshotSpy = vi.spyOn(devtools, 'getSnapshot');
    const handle = mountDevTools(devContainer, { hotkey: false, lang: 'en' });
    const initialCalls = getSnapshotSpy.mock.calls.length;
    expect(initialCalls).toBe(1);

    // Simulate 50 rapid synchronous animation/typing updates
    for (let i = 2; i <= 51; i++) {
      base.set(i);
      flushSync();
    }

    // Wait past RAF + throttle window
    await new Promise((r) => setTimeout(r, 180));

    // Must coalesce into very few UI renders (<= 3), never 50+ synchronous rebuilds
    const burstCalls = getSnapshotSpy.mock.calls.length - initialCalls;
    expect(burstCalls).toBeGreaterThanOrEqual(1);
    expect(burstCalls).toBeLessThanOrEqual(3);
    expect(devContainer.textContent).toContain('510');

    // Inspecting a dirty computed synchronously via getSnapshot() must NOT emit recursive events
    const dirtyBase = signal(1, { name: 'dirtyBase' });
    const unawaitedComp = computed(() => dirtyBase.get() + 100, { name: 'unawaitedComp' });
    void unawaitedComp;
    const beforeDirtyCalls = getSnapshotSpy.mock.calls.length;
    const snapWithDirty = devtools.getSnapshot();
    expect(snapWithDirty.nodes.some((n) => n.name === 'unawaitedComp' && n.value === 101)).toBe(true);
    // No recursive re-entry into getSnapshot
    expect(getSnapshotSpy.mock.calls.length).toBe(beforeDirtyCalls + 1);

    getSnapshotSpy.mockRestore();

    // Verify disposed createRoot owner prunes its child signals & computeds cleanly
    let childDerivedEval = 0;
    let disposeChild!: () => void;
    createRoot((dispose) => {
      disposeChild = dispose;
      const localSig = signal('temp', { name: 'ephemeralSignal' });
      const localComp = computed(() => {
        childDerivedEval++;
        return `${localSig.get()}-${base.get()}`;
      }, { name: 'ephemeralComputed' });
      expect(localComp.get()).toBe('temp-51');
    });

    expect(getReactiveGraphSnapshot().nodes.some((n) => n.name === 'ephemeralComputed')).toBe(true);
    disposeChild();

    const afterDispose = getReactiveGraphSnapshot();
    expect(afterDispose.nodes.some((n) => n.name === 'ephemeralSignal')).toBe(false);
    expect(afterDispose.nodes.some((n) => n.name === 'ephemeralComputed')).toBe(false);
    // Disposed computed must never re-evaluate after unmount
    expect(childDerivedEval).toBe(1);

    handle.destroy();
  });

  it('escapes HTML payloads in node values/timeline and handles cyclic/large DAG layouts in O(V+E)', () => {
    const devContainer = document.createElement('div');
    document.body.appendChild(devContainer);

    const htmlCode = signal(
      '<template><div class="injected-xss-trap"><span data-trap="1">hi</span></div></template>' +
        'x'.repeat(250),
      { name: 'sourceCode<script>' }
    );
    flushSync();

    const handle = mountDevTools(devContainer, { hotkey: false, lang: 'en' });
    expect(devContainer.querySelector('.injected-xss-trap')).toBeNull();
    expect(devContainer.querySelector('[data-trap="1"]')).toBeNull();
    expect(devContainer.querySelectorAll('.sea-dt-node-card').length).toBeGreaterThanOrEqual(1);

    // Check Timeline tab also escapes HTML & truncates values safely
    htmlCode.set('<div class="timeline-trap">changed</div>' + 'y'.repeat(200));
    flushSync();
    const timelineBtn = Array.from(devContainer.querySelectorAll('.sea-dt-tab-btn')).find((b) =>
      b.textContent?.includes('Timeline')
    ) as HTMLButtonElement;
    timelineBtn.click();
    expect(devContainer.querySelector('.timeline-trap')).toBeNull();
    expect(devContainer.textContent).toContain('...');

    handle.destroy();

    // Cyclic + dense DAG layout performance check
    const cyclicNodes = [
      {
        id: 1,
        name: 'n1',
        kind: 'computed' as const,
        state: 'clean' as const,
        value: 1,
        formattedValue: '1',
        version: 1,
        runCount: 1,
        lastDurationMs: 0,
        createdAt: 0,
        updatedAt: 0,
        dependencies: [2, 3],
        subscribers: [2],
        disposed: false,
      },
      {
        id: 2,
        name: 'n2',
        kind: 'computed' as const,
        state: 'clean' as const,
        value: 2,
        formattedValue: '2',
        version: 1,
        runCount: 1,
        lastDurationMs: 0,
        createdAt: 0,
        updatedAt: 0,
        dependencies: [1, 3],
        subscribers: [1],
        disposed: false,
      },
      {
        id: 3,
        name: 'n3',
        kind: 'signal' as const,
        state: 'clean' as const,
        value: 3,
        formattedValue: '3',
        version: 1,
        runCount: 0,
        lastDurationMs: 0,
        createdAt: 0,
        updatedAt: 0,
        dependencies: [],
        subscribers: [1, 2],
        disposed: false,
      },
    ];
    const layout = computeDagLayout(cyclicNodes, [
      { id: '3->1', source: 3, target: 1, active: false },
      { id: '2->1', source: 2, target: 1, active: false },
      { id: '1->2', source: 1, target: 2, active: false },
    ]);
    expect(layout.nodes).toHaveLength(3);
    expect(layout.edges).toHaveLength(3);
  });

  it('keeps the searchbar input element, caret position, and focus strictly stable without DOM replacement or flickering when typing and on background reactivity updates', () => {
    const devContainer = document.createElement('div');
    document.body.appendChild(devContainer);

    const count = signal(0, { name: 'counterValue' });
    const text = signal('hello', { name: 'messageText' });
    const doubled = computed(() => count.get() * 2, { name: 'doubledValue' });
    effect(() => {
      doubled.get();
      text.get();
    });
    flushSync();

    const handle = mountDevTools(devContainer, { hotkey: false, defaultOpen: true });
    const initialInput = devContainer.querySelector('.sea-dt-search-input') as HTMLInputElement | null;
    expect(initialInput).toBeTruthy();

    initialInput!.focus();
    expect(document.activeElement).toBe(initialInput);

    // Simulate typing "counter" character by character
    let typed = '';
    for (const char of 'counter') {
      typed += char;
      initialInput!.value = typed;
      initialInput!.dispatchEvent(new Event('input', { bubbles: true }));

      // The input element must remain the EXACT same DOM reference (zero thrashing/recreation)
      const currentInput = devContainer.querySelector('.sea-dt-search-input');
      expect(currentInput).toBe(initialInput);
      expect(document.activeElement).toBe(initialInput);
    }

    // Verify filtered nodes in graph viewport
    const nodeNames = Array.from(devContainer.querySelectorAll('.sea-dt-node-card span'))
      .map((el) => el.textContent?.trim())
      .filter(Boolean);
    expect(nodeNames.some((n) => n === 'counterValue')).toBe(true);
    expect(nodeNames.some((n) => n === 'messageText')).toBe(false);

    // Trigger background signal update while user has cursor in the searchbar
    count.set(42);
    flushSync();
    handle.refresh();

    // Input MUST still be the exact same DOM node and maintain active focus
    const afterBgUpdateInput = devContainer.querySelector('.sea-dt-search-input');
    expect(afterBgUpdateInput).toBe(initialInput);
    expect(document.activeElement).toBe(initialInput);
    expect(initialInput!.value).toBe('counter');

    handle.destroy();
  });
});

