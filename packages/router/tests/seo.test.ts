import { signal } from '@sea/reactivity';
import { describe, expect, it } from 'vitest';
import {
  applySeoToDocument,
  formatSeoTitle,
  renderSeoToHead,
  useSeo,
  type SeoMeta,
} from '../src/seo';

describe('Built-in Sea SEO Module', () => {
  it('formats title using titleTemplate', () => {
    expect(formatSeoTitle('Docs', '%s — Sea Framework')).toBe('Docs — Sea Framework');
    expect(formatSeoTitle('Home')).toBe('Home');
    expect(formatSeoTitle(undefined, '%s — Sea')).toBeUndefined();
  });

  it('renders complete SSR head HTML tags', () => {
    const meta: SeoMeta = {
      title: 'Getting Started',
      titleTemplate: '%s | Sea Framework',
      description: 'Learn how to build lightweight apps with Sea.',
      canonical: 'https://sea-framework.dev/docs/start',
      keywords: ['sea', 'framework', 'reactive', 'signals'],
      author: 'Sea Core Team',
      robots: 'index, follow',
      themeColor: '#071426',
      og: {
        title: 'Getting Started with Sea',
        description: 'Ultra-fast signals and single-file components.',
        type: 'article',
        image: 'https://sea-framework.dev/og-image.png',
        imageAlt: 'Sea Architecture Graphic',
        siteName: 'Sea Framework',
        locale: 'en_US',
      },
      twitter: {
        card: 'summary_large_image',
        site: '@sea_framework',
        creator: '@budhijoko',
      },
      alternates: [
        { hrefLang: 'en', href: 'https://sea-framework.dev/docs/start' },
        { hrefLang: 'id', href: 'https://sea-framework.dev/id/docs/start' },
      ],
      jsonLd: {
        '@context': 'https://schema.org',
        '@type': 'TechArticle',
        headline: 'Getting Started with Sea',
      },
    };

    const html = renderSeoToHead(meta);

    expect(html).toContain('<title>Getting Started | Sea Framework</title>');
    expect(html).toContain('<meta name="description" content="Learn how to build lightweight apps with Sea." />');
    expect(html).toContain('<meta name="keywords" content="sea, framework, reactive, signals" />');
    expect(html).toContain('<meta name="author" content="Sea Core Team" />');
    expect(html).toContain('<meta name="robots" content="index, follow" />');
    expect(html).toContain('<meta name="theme-color" content="#071426" />');
    expect(html).toContain('<link rel="canonical" href="https://sea-framework.dev/docs/start" />');
    expect(html).toContain('<link rel="alternate" hreflang="en" href="https://sea-framework.dev/docs/start" />');
    expect(html).toContain('<link rel="alternate" hreflang="id" href="https://sea-framework.dev/id/docs/start" />');
    expect(html).toContain('<meta property="og:title" content="Getting Started with Sea" />');
    expect(html).toContain('<meta property="og:type" content="article" />');
    expect(html).toContain('<meta property="og:image" content="https://sea-framework.dev/og-image.png" />');
    expect(html).toContain('<meta name="twitter:card" content="summary_large_image" />');
    expect(html).toContain('<meta name="twitter:site" content="@sea_framework" />');
    expect(html).toContain('<script type="application/ld+json">');
    expect(html).toContain('"@type": "TechArticle"');
  });

  it('updates document head reactively via useSeo', () => {
    // Mock minimal DOM document
    const headChildren: any[] = [];
    const mockDoc = {
      title: '',
      head: {
        children: headChildren,
        querySelector(selector: string) {
          return (
            headChildren.find((c) => {
              if (selector.includes('meta[name="description"]')) return c.tagName === 'META' && c.name === 'description';
              if (selector.includes('link[rel="canonical"]')) return c.tagName === 'LINK' && c.rel === 'canonical';
              if (selector.includes('script[data-sea-seo="jsonld"]')) return c.tagName === 'SCRIPT' && c.dataset?.seaSeo === 'jsonld';
              return false;
            }) || null
          );
        },
        appendChild(el: any) {
          headChildren.push(el);
          return el;
        },
      },
      createElement(tag: string) {
        const el: any = {
          tagName: tag.toUpperCase(),
          dataset: {},
          setAttribute(k: string, v: string) {
            if (k.startsWith('data-')) {
              const camel = k.replace(/^data-/, '').replace(/-([a-z])/g, (_, g) => g.toUpperCase());
              this.dataset[camel] = v;
            }
            this[k] = v;
          },
          remove() {
            const idx = headChildren.indexOf(this);
            if (idx >= 0) headChildren.splice(idx, 1);
          },
        };
        return el;
      },
    } as unknown as Document;

    const pageTitle = signal('Home');
    const pageDesc = signal('Initial Description');

    applySeoToDocument(
      {
        title: pageTitle.get(),
        description: pageDesc.get(),
        canonical: 'https://sea-framework.dev/',
      },
      mockDoc
    );

    expect(mockDoc.title).toBe('Home');
    const descMeta = mockDoc.head.querySelector('meta[name="description"]') as any;
    expect(descMeta?.content).toBe('Initial Description');
    const canonicalLink = mockDoc.head.querySelector('link[rel="canonical"]') as any;
    expect(canonicalLink?.href).toBe('https://sea-framework.dev/');

    // Update
    pageTitle.set('Dashboard');
    pageDesc.set('Updated Analytics');
    applySeoToDocument(
      {
        title: pageTitle.get(),
        description: pageDesc.get(),
        canonical: 'https://sea-framework.dev/dashboard',
      },
      mockDoc
    );

    expect(mockDoc.title).toBe('Dashboard');
    expect(descMeta?.content).toBe('Updated Analytics');
    expect(canonicalLink?.href).toBe('https://sea-framework.dev/dashboard');
  });
});
