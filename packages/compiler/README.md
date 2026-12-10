# `@sea/compiler`

Compiler-first `.sea` Single-File Component (`<script>`, `<template>`, `<style>`) parser, Babel-based TypeScript/reactive analyzer, CSS scoper, optimizer, v3 source map emitter, plugin hook runner (`SeaCompilerPlugin`), and `dom` / `ssr` code generator for **Sea Framework**.

## Installation

```bash
npm install -D @sea/compiler
```

## Usage

```ts
import { compile } from '@sea/compiler';

const result = compile(source, {
  filename: 'Counter.sea',
  target: 'dom', // or 'ssr'
  minifyCss: true,
});

console.log(result.code);
console.log(result.css);
console.log(result.diagnostics);
```

## Main Exports

- `compile(source, options)` / `compileDom(source, options)`
- `parseSfc`, `parseTemplate`, `analyzeScript`, `scopeCss`
- `generateDomCode`, `generateSsrCode`, `generateTypecheckModule`
- `validateCompilerPlugins`, `SEA_COMPILER_VERSION`, `SEA_PLUGIN_API_VERSION`

## Key Capabilities

- **SVG Namespace Inheritance**: Control blocks (`{#if}`, `{#each}`, `{#await}`) inside `<svg>` automatically emit SVG-namespaced DOM fragments (`template(..., true)`) regardless of whitespace, while resetting to HTML inside `<foreignObject>`, `<portal>`, and component boundaries.
- **Zero-Boilerplate Store Tracking**: Reads on both local and imported `reactive()` stores (`{store.count}`, `{#each store.items as item}`) and nested helpers track automatically without `derive()`.
- **Directive Guardrails**: Emits targeted diagnostics for invalid directive syntax (`SEA212` for `:onclick`/`:bind`/`:class`/`@click` or missing directive targets, `SEA213` warnings for unrecognized prefixes or string event literals).

## Repository

Part of [Sea Framework](https://github.com/sea-fr/sea) · MIT License.
