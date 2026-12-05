import { effect } from '@sea/reactivity';

export interface OpenGraphMeta {
  title?: string;
  description?: string;
  type?: 'website' | 'article' | 'profile' | 'book' | string;
  url?: string;
  image?: string;
  imageAlt?: string;
  imageWidth?: number | string;
  imageHeight?: number | string;
  siteName?: string;
  locale?: string;
}

export interface TwitterCardMeta {
  card?: 'summary' | 'summary_large_image' | 'app' | 'player';
  site?: string;
  creator?: string;
  title?: string;
  description?: string;
  image?: string;
  imageAlt?: string;
}

export interface AlternateMeta {
  hrefLang: string;
  href: string;
}

export interface SeoMeta {
  title?: string;
  titleTemplate?: string; // e.g. '%s — Sea Framework'
  description?: string;
  canonical?: string;
  robots?: string; // e.g. 'index, follow'
  keywords?: string[] | string;
  author?: string;
  themeColor?: string;
  og?: OpenGraphMeta;
  twitter?: TwitterCardMeta;
  alternates?: AlternateMeta[];
  jsonLd?: Record<string, any> | Array<Record<string, any>>;
}

/**
 * Computes full formatted title applying titleTemplate if present.
 */
export function formatSeoTitle(title?: string, template?: string): string | undefined {
  if (!title) return undefined;
  if (!template) return title;
  return template.replace(/%s/g, title);
}

/**
 * Generates HTML string suitable for embedding into server-side `<head>` during SSR.
 */
export function renderSeoToHead(meta: SeoMeta): string {
  const tags: string[] = [];
  const finalTitle = formatSeoTitle(meta.title, meta.titleTemplate);

  if (finalTitle) {
    tags.push(`<title>${escapeHtml(finalTitle)}</title>`);
  }

  if (meta.description) {
    tags.push(`<meta name="description" content="${escapeHtml(meta.description)}" />`);
  }

  if (meta.keywords) {
    const kw = Array.isArray(meta.keywords) ? meta.keywords.join(', ') : meta.keywords;
    tags.push(`<meta name="keywords" content="${escapeHtml(kw)}" />`);
  }

  if (meta.author) {
    tags.push(`<meta name="author" content="${escapeHtml(meta.author)}" />`);
  }

  if (meta.robots) {
    tags.push(`<meta name="robots" content="${escapeHtml(meta.robots)}" />`);
  }

  if (meta.themeColor) {
    tags.push(`<meta name="theme-color" content="${escapeHtml(meta.themeColor)}" />`);
  }

  if (meta.canonical) {
    tags.push(`<link rel="canonical" href="${escapeHtml(meta.canonical)}" />`);
  }

  if (meta.alternates && meta.alternates.length > 0) {
    for (const alt of meta.alternates) {
      tags.push(`<link rel="alternate" hreflang="${escapeHtml(alt.hrefLang)}" href="${escapeHtml(alt.href)}" />`);
    }
  }

  // OpenGraph tags
  const og = meta.og ?? {};
  const ogTitle = og.title ?? finalTitle;
  const ogDesc = og.description ?? meta.description;
  const ogUrl = og.url ?? meta.canonical;

  if (ogTitle) tags.push(`<meta property="og:title" content="${escapeHtml(ogTitle)}" />`);
  if (ogDesc) tags.push(`<meta property="og:description" content="${escapeHtml(ogDesc)}" />`);
  if (og.type) tags.push(`<meta property="og:type" content="${escapeHtml(og.type)}" />`);
  if (ogUrl) tags.push(`<meta property="og:url" content="${escapeHtml(ogUrl)}" />`);
  if (og.siteName) tags.push(`<meta property="og:site_name" content="${escapeHtml(og.siteName)}" />`);
  if (og.locale) tags.push(`<meta property="og:locale" content="${escapeHtml(og.locale)}" />`);
  if (og.image) {
    tags.push(`<meta property="og:image" content="${escapeHtml(og.image)}" />`);
    if (og.imageAlt) tags.push(`<meta property="og:image:alt" content="${escapeHtml(og.imageAlt)}" />`);
    if (og.imageWidth) tags.push(`<meta property="og:image:width" content="${escapeHtml(String(og.imageWidth))}" />`);
    if (og.imageHeight) tags.push(`<meta property="og:image:height" content="${escapeHtml(String(og.imageHeight))}" />`);
  }

  // Twitter cards
  const tw = meta.twitter ?? {};
  const twCard = tw.card ?? 'summary_large_image';
  const twTitle = tw.title ?? finalTitle;
  const twDesc = tw.description ?? meta.description;
  const twImage = tw.image ?? og.image;

  tags.push(`<meta name="twitter:card" content="${escapeHtml(twCard)}" />`);
  if (twTitle) tags.push(`<meta name="twitter:title" content="${escapeHtml(twTitle)}" />`);
  if (twDesc) tags.push(`<meta name="twitter:description" content="${escapeHtml(twDesc)}" />`);
  if (tw.site) tags.push(`<meta name="twitter:site" content="${escapeHtml(tw.site)}" />`);
  if (tw.creator) tags.push(`<meta name="twitter:creator" content="${escapeHtml(tw.creator)}" />`);
  if (twImage) {
    tags.push(`<meta name="twitter:image" content="${escapeHtml(twImage)}" />`);
    if (tw.imageAlt || og.imageAlt) {
      tags.push(`<meta name="twitter:image:alt" content="${escapeHtml(tw.imageAlt ?? og.imageAlt!)}" />`);
    }
  }

  // Schema.org JSON-LD
  if (meta.jsonLd) {
    const jsonLdString = JSON.stringify(meta.jsonLd, null, 2).replace(/</g, '\\u003c');
    tags.push(`<script type="application/ld+json">\n${jsonLdString}\n</script>`);
  }

  return tags.join('\n');
}

