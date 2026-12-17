import { computeDagLayout } from './dag';
import { getOrCreateDevToolsController } from './hook';
import { createDomMutationHighlighter, DomMutationHighlighter } from './mutation-highlighter';
import type {
  AttachDevToolsOptions,
  DevToolsGraphNode,
  DevToolsGraphSnapshot,
  DevToolsLocale,
  DomMutationKind,
  DomMutationRecord,
  DomMutationStats,
} from './types';

export interface DevToolsUiHandle {
  readonly element: HTMLElement;
  open(): void;
  close(): void;
  hide(): void;
  minimize(): void;
  restore(): void;
  toggle(): void;
  refresh(): void;
  setLocale(locale: DevToolsLocale): void;
  getLocale(): DevToolsLocale;
  toggleMutationHighlight(): boolean;
  isMutationHighlightEnabled(): boolean;
  getMutationStats(): DomMutationStats;
  clearMutationRecords(): void;
  getMutationHighlighter(): DomMutationHighlighter | null;
  destroy(): void;
}

interface DevToolsMessages {
  openAria: string;
  openTitle: string;
  hiddenStatus: string;
  signalsTitle: (count: number) => string;
  computedsTitle: (count: number) => string;
  effectsTitle: (count: number) => string;
  pauseLabel: string;
  resumeLabel: string;
  pauseTitle: string;
  resumeTitle: string;
  minimizeAria: string;
  restoreAria: string;
  minimizeTitle: string;
  restoreTitle: string;
  hideAria: string;
  hideTitle: string;
  navAriaLabel: string;
  tabGraph: string;
  tabMutations: string;
  tabState: string;
  tabTimeline: string;
  tabDiagnostics: string;
  pausedBadge: string;
  filterPlaceholder: string;
  filterAll: string;
  filterSignals: string;
  filterComputeds: string;
  filterEffects: string;
  nodeStateTitle: (state: string) => string;
  inspectTitle: string;
  closeInspectLabel: string;
  nameAndId: string;
  typeAndState: string;
  currentValue: string;
  liveEditLabel: string;
  saveBtn: string;
  dependenciesHeading: (count: number) => string;
  noDependencies: string;
  subscribersHeading: (count: number) => string;
  noSubscribers: string;
  stateTableTitle: string;
  saveSnapshot: string;
  restoreSnapshot: string;
  colIdName: string;
  colType: string;
  colValue: string;
  colVersion: string;
  colAction: string;
  toggleBtn: string;
  timelineHeading: (count: number) => string;
  clearBtn: string;
  diagnosticsHeading: string;
  cycleSafetyLabel: string;
  acyclicStatus: string;
  cycleDetectedStatus: string;
  totalMutationsLabel: string;
  mutationsCount: (count: number) => string;
  cleanDirtyLabel: string;
  cleanDirtyValue: (clean: number, dirty: number) => string;
  summaryHeading: string;
  summaryBody: string;
  mutationHighlightLabel: string;
  mutationHighlightActiveTitle: string;
  mutationHighlightInactiveTitle: string;
  mutationActiveBadge: string;
  mutationsHeading: string;
  mutationsDesc: string;
  mutationTotalLabel: string;
  mutationTextLabel: string;
  mutationAttrLabel: string;
  mutationChildLabel: string;
  mutationActiveBoxesLabel: string;
  mutationDurationLabel: string;
  mutationLogTitle: (count: number) => string;
  mutationFlashBtn: string;
  clearMutationsBtn: string;
  emptyMutationsDesc: string;
}

const MESSAGES: Record<DevToolsLocale, DevToolsMessages> = {
  en: {
    openAria: 'Open Sea DevTools',
    openTitle: 'Open Sea DevTools (Ctrl+Shift+D)',
    hiddenStatus: 'Hidden',
    signalsTitle: (count) => `${count} ${count === 1 ? 'Signal' : 'Signals'}`,
    computedsTitle: (count) => `${count} ${count === 1 ? 'Computed' : 'Computeds'}`,
    effectsTitle: (count) => `${count} ${count === 1 ? 'Effect' : 'Effects'}`,
    pauseLabel: 'Pause',
    resumeLabel: 'Resume',
    pauseTitle: 'Pause live graph updates',
    resumeTitle: 'Resume live graph updates',
    minimizeAria: 'Minimize Sea DevTools',
    restoreAria: 'Restore Sea DevTools size',
    minimizeTitle: 'Minimize to bottom bar',
    restoreTitle: 'Restore panel',
    hideAria: 'Hide Sea DevTools',
    hideTitle: 'Hide DevTools (Ctrl+Shift+D)',
    navAriaLabel: 'Sea DevTools Views',
    tabGraph: 'Signal Graph (DAG)',
    tabMutations: 'DOM Mutations',
    tabState: 'State & Live Edit',
    tabTimeline: 'Timeline',
    tabDiagnostics: 'Diagnostics',
    pausedBadge: 'Paused',
    filterPlaceholder: 'Filter signals, computeds, effects...',
    filterAll: 'All',
    filterSignals: 'Signals',
    filterComputeds: 'Computeds',
    filterEffects: 'Effects',
    nodeStateTitle: (state) => `State: ${state}`,
    inspectTitle: 'Inspect Signal',
    closeInspectLabel: 'Close inspector panel',
    nameAndId: 'Name & ID',
    typeAndState: 'Type & State',
    currentValue: 'Current Value',
    liveEditLabel: 'Live Edit Value',
    saveBtn: 'Save',
    dependenciesHeading: (count) => `Dependencies (${count})`,
    noDependencies: 'Root Source (none)',
    subscribersHeading: (count) => `Subscribers / Observers (${count})`,
    noSubscribers: 'Terminal Sink (none)',
    stateTableTitle: 'State Table & Instant Mutation',
    saveSnapshot: 'Save Snapshot',
    restoreSnapshot: 'Restore Snapshot',
    colIdName: 'ID & Name',
    colType: 'Type',
    colValue: 'Value',
    colVersion: 'Version',
    colAction: 'Action',
    toggleBtn: 'Toggle',
    timelineHeading: (count) => `Reactivity Event Timeline (${count})`,
    clearBtn: 'Clear',
    diagnosticsHeading: 'Reactive Graph Health Diagnostics',
    cycleSafetyLabel: 'Cycle Safety Status',
    acyclicStatus: '✓ Acyclic & Glitch-Free',
    cycleDetectedStatus: '⚠ Cycle Detected!',
    totalMutationsLabel: 'Total Recorded Mutations',
    mutationsCount: (count) => `${count} ${count === 1 ? 'mutation' : 'mutations'}`,
    cleanDirtyLabel: 'Clean / Dirty Ratio',
    cleanDirtyValue: (clean, dirty) => `${clean} clean / ${dirty} dirty`,
    summaryHeading: 'Signal Structure Summary',
    summaryBody:
      'Sea DevTools directly reads <code>Link.source</code> and <code>Link.sub</code> pointers from the <code>@sea/reactivity</code> reactive graph with zero virtual DOM overhead. Every signal mutation is verified safe and glitch-free.',
    mutationHighlightLabel: 'Highlight',
    mutationHighlightActiveTitle: 'Disable DOM mutation visual highlights',
    mutationHighlightInactiveTitle: 'Enable DOM mutation visual highlights',
    mutationActiveBadge: 'Scanner Active',
    mutationsHeading: 'DOM Mutation Tracking & Visual Highlighter',
    mutationsDesc:
      'Visualizes fine-grained reactive DOM changes live on the page with zero layout shift. Cyan: Text changes, Amber: Attribute modifications, Emerald: Node additions or removals.',
    mutationTotalLabel: 'Total Mutations',
    mutationTextLabel: 'Text Changes',
    mutationAttrLabel: 'Attribute Changes',
    mutationChildLabel: 'Node Changes',
    mutationActiveBoxesLabel: 'Active Highlights',
    mutationDurationLabel: 'Highlight Duration',
    mutationLogTitle: (count) => `Recorded DOM Mutations (${count})`,
    mutationFlashBtn: 'Flash',
    clearMutationsBtn: 'Clear Log',
    emptyMutationsDesc:
      'No DOM mutations recorded yet. Interact with the page to watch reactive DOM mutations highlight in real time.',
  },
  id: {
    openAria: 'Buka Sea DevTools',
    openTitle: 'Buka Sea DevTools (Ctrl+Shift+D)',
    hiddenStatus: 'Disembunyikan',
    signalsTitle: (count) => `${count} Signal`,
    computedsTitle: (count) => `${count} Computed`,
    effectsTitle: (count) => `${count} Efek`,
    pauseLabel: 'Jeda',
    resumeLabel: 'Lanjutkan',
    pauseTitle: 'Jeda pembaruan grafik langsung',
    resumeTitle: 'Lanjutkan pembaruan grafik langsung',
    minimizeAria: 'Perkecil Sea DevTools',
    restoreAria: 'Pulihkan ukuran Sea DevTools',
    minimizeTitle: 'Perkecil ke bilah bawah (Minimize)',
    restoreTitle: 'Perbesar kembali (Restore)',
    hideAria: 'Sembunyikan Sea DevTools',
    hideTitle: 'Sembunyikan DevTools (Ctrl+Shift+D)',
    navAriaLabel: 'Tampilan Sea DevTools',
    tabGraph: 'Grafik Sinyal (DAG)',
    tabMutations: 'Mutasi DOM',
    tabState: 'State & Edit Langsung',
    tabTimeline: 'Linimasa',
    tabDiagnostics: 'Diagnostik',
    pausedBadge: 'Dijeda',
    filterPlaceholder: 'Filter sinyal, derive, effect...',
    filterAll: 'Semua',
    filterSignals: 'Sinyal',
    filterComputeds: 'Derivasi',
    filterEffects: 'Efek',
    nodeStateTitle: (state) => `Status: ${state}`,
    inspectTitle: 'Inspeksi Sinyal',
    closeInspectLabel: 'Tutup panel inspeksi',
    nameAndId: 'Nama & ID',
    typeAndState: 'Tipe & Status',
    currentValue: 'Nilai Saat Ini',
    liveEditLabel: 'Ubah Nilai Langsung (Live Edit)',
    saveBtn: 'Simpan',
    dependenciesHeading: (count) => `Ketergantungan (${count})`,
    noDependencies: 'Root Source (tidak ada)',
    subscribersHeading: (count) => `Pelanggan / Observers (${count})`,
    noSubscribers: 'Terminal Sink (tidak ada)',
    stateTableTitle: 'Tabel State & Mutasi Instan',
    saveSnapshot: 'Simpan Snapshot',
    restoreSnapshot: 'Pulihkan Snapshot',
    colIdName: 'ID & Nama',
    colType: 'Tipe',
    colValue: 'Nilai',
    colVersion: 'Versi',
    colAction: 'Aksi',
    toggleBtn: 'Toggle',
    timelineHeading: (count) => `Linimasa Peristiwa Reaktivitas (${count})`,
    clearBtn: 'Bersihkan',
    diagnosticsHeading: 'Diagnostik Kesehatan Graf Reaktif',
    cycleSafetyLabel: 'Status Siklus (Cycle Safety)',
    acyclicStatus: '✓ Asiklik & Bebas Glitch',
    cycleDetectedStatus: '⚠ Siklus Terdeteksi!',
    totalMutationsLabel: 'Total Mutasi Tercatat',
    mutationsCount: (count) => `${count} mutasi`,
    cleanDirtyLabel: 'Rasio Bersih / Dirty',
    cleanDirtyValue: (clean, dirty) => `${clean} bersih / ${dirty} dirty`,
    summaryHeading: 'Ringkasan Struktur Sinyal',
    summaryBody:
      'Sea DevTools secara langsung membaca pointer <code>Link.source</code> dan <code>Link.sub</code> dari graf reaktif <code>@sea/reactivity</code> tanpa overhead virtual DOM. Setiap mutasi sinyal diverifikasi aman dan terbebas dari glitches.',
    mutationHighlightLabel: 'Sorot DOM',
    mutationHighlightActiveTitle: 'Nonaktifkan sorotan visual mutasi DOM',
    mutationHighlightInactiveTitle: 'Aktifkan sorotan visual mutasi DOM',
    mutationActiveBadge: 'Pemindai Aktif',
    mutationsHeading: 'Pelacakan Mutasi DOM & Sorotan Visual',
    mutationsDesc:
      'Memvisualisasikan perubahan DOM reaktif langsung di halaman tanpa pergeseran tata letak (zero layout shift). Biru Sian: Perubahan teks, Oranye: Modifikasi atribut, Hijau Zamrud: Penambahan atau penghapusan elemen.',
    mutationTotalLabel: 'Total Mutasi',
    mutationTextLabel: 'Perubahan Teks',
    mutationAttrLabel: 'Perubahan Atribut',
    mutationChildLabel: 'Perubahan Node',
    mutationActiveBoxesLabel: 'Sorotan Aktif',
    mutationDurationLabel: 'Durasi Sorotan',
    mutationLogTitle: (count) => `Catatan Mutasi DOM (${count})`,
    mutationFlashBtn: 'Sorot',
    clearMutationsBtn: 'Bersihkan Log',
    emptyMutationsDesc:
      'Belum ada mutasi DOM tercatat. Berinteraksilah dengan halaman untuk melihat mutasi DOM tersorot secara langsung.',
  },
};

