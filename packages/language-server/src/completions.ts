import {
  type CompletionItem,
  CompletionItemKind,
  type CompletionList,
  InsertTextFormat,
} from './types';

export const SCRIPT_COMPLETIONS: CompletionItem[] = [
  {
    label: 'state',
    kind: CompletionItemKind.Function,
    detail: 'state<T>(initialValue: T): T',
    documentation: {
      kind: 'markdown',
      value:
        'Declares a fine-grained reactive state variable in Sea. Mutating it directly triggers surgical DOM updates.',
    },
    insertText: 'state(${1:0})',
    insertTextFormat: InsertTextFormat.Snippet,
  },
  {
    label: 'derive',
    kind: CompletionItemKind.Function,
    detail: 'derive<T>(fn: () => T): T',
    documentation: {
      kind: 'markdown',
      value:
        'Creates a memoized derived value in Sea that automatically tracks dependencies and recalculates only when dependencies change.',
    },
    insertText: 'derive(() => ${1:computation})',
    insertTextFormat: InsertTextFormat.Snippet,
  },
  {
    label: 'effect',
    kind: CompletionItemKind.Function,
    detail: 'effect(fn: () => void | (() => void)): () => void',
    documentation: {
      kind: 'markdown',
      value:
        'Runs a side-effect whenever any tracked signals change. Return an optional cleanup function.',
    },
    insertText: 'effect(() => {\n\t${0}\n});',
    insertTextFormat: InsertTextFormat.Snippet,
  },
  {
    label: 'reactive',
    kind: CompletionItemKind.Function,
    detail: 'reactive<T extends object>(initial: T): T',
    documentation: {
      kind: 'markdown',
      value:
        'Creates a deeply reactive proxy object/store that can be shared across modules and tracked automatically in templates and effects.',
    },
    insertText: 'reactive({\n\t${0}\n})',
    insertTextFormat: InsertTextFormat.Snippet,
  },
  {
    label: 'batch',
    kind: CompletionItemKind.Function,
    detail: 'batch<T>(fn: () => T): T',
    documentation: {
      kind: 'markdown',
      value: 'Coalesces multiple signal mutations into a single flush cycle.',
    },
    insertText: 'batch(() => {\n\t${0}\n});',
    insertTextFormat: InsertTextFormat.Snippet,
  },
  {
    label: 'onCleanup',
    kind: CompletionItemKind.Function,
    detail: 'onCleanup(fn: () => void): void',
    documentation: {
      kind: 'markdown',
      value: 'Registers a disposal callback for the current active reactive owner or effect.',
    },
    insertText: 'onCleanup(() => {\n\t${0}\n});',
    insertTextFormat: InsertTextFormat.Snippet,
  },
  {
    label: 'crossfade',
    kind: CompletionItemKind.Function,
    detail: 'crossfade(defaults?: CrossfadeParams): [TransitionFn, TransitionFn]',
    documentation: {
      kind: 'markdown',
      value:
        'Creates paired `[send, receive]` transitions for smoothly morphing elements across `{#if}` and `{#each}` blocks by matching `key`.',
    },
    insertText: 'const [send, receive] = crossfade({ duration: ${1:250} });',
    insertTextFormat: InsertTextFormat.Snippet,
  },
  {
    label: 'stagger',
    kind: CompletionItemKind.Function,
    detail: 'stagger(index: number, options?: { step?: number; base?: number; max?: number }): number',
    documentation: {
      kind: 'markdown',
      value:
        'Computes capped stagger delay (ms) for `{#each items as item, idx (item.id)}` transitions.',
    },
    insertText: 'stagger(${1:idx}, { step: ${2:40}, max: ${3:240} })',
    insertTextFormat: InsertTextFormat.Snippet,
  },
  {
    label: 'props',
    kind: CompletionItemKind.Function,
    detail: 'props<T extends object>(): T',
    documentation: {
      kind: 'markdown',
      value:
        'Extracts strongly-typed input properties passed by the parent component.',
    },
    insertText: 'props<${1:Props}>()',
    insertTextFormat: InsertTextFormat.Snippet,
  },
  {
    label: 'bindable',
    kind: CompletionItemKind.Function,
    detail: 'bindable<T>(defaultValue?: T): T',
    documentation: {
      kind: 'markdown',
      value:
        'Declares a two-way bindable prop that can be bound in parent templates via `bind:propName`.',
    },
    insertText: 'bindable(${1:undefined})',
    insertTextFormat: InsertTextFormat.Snippet,
  },
  {
    label: 'context',
    kind: CompletionItemKind.Function,
    detail: 'context<T>(key: symbol | string, defaultValue?: T): { provide(value: T): void; inject(): T }',
    documentation: {
      kind: 'markdown',
      value:
        'Scoped dependency injection context shared down the component tree across portals.',
    },
    insertText: 'context<${1:T}>(${2:key})',
    insertTextFormat: InsertTextFormat.Snippet,
  },
  {
    label: 'createResource',
    kind: CompletionItemKind.Function,
    detail: 'createResource<T, S>(source: () => S, fetcher: (source: S) => Promise<T>): Resource<T>',
    documentation: {
      kind: 'markdown',
      value:
        'Creates an async resource signal tied to a reactive source with `.loading()`, `.error()`, and automatic race cancellation.',
    },
    insertText: 'createResource(() => ${1:source}, async (${2:arg}) => {\n\t${0}\n})',
    insertTextFormat: InsertTextFormat.Snippet,
  },
  {
    label: 'optimistic',
    kind: CompletionItemKind.Function,
    detail: 'optimistic<T, A>(source: () => T, updateFn: (current: T, action: A) => T): [() => T, (action: A) => () => void]',
    documentation: {
      kind: 'markdown',
      value:
        'Optimistic UI state for instant mutations with automatic rollback when server validation resolves.',
    },
    insertText: 'optimistic(() => ${1:source}, (${2:current}, ${3:action}) => ${4:updated})',
    insertTextFormat: InsertTextFormat.Snippet,
  },
  {
    label: 'onMount',
    kind: CompletionItemKind.Function,
    detail: 'onMount(fn: () => void | (() => void)): void',
    documentation: {
      kind: 'markdown',
      value: 'Executes once when the component is mounted to the DOM in the browser.',
    },
    insertText: 'onMount(() => {\n\t${0}\n});',
    insertTextFormat: InsertTextFormat.Snippet,
  },
  {
    label: 'onDestroy',
    kind: CompletionItemKind.Function,
    detail: 'onDestroy(fn: () => void): void',
    documentation: {
      kind: 'markdown',
      value: 'Executes when the component is unmounted from the DOM.',
    },
    insertText: 'onDestroy(() => {\n\t${0}\n});',
    insertTextFormat: InsertTextFormat.Snippet,
  },
  {
    label: 'tick',
    kind: CompletionItemKind.Function,
    detail: 'tick(): Promise<void>',
    documentation: {
      kind: 'markdown',
      value: 'Returns a promise that resolves after any pending DOM updates are applied.',
    },
    insertText: 'await tick();',
    insertTextFormat: InsertTextFormat.Snippet,
  },
];