/**
 * Updates DOM head tags in the browser with given SEO metadata.
 */
export function applySeoToDocument(meta: SeoMeta, doc: Document = typeof document !== 'undefined' ? document : (null as any)): void {
  if (!doc || !doc.head) return;

  const finalTitle = formatSeoTitle(meta.title, meta.titleTemplate);
  if (finalTitle) {
    doc.title = finalTitle;
  }

  function setMeta(attrName: 'name' | 'property', attrValue: string, content?: string) {
    let el = doc.head.querySelector(`meta[${attrName}="${attrValue}"]`) as HTMLMetaElement | null;
    if (content !== undefined && content !== null && content !== '') {
      if (!el) {
        el = doc.createElement('meta');
        el.setAttribute(attrName, attrValue);
        doc.head.appendChild(el);
      }
      el.content = content;
    } else if (el) {
      el.remove();
    }
  }

  function setLink(rel: string, href?: string, extraAttrs: Record<string, string> = {}) {
    let selector = `link[rel="${rel}"]`;
    for (const [k, v] of Object.entries(extraAttrs)) {
      selector += `[${k}="${v}"]`;
    }
    let el = doc.head.querySelector(selector) as HTMLLinkElement | null;
    if (href) {
      if (!el) {
        el = doc.createElement('link');
        el.rel = rel;
        for (const [k, v] of Object.entries(extraAttrs)) {
          el.setAttribute(k, v);
        }
        doc.head.appendChild(el);
      }
      el.href = href;
    } else if (el) {
      el.remove();
    }
  }

  // Standard meta
  setMeta('name', 'description', meta.description);
  setMeta('name', 'keywords', Array.isArray(meta.keywords) ? meta.keywords.join(', ') : meta.keywords);
  setMeta('name', 'author', meta.author);
  setMeta('name', 'robots', meta.robots);
  setMeta('name', 'theme-color', meta.themeColor);

  // Canonical
  setLink('canonical', meta.canonical);

  // Alternates
  if (meta.alternates) {
    for (const alt of meta.alternates) {
      setLink('alternate', alt.href, { hreflang: alt.hrefLang });
    }
  }

  // OpenGraph
  const og = meta.og ?? {};
  setMeta('property', 'og:title', og.title ?? finalTitle);
  setMeta('property', 'og:description', og.description ?? meta.description);
  setMeta('property', 'og:type', og.type ?? 'website');
  setMeta('property', 'og:url', og.url ?? meta.canonical);
  setMeta('property', 'og:site_name', og.siteName);
  setMeta('property', 'og:locale', og.locale);
  setMeta('property', 'og:image', og.image);
  setMeta('property', 'og:image:alt', og.imageAlt);
  setMeta('property', 'og:image:width', og.imageWidth ? String(og.imageWidth) : undefined);
  setMeta('property', 'og:image:height', og.imageHeight ? String(og.imageHeight) : undefined);

  // Twitter
  const tw = meta.twitter ?? {};
  setMeta('name', 'twitter:card', tw.card ?? 'summary_large_image');
  setMeta('name', 'twitter:title', tw.title ?? finalTitle);
  setMeta('name', 'twitter:description', tw.description ?? meta.description);
  setMeta('name', 'twitter:site', tw.site);
  setMeta('name', 'twitter:creator', tw.creator);
  setMeta('name', 'twitter:image', tw.image ?? og.image);
  setMeta('name', 'twitter:image:alt', tw.imageAlt ?? og.imageAlt);

  // Schema.org JSON-LD
  const jsonLdSelector = 'script[data-sea-seo="jsonld"]';
  let jsonLdEl = doc.head.querySelector(jsonLdSelector) as HTMLScriptElement | null;
  if (meta.jsonLd) {
    if (!jsonLdEl) {
      jsonLdEl = doc.createElement('script');
      jsonLdEl.type = 'application/ld+json';
      jsonLdEl.setAttribute('data-sea-seo', 'jsonld');
      doc.head.appendChild(jsonLdEl);
    }
    jsonLdEl.textContent = JSON.stringify(meta.jsonLd, null, 2);
  } else if (jsonLdEl) {
    jsonLdEl.remove();
  }
}

/**
 * Reactive SEO hook for Sea Single File Components and SPA/Fullstack routes.
 * Accepts a static SeoMeta object or a reactive getter function.
 * Automatically synchronizes head metadata whenever reactive state changes.
 */
export function useSeo(meta: SeoMeta | (() => SeoMeta)): void {
  effect(() => {
    const resolved = typeof meta === 'function' ? meta() : meta;
    if (typeof document !== 'undefined') {
      applySeoToDocument(resolved);
    }
  });
}

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
