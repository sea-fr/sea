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

- `compile(source, options)`
- `parseSfc`, `parseTemplate`, `analyzeScript`, `scopeCss`
- `generateDomCode`, `generateSsrCode`, `generateTypecheckModule`
- `validateCompilerPlugins`, `SEA_COMPILER_VERSION`, `SEA_PLUGIN_API_VERSION`

## Repository

Part of [Sea Framework](https://github.com/sea-fr/sea) · MIT License.
