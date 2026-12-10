import { describe, expect, it } from 'vitest';
import { parseDocContent, tokenizeDocInline } from '../src/data/doc-content';
import { DOCS_CHAPTERS } from '../src/data/docs';

describe('Documentation Content Parser & Indentation Formatting', () => {
  it('parses inline bold and inline code correctly', () => {
    const tokens = tokenizeDocInline('Use `state(0)` to declare **reactive** state.');
    expect(tokens).toEqual([
      { kind: 'text', value: 'Use ' },
      { kind: 'code', value: 'state(0)' },
      { kind: 'text', value: ' to declare ' },
      { kind: 'bold', value: 'reactive' },
      { kind: 'text', value: ' state.' },
    ]);
  });

  it('parses bullet points and nested sub-bullets into structured lists with hanging indentation', () => {
    const raw = `
Before choosing an approach, consider:
• First main bullet item
  - First sub-item with \`code\`
  - Second sub-item with **bold**
• Second main bullet item
`;
    const blocks = parseDocContent(raw);
    expect(blocks.length).toBe(2);
    expect(blocks[0].kind).toBe('paragraph');
    expect(blocks[1].kind).toBe('list');

    if (blocks[1].kind === 'list') {
      expect(blocks[1].items.length).toBe(2);
      expect(blocks[1].items[0].kind).toBe('bullet');
      expect(blocks[1].items[0].children.length).toBe(2);
      expect(blocks[1].items[0].children[0].tokens).toEqual([
        { kind: 'text', value: 'First sub-item with ' },
        { kind: 'code', value: 'code' },
      ]);
      expect(blocks[1].items[1].kind).toBe('bullet');
      expect(blocks[1].items[1].children.length).toBe(0);
    }
  });

  it('parses numbered lists correctly', () => {
    const raw = `
1. Step one with \`npm install\`
2. Step two with \`sea dev\`
`;
    const blocks = parseDocContent(raw);
    expect(blocks.length).toBe(1);
    expect(blocks[0].kind).toBe('list');
    if (blocks[0].kind === 'list') {
      expect(blocks[0].items[0].kind).toBe('numbered');
      expect(blocks[0].items[0].marker).toBe('1.');
      expect(blocks[0].items[1].kind).toBe('numbered');
      expect(blocks[0].items[1].marker).toBe('2.');
    }
  });

  it('distinguishes group headings preceding a list from normal paragraphs', () => {
    const raw = `
SPA Starters (\`--mode spa\`):
• \`spa\` — Minimal browser SPA
• \`spa-tailwind\` — With Tailwind v4
`;
    const blocks = parseDocContent(raw);
    expect(blocks.length).toBe(2);
    expect(blocks[0].kind).toBe('heading');
    expect(blocks[1].kind).toBe('list');
  });

  it('successfully parses all sections in DOCS_CHAPTERS across EN and ID without error', () => {
    let blockCount = 0;
    for (const ch of DOCS_CHAPTERS) {
      for (const s of ch.sections) {
        for (const lang of ['en', 'id'] as const) {
          const blocks = parseDocContent(s.content[lang]);
          expect(blocks.length).toBeGreaterThan(0);
          blockCount += blocks.length;
        }
      }
    }
    expect(blockCount).toBeGreaterThan(300);
  });
});
