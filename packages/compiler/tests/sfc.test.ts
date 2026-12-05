import { describe, expect, it } from 'vitest';
import { LineMap, parseSfc } from '@sea/compiler';

describe('SFC block extractor', () => {
  it('extracts script, template (including nested <template>), and scoped/global styles', () => {
    const src = `
<!-- Top comment -->
<script lang="ts">
  const tag = '</script>';
  let count = state(0);
</script>

<template>
  <div class="wrap">
    <template><p>nested</p></template>
    <span>{count}</span>
  </div>
</template>

<style>
  .wrap { color: teal; }
</style>

<style global>
  body { margin: 0; }
</style>
`;
    const sfc = parseSfc(src, 'App.sea');
    expect(sfc.diagnostics).toEqual([]);
    expect(sfc.script?.lang).toBe('ts');
    expect(sfc.script?.content).toContain("const tag = '</script>';");
    expect(sfc.template?.content).toContain('<template><p>nested</p></template>');
    expect(sfc.styles).toHaveLength(2);
    expect(sfc.styles[0]?.global).toBe(false);
    expect(sfc.styles[1]?.global).toBe(true);
  });

  it('reports duplicate blocks and unclosed tags with exact positions', () => {
    const dup = parseSfc('<script>let a = 1;</script><script>let b = 2;</script>', 'Dup.sea');
    expect(dup.diagnostics.map((d) => d.code)).toContain('SEA101');

    const unclosed = parseSfc('<template><div>hi</div>', 'Unclosed.sea');
    expect(unclosed.diagnostics[0]?.code).toBe('SEA103');
    expect(unclosed.diagnostics[0]?.span?.start.line).toBe(1);
  });

  it('maps byte offsets to 1-based line and column accurately', () => {
    const map = new LineMap('abc\ndef\nghi');
    expect(map.positionAt(0)).toEqual({ line: 1, column: 1, offset: 0 });
    expect(map.positionAt(4)).toEqual({ line: 2, column: 1, offset: 4 });
    expect(map.positionAt(9)).toEqual({ line: 3, column: 2, offset: 9 });
  });
});
