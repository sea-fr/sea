import { getHydrationScope, listen, setAttr } from '@sea/dom';
import { effect } from '@sea/reactivity';
import { escapeAttr, escapeHtml } from '@sea/shared';

const SVG_NS = 'http://www.w3.org/2000/svg';

export type IconAttrs = Record<string, string | number | boolean | undefined>;
export type IconNodeTuple = readonly [tag: string, attrs: IconAttrs];
export type IconNode = ReadonlyArray<IconNodeTuple>;
export type MaybeAccessor<T> = T | (() => T);

export interface IconProps {
  readonly nodes?: MaybeAccessor<IconNode>;
  readonly iconNode?: MaybeAccessor<IconNode>;
  readonly size?: MaybeAccessor<number | string | undefined>;
  readonly width?: MaybeAccessor<number | string | undefined>;
  readonly height?: MaybeAccessor<number | string | undefined>;
  readonly color?: MaybeAccessor<string | undefined>;
  readonly stroke?: MaybeAccessor<string | undefined>;
  readonly fill?: MaybeAccessor<string | undefined>;
  readonly strokeWidth?: MaybeAccessor<number | string | undefined>;
  readonly 'stroke-width'?: MaybeAccessor<number | string | undefined>;
  readonly absoluteStrokeWidth?: MaybeAccessor<boolean | undefined>;
  readonly strokeLinecap?: MaybeAccessor<'butt' | 'round' | 'square' | 'inherit' | undefined>;
  readonly strokeLinejoin?: MaybeAccessor<'miter' | 'round' | 'bevel' | 'inherit' | undefined>;
  readonly viewBox?: MaybeAccessor<string | undefined>;
  readonly class?: MaybeAccessor<string | string[] | Record<string, boolean> | undefined>;
  readonly className?: MaybeAccessor<string | undefined>;
  readonly style?: MaybeAccessor<string | Record<string, unknown> | undefined>;
  readonly title?: MaybeAccessor<string | undefined>;
  readonly ariaLabel?: MaybeAccessor<string | undefined>;
  readonly 'aria-label'?: MaybeAccessor<string | undefined>;
  readonly ariaHidden?: MaybeAccessor<boolean | 'true' | 'false' | undefined>;
  readonly 'aria-hidden'?: MaybeAccessor<boolean | 'true' | 'false' | undefined>;
  readonly role?: MaybeAccessor<string | undefined>;
  readonly [attr: string]: unknown;
}

export type SeaIconComponent<P extends IconProps = Omit<IconProps, 'nodes' | 'iconNode'>> = ((
  props?: P
) => SVGSVGElement) & {
  readonly iconName: string;
  readonly iconNode: IconNode;
};

export const DEFAULT_ICON_ATTRS: Readonly<Record<string, string | number>> = {
  xmlns: SVG_NS,
  width: 24,
  height: 24,
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  'stroke-width': 2,
  'stroke-linecap': 'round',
  'stroke-linejoin': 'round',
};

const RESERVED_PROPS = new Set([
  'nodes',
  'iconNode',
  'size',
  'width',
  'height',
  'color',
  'stroke',
  'fill',
  'strokeWidth',
  'stroke-width',
  'absoluteStrokeWidth',
  'strokeLinecap',
  'stroke-linecap',
  'strokeLinejoin',
  'stroke-linejoin',
  'viewBox',
  'class',
  'className',
  'style',
  'title',
  'ariaLabel',
  'aria-label',
  'ariaHidden',
  'aria-hidden',
  'role',
  'children',
]);

const VALID_TAG_RE = /^[a-zA-Z][a-zA-Z0-9:-]*$/;
const VALID_ATTR_RE = /^[a-zA-Z_:][a-zA-Z0-9_.:-]*$/;

function unwrap<T>(val: MaybeAccessor<T>): T {
  return typeof val === 'function' ? (val as () => T)() : val;
}