export const DIRECTIVE_COMPLETIONS: CompletionItem[] = [
  {
    label: 'bind:value',
    kind: CompletionItemKind.Property,
    detail: 'bind:value={stateVar}',
    documentation: {
      kind: 'markdown',
      value: 'Two-way binding for `<input>`, `<textarea>`, or `<select>`. Coerces number and range inputs automatically.',
    },
    insertText: 'bind:value={${1:value}}',
    insertTextFormat: InsertTextFormat.Snippet,
  },
  {
    label: 'bind:checked',
    kind: CompletionItemKind.Property,
    detail: 'bind:checked={booleanVar}',
    documentation: {
      kind: 'markdown',
      value: 'Two-way boolean binding for checkbox input elements.',
    },
    insertText: 'bind:checked={${1:checked}}',
    insertTextFormat: InsertTextFormat.Snippet,
  },
  {
    label: 'bind:group',
    kind: CompletionItemKind.Property,
    detail: 'bind:group={selectedVar}',
    documentation: {
      kind: 'markdown',
      value: 'Groups multiple radio buttons or checkboxes to bind single or multi-selection.',
    },
    insertText: 'bind:group={${1:group}}',
    insertTextFormat: InsertTextFormat.Snippet,
  },
  {
    label: 'bind:open',
    kind: CompletionItemKind.Property,
    detail: 'bind:open={isOpen}',
    documentation: {
      kind: 'markdown',
      value: 'Two-way open state binding for `<dialog>` and `<details>`.',
    },
    insertText: 'bind:open={${1:isOpen}}',
    insertTextFormat: InsertTextFormat.Snippet,
  },
  {
    label: 'bind:this',
    kind: CompletionItemKind.Property,
    detail: 'bind:this={elementRef}',
    documentation: {
      kind: 'markdown',
      value: 'Assigns the real DOM node reference to a variable upon mounting.',
    },
    insertText: 'bind:this={${1:elRef}}',
    insertTextFormat: InsertTextFormat.Snippet,
  },
  {
    label: 'bind:clientWidth',
    kind: CompletionItemKind.Property,
    detail: 'bind:clientWidth={w}',
    documentation: {
      kind: 'markdown',
      value: 'ResizeObserver-backed dimension binding for element client width.',
    },
    insertText: 'bind:clientWidth={${1:width}}',
    insertTextFormat: InsertTextFormat.Snippet,
  },
  {
    label: 'bind:clientHeight',
    kind: CompletionItemKind.Property,
    detail: 'bind:clientHeight={h}',
    documentation: {
      kind: 'markdown',
      value: 'ResizeObserver-backed dimension binding for element client height.',
    },
    insertText: 'bind:clientHeight={${1:height}}',
    insertTextFormat: InsertTextFormat.Snippet,
  },
  {
    label: 'use:action',
    kind: CompletionItemKind.Method,
    detail: 'use:actionName={parameters}',
    documentation: {
      kind: 'markdown',
      value: 'Invokes a reusable DOM action directive with `update` and `destroy` lifecycle callbacks.',
    },
    insertText: 'use:${1:action}={${2:params}}',
    insertTextFormat: InsertTextFormat.Snippet,
  },
  {
    label: 'transition:fade',
    kind: CompletionItemKind.Event,
    detail: 'transition:fade={{ duration: 200 }}',
    documentation: {
      kind: 'markdown',
      value: 'Built-in Web Animations API opacity fade transition for element entrance and exit.',
    },
    insertText: 'transition:fade={{ duration: ${1:200} }}',
    insertTextFormat: InsertTextFormat.Snippet,
  },
  {
    label: 'transition:fly',
    kind: CompletionItemKind.Event,
    detail: 'transition:fly={{ y: 20, duration: 200 }}',
    documentation: {
      kind: 'markdown',
      value: 'Built-in Web Animations API slide and fade translation transition.',
    },
    insertText: 'transition:fly={{ y: ${1:20}, duration: ${2:200} }}',
    insertTextFormat: InsertTextFormat.Snippet,
  },
  {
    label: 'transition:scale',
    kind: CompletionItemKind.Event,
    detail: 'transition:scale={{ duration: 200 }}',
    documentation: {
      kind: 'markdown',
      value: 'Built-in Web Animations API zoom scale entrance and exit transition.',
    },
    insertText: 'transition:scale={{ duration: ${1:200} }}',
    insertTextFormat: InsertTextFormat.Snippet,
  },
  {
    label: 'transition:slide',
    kind: CompletionItemKind.Event,
    detail: 'transition:slide={{ duration: 200 }}',
    documentation: {
      kind: 'markdown',
      value: 'Built-in Web Animations API vertical slide height transition.',
    },
    insertText: 'transition:slide={{ duration: ${1:200} }}',
    insertTextFormat: InsertTextFormat.Snippet,
  },
  {
    label: 'transition:blur',
    kind: CompletionItemKind.Event,
    detail: 'transition:blur={{ amount: 8, duration: 250 }}',
    documentation: {
      kind: 'markdown',
      value: 'Built-in Web Animations API Gaussian blur and opacity fade transition.',
    },
    insertText: 'transition:blur={{ amount: ${1:8}, duration: ${2:250} }}',
    insertTextFormat: InsertTextFormat.Snippet,
  },
  {
    label: 'transition:draw',
    kind: CompletionItemKind.Event,
    detail: 'transition:draw={{ duration: 400 }}',
    documentation: {
      kind: 'markdown',
      value: 'SVG stroke-dashoffset path drawing transition for `<path>`, `<circle>`, and `<rect>` inside `<svg>`.',
    },
    insertText: 'transition:draw={{ duration: ${1:400} }}',
    insertTextFormat: InsertTextFormat.Snippet,
  },
  {
    label: 'animate:flip',
    kind: CompletionItemKind.Event,
    detail: 'animate:flip={{ duration: 250 }}',
    documentation: {
      kind: 'markdown',
      value: 'Smooth FLIP reordering animation on keyed list items inside `{#each ... (id)}`.',
    },
    insertText: 'animate:flip={{ duration: ${1:250} }}',
    insertTextFormat: InsertTextFormat.Snippet,
  },
  {
    label: 'class:active',
    kind: CompletionItemKind.Property,
    detail: 'class:className={booleanCondition}',
    documentation: {
      kind: 'markdown',
      value: 'Conditionally toggles a CSS class based on a boolean reactive expression.',
    },
    insertText: 'class:${1:active}={${2:isActive}}',
    insertTextFormat: InsertTextFormat.Snippet,
  },
  {
    label: 'style:width.px',
    kind: CompletionItemKind.Property,
    detail: 'style:property.unit={val}',
    documentation: {
      kind: 'markdown',
      value: 'Reactive inline style directive with unit suffix shorthand.',
    },
    insertText: 'style:${1:width.px}={${2:w}}',
    insertTextFormat: InsertTextFormat.Snippet,
  },
  {
    label: 'class={expr}',
    kind: CompletionItemKind.Property,
    detail: 'class={classes}',
    documentation: {
      kind: 'markdown',
      value: 'Dynamic CSS class expression binding on an element.',
    },
    insertText: 'class={${1:className}}',
    insertTextFormat: InsertTextFormat.Snippet,
  },
  {
    label: 'style={expr}',
    kind: CompletionItemKind.Property,
    detail: 'style={styles}',
    documentation: {
      kind: 'markdown',
      value: 'Dynamic inline style expression binding on an element.',
    },
    insertText: 'style={${1:styles}}',
    insertTextFormat: InsertTextFormat.Snippet,
  },
  {
    label: 'onclick',
    kind: CompletionItemKind.Event,
    detail: 'onclick={handler}',
    documentation: {
      kind: 'markdown',
      value: 'Attaches a click event handler with automatic delegation (`on:click|prevent={handler}` also supported).',
    },
    insertText: 'onclick={${1:handler}}',
    insertTextFormat: InsertTextFormat.Snippet,
  },
  {
    label: 'on:click|prevent',
    kind: CompletionItemKind.Event,
    detail: 'on:event|modifier={handler}',
    documentation: {
      kind: 'markdown',
      value: 'Attaches an event listener with declarative modifiers (`prevent`, `stop`, `enter`, `once`).',
    },
    insertText: 'on:${1:click}|${2:prevent}={${3:handler}}',
    insertTextFormat: InsertTextFormat.Snippet,
  },
  {
    label: 'ref={elRef}',
    kind: CompletionItemKind.Property,
    detail: 'ref={elRef}',
    documentation: {
      kind: 'markdown',
      value: 'Captures the underlying DOM element reference (`bind:this={elRef}` also supported).',
    },
    insertText: 'ref={${1:elRef}}',
    insertTextFormat: InsertTextFormat.Snippet,
  },
];

