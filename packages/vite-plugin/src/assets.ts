import fs from 'node:fs';
import path from 'node:path';
import {
  createSvgPlaceholder,
  generateSrcSet,
  parseImageDimensions,
  type ImageDimensions,
} from '@sea/shared';

const IMAGE_EXTENSIONS = new Set([
  '.png',
  '.jpg',
  '.jpeg',
  '.webp',
  '.avif',
  '.gif',
  '.svg',
]);

const MIME_MAP: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
};

export interface OptimizedImageMetadata {
  readonly src: string;
  readonly width?: number;
  readonly height?: number;
  readonly aspectRatio?: number;
  readonly type?: ImageDimensions['type'];
  readonly blurDataURL?: string;
  readonly srcset?: string;
}

export function isImageAssetQuery(id: string): boolean {
  const qIdx = id.indexOf('?');
  if (qIdx === -1) return false;
  const clean = id.slice(0, qIdx);
  const ext = path.extname(clean).toLowerCase();
  if (!IMAGE_EXTENSIONS.has(ext)) return false;

  const query = id.slice(qIdx + 1);
  const params = new URLSearchParams(query);
  return (
    params.has('optimize') ||
    params.has('meta') ||
    params.has('lqip') ||
    params.has('w') ||
    params.has('webp') ||
    params.has('inline')
  );
}

export function extractOptimizedImageMetadata(
  absPath: string,
  publicSrc: string,
  queryStr = ''
): OptimizedImageMetadata {
  const ext = path.extname(absPath).toLowerCase();
  const params = new URLSearchParams(queryStr);

  if (!fs.existsSync(absPath)) {
    return { src: publicSrc };
  }

  const buffer = fs.readFileSync(absPath);
  const dims = parseImageDimensions(buffer);

  if (params.has('inline')) {
    const mime = MIME_MAP[ext] ?? 'application/octet-stream';
    const dataUri =
      ext === '.svg'
        ? `data:image/svg+xml;utf8,${encodeURIComponent(buffer.toString('utf8'))}`
        : `data:${mime};base64,${buffer.toString('base64')}`;
    return {
      src: dataUri,
      width: dims?.width,
      height: dims?.height,
      aspectRatio: dims?.aspectRatio,
      type: dims?.type,
    };
  }

  const widthsParam = params.get('w');
  let srcset: string | undefined;
  if (widthsParam) {
    const widths = widthsParam
      .split(',')
      .map((w) => parseInt(w.trim(), 10))
      .filter((w) => !Number.isNaN(w) && w > 0);
    if (widths.length > 0) {
      srcset = generateSrcSet(publicSrc, widths);
    }
  } else if (params.has('optimize') && dims && dims.width > 0) {
    const standardWidths = [640, 750, 828, 1080, 1200, 1920].filter(
      (w) => w <= dims.width
    );
    if (standardWidths.length > 0) {
      srcset = generateSrcSet(publicSrc, standardWidths);
    }
  }

  let blurDataURL: string | undefined;
  if ((params.has('optimize') || params.has('lqip')) && dims) {
    blurDataURL = createSvgPlaceholder(dims.width, dims.height);
  }

  return {
    src: publicSrc,
    width: dims?.width,
    height: dims?.height,
    aspectRatio: dims?.aspectRatio,
    type: dims?.type,
    blurDataURL,
    srcset,
  };
}

export function generateOptimizedImageModule(
  id: string,
  projectRoot: string
): string | null {
  const qIdx = id.indexOf('?');
  if (qIdx === -1) return null;
  const cleanId = id.slice(0, qIdx);
  const queryStr = id.slice(qIdx + 1);
  if (!fs.existsSync(cleanId)) return null;

  const relPath = '/' + path.relative(projectRoot, cleanId).replace(/\\/g, '/');
  const meta = extractOptimizedImageMetadata(cleanId, relPath, queryStr);

  if (new URLSearchParams(queryStr).has('inline')) {
    return `export default ${JSON.stringify(meta.src)};\nexport const metadata = ${JSON.stringify(meta)};`;
  }

  return `export default ${JSON.stringify(meta)};\nexport const src = ${JSON.stringify(meta.src)};\nexport const width = ${JSON.stringify(meta.width ?? null)};\nexport const height = ${JSON.stringify(meta.height ?? null)};\nexport const aspectRatio = ${JSON.stringify(meta.aspectRatio ?? null)};\nexport const blurDataURL = ${JSON.stringify(meta.blurDataURL ?? null)};\nexport const srcset = ${JSON.stringify(meta.srcset ?? null)};`;
}