function resolveLocale(
  explicit?: string | null,
  doc?: Document | null
): DevToolsLocale {
  if (explicit) {
    return explicit.toLowerCase().startsWith('id') ? 'id' : 'en';
  }
  const docLang = doc?.documentElement?.lang;
  if (docLang && docLang.toLowerCase().startsWith('id')) {
    return 'id';
  }
  return 'en';
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatEventValue(val: unknown): string {
  if (val === undefined) return 'undefined';
  if (typeof val === 'string') {
    const compact = val.length > 60 ? `${val.slice(0, 57)}...` : val;
    return escapeHtml(JSON.stringify(compact));
  }
  try {
    const json = JSON.stringify(val);
    if (!json) return escapeHtml(String(val));
    const compact = json.length > 60 ? `${json.slice(0, 57)}...` : json;
    return escapeHtml(compact);
  } catch {
    return escapeHtml(String(val));
  }
}

const SEA_BRAND_LOGO = (size = 20): string =>
  `<svg width="${size}" height="${size}" viewBox="0 0 32 32" fill="none" aria-hidden="true" data-devtools-logo="true"><rect x="1.5" y="1.5" width="29" height="29" rx="8" fill="#071426" stroke="#22D3EE" stroke-opacity="0.45" stroke-width="1.25"/><path d="M6.5 14.5C9.2 10.1 13.8 8.4 18.6 9.8C21.6 10.7 23.8 11.4 25.8 10.4C24.2 14.6 20.1 16.5 15.2 15.1C12.2 14.2 9.4 14.3 6.5 14.5Z" fill="#38BDF8"/><path d="M6.2 21.4C8.4 17.6 12.6 16.2 17.2 17.6C20.5 18.6 23.1 18.2 25.5 16.8C23.8 21.4 19.4 23.6 14.2 22.1C11.1 21.2 8.7 21.2 6.2 21.4Z" fill="#06B6D4"/><circle cx="24.2" cy="8.2" r="1.5" fill="#A5F3FC"/></svg>`;

const ICONS = {
  graph: `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="6" cy="6" r="3"/><circle cx="18" cy="6" r="3"/><circle cx="12" cy="18" r="3"/><path d="M8.5 7.5 10.8 15.3"/><path d="M15.5 7.5 13.2 15.3"/></svg>`,
  scan: `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 7V5a2 2 0 0 1 2-2h2"/><path d="M17 3h2a2 2 0 0 1 2 2v2"/><path d="M21 17v2a2 2 0 0 1-2 2h-2"/><path d="M7 21H5a2 2 0 0 1-2-2v-2"/><path d="M7 12h10"/></svg>`,
  spark: `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m13 2-2 7h5l-4 13 2-8H9l4-12z"/></svg>`,
  state: `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 10h18"/><path d="M9 10v10"/></svg>`,
  timeline: `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 12h4l3-7 4 14 3-7h4"/></svg>`,
  diagnostics: `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><path d="m9 12 2 2 4-4"/></svg>`,
  pause: `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="6" y="4" width="4" height="16" rx="1"/><rect x="14" y="4" width="4" height="16" rx="1"/></svg>`,
  play: `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="6 4 20 12 6 20 6 4"/></svg>`,
  minimize: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14"/></svg>`,
  restore: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5" y="5" width="14" height="14" rx="2"/></svg>`,
  hide: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>`,
  camera: `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3l-2.5-3z"/><circle cx="12" cy="13" r="3"/></svg>`,
  undo: `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 7v6h6"/><path d="M21 17a9 9 0 0 0-9-9 9 9 0 0 0-6 2.3L3 13"/></svg>`,
  trash: `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"/></svg>`,
};

export function mountDevTools(
  target?: HTMLElement | string | null,
  options: AttachDevToolsOptions = {}
): DevToolsUiHandle {
  const controller = getOrCreateDevToolsController();
  const doc = typeof document !== 'undefined' ? document : null;

  let activeLocale: DevToolsLocale = resolveLocale(options.lang ?? options.locale, doc);

  if (!doc) {
    return {
      element: {} as HTMLElement,
      open() {},
      close() {},
      hide() {},
      minimize() {},
      restore() {},
      toggle() {},
      refresh() {},
      setLocale(locale: DevToolsLocale) {
        activeLocale = resolveLocale(locale, null);
      },
      getLocale() {
        return activeLocale;
      },
      toggleMutationHighlight() {
        return false;
      },
      isMutationHighlightEnabled() {
        return false;
      },
      getMutationStats() {
        return {
          enabled: false,
          totalMutations: 0,
          textMutations: 0,
          attributeMutations: 0,
          childListMutations: 0,
          activeHighlights: 0,
        };
      },
      clearMutationRecords() {},
      getMutationHighlighter() {
        return null;
      },
      destroy() {},
    };
  }

  let container: HTMLElement;
  let isFloating = false;

  if (target) {
    container =
      typeof target === 'string'
        ? (doc.querySelector(target) as HTMLElement) || doc.body
        : target;
  } else {
    isFloating = true;
    container = doc.createElement('div');
    container.id = 'sea-devtools-root';
    doc.body.appendChild(container);
  }

  let isOpen = options.defaultOpen ?? !isFloating;
  let isMinimized = false;
  let activeTab: 'graph' | 'mutations' | 'state' | 'timeline' | 'diagnostics' = 'graph';
  let selectedNodeId: number | null = null;
  let filterText = '';
  let filterKind: 'all' | 'signal' | 'computed' | 'effect' = 'all';
  let isPaused = false;
  let stateSnapshot: Record<number, unknown> | null = null;

  let isDestroyed = false;
  let isRendering = false;
  let pendingRafId: number | null = null;
  let pendingTimerId: ReturnType<typeof setTimeout> | null = null;
  let lastAutoRenderTime = 0;
  const AUTO_RENDER_INTERVAL_MS = 120;

  const cancelScheduledRender = (): void => {
    if (pendingRafId !== null && typeof cancelAnimationFrame !== 'undefined') {
      cancelAnimationFrame(pendingRafId);
    }
    pendingRafId = null;
    if (pendingTimerId !== null) {
      clearTimeout(pendingTimerId);
      pendingTimerId = null;
    }
  };

  const scheduleRender = (): void => {
    if (isDestroyed || isPaused || !isOpen || isRendering) return;
    if (pendingRafId !== null || pendingTimerId !== null) return;

    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const elapsed = now - lastAutoRenderTime;

    const flush = (): void => {
      pendingRafId = null;
      pendingTimerId = null;
      if (isDestroyed || isPaused || !isOpen) return;
      lastAutoRenderTime = typeof performance !== 'undefined' ? performance.now() : Date.now();
      renderUi();
    };

    if (elapsed >= AUTO_RENDER_INTERVAL_MS) {
      if (typeof requestAnimationFrame !== 'undefined') {
        pendingRafId = requestAnimationFrame(flush);
      } else {
        pendingTimerId = setTimeout(flush, 16);
      }
    } else {
      const delay = Math.max(16, Math.ceil(AUTO_RENDER_INTERVAL_MS - elapsed));
      pendingTimerId = setTimeout(flush, delay);
    }
  };

  const positionSide = options.position === 'bottom-left' ? 'left' : 'right';

  const wrapper = doc.createElement('div');
  wrapper.className = 'sea-devtools-container';
  if (!isFloating) {
    wrapper.style.height = '100%';
    wrapper.style.width = '100%';
  }

  const mutationHighlighter = createDomMutationHighlighter({
    root: options.mutationRoot,
    durationMs: options.mutationHighlightDurationMs ?? 750,
    locale: activeLocale,
    onUpdate: () => {
      if (activeTab === 'mutations' && isOpen && !isMinimized) {
        scheduleRender();
      }
    },
  });

  mutationHighlighter.addIgnoredNode(container);
  mutationHighlighter.addIgnoredNode(wrapper);

  if (options.highlightMutations) {
    mutationHighlighter.start();
  }

  const injectStyles = (): void => {
    const existingStyle = doc.getElementById('sea-devtools-styles');
    const cssText = `
      .sea-dt-floating-btn {
        position: fixed;
        bottom: 1rem;
        ${positionSide}: 1rem;
        z-index: 99999;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        gap: 0.4rem;
        height: 38px;
        padding: 0 0.5rem 0 0.45rem;
        background: rgba(9, 14, 23, 0.94);
        backdrop-filter: blur(10px);
        color: #f8fafc;
        border: 1px solid #1e293b;
        border-radius: 10px;
        box-shadow: 0 8px 20px -4px rgba(0,0,0,0.55), 0 0 12px rgba(34,211,238,0.16);
        font-family: ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
        font-size: 0.75rem;
        font-weight: 600;
        cursor: pointer;
        white-space: nowrap;
        transition: transform 0.15s cubic-bezier(0.16, 1, 0.3, 1), border-color 0.15s ease, box-shadow 0.15s ease, background 0.15s ease;
      }
      .sea-dt-floating-btn:hover {
        transform: translateY(-2px);
        background: #0f192b;
        border-color: #22d3ee;
        box-shadow: 0 12px 24px -5px rgba(0,0,0,0.65), 0 0 18px rgba(34,211,238,0.32);
      }
      .sea-dt-floating-btn.sea-dt-embedded-launcher {
        position: relative;
        bottom: auto;
        left: auto;
        right: auto;
      }
      .sea-dt-embedded-hidden-state {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 0.75rem;
        padding: 0.55rem 0.75rem;
        background: #090e17;
        border: 1px dashed #1e293b;
        border-radius: 10px;
        color: #94a3b8;
        font-family: ui-sans-serif, system-ui, sans-serif;
        font-size: 0.78rem;
      }
      .sea-dt-badge {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        gap: 0.25rem;
        min-width: 22px;
        height: 20px;
        padding: 0 0.4rem;
        background: rgba(14,165,233,0.14);
        color: #7dd3fc;
        border: 1px solid rgba(56,189,248,0.32);
        border-radius: 5px;
        font-size: 0.7rem;
        font-weight: 600;
        line-height: 1;
        white-space: nowrap;
        font-variant-numeric: tabular-nums;
      }
      .sea-dt-panel {
        position: fixed;
        bottom: 1rem;
        ${positionSide}: 1rem;
        width: min(94vw, 960px);
        height: min(84vh, 620px);
        z-index: 100000;
        display: flex;
        flex-direction: column;
        background: #090e17;
        color: #f1f5f9;
        border: 1px solid #1e293b;
        border-radius: 12px;
        box-shadow: 0 25px 50px -12px rgba(0,0,0,0.75), 0 0 24px rgba(14,165,233,0.12);
        font-family: ui-sans-serif, system-ui, sans-serif;
        font-size: 0.8125rem;
        overflow: hidden;
        transition: height 0.16s ease, width 0.16s ease;
      }
      .sea-dt-panel,
      .sea-dt-panel *,
      .sea-dt-panel *::before,
      .sea-dt-panel *::after,
      .sea-dt-floating-btn,
      .sea-dt-floating-btn * {
        box-sizing: border-box;
      }
      .sea-dt-panel.sea-dt-minimized {
        height: auto;
        width: auto;
        max-width: min(94vw, 560px);
      }
      .sea-dt-panel:not(.sea-dt-minimized) {
        container-type: inline-size;
      }
      .sea-dt-panel.sea-dt-embedded {
        position: relative;
        bottom: auto;
        left: auto;
        right: auto;
        width: 100%;
        height: 100%;
        min-height: 460px;
        z-index: 1;
        border-radius: 0;
        border: none;
        box-shadow: none;
      }
      @media (max-width: 640px) {
        .sea-dt-panel:not(.sea-dt-embedded):not(.sea-dt-minimized) {
          bottom: 0.5rem;
          left: 0.5rem;
          right: 0.5rem;
          width: auto;
          height: min(74vh, 520px);
          border-radius: 10px;
        }
        .sea-dt-panel.sea-dt-embedded:not(.sea-dt-minimized) {
          min-height: 360px;
        }
        .sea-dt-panel.sea-dt-minimized .sea-dt-action-group .sea-dt-btn {
          width: 24px;
          height: 22px;
          padding: 0;
        }
        .sea-dt-panel.sea-dt-minimized .sea-dt-btn-label {
          position: absolute;
          width: 1px;
          height: 1px;
          padding: 0;
          margin: -1px;
          overflow: hidden;
          clip: rect(0, 0, 0, 0);
          white-space: nowrap;
          border: 0;
        }
      }
      .sea-dt-panel.sea-dt-embedded.sea-dt-minimized {
        min-height: 0;
        height: auto;
        width: 100%;
        max-width: 100%;
      }
      .sea-dt-header {
        display: flex;
        flex-direction: column;
        background: linear-gradient(180deg, #111b2e 0%, #0d1525 100%);
        border-bottom: 1px solid #1e293b;
        user-select: none;
        flex-shrink: 0;
      }
      .sea-dt-panel.sea-dt-minimized .sea-dt-header {
        border-bottom: none;
      }
      .sea-dt-header-top {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 0.35rem;
        min-height: 28px;
        padding: 0.16rem 0.45rem;
      }
      .sea-dt-header-brand {
        display: flex;
        align-items: center;
        gap: 0.3rem;
        min-width: 0;
        flex: 0 1 auto;
        overflow: hidden;
      }
      .sea-dt-brand-title {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        flex-shrink: 0;
      }
      .sea-dt-brand-divider {
        width: 1px;
        height: 13px;
        background: rgba(148, 163, 184, 0.18);
        flex-shrink: 0;
      }
      .sea-dt-stat-group {
        display: inline-flex;
        align-items: center;
        height: 22px;
        padding: 0 1px;
        background: rgba(6, 10, 17, 0.72);
        border: 1px solid #1e293b;
        border-radius: 6px;
        flex-shrink: 0;
      }
      .sea-dt-stat-item {
        display: inline-flex;
        align-items: center;
        gap: 0.24rem;
        height: 18px;
        padding: 0 0.32rem;
        font-size: 0.68rem;
        font-weight: 600;
        color: #e2e8f0;
        line-height: 1;
        white-space: nowrap;
        font-variant-numeric: tabular-nums;
      }
      .sea-dt-stat-sep {
        width: 1px;
        height: 10px;
        background: rgba(51, 65, 85, 0.75);
        flex-shrink: 0;
      }
      .sea-dt-stat-dot {
        width: 5px;
        height: 5px;
        border-radius: 9999px;
        flex-shrink: 0;
      }
      .sea-dt-stat-diamond {
        width: 5px;
        height: 5px;
        border-radius: 1.5px;
        transform: rotate(45deg);
        flex-shrink: 0;
      }
      .sea-dt-stat-square {
        width: 5px;
        height: 5px;
        border-radius: 1.5px;
        flex-shrink: 0;
      }
      .sea-dt-status-group {
        display: inline-flex;
        align-items: center;
        gap: 0.25rem;
        min-width: 0;
        overflow: hidden;
      }
      .sea-dt-status-pill {
        display: inline-flex;
        align-items: center;
        gap: 0.25rem;
        height: 22px;
        padding: 0 0.38rem;
        border-radius: 6px;
        font-size: 0.65rem;
        font-weight: 600;
        line-height: 1;
        white-space: nowrap;
        flex-shrink: 0;
      }
      .sea-dt-status-live {
        background: rgba(6, 182, 212, 0.12);
        color: #67e8f9;
        border: 1px solid rgba(34, 211, 238, 0.32);
      }
      .sea-dt-status-paused {
        background: rgba(245, 158, 11, 0.12);
        color: #fcd34d;
        border: 1px solid rgba(251, 191, 36, 0.32);
      }
      .sea-dt-window-controls {
        display: inline-flex;
        align-items: center;
        gap: 0.3rem;
        flex-shrink: 0;
      }
      .sea-dt-action-group {
        display: inline-flex;
        align-items: center;
        gap: 0.25rem;
        flex-shrink: 0;
      }
      .sea-dt-chrome-group {
        display: inline-flex;
        align-items: center;
        gap: 2px;
        height: 22px;
        padding: 2px;
        background: rgba(6, 10, 17, 0.72);
        border: 1px solid #1e293b;
        border-radius: 6px;
        flex-shrink: 0;
      }
      .sea-dt-divider {
        width: 1px;
        height: 13px;
        background: rgba(148, 163, 184, 0.18);
        flex-shrink: 0;
      }
      .sea-dt-nav-bar {
        display: flex;
        align-items: center;
        justify-content: flex-start;
        gap: 0.35rem;
        min-height: 26px;
        padding: 0.15rem 0.45rem;
        background: #0a101d;
        border-top: 1px solid rgba(30, 41, 59, 0.72);
      }
      .sea-dt-tabs-scroll {
        display: flex;
        align-items: center;
        flex: 1 1 0%;
        min-width: 0;
        overflow-x: auto;
        scrollbar-width: none;
        -webkit-overflow-scrolling: touch;
      }
      .sea-dt-tabs-scroll::-webkit-scrollbar {
        display: none;
      }
      .sea-dt-segmented {
        display: inline-flex;
        align-items: center;
        gap: 1px;
        padding: 2px;
        background: #050911;
        border: 1px solid #1e293b;
        border-radius: 6px;
        flex-shrink: 0;
      }
      @container (max-width: 400px) {
        .sea-dt-header-top {
          padding: 0.14rem 0.35rem;
          gap: 0.25rem;
        }
        .sea-dt-nav-bar {
          padding: 0.14rem 0.35rem;
          gap: 0.25rem;
        }
        .sea-dt-divider {
          display: none;
        }
        .sea-dt-stat-item {
          padding: 0 0.24rem;
          font-size: 0.64rem;
          gap: 0.18rem;
        }
        .sea-dt-status-pill {
          height: 20px;
          padding: 0 0.32rem;
          gap: 0;
        }
        .sea-dt-status-pill .sea-dt-btn-label {
          position: absolute;
          width: 1px;
          height: 1px;
          padding: 0;
          margin: -1px;
          overflow: hidden;
          clip: rect(0, 0, 0, 0);
          white-space: nowrap;
          border: 0;
        }
        .sea-dt-tab-btn {
          height: 20px;
          padding: 0 0.38rem;
          font-size: 0.66rem;
        }
      }
      .sea-dt-btn {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        gap: 0.28rem;
        height: 22px;
        padding: 0 0.45rem;
        border-radius: 6px;
        border: 1px solid transparent;
        background: transparent;
        color: #94a3b8;
        font-family: inherit;
        font-size: 0.69rem;
        font-weight: 500;
        line-height: 1;
        white-space: nowrap;
        flex-shrink: 0;
        cursor: pointer;
        transition: background 0.14s cubic-bezier(0.16, 1, 0.3, 1), color 0.14s ease, border-color 0.14s ease, box-shadow 0.14s ease;
      }
      .sea-dt-btn:hover:not(:disabled) {
        background: #1e293b;
        color: #f8fafc;
      }
      .sea-dt-btn:focus-visible {
        outline: 2px solid #38bdf8;
        outline-offset: 1px;
      }
      .sea-dt-btn:disabled {
        opacity: 0.4;
        cursor: not-allowed;
      }
      .sea-dt-btn-sm {
        height: 22px;
        padding: 0 0.44rem;
        font-size: 0.69rem;
        border-radius: 5px;
      }
      .sea-dt-btn-icon {
        width: 24px;
        height: 24px;
        padding: 0;
      }
      .sea-dt-btn-chrome {
        width: 18px;
        height: 17px;
        padding: 0;
        border-radius: 4px;
        color: #94a3b8;
        background: transparent;
        border-color: transparent;
      }
      .sea-dt-btn-chrome:hover:not(:disabled) {
        background: #1e293b;
        color: #f8fafc;
      }
      .sea-dt-btn-secondary {
        background: rgba(15, 23, 42, 0.85);
        color: #cbd5e1;
        border-color: rgba(51, 65, 85, 0.75);
      }
      .sea-dt-btn-secondary:hover:not(:disabled) {
        background: #1e293b;
        border-color: #475569;
        color: #ffffff;
      }
      .sea-dt-btn-highlight-active {
        background: rgba(6, 182, 212, 0.14);
        color: #67e8f9;
        border-color: rgba(34, 211, 238, 0.45);
        box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.06), 0 0 10px rgba(34, 211, 238, 0.16);
        font-weight: 600;
      }
      .sea-dt-btn-highlight-active:hover:not(:disabled) {
        background: rgba(6, 182, 212, 0.24);
        color: #cffafe;
        border-color: #22d3ee;
      }
      .sea-dt-btn-primary {
        background: #0284c7;
        color: #ffffff;
        border-color: #0ea5e9;
        font-weight: 600;
      }
      .sea-dt-btn-primary:hover:not(:disabled) {
        background: #0369a1;
      }
      .sea-dt-btn-warning {
        background: rgba(245, 158, 11, 0.14);
        color: #fcd34d;
        border-color: rgba(251, 191, 36, 0.4);
        font-weight: 600;
      }
      .sea-dt-btn-warning:hover:not(:disabled) {
        background: rgba(245, 158, 11, 0.24);
        color: #fde68a;
      }
      .sea-dt-btn-danger:hover:not(:disabled) {
        background: rgba(239, 68, 68, 0.18);
        color: #fca5a5;
        border-color: rgba(239, 68, 68, 0.32);
      }
      .sea-dt-tab-btn {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        gap: 0.28rem;
        height: 22px;
        padding: 0 0.46rem;
        background: transparent;
        color: #94a3b8;
        border: 1px solid transparent;
        border-radius: 4px;
        font-family: inherit;
        font-size: 0.69rem;
        font-weight: 500;
        line-height: 1;
        white-space: nowrap;
        flex-shrink: 0;
        cursor: pointer;
        transition: background 0.14s cubic-bezier(0.16, 1, 0.3, 1), color 0.14s ease, border-color 0.14s ease;
      }
      .sea-dt-tab-btn:hover {
        background: rgba(30, 41, 59, 0.65);
        color: #f1f5f9;
      }
      .sea-dt-tab-btn.active {
        background: linear-gradient(180deg, rgba(14, 165, 233, 0.24) 0%, rgba(2, 132, 199, 0.16) 100%);
        color: #e0f2fe;
        border-color: rgba(56, 189, 248, 0.42);
        font-weight: 600;
        box-shadow: 0 1px 2px rgba(0, 0, 0, 0.35), inset 0 1px 0 rgba(255, 255, 255, 0.08);
      }
      .sea-dt-btn-group {
        display: inline-flex;
        align-items: center;
        gap: 0.35rem;
        flex-wrap: wrap;
      }
      .sea-dt-body {
        flex: 1;
        min-height: 0;
        overflow: hidden;
        display: flex;
        position: relative;
      }
      .sea-dt-toolbar {
        display: flex;
        align-items: center;
        justify-content: space-between;
        flex-wrap: nowrap;
        gap: 0.3rem;
        padding: 0.25rem 0.45rem;
        background: #090e17;
        border-bottom: 1px solid #1e293b;
        overflow-x: auto;
        scrollbar-width: none;
        cursor: default;
      }
      .sea-dt-toolbar::-webkit-scrollbar {
        display: none;
      }
      .sea-dt-input {
        height: 26px;
        background: #0f172a;
        color: #f8fafc;
        border: 1px solid #334155;
        border-radius: 6px;
        padding: 0 0.5rem;
        font-size: 0.72rem;
        outline: none;
        cursor: text;
        box-sizing: border-box;
      }
      .sea-dt-input:focus {
        border-color: #38bdf8;
      }
      .sea-dt-search-input {
        cursor: text;
      }
      .sea-dt-node-card {
        cursor: pointer;
        transition: transform 0.1s, border-color 0.1s, box-shadow 0.1s;
      }
      .sea-dt-node-card:hover {
        border-color: #38bdf8 !important;
        box-shadow: 0 0 10px rgba(56,189,248,0.3);
      }
      .sea-dt-node-card.selected {
        border-color: #06b6d4 !important;
        box-shadow: 0 0 14px rgba(6,182,212,0.45);
      }
      .sea-dt-pulse {
        animation: sea-dt-glow 1s ease-out;
      }
      @keyframes sea-dt-glow {
        0% { box-shadow: 0 0 16px rgba(56,189,248,0.8); }
        100% { box-shadow: none; }
      }
    `;

    if (existingStyle) {
      existingStyle.textContent = cssText;
      return;
    }

    const style = doc.createElement('style');
    style.id = 'sea-devtools-styles';
    style.textContent = cssText;
    doc.head.appendChild(style);
  };

  injectStyles();

  let renderedViewMode: 'closed' | 'open' | null = null;
  let renderedLocale: DevToolsLocale | null = null;
  let renderedMinimized: boolean | null = null;
  let renderedActiveTab:
    | 'graph'
    | 'mutations'
    | 'state'
    | 'timeline'
    | 'diagnostics'
    | null = null;

  const renderStatusPills = (
    statusGroup: HTMLElement,
    isMutHighlightActive: boolean,
    isPausedNow: boolean,
    msg: (typeof MESSAGES)[DevToolsLocale]
  ): void => {
    statusGroup.innerHTML = '';
    if (isMutHighlightActive) {
      const mutBadge = doc.createElement('span');
      mutBadge.className = 'sea-dt-status-pill sea-dt-status-live';
      mutBadge.title = msg.mutationActiveBadge;
      mutBadge.innerHTML = `<span class="sea-dt-stat-dot" style="background:#22d3ee" aria-hidden="true"></span><span class="sea-dt-btn-label">${msg.mutationActiveBadge}</span>`;
      statusGroup.appendChild(mutBadge);
    }
    if (isPausedNow) {
      const pausedTag = doc.createElement('span');
      pausedTag.className = 'sea-dt-status-pill sea-dt-status-paused';
      pausedTag.title = msg.pausedBadge;
      pausedTag.innerHTML = `<span class="sea-dt-stat-dot" style="background:#fbbf24" aria-hidden="true"></span><span class="sea-dt-btn-label">${msg.pausedBadge}</span>`;
      statusGroup.appendChild(pausedTag);
    }
  };

  const updateInspectorSidebar = (body: HTMLElement): void => {
    const existingAside = body.querySelector('aside');
    if (selectedNodeId == null) {
      if (existingAside) existingAside.remove();
      return;
    }

    const selected = controller.inspectNode(selectedNodeId);
    if (!selected) {
      if (existingAside) existingAside.remove();
      selectedNodeId = null;
      return;
    }

    // If active focus is inside the sidebar (e.g. typing a value), do not wipe it
    if (existingAside != null && existingAside.contains(doc.activeElement)) {
      return;
    }

    if (existingAside) {
      existingAside.remove();
    }
    renderNodeInspector(body, selected);
  };

  const updateGraphViewport = (
    viewport: HTMLElement,
    snapshot: DevToolsGraphSnapshot
  ): void => {
    const msg = MESSAGES[activeLocale];

    // Filter nodes
    const filteredNodes = snapshot.nodes.filter((n) => {
      if (filterKind !== 'all' && n.kind !== filterKind) return false;
      if (filterText && !n.name.toLowerCase().includes(filterText.toLowerCase()))
        return false;
      return true;
    });

    const filteredIds = new Set(filteredNodes.map((n) => n.id));
    const filteredEdges = snapshot.edges.filter(
      (e) => filteredIds.has(e.source) && filteredIds.has(e.target)
    );

    const layout = computeDagLayout(filteredNodes, filteredEdges, {
      nodeWidth: 160,
      nodeHeight: 70,
      rankSpacing: 70,
      nodeSpacing: 25,
      padding: 30,
    });

    let canvas = viewport.querySelector('.sea-dt-canvas') as HTMLElement | null;
    if (!canvas) {
      canvas = doc.createElement('div');
      canvas.className = 'sea-dt-canvas';
      canvas.style.position = 'relative';
      viewport.appendChild(canvas);
    }
    canvas.style.width = `${layout.width}px`;
    canvas.style.height = `${layout.height}px`;

    let svg = canvas.querySelector('svg') as SVGSVGElement | null;
    if (!svg) {
      svg = doc.createElementNS('http://www.w3.org/2000/svg', 'svg');
      svg.style.position = 'absolute';
      svg.style.top = '0';
      svg.style.left = '0';
      svg.style.pointerEvents = 'none';
      canvas.appendChild(svg);
    }
    svg.setAttribute('width', String(layout.width));
    svg.setAttribute('height', String(layout.height));

    const edgePaths: string[] = [
      '<defs>',
      '<marker id="sea-arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto"><path d="M 0 1 L 10 5 L 0 9 z" fill="#38bdf8" /></marker>',
      '<marker id="sea-arrow-active" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto"><path d="M 0 1 L 10 5 L 0 9 z" fill="#06b6d4" /></marker>',
      '</defs>',
    ];

    for (const e of layout.edges) {
      const isConnected =
        selectedNodeId === e.source || selectedNodeId === e.target;
      const stroke = isConnected ? '#06b6d4' : e.active ? '#38bdf8' : '#334155';
      const strokeWidth = isConnected ? '2.5' : '1.5';
      const dash = isConnected ? 'none' : '4,3';
      const marker = isConnected ? 'url(#sea-arrow-active)' : 'url(#sea-arrow)';
      edgePaths.push(
        `<path d="${e.path}" stroke="${stroke}" stroke-width="${strokeWidth}" fill="none" stroke-dasharray="${dash}" marker-end="${marker}" />`
      );
    }
    svg.innerHTML = edgePaths.join('');

    // Remove old node cards
    canvas.querySelectorAll('.sea-dt-node-card').forEach((el) => el.remove());

    // Nodes (batched in DocumentFragment)
    const nodesFrag = doc.createDocumentFragment();
    for (const node of layout.nodes) {
      const nodeEl = doc.createElement('div');
      nodeEl.className = `sea-dt-node-card ${selectedNodeId === node.id ? 'selected' : ''}`;
      nodeEl.style.position = 'absolute';
      nodeEl.style.left = `${node.layout.x}px`;
      nodeEl.style.top = `${node.layout.y}px`;
      nodeEl.style.width = `${node.layout.width}px`;
      nodeEl.style.height = `${node.layout.height}px`;
      nodeEl.style.background = '#0f172a';
      nodeEl.style.border = '1px solid #1e293b';
      nodeEl.style.borderRadius = '8px';
      nodeEl.style.padding = '0.5rem';
      nodeEl.style.display = 'flex';
      nodeEl.style.flexDirection = 'column';
      nodeEl.style.justifyContent = 'space-between';

      const kindColor =
        node.kind === 'signal'
          ? '#4ade80'
          : node.kind === 'computed'
            ? '#60a5fa'
            : '#f472b6';
      const stateDot =
        node.state === 'dirty'
          ? '#f59e0b'
          : node.state === 'check'
            ? '#38bdf8'
            : '#22c55e';

      const safeName = escapeHtml(node.name);
      const safeVal = escapeHtml(node.formattedValue);

      nodeEl.innerHTML = `
        <div style="display:flex;align-items:center;justify-content:space-between;gap:0.35rem">
          <span style="font-weight:600;color:#f8fafc;font-size:0.775rem;overflow:hidden;text-overflow:ellipsis;white-space:nowrap" title="${safeName}">
            ${safeName}
          </span>
          <span style="width:7px;height:7px;border-radius:9999px;background:${stateDot}" title="${escapeHtml(msg.nodeStateTitle(node.state))}"></span>
        </div>
        <div style="display:flex;align-items:center;justify-content:space-between;gap:0.25rem">
          <span style="font-size:0.675rem;color:${kindColor};font-weight:700;text-transform:uppercase">
            ${node.kind}
          </span>
          <span style="font-family:ui-monospace,monospace;font-size:0.7rem;color:#cbd5e1;background:#1e293b;padding:0.1rem 0.35rem;border-radius:4px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:85px" title="${safeVal}">
            ${safeVal}
          </span>
        </div>
      `;

      nodeEl.onclick = () => {
        selectedNodeId = selectedNodeId === node.id ? null : node.id;
        updateGraphViewport(viewport, controller.getSnapshot());
        const bodyEl = viewport.closest('.sea-dt-body') as HTMLElement | null;
        if (bodyEl) {
          updateInspectorSidebar(bodyEl);
        }
      };

      nodesFrag.appendChild(nodeEl);
    }

    canvas.appendChild(nodesFrag);
  };

  const renderGraphTab = (
    body: HTMLElement,
    snapshot: DevToolsGraphSnapshot,
    isFullMount = true
  ): void => {
    const msg = MESSAGES[activeLocale];
    let mainCol = body.querySelector('.sea-dt-graph-main-col') as HTMLElement | null;

    if (isFullMount || !mainCol) {
      body.innerHTML = '';
      mainCol = doc.createElement('div');
      mainCol.className = 'sea-dt-graph-main-col';
      mainCol.style.flex = '1';
      mainCol.style.display = 'flex';
      mainCol.style.flexDirection = 'column';
      mainCol.style.overflow = 'hidden';

      // Toolbar
      const toolbar = doc.createElement('div');
      toolbar.className = 'sea-dt-toolbar';

      const searchInput = doc.createElement('input');
      searchInput.type = 'text';
      searchInput.className = 'sea-dt-input sea-dt-search-input';
      searchInput.style.flex = '1';
      searchInput.style.minWidth = '72px';
      searchInput.placeholder = msg.filterPlaceholder;
      searchInput.value = filterText;
      searchInput.oninput = (e) => {
        filterText = (e.target as HTMLInputElement).value;
        const vp = mainCol?.querySelector('.sea-dt-graph-viewport') as HTMLElement | null;
        if (vp) {
          updateGraphViewport(vp, controller.getSnapshot());
        }
      };
      toolbar.appendChild(searchInput);

      const filterGroup = doc.createElement('div');
      filterGroup.className = 'sea-dt-segmented';

      const filterBtns: Array<{ id: typeof filterKind; label: string }> = [
        { id: 'all', label: msg.filterAll },
        { id: 'signal', label: msg.filterSignals },
        { id: 'computed', label: msg.filterComputeds },
        { id: 'effect', label: msg.filterEffects },
      ];

      for (const fb of filterBtns) {
        const b = doc.createElement('button');
        b.type = 'button';
        b.setAttribute('data-filter-kind', fb.id);
        b.className = `sea-dt-tab-btn ${filterKind === fb.id ? 'active' : ''}`;
        b.textContent = fb.label;
        b.onclick = () => {
          filterKind = fb.id;
          filterGroup.querySelectorAll('.sea-dt-tab-btn').forEach((btn) => {
            btn.classList.toggle('active', btn.getAttribute('data-filter-kind') === filterKind);
          });
          const vp = mainCol?.querySelector('.sea-dt-graph-viewport') as HTMLElement | null;
          if (vp) {
            updateGraphViewport(vp, controller.getSnapshot());
          }
        };
        filterGroup.appendChild(b);
      }

      toolbar.appendChild(filterGroup);
      mainCol.appendChild(toolbar);

      // Viewport
      const viewport = doc.createElement('div');
      viewport.className = 'sea-dt-graph-viewport';
      viewport.style.flex = '1';
      viewport.style.overflow = 'auto';
      viewport.style.position = 'relative';
      viewport.style.background = '#060a11';

      mainCol.appendChild(viewport);
      body.appendChild(mainCol);

      updateGraphViewport(viewport, snapshot);
      updateInspectorSidebar(body);
    } else {
      // In-place update: search input and toolbar are completely preserved
      const searchInput = mainCol.querySelector('.sea-dt-search-input') as HTMLInputElement | null;
      if (searchInput && doc.activeElement !== searchInput && searchInput.value !== filterText) {
        searchInput.value = filterText;
      }

      mainCol.querySelectorAll('[data-filter-kind]').forEach((btn) => {
        btn.classList.toggle('active', btn.getAttribute('data-filter-kind') === filterKind);
      });

      const viewport = mainCol.querySelector('.sea-dt-graph-viewport') as HTMLElement | null;
      if (viewport) {
        updateGraphViewport(viewport, snapshot);
      }
      updateInspectorSidebar(body);
    }
  };

  const renderUi = (): void => {
    if (isDestroyed || isRendering) return;
    cancelScheduledRender();
    isRendering = true;
    try {
      const snapshot = controller.getSnapshot();
      const msg = MESSAGES[activeLocale];

      if (!isOpen) {
        if (renderedViewMode !== 'closed' || renderedLocale !== activeLocale) {
          wrapper.innerHTML = '';
          const btn = doc.createElement('button');
          btn.type = 'button';
          btn.className = isFloating
            ? 'sea-dt-floating-btn'
            : 'sea-dt-floating-btn sea-dt-embedded-launcher';
          btn.setAttribute('aria-label', msg.openAria);
          btn.title = msg.openTitle;
          btn.innerHTML = `
            <span style="display:inline-flex">${SEA_BRAND_LOGO(24)}</span>
            <span class="sea-dt-badge">${snapshot.stats.totalNodes}</span>
          `;
          btn.onclick = () => {
            isOpen = true;
            isMinimized = false;
            renderUi();
          };

          if (isFloating) {
            wrapper.appendChild(btn);
          } else {
            const hiddenBar = doc.createElement('div');
            hiddenBar.className = 'sea-dt-embedded-hidden-state';
            const info = doc.createElement('span');
            info.style.display = 'inline-flex';
            info.style.alignItems = 'center';
            info.style.gap = '0.45rem';
            info.innerHTML = `${SEA_BRAND_LOGO(18)}<span>${msg.hiddenStatus}</span>`;
            hiddenBar.appendChild(info);
            hiddenBar.appendChild(btn);
            wrapper.appendChild(hiddenBar);
          }

          renderedViewMode = 'closed';
          renderedLocale = activeLocale;
          renderedMinimized = null;
          renderedActiveTab = null;
        } else {
          const badge = wrapper.querySelector('.sea-dt-badge');
          if (badge) badge.textContent = String(snapshot.stats.totalNodes);
        }

        if (wrapper.parentNode !== container) {
          container.innerHTML = '';
          container.appendChild(wrapper);
        }
        return;
      }

      const isMutHighlightActive = mutationHighlighter.isEnabled();
      const shouldRebuildPanel =
        renderedViewMode !== 'open' ||
        renderedLocale !== activeLocale ||
        renderedMinimized !== isMinimized ||
        !wrapper.querySelector('.sea-dt-panel');

      if (shouldRebuildPanel) {
        wrapper.innerHTML = '';

        const panel = doc.createElement('div');
        panel.className = [
          'sea-dt-panel',
          !isFloating ? 'sea-dt-embedded' : '',
          isMinimized ? 'sea-dt-minimized' : '',
        ]
          .filter(Boolean)
          .join(' ');

        // Header
        const header = doc.createElement('header');
        header.className = 'sea-dt-header';

        const headerTop = doc.createElement('div');
        headerTop.className = 'sea-dt-header-top';

        const statGroup = doc.createElement('div');
        statGroup.className = 'sea-dt-stat-group';
        statGroup.innerHTML = `
          <span class="sea-dt-stat-item" title="${msg.signalsTitle(snapshot.stats.totalSignals)}">
            <span class="sea-dt-stat-dot" style="background:#4ade80" aria-hidden="true"></span>
            <span data-stat="signals">${snapshot.stats.totalSignals}</span>
          </span>
          <span class="sea-dt-stat-sep" aria-hidden="true"></span>
          <span class="sea-dt-stat-item" title="${msg.computedsTitle(snapshot.stats.totalComputeds)}">
            <span class="sea-dt-stat-diamond" style="background:#60a5fa" aria-hidden="true"></span>
            <span data-stat="computeds">${snapshot.stats.totalComputeds}</span>
          </span>
          <span class="sea-dt-stat-sep" aria-hidden="true"></span>
          <span class="sea-dt-stat-item" title="${msg.effectsTitle(snapshot.stats.totalEffects)}">
            <span class="sea-dt-stat-square" style="background:#f472b6" aria-hidden="true"></span>
            <span data-stat="effects">${snapshot.stats.totalEffects}</span>
          </span>
        `;

        const headerLeft = doc.createElement('div');
        headerLeft.className = 'sea-dt-header-brand';
        headerLeft.innerHTML = `
          <div class="sea-dt-brand-title" title="Sea DevTools">
            <span style="display:inline-flex">${SEA_BRAND_LOGO(18)}</span>
          </div>
        `;

        if (isMinimized) {
          const brandDivider = doc.createElement('span');
          brandDivider.className = 'sea-dt-brand-divider';
          brandDivider.setAttribute('aria-hidden', 'true');
          headerLeft.appendChild(brandDivider);
          headerLeft.appendChild(statGroup);
        }

        const statusGroup = doc.createElement('div');
        statusGroup.className = 'sea-dt-status-group';
        renderStatusPills(statusGroup, isMutHighlightActive, isPaused, msg);
        headerLeft.appendChild(statusGroup);

        const headerRight = doc.createElement('div');
        headerRight.className = 'sea-dt-window-controls';

        const actionGroup = doc.createElement('div');
        actionGroup.className = 'sea-dt-action-group';

        const highlightBtn = doc.createElement('button');
        highlightBtn.type = 'button';
        highlightBtn.className = `sea-dt-btn ${isMutHighlightActive ? 'sea-dt-btn-highlight-active' : 'sea-dt-btn-secondary'}`;
        highlightBtn.setAttribute('data-devtools-action', 'toggle-mutation-highlight');
        highlightBtn.title = isMutHighlightActive
          ? msg.mutationHighlightActiveTitle
          : msg.mutationHighlightInactiveTitle;
        highlightBtn.innerHTML = `${ICONS.scan}<span class="sea-dt-btn-label">${msg.mutationHighlightLabel}</span>`;
        highlightBtn.onclick = () => {
          mutationHighlighter.toggle();
          renderUi();
        };

        const pauseBtn = doc.createElement('button');
        pauseBtn.type = 'button';
        pauseBtn.className = `sea-dt-btn ${isPaused ? 'sea-dt-btn-warning' : 'sea-dt-btn-secondary'}`;
        pauseBtn.setAttribute('data-devtools-action', 'pause');
        pauseBtn.title = isPaused ? msg.resumeTitle : msg.pauseTitle;
        pauseBtn.innerHTML = `${isPaused ? ICONS.play : ICONS.pause}<span class="sea-dt-btn-label">${isPaused ? msg.resumeLabel : msg.pauseLabel}</span>`;
        pauseBtn.onclick = () => {
          isPaused = !isPaused;
          renderUi();
        };

        actionGroup.appendChild(highlightBtn);
        actionGroup.appendChild(pauseBtn);

        const divider = doc.createElement('span');
        divider.className = 'sea-dt-divider';
        divider.setAttribute('aria-hidden', 'true');

        const chromeGroup = doc.createElement('div');
        chromeGroup.className = 'sea-dt-chrome-group';

        const minimizeBtn = doc.createElement('button');
        minimizeBtn.type = 'button';
        minimizeBtn.className = 'sea-dt-btn sea-dt-btn-chrome';
        minimizeBtn.setAttribute('data-devtools-action', isMinimized ? 'restore' : 'minimize');
        minimizeBtn.setAttribute(
          'aria-label',
          isMinimized ? msg.restoreAria : msg.minimizeAria
        );
        minimizeBtn.title = isMinimized ? msg.restoreTitle : msg.minimizeTitle;
        minimizeBtn.innerHTML = isMinimized ? ICONS.restore : ICONS.minimize;
        minimizeBtn.onclick = () => {
          isMinimized = !isMinimized;
          renderUi();
        };

        const hideBtn = doc.createElement('button');
        hideBtn.type = 'button';
        hideBtn.className = 'sea-dt-btn sea-dt-btn-chrome sea-dt-btn-danger';
        hideBtn.setAttribute('data-devtools-action', 'hide');
        hideBtn.setAttribute('aria-label', msg.hideAria);
        hideBtn.title = msg.hideTitle;
        hideBtn.innerHTML = ICONS.hide;
        hideBtn.onclick = () => {
          isOpen = false;
          isMinimized = false;
          renderUi();
        };

        chromeGroup.appendChild(minimizeBtn);
        chromeGroup.appendChild(hideBtn);

        headerRight.appendChild(actionGroup);
        headerRight.appendChild(divider);
        headerRight.appendChild(chromeGroup);

        headerTop.appendChild(headerLeft);
        headerTop.appendChild(headerRight);
        header.appendChild(headerTop);

        if (!isMinimized) {
          const navBar = doc.createElement('div');
          navBar.className = 'sea-dt-nav-bar';
          navBar.appendChild(statGroup);

          const tabsScroll = doc.createElement('div');
          tabsScroll.className = 'sea-dt-tabs-scroll';

          const tabsNav = doc.createElement('nav');
          tabsNav.className = 'sea-dt-segmented';
          tabsNav.setAttribute('aria-label', msg.navAriaLabel);

          const tabs: Array<{ id: typeof activeTab; label: string; icon: string }> = [
            { id: 'graph', label: msg.tabGraph, icon: ICONS.graph },
            { id: 'mutations', label: msg.tabMutations, icon: ICONS.scan },
            { id: 'state', label: msg.tabState, icon: ICONS.state },
            { id: 'timeline', label: msg.tabTimeline, icon: ICONS.timeline },
            { id: 'diagnostics', label: msg.tabDiagnostics, icon: ICONS.diagnostics },
          ];

          for (const t of tabs) {
            const tabBtn = doc.createElement('button');
            tabBtn.type = 'button';
            tabBtn.setAttribute('data-tab-id', t.id);
            tabBtn.className = `sea-dt-tab-btn ${activeTab === t.id ? 'active' : ''}`;
            tabBtn.innerHTML = `${t.icon}<span>${t.label}</span>`;
            tabBtn.onclick = () => {
              activeTab = t.id;
              renderUi();
            };
            tabsNav.appendChild(tabBtn);
          }

          tabsScroll.appendChild(tabsNav);
          navBar.appendChild(tabsScroll);
          header.appendChild(navBar);
        }

        panel.appendChild(header);

        if (!isMinimized) {
          const body = doc.createElement('div');
          body.className = 'sea-dt-body';
          panel.appendChild(body);
        }

        wrapper.appendChild(panel);

        renderedViewMode = 'open';
        renderedLocale = activeLocale;
        renderedMinimized = isMinimized;
        renderedActiveTab = null;
      } else {
        // In-place update of header stats and controls
        wrapper.querySelectorAll('[data-stat="signals"]').forEach((el) => {
          el.textContent = String(snapshot.stats.totalSignals);
        });
        wrapper.querySelectorAll('[data-stat="computeds"]').forEach((el) => {
          el.textContent = String(snapshot.stats.totalComputeds);
        });
        wrapper.querySelectorAll('[data-stat="effects"]').forEach((el) => {
          el.textContent = String(snapshot.stats.totalEffects);
        });

        const statusGroup = wrapper.querySelector('.sea-dt-status-group') as HTMLElement | null;
        if (statusGroup) {
          renderStatusPills(statusGroup, isMutHighlightActive, isPaused, msg);
        }

        const highlightBtn = wrapper.querySelector('[data-devtools-action="toggle-mutation-highlight"]') as HTMLButtonElement | null;
        if (highlightBtn) {
          highlightBtn.className = `sea-dt-btn ${isMutHighlightActive ? 'sea-dt-btn-highlight-active' : 'sea-dt-btn-secondary'}`;
          highlightBtn.title = isMutHighlightActive
            ? msg.mutationHighlightActiveTitle
            : msg.mutationHighlightInactiveTitle;
        }

        const pauseBtn = wrapper.querySelector('[data-devtools-action="pause"]') as HTMLButtonElement | null;
        if (pauseBtn) {
          pauseBtn.className = `sea-dt-btn ${isPaused ? 'sea-dt-btn-warning' : 'sea-dt-btn-secondary'}`;
          pauseBtn.title = isPaused ? msg.resumeTitle : msg.pauseTitle;
          pauseBtn.innerHTML = `${isPaused ? ICONS.play : ICONS.pause}<span class="sea-dt-btn-label">${isPaused ? msg.resumeLabel : msg.pauseLabel}</span>`;
        }

        wrapper.querySelectorAll('.sea-dt-tab-btn[data-tab-id]').forEach((btn) => {
          btn.classList.toggle('active', btn.getAttribute('data-tab-id') === activeTab);
        });
      }

      if (wrapper.parentNode !== container) {
        container.innerHTML = '';
        container.appendChild(wrapper);
      }

      // If not minimized, update body
      if (!isMinimized) {
        const body = wrapper.querySelector('.sea-dt-body') as HTMLElement | null;
        if (body) {
          const tabChanged = renderedActiveTab !== activeTab;
          if (tabChanged) {
            body.innerHTML = '';
            renderedActiveTab = activeTab;
            if (activeTab === 'graph') {
              renderGraphTab(body, snapshot, true);
            } else if (activeTab === 'mutations') {
              renderMutationsTab(body);
            } else if (activeTab === 'state') {
              renderStateTab(body, snapshot);
            } else if (activeTab === 'timeline') {
              renderTimelineTab(body);
            } else if (activeTab === 'diagnostics') {
              renderDiagnosticsTab(body, snapshot);
            }
          } else {
            // Same tab, in-place update
            if (activeTab === 'graph') {
              renderGraphTab(body, snapshot, false);
            } else if (activeTab === 'mutations') {
              renderMutationsTab(body);
            } else if (activeTab === 'state') {
              renderStateTab(body, snapshot);
            } else if (activeTab === 'timeline') {
              renderTimelineTab(body);
            } else if (activeTab === 'diagnostics') {
              renderDiagnosticsTab(body, snapshot);
            }
          }
        }
      }
    } finally {
      isRendering = false;
    }
  };

  const renderNodeInspector = (
    body: HTMLElement,
    node: DevToolsGraphNode
  ): void => {
    const msg = MESSAGES[activeLocale];
    const sidebar = doc.createElement('aside');
    sidebar.style.width = '290px';
    sidebar.style.background = '#090e17';
    sidebar.style.borderLeft = '1px solid #1e293b';
    sidebar.style.display = 'flex';
    sidebar.style.flexDirection = 'column';
    sidebar.style.padding = '0.85rem';
    sidebar.style.overflow = 'auto';

    const header = doc.createElement('div');
    header.style.display = 'flex';
    header.style.alignItems = 'center';
    header.style.justifyContent = 'space-between';
    header.style.marginBottom = '0.75rem';
    header.innerHTML = `
      <div style="font-weight:700;color:#f8fafc;font-size:0.875rem">${msg.inspectTitle}</div>
      <button type="button" class="sea-dt-btn sea-dt-btn-secondary sea-dt-btn-icon" aria-label="${msg.closeInspectLabel}" title="${msg.closeInspectLabel}">${ICONS.hide}</button>
    `;
    (header.querySelector('button') as HTMLButtonElement).onclick = () => {
      selectedNodeId = null;
      renderUi();
    };
    sidebar.appendChild(header);

    const details = doc.createElement('div');
    details.style.display = 'flex';
    details.style.flexDirection = 'column';
    details.style.gap = '0.65rem';

    details.innerHTML = `
      <div>
        <div style="color:#94a3b8;font-size:0.7rem;text-transform:uppercase">${msg.nameAndId}</div>
        <div style="font-weight:600;color:#f8fafc;font-family:ui-monospace,monospace">#${node.id} — ${escapeHtml(node.name)}</div>
      </div>
      <div>
        <div style="color:#94a3b8;font-size:0.7rem;text-transform:uppercase">${msg.typeAndState}</div>
        <div style="display:flex;gap:0.35rem;margin-top:0.2rem">
          <span class="sea-dt-badge">${node.kind}</span>
          <span class="sea-dt-badge" style="color:#22c55e;border-color:rgba(34,197,94,0.3)">${node.state.toUpperCase()}</span>
          <span class="sea-dt-badge">v${node.version}</span>
        </div>
      </div>
      <div>
        <div style="color:#94a3b8;font-size:0.7rem;text-transform:uppercase">${msg.currentValue}</div>
        <pre style="background:#0f172a;padding:0.45rem;border-radius:6px;border:1px solid #1e293b;font-family:ui-monospace,monospace;font-size:0.75rem;color:#38bdf8;overflow:auto;margin-top:0.2rem;max-height:120px">${escapeHtml(node.formattedValue)}</pre>
      </div>
    `;

    // Live Edit Widget for writable signals
    if (node.kind === 'signal') {
      const editBox = doc.createElement('div');
      editBox.style.marginTop = '0.4rem';
      editBox.innerHTML = `
        <div style="color:#94a3b8;font-size:0.7rem;text-transform:uppercase;margin-bottom:0.25rem">${msg.liveEditLabel}</div>
      `;

      const inputGroup = doc.createElement('div');
      inputGroup.style.display = 'flex';
      inputGroup.style.alignItems = 'center';
      inputGroup.style.gap = '0.35rem';

      const editInput = doc.createElement('input');
      editInput.type = 'text';
      editInput.className = 'sea-dt-input';
      editInput.style.flex = '1';
      editInput.style.minWidth = '0';
      editInput.value =
        typeof node.value === 'object'
          ? JSON.stringify(node.value)
          : String(node.value ?? '');

      const applyBtn = doc.createElement('button');
      applyBtn.type = 'button';
      applyBtn.className = 'sea-dt-btn sea-dt-btn-primary';
      applyBtn.style.height = '30px';
      applyBtn.textContent = msg.saveBtn;
      applyBtn.onclick = () => {
        let val: unknown = editInput.value;
        try {
          val = JSON.parse(editInput.value);
        } catch {
          val = editInput.value;
        }
        controller.mutateSignal(node.id, val);
        renderUi();
      };

      inputGroup.appendChild(editInput);
      inputGroup.appendChild(applyBtn);
      editBox.appendChild(inputGroup);
      details.appendChild(editBox);
    }

    // Dependencies & Subscribers
    const relBox = doc.createElement('div');
    relBox.innerHTML = `
      <div style="color:#94a3b8;font-size:0.7rem;text-transform:uppercase;margin-top:0.35rem">${msg.dependenciesHeading(node.dependencies.length)}</div>
      <div style="color:#cbd5e1;font-size:0.75rem;margin-top:0.2rem">
        ${
          node.dependencies.length === 0
            ? `<span style="color:#64748b">${msg.noDependencies}</span>`
            : node.dependencies
                .map((id) => `<span class="sea-dt-badge">#${id}</span>`)
                .join(' ')
        }
      </div>
      <div style="color:#94a3b8;font-size:0.7rem;text-transform:uppercase;margin-top:0.65rem">${msg.subscribersHeading(node.subscribers.length)}</div>
      <div style="color:#cbd5e1;font-size:0.75rem;margin-top:0.2rem">
        ${
          node.subscribers.length === 0
            ? `<span style="color:#64748b">${msg.noSubscribers}</span>`
            : node.subscribers
                .map((id) => `<span class="sea-dt-badge">#${id}</span>`)
                .join(' ')
        }
      </div>
    `;
    details.appendChild(relBox);

    sidebar.appendChild(details);
    body.appendChild(sidebar);
  };

  const renderStateTab = (
    body: HTMLElement,
    snapshot: DevToolsGraphSnapshot
  ): void => {
    const msg = MESSAGES[activeLocale];
    const col = doc.createElement('div');
    col.style.flex = '1';
    col.style.display = 'flex';
    col.style.flexDirection = 'column';
    col.style.padding = '0.75rem';
    col.style.overflow = 'auto';

    const header = doc.createElement('div');
    header.style.display = 'flex';
    header.style.justifyContent = 'space-between';
    header.style.alignItems = 'center';
    header.style.flexWrap = 'wrap';
    header.style.gap = '0.5rem';
    header.style.marginBottom = '0.75rem';

    header.innerHTML = `
      <div style="font-weight:700;font-size:0.875rem">${msg.stateTableTitle}</div>
    `;

    const snapActions = doc.createElement('div');
    snapActions.className = 'sea-dt-btn-group';

    const snapBtn = doc.createElement('button');
    snapBtn.type = 'button';
    snapBtn.className = 'sea-dt-btn sea-dt-btn-secondary';
    snapBtn.innerHTML = `${ICONS.camera}<span>${msg.saveSnapshot}</span>`;
    snapBtn.onclick = () => {
      stateSnapshot = {};
      for (const n of snapshot.nodes) {
        if (n.kind === 'signal') stateSnapshot[n.id] = n.value;
      }
      renderUi();
    };

    const restoreBtn = doc.createElement('button');
    restoreBtn.type = 'button';
    restoreBtn.className = 'sea-dt-btn sea-dt-btn-secondary';
    restoreBtn.innerHTML = `${ICONS.undo}<span>${msg.restoreSnapshot}</span>`;
    restoreBtn.disabled = !stateSnapshot;
    restoreBtn.onclick = () => {
      if (!stateSnapshot) return;
      for (const [idStr, val] of Object.entries(stateSnapshot)) {
        controller.mutateSignal(Number(idStr), val);
      }
      renderUi();
    };

    snapActions.appendChild(snapBtn);
    snapActions.appendChild(restoreBtn);
    header.appendChild(snapActions);
    col.appendChild(header);

    // Table
    const table = doc.createElement('table');
    table.style.width = '100%';
    table.style.borderCollapse = 'collapse';
    table.style.fontSize = '0.775rem';

    table.innerHTML = `
      <thead>
        <tr style="border-bottom:1px solid #1e293b;color:#94a3b8;text-align:left">
          <th style="padding:0.45rem 0.5rem">${msg.colIdName}</th>
          <th style="padding:0.45rem 0.5rem">${msg.colType}</th>
          <th style="padding:0.45rem 0.5rem">${msg.colValue}</th>
          <th style="padding:0.45rem 0.5rem">${msg.colVersion}</th>
          <th style="padding:0.45rem 0.5rem;text-align:right">${msg.colAction}</th>
        </tr>
      </thead>
      <tbody></tbody>
    `;

    const tbody = table.querySelector('tbody')!;
    for (const node of snapshot.nodes) {
      const tr = doc.createElement('tr');
      tr.style.borderBottom = '1px solid #1e293b';

      const tdName = doc.createElement('td');
      tdName.style.padding = '0.45rem 0.5rem';
      tdName.innerHTML = `<strong style="color:#f8fafc">#${node.id}</strong> ${escapeHtml(node.name)}`;

      const tdKind = doc.createElement('td');
      tdKind.style.padding = '0.45rem 0.5rem';
      tdKind.innerHTML = `<span class="sea-dt-badge">${node.kind}</span>`;

      const tdVal = doc.createElement('td');
      tdVal.style.padding = '0.45rem 0.5rem';
      tdVal.style.fontFamily = 'ui-monospace,monospace';
      tdVal.style.color = '#38bdf8';
      tdVal.textContent = node.formattedValue;

      const tdVer = doc.createElement('td');
      tdVer.style.padding = '0.45rem 0.5rem';
      tdVer.style.fontVariantNumeric = 'tabular-nums';
      tdVer.textContent = `v${node.version}`;

      const tdAction = doc.createElement('td');
      tdAction.style.padding = '0.45rem 0.5rem';
      tdAction.style.textAlign = 'right';

      if (node.kind === 'signal') {
        if (typeof node.value === 'boolean') {
          const toggleBtn = doc.createElement('button');
          toggleBtn.type = 'button';
          toggleBtn.className = 'sea-dt-btn sea-dt-btn-secondary sea-dt-btn-sm';
          toggleBtn.textContent = msg.toggleBtn;
          toggleBtn.onclick = () => {
            controller.mutateSignal(node.id, !node.value);
            renderUi();
          };
          tdAction.appendChild(toggleBtn);
        } else if (typeof node.value === 'number') {
          const incBtn = doc.createElement('button');
          incBtn.type = 'button';
          incBtn.className = 'sea-dt-btn sea-dt-btn-secondary sea-dt-btn-sm';
          incBtn.textContent = '+1';
          incBtn.onclick = () => {
            controller.mutateSignal(node.id, (node.value as number) + 1);
            renderUi();
          };
          tdAction.appendChild(incBtn);
        }
      }

      tr.appendChild(tdName);
      tr.appendChild(tdKind);
      tr.appendChild(tdVal);
      tr.appendChild(tdVer);
      tr.appendChild(tdAction);
      tbody.appendChild(tr);
    }

    col.appendChild(table);
    body.appendChild(col);
  };

  const renderTimelineTab = (body: HTMLElement): void => {
    const msg = MESSAGES[activeLocale];
    const col = doc.createElement('div');
    col.style.flex = '1';
    col.style.display = 'flex';
    col.style.flexDirection = 'column';
    col.style.padding = '0.75rem';
    col.style.overflow = 'auto';

    const events = controller.getEvents(80);

    const header = doc.createElement('div');
    header.style.display = 'flex';
    header.style.justifyContent = 'space-between';
    header.style.alignItems = 'center';
    header.style.gap = '0.5rem';
    header.style.marginBottom = '0.75rem';
    header.innerHTML = `
      <div style="font-weight:700;font-size:0.875rem">${msg.timelineHeading(events.length)}</div>
    `;

    const clearBtn = doc.createElement('button');
    clearBtn.type = 'button';
    clearBtn.className = 'sea-dt-btn sea-dt-btn-secondary';
    clearBtn.disabled = events.length === 0;
    clearBtn.innerHTML = `${ICONS.trash}<span>${msg.clearBtn}</span>`;
    clearBtn.onclick = () => {
      controller.clearEvents();
      renderUi();
    };

    header.appendChild(clearBtn);
    col.appendChild(header);

    const list = doc.createElement('div');
    list.style.display = 'flex';
    list.style.flexDirection = 'column';
    list.style.gap = '0.35rem';

    for (let i = events.length - 1; i >= 0; i--) {
      const ev = events[i]!;
      const row = doc.createElement('div');
      row.style.display = 'flex';
      row.style.alignItems = 'center';
      row.style.justifyContent = 'space-between';
      row.style.padding = '0.4rem 0.65rem';
      row.style.background = '#0f172a';
      row.style.border = '1px solid #1e293b';
      row.style.borderRadius = '6px';
      row.style.fontSize = '0.75rem';

      const typeColor = ev.type.startsWith('signal')
        ? '#4ade80'
        : ev.type.startsWith('computed')
          ? '#60a5fa'
          : '#f472b6';

      row.innerHTML = `
        <div style="display:flex;align-items:center;gap:0.45rem;min-width:0;flex-wrap:wrap">
          <span style="font-size:0.675rem;font-weight:700;color:${typeColor}">${ev.type}</span>
          ${ev.nodeName ? `<span style="color:#f8fafc;font-weight:600">${escapeHtml(ev.nodeName)}</span>` : ''}
          ${ev.info ? `<span style="color:#94a3b8">${escapeHtml(ev.info)}</span>` : ''}
          ${
            ev.oldValue !== undefined || ev.newValue !== undefined
              ? `<span style="font-family:ui-monospace,monospace;color:#cbd5e1">${formatEventValue(ev.oldValue)} ➔ <strong style="color:#38bdf8">${formatEventValue(ev.newValue)}</strong></span>`
              : ''
          }
        </div>
        <div style="color:#64748b;font-size:0.7rem;white-space:nowrap">
          ${ev.durationMs ? `${ev.durationMs.toFixed(2)}ms · ` : ''}${new Date(ev.timestamp).toLocaleTimeString()}
        </div>
      `;
      list.appendChild(row);
    }

    col.appendChild(list);
    body.appendChild(col);
  };

  const renderDiagnosticsTab = (
    body: HTMLElement,
    snapshot: DevToolsGraphSnapshot
  ): void => {
    const msg = MESSAGES[activeLocale];
    const col = doc.createElement('div');
    col.style.flex = '1';
    col.style.padding = '1rem';
    col.style.overflow = 'auto';

    col.innerHTML = `
      <div style="font-weight:700;font-size:0.95rem;color:#f8fafc;margin-bottom:0.85rem">${msg.diagnosticsHeading}</div>
      <div style="display:grid;grid-template-columns:repeat(auto-fit, minmax(200px, 1fr));gap:0.75rem;margin-bottom:1.25rem">
        <div style="background:#0f172a;border:1px solid #1e293b;padding:0.85rem;border-radius:8px">
          <div style="color:#94a3b8;font-size:0.7rem;text-transform:uppercase">${msg.cycleSafetyLabel}</div>
          <div style="font-size:1.05rem;font-weight:700;color:${snapshot.stats.isAcyclic ? '#22c55e' : '#ef4444'};margin-top:0.25rem">
            ${snapshot.stats.isAcyclic ? msg.acyclicStatus : msg.cycleDetectedStatus}
          </div>
        </div>
        <div style="background:#0f172a;border:1px solid #1e293b;padding:0.85rem;border-radius:8px">
          <div style="color:#94a3b8;font-size:0.7rem;text-transform:uppercase">${msg.totalMutationsLabel}</div>
          <div style="font-size:1.05rem;font-weight:700;color:#38bdf8;margin-top:0.25rem">
            ${msg.mutationsCount(snapshot.stats.mutationCount)}
          </div>
        </div>
        <div style="background:#0f172a;border:1px solid #1e293b;padding:0.85rem;border-radius:8px">
          <div style="color:#94a3b8;font-size:0.7rem;text-transform:uppercase">${msg.cleanDirtyLabel}</div>
          <div style="font-size:1.05rem;font-weight:700;color:#f8fafc;margin-top:0.25rem">
            ${msg.cleanDirtyValue(snapshot.stats.cleanCount, snapshot.stats.dirtyCount)}
          </div>
        </div>
      </div>
      <div style="background:#0f172a;border:1px solid #1e293b;padding:0.9rem 1rem;border-radius:8px">
        <div style="font-weight:600;color:#f8fafc;margin-bottom:0.35rem">${msg.summaryHeading}</div>
        <p style="color:#94a3b8;line-height:1.5;margin:0;font-size:0.78rem">
          ${msg.summaryBody}
        </p>
      </div>
    `;

    body.appendChild(col);
  };

  const renderMutationsTab = (body: HTMLElement): void => {
    const msg = MESSAGES[activeLocale];
    const stats = mutationHighlighter.getStats();
    const records = mutationHighlighter.getRecords(80);
    const currentDur = mutationHighlighter.getDuration();

    const col = doc.createElement('div');
    col.style.flex = '1';
    col.style.display = 'flex';
    col.style.flexDirection = 'column';
    col.style.padding = '0.75rem';
    col.style.overflow = 'auto';

    // Toolbar & Controls
    const topBar = doc.createElement('div');
    topBar.style.display = 'flex';
    topBar.style.alignItems = 'center';
    topBar.style.justifyContent = 'space-between';
    topBar.style.flexWrap = 'wrap';
    topBar.style.gap = '0.75rem';
    topBar.style.marginBottom = '0.85rem';

    const titleGroup = doc.createElement('div');
    titleGroup.style.display = 'flex';
    titleGroup.style.flexDirection = 'column';
    titleGroup.style.gap = '0.2rem';
    titleGroup.innerHTML = `
      <div style="font-weight:700;font-size:0.925rem;color:#f8fafc;display:flex;align-items:center;gap:0.45rem">
        <span>${ICONS.scan}</span>
        <span>${msg.mutationsHeading}</span>
      </div>
      <div style="font-size:0.75rem;color:#94a3b8;line-height:1.4">${msg.mutationsDesc}</div>
    `;

    const actionGroup = doc.createElement('div');
    actionGroup.style.display = 'flex';
    actionGroup.style.alignItems = 'center';
    actionGroup.style.gap = '0.45rem';
    actionGroup.style.flexWrap = 'wrap';

    // Duration selector
    const durContainer = doc.createElement('div');
    durContainer.className = 'sea-dt-segmented';
    durContainer.title = msg.mutationDurationLabel;
    durContainer.style.marginRight = '0.25rem';

    const durations = [500, 750, 1200];
    for (const d of durations) {
      const durBtn = doc.createElement('button');
      durBtn.type = 'button';
      durBtn.className = `sea-dt-tab-btn ${currentDur === d ? 'active' : ''}`;
      durBtn.textContent = `${d}ms`;
      durBtn.onclick = () => {
        mutationHighlighter.setDuration(d);
        renderUi();
      };
      durContainer.appendChild(durBtn);
    }

    // Toggle button inside tab
    const toggleBtn = doc.createElement('button');
    toggleBtn.type = 'button';
    toggleBtn.className = `sea-dt-btn ${stats.enabled ? 'sea-dt-btn-highlight-active' : 'sea-dt-btn-secondary'}`;
    toggleBtn.setAttribute('data-devtools-action', 'tab-toggle-mutation');
    toggleBtn.innerHTML = `${ICONS.scan}<span>${stats.enabled ? msg.mutationActiveBadge : msg.mutationHighlightLabel}</span>`;
    toggleBtn.onclick = () => {
      mutationHighlighter.toggle();
      renderUi();
    };

    // Clear records button
    const clearBtn = doc.createElement('button');
    clearBtn.type = 'button';
    clearBtn.className = 'sea-dt-btn sea-dt-btn-secondary';
    clearBtn.disabled = records.length === 0 && stats.totalMutations === 0;
    clearBtn.innerHTML = `${ICONS.trash}<span>${msg.clearMutationsBtn}</span>`;
    clearBtn.onclick = () => {
      mutationHighlighter.clearRecords();
      renderUi();
    };

    actionGroup.appendChild(durContainer);
    actionGroup.appendChild(toggleBtn);
    actionGroup.appendChild(clearBtn);

    topBar.appendChild(titleGroup);
    topBar.appendChild(actionGroup);
    col.appendChild(topBar);

    // Stats Grid Cards
    const statsGrid = doc.createElement('div');
    statsGrid.style.display = 'grid';
    statsGrid.style.gridTemplateColumns = 'repeat(auto-fit, minmax(130px, 1fr))';
    statsGrid.style.gap = '0.5rem';
    statsGrid.style.marginBottom = '1rem';

    const statCards: Array<{ label: string; value: number; color: string; bg: string; border: string }> = [
      {
        label: msg.mutationTotalLabel,
        value: stats.totalMutations,
        color: '#f8fafc',
        bg: '#0f172a',
        border: '#1e293b',
      },
      {
        label: msg.mutationTextLabel,
        value: stats.textMutations,
        color: '#22d3ee',
        bg: 'rgba(6,182,212,0.08)',
        border: 'rgba(34,211,238,0.25)',
      },
      {
        label: msg.mutationAttrLabel,
        value: stats.attributeMutations,
        color: '#fbbf24',
        bg: 'rgba(245,158,11,0.08)',
        border: 'rgba(245,158,11,0.25)',
      },
      {
        label: msg.mutationChildLabel,
        value: stats.childListMutations,
        color: '#34d399',
        bg: 'rgba(16,185,129,0.08)',
        border: 'rgba(52,211,153,0.25)',
      },
      {
        label: msg.mutationActiveBoxesLabel,
        value: stats.activeHighlights,
        color: stats.activeHighlights > 0 ? '#38bdf8' : '#94a3b8',
        bg: '#0f172a',
        border: '#1e293b',
      },
    ];

    for (const sc of statCards) {
      const card = doc.createElement('div');
      card.style.background = sc.bg;
      card.style.border = `1px solid ${sc.border}`;
      card.style.padding = '0.55rem 0.75rem';
      card.style.borderRadius = '8px';
      card.style.display = 'flex';
      card.style.flexDirection = 'column';
      card.style.justifyContent = 'center';

      card.innerHTML = `
        <div style="font-size:0.675rem;color:#94a3b8;text-transform:uppercase;font-weight:600;letter-spacing:0.02em">${sc.label}</div>
        <div style="font-size:1.15rem;font-weight:700;color:${sc.color};margin-top:0.15rem;font-variant-numeric:tabular-nums">${sc.value}</div>
      `;
      statsGrid.appendChild(card);
    }

    col.appendChild(statsGrid);

    // Mutation Log Header
    const logHeader = doc.createElement('div');
    logHeader.style.display = 'flex';
    logHeader.style.alignItems = 'center';
    logHeader.style.justifyContent = 'space-between';
    logHeader.style.marginBottom = '0.5rem';
    logHeader.innerHTML = `
      <div style="font-weight:700;font-size:0.825rem;color:#cbd5e1">${msg.mutationLogTitle(records.length)}</div>
    `;
    col.appendChild(logHeader);

    // Records List
    if (records.length === 0) {
      const emptyBox = doc.createElement('div');
      emptyBox.style.padding = '2rem 1.25rem';
      emptyBox.style.textAlign = 'center';
      emptyBox.style.background = '#0a101d';
      emptyBox.style.border = '1px dashed #1e293b';
      emptyBox.style.borderRadius = '8px';
      emptyBox.style.color = '#94a3b8';
      emptyBox.style.fontSize = '0.8rem';
      emptyBox.style.lineHeight = '1.5';
      emptyBox.innerHTML = `
        <div style="display:inline-flex;color:#22d3ee;margin-bottom:0.4rem">${ICONS.scan}</div>
        <div>${msg.emptyMutationsDesc}</div>
      `;
      col.appendChild(emptyBox);
    } else {
      const list = doc.createElement('div');
      list.style.display = 'flex';
      list.style.flexDirection = 'column';
      list.style.gap = '0.35rem';

      for (let i = records.length - 1; i >= 0; i--) {
        const rec = records[i]!;
        const row = doc.createElement('div');
        row.style.display = 'flex';
        row.style.alignItems = 'center';
        row.style.justifyContent = 'space-between';
        row.style.padding = '0.45rem 0.65rem';
        row.style.background = '#0f172a';
        row.style.border = '1px solid #1e293b';
        row.style.borderRadius = '6px';
        row.style.fontSize = '0.75rem';
        row.style.gap = '0.5rem';

        const kindColor =
          rec.kind === 'text'
            ? '#22d3ee'
            : rec.kind === 'attributes'
              ? '#fbbf24'
              : '#34d399';

        const kindBg =
          rec.kind === 'text'
            ? 'rgba(6,182,212,0.12)'
            : rec.kind === 'attributes'
              ? 'rgba(245,158,11,0.12)'
              : 'rgba(16,185,129,0.12)';

        const kindBorder =
          rec.kind === 'text'
            ? 'rgba(34,211,238,0.3)'
            : rec.kind === 'attributes'
              ? 'rgba(245,158,11,0.3)'
              : 'rgba(52,211,153,0.3)';

        const leftCol = doc.createElement('div');
        leftCol.style.display = 'flex';
        leftCol.style.alignItems = 'center';
        leftCol.style.gap = '0.45rem';
        leftCol.style.minWidth = '0';
        leftCol.style.flexWrap = 'wrap';

        const kindBadge = doc.createElement('span');
        kindBadge.style.fontSize = '0.675rem';
        kindBadge.style.fontWeight = '700';
        kindBadge.style.padding = '2px 5px';
        kindBadge.style.borderRadius = '4px';
        kindBadge.style.color = kindColor;
        kindBadge.style.background = kindBg;
        kindBadge.style.border = `1px solid ${kindBorder}`;
        kindBadge.textContent = rec.kind.toUpperCase();
        leftCol.appendChild(kindBadge);

        const targetSpan = doc.createElement('span');
        targetSpan.style.fontFamily = 'ui-monospace,monospace';
        targetSpan.style.fontWeight = '600';
        targetSpan.style.color = '#f8fafc';
        targetSpan.textContent = rec.targetTag;
        leftCol.appendChild(targetSpan);

        if (rec.attributeName) {
          const attrSpan = doc.createElement('span');
          attrSpan.style.color = '#fbbf24';
          attrSpan.style.fontFamily = 'ui-monospace,monospace';
          attrSpan.style.fontSize = '0.72rem';
          attrSpan.textContent = `[${rec.attributeName}]`;
          leftCol.appendChild(attrSpan);
        }

        if (rec.count > 1) {
          const countBadge = doc.createElement('span');
          countBadge.className = 'sea-dt-badge';
          countBadge.style.color = '#f8fafc';
          countBadge.style.background = '#1e293b';
          countBadge.style.borderColor = '#334155';
          countBadge.style.height = '18px';
          countBadge.style.fontSize = '0.65rem';
          countBadge.textContent = `×${rec.count}`;
          leftCol.appendChild(countBadge);
        }

        const detailSpan = doc.createElement('span');
        detailSpan.style.color = '#94a3b8';
        detailSpan.style.fontSize = '0.72rem';
        detailSpan.style.maxWidth = '320px';
        detailSpan.style.overflow = 'hidden';
        detailSpan.style.textOverflow = 'ellipsis';
        detailSpan.style.whiteSpace = 'nowrap';
        detailSpan.title = rec.detail;
        detailSpan.textContent = rec.detail;
        leftCol.appendChild(detailSpan);

        const rightCol = doc.createElement('div');
        rightCol.style.display = 'flex';
        rightCol.style.alignItems = 'center';
        rightCol.style.gap = '0.5rem';
        rightCol.style.flexShrink = '0';

        const timeSpan = doc.createElement('span');
        timeSpan.style.color = '#64748b';
        timeSpan.style.fontSize = '0.7rem';
        timeSpan.style.whiteSpace = 'nowrap';
        timeSpan.textContent = new Date(rec.timestamp).toLocaleTimeString();

        const flashBtn = doc.createElement('button');
        flashBtn.type = 'button';
        flashBtn.className = 'sea-dt-btn sea-dt-btn-secondary sea-dt-btn-sm';
        flashBtn.innerHTML = `${ICONS.spark}<span>${msg.mutationFlashBtn}</span>`;
        flashBtn.onclick = () => {
          mutationHighlighter.highlightRecordById(rec.id);
        };

        rightCol.appendChild(timeSpan);
        rightCol.appendChild(flashBtn);

        row.appendChild(leftCol);
        row.appendChild(rightCol);
        list.appendChild(row);
      }

      col.appendChild(list);
    }

    body.appendChild(col);
  };

  // Wire event listener to coalesced auto-refresh when open and not paused
  const unsubscribeEvents = controller.onEvent(() => {
    if (!isPaused && isOpen) {
      scheduleRender();
    }
  });

  // Hotkey listener (Ctrl+Shift+D or Cmd+Shift+D)
  const onKeyDown = (e: KeyboardEvent): void => {
    if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'd') {
      e.preventDefault();
      isOpen = !isOpen;
      if (isOpen) isMinimized = false;
      renderUi();
    }
  };

  if (options.hotkey !== false) {
    doc.addEventListener('keydown', onKeyDown);
  }

  renderUi();

  return {
    element: wrapper,
    open(): void {
      isOpen = true;
      isMinimized = false;
      renderUi();
    },
    close(): void {
      isOpen = false;
      isMinimized = false;
      renderUi();
    },
    hide(): void {
      isOpen = false;
      isMinimized = false;
      renderUi();
    },
    minimize(): void {
      if (!isOpen) return;
      isMinimized = true;
      renderUi();
    },
    restore(): void {
      isOpen = true;
      isMinimized = false;
      renderUi();
    },
    toggle(): void {
      isOpen = !isOpen;
      if (isOpen) isMinimized = false;
      renderUi();
    },
    refresh(): void {
      renderUi();
    },
    setLocale(locale: DevToolsLocale): void {
      const next = resolveLocale(locale, null);
      if (next !== activeLocale) {
        activeLocale = next;
        mutationHighlighter.setLocale(next);
        renderUi();
      }
    },
    getLocale(): DevToolsLocale {
      return activeLocale;
    },
    toggleMutationHighlight(): boolean {
      const active = mutationHighlighter.toggle();
      renderUi();
      return active;
    },
    isMutationHighlightEnabled(): boolean {
      return mutationHighlighter.isEnabled();
    },
    getMutationStats(): DomMutationStats {
      return mutationHighlighter.getStats();
    },
    clearMutationRecords(): void {
      mutationHighlighter.clearRecords();
      renderUi();
    },
    getMutationHighlighter(): DomMutationHighlighter {
      return mutationHighlighter;
    },
    destroy(): void {
      isDestroyed = true;
      cancelScheduledRender();
      unsubscribeEvents();
      if (options.hotkey !== false) {
        doc.removeEventListener('keydown', onKeyDown);
      }
      mutationHighlighter.destroy();
      wrapper.remove();
      if (isFloating) {
        container.remove();
      }
    },
  };
}
