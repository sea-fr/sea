import { generateSrcSet } from '@sea/shared';
import { getHydrationScope } from './hydration';

export interface ImageProps {
  readonly src: string;
  readonly alt?: string;
  readonly width?: number | string;
  readonly height?: number | string;
  readonly srcset?: string;
  readonly sizes?: string;
  readonly widths?: readonly number[];
  readonly priority?: boolean;
  readonly loading?: 'lazy' | 'eager';
  readonly decoding?: 'async' | 'sync' | 'auto';
  readonly placeholder?: 'blur' | 'empty';
  readonly blurDataURL?: string;
  readonly class?: string;
  readonly style?: string;
  readonly aspectRatio?: number | string;
  readonly onLoad?: (e: Event) => void;
  readonly onError?: (e: Event) => void;
  readonly [key: string]: unknown;
}

export interface PictureSource {
  readonly srcset: string;
  readonly type?: string;
  readonly media?: string;
  readonly sizes?: string;
  readonly width?: number | string;
  readonly height?: number | string;
}

export interface PictureProps extends ImageProps {
  readonly sources?: readonly PictureSource[];
}

export function Image(props: ImageProps): HTMLImageElement {
  const scope = getHydrationScope();
  let img: HTMLImageElement;
  if (scope) {
    let cur = scope.start.nextSibling;
    while (cur && cur !== scope.end && (cur.nodeType !== 1 || (cur as Element).tagName !== 'IMG')) {
      cur = cur.nextSibling;
    }
    img = (cur as HTMLImageElement) ?? document.createElement('img');
  } else {
    img = document.createElement('img');
  }

  img.src = props.src;
  img.alt = props.alt ?? '';
  if (props.width != null) img.width = Number(props.width);
  if (props.height != null) img.height = Number(props.height);

  const srcset =
    props.srcset ?? (props.widths ? generateSrcSet(props.src, props.widths) : undefined);
  if (srcset) img.srcset = srcset;
  if (props.sizes) img.sizes = props.sizes;

  img.loading = props.priority ? (props.loading ?? 'eager') : (props.loading ?? 'lazy');
  img.decoding = props.decoding ?? 'async';
  if (props.priority) img.setAttribute('fetchpriority', 'high');

  const ar =
    props.aspectRatio ??
    (props.width && props.height ? `${props.width} / ${props.height}` : undefined);
  let st = 'max-width:100%;height:auto;';
  if (ar) st += `aspect-ratio:${ar};`;
  if (props.placeholder === 'blur' && props.blurDataURL) {
    st += `background-image:url("${props.blurDataURL}");background-size:cover;background-position:center;`;
  }
  if (props.style) st += props.style;
  img.style.cssText = st;

  if (props.class) img.className = props.class;

  if (props.onLoad || (props.placeholder === 'blur' && props.blurDataURL)) {
    img.addEventListener('load', (e) => {
      if (props.placeholder === 'blur' && props.blurDataURL) {
        img.style.backgroundImage = 'none';
      }
      props.onLoad?.(e);
    });
  }
  if (props.onError) img.addEventListener('error', props.onError);

  for (const k in props) {
    if (
      k.charCodeAt(0) >= 97 &&
      !/^(src|alt|width|height|srcset|sizes|widths|priority|loading|decoding|placeholder|blurDataURL|class|style|aspectRatio|onLoad|onError)$/.test(
        k
      )
    ) {
      const v = props[k];
      if (v != null) img.setAttribute(k, String(v));
    }
  }

  return img;
}

export function Picture(props: PictureProps): HTMLElement {
  const pic = document.createElement('picture');
  if (props.sources) {
    for (const s of props.sources) {
      const el = document.createElement('source');
      el.srcset = s.srcset;
      if (s.type) el.type = s.type;
      if (s.media) el.media = s.media;
      if (s.sizes) el.sizes = s.sizes;
      if (s.width != null) el.width = Number(s.width);
      if (s.height != null) el.height = Number(s.height);
      pic.appendChild(el);
    }
  }
  pic.appendChild(Image(props));
  return pic;
}
