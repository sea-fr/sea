import { normalizeHtmlEntities } from '@sea/shared';
import type {
  ContentNegotiationConfig,
  NormalizedContentNegotiationConfig,
  PrerenderConfig,
  PrerenderEntrySeed,
  PrerenderFormat,
  PrerenderMarkdownOptions,
} from './types';

export const DEFAULT_MARKDOWN_STRIP_TAGS: readonly string[] = [
  'script',
  'style',
  'noscript',
  'template',
  'svg',
  'nav',
  'footer',
];

const VOID_HTML_TAGS = new Set([
  'area',
  'base',
  'br',
  'col',
  'embed',
  'hr',
  'img',
  'input',
  'link',
  'meta',
  'param',
  'source',
  'track',
  'wbr',
]);

const BLOCK_HTML_TAGS = new Set([
  'address',
  'article',
  'aside',
  'blockquote',
  'dd',
  'details',
  'dialog',
  'div',
  'dl',
  'dt',
  'fieldset',
  'figcaption',
  'figure',
  'footer',
  'form',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'header',
  'hgroup',
  'hr',
  'li',
  'main',
  'nav',
  'ol',
  'p',
  'pre',
  'section',
  'table',
  'ul',
]);

function normalizeFormatList(formats?: readonly PrerenderFormat[]): ('html' | 'md')[] {
  if (!formats || formats.length === 0) return ['html', 'md'];
  const out = new Set<'html' | 'md'>();
  for (const fmt of formats) {
    if (fmt === 'md' || fmt === 'markdown') {
      out.add('md');
    } else if (fmt === 'html') {
      out.add('html');
    }
  }
  if (out.size === 0) out.add('html');
  return Array.from(out);
}

/**
 * Normalizes SeaKit's `contentNegotiation` and `prerender` markdown/format settings
 * into a single deterministic configuration object.
 */
export function normalizeContentNegotiationConfig(
  contentNegotiation?: ContentNegotiationConfig | boolean,
  prerenderConfig?: Pick<PrerenderConfig, 'formats' | 'markdown'>
): NormalizedContentNegotiationConfig {
  const prerenderHasMd = Boolean(
    prerenderConfig?.markdown ||
      prerenderConfig?.formats?.some((f) => f === 'md' || f === 'markdown')
  );

  const explicitDisabled =
    contentNegotiation === false ||
    (typeof contentNegotiation === 'object' &&
      contentNegotiation !== null &&
      contentNegotiation.enabled === false);

  const enabled =
    !explicitDisabled &&
    (contentNegotiation === true ||
      (typeof contentNegotiation === 'object' && contentNegotiation !== null) ||
      prerenderHasMd);

  const cfgObj: ContentNegotiationConfig =
    typeof contentNegotiation === 'object' && contentNegotiation !== null
      ? contentNegotiation
      : {};

  const formats = normalizeFormatList(
    cfgObj.formats ??
      (prerenderConfig?.formats && prerenderConfig.formats.length > 0
        ? prerenderConfig.formats
        : ['html', 'md'])
  );

  const mdExplicitlyDisabled =
    cfgObj.markdown === false ||
    (!formats.includes('md') && !prerenderHasMd && contentNegotiation !== true);

  const markdownEnabled = enabled && !mdExplicitlyDisabled && formats.includes('md');

  const mdOptsFromPrerender: PrerenderMarkdownOptions =
    typeof prerenderConfig?.markdown === 'object' && prerenderConfig.markdown !== null
      ? prerenderConfig.markdown
      : {};
  const mdOptsFromNeg: PrerenderMarkdownOptions =
    typeof cfgObj.markdown === 'object' && cfgObj.markdown !== null ? cfgObj.markdown : {};
  const mergedMdOpts: PrerenderMarkdownOptions = {
    ...mdOptsFromPrerender,
    ...mdOptsFromNeg,
  };

  return {
    enabled,
    formats,
    markdownEnabled,
    dotMdExtension: cfgObj.dotMdExtension !== false,
    acceptHeader: cfgObj.acceptHeader !== false,
    alternateLink: cfgObj.alternateLink !== false,
    prerenderMarkdown:
      cfgObj.prerenderMarkdown !== undefined
        ? cfgObj.prerenderMarkdown
        : markdownEnabled,
    markdown: {
      frontmatter: mergedMdOpts.frontmatter !== false,
      mainSelector: mergedMdOpts.mainSelector ?? 'main',
      stripTags: mergedMdOpts.stripTags
        ? [...mergedMdOpts.stripTags]
        : [...DEFAULT_MARKDOWN_STRIP_TAGS],
      baseUrl: mergedMdOpts.baseUrl,
      transform: mergedMdOpts.transform,
    },
  };
}

