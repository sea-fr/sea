# `@sea/dom`

Direct fine-grained DOM operations, cached `<template>` cloning, comment-boundary hydration helpers, keyed LIS (`Int32Array`) list reconciliation, two-way bindings, Web Animations API transitions, and built-in `<Image>` / `<Picture>` primitives for **Sea Framework**.

## Installation

```bash
npm install @sea/dom
```

## Exports

- **DOM & Cloning:** `template`, `insertText`, `setText`, `rawHtml`, `removeRange`, `moveRangeBefore`
- **Directives & Bindings:** `setAttr` (explicit `"true"` / `"false"` serialization for boolean `aria-*` attributes), `setProp`, `toggleClass`, `setStyle`, `setSpread`, `listen`, `attachRef`, `bindValue`, `bindChecked`, `bindGroup`, `bindProp`, `bindSize`, `useAction`
- **Control Flow & Boundaries:** `ifBlock`, `eachBlock`, `awaitBlock`, `mountComponent`, `dynamicComponent`, `renderSlot`, `errorBoundary`, `portal`, `bindableProp`, `context`, `injectStyle`
- **Transitions & Media:** `fade`, `fly`, `scale`, `slide`, `flip`, `blur`, `draw`, `stagger`, `crossfade`, `Image`, `Picture`

## Modular Subpaths (Tree-Shaking)

- **`@sea/dom/transitions`**: `fade`, `fly`, `scale`, `slide`, `flip`, `blur`, `draw`, `stagger`, `crossfade`
- **`@sea/dom/actions`**: `useAction`, `ActionFn`, `ActionReturn`

## Repository

Part of [Sea Framework](https://github.com/sea-fr/sea) · MIT License.
