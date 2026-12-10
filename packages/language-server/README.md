# @sea/language-server

Official Language Server Protocol (LSP 3.17) implementation for **Sea** Single File Components (`.sea`).

## Features

- **Full Document Synchronization**: Tracks document changes with incremental caching.
- **Compiler Diagnostics**: Instant syntax and semantic errors powered by `@sea/compiler`.
- **Intelligent Completions**:
  - Script primitives (`state`, `derive`, `effect`, `props`, `bindable`, `context`, `reactive`, `batch`, `onCleanup`, `createResource`, `optimistic`, `crossfade`, `stagger`).
  - Template directives (`bind:`, `class:`, `style:`, `prop:`, `use:`, `on:`, `transition:fade|fly|scale|slide|blur|draw`, `in:`, `out:`, `animate:`, `client:`, `ref`).
  - Template control blocks (`#if`, `#each`, `#await`).
  - Built-in components (`<slot>`, `<component>`, `<boundary>`, `<portal>`, `<Image>`, `<Picture>`).
- **Rich Hover Documentation**: Interactive markdown documentation with code examples and reactivity rules for all Sea APIs.
- **Document Symbols**: Structural outline of `<script>`, `<template>`, and `<style>` blocks, including reactive states, functions, and components.
- **Document Formatting**: Integration with `prettier-plugin-sea` for formatting.
- **Definition Provider**: Jump to symbol definitions and imported Sea components.
- **Semantic Tokens**: Highlights reactive state primitives and declarations.

## CLI Usage

Run directly via `npx`:

```bash
npx @sea/language-server --stdio
```

Or install globally:

```bash
npm install -g @sea/language-server
sea-lsp --stdio
```

## Editor Integrations

### VS Code
Use the official **Sea** extension (`editors/vscode`).

### Neovim (nvim-lspconfig)
```lua
local lspconfig = require('lspconfig')
local configs = require('lspconfig.configs')

if not configs.sea then
  configs.sea = {
    default_config = {
      cmd = { 'sea-lsp', '--stdio' },
      filetypes = { 'sea' },
      root_dir = lspconfig.util.root_pattern('package.json', '.git'),
    },
  }
end

lspconfig.sea.setup{}
```

### Helix (`languages.toml`)
```toml
[[language]]
name = "sea"
scope = "source.sea"
injection-regex = "sea"
file-types = ["sea"]
roots = ["package.json"]
language-servers = ["sea-lsp"]

[language-server.sea-lsp]
command = "sea-lsp"
args = ["--stdio"]
```