/**
 * Returns a JSON-serializable subset of `NormalizedContentNegotiationConfig` safe to embed
 * inside generated Node, Bun, Deno, Cloudflare, Vercel, and Netlify adapter entrypoints.
 */
export function serializeContentNegotiationConfig(
  config?: NormalizedContentNegotiationConfig
): Record<string, unknown> | undefined {
  if (!config || !config.enabled) return undefined;
  return {
    enabled: config.enabled,
    formats: [...config.formats],
    dotMdExtension: config.dotMdExtension,
    acceptHeader: config.acceptHeader,
    alternateLink: config.alternateLink,
    prerenderMarkdown: config.prerenderMarkdown,
    markdown: {
      frontmatter: config.markdown.frontmatter,
      mainSelector: config.markdown.mainSelector,
      stripTags: [...config.markdown.stripTags],
      ...(config.markdown.baseUrl ? { baseUrl: config.markdown.baseUrl } : {}),
    },
  };
}

/**
 * Checks whether a `PrerenderConfig` + `NormalizedContentNegotiationConfig` combination
 * should emit companion `.md` files during `prerenderSite` / `sea build`.
 */
export function shouldPrerenderMarkdown(
  prerenderConfig?: Pick<PrerenderConfig, 'formats' | 'markdown'>,
  negConfig?: NormalizedContentNegotiationConfig
): boolean {
  if (
    prerenderConfig?.markdown ||
    prerenderConfig?.formats?.some((f) => f === 'md' || f === 'markdown')
  ) {
    return true;
  }
  return Boolean(negConfig?.enabled && negConfig.markdownEnabled && negConfig.prerenderMarkdown);
}

interface ParsedAcceptEntry {
  readonly type: string;
  readonly q: number;
  readonly order: number;
}

function parseAcceptHeader(acceptHeader: string): ParsedAcceptEntry[] {
  if (!acceptHeader) return [];
  const parts = acceptHeader.split(',');
  const out: ParsedAcceptEntry[] = [];

  for (let i = 0; i < parts.length; i++) {
    const raw = parts[i]!.trim();
    if (!raw) continue;
    const segments = raw.split(';');
    const mime = segments[0]!.trim().toLowerCase();
    if (!mime) continue;
    let q = 1.0;
    for (let j = 1; j < segments.length; j++) {
      const param = segments[j]!.trim();
      const eq = param.indexOf('=');
      if (eq > 0 && param.slice(0, eq).trim().toLowerCase() === 'q') {
        const parsed = Number.parseFloat(param.slice(eq + 1).trim());
        if (Number.isFinite(parsed) && parsed >= 0 && parsed <= 1) {
          q = parsed;
        }
      }
    }
    if (q > 0) {
      out.push({ type: mime, q, order: i });
    }
  }

  return out;
}

/**
 * Returns `true` when an HTTP `Accept` header explicitly prefers `text/markdown`
 * (or `text/x-markdown`) over `text/html` / `application/xhtml+xml`.
 */
export function prefersMarkdownAccept(acceptHeader: string | null | undefined): boolean {
  if (!acceptHeader) return false;
  const entries = parseAcceptHeader(acceptHeader);
  if (entries.length === 0) return false;

  let bestMd: ParsedAcceptEntry | undefined;
  let bestHtml: ParsedAcceptEntry | undefined;

  for (const entry of entries) {
    if (entry.type === 'text/markdown' || entry.type === 'text/x-markdown') {
      if (!bestMd || entry.q > bestMd.q) {
        bestMd = entry;
      }
    } else if (entry.type === 'text/html' || entry.type === 'application/xhtml+xml') {
      if (!bestHtml || entry.q > bestHtml.q) {
        bestHtml = entry;
      }
    }
  }

  if (!bestMd) return false;
  if (!bestHtml) return true;
  if (bestMd.q > bestHtml.q) return true;
  if (bestMd.q < bestHtml.q) return false;
  return bestMd.order < bestHtml.order;
}

