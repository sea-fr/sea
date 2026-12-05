# Contributing to Sea Framework

Thank you for your interest in contributing to **Sea** (`https://github.com/sea-fr/sea`)! We welcome bug reports, documentation improvements, starter templates, compiler optimizations, and well-tested pull requests.

---

## Getting Started

### Prerequisites

- **Node.js** `>= 20.0.0` (Node 22 LTS recommended)
- **npm** `>= 10.0.0` (or `pnpm`)
- **Git**

### Setup

```bash
git clone https://github.com/sea-fr/sea.git
cd sea
npm install
npm run build:packages
```

The repository uses npm workspaces (`packages/*`, `benchmarks`) alongside `pnpm-workspace.yaml`. Running `npm run build:packages` executes `scripts/build-all.mjs`, which links local `@sea/*` workspace packages and builds all 16 publishable packages in strict topological order:

`types` → `shared` → `server` → `reactivity` → `compiler` → `prettier-plugin` → `dom` → `runtime` → `router` → `kit` → `interop` → `vite-plugin` → `cli` → `language-server` → `testing` → `devtools`

---

## Common Commands

```bash
# Build all packages
npm run build:packages

# Type-check workspace
npm run lint

# Run all Vitest suites
npm test

# Check .sea formatting
npm run format:check

# Run reproducible benchmarks (bundle budgets, reactivity, DOM, SSR, router)
npm run bench

# Validate package metadata, files, and npm pack tarballs
npm run publish:check

# Run automated code & security checks before opening a PR
npm run pr:review

# Add a Changeset entry for packages changed in this PR
npm run changeset:add

# Sync packages, docs, examples, and open-source files cleanly for https://github.com/sea-fr/sea
npm run sync:public

# Dry-run staging npm (@sea-fr/*) & GitHub package releases (see docs/guides/PUBLISHING.md)
npm run publish:npm:staging:dry-run
npm run publish:github:dry-run
```

---

## Project Conventions

1. **Preserve Acyclic Package Boundaries:** Cross-package imports must always target public package entry points (e.g. `@sea/reactivity`, `@sea/router/server`), never deep relative source files across package boundaries.
2. **Protect Core Bundle Budgets:** `@sea/runtime` (`< 1.5 KB` gzip), `@sea/reactivity` (`< 3.5 KB` gzip), `@sea/server` (`< 4.6 KB` gzip), and standalone Hello World builds (`< 3.0 KB` gzip) are strictly guarded by `tests/benchmarks.test.ts`. Optional features belong in `@sea/router`, `@sea/kit`, or `@sea/interop`.
3. **Add Regression Tests:** Any bug fix or feature in compiler codegen, DOM/hydration, router navigation, SeaKit adapters, CLI templates, or LSP must include unit or integration tests under `packages/*/tests/` or `tests/`.
4. **Add a Changeset for Package Changes:** Run `npm run changeset:add` (or add a `.changeset/*.md` file) for user-facing fixes and features in `packages/*`.
5. **Update Documentation & Examples:** When changing public APIs, CLI flags, templates, or examples, update the relevant package `README.md`, `docs/`, `examples/`, and `CHANGELOG.md`.

---

## Pull Request Process

1. Fork the repository and create a focused branch from `main` (e.g., `fix/compiler-bind-prop`, `feat/kit-edge-headers`).
2. Keep changes scoped and ensure `npm run build:packages`, `npm run lint`, `npm test`, `npm run pr:review`, and `npm run publish:check` all pass locally.
3. Open a pull request against `sea-fr/sea:main` describing the motivation, behavior changes, and verification steps using the PR template. See [GOVERNANCE.md](./GOVERNANCE.md) for maintainer review and RFC expectations.

---

## License

By contributing to Sea Framework, you agree that your contributions will be licensed under the [MIT License](./LICENSE). See [NOTICE](./NOTICE) for third-party attributions.
