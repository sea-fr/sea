import { describe, expect, it } from 'vitest';
import type { CompilerDiagnostic } from '@sea/shared';
import { compile, LineMap, parseTemplate } from '@sea/compiler';

function parseTpl(tpl: string) {
  const diagnostics: CompilerDiagnostic[] = [];
  const lineMap = new LineMap(tpl);
  const ast = parseTemplate(tpl, 0, lineMap, 'Test.sea', diagnostics);
  return { ast, diagnostics };
}

describe('Template parser', () => {
  it('parses elements, SVG namespaces, directives, events with modifiers, and expressions', () => {
    const { ast, diagnostics } = parseTpl(`
      <div class="box {active ? 'on' : ''}" class:selected={active} style:color={fg} {disabled} {...rest}>
        <svg viewBox="0 0 10 10"><circle cx="5" cy="5" r="4" /></svg>
        <input ref={el} value={text} oninput|preventDefault|stopPropagation={onInput} />
        {@html trusted}
      </div>
    `);
    expect(diagnostics).toEqual([]);
    const div = ast.children.find((n) => n.kind === 'element');
    expect(div?.kind).toBe('element');
    if (div?.kind === 'element') {
      expect(div.namespace).toBe('html');
      expect(div.props.some((p) => p.kind === 'class' && p.className === 'selected')).toBe(true);
      expect(div.props.some((p) => p.kind === 'style' && p.property === 'color')).toBe(true);
      expect(div.props.some((p) => p.kind === 'attribute' && p.name === 'disabled' && p.shorthand)).toBe(true);
      expect(div.props.some((p) => p.kind === 'spread')).toBe(true);

      const svg = div.children.find((n) => n.kind === 'element' && n.tag === 'svg');
      expect(svg?.kind === 'element' && svg.namespace).toBe('svg');
      if (svg?.kind === 'element') {
        const circle = svg.children[0];
        expect(circle?.kind === 'element' && circle.namespace).toBe('svg');
      }

      const input = div.children.find((n) => n.kind === 'element' && n.tag === 'input');
      if (input?.kind === 'element') {
        const ev = input.props.find((p) => p.kind === 'event');
        expect(ev?.kind === 'event' && ev.event).toBe('input');
        expect(ev?.kind === 'event' && ev.modifiers).toEqual(['preventDefault', 'stopPropagation']);
        expect(input.props.some((p) => p.kind === 'ref')).toBe(true);
      }
    }
  });

  it('parses {#if}/{:else if}/{:else} and keyed {#each} blocks with {:else}', () => {
    const { ast, diagnostics } = parseTpl(`
      {#if status === 'loading'}
        <p>Loading</p>
      {:else if status === 'ready'}
        {#each items as item, idx (item.id)}
          {@const label = item.name.toUpperCase()}
          <li>{idx}: {label}</li>
        {:else}
          <p>Empty</p>
        {/each}
      {:else}
        <p>Error</p>
      {/if}
    `);
    expect(diagnostics).toEqual([]);
    const ifNode = ast.children.find((n) => n.kind === 'if');
    expect(ifNode?.kind).toBe('if');
    if (ifNode?.kind === 'if') {
      expect(ifNode.branches).toHaveLength(3);
      const eachNode = ifNode.branches[1]?.children.find((n) => n.kind === 'each');
      expect(eachNode?.kind).toBe('each');
      if (eachNode?.kind === 'each') {
        expect(eachNode.item).toBe('item');
        expect(eachNode.index).toBe('idx');
        expect(eachNode.key?.raw).toBe('item.id');
        expect(eachNode.elseChildren?.some((c) => c.kind === 'element')).toBe(true);
      }
    }
  });

  it('reports diagnostics on mismatched tags, unclosed blocks, and unknown event modifiers', () => {
    const res1 = parseTpl('<div><span></div>');
    expect(res1.diagnostics.map((d) => d.code)).toContain('SEA201');

    const res2 = parseTpl('{#if ok}<span>hi</span>');
    expect(res2.diagnostics.map((d) => d.code)).toContain('SEA203');

    const res3 = parseTpl('<button onclick|unknownMod={fn}>Go</button>');
    expect(res3.diagnostics.map((d) => d.code)).toContain('SEA206');

    const res4 = parseTpl('{#each invalid syntax}<li>x</li>{/each}');
    expect(res4.diagnostics.map((d) => d.code)).toContain('SEA204');
  });

  it('does not treat PascalCase components matching HTML void tag names (Link, Input, Meta) as void elements', () => {
    const { ast, diagnostics } = parseTpl(`
      <header>
        <Link to="/users/1">User 1</Link>
        <Input name="q"><span slot="prefix">🔍</span></Input>
        <Meta title="Home"><span>SEO</span></Meta>
      </header>
    `);
    expect(diagnostics).toEqual([]);
    const header = ast.children.find((n) => n.kind === 'element' && n.tag === 'header');
    expect(header?.kind).toBe('element');
    if (header?.kind === 'element') {
      const link = header.children.find((n) => n.kind === 'element' && n.tag === 'Link');
      expect(link?.kind).toBe('element');
      if (link?.kind === 'element') {
        expect(link.isComponent).toBe(true);
        expect(link.children.length).toBeGreaterThan(0);
      }
      const input = header.children.find((n) => n.kind === 'element' && n.tag === 'Input');
      expect(input?.kind).toBe('element');
      if (input?.kind === 'element') {
        expect(input.isComponent).toBe(true);
        expect(input.children.some((c) => c.kind === 'element' && c.tag === 'span')).toBe(true);
      }
    }
  });

  it('inherits SVG namespace across {#if}/{#each}/{#await} regardless of whitespace and resets inside <foreignObject>, <portal>, and components', () => {
    const { ast, diagnostics } = parseTpl(`
      <svg viewBox="0 0 100 100">
        {#if show}
          <circle cx="10" cy="10" r="5" />
          <rect x="20" y="20" width="10" height="10" />
        {/if}
        {#each shapes as s (s.id)}
          <path d={s.d} />
        {/each}
        {#await loader then data}
          <g><line x1="0" y1="0" x2="10" y2="10" /></g>
        {/await}
        <foreignObject width="50" height="50">
          {#if htmlInside}
            <div class="html-badge">HTML</div>
          {/if}
        </foreignObject>
        <SvgCard>
          <span class="slot-text">Slot HTML</span>
        </SvgCard>
      </svg>
    `);
    expect(diagnostics).toEqual([]);
    const svg = ast.children.find((n) => n.kind === 'element' && n.tag === 'svg');
    expect(svg?.kind).toBe('element');
    if (svg?.kind === 'element') {
      const ifNode = svg.children.find((n) => n.kind === 'if');
      expect(ifNode?.kind === 'if' && ifNode.namespace).toBe('svg');

      const eachNode = svg.children.find((n) => n.kind === 'each');
      expect(eachNode?.kind === 'each' && eachNode.namespace).toBe('svg');

      const awaitNode = svg.children.find((n) => n.kind === 'await');
      expect(awaitNode?.kind === 'await' && awaitNode.namespace).toBe('svg');

      const fo = svg.children.find((n) => n.kind === 'element' && n.tag === 'foreignObject');
      expect(fo?.kind === 'element' && fo.namespace).toBe('svg');
      if (fo?.kind === 'element') {
        const innerIf = fo.children.find((n) => n.kind === 'if');
        expect(innerIf?.kind === 'if' && innerIf.namespace).toBe('html');
        if (innerIf?.kind === 'if') {
          const innerDiv = innerIf.branches[0]?.children.find((n) => n.kind === 'element');
          expect(innerDiv?.kind === 'element' && innerDiv.namespace).toBe('html');
        }
      }

      const comp = svg.children.find((n) => n.kind === 'element' && n.tag === 'SvgCard');
      if (comp?.kind === 'element') {
        const slotSpan = comp.children.find((n) => n.kind === 'element' && n.tag === 'span');
        expect(slotSpan?.kind === 'element' && slotSpan.namespace).toBe('html');
      }
    }
  });

  it('reports clear SEA212 errors and SEA213 warnings for invalid directive prefixes and syntax', () => {
    const invalidLeading = parseTpl(`
      <button :onclick={fn} :class={cls} :style="color:red" @click={fn}>Bad</button>
      <input :bind={val} :bind:value={val} :ref={el} />
      <div bind: class: style: prop: use: transition: in: out: animate: on:>Incomplete</div>
      <button on:click="fn()" onclick|prevent="fn()" ref="el">StringDir</button>
    `);
    const sea212 = invalidLeading.diagnostics.filter((d) => d.code === 'SEA212');
    expect(sea212.length).toBeGreaterThanOrEqual(19);
    expect(sea212.every((d) => d.severity === 'error' && Boolean(d.hint))).toBe(true);

    const warnings = parseTpl(`
      <button onclick="inc()">StringEvent</button>
      <div foo:bar="baz">UnknownPrefix</div>
      <svg xmlns:xlink="http://www.w3.org/1999/xlink"><use xlink:href="#icon" xml:lang="en" /></svg>
    `);
    const sea213 = warnings.diagnostics.filter((d) => d.code === 'SEA213');
    expect(sea213).toHaveLength(2);
    expect(sea213.every((d) => d.severity === 'warning')).toBe(true);
  });

  it('folds constant attributes, boosts static subtree hoisting, and deduplicates identical hoisted templates', () => {
    const res = compile(
      `
      <script>
        let ok = state(true);
      </script>
      <template>
        <section data-tier={"pro"} aria-hidden={true} hidden={false}>
          <span class="badge">Static</span>
        </section>
        {#if ok}
          <div class="pill">Ready</div>
        {:else}
          <div class="pill">Ready</div>
        {/if}
      </template>
      `,
      { filename: 'StaticFold.sea', sourceMaps: false }
    );

    expect(res.diagnostics.filter((d) => d.severity === 'error')).toEqual([]);
    expect(res.meta.staticNodesHoisted).toBeGreaterThanOrEqual(2);
    // Constant attributes folded directly into template HTML without runtime $$setAttr calls
    expect(res.code).not.toContain('$$setAttr(');
    expect(res.code).toContain('data-tier=\\"pro\\"');
    expect(res.code).toContain('aria-hidden=\\"true\\"');
    expect(res.code).not.toContain(' hidden');
    // Identical static branches reuse the same hoisted template
    const tmplMatches = res.code.match(/\$\$template\(/g) ?? [];
    expect(tmplMatches.length).toBe(2); // 1 root template + 1 deduplicated branch template
  });

  it('parses template expressions containing regex literals with braces and quotes', () => {
    const { ast, diagnostics } = parseTpl(`<p>{/[\{\}'"]/.test(input) ? 'yes' : 'no'}</p>`);
    expect(diagnostics).toEqual([]);
    const p = ast.children.find((n) => n.kind === 'element' && n.tag === 'p');
    expect(p?.kind).toBe('element');
    if (p?.kind === 'element') {
      expect(p.children[0]?.kind).toBe('interpolation');
    }
  });
});

