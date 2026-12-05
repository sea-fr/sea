import type {
  DevToolsLocale,
  DomMutationKind,
  DomMutationRecord,
  DomMutationStats,
} from './types';

export interface DomMutationHighlighterOptions {
  root?: HTMLElement;
  durationMs?: number;
  locale?: DevToolsLocale;
  maxRecords?: number;
  maxActiveBoxes?: number;
  onUpdate?: () => void;
}

interface ActiveHighlightEntry {
  boxEl: HTMLElement;
  labelEl: HTMLElement;
  target: Element;
  kind: DomMutationKind;
  count: number;
  timerId: ReturnType<typeof setTimeout> | null;
  rafId: number | null;
}

interface InternalMutationRecord {
  record: DomMutationRecord;
  target: Element;
}

function describeElement(el: Element): string {
  const tag = el.tagName ? el.tagName.toLowerCase() : 'node';
  const id = el.id ? `#${el.id}` : '';
  let cls = '';
  if (typeof el.className === 'string' && el.className.trim()) {
    const parts = el.className.trim().split(/\s+/).slice(0, 2);
    if (parts.length > 0 && parts[0]) {
      cls = `.${parts.join('.')}`;
    }
  }
  return `${tag}${id}${cls}`;
}

function truncateText(text: string, max = 36): string {
  const compact = text.replace(/\s+/g, ' ').trim();
  if (compact.length <= max) return compact;
  return `${compact.slice(0, max - 1)}…`;
}

function getKindTag(kind: DomMutationKind, locale: DevToolsLocale, attributeName?: string): string {
  if (kind === 'text') return locale === 'id' ? 'TEKS' : 'TEXT';
  if (kind === 'attributes') {
    const prefix = locale === 'id' ? 'ATTR' : 'ATTR';
    return attributeName ? `${prefix}:${attributeName}` : prefix;
  }
  return 'DOM';
}

export class DomMutationHighlighter {
  private readonly doc: Document | null;
  private root: HTMLElement | null;
  private durationMs: number;
  private locale: DevToolsLocale;
  private readonly maxRecords: number;
  private readonly maxActiveBoxes: number;
  private readonly onUpdate?: () => void;

  private observer: MutationObserver | null = null;
  private overlayEl: HTMLElement | null = null;
  private styleEl: HTMLStyleElement | null = null;
  private readonly ignoredNodes = new Set<Node>();
  private readonly activeBoxes = new Map<Element, ActiveHighlightEntry>();
  private readonly records: InternalMutationRecord[] = [];

  private enabled = false;
  private recordCounter = 0;
  private totalMutations = 0;
  private textMutations = 0;
  private attributeMutations = 0;
  private childListMutations = 0;
  private scrollRafId: number | null = null;
  private boundReposition: (() => void) | null = null;

  constructor(options: DomMutationHighlighterOptions = {}) {
    this.doc = typeof document !== 'undefined' ? document : null;
    this.root = options.root ?? (this.doc ? this.doc.body : null);
    this.durationMs = Math.max(150, options.durationMs ?? 750);
    this.locale = options.locale ?? 'en';
    this.maxRecords = options.maxRecords ?? 120;
    this.maxActiveBoxes = options.maxActiveBoxes ?? 80;
    this.onUpdate = options.onUpdate;
  }

  addIgnoredNode(node: Node | null | undefined): void {
    if (node) {
      this.ignoredNodes.add(node);
    }
  }

  removeIgnoredNode(node: Node | null | undefined): void {
    if (node) {
      this.ignoredNodes.delete(node);
    }
  }

  setLocale(locale: DevToolsLocale): void {
    this.locale = locale;
  }

  setDuration(ms: number): void {
    if (Number.isFinite(ms) && ms >= 150) {
      this.durationMs = ms;
      if (this.overlayEl) {
        this.overlayEl.style.setProperty('--sea-mut-dur', `${this.durationMs}ms`);
      }
    }
  }

  getDuration(): number {
    return this.durationMs;
  }

  isEnabled(): boolean {
    return this.enabled;
  }

