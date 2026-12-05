import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  extractOptimizedImageMetadata,
  generateOptimizedImageModule,
  isImageAssetQuery,
} from '../src';

describe('Vite Plugin Image & Asset Optimization Pipeline', () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    for (const dir of tempDirs) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
    tempDirs.length = 0;
  });

  it('detects asset optimization query parameters accurately', () => {
    expect(isImageAssetQuery('/src/assets/hero.png?optimize')).toBe(true);
    expect(isImageAssetQuery('/src/assets/hero.jpg?w=400,800&lqip')).toBe(true);
    expect(isImageAssetQuery('/src/assets/icon.svg?inline')).toBe(true);
    expect(isImageAssetQuery('/src/assets/hero.png')).toBe(false);
    expect(isImageAssetQuery('/src/App.sea?optimize')).toBe(false);
  });

  it('extracts dimensions, srcset, and LQIP blurDataURL from PNG file', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sea-assets-'));
    tempDirs.push(tmpDir);

    const pngPath = path.join(tmpDir, 'banner.png');
    const pngBytes = Buffer.from([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
      0x00, 0x00, 0x00, 0x0d,
      0x49, 0x48, 0x44, 0x52,
      0x00, 0x00, 0x04, 0xb0, // width: 1200
      0x00, 0x00, 0x02, 0x76, // height: 630
      0x08, 0x06, 0x00, 0x00, 0x00,
    ]);
    fs.writeFileSync(pngPath, pngBytes);

    const meta = extractOptimizedImageMetadata(pngPath, '/assets/banner.png', 'optimize');
    expect(meta.src).toBe('/assets/banner.png');
    expect(meta.width).toBe(1200);
    expect(meta.height).toBe(630);
    expect(meta.aspectRatio).toBeCloseTo(1200 / 630);
    expect(meta.type).toBe('png');
    expect(meta.blurDataURL).toMatch(/^data:image\/svg\+xml;utf8,/);
    expect(meta.srcset).toContain('/assets/banner.png?w=640 640w');
    expect(meta.srcset).toContain('/assets/banner.png?w=1200 1200w');

    const mod = generateOptimizedImageModule(`${pngPath}?w=300,600&lqip`, tmpDir);
    expect(mod).not.toBeNull();
    expect(mod).toContain('export const width = 1200;');
    expect(mod).toContain('export const height = 630;');
    expect(mod).toContain('/banner.png?w=300 300w');
  });

  it('generates data URI module for ?inline queries', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sea-assets-inline-'));
    tempDirs.push(tmpDir);

    const svgPath = path.join(tmpDir, 'logo.svg');
    fs.writeFileSync(
      svgPath,
      '<svg viewBox="0 0 64 64" xmlns="http://www.w3.org/2000/svg"><circle cx="32" cy="32" r="30"/></svg>'
    );

    const mod = generateOptimizedImageModule(`${svgPath}?inline`, tmpDir);
    expect(mod).not.toBeNull();
    expect(mod).toContain('export default "data:image/svg+xml;utf8,');
    expect(mod).toContain('"width":64,"height":64');
  });
});
