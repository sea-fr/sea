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

| Template ID | Flag Shortcut | Directory | Description | Key Packages |
| --- | --- | --- | --- | --- |
| `fullstack-production` | `--production`, `--prod` | [`templates/fullstack-production`](./fullstack-production) | Production fullstack stack with `@sea/kit/auth` (AES-256-GCM sessions, CSRF, RBAC), `@sea/forms` (Standard Schema v1), `@sea/i18n` (EN/ID localization), SQLite DB (`node:sqlite`), and Tailwind v4 | `@sea/kit`, `@sea/forms`, `@sea/i18n`, `@sea/router`, `@tailwindcss/vite` |
| `fullstack` | `-m fullstack -y` | [`templates/fullstack`](./fullstack) | SSR + `src/pages/` file routing, `.server.ts` loaders, `<Form>` actions, `hooks.server.ts`, and `/api/health` | `@sea/kit`, `@sea/router`, `@sea/server` |
| `fullstack-tailwind` | `-m fullstack --tailwind` | — | Fullstack SSR with `@tailwindcss/vite` v4 and progressive-enhancement actions | `@sea/kit`, `@tailwindcss/vite` |
| `fullstack-auth-db` | `--auth-db` | [`templates/fullstack-auth-db`](./fullstack-auth-db) | Fullstack SSR with `@sea/kit/auth` (AES-256-GCM sessions, CSRF, RBAC), `@sea/forms`, Drizzle ORM SQLite (`@libsql/client`), and Tailwind v4 | `@sea/kit`, `@sea/forms`, `drizzle-orm`, `@libsql/client` |
| `fullstack-node` | `--node` | — | Standalone production Node.js SSR server via `@sea/kit/adapter-node` with `/api/health` and env configuration | `@sea/kit/adapter-node` |
| `fullstack-docker` | `--docker` | — | Containerized Node.js SSR server with multi-stage `Dockerfile`, `.dockerignore`, and `docker-compose.yml` | `@sea/kit/adapter-node`, Docker |
| `fullstack-cloudflare` | `--cloudflare`, `--cf` | — | Cloudflare Pages / Workers SSR edge deployment with `wrangler.toml` and KV ISR support | `@sea/kit/adapter-cloudflare` |

## On-Disk Template Directories

Reference directories are kept synchronized in this directory for direct inspection and cloning:

- [`templates/fullstack-production/`](./fullstack-production): Official fullstack production stack (`@sea-fr/kit` + `@sea-fr/forms` + `@sea-fr/i18n` + SQLite)
- [`templates/spa/`](./spa): Ultra-light browser SPA (~1.98 KB gzip)
- [`templates/fullstack/`](./fullstack): File-system routing SSR starter with `.server.ts` loaders & actions
- [`templates/fullstack-auth-db/`](./fullstack-auth-db): Fullstack starter with `@sea-fr/kit/auth`, `@sea-fr/forms`, and Drizzle ORM (`@libsql/client`)

## Non-Interactive Examples

```bash
# Production Fullstack Stack (Kit Auth + Forms + i18n + SQLite DB + Tailwind v4)
npm create sea@latest saas-hub -- --production --yes

# Minimal SPA
npm create sea@latest my-spa -- --mode spa --yes

# SPA Dashboard with Tailwind v4 & @sea-fr/router
npm create sea@latest ops-panel -- --template spa-dashboard

# Fullstack + Tailwind v4
npm create sea@latest portal -- --mode fullstack --tailwind

# Fullstack + Sea Auth + Drizzle ORM (SQLite)
npm create sea@latest saas-app -- --template fullstack-auth-db

# Containerized Docker SSR
npm create sea@latest container-app -- --docker --yes
```