  start(): void {
    if (this.enabled || !this.doc) return;
    if (!this.root) {
      this.root = this.doc.body;
    }
    if (!this.root || typeof MutationObserver === 'undefined') {
      this.enabled = true;
      this.onUpdate?.();
      return;
    }

    this.ensureOverlayAndStyles();

    this.observer = new MutationObserver((mutations) => {
      this.handleMutations(mutations);
    });

    this.observer.observe(this.root, {
      childList: true,
      subtree: true,
      attributes: true,
      characterData: true,
      characterDataOldValue: true,
      attributeOldValue: true,
    });

    if (typeof window !== 'undefined' && !this.boundReposition) {
      this.boundReposition = () => this.scheduleRepositionAll();
      window.addEventListener('scroll', this.boundReposition, true);
      window.addEventListener('resize', this.boundReposition, true);
    }

    this.enabled = true;
    this.onUpdate?.();
  }

  stop(): void {
    if (!this.enabled) return;
    this.enabled = false;

    if (this.observer) {
      this.observer.disconnect();
      this.observer = null;
    }

    if (typeof window !== 'undefined' && this.boundReposition) {
      window.removeEventListener('scroll', this.boundReposition, true);
      window.removeEventListener('resize', this.boundReposition, true);
      this.boundReposition = null;
    }

    if (this.scrollRafId !== null && typeof cancelAnimationFrame !== 'undefined') {
      cancelAnimationFrame(this.scrollRafId);
      this.scrollRafId = null;
    }

    this.clearActiveBoxes();
    this.onUpdate?.();
  }

  toggle(): boolean {
    if (this.enabled) {
      this.stop();
    } else {
      this.start();
    }
    return this.enabled;
  }

  private ensureOverlayAndStyles(): void {
    if (!this.doc) return;

    const existingStyle = this.doc.getElementById('sea-devtools-mutation-styles') as HTMLStyleElement | null;
    const css = `
      .sea-dt-mut-overlay {
        position: fixed;
        inset: 0;
        width: 100vw;
        height: 100vh;
        pointer-events: none;
        z-index: 99998;
        overflow: hidden;
      }
      .sea-dt-mut-box {
        position: fixed;
        top: 0;
        left: 0;
        pointer-events: none;
        box-sizing: border-box;
        border-radius: 4px;
        border: 1.5px solid #22d3ee;
        background: rgba(34, 211, 238, 0.08);
        opacity: 1;
        transition: opacity var(--sea-mut-dur, 750ms) cubic-bezier(0.16, 1, 0.3, 1), transform 140ms cubic-bezier(0.16, 1, 0.3, 1);
        will-change: opacity, transform;
      }
      .sea-dt-mut-box[data-mutation-kind="text"] {
        border-color: #22d3ee;
        background: rgba(34, 211, 238, 0.08);
      }
      .sea-dt-mut-box[data-mutation-kind="attributes"] {
        border-color: #f59e0b;
        background: rgba(245, 158, 11, 0.08);
      }
      .sea-dt-mut-box[data-mutation-kind="childList"] {
        border-color: #34d399;
        background: rgba(52, 211, 153, 0.09);
      }
      .sea-dt-mut-box.sea-dt-mut-fading {
        opacity: 0;
      }
      .sea-dt-mut-label {
        position: absolute;
        top: -17px;
        left: -1px;
        display: inline-flex;
        align-items: center;
        gap: 4px;
        padding: 2px 5px;
        border-radius: 3px;
        border: 1px solid rgba(34, 211, 238, 0.45);
        background: #071926;
        color: #67e8f9;
        font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
        font-size: 10px;
        font-weight: 600;
        line-height: 1;
        white-space: nowrap;
        font-variant-numeric: tabular-nums;
      }
      .sea-dt-mut-label.sea-dt-mut-label-inside {
        top: 2px;
        left: 2px;
      }
      .sea-dt-mut-box[data-mutation-kind="attributes"] .sea-dt-mut-label {
        background: #271303;
        color: #fcd34d;
        border-color: rgba(245, 158, 11, 0.45);
      }
      .sea-dt-mut-box[data-mutation-kind="childList"] .sea-dt-mut-label {
        background: #032117;
        color: #6ee7b7;
        border-color: rgba(52, 211, 153, 0.45);
      }
      @media (prefers-reduced-motion: reduce) {
        .sea-dt-mut-box {
          transition: opacity 200ms linear;
        }
      }
    `;

    if (existingStyle) {
      existingStyle.textContent = css;
      this.styleEl = existingStyle;
    } else {
      const style = this.doc.createElement('style');
      style.id = 'sea-devtools-mutation-styles';
      style.setAttribute('data-sea-devtools-ignore', 'true');
      style.textContent = css;
      this.doc.head.appendChild(style);
      this.styleEl = style;
      this.ignoredNodes.add(style);
    }

    const existingOverlay = this.doc.getElementById('sea-devtools-mutation-overlay');
    if (existingOverlay) {
      this.overlayEl = existingOverlay;
      this.ignoredNodes.add(existingOverlay);
    } else if (this.doc.body) {
      const overlay = this.doc.createElement('div');
      overlay.id = 'sea-devtools-mutation-overlay';
      overlay.className = 'sea-dt-mut-overlay';
      overlay.setAttribute('data-sea-devtools-ignore', 'true');
      overlay.setAttribute('aria-hidden', 'true');
      overlay.style.setProperty('--sea-mut-dur', `${this.durationMs}ms`);
      this.doc.body.appendChild(overlay);
      this.overlayEl = overlay;
      this.ignoredNodes.add(overlay);
    }
  }

