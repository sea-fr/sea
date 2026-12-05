# Official Sea Starter Templates (`npx sea create`)

Every starter template is built into `@sea/cli` (`npx sea create <project-dir>`) so new projects scaffold instantaneously offline or online, pass `sea check` + `sea lint`, and include `prettier-plugin-sea` configuration out of the box.

## Interactive Setup

Run without template flags in an interactive terminal to pick your architecture mode (**SPA** vs **Fullstack**) and starter variant:

```bash
npm create sea@latest my-app
# or with @sea-fr/cli directly:
npx @sea-fr/cli create my-app
```

Pass `--scope @sea-fr` (auto-detected when installed via `@sea-fr/cli` or `create-sea`) or `--scope @sea` to control the package scope written to generated `package.json`, `.prettierrc`, `tsconfig.json`, and source imports.

## Available Starters

### SPA Starters (`--mode spa`)

| Template ID | Flag Shortcut | Description | Key Packages |
| --- | --- | --- | --- |
| `spa` | `-t spa` | Minimal reactive SPA (~1.98 KB gzip) with scoped CSS | `@sea/runtime`, `@sea/reactivity`, `@sea/dom` |
| `spa-tailwind` | `-m spa --tailwind` | Browser SPA with `@tailwindcss/vite` v4, `bind:*`, and `transition:fade` | `@tailwindcss/vite`, `@sea/runtime` |
| `spa-dashboard` | `--dashboard` | Multi-page SPA dashboard with `@sea/router`, Tailwind v4, reactive stores, KPIs, and `createResource()` | `@sea/router`, `@tailwindcss/vite`, `@sea/runtime` |

### Fullstack Starters (`--mode fullstack`)

| Template ID | Flag Shortcut | Description | Key Packages |
| --- | --- | --- | --- |
| `fullstack` | `-m fullstack -y` | SSR + `src/pages/` file routing, `.server.ts` loaders, `<Form>` actions, `hooks.server.ts`, and `/api/health` | `@sea/kit`, `@sea/router`, `@sea/server` |
| `fullstack-tailwind` | `-m fullstack --tailwind` | Fullstack SSR with `@tailwindcss/vite` v4 and progressive-enhancement actions | `@sea/kit`, `@tailwindcss/vite` |
| `fullstack-auth-db` | `--auth-db` | Fullstack SSR with `sea-auth` (`@sea-auth/seakit` RBAC, `@sea-auth/client`), `@sea-auth/drizzle`, Drizzle ORM SQLite (`@libsql/client`), and Tailwind v4 | `@sea/kit`, `sea-auth`, `@sea-auth/seakit`, `@sea-auth/drizzle`, `drizzle-orm` |

## Non-Interactive Examples

```bash
# Minimal SPA
npm create sea@latest my-spa -- --mode spa --yes

# SPA Dashboard with Tailwind v4 & @sea-fr/router
npm create sea@latest ops-panel -- --template spa-dashboard

# Fullstack + Tailwind v4
npm create sea@latest portal -- --mode fullstack --tailwind

# Fullstack + Sea Auth + Drizzle ORM (SQLite)
npm create sea@latest saas-app -- --template fullstack-auth-db
```
