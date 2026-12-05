import { describe, expect, it } from 'vitest';
import type { CompilerDiagnostic } from '@sea/shared';
import { LineMap, parseTemplate } from '@sea/compiler';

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
});