  private shouldIgnoreNode(node: Node | null | undefined): boolean {
    if (!node) return true;
    let curr: Node | null = node;
    while (curr) {
      if (this.ignoredNodes.has(curr)) return true;
      if (curr.nodeType === 1) {
        const el = curr as Element;
        if (
          el.id === 'sea-devtools-root' ||
          el.id === 'sea-devtools-mutation-overlay' ||
          el.id === 'sea-devtools-styles' ||
          el.id === 'sea-devtools-mutation-styles' ||
          el.getAttribute('data-sea-devtools-ignore') === 'true' ||
          el.classList?.contains('sea-devtools-container')
        ) {
          return true;
        }
      }
      curr = curr.parentNode;
    }
    return false;
  }

  private handleMutations(mutations: MutationRecord[]): void {
    if (!this.enabled) return;

    let changed = false;

    for (const m of mutations) {
      if (this.shouldIgnoreNode(m.target)) continue;

      if (m.type === 'characterData') {
        // Ignore internal comment anchors (<!--sea-if-->, <!--sea-each-->)
        if (m.target.nodeType !== 3) continue;
        const parentEl = m.target.parentElement;
        if (!parentEl || this.shouldIgnoreNode(parentEl)) continue;

        const nextText = m.target.textContent ?? '';
        const oldText = m.oldValue ?? '';
        const detail = oldText !== '' && oldText !== nextText
          ? `"${truncateText(oldText, 18)}" → "${truncateText(nextText, 18)}"`
          : `"${truncateText(nextText, 30)}"`;

        this.recordAndHighlight(parentEl, { kind: 'text', detail });
        changed = true;
      } else if (m.type === 'attributes') {
        if (m.target.nodeType !== 1) continue;
        const targetEl = m.target as Element;
        const attrName = m.attributeName ?? undefined;
        if (attrName && attrName.startsWith('data-sea-devtools')) continue;

        const nextVal = attrName ? targetEl.getAttribute(attrName) : null;
        const detail = attrName
          ? nextVal !== null
            ? `${attrName}="${truncateText(nextVal, 24)}"`
            : `removed ${attrName}`
          : 'attribute updated';

        this.recordAndHighlight(targetEl, {
          kind: 'attributes',
          attributeName: attrName,
          detail,
        });
        changed = true;
      } else if (m.type === 'childList') {
        const addedEls: Element[] = [];
        for (let i = 0; i < m.addedNodes.length; i++) {
          const n = m.addedNodes[i]!;
          if (this.shouldIgnoreNode(n)) continue;
          if (n.nodeType === 1) {
            addedEls.push(n as Element);
          }
        }

        if (addedEls.length > 0) {
          for (const el of addedEls) {
            this.recordAndHighlight(el, {
              kind: 'childList',
              detail: `+ <${el.tagName.toLowerCase()}>`,
            });
          }
          changed = true;
        } else if (m.target.nodeType === 1) {
          const targetEl = m.target as Element;
          const addedCount = Array.from(m.addedNodes).filter((n) => !this.shouldIgnoreNode(n) && n.nodeType !== 8).length;
          const removedCount = Array.from(m.removedNodes).filter((n) => !this.shouldIgnoreNode(n) && n.nodeType !== 8).length;
          if (addedCount > 0 || removedCount > 0) {
            const parts: string[] = [];
            if (addedCount > 0) parts.push(`+${addedCount}`);
            if (removedCount > 0) parts.push(`-${removedCount}`);
            this.recordAndHighlight(targetEl, {
              kind: 'childList',
              detail: `${parts.join(' / ')} ${this.locale === 'id' ? 'simpul' : 'nodes'}`,
            });
            changed = true;
          }
        }
      }
    }

    if (changed) {
      this.onUpdate?.();
    }
  }

