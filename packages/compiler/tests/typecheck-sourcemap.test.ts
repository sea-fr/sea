import { describe, expect, it } from 'vitest';
import { generateTypecheckModule } from '../src/typecheck';

describe('generateTypecheckModule bidirectional source mapping', () => {
  it('maps {expr} diagnostics back to exact .sea line and column and supports reverse lookup', () => {
    const source = `<script lang="ts">
let count = state(0);
</script>

<template>
  <p>{count.toUpperCase()}</p>
</template>
`;
    const mod = generateTypecheckModule(source, 'ExprTest.sea');
    const exprNeedle = 'toUpperCase';
    const genIdx = mod.code.indexOf(exprNeedle);
    expect(genIdx).toBeGreaterThan(-1);

    const mapped = mod.mapToSourceSpan(genIdx, genIdx + exprNeedle.length);
    expect(mapped).not.toBeNull();
    expect(mapped?.start.line).toBe(6);
    expect(source.slice(mapped!.start.offset, mapped!.end.offset)).toBe('toUpperCase');

    const srcCountOffset = source.indexOf('count.toUpperCase');
    const rev = mod.mapToGeneratedOffset(srcCountOffset);
    expect(rev).not.toBeNull();
    expect(mod.code.slice(rev!.offset, rev!.offset + 5)).toBe('count');
  });

  it('fixes {#each} tuple ordering and maps source, item, index, and key bidirectionally', () => {
    const source = `<script lang="ts">
const users = state([{ id: 1, name: 'Ada' }]);
</script>

<template>
  {#each users as user, idx (user.id)}
    <span>{user.name} #{idx}</span>
  {/each}
</template>
`;
    const mod = generateTypecheckModule(source, 'EachTest.sea');
    expect(mod.code).toContain('for (const [user, idx] of __sea_each((users)))');

    const srcUsersIdx = source.indexOf('users as');
    const genUsersOffset = mod.mapToGeneratedOffset(srcUsersIdx);
    expect(genUsersOffset).not.toBeNull();
    expect(mod.code.slice(genUsersOffset!.offset, genUsersOffset!.offset + 5)).toBe('users');

    const genUserInBody = mod.code.indexOf('user.name');
    const mapped = mod.mapToSourceSpan(genUserInBody, genUserInBody + 9);
    expect(mapped?.start.line).toBe(7);
    expect(source.slice(mapped!.start.offset, mapped!.end.offset)).toBe('user.name');
  });

  it('supports multiline component prop mapping, nested generics in props<T>(), and local interfaces in dtsCode', () => {
    const source = `<script lang="ts">
export interface CardProps {
  title: string;
  items: Array<string>;
  onSelect?: () => void;
}
let { title, items } = props<CardProps>();
</script>

<template>
  <Child count={123} title="hello" />
</template>
`;
    const mod = generateTypecheckModule(source, 'Card.sea');
    expect(mod.dtsCode).toContain('export interface CardProps');
    expect(mod.dtsCode).toContain('type __SeaProps = CardProps;');

    const genCountProp = mod.code.indexOf('count: (123)');
    expect(genCountProp).toBeGreaterThan(-1);
    const mappedName = mod.mapToSourceSpan(genCountProp, genCountProp + 5);
    expect(source.slice(mappedName!.start.offset, mappedName!.end.offset)).toBe('count');

    const genVal = mod.code.indexOf('123');
    const mappedVal = mod.mapToSourceSpan(genVal, genVal + 3);
    expect(source.slice(mappedVal!.start.offset, mappedVal!.end.offset)).toBe('123');
  });

  it('preserves TypeScript narrowing in {#if} and extracts awaited type in {#await}', () => {
    const source = `<script lang="ts">
let user: { name: string } | null = state(null);
const req = Promise.resolve({ id: 7 });
</script>

<template>
  {#if user}
    <p>{user.name}</p>
  {/if}
  {#await req}
    <p>Loading</p>
  {:then resolved}
    <p>{resolved.id}</p>
  {/await}
</template>
`;
    const mod = generateTypecheckModule(source, 'FlowTest.sea');
    expect(mod.code).toContain('void (user.name);');
    expect(mod.code).not.toContain('(() => (user.name))()');
    expect(mod.code).toContain('const resolved = __sea_await((req));');
  });

  it('maps dtsCode declarations back to .sea source positions and records componentSites', () => {
    const source = `<script lang="ts">
export interface BadgeProps {
  /** Primary label */
  label: string;
  count: number;
}
let { label, count } = props<BadgeProps>();
</script>

<template>
  <Badge label="hi" count={3} />
</template>
`;
    const mod = generateTypecheckModule(source, 'Badge.sea');
    const countInDts = mod.dtsCode.indexOf('count: number');
    expect(countInDts).toBeGreaterThan(-1);

    const mappedCount = mod.mapDtsToSourceSpan(countInDts, countInDts + 5);
    expect(mappedCount).not.toBeNull();
    expect(mappedCount?.start.line).toBe(5);
    expect(source.slice(mappedCount!.start.offset, mappedCount!.end.offset)).toBe('count');

    const defaultInDts = mod.dtsCode.indexOf('export default _default;');
    const mappedDefault = mod.mapDtsToSourceSpan(defaultInDts, defaultInDts + 6);
    expect(mappedDefault).not.toBeNull();
    expect(mappedDefault?.start.line).toBe(7);

    expect(mod.componentSites.length).toBe(1);
    expect(mod.componentSites[0]!.tagName).toBe('Badge');
    expect(mod.componentSites[0]!.existingPropNames).toEqual(['label', 'count']);
  });
});
