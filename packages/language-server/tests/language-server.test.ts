import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PassThrough } from 'node:stream';
import { describe, expect, it } from 'vitest';
import {
  applyTextEdits,
  CodeActionKind,
  createSeaLanguageServer,
  createSeaLanguageService,
  DiagnosticSeverity,
  fsPathToUri,
  type JsonRpcMessage,
  SeaLanguageServer,
  SeaLanguageService,
} from '../src/index';

describe('SeaLanguageService', () => {
  it('reports no errors for a valid .sea component', () => {
    const service = createSeaLanguageService();
    const uri = 'file:///workspace/Counter.sea';
    const text = `<script>
let count = state(0);
function increment() {
  count++;
}
</script>

<template>
  <button onclick={increment}>Count: {count}</button>
</template>
`;
    service.openDocument(uri, text, 1);
    const diags = service.getDiagnostics(uri);
    expect(diags.length).toBe(0);
  });

  it('reports compiler diagnostics for invalid syntax', () => {
    const service = createSeaLanguageService();
    const uri = 'file:///workspace/Broken.sea';
    const text = `<script>
let count = state(0);
</script>

<template>
  <div>
    {#if count > 0}
      <span>Positive</span>
    <!-- missing /if tag -->
  </div>
</template>
`;
    service.openDocument(uri, text, 1);
    const diags = service.getDiagnostics(uri);
    expect(diags.length).toBeGreaterThan(0);
    expect(diags[0]!.severity).toBe(DiagnosticSeverity.Error);
    expect(diags[0]!.source).toBe('sea');
  });

  it('provides completions in script, template, and root context', () => {
    const service = createSeaLanguageService();
    const uri = 'file:///workspace/Comp.sea';
    const text = `<script>
let count = 
</script>

<template>
  <div :>
    {
</template>
`;
    service.openDocument(uri, text, 1);

    // Script context completion
    const scriptComps = service.getCompletions(uri, { line: 1, character: 12 });
    expect(scriptComps.items.some((i) => i.label === 'state')).toBe(true);
    expect(scriptComps.items.some((i) => i.label === 'derive')).toBe(true);
    expect(scriptComps.items.some((i) => i.label === 'createResource')).toBe(true);

    // Directive completion inside element
    const dirComps = service.getCompletions(uri, { line: 5, character: 8 });
    expect(dirComps.items.some((i) => i.label.startsWith('bind:'))).toBe(true);
    expect(dirComps.items.some((i) => i.label.startsWith('class:'))).toBe(true);
    expect(dirComps.items.some((i) => i.label === 'onclick')).toBe(true);

    // Root context completion
    const rootComps = service.getCompletions(uri, { line: 7, character: 0 });
    expect(rootComps.items.some((i) => i.label === '<template>')).toBe(true);
  });

  it('provides hover documentation for Sea primitives', () => {
    const service = createSeaLanguageService();
    const uri = 'file:///workspace/Hover.sea';
    const text = `<script>
let count = state(0);
let double = derive(() => count * 2);
</script>
`;
    service.openDocument(uri, text, 1);

    const stateHover = service.getHover(uri, { line: 1, character: 14 });
    expect(stateHover).not.toBeNull();
    const stateValue = typeof stateHover?.contents === 'string' ? stateHover.contents : stateHover?.contents.value;
    expect(stateValue).toContain('state<T>');

    const deriveHover = service.getHover(uri, { line: 2, character: 15 });
    expect(deriveHover).not.toBeNull();
    const deriveValue = typeof deriveHover?.contents === 'string' ? deriveHover.contents : deriveHover?.contents.value;
    expect(deriveValue).toContain('derive<T>');
  });

  it('extracts document symbols hierarchy', () => {
    const service = createSeaLanguageService();
    const uri = 'file:///workspace/Symbols.sea';
    const text = `<script>
let count = state(0);
function handleReset() {
  count = 0;
}
</script>

<template>
  <Header />
  <button onclick={handleReset}>Reset</button>
</template>

<style>
button { color: cyan; }
</style>
`;
    service.openDocument(uri, text, 1);
    const symbols = service.getDocumentSymbols(uri);

    expect(symbols.length).toBe(3); // script, template, style
    expect(symbols.some((s) => s.name.includes('<script'))).toBe(true);
    expect(symbols.some((s) => s.name.includes('<template>'))).toBe(true);
    expect(symbols.some((s) => s.name.includes('<style'))).toBe(true);

    const scriptSymbol = symbols.find((s) => s.name.includes('<script'));
    expect(scriptSymbol?.children?.some((c) => c.name === 'count')).toBe(true);
    expect(scriptSymbol?.children?.some((c) => c.name === 'handleReset')).toBe(true);

    const templateSymbol = symbols.find((s) => s.name.includes('<template>'));
    expect(templateSymbol?.children?.some((c) => c.name === '<Header>')).toBe(true);
  });

  it('formats Sea document via Prettier plugin', async () => {
    const service = createSeaLanguageService();
    const uri = 'file:///workspace/Format.sea';
    const text = `<script>
let x=state(1);
</script>

<template>
<div><h1>Hello</h1></div>
</template>
`;
    service.openDocument(uri, text, 1);
    const edits = await service.formatDocument(uri);
    expect(Array.isArray(edits)).toBe(true);
  });

  it('locates symbol definition', () => {
    const service = createSeaLanguageService();
    const uri = 'file:///workspace/Definition.sea';
    const text = `<script>
import Navbar from './Navbar.sea';
let count = state(0);

function log() {
  console.log(count);
}
</script>
`;
    service.openDocument(uri, text, 1);
    const loc = service.getDefinition(uri, { line: 5, character: 16 }); // on 'count'
    expect(loc).not.toBeNull();
    expect(loc?.uri).toBe(uri);
    expect(loc?.range.start.line).toBe(2);
  });

  it('extracts semantic tokens', () => {
    const service = createSeaLanguageService();
    const uri = 'file:///workspace/Tokens.sea';
    const text = `<script>
let count = state(0);
let doubled = derive(() => count * 2);
</script>
`;
    service.openDocument(uri, text, 1);
    const tokens = service.getSemanticTokens(uri);
    expect(tokens.data.length).toBeGreaterThan(0);
  });
});

