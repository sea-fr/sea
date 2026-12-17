const FORBIDDEN_SEGMENTS = new Set(['__proto__', 'constructor', 'prototype']);

export function isUnsafeSegment(segment: string): boolean {
  return FORBIDDEN_SEGMENTS.has(segment);
}

/**
 * Splits a field name or path (`user.address.city`, `items[0].title`, `items.0.title`)
 * into safe property segments. Filters out prototype pollution keys.
 */
export function parsePathSegments(rawPath: string): string[] {
  if (!rawPath) return [];
  const clean = rawPath.endsWith('[]') ? rawPath.slice(0, -2) : rawPath;
  const parts = clean
    .replace(/\[([^\]]*)\]/g, '.$1')
    .split('.')
    .filter((s) => s.length > 0);
  for (const part of parts) {
    if (isUnsafeSegment(part)) {
      return [];
    }
  }
  return parts;
}

/**
 * Formats a segment array or raw path into bracket-style canonical path (`items[0].title`).
 */
export function formatBracketPath(pathOrSegments: string | ReadonlyArray<PropertyKey | { readonly key: PropertyKey }>): string {
  const rawSegments =
    typeof pathOrSegments === 'string'
      ? parsePathSegments(pathOrSegments)
      : pathOrSegments.map((seg) =>
          typeof seg === 'object' && seg !== null && 'key' in seg ? String(seg.key) : String(seg)
        );
  if (rawSegments.length === 0) return '';

  let result = '';
  for (let i = 0; i < rawSegments.length; i++) {
    const keyStr = rawSegments[i]!;
    const isNum = /^[0-9]+$/.test(keyStr);
    if (i === 0) {
      result = isNum ? `[${keyStr}]` : keyStr;
    } else if (isNum) {
      result += `[${keyStr}]`;
    } else {
      result += `.${keyStr}`;
    }
  }
  return result;
}

/**
 * Formats a segment array or raw path into plain dot-notation (`items.0.title`).
 */
export function formatDotPath(pathOrSegments: string | ReadonlyArray<PropertyKey | { readonly key: PropertyKey }>): string {
  const rawSegments =
    typeof pathOrSegments === 'string'
      ? parsePathSegments(pathOrSegments)
      : pathOrSegments.map((seg) =>
          typeof seg === 'object' && seg !== null && 'key' in seg ? String(seg.key) : String(seg)
        );
  return rawSegments.join('.');
}

/**
 * Returns all canonical aliases for a path (e.g. `items[0].title`, `items.0.title`, raw)
 * deduplicated while preserving order.
 */
export function getPathAliases(rawPath: string): string[] {
  if (!rawPath) return [];
  const bracket = formatBracketPath(rawPath);
  const dot = formatDotPath(rawPath);
  const out: string[] = [];
  for (const candidate of [rawPath, bracket, dot]) {
    if (candidate && !out.includes(candidate)) {
      out.push(candidate);
    }
  }
  return out;
}

export function getByPath<T = unknown>(obj: unknown, path: string): T | undefined {
  if (!path) return obj as T;
  const segments = parsePathSegments(path);
  if (segments.length === 0) return undefined;

  let curr: unknown = obj;
  for (const seg of segments) {
    if (curr === null || typeof curr !== 'object') return undefined;
    if (isUnsafeSegment(seg)) return undefined;
    curr = (curr as Record<string, unknown>)[seg];
  }
  return curr as T | undefined;
}

export function cloneDeep<T>(value: T): T {
  if (value === null || typeof value !== 'object') return value;
  if (typeof Date !== 'undefined' && value instanceof Date) {
    return new Date(value.getTime()) as unknown as T;
  }
  if (typeof File !== 'undefined' && value instanceof File) return value;
  if (typeof Blob !== 'undefined' && value instanceof Blob) return value;
  if (Array.isArray(value)) {
    return value.map((item) => cloneDeep(item)) as unknown as T;
  }
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    if (!isUnsafeSegment(k)) {
      out[k] = cloneDeep(v);
    }
  }
  return out as T;
}

/**
 * Immutably sets a deeply nested property on an object using dot or bracket paths.
 */
export function setByPath<T extends Record<string, unknown>>(obj: T, path: string, value: unknown): T {
  const segments = parsePathSegments(path);
  if (segments.length === 0) return obj;

  const root = cloneDeep(obj) as Record<string, unknown>;
  let curr: Record<string, unknown> | unknown[] = root;

  for (let i = 0; i < segments.length; i++) {
    const seg = segments[i]!;
    if (isUnsafeSegment(seg)) return obj;
    const isLast = i === segments.length - 1;

    if (isLast) {
      if (Array.isArray(curr) && /^[0-9]+$/.test(seg)) {
        curr[Number(seg)] = value;
      } else {
        (curr as Record<string, unknown>)[seg] = value;
      }
    } else {
      const nextSeg = segments[i + 1]!;
      const nextIsIndex = /^[0-9]+$/.test(nextSeg);
      const container = curr as Record<string, unknown>;
      const existing = container[seg];
      if (existing === null || typeof existing !== 'object') {
        container[seg] = nextIsIndex ? [] : {};
      }
      curr = container[seg] as Record<string, unknown> | unknown[];
    }
  }

  return root as T;
}