export const TEMPLATE_BLOCK_COMPLETIONS: CompletionItem[] = [
  {
    label: '{#if condition}',
    kind: CompletionItemKind.Snippet,
    detail: '{#if condition}...{/if}',
    documentation: {
      kind: 'markdown',
      value: 'Conditional control-flow block in Sea templates.',
    },
    insertText: '{#if ${1:condition}}\n\t${0}\n{/if}',
    insertTextFormat: InsertTextFormat.Snippet,
  },
  {
    label: '{#each items as item (key)}',
    kind: CompletionItemKind.Snippet,
    detail: '{#each items as item (item.id)}...{/each}',
    documentation: {
      kind: 'markdown',
      value: 'Keyed list iteration using Sea\'s O(n log n) LIS reconciliation algorithm.',
    },
    insertText: '{#each ${1:items} as ${2:item} (${2:item}.${3:id})}\n\t${0}\n{/each}',
    insertTextFormat: InsertTextFormat.Snippet,
  },
  {
    label: '{#await promise}',
    kind: CompletionItemKind.Snippet,
    detail: '{#await promise}...{:then val}...{:catch err}...{/await}',
    documentation: {
      kind: 'markdown',
      value: 'Declarative async promise block with loading, resolved, and error branches.',
    },
    insertText: '{#await ${1:promise}}\n\t<p>Loading...</p>\n{:then ${2:data}}\n\t${0}\n{:catch ${3:err}}\n\t<p>{${3:err}.message}</p>\n{/await}',
    insertTextFormat: InsertTextFormat.Snippet,
  },
  {
    label: '{:else if condition}',
    kind: CompletionItemKind.Snippet,
    detail: '{:else if condition}',
    documentation: {
      kind: 'markdown',
      value: 'Secondary conditional branch inside `{#if}`.',
    },
    insertText: '{:else if ${1:condition}}',
    insertTextFormat: InsertTextFormat.Snippet,
  },
  {
    label: '{:else}',
    kind: CompletionItemKind.Snippet,
    detail: '{:else}',
    documentation: {
      kind: 'markdown',
      value: 'Default fallback branch for `{#if}` or `{#each}`.',
    },
    insertText: '{:else}',
    insertTextFormat: InsertTextFormat.PlainText,
  },
  {
    label: '{@html content}',
    kind: CompletionItemKind.Snippet,
    detail: '{@html rawHtml}',
    documentation: {
      kind: 'markdown',
      value: 'Renders raw unescaped HTML string.',
    },
    insertText: '{@html ${1:content}}',
    insertTextFormat: InsertTextFormat.Snippet,
  },
  {
    label: '{@const name = expr}',
    kind: CompletionItemKind.Snippet,
    detail: '{@const variable = expression}',
    documentation: {
      kind: 'markdown',
      value: 'Defines a local scoped variable inside `{#if}` or `{#each}` blocks.',
    },
    insertText: '{@const ${1:name} = ${2:expr}}',
    insertTextFormat: InsertTextFormat.Snippet,
  },
];

