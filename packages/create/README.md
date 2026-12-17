# `create-sea` / `@sea-fr/create`

Official project initializer for **Sea Framework** — scaffolds SPA and Fullstack projects preconfigured with `@sea-fr/*` packages so `npm install` works cleanly out of the box.

## Usage

```bash
# Unscoped shorthand (via npm create sea@latest -> create-sea)
npm create sea@latest my-app

# Scoped organization initializer (via @sea-fr/create)
npm create @sea-fr@latest my-app
npx @sea-fr/create my-app

# Non-interactive template selection
npm create sea@latest ops-panel -- --template spa-dashboard --yes
npm create sea@latest saas-app -- --template fullstack-auth-db --yes
npm create sea@latest prod-app -- --production --yes
```

## Options

Forwards all `sea create` flags (`--mode spa|fullstack`, `--template <id>`, `--production`, `--tailwind`, `--dashboard`, `--auth-db`, `--scope <scope>`, `-y/--yes`), defaulting `--scope` to `@sea-fr`.

## Repository

Part of [Sea Framework](https://github.com/sea-fr/sea) · MIT License.