/**
 * Strips a companion `.md` extension back into the underlying Sea route path:
 * - `/index.md` -> `/`
 * - `/docs/intro.md` -> `/docs/intro`
 * - `/docs/intro/index.md` -> `/docs/intro`
 */
export function stripDotMdExtension(pathname: string): string | null {
  if (!pathname.endsWith('.md')) return null;
  if (pathname === '/index.md' || pathname === '/.md') return '/';
  if (pathname.endsWith('/index.md')) {
    return pathname.slice(0, -'/index.md'.length) || '/';
  }
  return pathname.slice(0, -'.md'.length) || '/';
}

/**
 * Computes the companion `.md` URL path for an HTML route path.
 * - `/` -> `/index.md`
 * - `/docs/intro` -> `/docs/intro.md`
 */
export function routePathToMdUrl(routePath: string, base = '/'): string {
  const cleanBase = !base || base === '/' ? '' : base.replace(/\/+$/, '');
  const cleanRoute = routePath === '/' ? '' : `/${routePath.replace(/^\/+|\/+$/g, '')}`;
  const mdRel = cleanRoute ? `${cleanRoute}.md` : '/index.md';
  return `${cleanBase}${mdRel}`;
}

export interface ContentNegotiationResult {
  readonly format: 'html' | 'md';
  readonly via: 'extension' | 'accept' | 'default';
  readonly routePath: string;
}

/**
 * Resolves response format (`html` vs `md`) for an incoming request based on `.md` extension
 * and HTTP `Accept` header negotiation.
 */
export function negotiateResponseFormat(
  request: Request,
  cleanPath: string,
  config: NormalizedContentNegotiationConfig,
  hasExplicitEndpointMatch = false
): ContentNegotiationResult {
  if (!config.enabled || !config.markdownEnabled) {
    return { format: 'html', via: 'default', routePath: cleanPath };
  }

  if (config.dotMdExtension && !hasExplicitEndpointMatch && cleanPath.endsWith('.md')) {
    const stripped = stripDotMdExtension(cleanPath);
    if (stripped !== null) {
      return {
        format: 'md',
        via: 'extension',
        routePath: stripped,
      };
    }
  }

  if (config.acceptHeader && prefersMarkdownAccept(request.headers.get('accept'))) {
    return {
      format: 'md',
      via: 'accept',
      routePath: cleanPath,
    };
  }

  return { format: 'html', via: 'default', routePath: cleanPath };
}

/**
 * Normalizes route patterns written with either file-system bracket syntax (`/docs/[slug]`,
 * `/docs/[...rest]`, `/docs/[id=int]`) or compiled colon/wildcard syntax (`/docs/:slug`,
 * `/docs/*rest`, `/docs/:id=int`) into canonical SeaRouter pattern form.
 */
export function normalizeRoutePattern(pattern: string): string {
  const trimmed = pattern.trim();
  if (!trimmed || trimmed === '/') return '/';
  const rawSegs = trimmed.replace(/^\/+|\/+$/g, '').split('/');
  const outSegs: string[] = [];

  for (const seg of rawSegs) {
    if (!seg) continue;
    // Strip route group segments like (docs)
    if (/^\([a-zA-Z0-9_-]+\)$/.test(seg)) continue;

    const catchAllMatch =
      /^\[\.\.\.([a-zA-Z_$][a-zA-Z0-9_$]*)(?:=([a-zA-Z_$][a-zA-Z0-9_$-]*))?\]$/.exec(seg);
    if (catchAllMatch) {
      outSegs.push(
        catchAllMatch[2] ? `*${catchAllMatch[1]}=${catchAllMatch[2]}` : `*${catchAllMatch[1]}`
      );
      continue;
    }

    const dynamicMatch =
      /^\[([a-zA-Z_$][a-zA-Z0-9_$]*)(?:=([a-zA-Z_$][a-zA-Z0-9_$-]*))?\]$/.exec(seg);
    if (dynamicMatch) {
      outSegs.push(
        dynamicMatch[2] ? `:${dynamicMatch[1]}=${dynamicMatch[2]}` : `:${dynamicMatch[1]}`
      );
      continue;
    }

    outSegs.push(seg);
  }

  return outSegs.length === 0 ? '/' : `/${outSegs.join('/')}`;
}

