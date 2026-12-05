---
name: Bug Report
about: Report a compiler, runtime, router, SeaKit, CLI, or LSP issue in Sea Framework
title: '[Bug]: '
labels: ['bug']
assignees: []
---

## Describe the bug
A clear and concise description of what went wrong.

## Reproduction
Minimal `.sea` component or TypeScript snippet reproducing the issue:

```html
<script lang="ts">
  let count = state(0);
</script>

<template>
  <button onclick={() => count++}>{count}</button>
</template>
```

## Expected behavior
What you expected to happen instead.

## Environment
- Node.js version:
- Package version(s) (e.g., `@sea/compiler`, `@sea/runtime`, `@sea/kit`):
- OS:
- Browser (if DOM/SSR hydration bug):
