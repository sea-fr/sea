# Changelog

All notable changes to the **Sea for Visual Studio Code** (`sea-fr.sea-vscode`) extension will be documented in this file.

## [2.0.0] - 2026-12-18

### Changed
- Aligned bundled Sea Language Server (`@sea/language-server` v2.0.0), `@sea/compiler` v2.0.0, and `prettier-plugin-sea` v2.0.0 with the published `2.0.0` npm release across all `@sea-fr/*` packages.

## [0.1.1] - 2026-12-06

### Changed
- Synchronized bundled Sea Language Server (`@sea/language-server` v0.1.1), `@sea/compiler` v0.1.1, and `prettier-plugin-sea` v0.1.1 inside standalone `.vsix` releases.
- Updated repository and documentation links to `https://sea.web.id` and integrated `.vsix` artifacts with automated GitHub Release changelog publishing.

## [0.1.0] - 2026-12-04

### Added
- Official `.sea` Single File Component TextMate syntax grammar with embedded TypeScript, HTML, CSS, control-flow blocks, and directive highlighting.
- Standalone bundled Sea Language Server (`@sea/language-server`, `@sea/compiler`, `prettier-plugin-sea`) for instant non-monorepo diagnostics, autocomplete, hover documentation, document symbols, formatting, and go-to-definition.
- Developer snippets for Sea components, reactive primitives, and control flow.
- Automated `.vsix` packaging and publishing support for VS Code Marketplace and Open VSX under publisher `sea-fr`.
