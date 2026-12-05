import { describe, expect, it } from 'vitest';
import { computeScopeId, scopeCss } from '@sea/compiler';

describe('CSS Scoper', () => {
  it('scopes selectors deterministically and handles pseudo-classes/elements', () => {
    const id = computeScopeId('Counter.sea', '.card { color: red; }');
    expect(id).toMatch(/^sea-[0-9a-f]{6}$/);

    const scoped = scopeCss('.card .btn:hover::after, .alt { color: navy; }', id);
    expect(scoped).toContain(`.card[data-${id}] .btn[data-${id}]:hover::after`);
    expect(scoped).toContain(`.alt[data-${id}]`);
  });

  it('respects :global(), :deep(), @media, and @keyframes', () => {
    const id = 'sea-123456';
    const input = `
      :global(body) .box { padding: 8px; }
      .wrap :deep(.child-item) { color: blue; }
      @media (min-width: 640px) { .box { padding: 16px; } }
      @keyframes pulse { 0% { opacity: 0; } 100% { opacity: 1; } }
    `;
    const out = scopeCss(input, id);
    expect(out).toContain(`body .box[data-${id}]`);
    expect(out).toContain(`.wrap[data-${id}] .child-item`);
    expect(out).toContain(`@media (min-width: 640px) { .box[data-${id}]`);
    expect(out).toContain(`@keyframes pulse { 0% { opacity: 0; } 100% { opacity: 1; } }`);
  });

  it('supports global opt-out and CSS minification', () => {
    const out = scopeCss('/* comment */ .a { color: red; margin: 0; }', 'sea-abcdef', {
      global: true,
      minify: true,
    });
    expect(out).toBe('.a{color:red;margin:0}');
  });
});