export function deepEqual(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (a === null || b === null || typeof a !== 'object' || typeof b !== 'object') {
    return false;
  }
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a) && Array.isArray(b)) {
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) {
      if (!deepEqual(a[i], b[i])) return false;
    }
    return true;
  }
  const keysA = Object.keys(a as Record<string, unknown>);
  const keysB = Object.keys(b as Record<string, unknown>);
  if (keysA.length !== keysB.length) return false;
  for (const k of keysA) {
    if (
      !Object.prototype.hasOwnProperty.call(b, k) ||
      !deepEqual((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k])
    ) {
      return false;
    }
  }
  return true;
}

export function sanitizeEmptyStringsDeep<T>(val: T): T {
  if (typeof val === 'string' && val === '') return undefined as unknown as T;
  if (Array.isArray(val)) return val.map((v) => sanitizeEmptyStringsDeep(v)) as unknown as T;
  if (val !== null && typeof val === 'object') {
    if (typeof Date !== 'undefined' && val instanceof Date) return val;
    if (typeof File !== 'undefined' && val instanceof File) return val;
    if (typeof Blob !== 'undefined' && val instanceof Blob) return val;
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
      if (!isUnsafeSegment(k)) {
        out[k] = sanitizeEmptyStringsDeep(v);
      }
    }
    return out as T;
  }
  return val;
}

/**
 * Converts a FormData instance into a plain nested object matching @sea/kit's `formDataToObject()`.
 */
export function formDataToValues<T extends Record<string, unknown> = Record<string, unknown>>(
  formData: FormData,
  options: { readonly emptyStringToUndefined?: boolean } = {}
): T {
  const result: Record<string, unknown> = Object.create(null);
  const emptyStringToUndefined = options.emptyStringToUndefined ?? false;

  const sanitizeVal = (val: unknown): unknown => {
    if (typeof val === 'string' && emptyStringToUndefined && val === '') {
      return undefined;
    }
    return val;
  };

  const keys = Array.from(new Set(Array.from(formData.keys())));

  for (const rawKey of keys) {
    const values = formData.getAll(rawKey);
    const isExplicitArray = rawKey.endsWith('[]');
    const cleanKey = isExplicitArray ? rawKey.slice(0, -2) : rawKey;
    const segments = cleanKey
      .replace(/\[([^\]]*)\]/g, '.$1')
      .split('.')
      .filter((s) => s.length > 0);

    const finalValue =
      isExplicitArray || values.length > 1
        ? values.map(sanitizeVal)
        : sanitizeVal(values[0]);

    if (segments.length === 0) continue;

    let curr: Record<string, unknown> | unknown[] = result;
    let skip = false;

    for (let i = 0; i < segments.length; i++) {
      const seg = segments[i];
      if (seg === undefined) continue;
      if (isUnsafeSegment(seg)) {
        skip = true;
        break;
      }

      const isLast = i === segments.length - 1;
      if (isLast) {
        if (/^[0-9]+$/.test(seg) && Array.isArray(curr)) {
          curr[Number(seg)] = finalValue;
        } else {
          (curr as Record<string, unknown>)[seg] = finalValue;
        }
      } else {
        const nextSeg = segments[i + 1];
        const isNextIndex = nextSeg !== undefined && /^[0-9]+$/.test(nextSeg);
        const container = curr as Record<string, unknown>;
        if (container[seg] === undefined || container[seg] === null) {
          container[seg] = isNextIndex ? [] : Object.create(null);
        }
        curr = container[seg] as Record<string, unknown> | unknown[];
      }
    }

    if (skip) continue;
  }

  const toPlain = (obj: unknown): unknown => {
    if (obj === null || typeof obj !== 'object') return obj;
    if (Array.isArray(obj)) return obj.map(toPlain);
    const plain: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(obj as Record<string, unknown>)) {
      plain[k] = toPlain(v);
    }
    return plain;
  };

  return toPlain(result) as T;
}

/**
 * Converts a plain nested values object into a flat FormData instance.
 */
export function valuesToFormData(values: Record<string, unknown>): FormData {
  const fd = new FormData();

  const appendRec = (prefix: string, val: unknown): void => {
    if (val === undefined || val === null) return;
    if (typeof Blob !== 'undefined' && val instanceof Blob) {
      fd.append(prefix, val);
      return;
    }
    if (Array.isArray(val)) {
      for (let i = 0; i < val.length; i++) {
        const item = val[i];
        if (item !== null && typeof item === 'object' && !(typeof Blob !== 'undefined' && item instanceof Blob)) {
          appendRec(`${prefix}[${i}]`, item);
        } else if (item !== undefined && item !== null) {
          fd.append(`${prefix}[]`, typeof Blob !== 'undefined' && item instanceof Blob ? item : String(item));
        }
      }
      return;
    }
    if (typeof val === 'object') {
      if (typeof Date !== 'undefined' && val instanceof Date) {
        fd.append(prefix, val.toISOString());
        return;
      }
      for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
        if (isUnsafeSegment(k)) continue;
        appendRec(prefix ? `${prefix}.${k}` : k, v);
      }
      return;
    }
    if (typeof val === 'boolean') {
      if (val) fd.append(prefix, 'on');
      return;
    }
    fd.append(prefix, String(val));
  };

  appendRec('', values);
  return fd;
}
