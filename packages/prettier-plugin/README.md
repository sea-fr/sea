# `prettier-plugin-sea`

Official Prettier 3 formatting plugin for Sea Framework `.sea` Single-File Components (`<script>`, `<template>`, and `<style>` blocks).

## Installation & Configuration

Add `.prettierrc` to your project root:

```json
{
  "plugins": ["prettier-plugin-sea"],
  "semi": true,
  "singleQuote": true,
  "tabWidth": 2
}
```

## Options

- `seaIndentScriptAndStyle` (`boolean`, default: `true`): Indent code inside `<script>` and `<style>` blocks.
- Standard Prettier options (`printWidth`, `tabWidth`, `useTabs`, `semi`, `singleQuote`, `trailingComma`, `bracketSameLine`, `singleAttributePerLine`) automatically apply to `<script>`, `<template>` expressions/attributes, and `<style>`.
