# @sea/icons

Lightweight reactive SVG icon primitives and an official Lucide adapter for **Sea Framework**.

## Installation

```bash
npm install @sea/icons lucide-react
# or with core lucide IconNode tuples:
npm install @sea/icons lucide
```

When published under `@sea-fr`:

```bash
npm install @sea-fr/icons lucide-react
```

## Usage with `lucide-react` / `lucide`

```ts
// src/lib/icons.ts
import { Check, Search } from 'lucide-react';
import { createLucideIcons } from '@sea/icons/lucide';

export const Icons = createLucideIcons({ Check, Search });
export const { Check: CheckIcon, Search: SearchIcon } = Icons;
```

```html
<!-- App.sea -->
<script>
  import { SearchIcon, CheckIcon } from './lib/icons';
  const saved = state(false);
</script>

<button type="button" on:click={() => (saved = !saved)}>
  {#if saved}
    <CheckIcon size={18} stroke="#10b981" title="Saved" />
  {:else}
    <SearchIcon size={18} />
  {/if}
</button>
```

## Custom Icons & Accessibility

- Decorative icons (without `title`, `ariaLabel`, or `aria-label`) automatically receive `aria-hidden="true"`.
- Icons with `title`, `ariaLabel`, or `aria-label` automatically receive `role="img"`, explicit `aria-label` / `<title>`, and remove `aria-hidden` unless explicitly provided.
- Boolean `aria-*` attributes (e.g. `aria-expanded={open}`) always serialize explicitly as `"true"` or `"false"`.
- Supports `absoluteStrokeWidth`, reactive getter props, class arrays/objects, event handlers, and SSR markup rendering via `renderIconSvg` / `ssrIcon`.
