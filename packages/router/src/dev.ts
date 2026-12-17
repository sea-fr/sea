import { escapeHtml } from '@sea/shared';

export const SEA_ERROR_SOURCE = Symbol.for('sea.error_source');

export interface RouteErrorDevComponentMeta {
  readonly name?: string;
  readonly __seaName?: string;
  readonly __seaSource?: string;
}

export interface RouteErrorDevContext {
  readonly routePath?: string;
  readonly fullPath?: string;
  readonly phase: 'layout' | 'page' | 'loader/guard';
  readonly component?: ((props: never, slots?: never) => unknown) | RouteErrorDevComponentMeta | null;
  readonly componentId?: string;
  readonly sourceFile?: string;
}

export interface RouteErrorDevDetails {
  readonly name: string;
  readonly message: string;
  readonly stack?: string;
  readonly componentName?: string;
  readonly sourceFile?: string;
  readonly routePath?: string;
  readonly fullPath?: string;
  readonly phase: 'layout' | 'page' | 'loader/guard';
}

interface AttachedErrorSource {
  readonly component?: string;
  readonly sourceFile?: string;
}

export function isRouterDevMode(): boolean {
  const g = globalThis as {
    __SEA_DEV__?: unknown;
    process?: { env?: { NODE_ENV?: string } };
  };
  if (typeof g.__SEA_DEV__ === 'boolean') {
    return g.__SEA_DEV__;
  }
  try {
    const metaEnv = (import.meta as { env?: { DEV?: boolean; PROD?: boolean; MODE?: string } }).env;
    if (metaEnv) {
      if (metaEnv.PROD === true || metaEnv.MODE === 'production') return false;
      if (metaEnv.DEV === true) return true;
      if (metaEnv.MODE) return metaEnv.MODE !== 'production';
    }
  } catch {
    // ignore environments without import.meta
  }
  const nodeEnv = g.process?.env?.NODE_ENV;
  if (nodeEnv) {
    return nodeEnv !== 'production';
  }
  return false;
}

function deriveNameFromPath(filePath: string): string | undefined {
  const clean = filePath.split('?')[0] ?? filePath;
  const parts = clean.split(/[\\/]/);
  const base = parts[parts.length - 1];
  if (!base) return undefined;
  return base.replace(/\.sea$/i, '') || undefined;
}

