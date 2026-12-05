# `@sea/shared`

Shared internal and ecosystem utilities for **Sea Framework**: HTML/SVG element metadata, boolean attributes, XSS-safe escaping helpers (`escapeHtml`, `escapeAttr`, `isSafeUrl`), structured diagnostics (`formatDiagnostic`, `CompilerDiagnostic`), error classes (`SeaError`, `SeaReactiveCycleError`, `SeaOwnerError`), and image asset helpers.

## Exports

- Errors: `SeaError`, `SeaReactiveCycleError`, `SeaOwnerError`
- Diagnostics: `formatDiagnostic`, `DiagnosticSeverity`, `SourcePosition`, `SourceSpan`, `CompilerDiagnostic`
- HTML/URL safety: `escapeHtml`, `escapeAttr`, `isSafeUrl`, `isVoidElement`, `isSvgElement`, `isBooleanAttribute`
- Asset metadata: `parseImageDimensions`, `createSvgPlaceholder`, `generateSrcSet`

## Repository

Part of [Sea Framework](https://github.com/sea-fr/sea) · MIT License.
