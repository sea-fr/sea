export interface ImageDimensions {
  readonly width: number;
  readonly height: number;
  readonly type: 'png' | 'jpeg' | 'webp' | 'gif' | 'avif' | 'svg';
  readonly aspectRatio: number;
}

/**
 * Pure TypeScript binary dimension parser for PNG, JPEG, WebP, GIF, AVIF, and SVG.
 * Operates without any native binary dependencies (e.g. sharp/libvips).
 */
export function parseImageDimensions(
  data: Uint8Array | ArrayLike<number> | string
): ImageDimensions | null {
  if (typeof data === 'string') {
    return parseSvgString(data);
  }

  const b =
    data instanceof Uint8Array
      ? data
      : new Uint8Array(Array.from(data as ArrayLike<number>));
  if (b.length < 8) return null;

  // 1. PNG
  if (
    b[0] === 0x89 &&
    b[1] === 0x50 &&
    b[2] === 0x4e &&
    b[3] === 0x47 &&
    b[4] === 0x0d &&
    b[5] === 0x0a &&
    b[6] === 0x1a &&
    b[7] === 0x0a
  ) {
    if (b.length >= 24) {
      const width = ((b[16]! << 24) | (b[17]! << 16) | (b[18]! << 8) | b[19]!) >>> 0;
      const height = ((b[20]! << 24) | (b[21]! << 16) | (b[22]! << 8) | b[23]!) >>> 0;
      if (width > 0 && height > 0) {
        return { width, height, type: 'png', aspectRatio: width / height };
      }
    }
    return null;
  }

  // 2. GIF
  if (
    b[0] === 0x47 &&
    b[1] === 0x49 &&
    b[2] === 0x46 &&
    b[3] === 0x38 &&
    (b[4] === 0x37 || b[4] === 0x39) &&
    b[5] === 0x61
  ) {
    if (b.length >= 10) {
      const width = b[6]! | (b[7]! << 8);
      const height = b[8]! | (b[9]! << 8);
      if (width > 0 && height > 0) {
        return { width, height, type: 'gif', aspectRatio: width / height };
      }
    }
    return null;
  }

  // 3. JPEG
  if (b[0] === 0xff && b[1] === 0xd8) {
    let offset = 2;
    while (offset < b.length) {
      if (b[offset] !== 0xff) {
        offset++;
        continue;
      }
      while (offset < b.length && b[offset] === 0xff) {
        offset++;
      }
      if (offset >= b.length) break;
      const marker = b[offset++]!;
      if (marker === 0xd9 || marker === 0xda) break; // EOI or SOS
      if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue; // TEM or RSTn
      if (offset + 1 >= b.length) break;
      const len = (b[offset]! << 8) | b[offset + 1]!;
      if (
        (marker >= 0xc0 && marker <= 0xc3) ||
        (marker >= 0xc5 && marker <= 0xc7) ||
        (marker >= 0xc9 && marker <= 0xcb) ||
        (marker >= 0xcd && marker <= 0xcf)
      ) {
        if (offset + 6 < b.length) {
          const height = (b[offset + 3]! << 8) | b[offset + 4]!;
          const width = (b[offset + 5]! << 8) | b[offset + 6]!;
          if (width > 0 && height > 0) {
            return { width, height, type: 'jpeg', aspectRatio: width / height };
          }
        }
      }
      offset += len;
    }
    return null;
  }

  // 4. WebP: RIFF....WEBP
  if (
    b[0] === 0x52 &&
    b[1] === 0x49 &&
    b[2] === 0x46 &&
    b[3] === 0x46 &&
    b.length >= 16 &&
    b[8] === 0x57 &&
    b[9] === 0x45 &&
    b[10] === 0x42 &&
    b[11] === 0x50
  ) {
    const chunkType = String.fromCharCode(b[12]!, b[13]!, b[14]!, b[15]!);
    if (chunkType === 'VP8 ' && b.length >= 30) {
      if (b[23] === 0x9d && b[24] === 0x01 && b[25] === 0x2a) {
        const width = (b[26]! | (b[27]! << 8)) & 0x3fff;
        const height = (b[28]! | (b[29]! << 8)) & 0x3fff;
        if (width > 0 && height > 0) {
          return { width, height, type: 'webp', aspectRatio: width / height };
        }
      }
    } else if (chunkType === 'VP8L' && b.length >= 25) {
      if (b[20] === 0x2f) {
        const b0 = b[21]!;
        const b1 = b[22]!;
        const b2 = b[23]!;
        const b3 = b[24]!;
        const width = 1 + (((b1 & 0x3f) << 8) | b0);
        const height = 1 + (((b3 & 0x0f) << 10) | (b2 << 2) | ((b1 & 0xc0) >> 6));
        if (width > 0 && height > 0) {
          return { width, height, type: 'webp', aspectRatio: width / height };
        }
      }
    } else if (chunkType === 'VP8X' && b.length >= 30) {
      const width = 1 + (b[24]! | (b[25]! << 8) | (b[26]! << 16));
      const height = 1 + (b[27]! | (b[28]! << 8) | (b[29]! << 16));
      if (width > 0 && height > 0) {
        return { width, height, type: 'webp', aspectRatio: width / height };
      }
    }
    return null;
  }

  // 5. AVIF / ISOBMFF
  if (
    b.length >= 16 &&
    b[4] === 0x66 &&
    b[5] === 0x74 &&
    b[6] === 0x79 &&
    b[7] === 0x70
  ) {
    let offset = 0;
    while (offset + 8 <= b.length) {
      const boxSize =
        ((b[offset]! << 24) | (b[offset + 1]! << 16) | (b[offset + 2]! << 8) | b[offset + 3]!) >>> 0;
      const boxType = String.fromCharCode(
        b[offset + 4]!,
        b[offset + 5]!,
        b[offset + 6]!,
        b[offset + 7]!
      );
      if (boxType === 'ispe' && offset + 20 <= b.length) {
        const width =
          ((b[offset + 12]! << 24) |
            (b[offset + 13]! << 16) |
            (b[offset + 14]! << 8) |
            b[offset + 15]!) >>> 0;
        const height =
          ((b[offset + 16]! << 24) |
            (b[offset + 17]! << 16) |
            (b[offset + 18]! << 8) |
            b[offset + 19]!) >>> 0;
        if (width > 0 && height > 0) {
          return { width, height, type: 'avif', aspectRatio: width / height };
        }
      }
      if (boxType === 'meta') {
        offset += 12;
        continue;
      }
      if (boxType === 'iprp' || boxType === 'ipco') {
        offset += 8;
        continue;
      }
      if (boxSize <= 0) break;
      offset += boxSize;
    }
    return null;
  }

  // 6. SVG check in Uint8Array
  try {
    const text = new TextDecoder('utf-8', { fatal: false }).decode(b.subarray(0, 4096));
    return parseSvgString(text);
  } catch {
    return null;
  }
}