function readProp<T>(props: Record<string, unknown>, key: string): T | undefined {
  if (!(key in props)) return undefined;
  return unwrap(props[key] as MaybeAccessor<T | undefined>);
}

function computeStrokeWidth(
  rawStrokeWidth: number | string | undefined,
  rawSize: number | string | undefined,
  absolute: boolean | undefined,
  fallback: string | number = 2
): string | number {
  const base = rawStrokeWidth ?? fallback;
  if (!absolute) return base;
  const numericStroke = Number(base);
  const numericSize = Number(rawSize ?? 24);
  if (Number.isFinite(numericStroke) && Number.isFinite(numericSize) && numericSize > 0) {
    return Number(((numericStroke * 24) / numericSize).toFixed(4));
  }
  return base;
}

function mergeClassValues(
  baseClass: unknown,
  propClass: unknown,
  propClassName: unknown
): string | unknown[] | Record<string, boolean> | undefined {
  const parts: Array<string | unknown[] | Record<string, boolean>> = [];
  if (baseClass) parts.push(baseClass as string);
  if (propClass) parts.push(propClass as string | unknown[] | Record<string, boolean>);
  if (propClassName) parts.push(propClassName as string);
  if (parts.length === 0) return undefined;
  if (parts.length === 1) return parts[0];
  return parts;
}

function renderSvgChildren(svg: SVGSVGElement, nodes: IconNode, titleText?: string): void {
  while (svg.firstChild) {
    svg.removeChild(svg.firstChild);
  }
  if (titleText) {
    const titleEl = document.createElementNS(SVG_NS, 'title');
    titleEl.textContent = titleText;
    svg.appendChild(titleEl);
  }
  for (const tuple of nodes) {
    if (!Array.isArray(tuple) || tuple.length < 2) continue;
    const [tag, attrs] = tuple;
    if (!VALID_TAG_RE.test(tag)) continue;
    const child = document.createElementNS(SVG_NS, tag);
    if (attrs && typeof attrs === 'object') {
      for (const [k, v] of Object.entries(attrs)) {
        if (k === 'key' || v === undefined || v === null || v === false) continue;
        child.setAttribute(k, v === true ? '' : String(v));
      }
    }
    svg.appendChild(child);
  }
}

function resolveAccessibleProps(
  props: Record<string, unknown>,
  defaultAttrs?: IconAttrs
): {
  titleText: string | undefined;
  ariaLabel: string | undefined;
  ariaHidden: boolean | string | undefined;
  role: string | undefined;
} {
  const titleText = readProp<string>(props, 'title');
  const explicitAriaLabel =
    readProp<string>(props, 'ariaLabel') ??
    readProp<string>(props, 'aria-label') ??
    (typeof defaultAttrs?.['aria-label'] === 'string' ? defaultAttrs['aria-label'] : undefined);
  const rawDefaultHidden = defaultAttrs?.['aria-hidden'];
  const explicitAriaHidden =
    'ariaHidden' in props
      ? readProp<boolean | 'true' | 'false'>(props, 'ariaHidden')
      : 'aria-hidden' in props
        ? readProp<boolean | 'true' | 'false'>(props, 'aria-hidden')
        : typeof rawDefaultHidden === 'boolean' || typeof rawDefaultHidden === 'string'
          ? rawDefaultHidden
          : undefined;
  const explicitRole =
    readProp<string>(props, 'role') ??
    (typeof defaultAttrs?.role === 'string' ? defaultAttrs.role : undefined);

  const hasAccessibleName = Boolean(explicitAriaLabel || titleText);
  const ariaHidden =
    explicitAriaHidden !== undefined ? explicitAriaHidden : hasAccessibleName ? undefined : true;
  const role = explicitRole ?? (hasAccessibleName ? 'img' : undefined);

  return {
    titleText,
    ariaLabel: explicitAriaLabel,
    ariaHidden,
    role,
  };
}