export const BUILTIN_COMPONENTS_COMPLETIONS: CompletionItem[] = [
  {
    label: '<Boundary>',
    kind: CompletionItemKind.Class,
    detail: '<Boundary>...{:catch err, reset}...</Boundary>',
    documentation: {
      kind: 'markdown',
      value: 'Declarative error boundary that isolates component subtree errors with inline or prop recovery.',
    },
    insertText: '<Boundary onerror={${1:logError}}>\n\t${0}\n{:catch err, reset}\n\t<button onclick={reset}>Retry</button>\n</Boundary>',
    insertTextFormat: InsertTextFormat.Snippet,
  },
  {
    label: '<portal>',
    kind: CompletionItemKind.Class,
    detail: '<portal target="#modal">...</portal>',
    documentation: {
      kind: 'markdown',
      value: 'Teleports child DOM elements to another document target container while retaining reactive context.',
    },
    insertText: '<portal target="${1:#modal}">\n\t${0}\n</portal>',
    insertTextFormat: InsertTextFormat.Snippet,
  },
  {
    label: '<RouterView />',
    kind: CompletionItemKind.Class,
    detail: '<RouterView />',
    documentation: {
      kind: 'markdown',
      value: 'Outlet component that renders the current active route from `@sea/router`.',
    },
    insertText: '<RouterView />',
    insertTextFormat: InsertTextFormat.PlainText,
  },
  {
    label: '<Link>',
    kind: CompletionItemKind.Class,
    detail: '<Link to="/path">...</Link>',
    documentation: {
      kind: 'markdown',
      value: 'Client-side SPA navigation link with prefetching and view transitions.',
    },
    insertText: '<Link to="${1:/}">$0</Link>',
    insertTextFormat: InsertTextFormat.Snippet,
  },
  {
    label: '<Form>',
    kind: CompletionItemKind.Class,
    detail: '<Form method="post" action="?/action">...</Form>',
    documentation: {
      kind: 'markdown',
      value: 'Progressively enhanced fullstack form with optimistic UI updates and cache invalidation.',
    },
    insertText: '<Form method="${1:post}" action="${2:?/submit}" resetOnSuccess={true}>\n\t${0}\n</Form>',
    insertTextFormat: InsertTextFormat.Snippet,
  },
  {
    label: '<Image>',
    kind: CompletionItemKind.Class,
    detail: '<Image src={imgMeta} alt="..." />',
    documentation: {
      kind: 'markdown',
      value: 'Zero-CLS optimized image with reserved aspect ratio, responsive srcset, and blur placeholder.',
    },
    insertText: '<Image src={${1:image}} alt="${2:description}" />',
    insertTextFormat: InsertTextFormat.Snippet,
  },
  {
    label: '<Picture>',
    kind: CompletionItemKind.Class,
    detail: '<Picture src={imgMeta} alt="..." />',
    documentation: {
      kind: 'markdown',
      value: 'HTML5 `<picture>` container supporting AVIF and WebP fallback sources.',
    },
    insertText: '<Picture src={${1:image}} alt="${2:description}" />',
    insertTextFormat: InsertTextFormat.Snippet,
  },
  {
    label: '<Await>',
    kind: CompletionItemKind.Class,
    detail: '<Await promise={p}>...</Await>',
    documentation: {
      kind: 'markdown',
      value: 'Out-of-order streaming SSR and async rendering component.',
    },
    insertText: '<Await promise={${1:promise}}>\n\t<p>Loading...</p>\n{:then ${2:data}}\n\t${0}\n</Await>',
    insertTextFormat: InsertTextFormat.Snippet,
  },
];