function parseSvgString(text: string): ImageDimensions | null {
  if (!text.includes('<svg')) return null;

  const viewBoxMatch = /viewBox=["']\s*([-\d.]+)\s+([-\d.]+)\s+([-\d.]+)\s+([-\d.]+)\s*["']/i.exec(
    text
  );
  if (viewBoxMatch) {
    const width = parseFloat(viewBoxMatch[3]!);
    const height = parseFloat(viewBoxMatch[4]!);
    if (width > 0 && height > 0) {
      return { width, height, type: 'svg', aspectRatio: width / height };
    }
  }

  const widthMatch = /width=["']([\d.]+)(?:px)?["']/i.exec(text);
  const heightMatch = /height=["']([\d.]+)(?:px)?["']/i.exec(text);
  if (widthMatch && heightMatch) {
    const width = parseFloat(widthMatch[1]!);
    const height = parseFloat(heightMatch[1]!);
    if (width > 0 && height > 0) {
      return { width, height, type: 'svg', aspectRatio: width / height };
    }
  }

  return null;
}

/**
 * Creates an ultra-lightweight SVG placeholder data URI for LQIP blur-up transitions.
 */
export function createSvgPlaceholder(
  width: number,
  height: number,
  blurColor = '#e2e8f0'
): string {
  const safeW = Math.max(1, Math.round(width));
  const safeH = Math.max(1, Math.round(height));
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${safeW} ${safeH}"><filter id="b" color-interpolation-filters="sRGB"><feGaussianBlur stdDeviation="20"/><feColorMatrix type="matrix" values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 18 -7"/></filter><rect width="100%" height="100%" fill="${blurColor}"/><rect width="100%" height="100%" fill="${blurColor}" filter="url(#b)" opacity="0.6"/></svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

/**
 * Generates responsive srcset attribute string for given source and target widths.
 */
export function generateSrcSet(
  src: string,
  widths: readonly number[] = [640, 750, 828, 1080, 1200, 1920]
): string {
  if (!widths || widths.length === 0) return '';
  return widths
    .map((w) => {
      const sep = src.includes('?') ? '&' : '?';
      return `${src}${sep}w=${w} ${w}w`;
    })
    .join(', ');
}