export function extractPatternParamNames(pattern: string): string[] {
  const normalized = normalizeRoutePattern(pattern);
  if (normalized === '/') return [];
  const names: string[] = [];
  for (const seg of normalized.slice(1).split('/')) {
    const m = /^[:*]([a-zA-Z_$][a-zA-Z0-9_$]*)(?:=[a-zA-Z_$][a-zA-Z0-9_$-]*)?$/.exec(seg);
    if (m && m[1]) {
      names.push(m[1]);
    }
  }
  return names;
}

export function buildPathFromParams(
  pattern: string,
  params: Readonly<Record<string, string | readonly string[]>>
): string {
  let out = normalizeRoutePattern(pattern);
  for (const [k, rawVal] of Object.entries(params)) {
    const strVal = Array.isArray(rawVal) ? rawVal.join('/') : String(rawVal);
    out = out.replace(
      new RegExp(`:${k}(?:=[a-zA-Z_$][a-zA-Z0-9_$-]*)?`, 'g'),
      encodeURIComponent(strVal)
    );
    out = out.replace(
      new RegExp(`\\*${k}(?:=[a-zA-Z_$][a-zA-Z0-9_$-]*)?`, 'g'),
      strVal
        .split('/')
        .filter((part, idx, arr) => !(part === '' && idx === arr.length - 1))
        .map(encodeURIComponent)
        .join('/')
    );
  }
  return out;
}

/**
 * Resolves a dynamic route entry seed (string path, param value for single-param routes,
 * or parameter record) into a concrete pathname.
 */
export function resolveRouteEntrySeedToPath(
  routePattern: string,
  seed: PrerenderEntrySeed
): string {
  const normalizedPattern = normalizeRoutePattern(routePattern);
  if (typeof seed === 'string') {
    const trimmed = seed.trim();
    if (!trimmed) return '/';
    if (trimmed.startsWith('/')) {
      return trimmed;
    }
    const paramNames = extractPatternParamNames(normalizedPattern);
    if (paramNames.length === 1) {
      return buildPathFromParams(normalizedPattern, {
        [paramNames[0]!]: trimmed,
      });
    }
    if (paramNames.length === 0) {
      return `/${trimmed.replace(/^\/+/, '')}`;
    }
    throw new Error(
      `Prerender entry "${trimmed}" for multi-parameter route "${routePattern}" must be either an object ({ ${paramNames.join(', ')} }) or a full path starting with "/".`
    );
  }

  return buildPathFromParams(normalizedPattern, seed);
}

// ---------------------------------------------------------------------------
// Zero-dependency HTML-to-Markdown Converter (Edge & Node compatible)
// ---------------------------------------------------------------------------

interface HtmlTextNode {
  readonly kind: 'text';
  readonly value: string;
}

interface HtmlElementNode {
  readonly kind: 'element';
  readonly tag: string;
  readonly attrs: Record<string, string>;
  readonly children: HtmlNode[];
}

type HtmlNode = HtmlTextNode | HtmlElementNode;

