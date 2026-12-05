import { describe, expect, it } from 'vitest';
import {
  escapeAttr,
  escapeHtml,
  formatDiagnostic,
  isBooleanAttribute,
  isPlainObject,
  isSafeUrl,
  isSvgElement,
  isVoidElement,
  SeaReactiveCycleError,
} from '@sea/shared';

describe('@sea/shared', () => {
  it('escapes HTML text safely', () => {
    expect(escapeHtml('<script>alert("xss")</script> & text')).toBe(
      '&lt;script&gt;alert("xss")&lt;/script&gt; &amp; text'
    );
    expect(escapeHtml(null)).toBe('');
    expect(escapeHtml(undefined)).toBe('');
    expect(escapeHtml(false)).toBe('');
    expect(escapeHtml(0)).toBe('0');
  });

  it('escapes attribute values safely', () => {
    expect(escapeAttr('a"b<c>&d')).toBe('a&quot;b&lt;c&gt;&amp;d');
    expect(escapeAttr(null)).toBe('');
  });

  it('validates safe URLs', () => {
    expect(isSafeUrl('https://example.com')).toBe(true);
    expect(isSafeUrl('/relative/path')).toBe(true);
    expect(isSafeUrl('  javascript:alert(1)')).toBe(false);
    expect(isSafeUrl('vbscript:msgbox(1)')).toBe(false);
    expect(isSafeUrl('data:text/html,<script>alert(1)</script>')).toBe(false);
  });

  it('identifies void, SVG, and boolean attributes', () => {
    expect(isVoidElement('input')).toBe(true);
    expect(isVoidElement('div')).toBe(false);
    expect(isSvgElement('path')).toBe(true);
    expect(isSvgElement('span')).toBe(false);
    expect(isBooleanAttribute('disabled')).toBe(true);
    expect(isBooleanAttribute('class')).toBe(false);
  });

  it('identifies plain objects accurately', () => {
    expect(isPlainObject({})).toBe(true);
    expect(isPlainObject(Object.create(null))).toBe(true);
    expect(isPlainObject([])).toBe(false);
    expect(isPlainObject(new Date())).toBe(false);
    expect(isPlainObject(new Map())).toBe(false);
    expect(isPlainObject(null)).toBe(false);
  });

  it('formats compiler diagnostics with source snippet', () => {
    const out = formatDiagnostic(
      {
        code: 'SEA001',
        severity: 'error',
        message: 'Unclosed {#if} block',
        file: 'Counter.sea',
        span: {
          start: { line: 2, column: 3, offset: 12 },
          end: { line: 2, column: 8, offset: 17 },
        },
        hint: 'Add {/if} before closing </template>',
      },
      '<template>\n  {#if ok}\n</template>'
    );

    expect(out).toContain('ERROR [SEA001] Counter.sea:2:3: Unclosed {#if} block');
    expect(out).toContain('2 |   {#if ok}');
    expect(out).toContain('^^^^^');
    expect(out).toContain('hint: Add {/if}');
  });

  it('constructs SeaReactiveCycleError cleanly', () => {
    const err = new SeaReactiveCycleError(100);
    expect(err.code).toBe('REACTIVE_CYCLE');
    expect(err.iterations).toBe(100);
    expect(err.message).toContain('[Sea:REACTIVE_CYCLE]');
  });
});
