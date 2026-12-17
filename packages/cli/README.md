# `@sea/cli`

Official command-line interface (`sea`) for **Sea Framework**: project creation (`create`), Vite dev server (`dev`), SPA/Fullstack SeaKit builds (`build`), preview server (`preview`), compiler diagnostics (`check`), formatting (`format`), and linting (`lint`).

## Installation

```bash
npm install -D @sea-fr/cli
```

Or scaffold a new app directly without pre-installing:

```bash
npm create sea@latest my-app
# or scoped initializer / CLI directly:
npm create @sea-fr@latest my-app
npx @sea-fr/cli create my-app
```

> **Scope auto-detection:** `@sea-fr/cli` automatically scaffolds projects using `@sea-fr/*` dependencies (including `@sea-fr/prettier-plugin-sea` and `@sea-fr/types`). Override anytime via `--scope <scope>` (for example `--scope @sea-fr` or `--scope @sea`).

## Commands

| Command | Description |
| :--- | :--- |
| `sea create <dir>` | Interactive (or flag-driven) SPA & Fullstack project generator (`--scope`, `--mode`, `--template`) |
| `sea dev [root]` | Start Vite dev server with `.sea` HMR and dev SSR middleware |
| `sea build [root]` | Build SPA or fullstack SeaKit app (`--adapter auto\|node\|cloudflare\|vercel`) |
| `sea preview [root]` | Preview production build locally |
| `sea check [root]` | Compile `.sea` files and optionally run `tsc --noEmit` (`--tsc`, `--strict`) |
| `sea-check [root]` | Standalone binary wrapping `generateTypecheckModule` + `tsc` (`--no-tsc`, `--emit-typecheck`, `--strict`, `--json`) — ideal for `"lint": "sea-check"` |
| `sea format [root]` | Format `.sea` components via `prettier-plugin-sea` (`--check`) |
| `sea lint [root]` | Combined `.sea` diagnostics + Prettier check (`--fix`, `--tsc`) |

See [templates/README.md](https://github.com/sea-fr/sea/blob/main/templates/README.md) for all built-in SPA and Fullstack starter templates (including `fullstack-production` with SeaKit Auth, Forms, i18n, and SQLite).

## Repository

Part of [Sea Framework](https://github.com/sea-fr/sea) · MIT License.
