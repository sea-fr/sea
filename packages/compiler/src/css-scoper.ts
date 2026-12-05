export function computeScopeId(filename: string, css: string): string {
  let hash = 0x811c9dc5;
  const input = `${filename}\0${css}`;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return `sea-${(hash >>> 0).toString(16).padStart(6, '0').slice(0, 6)}`;
}

export function scopeAttributeName(scopeId: string): string {
  return `data-${scopeId}`;
}

function splitTopLevelCommas(selectorList: string): string[] {
  const parts: string[] = [];
  let parenDepth = 0;
  let bracketDepth = 0;
  let quote: string | null = null;
  let start = 0;

  for (let i = 0; i < selectorList.length; i++) {
    const ch = selectorList[i]!;
    if (quote) {
      if (ch === '\\') {
        i++;
      } else if (ch === quote) {
        quote = null;
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    if (ch === '(') parenDepth++;
    else if (ch === ')') parenDepth = Math.max(0, parenDepth - 1);
    else if (ch === '[') bracketDepth++;
    else if (ch === ']') bracketDepth = Math.max(0, bracketDepth - 1);
    else if (ch === ',' && parenDepth === 0 && bracketDepth === 0) {
      parts.push(selectorList.slice(start, i));
      start = i + 1;
    }
  }
  parts.push(selectorList.slice(start));
  return parts;
}

function extractBalancedParen(input: string, openIdx: number): { inner: string; endIdx: number } | null {
  let depth = 0;
  let quote: string | null = null;
  for (let i = openIdx; i < input.length; i++) {
    const ch = input[i]!;
    if (quote) {
      if (ch === '\\') i++;
      else if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    if (ch === '(') depth++;
    else if (ch === ')') {
      depth--;
      if (depth === 0) {
        return { inner: input.slice(openIdx + 1, i), endIdx: i };
      }
    }
  }
  return null;
}

function appendScopeToCompound(compound: string, attrSelector: string): string {
  if (!compound || compound === '*') {
    return `${compound}${attrSelector}`;
  }
  // Insert [data-sea-xxx] before the first pseudo-class / pseudo-element (`:` or `::`) outside brackets
  let bracketDepth = 0;
  let quote: string | null = null;
  for (let i = 0; i < compound.length; i++) {
    const ch = compound[i]!;
    if (quote) {
      if (ch === '\\') i++;
      else if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    if (ch === '[') bracketDepth++;
    else if (ch === ']') bracketDepth = Math.max(0, bracketDepth - 1);
    else if (ch === ':' && bracketDepth === 0) {
      return `${compound.slice(0, i)}${attrSelector}${compound.slice(i)}`;
    }
  }
  return `${compound}${attrSelector}`;
}

function scopeSingleSelector(selector: string, attrSelector: string): string {
  const trimmed = selector.trim();
  if (!trimmed) return selector;

  // Handle `:global(...)` and `:deep(...)`
  let out = '';
  let i = 0;
  let deepActive = false;

  while (i < trimmed.length) {
    if (trimmed.startsWith(':global(', i)) {
      const extracted = extractBalancedParen(trimmed, i + 7);
      if (extracted) {
        out += extracted.inner.trim();
        i = extracted.endIdx + 1;
        continue;
      }
    }
    if (trimmed.startsWith(':deep(', i)) {
      const extracted = extractBalancedParen(trimmed, i + 5);
      if (extracted) {
        out += extracted.inner.trim();
        deepActive = true;
        i = extracted.endIdx + 1;
        continue;
      }
    }

    // Preserve combinators (`>`, `+`, `~`, whitespace)
    const ch = trimmed[i]!;
    if (/\s/.test(ch) || ch === '>' || ch === '+' || ch === '~') {
      out += ch;
      i++;
      continue;
    }

    // Read one compound selector token
    const compoundStart = i;
    let parenDepth = 0;
    let bracketDepth = 0;
    let quote: string | null = null;
    while (i < trimmed.length) {
      const c = trimmed[i]!;
      if (quote) {
        if (c === '\\') i++;
        else if (c === quote) quote = null;
        i++;
        continue;
      }
      if (c === '"' || c === "'") {
        quote = c;
        i++;
        continue;
      }
      if (c === '(') parenDepth++;
      else if (c === ')') parenDepth = Math.max(0, parenDepth - 1);
      else if (c === '[') bracketDepth++;
      else if (c === ']') bracketDepth = Math.max(0, bracketDepth - 1);
      else if (
        parenDepth === 0 &&
        bracketDepth === 0 &&
        (/\s/.test(c) || c === '>' || c === '+' || c === '~')
      ) {
        break;
      }
      if (
        parenDepth === 0 &&
        bracketDepth === 0 &&
        (trimmed.startsWith(':global(', i) || trimmed.startsWith(':deep(', i))
      ) {
        break;
      }
      i++;
    }

    const compound = trimmed.slice(compoundStart, i);
    if (deepActive || compound === ':root' || compound === 'html' || compound === 'body') {
      out += compound;
    } else {
      out += appendScopeToCompound(compound, attrSelector);
    }
  }

  return out;
}

function scopeSelectorList(selectorText: string, attrSelector: string): string {
  return splitTopLevelCommas(selectorText)
    .map((sel) => scopeSingleSelector(sel, attrSelector))
    .join(', ');
}

function stripCssComments(css: string): string {
  let out = '';
  let i = 0;
  let quote: string | null = null;
  while (i < css.length) {
    const ch = css[i]!;
    if (quote) {
      out += ch;
      if (ch === '\\' && i + 1 < css.length) {
        out += css[i + 1];
        i += 2;
        continue;
      }
      if (ch === quote) quote = null;
      i++;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      out += ch;
      i++;
      continue;
    }
    if (ch === '/' && css[i + 1] === '*') {
      const end = css.indexOf('*/', i + 2);
      i = end === -1 ? css.length : end + 2;
      continue;
    }
    out += ch;
    i++;
  }
  return out;
}

function transformCssBlock(css: string, attrSelector: string): string {
  let out = '';
  let i = 0;

  while (i < css.length) {
    // Preserve leading whitespace
    const wsStart = i;
    while (i < css.length && /\s/.test(css[i]!)) i++;
    out += css.slice(wsStart, i);
    if (i >= css.length) break;

    // Scan until `{` or `;`
    const headerStart = i;
    let quote: string | null = null;
    while (i < css.length) {
      const ch = css[i]!;
      if (quote) {
        if (ch === '\\') i++;
        else if (ch === quote) quote = null;
        i++;
        continue;
      }
      if (ch === '"' || ch === "'") {
        quote = ch;
        i++;
        continue;
      }
      if (ch === '{' || ch === ';') break;
      i++;
    }

    if (i >= css.length) {
      out += css.slice(headerStart);
      break;
    }

    const delim = css[i]!;
    const header = css.slice(headerStart, i).trim();
    if (delim === ';') {
      out += css.slice(headerStart, i + 1);
      i++;
      continue;
    }

    // Find matching closing brace `}`
    const bodyStart = i + 1;
    let depth = 1;
    let j = bodyStart;
    quote = null;
    while (j < css.length && depth > 0) {
      const ch = css[j]!;
      if (quote) {
        if (ch === '\\') j++;
        else if (ch === quote) quote = null;
        j++;
        continue;
      }
      if (ch === '"' || ch === "'") {
        quote = ch;
        j++;
        continue;
      }
      if (ch === '{') depth++;
      else if (ch === '}') depth--;
      j++;
    }
    const bodyEnd = depth === 0 ? j - 1 : css.length;
    const body = css.slice(bodyStart, bodyEnd);

    if (header.startsWith('@')) {
      const lower = header.toLowerCase();
      if (lower.startsWith('@keyframes') || lower.startsWith('@-webkit-keyframes') || lower.startsWith('@font-face')) {
        out += `${header} {${body}}`;
      } else {
        out += `${header} {${transformCssBlock(body, attrSelector)}}`;
      }
    } else {
      const scopedHeader = scopeSelectorList(header, attrSelector);
      out += `${scopedHeader} {${body}}`;
    }

    i = j;
  }

  return out;
}

export function minifyCss(css: string): string {
  return stripCssComments(css)
    .replace(/\s+/g, ' ')
    .replace(/\s*([{:;,}])\s*/g, '$1')
    .replace(/;}/g, '}')
    .trim();
}

export function scopeCss(
  css: string,
  scopeId: string,
  options: { global?: boolean; minify?: boolean } = {}
): string {
  const cleaned = stripCssComments(css);
  const transformed = options.global
    ? cleaned
    : transformCssBlock(cleaned, `[${scopeAttributeName(scopeId)}]`);
  return options.minify ? minifyCss(transformed) : transformed.trim();
}