function parseHtmlAttributes(rawAttrStr: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  const attrRe = /([a-zA-Z_:][a-zA-Z0-9_.:-]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
  let m: RegExpExecArray | null;
  while ((m = attrRe.exec(rawAttrStr)) !== null) {
    const name = m[1]!.toLowerCase();
    const rawVal = m[2] ?? m[3] ?? m[4] ?? '';
    attrs[name] = normalizeHtmlEntities(rawVal);
  }
  return attrs;
}

function parseHtmlFragment(html: string): HtmlElementNode {
  const root: HtmlElementNode = {
    kind: 'element',
    tag: '__root__',
    attrs: {},
    children: [],
  };
  const stack: HtmlElementNode[] = [root];
  let i = 0;
  const len = html.length;

  const current = (): HtmlElementNode => stack[stack.length - 1]!;

  while (i < len) {
    const lt = html.indexOf('<', i);
    if (lt === -1) {
      const text = html.slice(i);
      if (text) {
        current().children.push({ kind: 'text', value: text });
      }
      break;
    }

    if (lt > i) {
      current().children.push({ kind: 'text', value: html.slice(i, lt) });
    }

    // HTML comments <!-- ... -->
    if (html.startsWith('<!--', lt)) {
      const endComment = html.indexOf('-->', lt + 4);
      i = endComment === -1 ? len : endComment + 3;
      continue;
    }

    // Doctype / PI <!...> or <?...>
    if (html.startsWith('<!', lt) || html.startsWith('<?', lt)) {
      const gt = html.indexOf('>', lt + 2);
      i = gt === -1 ? len : gt + 1;
      continue;
    }

    // Closing tag </tag>
    if (html.startsWith('</', lt)) {
      const gt = html.indexOf('>', lt + 2);
      if (gt === -1) break;
      const closeTag = html.slice(lt + 2, gt).trim().toLowerCase();
      for (let s = stack.length - 1; s >= 1; s--) {
        if (stack[s]!.tag === closeTag) {
          stack.length = s;
          break;
        }
      }
      i = gt + 1;
      continue;
    }

    // Opening tag <tag ...>
    let pos = lt + 1;
    let inQuote: '"' | "'" | null = null;
    while (pos < len) {
      const ch = html[pos]!;
      if (inQuote) {
        if (ch === inQuote) inQuote = null;
      } else if (ch === '"' || ch === "'") {
        inQuote = ch;
      } else if (ch === '>') {
        break;
      }
      pos++;
    }
    if (pos >= len) break;

    const rawTagContent = html.slice(lt + 1, pos).trim();
    const selfClosing = rawTagContent.endsWith('/');
    const cleanedTagContent = selfClosing
      ? rawTagContent.slice(0, -1).trim()
      : rawTagContent;

    const spaceIdx = cleanedTagContent.search(/\s/);
    const tag = (spaceIdx === -1
      ? cleanedTagContent
      : cleanedTagContent.slice(0, spaceIdx)
    ).toLowerCase();

    if (!tag || !/^[a-zA-Z0-9_-]+$/.test(tag)) {
      current().children.push({ kind: 'text', value: '<' });
      i = lt + 1;
      continue;
    }

    const attrPart = spaceIdx === -1 ? '' : cleanedTagContent.slice(spaceIdx + 1);
    const attrs = attrPart ? parseHtmlAttributes(attrPart) : {};
    const node: HtmlElementNode = {
      kind: 'element',
      tag,
      attrs,
      children: [],
    };
    current().children.push(node);

    // Raw text tags (script, style): consume until matching closing tag
    if ((tag === 'script' || tag === 'style') && !selfClosing) {
      const closeRe = new RegExp(`</${tag}\\s*>`, 'i');
      const rest = html.slice(pos + 1);
      const closeMatch = closeRe.exec(rest);
      if (closeMatch) {
        const inner = rest.slice(0, closeMatch.index);
        if (inner) node.children.push({ kind: 'text', value: inner });
        i = pos + 1 + closeMatch.index + closeMatch[0].length;
      } else {
        i = len;
      }
      continue;
    }

    if (!selfClosing && !VOID_HTML_TAGS.has(tag)) {
      stack.push(node);
    }

    i = pos + 1;
  }

  return root;
}

function extractNodePlainText(node: HtmlNode, inPre = false): string {
  if (node.kind === 'text') {
    const decoded = normalizeHtmlEntities(node.value);
    return inPre ? decoded : decoded.replace(/\s+/g, ' ');
  }
  const nextPre = inPre || node.tag === 'pre';
  if (node.tag === 'br') return '\n';
  return node.children.map((c) => extractNodePlainText(c, nextPre)).join('');
}

function findElementByPredicate(
  node: HtmlElementNode,
  pred: (el: HtmlElementNode) => boolean
): HtmlElementNode | null {
  if (pred(node)) return node;
  for (const child of node.children) {
    if (child.kind === 'element') {
      const found = findElementByPredicate(child, pred);
      if (found) return found;
    }
  }
  return null;
}

function findBySelector(root: HtmlElementNode, selector: string): HtmlElementNode | null {
  const clean = selector.trim();
  if (!clean) return null;
  if (clean.startsWith('#')) {
    const targetId = clean.slice(1);
    return findElementByPredicate(root, (el) => el.attrs.id === targetId);
  }
  if (clean.startsWith('.')) {
    const targetClass = clean.slice(1);
    return findElementByPredicate(root, (el) =>
      (el.attrs.class ?? '').split(/\s+/).includes(targetClass)
    );
  }
  const targetTag = clean.toLowerCase();
  return findElementByPredicate(root, (el) => el.tag === targetTag);
}

interface RenderMdState {
  readonly stripTags: Set<string>;
  readonly inPre: boolean;
  readonly listDepth: number;
}

function renderInlineChildren(nodes: readonly HtmlNode[], state: RenderMdState): string {
  let out = '';
  for (const node of nodes) {
    out += renderNodeToMd(node, state);
  }
  return out;
}

function renderTableToMd(tableNode: HtmlElementNode, state: RenderMdState): string {
  const rows: HtmlElementNode[] = [];
  const collectRows = (n: HtmlElementNode): void => {
    for (const c of n.children) {
      if (c.kind !== 'element') continue;
      if (c.tag === 'tr') rows.push(c);
      else if (c.tag === 'thead' || c.tag === 'tbody' || c.tag === 'tfoot') collectRows(c);
    }
  };
  collectRows(tableNode);
  if (rows.length === 0) return '';

  const matrix: string[][] = [];
  for (const row of rows) {
    const cells: string[] = [];
    for (const c of row.children) {
      if (c.kind === 'element' && (c.tag === 'th' || c.tag === 'td')) {
        const cellMd = renderInlineChildren(c.children, state)
          .replace(/\r?\n+/g, ' ')
          .replace(/\|/g, '\\|')
          .trim();
        cells.push(cellMd);
      }
    }
    if (cells.length > 0) matrix.push(cells);
  }
  if (matrix.length === 0) return '';

  const colCount = Math.max(...matrix.map((r) => r.length));
  const normalizeRow = (r: string[]): string => {
    const padded = [...r];
    while (padded.length < colCount) padded.push('');
    return `| ${padded.join(' | ')} |`;
  };

  const lines: string[] = [
    normalizeRow(matrix[0]!),
    `| ${Array.from({ length: colCount }, () => '---').join(' | ')} |`,
    ...matrix.slice(1).map(normalizeRow),
  ];
  return `\n\n${lines.join('\n')}\n\n`;
}

function renderListToMd(listNode: HtmlElementNode, state: RenderMdState): string {
  const ordered = listNode.tag === 'ol';
  const startAttr = Number.parseInt(listNode.attrs.start ?? '1', 10);
  let index = Number.isFinite(startAttr) ? startAttr : 1;
  const indent = '  '.repeat(state.listDepth);
  const lines: string[] = [];

  for (const child of listNode.children) {
    if (child.kind !== 'element' || child.tag !== 'li') continue;
    const prefix = ordered ? `${index++}. ` : '- ';

    const inlineParts: string[] = [];
    const nestedLists: HtmlElementNode[] = [];
    for (const liChild of child.children) {
      if (liChild.kind === 'element' && (liChild.tag === 'ul' || liChild.tag === 'ol')) {
        nestedLists.push(liChild);
      } else {
        inlineParts.push(
          renderNodeToMd(liChild, { ...state, listDepth: state.listDepth + 1 })
        );
      }
    }

    const liText = inlineParts
      .join('')
      .replace(/^\s+|\s+$/g, '')
      .replace(/\n{2,}/g, `\n${indent}  `);
    lines.push(`${indent}${prefix}${liText}`);

    for (const nested of nestedLists) {
      const renderedNested = renderListToMd(nested, {
        ...state,
        listDepth: state.listDepth + 1,
      }).trimEnd();
      if (renderedNested) {
        lines.push(renderedNested.replace(/^\n+/, ''));
      }
    }
  }

  if (lines.length === 0) return '';
  return state.listDepth === 0 ? `\n\n${lines.join('\n')}\n\n` : `\n${lines.join('\n')}\n`;
}

function wrapInlineCode(text: string): string {
  if (!text.includes('`')) return `\`${text}\``;
  return `\`\` ${text} \`\``;
}

function renderNodeToMd(node: HtmlNode, state: RenderMdState): string {
  if (node.kind === 'text') {
    const decoded = normalizeHtmlEntities(node.value);
    if (state.inPre) return decoded;
    return decoded.replace(/\s+/g, ' ');
  }

  const tag = node.tag;
  if (state.stripTags.has(tag)) return '';

  switch (tag) {
    case 'br':
      return '\n';
    case 'hr':
      return '\n\n---\n\n';
    case 'h1':
    case 'h2':
    case 'h3':
    case 'h4':
    case 'h5':
    case 'h6': {
      const level = Number(tag[1]);
      const text = renderInlineChildren(node.children, state).replace(/\s+/g, ' ').trim();
      if (!text) return '';
      return `\n\n${'#'.repeat(level)} ${text}\n\n`;
    }
    case 'p': {
      const inner = renderInlineChildren(node.children, state).trim();
      if (!inner) return '';
      return `\n\n${inner}\n\n`;
    }
    case 'pre': {
      let lang = '';
      const codeEl = findElementByPredicate(node, (el) => el.tag === 'code');
      if (codeEl) {
        const cls = codeEl.attrs.class ?? '';
        const langMatch = /(?:^|\s)(?:language|lang)-([a-zA-Z0-9_+-]+)/.exec(cls);
        if (langMatch?.[1]) {
          lang = langMatch[1];
        } else if (codeEl.attrs['data-language']) {
          lang = codeEl.attrs['data-language'];
        }
      }
      const rawCode = extractNodePlainText(codeEl ?? node, true)
        .replace(/^\r?\n/, '')
        .replace(/\r?\n$/, '');
      const fence = rawCode.includes('```') ? '````' : '```';
      return `\n\n${fence}${lang}\n${rawCode}\n${fence}\n\n`;
    }
    case 'code': {
      if (state.inPre) {
        return extractNodePlainText(node, true);
      }
      const inline = extractNodePlainText(node, false).trim();
      if (!inline) return '';
      return wrapInlineCode(inline);
    }
    case 'strong':
    case 'b': {
      const inner = renderInlineChildren(node.children, state).trim();
      return inner ? `**${inner}**` : '';
    }
    case 'em':
    case 'i': {
      const inner = renderInlineChildren(node.children, state).trim();
      return inner ? `*${inner}*` : '';
    }
    case 'del':
    case 's': {
      const inner = renderInlineChildren(node.children, state).trim();
      return inner ? `~~${inner}~~` : '';
    }
    case 'a': {
      const href = (node.attrs.href ?? '').trim();
      const text = renderInlineChildren(node.children, state).replace(/\s+/g, ' ').trim();
      if (!href) return text;
      if (!text) return href;
      return `[${text}](${href})`;
    }
    case 'img': {
      const src = (node.attrs.src ?? '').trim();
      if (!src) return '';
      const alt = (node.attrs.alt ?? '').replace(/\]/g, '\\]').trim();
      return `![${alt}](${src})`;
    }
    case 'blockquote': {
      const inner = renderInlineChildren(node.children, state)
        .replace(/\n{3,}/g, '\n\n')
        .trim();
      if (!inner) return '';
      const quoted = inner
        .split('\n')
        .map((line) => (line.trim() ? `> ${line}` : '>'))
        .join('\n');
      return `\n\n${quoted}\n\n`;
    }
    case 'ul':
    case 'ol':
      return renderListToMd(node, state);
    case 'table':
      return renderTableToMd(node, state);
    default: {
      const inner = renderInlineChildren(node.children, state);
      if (!inner.trim()) return '';
      if (BLOCK_HTML_TAGS.has(tag)) {
        return `\n\n${inner.trim()}\n\n`;
      }
      return inner;
    }
  }
}