  private recordAndHighlight(
    target: Element,
    meta: { kind: DomMutationKind; detail: string; attributeName?: string }
  ): void {
    this.totalMutations++;
    if (meta.kind === 'text') this.textMutations++;
    else if (meta.kind === 'attributes') this.attributeMutations++;
    else this.childListMutations++;

    const hitCount = this.paintHighlightBox(target, meta.kind, meta.attributeName);

    const last = this.records[this.records.length - 1];
    if (
      last &&
      last.target === target &&
      last.record.kind === meta.kind &&
      Date.now() - last.record.timestamp < 400
    ) {
      last.record = {
        ...last.record,
        timestamp: Date.now(),
        detail: meta.detail,
        attributeName: meta.attributeName,
        count: last.record.count + 1,
      };
      return;
    }

    this.records.push({
      target,
      record: {
        id: ++this.recordCounter,
        timestamp: Date.now(),
        kind: meta.kind,
        targetTag: describeElement(target),
        attributeName: meta.attributeName,
        detail: meta.detail,
        count: hitCount,
      },
    });

    if (this.records.length > this.maxRecords) {
      this.records.shift();
    }
  }

  /**
   * Programmatically flashes a DOM element with the Sea DevTools mutation overlay.
   */
  highlightElement(
    target: Element,
    meta: { kind?: DomMutationKind; attributeName?: string } = {}
  ): void {
    if (!this.doc || !target || !target.isConnected || this.shouldIgnoreNode(target)) {
      return;
    }
    this.ensureOverlayAndStyles();
    this.paintHighlightBox(target, meta.kind ?? 'text', meta.attributeName);
  }

  highlightRecordById(recordId: number): boolean {
    const entry = this.records.find((r) => r.record.id === recordId);
    if (!entry || !entry.target.isConnected) return false;
    this.highlightElement(entry.target, {
      kind: entry.record.kind,
      attributeName: entry.record.attributeName,
    });
    return true;
  }

  private paintHighlightBox(
    target: Element,
    kind: DomMutationKind,
    attributeName?: string
  ): number {
    if (!this.doc || !this.overlayEl || !target.isConnected) return 1;

    const existing = this.activeBoxes.get(target);
    let entry: ActiveHighlightEntry;

    if (existing) {
      entry = existing;
      if (entry.timerId !== null) clearTimeout(entry.timerId);
      if (entry.rafId !== null && typeof cancelAnimationFrame !== 'undefined') {
        cancelAnimationFrame(entry.rafId);
      }
      entry.kind = kind;
      entry.count += 1;
      entry.boxEl.setAttribute('data-mutation-kind', kind);
      entry.boxEl.setAttribute('data-mutation-count', String(entry.count));
      entry.boxEl.classList.remove('sea-dt-mut-fading');
    } else {
      if (this.activeBoxes.size >= this.maxActiveBoxes) {
        const oldestKey = this.activeBoxes.keys().next().value;
        if (oldestKey) {
          this.removeBox(oldestKey);
        }
      }

      const boxEl = this.doc.createElement('div');
      boxEl.className = 'sea-dt-mut-box';
      boxEl.setAttribute('data-devtools-mutation-box', 'true');
      boxEl.setAttribute('data-sea-devtools-ignore', 'true');
      boxEl.setAttribute('data-mutation-kind', kind);
      boxEl.setAttribute('data-mutation-target', describeElement(target));
      boxEl.setAttribute('data-mutation-count', '1');

      const labelEl = this.doc.createElement('span');
      labelEl.className = 'sea-dt-mut-label';
      boxEl.appendChild(labelEl);

      this.overlayEl.appendChild(boxEl);

      entry = {
        boxEl,
        labelEl,
        target,
        kind,
        count: 1,
        timerId: null,
        rafId: null,
      };
      this.activeBoxes.set(target, entry);
    }

    const kindTag = getKindTag(kind, this.locale, attributeName);
    const shortTag = target.tagName ? target.tagName.toLowerCase() : 'node';
    entry.labelEl.textContent =
      entry.count > 1
        ? `${shortTag} · ${kindTag} ×${entry.count}`
        : `${shortTag} · ${kindTag}`;

    this.positionEntry(entry);

    const scheduleFade = () => {
      entry.boxEl.classList.add('sea-dt-mut-fading');
    };

    if (typeof requestAnimationFrame !== 'undefined') {
      entry.rafId = requestAnimationFrame(() => {
        entry.rafId = requestAnimationFrame(scheduleFade);
      });
    } else {
      setTimeout(scheduleFade, 16);
    }

    entry.timerId = setTimeout(() => {
      this.removeBox(target);
    }, this.durationMs);

    return entry.count;
  }

