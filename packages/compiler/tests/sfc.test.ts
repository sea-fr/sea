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

  it('handles regex literals, nested template literals, division, and TS non-null assertions without false SEA103', () => {
    const src = `
<script lang="ts">
  const quotesRe = /['"\`]/g;
  const scriptRe = /<\\/script>/i;
  const charClassRe = /[/'"]/g;
  const slashInCommentRe = /\\/\\/ 'not a comment/;
  const afterReturn = () => {
    return /['"\`]/;
  };
  function testBranch(cond: boolean, val: number | null) {
    if (cond) /['"]/.test('a');
    const ratio = val! / 2;
    const obj = { return: 10 };
    const divA = obj.return / 2;
    const divB = (divA as number) / 2;
    const arr = [10];
    let idx = 0;
    const divC = arr[0]! / 2 + idx++ / 2;
    const s = "</script>";
    const nested = \`outer \${cond ? \`inner \${divB > 0 ? "'" : '"'}</script>\` : /['"\`]/} /* \` */ \${/* \` */ 1} \${// '\n2}\`;
    return { quotesRe, scriptRe, charClassRe, slashInCommentRe, afterReturn, ratio, divC, s, nested };
  }
</script>

<template whitespace="collapse">
  <div>{testBranch(true, 4).s}</div>
</template>

<style>
  .bg { background: url(https://example.com/a.png); }
  .note::before { content: "</style>"; }
</style>
`;
    const sfc = parseSfc(src, 'ComplexTokens.sea');
    expect(sfc.diagnostics).toEqual([]);
    expect(sfc.script?.content).toContain("const quotesRe = /['\"`]/g;");
    expect(sfc.script?.content).toContain('const scriptRe = /<\\/script>/i;');
    expect(sfc.template?.attrs.whitespace).toBe('collapse');
    expect(sfc.styles).toHaveLength(1);
    expect(sfc.styles[0]?.content).toContain('https://example.com/a.png');
  });

  it('still reports SEA103 for genuinely unclosed <script> or unclosed template interpolation', () => {
    const unclosedScript = parseSfc('<script>const a = /ok/;', 'MissingClose.sea');
    expect(unclosedScript.diagnostics[0]?.code).toBe('SEA103');

    const unclosedInterp = parseSfc('<script>const s = `hi ${x;</script>', 'UnclosedInterp.sea');
    expect(unclosedInterp.diagnostics[0]?.code).toBe('SEA103');
  });
});