export const SFC_BLOCK_COMPLETIONS: CompletionItem[] = [
  {
    label: '<script lang="ts">',
    kind: CompletionItemKind.Snippet,
    detail: 'Sea script block',
    insertText: '<script lang="ts">\n\t${0}\n</script>',
    insertTextFormat: InsertTextFormat.Snippet,
  },
  {
    label: '<template>',
    kind: CompletionItemKind.Snippet,
    detail: 'Sea template block',
    insertText: '<template>\n\t${0}\n</template>',
    insertTextFormat: InsertTextFormat.Snippet,
  },
  {
    label: '<style>',
    kind: CompletionItemKind.Snippet,
    detail: 'Sea scoped style block',
    insertText: '<style>\n\t${0}\n</style>',
    insertTextFormat: InsertTextFormat.Snippet,
  },
];

export type TemplateCursorContext =
  | { block: 'script'; isDotAccess: boolean }
  | { block: 'style' }
  | { block: 'root' }
  | { block: 'template-tag-name'; tagPrefix: string }
  | { block: 'template-attr'; tagName: string; isComponent: boolean }
  | { block: 'template-block-trigger' }
  | { block: 'template-expr'; isDotAccess: boolean }
  | { block: 'template-body' };

export function detectTemplateCursorContext(
  text: string,
  line: number,
  character: number
): TemplateCursorContext {
  const lines = text.split('\n');
  const clampedLine = Math.max(0, Math.min(line, lines.length - 1));
  let cursorOffset = 0;
  for (let i = 0; i < clampedLine; i++) {
    cursorOffset += (lines[i]?.length ?? 0) + 1;
  }
  const currentLine = lines[clampedLine] ?? '';
  const safeChar = Math.max(0, Math.min(character, currentLine.length));
  cursorOffset += safeChar;
  const linePrefix = currentLine.slice(0, safeChar);

  // Determine enclosing SFC block
  let currentBlock: 'script' | 'template' | 'style' | 'root' = 'root';
  let templateStartOffset = 0;
  let runningOffset = 0;
  for (let i = 0; i <= clampedLine; i++) {
    const l = lines[i]!;
    if (/<script\b[^>]*>/i.test(l)) currentBlock = 'script';
    else if (/<\/script>/i.test(l)) currentBlock = 'root';
    else if (/<template\b[^>]*>/i.test(l)) {
      currentBlock = 'template';
      const gtIdx = l.indexOf('>');
      templateStartOffset = runningOffset + (gtIdx !== -1 ? gtIdx + 1 : l.length);
    } else if (/<\/template>/i.test(l)) currentBlock = 'root';
    else if (/<style\b[^>]*>/i.test(l)) currentBlock = 'style';
    else if (/<\/style>/i.test(l)) currentBlock = 'root';
    runningOffset += l.length + 1;
  }

  const isDotAccess = /\.\s*[\w$]*$/.test(linePrefix);

  if (currentBlock === 'script') {
    return { block: 'script', isDotAccess };
  }
  if (currentBlock === 'style') {
    return { block: 'style' };
  }
  if (currentBlock !== 'template') {
    return { block: 'root' };
  }

  // Scan inside `<template>` from templateStartOffset to cursorOffset tracking quotes, braces, and tags
  const tplBeforeCursor = text.slice(templateStartOffset, cursorOffset);
  let quote: string | null = null;
  let braceDepth = 0;
  let lastExprBraceStart = -1;
  let lastOpenAngle = -1;
  let lastCloseAngle = -1;
  let lastBraceDepthWhenAngleOpened = 0;

  for (let i = 0; i < tplBeforeCursor.length; i++) {
    const ch = tplBeforeCursor[i]!;
    if (quote) {
      if (ch === '\\') {
        i++;
        continue;
      }
      if (ch === quote) quote = null;
      continue;
    }
    if (braceDepth === 0 && (ch === '"' || ch === "'")) {
      quote = ch;
      continue;
    }
    if (ch === '{') {
      braceDepth++;
      lastExprBraceStart = i;
      continue;
    }
    if (ch === '}') {
      if (braceDepth > 0) braceDepth--;
      continue;
    }
    if (braceDepth === 0) {
      if (ch === '<') {
        lastOpenAngle = i;
        lastBraceDepthWhenAngleOpened = braceDepth;
      } else if (ch === '>') {
        lastCloseAngle = i;
      }
    }
  }

  if (braceDepth > 0 && lastExprBraceStart !== -1) {
    const exprInner = tplBeforeCursor.slice(lastExprBraceStart + 1);
    const trimmedInner = exprInner.trimStart();
    if (
      trimmedInner === '' ||
      trimmedInner === '#' ||
      trimmedInner === ':' ||
      trimmedInner === '@' ||
      /^[:#@][a-zA-Z]*$/.test(trimmedInner)
    ) {
      return { block: 'template-block-trigger' };
    }
    return { block: 'template-expr', isDotAccess };
  }

  if (lastOpenAngle > lastCloseAngle && lastBraceDepthWhenAngleOpened === 0) {
    const insideTag = tplBeforeCursor.slice(lastOpenAngle + 1);
    if (!insideTag.startsWith('/')) {
      const wsMatch = /^([a-zA-Z_$][\w.:-]*)\s+/.exec(insideTag);
      if (wsMatch) {
        const tagName = wsMatch[1]!;
        return {
          block: 'template-attr',
          tagName,
          isComponent: /^[A-Z]/.test(tagName) || tagName.includes('.'),
        };
      }
      if (/^[a-zA-Z_$]?[\w.:-]*$/.test(insideTag)) {
        return { block: 'template-tag-name', tagPrefix: insideTag };
      }
    }
  }

  if (linePrefix.trim().endsWith('<')) {
    return { block: 'template-tag-name', tagPrefix: '' };
  }

  return { block: 'template-body' };
}

export function getCompletionsForPosition(
  text: string,
  line: number,
  character: number
): CompletionList {
  const ctx = detectTemplateCursorContext(text, line, character);
  const items: CompletionItem[] = [];

  switch (ctx.block) {
    case 'script':
      if (!ctx.isDotAccess) {
        items.push(...SCRIPT_COMPLETIONS);
      }
      return { isIncomplete: false, items };

    case 'template-attr':
      items.push(...DIRECTIVE_COMPLETIONS);
      return { isIncomplete: false, items };

    case 'template-block-trigger':
      items.push(...TEMPLATE_BLOCK_COMPLETIONS);
      return { isIncomplete: false, items };

    case 'template-expr':
      return { isIncomplete: false, items };

    case 'template-tag-name':
      items.push(...BUILTIN_COMPONENTS_COMPLETIONS);
      return { isIncomplete: false, items };

    case 'template-body':
      items.push(
        ...BUILTIN_COMPONENTS_COMPLETIONS,
        ...TEMPLATE_BLOCK_COMPLETIONS,
        ...DIRECTIVE_COMPLETIONS
      );
      return { isIncomplete: false, items };

    case 'root':
      items.push(...SFC_BLOCK_COMPLETIONS);
      return { isIncomplete: false, items };

    case 'style':
      return { isIncomplete: false, items };
  }
}