describe('SeaLanguageServer (JSON-RPC Protocol)', () => {
  it('handles initialize, textDocument/didOpen, completions, hover and shutdown over streams', async () => {
    const server = createSeaLanguageServer();
    const clientToServer = new PassThrough();
    const serverToClient = new PassThrough();

    server.listen(clientToServer, serverToClient);

    const receivedMessages: JsonRpcMessage[] = [];

    serverToClient.on('data', (chunk: Buffer) => {
      const text = chunk.toString('utf-8');
      const parts = text.split('\r\n\r\n');
      for (let i = 1; i < parts.length; i += 2) {
        if (parts[i]) {
          try {
            receivedMessages.push(JSON.parse(parts[i]!));
          } catch {
            // ignore
          }
        }
      }
    });

    const send = (msg: JsonRpcMessage) => {
      const body = JSON.stringify(msg);
      clientToServer.write(`Content-Length: ${Buffer.byteLength(body, 'utf-8')}\r\n\r\n${body}`);
    };

    // 1. Send initialize
    send({
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: { capabilities: {} },
    });

    // Wait a tick
    await new Promise((r) => setTimeout(r, 50));

    const initResp = receivedMessages.find((m) => m.id === 1);
    expect(initResp).toBeDefined();
    expect(initResp?.result.capabilities.hoverProvider).toBe(true);
    expect(initResp?.result.capabilities.completionProvider).toBeDefined();

    // 2. Send textDocument/didOpen
    const uri = 'file:///test/App.sea';
    const content = `<script>
let count = state(0);
</script>

<template>
  <button>Count: {count}</button>
</template>
`;
    send({
      jsonrpc: '2.0',
      method: 'textDocument/didOpen',
      params: {
        textDocument: {
          uri,
          languageId: 'sea',
          version: 1,
          text: content,
        },
      },
    });

    await new Promise((r) => setTimeout(r, 50));

    const diagNotification = receivedMessages.find(
      (m) => m.method === 'textDocument/publishDiagnostics' && m.params?.uri === uri
    );
    expect(diagNotification).toBeDefined();
    expect(diagNotification?.params.diagnostics).toEqual([]);

    // 3. Request completions
    send({
      jsonrpc: '2.0',
      id: 2,
      method: 'textDocument/completion',
      params: {
        textDocument: { uri },
        position: { line: 1, character: 5 },
      },
    });

    await new Promise((r) => setTimeout(r, 50));

    const compResp = receivedMessages.find((m) => m.id === 2);
    expect(compResp).toBeDefined();
    expect(compResp?.result.items.some((i: any) => i.label === 'state')).toBe(true);

    // 4. Request hover
    send({
      jsonrpc: '2.0',
      id: 3,
      method: 'textDocument/hover',
      params: {
        textDocument: { uri },
        position: { line: 1, character: 14 },
      },
    });

    await new Promise((r) => setTimeout(r, 50));

    const hoverResp = receivedMessages.find((m) => m.id === 3);
    expect(hoverResp).toBeDefined();
    expect(hoverResp?.result.contents.value).toContain('state<T>');

    // 5. Send shutdown
    send({
      jsonrpc: '2.0',
      id: 4,
      method: 'shutdown',
      params: {},
    });

    await new Promise((r) => setTimeout(r, 50));

    const shutdownResp = receivedMessages.find((m) => m.id === 4);
    expect(shutdownResp).toBeDefined();
    expect(shutdownResp?.result).toBeNull();
  });
});