function serializeSvgAttr(name: string, value: unknown): string {
  if (!VALID_ATTR_RE.test(name)) return '';
  if (name.toLowerCase().startsWith('aria-')) {
    if (value === null || value === undefined) return '';
    if (typeof value === 'boolean') return ` ${name}="${value ? 'true' : 'false'}"`;
  }
  if (value === null || value === undefined || value === false) return '';
  if (value === true) return ` ${name}=""`;
  return ` ${name}="${escapeAttr(String(value))}"`;
}

export function renderIconSvg(
  nodes: IconNode,
  props: IconProps = {},
  defaultAttrs?: IconAttrs
): string {
  const record = props as Record<string, unknown>;
  const size = readProp<number | string>(record, 'size');
  const width =
    readProp<number | string>(record, 'width') ?? size ?? defaultAttrs?.width ?? DEFAULT_ICON_ATTRS.width;
  const height =
    readProp<number | string>(record, 'height') ??
    size ??
    defaultAttrs?.height ??
    DEFAULT_ICON_ATTRS.height;
  const stroke =
    readProp<string>(record, 'color') ??
    readProp<string>(record, 'stroke') ??
    defaultAttrs?.stroke ??
    DEFAULT_ICON_ATTRS.stroke;
  const fill = readProp<string>(record, 'fill') ?? defaultAttrs?.fill ?? DEFAULT_ICON_ATTRS.fill;
  const strokeWidth = computeStrokeWidth(
    readProp<number | string>(record, 'strokeWidth') ?? readProp<number | string>(record, 'stroke-width'),
    size ?? (typeof width === 'number' || typeof width === 'string' ? width : undefined),
    readProp<boolean>(record, 'absoluteStrokeWidth'),
    defaultAttrs?.['stroke-width'] as string | number | undefined
  );
  const strokeLinecap =
    readProp<string>(record, 'strokeLinecap') ??
    readProp<string>(record, 'stroke-linecap') ??
    defaultAttrs?.['stroke-linecap'] ??
    DEFAULT_ICON_ATTRS['stroke-linecap'];
  const strokeLinejoin =
    readProp<string>(record, 'strokeLinejoin') ??
    readProp<string>(record, 'stroke-linejoin') ??
    defaultAttrs?.['stroke-linejoin'] ??
    DEFAULT_ICON_ATTRS['stroke-linejoin'];
  const viewBox =
    readProp<string>(record, 'viewBox') ?? defaultAttrs?.viewBox ?? DEFAULT_ICON_ATTRS.viewBox;

  const mergedClass = mergeClassValues(
    defaultAttrs?.class,
    readProp(record, 'class'),
    readProp(record, 'className')
  );
  const classStr = Array.isArray(mergedClass)
    ? mergedClass.filter(Boolean).join(' ')
    : typeof mergedClass === 'object' && mergedClass !== null
      ? Object.entries(mergedClass)
          .filter(([, active]) => Boolean(active))
          .map(([cls]) => cls)
          .join(' ')
      : mergedClass;

  const styleVal = readProp<string | Record<string, unknown>>(record, 'style') ?? defaultAttrs?.style;
  const styleStr =
    typeof styleVal === 'object' && styleVal !== null
      ? Object.entries(styleVal)
          .filter(([, v]) => v !== null && v !== undefined && v !== false && v !== '')
          .map(([k, v]) => `${k.startsWith('--') ? k : k.replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`)}:${v}`)
          .join(';')
      : styleVal;

  const { titleText, ariaLabel, ariaHidden, role } = resolveAccessibleProps(record, defaultAttrs);

  let attrsOut =
    serializeSvgAttr('xmlns', SVG_NS) +
    serializeSvgAttr('width', width) +
    serializeSvgAttr('height', height) +
    serializeSvgAttr('viewBox', viewBox) +
    serializeSvgAttr('fill', fill) +
    serializeSvgAttr('stroke', stroke) +
    serializeSvgAttr('stroke-width', strokeWidth) +
    serializeSvgAttr('stroke-linecap', strokeLinecap) +
    serializeSvgAttr('stroke-linejoin', strokeLinejoin);

  if (classStr) attrsOut += serializeSvgAttr('class', classStr);
  if (styleStr) attrsOut += serializeSvgAttr('style', styleStr);
  if (role) attrsOut += serializeSvgAttr('role', role);
  if (ariaLabel) attrsOut += serializeSvgAttr('aria-label', ariaLabel);
  if (ariaHidden !== undefined) attrsOut += serializeSvgAttr('aria-hidden', ariaHidden);

  for (const key of Object.keys(record)) {
    if (RESERVED_PROPS.has(key) || /^on[A-Za-z]/.test(key)) continue;
    attrsOut += serializeSvgAttr(key, readProp(record, key));
  }

  let childrenHtml = titleText ? `<title>${escapeHtml(titleText)}</title>` : '';
  for (const tuple of nodes) {
    if (!Array.isArray(tuple) || tuple.length < 2) continue;
    const [tag, attrs] = tuple;
    if (!VALID_TAG_RE.test(tag)) continue;
    let childAttrs = '';
    if (attrs && typeof attrs === 'object') {
      for (const [k, v] of Object.entries(attrs)) {
        if (k === 'key' || v === undefined || v === null || v === false) continue;
        childAttrs += serializeSvgAttr(k, v);
      }
    }
    childrenHtml += `<${tag}${childAttrs} />`;
  }

  return `<svg${attrsOut}>${childrenHtml}</svg>`;
}

export const ssrIcon = renderIconSvg;

export function createSvgIconElement(
  nodesInput: MaybeAccessor<IconNode>,
  props: IconProps = {},
  defaultAttrs?: IconAttrs
): SVGSVGElement {
  const record = props as Record<string, unknown>;

  if (typeof document === 'undefined') {
    const resolvedNodes = unwrap(nodesInput);
    return renderIconSvg(resolvedNodes, props, defaultAttrs) as unknown as SVGSVGElement;
  }

  const scope = getHydrationScope();
  let svg: SVGSVGElement | null = null;
  if (scope) {
    let cur = scope.start.nextSibling;
    while (cur && cur !== scope.end) {
      if (cur.nodeType === 1 && (cur as Element).tagName.toLowerCase() === 'svg') {
        svg = cur as SVGSVGElement;
        break;
      }
      cur = cur.nextSibling;
    }
  }
  const hydrated = Boolean(svg);
  if (!svg) {
    svg = document.createElementNS(SVG_NS, 'svg');
  }

  // Attach on* event listeners cleanly
  for (const key of Object.keys(record)) {
    if (/^on[A-Za-z]/.test(key)) {
      const handler = record[key];
      if (typeof handler === 'function') {
        listen(svg, key.slice(2).toLowerCase(), handler as EventListener);
      }
    }
  }

  let prevNodes: IconNode | null = null;
  let prevTitle: string | undefined;

  effect(() => {
    const resolvedNodes = unwrap(nodesInput);
    const size = readProp<number | string>(record, 'size');
    const width =
      readProp<number | string>(record, 'width') ??
      size ??
      defaultAttrs?.width ??
      DEFAULT_ICON_ATTRS.width;
    const height =
      readProp<number | string>(record, 'height') ??
      size ??
      defaultAttrs?.height ??
      DEFAULT_ICON_ATTRS.height;
    const stroke =
      readProp<string>(record, 'color') ??
      readProp<string>(record, 'stroke') ??
      defaultAttrs?.stroke ??
      DEFAULT_ICON_ATTRS.stroke;
    const fill = readProp<string>(record, 'fill') ?? defaultAttrs?.fill ?? DEFAULT_ICON_ATTRS.fill;
    const strokeWidth = computeStrokeWidth(
      readProp<number | string>(record, 'strokeWidth') ??
        readProp<number | string>(record, 'stroke-width'),
      size ?? (typeof width === 'number' || typeof width === 'string' ? width : undefined),
      readProp<boolean>(record, 'absoluteStrokeWidth'),
      defaultAttrs?.['stroke-width'] as string | number | undefined
    );
    const strokeLinecap =
      readProp<string>(record, 'strokeLinecap') ??
      readProp<string>(record, 'stroke-linecap') ??
      defaultAttrs?.['stroke-linecap'] ??
      DEFAULT_ICON_ATTRS['stroke-linecap'];
    const strokeLinejoin =
      readProp<string>(record, 'strokeLinejoin') ??
      readProp<string>(record, 'stroke-linejoin') ??
      defaultAttrs?.['stroke-linejoin'] ??
      DEFAULT_ICON_ATTRS['stroke-linejoin'];
    const viewBox =
      readProp<string>(record, 'viewBox') ?? defaultAttrs?.viewBox ?? DEFAULT_ICON_ATTRS.viewBox;

    const mergedClass = mergeClassValues(
      defaultAttrs?.class,
      readProp(record, 'class'),
      readProp(record, 'className')
    );
    const styleVal =
      readProp<string | Record<string, unknown>>(record, 'style') ?? defaultAttrs?.style;
    const { titleText, ariaLabel, ariaHidden, role } = resolveAccessibleProps(record, defaultAttrs);

    if (!svg!.hasAttribute('xmlns')) {
      svg!.setAttribute('xmlns', SVG_NS);
    }
    setAttr(svg!, 'width', width);
    setAttr(svg!, 'height', height);
    setAttr(svg!, 'viewBox', viewBox);
    setAttr(svg!, 'fill', fill);
    setAttr(svg!, 'stroke', stroke);
    setAttr(svg!, 'stroke-width', strokeWidth);
    setAttr(svg!, 'stroke-linecap', strokeLinecap);
    setAttr(svg!, 'stroke-linejoin', strokeLinejoin);
    setAttr(svg!, 'class', mergedClass ?? null);
    setAttr(svg!, 'style', styleVal ?? null);
    setAttr(svg!, 'role', role ?? null);
    setAttr(svg!, 'aria-label', ariaLabel ?? null);
    setAttr(svg!, 'aria-hidden', ariaHidden ?? null);

    for (const key of Object.keys(record)) {
      if (RESERVED_PROPS.has(key) || /^on[A-Za-z]/.test(key)) continue;
      setAttr(svg!, key, readProp(record, key));
    }

    if (prevNodes !== resolvedNodes || prevTitle !== titleText) {
      if (!hydrated || prevNodes !== null || prevTitle !== titleText) {
        renderSvgChildren(svg!, resolvedNodes, titleText);
      }
      prevNodes = resolvedNodes;
      prevTitle = titleText;
    }
  });

  return svg;
}

export function Icon(props: IconProps = {}): SVGSVGElement {
  const nodesInput = (): IconNode => {
    const raw =
      'nodes' in props
        ? unwrap(props.nodes)
        : 'iconNode' in props
          ? unwrap(props.iconNode)
          : [];
    return Array.isArray(raw) ? raw : [];
  };
  return createSvgIconElement(nodesInput, props);
}

export function defineIcon(
  name: string,
  iconNode: IconNode,
  defaultAttrs?: IconAttrs
): SeaIconComponent {
  const IconComponent = ((props: Omit<IconProps, 'nodes' | 'iconNode'> = {}) =>
    createSvgIconElement(iconNode, props, defaultAttrs)) as SeaIconComponent;

  Object.defineProperty(IconComponent, 'name', { value: name, configurable: true });
  Object.defineProperty(IconComponent, 'iconName', { value: name, enumerable: true });
  Object.defineProperty(IconComponent, 'iconNode', { value: iconNode, enumerable: true });
  return IconComponent;
}
