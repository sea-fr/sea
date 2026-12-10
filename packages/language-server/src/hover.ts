import type { Hover, Range } from './types';

const HOVER_DOCS: Record<string, string> = {
  state: `### \`state<T>(initialValue: T): T\`
Declares a fine-grained reactive state variable in Sea.

Mutating it directly (e.g. \`count++\`, \`name = 'Ada'\`, or \`todos.push(item)\`) automatically notifies downstream derived values and triggers direct DOM updates without a Virtual DOM.

\`\`\`typescript
let count = state(0);
count++; // triggers update
\`\`\``,

  derive: `### \`derive<T>(computation: () => T): T\`
Creates a memoized derived value in Sea.

Automatically tracks reactive dependencies read during computation, ensuring downstream calculations run only when underlying dependencies actually change (glitch-free 3-state check).

\`\`\`typescript
const doubled = derive(() => count * 2);
\`\`\``,

  effect: `### \`effect(fn: () => void | (() => void)): () => void\`
Schedules a reactive side-effect in Sea.

Runs whenever any signal read inside \`fn\` changes. If a cleanup function is returned, it will be executed before the effect re-runs and when the component unmounts.

\`\`\`typescript
effect(() => {
  console.log('Count is now:', count);
  return () => console.log('Cleaning up');
});
\`\`\``,

  props: `### \`props<T extends object = Record<string, any>>(): T\`
Extracts strongly-typed input properties passed into this component.

\`\`\`typescript
let { title, size = 'md' } = props<{ title: string; size?: string }>();
\`\`\``,

  bindable: `### \`bindable<T>(defaultValue?: T): T\`
Declares a two-way bindable prop.

Allows parent components to bind directly to this variable via \`bind:propName\`.

\`\`\`typescript
let { count = bindable(0) } = props<{ count?: number }>();
\`\`\``,

  context: `### \`context<T>(key: symbol | string, defaultValue?: T)\`
Creates or accesses a scoped dependency injection context in the component tree. Retained across \`<portal>\` teleports.

\`\`\`typescript
const theme = context('theme', 'dark');
theme.provide('light');
const current = theme.inject();
\`\`\``,

  createResource: `### \`createResource<T, S>(source, fetcher)\`
Creates an async data resource tied to a reactive source signal.

Provides \`.loading()\`, \`.error()\`, and automatic stale promise cancellation.

\`\`\`typescript
const user = createResource(() => userId, async (id) => fetchUser(id));
\`\`\``,

  optimistic: `### \`optimistic<T, A>(source, updateFn)\`
Creates an optimistic UI mutation state that reflects user actions immediately with automatic rollback when server validation resolves.

\`\`\`typescript
const [todos, addTodo] = optimistic(() => serverTodos, (list, item) => [...list, item]);
\`\`\``,

  onMount: `### \`onMount(fn: () => void | (() => void)): void\`
Registers a callback to execute after the component is first mounted into the DOM.`,

  onDestroy: `### \`onDestroy(fn: () => void): void\`
Registers a callback to execute when the component is about to be unmounted from the DOM.`,

  'bind:value': `### \`bind:value={variable}\`
Two-way data binding for text, numeric, and select input elements.
Automatically handles number coercion on \`type="number"\` and \`type="range"\`.`,

  'bind:checked': `### \`bind:checked={booleanVariable}\`
Two-way boolean binding for checkbox inputs.`,

  'bind:group': `### \`bind:group={variable}\`
Groups multiple radio buttons or checkboxes to bind single or multi-selection values.`,

  'bind:open': `### \`bind:open={isOpen}\`
Two-way open state binding for \`<dialog>\` and \`<details>\` elements.`,

  'bind:this': `### \`bind:this={elementRef}\`
Assigns the underlying DOM Element instance to a reference variable upon mounting.`,

  'use:action': `### \`use:actionDirective={params}\`
Attaches a reusable DOM action directive. The action function receives the node and optional reactive parameters, with \`update\` and \`destroy\` hooks.`,

  'transition:fade': `### \`transition:fade={{ duration: 200 }}\`
Built-in Web Animations API fade transition for entrance and exit.`,

  'transition:fly': `### \`transition:fly={{ y: 20, duration: 200 }}\`
Built-in Web Animations API slide and fade entrance and exit transition.`,

  'transition:blur': `### \`transition:blur={{ amount: 8, duration: 250 }}\`
Built-in Web Animations API Gaussian filter blur and opacity transition.`,

  'transition:draw': `### \`transition:draw={{ duration: 400 }}\`
SVG \`stroke-dasharray\` / \`stroke-dashoffset\` entrance & exit drawing transition for SVG geometry inside \`<svg>\`.`,

  reactive: `### \`reactive<T extends object>(initial: T): T\`
Creates a deeply reactive proxy store safe to export and share across modules without React Context wrappers.`,

  crossfade: `### \`crossfade(defaults?: CrossfadeParams): [send, receive]\`
Returns paired \`send\` / \`receive\` transitions for smooth shared-element motion between \`{#if}\` or \`{#each}\` blocks via \`key\`.`,

  stagger: `### \`stagger(index: number, options?: { step?: number; base?: number; max?: number }): number\`
Calculates a capped stagger delay (ms) for \`{#each items as item, idx (item.id)}\` enter/exit transitions.`,

  'animate:flip': `### \`animate:flip={{ duration: 250 }}\`
Applies smooth FLIP animation to keyed list items when reordered inside \`{#each items as item (item.id)}\`.`,

  portal: `### \`<portal target="...">\`
Teleports child DOM elements into a container anywhere in the document (such as \`#modal-root\` or \`body\`) while retaining component reactive context.`,

  Boundary: `### \`<Boundary>\`
Declarative error boundary that isolates component subtree errors. Supports both prop fallback and inline \`{:catch err, reset}\` recovery blocks.`,

  RouterView: `### \`<RouterView />\`
Outlet component from \`@sea/router\` that renders the active matched route page.`,

  Link: `### \`<Link to="...">\`
Client-side navigation link component from \`@sea/router\` with prefetching and smooth View Transitions API support.`,

  Form: `### \`<Form method="post" action="...">\`
Progressively enhanced fullstack form component with optimistic UI updates and granular cache invalidation tags.`,

  Image: `### \`<Image src={meta} alt="..." />\`
Zero-CLS responsive image component with reserved aspect-ratio, srcset generation, and blur placeholder support.`,

  Await: `### \`<Await promise={...}>\`
Streaming SSR and async boundary component that streams slow promises out-of-order without blocking the main page shell.`,
};