describe('Template TypeScript Checking & Bidirectional Mapping', () => {
  it('reports TypeScript errors inside {expr} with exact .sea line and column ranges', () => {
    const service = createSeaLanguageService();
    try {
      const uri = 'file:///workspace/ExprErrors.sea';
      const text = `<script lang="ts">
let count = state(0);
let user: { name: string } | null = state(null);
</script>

<template>
  <p>{count.toUpperCase()}</p>
  <p>{missingVariable}</p>
  {#if user}
    <span>{user.name}</span>
  {/if}
</template>
`;
      service.openDocument(uri, text, 1);
      const diags = service.getDiagnostics(uri);
      const tsDiags = diags.filter((d) => d.source === 'sea-ts');

      expect(tsDiags.length).toBe(2);

      const propErr = tsDiags.find((d) => d.message.includes('toUpperCase'));
      expect(propErr).toBeDefined();
      expect(propErr?.severity).toBe(DiagnosticSeverity.Error);
      expect(propErr?.range.start.line).toBe(6);
      const line6 = text.split('\n')[6]!;
      expect(line6.slice(propErr!.range.start.character, propErr!.range.end.character)).toBe(
        'toUpperCase'
      );

      const missingErr = tsDiags.find((d) => d.message.includes('missingVariable'));
      expect(missingErr).toBeDefined();
      expect(missingErr?.range.start.line).toBe(7);
      const line7 = text.split('\n')[7]!;
      expect(line7.slice(missingErr!.range.start.character, missingErr!.range.end.character)).toBe(
        'missingVariable'
      );
    } finally {
      service.dispose();
    }
  });

  it('reports TypeScript errors on imported component props (wrong type, unknown prop, missing required prop)', () => {
    const service = createSeaLanguageService();
    try {
      const badgeUri = 'file:///workspace/Badge.sea';
      const badgeText = `<script lang="ts">
export interface BadgeProps {
  label: string;
  count: number;
}
let { label, count } = props<BadgeProps>();
</script>

<template>
  <span>{label}: {count}</span>
</template>
`;
      const hostUri = 'file:///workspace/Host.sea';
      const hostText = `<script lang="ts">
import Badge from './Badge.sea';
</script>

<template>
  <Badge label="ok" count="not-a-number" />
  <Badge label="ok" count={1} extra={true} />
  <Badge label="missing-count" />
  <Badge label="valid" count={10} />
</template>
`;
      service.openDocument(badgeUri, badgeText, 1);
      service.openDocument(hostUri, hostText, 1);

      const diags = service.getDiagnostics(hostUri).filter((d) => d.source === 'sea-ts');
      expect(diags.length).toBe(3);

      const wrongType = diags.find((d) => d.range.start.line === 5);
      expect(wrongType).toBeDefined();
      expect(wrongType?.message).toContain('number');
      expect(hostText.split('\n')[5]!.slice(wrongType!.range.start.character, wrongType!.range.end.character)).toBe(
        'count'
      );

      const unknownProp = diags.find((d) => d.range.start.line === 6);
      expect(unknownProp).toBeDefined();
      expect(unknownProp?.message).toContain('extra');
      expect(
        hostText.split('\n')[6]!.slice(unknownProp!.range.start.character, unknownProp!.range.end.character)
      ).toBe('extra');

      const missingProp = diags.find((d) => d.range.start.line === 7);
      expect(missingProp).toBeDefined();
      expect(missingProp?.message).toContain('count');
      expect(
        hostText.split('\n')[7]!.slice(missingProp!.range.start.character, missingProp!.range.end.character)
      ).toBe('Badge');
    } finally {
      service.dispose();
    }
  });

  it('reports TypeScript errors inside {#each} sources, items, and index bindings and supports hover/completions', () => {
    const service = createSeaLanguageService();
    try {
      const uri = 'file:///workspace/EachErrors.sea';
      const text = `<script lang="ts">
interface User {
  id: number;
  name: string;
}
let users = state<User[]>([{ id: 1, name: 'Ada' }]);
let notIterable = state(42);
</script>

<template>
  {#each users as user, idx (user.id)}
    <span>{user.name}</span>
    <span>{user.nonExistent}</span>
    <span>{idx.toUpperCase()}</span>
  {/each}
  {#each notIterable as entry}
    <span>{entry}</span>
  {/each}
</template>
`;
      service.openDocument(uri, text, 1);
      const diags = service.getDiagnostics(uri).filter((d) => d.source === 'sea-ts');

      const badProp = diags.find((d) => d.message.includes('nonExistent'));
      expect(badProp).toBeDefined();
      expect(badProp?.range.start.line).toBe(12);
      expect(text.split('\n')[12]!.slice(badProp!.range.start.character, badProp!.range.end.character)).toBe(
        'nonExistent'
      );

      const badIdx = diags.find((d) => d.message.includes('toUpperCase'));
      expect(badIdx).toBeDefined();
      expect(badIdx?.range.start.line).toBe(13);

      const badEachSource = diags.find(
        (d) => d.range.start.line === 15 && d.message.includes('number')
      );
      expect(badEachSource).toBeDefined();
      expect(
        text.split('\n')[15]!.slice(badEachSource!.range.start.character, badEachSource!.range.end.character)
      ).toBe('notIterable');

      // TypeScript hover on `user` inside `{user.name}` (line 11: `    <span>{user.name}</span>`)
      const hover = service.getHover(uri, { line: 11, character: 12 });
      expect(hover).not.toBeNull();
      const hoverText = typeof hover?.contents === 'string' ? hover.contents : hover?.contents.value;
      expect(hoverText).toContain('User');

      // TypeScript member completions inside `{user.}`
      const updated = text.replace('<span>{user.name}</span>', '<span>{user.}</span>');
      service.updateDocument(uri, updated, 2);
      const dotCol = updated.split('\n')[11]!.indexOf('user.') + 5;
      const completions = service.getCompletions(uri, { line: 11, character: dotCol });
      expect(completions.items.some((i) => i.label === 'name')).toBe(true);
      expect(completions.items.some((i) => i.label === 'id')).toBe(true);
    } finally {
      service.dispose();
    }
  });
});

