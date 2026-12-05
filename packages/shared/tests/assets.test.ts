import { describe, expect, it } from 'vitest';
import {
  createSvgPlaceholder,
  generateSrcSet,
  parseImageDimensions,
} from '../src';

describe('Asset & Image Dimension Pipeline', () => {
  it('parses PNG dimensions from raw bytes', () => {
    // Standard PNG header + IHDR chunk with width 800 (0x320) and height 600 (0x258)
    const pngBytes = new Uint8Array([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, // PNG signature
      0x00, 0x00, 0x00, 0x0d, // IHDR chunk length (13)
      0x49, 0x48, 0x44, 0x52, // 'IHDR'
      0x00, 0x00, 0x03, 0x20, // width: 800
      0x00, 0x00, 0x02, 0x58, // height: 600
      0x08, 0x06, 0x00, 0x00, 0x00,
    ]);

    const dims = parseImageDimensions(pngBytes);
    expect(dims).not.toBeNull();
    expect(dims!.type).toBe('png');
    expect(dims!.width).toBe(800);
    expect(dims!.height).toBe(600);
    expect(dims!.aspectRatio).toBeCloseTo(800 / 600);
  });

  it('parses GIF dimensions from raw bytes', () => {
    // GIF89a with width 320 (0x0140 little-endian: 0x40, 0x01) and height 240 (0x00F0 little-endian: 0xF0, 0x00)
    const gifBytes = new Uint8Array([
      0x47, 0x49, 0x46, 0x38, 0x39, 0x61, // GIF89a
      0x40, 0x01, // width: 320
      0xf0, 0x00, // height: 240
    ]);

    const dims = parseImageDimensions(gifBytes);
    expect(dims).not.toBeNull();
    expect(dims!.type).toBe('gif');
    expect(dims!.width).toBe(320);
    expect(dims!.height).toBe(240);
  });

  it('parses JPEG dimensions from raw bytes', () => {
    // SOI + APP0 + SOF0 (0xFF 0xC0) with height 400 (0x0190) and width 600 (0x0258)
    const jpegBytes = new Uint8Array([
      0xff, 0xd8, // SOI
      0xff, 0xe0, 0x00, 0x04, 0x00, 0x00, // APP0 (length 4)
      0xff, 0xc0, 0x00, 0x0b, 0x08, // SOF0
      0x01, 0x90, // height: 400
      0x02, 0x58, // width: 600
      0x03, 0x01, 0x11, 0x00,
    ]);

    const dims = parseImageDimensions(jpegBytes);
    expect(dims).not.toBeNull();
    expect(dims!.type).toBe('jpeg');
    expect(dims!.width).toBe(600);
    expect(dims!.height).toBe(400);
  });

  it('parses WebP VP8X dimensions from raw bytes', () => {
    // RIFF....WEBP + VP8X with width 1024 (0x0003FF) and height 768 (0x0002FF)
    // Note: VP8X stores width - 1 and height - 1 as 24-bit integers
    const webpBytes = new Uint8Array([
      0x52, 0x49, 0x46, 0x46, // 'RIFF'
      0x24, 0x00, 0x00, 0x00, // size
      0x57, 0x45, 0x42, 0x50, // 'WEBP'
      0x56, 0x50, 0x38, 0x58, // 'VP8X'
      0x0a, 0x00, 0x00, 0x00, // chunk size (10)
      0x00, 0x00, 0x00, 0x00, // flags
      0xff, 0x03, 0x00, // width - 1 = 1023 -> 1024
      0xff, 0x02, 0x00, // height - 1 = 767 -> 768
    ]);

    const dims = parseImageDimensions(webpBytes);
    expect(dims).not.toBeNull();
    expect(dims!.type).toBe('webp');
    expect(dims!.width).toBe(1024);
    expect(dims!.height).toBe(768);
  });

  it('parses SVG dimensions from SVG string and viewBox', () => {
    const svg = '<svg viewBox="0 0 1920 1080" xmlns="http://www.w3.org/2000/svg"><rect /></svg>';
    const dims = parseImageDimensions(svg);
    expect(dims).not.toBeNull();
    expect(dims!.type).toBe('svg');
    expect(dims!.width).toBe(1920);
    expect(dims!.height).toBe(1080);
    expect(dims!.aspectRatio).toBeCloseTo(16 / 9);
  });

  it('generates responsive srcset and blur-up placeholder data URIs', () => {
    const srcset = generateSrcSet('/photos/mountain.jpg', [640, 750, 1080]);
    expect(srcset).toBe(
      '/photos/mountain.jpg?w=640 640w, /photos/mountain.jpg?w=750 750w, /photos/mountain.jpg?w=1080 1080w'
    );

    const placeholder = createSvgPlaceholder(800, 600, '#3b82f6');
    expect(placeholder).toMatch(/^data:image\/svg\+xml;utf8,/);
    expect(decodeURIComponent(placeholder)).toContain('viewBox="0 0 800 600"');
    expect(decodeURIComponent(placeholder)).toContain('feGaussianBlur');
  });
});