function extractSeaFileFromStack(stack?: string): string | undefined {
  if (!stack) return undefined;
  const match = /([^\s()<>'"]+\.sea)(?:[?#][^\s:)]*)?(?::\d+:\d+)?/.exec(stack);
  return match?.[1];
}

function cleanFnName(name?: string): string | undefined {
  if (
    !name ||
    name === 'default' ||
    name === 'anonymous' ||
    name === 'wrapped' ||
    name === 'component' ||
    name === 'layout' ||
    name === 'AnonymousComponent'
  ) {
    return undefined;
  }
  return name;
}

export function resolveRouteErrorDetails(
  err: unknown,
  ctx?: RouteErrorDevContext
): RouteErrorDevDetails {
  const errObj =
    typeof err === 'object' && err !== null
      ? (err as {
          name?: unknown;
          message?: unknown;
          stack?: unknown;
          componentName?: unknown;
          sourceFile?: unknown;
          [key: symbol]: AttachedErrorSource | undefined;
        })
      : null;

  const attachedSource = errObj?.[SEA_ERROR_SOURCE];
  const name =
    typeof errObj?.name === 'string' && errObj.name ? errObj.name : 'Error';
  const message =
    err instanceof Error
      ? err.message
      : typeof errObj?.message === 'string'
        ? errObj.message
        : String(err);
  const stack =
    typeof errObj?.stack === 'string' && errObj.stack.trim() ? errObj.stack : undefined;

  const compMeta = ctx?.component as RouteErrorDevComponentMeta | null | undefined;
  const sourceFile =
    attachedSource?.sourceFile ||
    (typeof errObj?.sourceFile === 'string' && errObj.sourceFile) ||
    extractSeaFileFromStack(stack) ||
    compMeta?.__seaSource ||
    ctx?.sourceFile;

  const componentName =
    cleanFnName(attachedSource?.component) ||
    cleanFnName(typeof errObj?.componentName === 'string' ? errObj.componentName : undefined) ||
    cleanFnName(compMeta?.__seaName || compMeta?.name) ||
    (sourceFile ? deriveNameFromPath(sourceFile) : undefined) ||
    ctx?.componentId;

  return {
    name,
    message,
    stack,
    componentName,
    sourceFile,
    routePath: ctx?.routePath,
    fullPath: ctx?.fullPath,
    phase: ctx?.phase ?? 'page',
  };
}

const DEV_OVERLAY_CSS =
  '.sea-router-error--dev{font-family:ui-sans-serif,system-ui,-apple-system,sans-serif;background:#0f172a;color:#e2e8f0;border:1px solid #dc2626;border-radius:10px;padding:18px 20px;margin:16px;box-shadow:0 16px 36px rgba(15,23,42,.35);max-width:960px}' +
  '.sea-router-error--dev .sea-router-error-head{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:8px}' +
  '.sea-router-error--dev .sea-router-error-badge{font-size:11px;font-weight:700;letter-spacing:.04em;text-transform:uppercase;padding:2px 8px;border-radius:4px;background:#991b1b;color:#fef2f2}' +
  '.sea-router-error--dev .sea-router-error-phase{font-size:11px;font-weight:600;padding:2px 8px;border-radius:4px;background:#1e293b;color:#93c5fd;border:1px solid #334155}' +
  '.sea-router-error--dev h2{margin:0 0 8px;font-size:18px;font-weight:700;color:#fca5a5}' +
  '.sea-router-error--dev .sea-router-error-message{margin:0 0 12px;font-size:14px;line-height:1.5;color:#f8fafc;font-weight:500}' +
  '.sea-router-error--dev .sea-router-error-actions{margin:0 0 14px}' +
  '.sea-router-error--dev button{cursor:pointer;background:#ef4444;color:#fff;border:none;border-radius:6px;padding:7px 14px;font-size:13px;font-weight:600}' +
  '.sea-router-error--dev .sea-router-error-meta{display:grid;grid-template-columns:auto 1fr;gap:4px 12px;margin:0 0 12px;padding:10px 12px;background:#1e293b;border-radius:6px;font-size:12px}' +
  '.sea-router-error--dev .sea-router-error-meta dt{color:#94a3b8;font-weight:600}' +
  '.sea-router-error--dev .sea-router-error-meta dd{margin:0;color:#e2e8f0;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;word-break:break-all}' +
  '.sea-router-error--dev .sea-router-error-stack{margin:0;padding:12px;background:#020617;border:1px solid #1e293b;border-radius:6px;color:#cbd5e1;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:12px;line-height:1.55;overflow-x:auto;white-space:pre-wrap;word-break:break-word}';

export function renderDevRouteErrorElement(
  err: unknown,
  reset: () => void,
  ctx?: RouteErrorDevContext
): HTMLElement {
  const details = resolveRouteErrorDetails(err, ctx);

  const container = document.createElement('div');
  container.className = 'sea-router-error sea-router-error--dev';
  container.setAttribute('data-sea-dev-overlay', 'true');
  container.setAttribute('role', 'alert');

  const styleEl = document.createElement('style');
  styleEl.textContent = DEV_OVERLAY_CSS;
  container.appendChild(styleEl);

  const head = document.createElement('div');
  head.className = 'sea-router-error-head';
  const badge = document.createElement('span');
  badge.className = 'sea-router-error-badge';
  badge.textContent = `${details.name} (Dev)`;
  const phaseBadge = document.createElement('span');
  phaseBadge.className = 'sea-router-error-phase';
  phaseBadge.textContent = details.phase;
  head.appendChild(badge);
  head.appendChild(phaseBadge);
  container.appendChild(head);

  const heading = document.createElement('h2');
  heading.textContent = 'Route Error';
  container.appendChild(heading);

  const messageEl = document.createElement('p');
  messageEl.className = 'sea-router-error-message';
  messageEl.textContent = details.message;
  container.appendChild(messageEl);

  const actions = document.createElement('div');
  actions.className = 'sea-router-error-actions';
  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = 'Retry';
  button.onclick = () => reset();
  actions.appendChild(button);
  container.appendChild(actions);

  const meta = document.createElement('dl');
  meta.className = 'sea-router-error-meta';
  const addMetaRow = (label: string, value: string, attrName: string): void => {
    const dt = document.createElement('dt');
    dt.textContent = label;
    const dd = document.createElement('dd');
    dd.setAttribute(attrName, value);
    dd.textContent = value;
    meta.appendChild(dt);
    meta.appendChild(dd);
  };

  if (details.componentName) {
    addMetaRow('Component', details.componentName, 'data-sea-error-component');
  }
  if (details.sourceFile) {
    addMetaRow('Source', details.sourceFile, 'data-sea-error-source');
  }
  if (details.fullPath || details.routePath) {
    addMetaRow(
      'Route',
      details.fullPath ?? details.routePath ?? '',
      'data-sea-error-route'
    );
  }
  if (meta.childNodes.length > 0) {
    container.appendChild(meta);
  }

  if (details.stack) {
    const pre = document.createElement('pre');
    pre.className = 'sea-router-error-stack';
    pre.textContent = details.stack;
    container.appendChild(pre);
  }

  return container;
}

export function renderDevRouteErrorHtml(
  err: unknown,
  ctx?: RouteErrorDevContext
): string {
  const details = resolveRouteErrorDetails(err, ctx);

  const metaRows: string[] = [];
  if (details.componentName) {
    metaRows.push(
      `<dt>Component</dt><dd data-sea-error-component="${escapeHtml(details.componentName)}">${escapeHtml(details.componentName)}</dd>`
    );
  }
  if (details.sourceFile) {
    metaRows.push(
      `<dt>Source</dt><dd data-sea-error-source="${escapeHtml(details.sourceFile)}">${escapeHtml(details.sourceFile)}</dd>`
    );
  }
  if (details.fullPath || details.routePath) {
    const routeVal = details.fullPath ?? details.routePath ?? '';
    metaRows.push(
      `<dt>Route</dt><dd data-sea-error-route="${escapeHtml(routeVal)}">${escapeHtml(routeVal)}</dd>`
    );
  }

  const metaHtml =
    metaRows.length > 0 ? `<dl class="sea-router-error-meta">${metaRows.join('')}</dl>` : '';
  const stackHtml = details.stack
    ? `<pre class="sea-router-error-stack">${escapeHtml(details.stack)}</pre>`
    : '';

  return (
    `<div class="sea-router-error sea-router-error--dev" data-sea-dev-overlay="true" role="alert">` +
    `<style>${DEV_OVERLAY_CSS}</style>` +
    `<div class="sea-router-error-head">` +
    `<span class="sea-router-error-badge">${escapeHtml(details.name)} (Dev)</span>` +
    `<span class="sea-router-error-phase">${escapeHtml(details.phase)}</span>` +
    `</div>` +
    `<h2>Route Error</h2>` +
    `<p class="sea-router-error-message">${escapeHtml(details.message)}</p>` +
    `<div class="sea-router-error-actions"><button type="button">Retry</button></div>` +
    `${metaHtml}${stackHtml}` +
    `</div>`
  );
}