describe('LSP Hover, Autocomplete & Cross-File Go-to-Definition', () => {
  it('supports TS-powered Hover with types, JSDoc, and ranges on expressions and component props', () => {
    const service = createSeaLanguageService();
    try {
      const badgeUri = 'file:///workspace/BadgeHover.sea';
      const badgeText = `<script lang="ts">
export interface BadgeProps {
  /** Text displayed inside the badge */
  label: string;
  /** Numeric counter badge */
  count: number;
}
let { label, count } = props<BadgeProps>();
</script>

<template>
  <span>{label}: {count}</span>
</template>
`;
      const hostUri = 'file:///workspace/HostHover.sea';
      const hostText = `<script lang="ts">
import BadgeHover from './BadgeHover.sea';
interface Profile {
  /** User full name */
  displayName: string;
}
let profile = state<Profile>({ displayName: 'Ada' });
</script>

<template>
  <BadgeHover label="New" count={5} />
  <span>{profile.displayName}</span>
</template>
`;
      service.openDocument(badgeUri, badgeText, 1);
      service.openDocument(hostUri, hostText, 1);

      // Hover on component prop `count` (line 10)
      const countLine = hostText.split('\n')[10]!;
      const propHover = service.getHover(hostUri, {
        line: 10,
        character: countLine.indexOf('count') + 2,
      });
      expect(propHover).not.toBeNull();
      const propHoverText =
        typeof propHover?.contents === 'string' ? propHover.contents : propHover?.contents.value;
      expect(propHoverText).toContain('BadgeHover.count: number');
      expect(propHoverText).toContain('Numeric counter badge');
      expect(propHover?.range?.start.line).toBe(10);
      expect(
        countLine.slice(propHover!.range!.start.character, propHover!.range!.end.character)
      ).toBe('count');

      // Hover on `{profile.displayName}` (line 11)
      const exprLine = hostText.split('\n')[11]!;
      const exprHover = service.getHover(hostUri, {
        line: 11,
        character: exprLine.indexOf('displayName') + 3,
      });
      expect(exprHover).not.toBeNull();
      const exprHoverText =
        typeof exprHover?.contents === 'string' ? exprHover.contents : exprHover?.contents.value;
      expect(exprHoverText).toContain('displayName: string');
      expect(exprHoverText).toContain('User full name');
      expect(
        exprLine.slice(exprHover!.range!.start.character, exprHover!.range!.end.character)
      ).toBe('displayName');
    } finally {
      service.dispose();
    }
  });

  it('provides component prop completions, imported tag completions, and scoped template expression completions', () => {
    const service = createSeaLanguageService();
    try {
      const badgeUri = 'file:///workspace/PillBadge.sea';
      const badgeText = `<script lang="ts">
export interface PillBadgeProps {
  /** Visible badge label */
  label: string;
  count: number;
  tone?: 'info' | 'warn';
}
let { label, count, tone } = props<PillBadgeProps>();
</script>
<template><span>{label}</span></template>
`;
      const hostUri = 'file:///workspace/HostComp.sea';
      const hostText = `<script lang="ts">
import PillBadge from './PillBadge.sea';
let totalItems = state(4);
const items = state([{ id: 1, title: 'One' }]);
</script>

<template>
  <PillBadge label="ok"  />
  {#each items as item}
    <span>{it}</span>
  {/each}
  <Pi
</template>
`;
      service.openDocument(badgeUri, badgeText, 1);
      service.openDocument(hostUri, hostText, 1);

      // 1. Inside `<PillBadge label="ok" | />` -> suggests `count` and `tone`, excludes already-set `label`
      const propLineIdx = 7;
      const propLine = hostText.split('\n')[propLineIdx]!;
      const attrSpaceCol = propLine.indexOf('/>') - 1;
      const propComps = service.getCompletions(hostUri, {
        line: propLineIdx,
        character: attrSpaceCol,
      });
      expect(propComps.items.some((i) => i.label === 'count')).toBe(true);
      expect(propComps.items.some((i) => i.label === 'tone')).toBe(true);
      expect(propComps.items.some((i) => i.label === 'label')).toBe(false);
      const countItem = propComps.items.find((i) => i.label === 'count');
      expect(countItem?.detail).toContain('required prop');
      expect(countItem?.detail).toContain('number');

      // 2. Typing `<Pi` -> suggests imported `<PillBadge>`
      const tagLineIdx = 11;
      const tagComps = service.getCompletions(hostUri, {
        line: tagLineIdx,
        character: hostText.split('\n')[tagLineIdx]!.length,
      });
      expect(tagComps.items.some((i) => i.label === '<PillBadge>')).toBe(true);

      // 3. Inside `{it}` in `{#each items as item}` -> suggests `item` and `totalItems` without `<Boundary>`
      const exprLineIdx = 9;
      const exprLine = hostText.split('\n')[exprLineIdx]!;
      const exprComps = service.getCompletions(hostUri, {
        line: exprLineIdx,
        character: exprLine.indexOf('{it') + 3,
      });
      expect(exprComps.items.some((i) => i.label === 'item')).toBe(true);
      expect(exprComps.items.some((i) => i.label === 'totalItems')).toBe(true);
      expect(exprComps.items.some((i) => i.label === '<Boundary>')).toBe(false);
    } finally {
      service.dispose();
    }
  });

  it('resolves Go-to-Definition across script, {#each}, imported .sea props/components, and disk .ts files', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sea-lsp-def-'));
    const helpersPath = path.join(tmpDir, 'helpers.ts');
    const badgePath = path.join(tmpDir, 'StatusBadge.sea');
    const hostPath = path.join(tmpDir, 'Dashboard.sea');

    fs.writeFileSync(
      helpersPath,
      `export function formatCount(n: number): string {\n  return String(n);\n}\n`,
      'utf8'
    );
    fs.writeFileSync(
      badgePath,
      `<script lang="ts">
export interface StatusBadgeProps {
  label: string;
  count: number;
}
let { label, count } = props<StatusBadgeProps>();
</script>
<template><span>{label}: {count}</span></template>
`,
      'utf8'
    );
    const hostText = `<script lang="ts">
import StatusBadge from './StatusBadge.sea';
import { formatCount } from './helpers';
interface Row {
  id: number;
  title: string;
}
let totalCount = state(12);
let rows = state<Row[]>([{ id: 1, title: 'Alpha' }]);
</script>

<template>
  <StatusBadge label="Active" count={totalCount} />
  <span>{formatCount(totalCount)}</span>
  {#each rows as row}
    <span>{row.title}</span>
  {/each}
</template>
`;
    fs.writeFileSync(hostPath, hostText, 'utf8');

    const service = createSeaLanguageService({ workspaceRoot: tmpDir });
    try {
      const hostUri = fsPathToUri(hostPath);
      const badgeUri = fsPathToUri(badgePath);
      const helpersUri = fsPathToUri(helpersPath);
      service.openDocument(hostUri, hostText, 1);

      const lines = hostText.split('\n');

      // 1. From `{totalCount}` in template (line 13) -> `let totalCount` in script (line 7)
      const defTotal = service.getDefinition(hostUri, {
        line: 13,
        character: lines[13]!.indexOf('totalCount') + 2,
      });
      expect(defTotal).not.toBeNull();
      expect(defTotal?.uri).toBe(hostUri);
      expect(defTotal?.range.start.line).toBe(7);

      // 2. From `<StatusBadge ... />` tag (line 12) -> `StatusBadge.sea` on disk (not open!)
      const defComponent = service.getDefinition(hostUri, {
        line: 12,
        character: lines[12]!.indexOf('StatusBadge') + 2,
      });
      expect(defComponent).not.toBeNull();
      expect(defComponent?.uri).toBe(badgeUri);

      // 3. From `count={totalCount}` prop name (line 12) -> `count: number;` inside `StatusBadge.sea` (line 3)
      const defProp = service.getDefinition(hostUri, {
        line: 12,
        character: lines[12]!.indexOf('count=') + 2,
      });
      expect(defProp).not.toBeNull();
      expect(defProp?.uri).toBe(badgeUri);
      expect(defProp?.range.start.line).toBe(3);

      // 4. From `{row.title}` (line 15) -> `row` in `{#each}` (line 14) and `title` in `interface Row` (line 5)
      const defRow = service.getDefinition(hostUri, {
        line: 15,
        character: lines[15]!.indexOf('row.') + 1,
      });
      expect(defRow).not.toBeNull();
      expect(defRow?.uri).toBe(hostUri);
      expect(defRow?.range.start.line).toBe(14);

      const defTitle = service.getDefinition(hostUri, {
        line: 15,
        character: lines[15]!.indexOf('title') + 2,
      });
      expect(defTitle).not.toBeNull();
      expect(defTitle?.uri).toBe(hostUri);
      expect(defTitle?.range.start.line).toBe(5);

      // 5. From `{formatCount(totalCount)}` (line 13) -> `helpers.ts` line 0
      const defHelper = service.getDefinition(hostUri, {
        line: 13,
        character: lines[13]!.indexOf('formatCount') + 3,
      });
      expect(defHelper).not.toBeNull();
      expect(defHelper?.uri).toBe(helpersUri);
      expect(defHelper?.range.start.line).toBe(0);

      // 6. From `./StatusBadge.sea` import path string (line 1) -> `StatusBadge.sea`
      const defImportSpec = service.getDefinition(hostUri, {
        line: 1,
        character: lines[1]!.indexOf('./StatusBadge.sea') + 4,
      });
      expect(defImportSpec).not.toBeNull();
      expect(defImportSpec?.uri).toBe(badgeUri);
    } finally {
      service.dispose();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('handles textDocument/definition, hover, and completion over JSON-RPC streams', async () => {
    const server = createSeaLanguageServer();
    const clientToServer = new PassThrough();
    const serverToClient = new PassThrough();
    server.listen(clientToServer, serverToClient);

    const received: JsonRpcMessage[] = [];
    serverToClient.on('data', (chunk: Buffer) => {
      const text = chunk.toString('utf-8');
      const parts = text.split('\r\n\r\n');
      for (let i = 1; i < parts.length; i += 2) {
        if (parts[i]) {
          try {
            received.push(JSON.parse(parts[i]!));
          } catch {
            // ignore partial frames
          }
        }
      }
    });

    const send = (msg: JsonRpcMessage) => {
      const body = JSON.stringify(msg);
      clientToServer.write(`Content-Length: ${Buffer.byteLength(body, 'utf-8')}\r\n\r\n${body}`);
    };

    const uri = 'file:///workspace/RpcTemplateTest.sea';
    const content = `<script lang="ts">
let score = state(100);
</script>

<template>
  <span>{score}</span>
</template>
`;

    send({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { capabilities: {} } });
    send({
      jsonrpc: '2.0',
      method: 'textDocument/didOpen',
      params: { textDocument: { uri, languageId: 'sea', version: 1, text: content } },
    });
    send({
      jsonrpc: '2.0',
      id: 2,
      method: 'textDocument/definition',
      params: { textDocument: { uri }, position: { line: 5, character: 10 } },
    });
    send({
      jsonrpc: '2.0',
      id: 3,
      method: 'textDocument/hover',
      params: { textDocument: { uri }, position: { line: 5, character: 10 } },
    });

    await new Promise((r) => setTimeout(r, 80));

    const defResp = received.find((m) => m.id === 2);
    expect(defResp?.result?.uri).toBe(uri);
    expect(defResp?.result?.range?.start?.line).toBe(1);

    const hoverResp = received.find((m) => m.id === 3);
    expect(hoverResp?.result?.contents?.value).toContain('score: number');

    send({ jsonrpc: '2.0', id: 4, method: 'shutdown', params: {} });
    await new Promise((r) => setTimeout(r, 40));
  });

  it('provides completions, hover docs, and clean diagnostics for reactive, crossfade, stagger, blur, and draw', () => {
    const service = createSeaLanguageService();
    const uri = 'file:///workspace/EcosystemDX.sea';
    const text = `<script lang="ts">
  const appStore = reactive({ open: false });
  const [send, receive] = crossfade({ duration: 200 });
</script>

<template>
  <div in:receive={{ key: 'box' }} out:send={{ key: 'box' }} transition:blur={{ amount: 6 }}>
    <svg viewBox="0 0 24 24">
      <path d="M2 12 L22 12" transition:draw={{ duration: 300, delay: stagger(1) }} />
    </svg>
  </div>
</template>
`;
    service.openDocument(uri, text, 1);
    const diags = service.getDiagnostics(uri);
    expect(diags.filter((d) => d.severity === DiagnosticSeverity.Error)).toEqual([]);

    const scriptCompletions = service.getCompletions(uri, { line: 1, character: 2 });
    const scriptLabels = scriptCompletions.items.map((i) => i.label);
    expect(scriptLabels).toContain('reactive');
    expect(scriptLabels).toContain('crossfade');
    expect(scriptLabels).toContain('stagger');

    const attrCompletions = service.getCompletions(uri, { line: 6, character: 60 });
    const attrLabels = attrCompletions.items.map((i) => i.label);
    expect(attrLabels).toContain('transition:blur');
    expect(attrLabels).toContain('transition:draw');

    const hoverReactive = service.getHover(uri, { line: 1, character: 21 });
    const reactiveDoc =
      typeof hoverReactive?.contents === 'string'
        ? hoverReactive.contents
        : hoverReactive?.contents.value;
    expect(reactiveDoc).toContain('reactive<T extends object>');

    const hoverCrossfade = service.getHover(uri, { line: 2, character: 28 });
    const crossfadeDoc =
      typeof hoverCrossfade?.contents === 'string'
        ? hoverCrossfade.contents
        : hoverCrossfade?.contents.value;
    expect(crossfadeDoc).toContain('crossfade');
    service.dispose();
  });
});

describe('Code Actions & Quick Fixes', () => {
  it('fixes className -> class, htmlFor -> for, and camelCase onClick -> onclick only on native elements', () => {
    const service = createSeaLanguageService({ enableTypeChecking: false });
    const uri = 'file:///workspace/JsxMistakes.sea';
    const text = `<script lang="ts">
import CustomButton from './CustomButton.sea';
let count = state(0);
function handleClick() {
  count++;
}
</script>

<template>
  <div className="card">
    <label htmlFor="email">Email</label>
    <input id="email" onChange={handleClick} />
    <button onClick={handleClick}>Save</button>
    <CustomButton className="custom" onClick={handleClick} />
  </div>
</template>
`;
    service.openDocument(uri, text, 1);

    const diags = service.getDiagnostics(uri);
    expect(diags.some((d) => d.code === 'SEA220')).toBe(true);
    expect(diags.some((d) => d.code === 'SEA221')).toBe(true);
    expect(diags.filter((d) => d.code === 'SEA222').length).toBe(2); // onChange + onClick on native elements only!

    // Ensure CustomButton props were NOT flagged
    const lines = text.split('\n');
    const classLine = lines.findIndex((l) => l.includes('<div className'));
    const buttonLine = lines.findIndex((l) => l.includes('<button onClick'));
    const customLine = lines.findIndex((l) => l.includes('<CustomButton'));
    expect(diags.some((d) => d.range.start.line === customLine)).toBe(false);

    // 1. Cursor on `className`
    const classActions = service.getCodeActions(uri, {
      start: { line: classLine, character: lines[classLine]!.indexOf('className') + 2 },
      end: { line: classLine, character: lines[classLine]!.indexOf('className') + 2 },
    });
    const fixClass = classActions.find((a) => a.title.includes("'class'"));
    expect(fixClass).toBeDefined();
    expect(fixClass?.kind).toBe(CodeActionKind.QuickFix);
    expect(fixClass?.isPreferred).toBe(true);
    const afterClassFix = applyTextEdits(text, fixClass!.edit!.changes![uri]!);
    expect(afterClassFix).toContain('<div class="card">');
    expect(afterClassFix).toContain('<CustomButton className="custom" onClick={handleClick} />');

    // 2. Cursor on `onClick`
    const clickActions = service.getCodeActions(uri, {
      start: { line: buttonLine, character: lines[buttonLine]!.indexOf('onClick') + 2 },
      end: { line: buttonLine, character: lines[buttonLine]!.indexOf('onClick') + 2 },
    });
    const fixClick = clickActions.find((a) => a.title.includes("'onclick'"));
    expect(fixClick).toBeDefined();
    const afterClickFix = applyTextEdits(text, fixClick!.edit!.changes![uri]!);
    expect(afterClickFix).toContain('<button onclick={handleClick}>Save</button>');

    // 3. `source.fixAll` fixes all 4 native mistakes at once without touching CustomButton
    const fixAllActions = service.getCodeActions(
      uri,
      { start: { line: 0, character: 0 }, end: { line: lines.length - 1, character: 0 } },
      { diagnostics: [], only: [CodeActionKind.SourceFixAll] }
    );
    expect(fixAllActions.length).toBe(1);
    const fixedAll = applyTextEdits(text, fixAllActions[0]!.edit!.changes![uri]!);
    expect(fixedAll).toContain('<div class="card">');
    expect(fixedAll).toContain('<label for="email">Email</label>');
    expect(fixedAll).toContain('<input id="email" onchange={handleClick} />');
    expect(fixedAll).toContain('<button onclick={handleClick}>Save</button>');
    expect(fixedAll).toContain('<CustomButton className="custom" onClick={handleClick} />');

    service.dispose();
  });

  it('splits mixed imports and rewrites mismatched imports between @sea/runtime, @sea/kit, and @sea/dom/actions', () => {
    const service = createSeaLanguageService({ enableTypeChecking: false });
    const uri = 'file:///workspace/Imports.sea';
    const text = `<script lang="ts">
  import { state, action as submitAction, json, redirect } from '@sea/runtime';
  import { derive, effect } from '@sea/kit';
  import { dialog, fade } from '@sea/runtime';
  let count = state(0);
</script>

<template>
  <span>{count}</span>
</template>
`;
    service.openDocument(uri, text, 1);

    const diags = service.getDiagnostics(uri);
    const importDiags = diags.filter((d) => d.code === 'SEA310');
    expect(importDiags.length).toBe(6); // action, json, redirect, derive, effect, dialog

    const lines = text.split('\n');

    // 1. Mixed import split (`@sea/runtime` + `@sea/kit`)
    const splitCol = lines[1]!.indexOf('action');
    const splitActions = service.getCodeActions(uri, {
      start: { line: 1, character: splitCol },
      end: { line: 1, character: splitCol + 3 },
    });
    const splitFix = splitActions.find((a) => a.title.includes('Split'));
    expect(splitFix).toBeDefined();
    const afterSplit = applyTextEdits(text, splitFix!.edit!.changes![uri]!);
    expect(afterSplit).toContain(
      "  import { state } from '@sea/runtime';\n  import { action as submitAction, json, redirect } from '@sea/kit';"
    );

    // 2. Full module move (`@sea/kit` -> `@sea/runtime`)
    const moveCol = lines[2]!.indexOf('derive');
    const moveActions = service.getCodeActions(uri, {
      start: { line: 2, character: moveCol },
      end: { line: 2, character: moveCol + 3 },
    });
    const moveFix = moveActions.find((a) => a.title.includes("to '@sea/runtime'"));
    expect(moveFix).toBeDefined();
    const afterMove = applyTextEdits(text, moveFix!.edit!.changes![uri]!);
    expect(afterMove).toContain("  import { derive, effect } from '@sea/runtime';");

    // 3. Multi-package `source.fixAll` splits dialog into `@sea/dom/actions` too
    const fixAll = service.getCodeActions(
      uri,
      { start: { line: 0, character: 0 }, end: { line: lines.length - 1, character: 0 } },
      { diagnostics: [], only: [CodeActionKind.SourceFixAll] }
    );
    expect(fixAll.length).toBe(1);
    const afterAll = applyTextEdits(text, fixAll[0]!.edit!.changes![uri]!);
    expect(afterAll).toContain("import { fade } from '@sea/runtime';");
    expect(afterAll).toContain("import { dialog } from '@sea/dom/actions';");
    expect(afterAll).toContain("import { derive, effect } from '@sea/runtime';");

    service.dispose();
  });

  it('provides Quick Fixes for Svelte runes ($state/$derived/$effect), compiler directives (@click, :class, onclick="fn"), and self-closing HTML tags (SEA214)', () => {
    const service = createSeaLanguageService({ enableTypeChecking: false });
    const uri = 'file:///workspace/DirectivesAndRunes.sea';
    const text = `<script lang="ts">
let count = $state(1);
let doubled = $derived(count * 2);
$effect(() => console.log(doubled));
function save() { count++; }
</script>

<template>
  <span className="pill" />
  <button @click.prevent={save}>Run</button>
  <button :class={active} onclick="save()">Apply</button>
</template>
`;
    service.openDocument(uri, text, 1);

    const fixAll = service.getCodeActions(
      uri,
      { start: { line: 0, character: 0 }, end: { line: 12, character: 0 } },
      { diagnostics: [], only: [CodeActionKind.SourceFixAll] }
    );
    expect(fixAll.length).toBe(1);

    const fixed = applyTextEdits(text, fixAll[0]!.edit!.changes![uri]!);
    expect(fixed).toContain('let count = state(1);');
    expect(fixed).toContain('let doubled = derive(() => count * 2);');
    expect(fixed).toContain('effect(() => console.log(doubled));');
    expect(fixed).toContain('<span class="pill"></span>');
    expect(fixed).toContain('<button on:click|prevent={save}>Run</button>');
    expect(fixed).toContain('<button class={active} onclick={() => save()}>Apply</button>');

    service.dispose();
  });

  it('advertises codeActionProvider in initialize and serves textDocument/codeAction over JSON-RPC', async () => {
    const server = createSeaLanguageServer();
    const clientToServer = new PassThrough();
    const serverToClient = new PassThrough();
    server.listen(clientToServer, serverToClient);

    const received: JsonRpcMessage[] = [];
    serverToClient.on('data', (chunk: Buffer) => {
      const text = chunk.toString('utf-8');
      const parts = text.split('\r\n\r\n');
      for (let i = 1; i < parts.length; i += 2) {
        if (parts[i]) {
          try {
            received.push(JSON.parse(parts[i]!));
          } catch {
            // ignore
          }
        }
      }
    });

    const send = (msg: JsonRpcMessage) => {
      const body = JSON.stringify(msg);
      clientToServer.write(`Content-Length: ${Buffer.byteLength(body, 'utf-8')}\r\n\r\n${body}`);
    };

    const uri = 'file:///workspace/RpcQuickFix.sea';
    const content = `<script lang="ts">
import { state, json } from '@sea/runtime';
let n = state(0);
const bump = () => { n++; };
</script>

<template>
  <button className="primary" onClick={bump}>{n}: {json}</button>
</template>
`;

    send({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { capabilities: {} } });
    send({
      jsonrpc: '2.0',
      method: 'textDocument/didOpen',
      params: { textDocument: { uri, languageId: 'sea', version: 1, text: content } },
    });
    send({
      jsonrpc: '2.0',
      id: 2,
      method: 'textDocument/codeAction',
      params: {
        textDocument: { uri },
        range: { start: { line: 7, character: 10 }, end: { line: 7, character: 35 } },
        context: { diagnostics: [] },
      },
    });

    await new Promise((r) => setTimeout(r, 80));

    const initResp = received.find((m) => m.id === 1);
    expect(initResp?.result?.capabilities?.codeActionProvider).toEqual({
      codeActionKinds: [CodeActionKind.QuickFix, CodeActionKind.SourceFixAll],
      resolveProvider: false,
    });

    const caResp = received.find((m) => m.id === 2);
    expect(Array.isArray(caResp?.result)).toBe(true);
    const titles = (caResp?.result as any[]).map((a) => a.title);
    expect(titles.some((t) => t.includes("'class'"))).toBe(true);
    expect(titles.some((t) => t.includes("'onclick'"))).toBe(true);

    send({ jsonrpc: '2.0', id: 3, method: 'shutdown', params: {} });
    await new Promise((r) => setTimeout(r, 40));
  });
});