function getWordAt(text: string, position: number): { word: string; start: number; end: number } {
  let start = position;
  while (start > 0 && /[\w:$-]/.test(text[start - 1] ?? '')) {
    start--;
  }
  let end = position;
  while (end < text.length && /[\w:$-]/.test(text[end] ?? '')) {
    end++;
  }
  return { word: text.slice(start, end), start, end };
}

export function getHoverForPosition(
  text: string,
  line: number,
  character: number
): Hover | null {
  const lines = text.split('\n');
  const currentLine = lines[line];
  if (currentLine === undefined) return null;

  const { word, start, end } = getWordAt(currentLine, character);
  if (!word) return null;

  // Direct match
  if (HOVER_DOCS[word]) {
    return {
      contents: { kind: 'markdown', value: HOVER_DOCS[word]! },
      range: {
        start: { line, character: start },
        end: { line, character: end },
      },
    };
  }

  // Directive prefix match e.g. bind:something
  if (word.startsWith('bind:')) {
    const doc = HOVER_DOCS[word] ?? HOVER_DOCS['bind:value'];
    if (doc) {
      return {
        contents: { kind: 'markdown', value: doc },
        range: {
          start: { line, character: start },
          end: { line, character: end },
        },
      };
    }
  }

  if (word.startsWith('transition:') || word.startsWith('in:') || word.startsWith('out:')) {
    const doc = HOVER_DOCS[word] ?? HOVER_DOCS['transition:fade'];
    if (doc) {
      return {
        contents: { kind: 'markdown', value: doc },
        range: {
          start: { line, character: start },
          end: { line, character: end },
        },
      };
    }
  }

  if (word.startsWith('use:')) {
    return {
      contents: { kind: 'markdown', value: HOVER_DOCS['use:action']! },
      range: {
        start: { line, character: start },
        end: { line, character: end },
      },
    };
  }

  if (word.startsWith('animate:')) {
    return {
      contents: { kind: 'markdown', value: HOVER_DOCS['animate:flip']! },
      range: {
        start: { line, character: start },
        end: { line, character: end },
      },
    };
  }

  return null;
}
