import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { compile } from '@sea/compiler';
import prettier from 'prettier';
import { describe, expect, it } from 'vitest';
import seaPlugin, { formatSea } from '../src/index';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '../../..');

describe('prettier-plugin-sea', () => {
  it('formats <script>, <template>, and <style> uniformly via prettier.format', async () => {
    const dirty = `<style>
.btn{color:red;background:white;}
</style>

<template>
<div class="wrap"><h1>{  count  }</h1><button onclick|preventDefault={()=>{count+=1}}>Add</button></div>
</template>

<script lang="ts">
let count=state( 0 )
const doubled=derive(()=>count*2)
</script>`;

    const formatted = await prettier.format(dirty, {
      parser: 'sea',
      plugins: [seaPlugin],
      singleQuote: true,
      semi: true,
      tabWidth: 2,
    });

    expect(formatted).toBe(`<script lang="ts">
  let count = state(0);
  const doubled = derive(() => count * 2);
</script>

<template>
  <div class="wrap">
    <h1>{count}</h1>
    <button
      onclick|preventDefault={() => {
        count += 1;
      }}
    >
      Add
    </button>
  </div>
</template>

<style>
  .btn {
    color: red;
    background: white;
  }
</style>
`);

    // Verify idempotency
    const secondPass = await formatSea(formatted, { singleQuote: true, semi: true });
    expect(secondPass).toBe(formatted);
  });

  it('respects seaIndentScriptAndStyle: false and JS <script> options', async () => {
    const src = `<script>
const   x = state( "hello" );
</script>

<template><p>{ x }</p></template>

<style global lang="scss">
.card { .title { font-weight: 700; } }
</style>`;

    const out = await formatSea(src, {
      seaIndentScriptAndStyle: false,
      singleQuote: true,
      semi: false,
    });

    expect(out).toBe(`<script>
const x = state('hello')
</script>

<template>
  <p>{x}</p>
</template>

<style global lang="scss">
.card {
  .title {
    font-weight: 700;
  }
}
</style>
`);
  });

  it('preserves inline whitespace, <pre> raw text, void vs empty tags, and Sea directives', async () => {
    const src = `<template>
  <div class="row" class:active={isActive} style:color={hexColor} prop:items={list} ref={boxEl} {...rest}>
    <span>100 / { divisor  } = </span><strong>{ ratio }</strong>
    <input type="text" required {disabled} title="Hello { userName  }" />
    <div class="placeholder"></div>
    <textarea></textarea>
    <pre>  keep
    exact spacing  </pre>
    <RouterView />
    <slot name="footer" />
    <span slot="badge" on:custom|once={( e )=>handleCustom( e )}>Go</span>
  </div>
</template>`;

    const out = await formatSea(src, { singleQuote: true });

    expect(out).toContain('<span>100 / {divisor} = </span>');
    expect(out).toContain('title="Hello {userName}"');
    expect(out).toContain('<div class="placeholder"></div>');
    expect(out).toContain('<textarea></textarea>');
    expect(out).toContain(`<pre>  keep
    exact spacing  </pre>`);
    expect(out).toContain('<RouterView />');
    expect(out).toContain('<slot name="footer" />');
    expect(out).toContain('on:custom|once={(e) => handleCustom(e)}');
    expect(await formatSea(out, { singleQuote: true })).toBe(out);
  });

  it('formats control flow blocks ({#if}, {:else if}, {#each}, {@const}, {@html})', async () => {
    const src = `<template>
{#if status==='loading'}<p>Loading...</p>{:else if status==='error'}<p>{errorMsg}</p>{:else}{#each items as item,idx (item.id)}{@const label=item.name.toUpperCase()}<div>{@html   item.summary  }<span>{idx}: {label}</span></div>{:else}<p>Empty</p>{/each}{/if}
</template>`;

    const out = await formatSea(src, { singleQuote: true });
    expect(out).toBe(`<template>
  {#if status === 'loading'}
    <p>Loading...</p>
  {:else if status === 'error'}
    <p>{errorMsg}</p>
  {:else}
    {#each items as item, idx (item.id)}
      {@const label = item.name.toUpperCase()}
      <div>
        {@html item.summary}
        <span>{idx}: {label}</span>
      </div>
    {:else}
      <p>Empty</p>
    {/each}
  {/if}
</template>
`);
    expect(await formatSea(out, { singleQuote: true })).toBe(out);
  });

  it('supports singleAttributePerLine and preserves top-level HTML comments', async () => {
    const src = `<!-- Header comment -->
<template>
  <button type="button" class="primary" disabled={busy}>Save</button>
</template>`;

    const out = await formatSea(src, {
      singleAttributePerLine: true,
      singleQuote: true,
    });

    expect(out).toBe(`<!-- Header comment -->
<template>
  <button
    type="button"
    class="primary"
    disabled={busy}
  >
    Save
  </button>
</template>
`);
  });

  it('formats representative .sea components idempotently while keeping compilation valid', async () => {
    const files: Array<{ name: string; code: string }> = [
      {
        name: 'Counter.sea',
        code: `<script lang="ts">
let count = state( 0 );
const doubled = derive(() => count * 2);
</script>
<template>
<div class="card"><h2>{count}</h2><p>{doubled}</p><button onclick={() => count++}>+</button></div>
</template>
<style>
.card { padding: 12px; color: #0f172a; }
</style>`,
      },
      {
        name: 'TodoList.sea',
        code: `<script lang="ts">
interface Todo { id: number; title: string; done: boolean }
let items = state<Todo[]>([{ id: 1, title: 'Ship Sea', done: false }]);
let draft = state('');
function addItem() {
  if (!draft.trim()) return;
  items = [...items, { id: Date.now(), title: draft.trim(), done: false }];
  draft = '';
}
</script>
<template>
<form onsubmit|preventDefault={addItem}><input bind:value={draft} /><button type="submit">Add</button></form>
<ul>{#each items as item (item.id)}<li class:done={item.done}>{item.title}</li>{/each}</ul>
</template>`,
      },
    ];

    const playgroundApp = path.join(repoRoot, 'playground/src/App.sea');
    if (fs.existsSync(playgroundApp)) {
      files.push({
        name: 'playground/src/App.sea',
        code: fs.readFileSync(playgroundApp, 'utf8'),
      });
    }

    for (const file of files) {
      const pass1 = await formatSea(file.code, { singleQuote: true, semi: true, tabWidth: 2 });
      const pass2 = await formatSea(pass1, { singleQuote: true, semi: true, tabWidth: 2 });
      expect(pass2, `Idempotency failed for ${file.name}`).toBe(pass1);

      const compiled = compile(pass1, { filename: file.name, target: 'dom' });
      const errors = compiled.diagnostics.filter((d) => d.severity === 'error');
      expect(errors, `Formatted ${file.name} failed compilation`).toEqual([]);
    }
  });

  it('throws a SyntaxError with location on malformed .sea files', async () => {
    await expect(
      formatSea(`<template><div><span>Unclosed</template>`)
    ).rejects.toThrow(/SEA201|SEA202|SyntaxError/);
  });

  it('formats {#await}, transition/animate directives, inline boundary {:catch}, and <portal> idempotently', async () => {
    const src = `<template>
<Boundary onerror={ logError }>
{#await fetchUser( id )}<p>Loading</p>{:then user}<div transition:fade={{ duration:150 }}>{ user.name }</div>{:catch err}<p>{ err.message }</p>{/await}
{:catch err, reset}<button onclick={ reset }>Reset { err }</button>
</Boundary>
<portal target="#modal" disabled={ isInline }><div in:fly={{y:10}} out:scale|local>Modal</div></portal>
<ul>{#each items as item (item.id)}<li animate:flip={{duration:200}}>{item.name}</li>{/each}</ul>
</template>`;

    const out = await formatSea(src, { singleQuote: true });
    expect(out).toBe(`<template>
  <Boundary onerror={logError}>
    {#await fetchUser(id)}
      <p>Loading</p>
    {:then user}
      <div transition:fade={{ duration: 150 }}>{user.name}</div>
    {:catch err}
      <p>{err.message}</p>
    {/await}
  {:catch err, reset}
    <button onclick={reset}>Reset {err}</button>
  </Boundary>
  <portal target="#modal" disabled={isInline}>
    <div in:fly={{ y: 10 }} out:scale|local>Modal</div>
  </portal>
  <ul>
    {#each items as item (item.id)}
      <li animate:flip={{ duration: 200 }}>{item.name}</li>
    {/each}
  </ul>
</template>
`);
    expect(await formatSea(out, { singleQuote: true })).toBe(out);
  });

  it('formats two-way bind:, use: actions, directive shorthands, style units, and event modifiers idempotently', async () => {
    const src = `<template>
<input bind:value use:focus class:active style:color|important style:width.px={ w } prop:disabled bind:checked={ checked } use:tip={ msg } onkeydown|ctrl|enter={ submit } />
</template>`;

    const out = await formatSea(src, { singleQuote: true });
    expect(out).toBe(`<template>
  <input
    bind:value
    use:focus
    class:active
    style:color|important
    style:width.px={w}
    prop:disabled
    bind:checked={checked}
    use:tip={msg}
    onkeydown|ctrl|enter={submit}
  />
</template>
`);
    expect(await formatSea(out, { singleQuote: true })).toBe(out);
  });

  it('preserves children inside components whose lowercase tag matches HTML void elements (e.g. <Link>)', async () => {
    const src = `<template><nav><Link to="/">Home</Link><Link to="/docs">Docs</Link></nav></template>`;
    const out = await formatSea(src, { singleQuote: true });
    expect(out).toContain('<Link to="/">Home</Link>');
    expect(out).toContain('<Link to="/docs">Docs</Link>');
    expect(await formatSea(out, { singleQuote: true })).toBe(out);
  });
});