  private positionEntry(entry: ActiveHighlightEntry): void {
    const rect = entry.target.getBoundingClientRect
      ? entry.target.getBoundingClientRect()
      : { left: 0, top: 0, width: 0, height: 0 };

    const width = Math.max(0, rect.width);
    const height = Math.max(0, rect.height);
    entry.boxEl.style.transform = `translate3d(${Math.round(rect.left)}px, ${Math.round(rect.top)}px, 0)`;
    entry.boxEl.style.width = `${Math.round(width)}px`;
    entry.boxEl.style.height = `${Math.round(height)}px`;

    if (width === 0 && height === 0) {
      entry.boxEl.setAttribute('data-mutation-zero-rect', 'true');
    } else {
      entry.boxEl.removeAttribute('data-mutation-zero-rect');
    }

    if (rect.top < 20) {
      entry.labelEl.classList.add('sea-dt-mut-label-inside');
    } else {
      entry.labelEl.classList.remove('sea-dt-mut-label-inside');
    }
  }

  private scheduleRepositionAll(): void {
    if (this.activeBoxes.size === 0) return;
    if (this.scrollRafId !== null) return;
    const run = () => {
      this.scrollRafId = null;
      for (const [el, entry] of this.activeBoxes.entries()) {
        if (!el.isConnected) {
          this.removeBox(el);
        } else {
          this.positionEntry(entry);
        }
      }
    };
    if (typeof requestAnimationFrame !== 'undefined') {
      this.scrollRafId = requestAnimationFrame(run);
    } else {
      run();
    }
  }

  private removeBox(target: Element): void {
    const entry = this.activeBoxes.get(target);
    if (!entry) return;
    if (entry.timerId !== null) clearTimeout(entry.timerId);
    if (entry.rafId !== null && typeof cancelAnimationFrame !== 'undefined') {
      cancelAnimationFrame(entry.rafId);
    }
    entry.boxEl.remove();
    this.activeBoxes.delete(target);
  }

  private clearActiveBoxes(): void {
    for (const target of Array.from(this.activeBoxes.keys())) {
      this.removeBox(target);
    }
  }

  getStats(): DomMutationStats {
    return {
      enabled: this.enabled,
      totalMutations: this.totalMutations,
      textMutations: this.textMutations,
      attributeMutations: this.attributeMutations,
      childListMutations: this.childListMutations,
      activeHighlights: this.activeBoxes.size,
    };
  }

  getRecords(limit = 60): readonly DomMutationRecord[] {
    return this.records.slice(-limit).map((r) => r.record);
  }

  clearRecords(): void {
    this.records.length = 0;
    this.totalMutations = 0;
    this.textMutations = 0;
    this.attributeMutations = 0;
    this.childListMutations = 0;
    this.clearActiveBoxes();
    this.onUpdate?.();
  }

  destroy(): void {
    this.stop();
    this.records.length = 0;
    this.ignoredNodes.clear();
    if (this.overlayEl) {
      this.overlayEl.remove();
      this.overlayEl = null;
    }
    if (this.styleEl) {
      this.styleEl.remove();
      this.styleEl = null;
    }
  }
}

export function createDomMutationHighlighter(
  options: DomMutationHighlighterOptions = {}
): DomMutationHighlighter {
  return new DomMutationHighlighter(options);
}
