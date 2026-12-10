import {
  DEFAULT_ICON_ATTRS,
  defineIcon,
  Icon,
  renderIconSvg,
  ssrIcon,
  type IconAttrs,
  type IconNode,
  type IconNodeTuple,
  type IconProps,
  type MaybeAccessor,
  type SeaIconComponent,
} from './index';

export interface LucideIconDescriptor {
  readonly iconNode?: IconNode;
  readonly icon?: IconNode;
  readonly name?: string;
  readonly displayName?: string;
  readonly defaultAttrs?: IconAttrs;
}

export interface LucideReactForwardRefLike {
  readonly $$typeof?: unknown;
  readonly displayName?: string;
  readonly name?: string;
  readonly iconNode?: IconNode;
  readonly __iconNode?: IconNode;
  readonly render?: (props: Record<string, unknown>, ref: unknown) => unknown;
}

export type LucideIconInput =
  | IconNode
  | LucideIconDescriptor
  | LucideReactForwardRefLike
  | ((...args: unknown[]) => unknown);

function isIconNodeArray(value: unknown): value is IconNode {
  return (
    Array.isArray(value) &&
    value.every((item) => Array.isArray(item) && typeof item[0] === 'string')
  );
}

function readNodeFromElement(el: unknown): IconNode | null {
  if (!el || typeof el !== 'object') return null;
  const props = (el as { props?: Record<string, unknown> }).props;
  if (!props || typeof props !== 'object') return null;
  if (isIconNodeArray(props.icon)) return props.icon;
  if (
    props.icon &&
    typeof props.icon === 'object' &&
    isIconNodeArray((props.icon as { node?: unknown }).node)
  ) {
    return (props.icon as { node: IconNode }).node;
  }
  if (isIconNodeArray(props.iconNode)) return props.iconNode;
  return null;
}

export function extractLucideNode(input: LucideIconInput): {
  iconNode: IconNode;
  inferredName?: string;
  defaultAttrs?: IconAttrs;
} {
  if (isIconNodeArray(input)) {
    return { iconNode: input };
  }

  if (input && typeof input === 'object') {
    const obj = input as LucideIconDescriptor &
      LucideReactForwardRefLike & { readonly node?: IconNode };
    const inferredName = obj.displayName || obj.name;
    if (isIconNodeArray(obj.iconNode)) {
      return { iconNode: obj.iconNode, inferredName, defaultAttrs: obj.defaultAttrs };
    }
    if (isIconNodeArray(obj.node)) {
      return { iconNode: obj.node, inferredName, defaultAttrs: obj.defaultAttrs };
    }
    if (isIconNodeArray(obj.icon)) {
      return { iconNode: obj.icon, inferredName, defaultAttrs: obj.defaultAttrs };
    }
    if (isIconNodeArray(obj.__iconNode)) {
      return { iconNode: obj.__iconNode, inferredName, defaultAttrs: obj.defaultAttrs };
    }
    if (typeof obj.render === 'function') {
      try {
        const rendered = obj.render({}, null);
        const extracted = readNodeFromElement(rendered);
        if (extracted) {
          return { iconNode: extracted, inferredName };
        }
      } catch {
        // Fall through to error below
      }
    }
  }

  if (typeof input === 'function') {
    const fnObj = input as LucideReactForwardRefLike & ((props: Record<string, unknown>) => unknown);
    const inferredName = fnObj.displayName || fnObj.name;
    if (isIconNodeArray(fnObj.iconNode)) {
      return { iconNode: fnObj.iconNode, inferredName };
    }
    if (isIconNodeArray(fnObj.__iconNode)) {
      return { iconNode: fnObj.__iconNode, inferredName };
    }
    try {
      const rendered = fnObj({});
      const extracted = readNodeFromElement(rendered);
      if (extracted) {
        return { iconNode: extracted, inferredName };
      }
    } catch {
      // Fall through to error below
    }
  }

  throw new TypeError(
    '@sea/icons/lucide: expected a Lucide IconNode tuple array (from `lucide`) or a Lucide icon export (from `lucide-react`).'
  );
}

export function adaptLucide(
  input: LucideIconInput,
  name?: string,
  defaultAttrs?: IconAttrs
): SeaIconComponent {
  const extracted = extractLucideNode(input);
  const iconName = name || extracted.inferredName || 'LucideIcon';
  return defineIcon(iconName, extracted.iconNode, {
    ...extracted.defaultAttrs,
    ...defaultAttrs,
  });
}

export function createLucideIcon(
  nameOrInput: string | LucideIconInput,
  maybeNodesOrAttrs?: IconNode | IconAttrs,
  defaultAttrs?: IconAttrs
): SeaIconComponent {
  if (typeof nameOrInput === 'string') {
    if (!isIconNodeArray(maybeNodesOrAttrs)) {
      throw new TypeError(
        `@sea/icons/lucide: createLucideIcon("${nameOrInput}", iconNode) requires an IconNode tuple array.`
      );
    }
    return defineIcon(nameOrInput, maybeNodesOrAttrs, defaultAttrs);
  }
  return adaptLucide(
    nameOrInput,
    undefined,
    !Array.isArray(maybeNodesOrAttrs) ? (maybeNodesOrAttrs as IconAttrs | undefined) : defaultAttrs
  );
}

export function createLucideIcons<T extends Record<string, LucideIconInput>>(
  iconsMap: T,
  defaultAttrs?: IconAttrs
): { [K in keyof T]: SeaIconComponent } {
  const out: Record<string, SeaIconComponent> = {};
  for (const [key, iconInput] of Object.entries(iconsMap)) {
    out[key] = adaptLucide(iconInput, key, defaultAttrs);
  }
  return out as { [K in keyof T]: SeaIconComponent };
}

export {
  DEFAULT_ICON_ATTRS,
  defineIcon,
  Icon,
  renderIconSvg,
  ssrIcon,
  type IconAttrs,
  type IconNode,
  type IconNodeTuple,
  type IconProps,
  type MaybeAccessor,
  type SeaIconComponent,
};