function escapeYamlScalar(value: string): string {
  return JSON.stringify(value.replace(/\r?\n/g, ' ').trim());
}

export interface HtmlToMarkdownRuntimeOptions extends PrerenderMarkdownOptions {
  readonly url?: string;
  readonly title?: string;
}

/**
 * Converts an HTML string or full SSR HTML document into clean, AI-agent-friendly Markdown
 * with optional YAML frontmatter (`title`, `description`, `url`, `canonical`).
 */
export function htmlToMarkdown(
  html: string,
  options: HtmlToMarkdownRuntimeOptions = {}
): string {
  const rootAst = parseHtmlFragment(html);

  const headEl = findBySelector(rootAst, 'head');
  const titleEl = headEl ? findBySelector(headEl, 'title') : findBySelector(rootAst, 'title');
  const extractedTitle = titleEl
    ? extractNodePlainText(titleEl).replace(/\s+/g, ' ').trim()
    : '';
  const metaTitle = (options.title ?? extractedTitle).trim();

  let metaDescription = '';
  let canonicalUrl = '';
  const searchScope = headEl ?? rootAst;
  const walkHead = (el: HtmlElementNode): void => {
    if (el.tag === 'meta') {
      const name = (el.attrs.name ?? el.attrs.property ?? '').toLowerCase();
      if ((name === 'description' || name === 'og:description') && !metaDescription && el.attrs.content) {
        metaDescription = el.attrs.content.trim();
      }
    } else if (el.tag === 'link') {
      const rel = (el.attrs.rel ?? '').toLowerCase();
      if (rel === 'canonical' && !canonicalUrl && el.attrs.href) {
        canonicalUrl = el.attrs.href.trim();
      }
    }
    for (const c of el.children) {
      if (c.kind === 'element') walkHead(c);
    }
  };
  walkHead(searchScope);

  const bodyEl = findBySelector(rootAst, 'body') ?? rootAst;
  const mainSelector = options.mainSelector ?? 'main';
  let contentRoot: HtmlElementNode | null = null;
  if (mainSelector && mainSelector !== 'body') {
    contentRoot = findBySelector(bodyEl, mainSelector);
    if (!contentRoot && mainSelector === 'main') {
      contentRoot = findBySelector(bodyEl, 'article');
    }
  }
  const targetRoot = contentRoot ?? bodyEl;

  const stripTags = new Set(
    (options.stripTags ?? DEFAULT_MARKDOWN_STRIP_TAGS).map((t) => t.toLowerCase())
  );
  // Ensure head never leaks into markdown if html had no explicit body wrapper
  stripTags.add('head');

  const rawMd = renderInlineChildren(targetRoot.children, {
    stripTags,
    inPre: false,
    listDepth: 0,
  });

  const bodyMd = rawMd
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n[ \t]+/g, (m) => (m.startsWith('\n') ? '\n' : m))
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  if (options.frontmatter === false) {
    return bodyMd ? `${bodyMd}\n` : '';
  }

  const fmLines: string[] = [];
  if (metaTitle) {
    fmLines.push(`title: ${escapeYamlScalar(metaTitle)}`);
  }
  if (metaDescription) {
    fmLines.push(`description: ${escapeYamlScalar(metaDescription)}`);
  }
  if (options.url) {
    const cleanBase = options.baseUrl ? options.baseUrl.replace(/\/+$/, '') : '';
    const fullUrl = cleanBase ? `${cleanBase}${options.url}` : options.url;
    fmLines.push(`url: ${escapeYamlScalar(fullUrl)}`);
  }
  if (canonicalUrl) {
    fmLines.push(`canonical: ${escapeYamlScalar(canonicalUrl)}`);
  }

  if (fmLines.length === 0) {
    return bodyMd ? `${bodyMd}\n` : '';
  }

  const frontmatterBlock = `---\n${fmLines.join('\n')}\n---`;
  return bodyMd ? `${frontmatterBlock}\n\n${bodyMd}\n` : `${frontmatterBlock}\n`;
}
