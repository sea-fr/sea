import { describe, expect, it } from 'vitest';
import { ssrImage, ssrPicture } from '../src';

describe('SSR Image & Picture Rendering (Zero CLS)', () => {
  it('renders zero-CLS img HTML with aspect-ratio style and lazy loading', () => {
    const html = ssrImage({
      src: '/photo.jpg',
      alt: 'Mountain view',
      width: 1920,
      height: 1080,
    });

    expect(html).toContain('src="/photo.jpg"');
    expect(html).toContain('alt="Mountain view"');
    expect(html).toContain('width="1920"');
    expect(html).toContain('height="1080"');
    expect(html).toContain('loading="lazy"');
    expect(html).toContain('decoding="async"');
    expect(html).toContain('aspect-ratio:1920 / 1080');
    expect(html).toContain('max-width:100%');
  });

  it('renders priority eager loading and fetchpriority high for LCP optimization', () => {
    const html = ssrImage({
      src: '/hero.png',
      alt: 'Hero',
      width: 800,
      height: 400,
      priority: true,
    });

    expect(html).toContain('loading="eager"');
    expect(html).toContain('fetchpriority="high"');
  });

  it('renders responsive srcset and blur-up placeholder in SSR output', () => {
    const html = ssrImage({
      src: '/gallery.webp',
      alt: 'Gallery item',
      width: 600,
      height: 400,
      widths: [300, 600],
      placeholder: 'blur',
      blurDataURL: 'data:image/svg+xml;utf8,<svg></svg>',
    });

    expect(html).toContain('srcset="/gallery.webp?w=300 300w, /gallery.webp?w=600 600w"');
    expect(html).toContain('background-image:url(&quot;data:image/svg+xml;utf8,&lt;svg&gt;&lt;/svg&gt;&quot;)');
  });

  it('renders SSR picture element with modern format sources', () => {
    const html = ssrPicture({
      src: '/banner.jpg',
      alt: 'Banner',
      width: 1200,
      height: 600,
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

    expect(html).toMatch(/^<picture>/);
    expect(html).toContain('<source srcset="/banner.avif" type="image/avif" />');
    expect(html).toContain('<source srcset="/banner.webp" type="image/webp" />');
    expect(html).toContain('<img src="/banner.jpg"');
    expect(html).toMatch(/<\/picture>$/);
  });
});
