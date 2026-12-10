<p align="center">
  <img src="images/sea-icon.png" width="96" height="96" alt="Sea Logo" />
</p>

<h1 align="center">Sea for Visual Studio Code</h1>

<p align="center">
  Official Visual Studio Code extension providing intelligent language support, syntax highlighting, compiler diagnostics, and formatting for <strong>Sea</strong> Single File Components (<code>.sea</code>).
</p>

---

## ✨ Features

- 🎨 **Full Syntax Highlighting**:
  - Embedded TypeScript/JavaScript in `<script>`
  - Embedded CSS/PostCSS in `<style>`
  - Embedded HTML with custom Sea blocks and expressions in `<template>`
  - Highlighting for control-flow blocks (`{#if}`, `{#each}`, `{#await}`, `{@html}`, `{@const}`)
  - Directives highlighting (`bind:*`, `class:*`, `style:*`, `prop:*`, `onclick`, `on:*`, `ref`, `use:`, `transition:`, `animate:`, `client:*`)
- ⚡ **Compiler Diagnostics**: Instant compiler syntax and semantic error highlighting directly in your editor powered by `@sea/compiler`.
- 💡 **Intelligent Autocompletion**:
  - Fine-grained reactive primitives (`state`, `derive`, `effect`, `props`, `bindable`, `context`, `createResource`, `optimistic`).
  - Template directives and event handlers with snippet placeholders.
  - Control-flow template blocks and built-in components (`<Boundary>`, `<portal>`, `<RouterView>`, `<Link>`, `<Form>`, `<Await>`).
- 📖 **Rich Hover Documentation**: Interactive markdown documentation with code examples, parameter types, and reactivity rules for all Sea APIs.
- 🌳 **Document Outline & Symbols**: Navigate your component structure effortlessly — inspect `<script>`, `<template>`, `<style>`, state variables, functions, and child components in the Outline view.
- 🪄 **Document Formatting**: Seamless formatting powered by `prettier-plugin-sea`.
- 🔍 **Go to Definition**: Jump directly to local state declarations, functions, and imported Sea components.
- ⚡ **Developer Snippets**: Pre-configured snippets for fast component scaffolding (`sea-sfc`, `sea-state`, `sea-derive`, `sea-effect`, `sea-if`, `sea-each`, `sea-island`).

---

## 🚀 Getting Started

Install directly from the **Visual Studio Code Marketplace** (`sea-fr.sea-vscode`) or **Open VSX Registry** (for VSCodium, Cursor, Windsurf, Positron, and Eclipse Theia) — no monorepo setup required:

```bash
# VS Code
code --install-extension sea-fr.sea-vscode

# VSCodium / Open VSX
codium --install-extension sea-fr.sea-vscode
```

1. Open any `.sea` file in Visual Studio Code.
2. The extension automatically activates, registering the `sea` language mode, syntax grammar, and bundled LSP server.
3. Enjoy instant diagnostics, completions, hover documentation, go-to-definition, and formatting out of the box.

### Formatting on Save

Add the following to your VS Code `settings.json`:

```json
{
  "[sea]": {
    "editor.defaultFormatter": "sea-fr.sea-vscode",
    "editor.formatOnSave": true
  }
}
```

---

## ⚙️ Configuration Settings

| Setting | Type | Default | Description |
| :--- | :---: | :---: | :--- |
| `sea.languageServer.enable` | `boolean` | `true` | Enable real-time Sea Language Server diagnostics, completions, and hovers. |
| `sea.format.enable` | `boolean` | `true` | Enable formatting for `.sea` files using `prettier-plugin-sea`. |
| `sea.format.singleQuote` | `boolean` | `true` | Use single quotes in formatted script blocks. |
| `sea.format.semi` | `boolean` | `true` | Print semicolons at the ends of statements. |

---

## 🛠️ CLI Language Server for Other Editors

If you use **Neovim**, **Helix**, or **Zed**, you can run the standalone Sea Language Server:

```bash
npx @sea/language-server --stdio
```

---

## 📄 License

MIT © [Sea Framework Authors](https://github.com/sea-fr/sea)
