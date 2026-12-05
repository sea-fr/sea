// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { Image, Picture } from '../src';

describe('DOM Image & Picture Components (Zero CLS)', () => {
  it('enforces zero-CLS aspect ratio and lazy loading defaults', () => {
    const img = Image({
      src: '/hero.png',
      alt: 'Hero image',
      width: 1200,
      height: 630,
    });

    expect(img.tagName).toBe('IMG');
    expect(img.src).toContain('/hero.png');
    expect(img.alt).toBe('Hero image');
    expect(img.width).toBe(1200);
    expect(img.height).toBe(630);
    expect(img.loading).toBe('lazy');
    expect(img.decoding).toBe('async');

    // Style enforces aspect-ratio and responsive auto height
    expect(img.style.aspectRatio).toBe('1200 / 630');
    expect(img.style.maxWidth).toBe('100%');
    expect(img.style.height).toBe('auto');
  });

  it('configures high priority preloading when priority is enabled', () => {
    const img = Image({
      src: '/lcp.webp',
      alt: 'Largest Contentful Paint',
      width: 800,
      height: 600,
      priority: true,
    });

    expect(img.loading).toBe('eager');
    expect(img.getAttribute('fetchpriority')).toBe('high');
  });

  it('generates responsive srcset from widths array', () => {
    const img = Image({
      src: '/product.jpg',
      alt: 'Product',
      width: 800,
      height: 800,
      widths: [400, 800, 1200],
      sizes: '(max-width: 768px) 100vw, 50vw',
    });

    expect(img.srcset).toBe(
      '/product.jpg?w=400 400w, /product.jpg?w=800 800w, /product.jpg?w=1200 1200w'
    );
    expect(img.sizes).toBe('(max-width: 768px) 100vw, 50vw');
  });

  it('attaches LQIP blur placeholder and removes it on load', () => {
    let customLoaded = false;
    const blurData = 'data:image/svg+xml;utf8,<svg></svg>';

    const img = Image({
      src: '/banner.png',
      alt: 'Banner',
      width: 600,
      height: 200,
      placeholder: 'blur',
      blurDataURL: blurData,
      onLoad: () => {
        customLoaded = true;
      },
    });

    expect(img.style.backgroundImage).toContain(blurData);

    // Simulate image loaded
    img.dispatchEvent(new Event('load'));
    expect(img.style.backgroundImage).toBe('none');
    expect(customLoaded).toBe(true);
  });

  it('renders Picture with multiple sources and fallback Image', () => {
    const pic = Picture({
      src: '/fallback.jpg',
      alt: 'Responsive Banner',
      width: 1000,
      height: 500,
      sources: [
        {
          srcset: '/banner.avif',
          type: 'image/avif',
        },
        {
          srcset: '/banner.webp',
          type: 'image/webp',
        },
      ],
    });

    expect(pic.tagName).toBe('PICTURE');
    const sources = pic.querySelectorAll('source');
    expect(sources.length).toBe(2);
    expect(sources[0]?.getAttribute('srcset')).toBe('/banner.avif');
    expect(sources[0]?.getAttribute('type')).toBe('image/avif');
    expect(sources[1]?.getAttribute('srcset')).toBe('/banner.webp');
    expect(sources[1]?.getAttribute('type')).toBe('image/webp');

    const img = pic.querySelector('img');
    expect(img).not.toBeNull();
    expect(img!.src).toContain('/fallback.jpg');
    expect(img!.style.aspectRatio).toBe('1000 / 500');
  });
});
