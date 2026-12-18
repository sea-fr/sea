# Publishing, Changesets & Dual-Repo Sync Guide

This guide documents how Sea Framework manages open-source synchronization (`https://github.com/sea-fr/sea`), 2-way Pull Request mirroring back into the private monorepo, automated PR code & security audits, Changeset release management, and publishing all **21 packages** under the **`@sea-fr/*`** scope (plus the unscoped `create-sea` initializer on npm) to **npm** and **GitHub Packages**.

---

## 1. Forward Public Repository Sync (`Private -> https://github.com/sea-fr/sea`)

The public repository mirrors **only**:

- All 21 publishable library packages under `packages/*`
- Technical documentation (`docs/`, `README.md`, `CHANGELOG.md`, `templates/`, `editors/`, `benchmarks/`)
- Runnable standalone examples under `examples/`
- Open-source compliance & governance files (`LICENSE`, `NOTICE`, `GOVERNANCE.md`, `MAINTAINERS.md`, `CONTRIBUTING.md`, `CODE_OF_CONDUCT.md`, `SECURITY.md`, `SUPPORT.md`, `.editorconfig`, `.changeset/`, `.github/`)
- Library tests (`tests/` excluding showcase/website specs) and release tooling (`scripts/`)

Website and private workspace sources (`src/`, `public/`, `index.html`, `vite.config.ts`, `playground/`, `workspace/`, `packages/e2e/`, website/playground tests) are strictly excluded and asserted absent after every sync.

```bash
# Generate clean sanitized mirror in .sea-public-repo/
npm run sync:public

# Sync, commit, and fast-forward push directly to https://github.com/sea-fr/sea.git (branch main)
GH_PAT=<token> npm run sync:public:push
```

> Automated GitHub Actions sync (`.github/workflows/sync-public.yml`) requires a Personal Access Token (`GH_PAT` or `PUBLIC_REPO_TOKEN`) with **Contents: Read and write** and **Workflows: Read and write** (or Classic PAT scopes `repo` + `workflow`) on `sea-fr/sea` so `.github/workflows/` files can be synced. The workflow excludes `.github/workflows/sync-public.yml` itself from the public mirror so the public repository never attempts to self-sync.

---

## 2. 2-Way Sync (`Public PR -> Private Repo`)

When community contributors open or merge a Pull Request on `https://github.com/sea-fr/sea`, `scripts/sync-from-public-pr.mjs` and `.github/workflows/two-way-sync.yml` mirror approved changes back to the private repository safely:

- Enforces an explicit allowlist (`packages/`, `docs/`, `examples/`, `templates/`, `editors/`, `benchmarks/`, `scripts/`, `tests/`, `.github/`, `.changeset/`, plus OSS root docs)
- Rejects path traversals (`..`), symlinks, and any attempt to touch protected private/website files (`src/`, `public/`, `playground/`, `packages/e2e/`, `package.json`, `vite.config.ts`)
- Preserves contributor attribution via `Co-authored-by` trailers and optionally opens/updates a Pull Request in the private repo

```bash
# Preview changes from a public PR (#42) without modifying private files
npm run sync:reverse -- --pr 42 --strict --dry-run

# Apply, commit, push to branch sync/public-pr-42, and open a PR in the private repo
PRIVATE_REPO_TOKEN=<token> PRIVATE_REPO=<owner/private-repo> PRIVATE_REPO_URL=https://github.com/<owner>/<private-repo>.git \
  npm run sync:reverse -- --pr 42 --strict --commit --push --open-pr
```

---

## 3. Automated PR Code & Security Review

Every PR targeting `https://github.com/sea-fr/sea` runs `.github/workflows/pr-security-review.yml` (`scripts/review-public-pr.mjs`):

- **Secret & Token Leak Detection (`SEC001`)**: flags GitHub PATs, npm tokens, AWS/Google API keys, and private key blocks
- **Code/Shell Execution & DOM Sinks (`SEC002`–`SEC004`)**: flags `eval`/`new Function`, shell command interpolation, and unsanitized HTML sinks
- **Private Boundary Enforcement (`SEC005`)**: blocks PRs touching website/private directories
- **Workflow & Lifecycle Safety (`SEC006`)**: blocks `preinstall`/`postinstall` injections, `curl | sh`, and unsafe PR head checkouts
- **Framework Secret Isolation (`SEC007`)**: blocks importing `@sea/env/*/private` inside `.sea` UI components
- **Quality & Changeset Hygiene (`QUAL001`–`QUAL006`)**: catches deep sibling `src/` imports, `workspace:` protocol leaks, `debugger;`, missing test updates, and missing `.changeset/*.md` entries

```bash
# Scan the full public codebase
npm run pr:review -- --all

# Scan a git PR diff and generate Markdown summary
npm run pr:review -- --base origin/main --head HEAD --out-md .pr-review.md
```

---

## 4. Release Versioning with Changesets (`scripts/changeset.mjs`)

Sea Framework uses Changeset markdown notes under `.changeset/` to coordinate semver bumps, topological dependent package bumps (`updateInternalDependencies: "patch"`), per-package + root `CHANGELOG.md` entries, and publishing to `@sea-fr/*`.

```bash
# 1. Create a changeset (interactive or non-interactive flags)
npm run changeset:add -- --pkg @sea-fr/compiler,@sea-fr/cli --bump minor --summary "Add incremental compiler cache"

# 2. Preview which packages and dependents will bump
npm run changeset:status

# 3. Apply version bumps, update internal dependencies & changelogs, rebuild all workspace packages
npm run changeset:version

# Or bump all workspace packages + VS Code extension directly without creating .changeset markdown files
npm run version:bump:patch            # or: npm run version:bump -- minor | 0.2.0 --dry-run

# 4. Preview or publish all @sea-fr/* packages (and create-sea on npm) to npm and GitHub Releases + GitHub Packages
npm run changeset:publish -- --dry-run
NPM_TOKEN=<token> GITHUB_TOKEN=<token> npm run changeset:publish
```

> Both `@sea/<name>` and `@sea-fr/<name>` package names are accepted in `.changeset/*.md` frontmatter. During publishing, `scripts/prepare-publish.mjs` rewrites compiled specifier imports inside staged `dist/**/*.{js,mjs,cjs,d.ts}` files from `@sea/*` to `@sea-fr/*` automatically so workspace builds remain intact. When publishing `@sea-fr/*` to npmjs.org, `scripts/prepare-publish.mjs` also stages the unscoped `create-sea` initializer alias (`npm create sea@latest`) alongside `@sea-fr/create` (`npm create @sea-fr@latest`).

---

## 5. Publishing `@sea-fr/*` to npm & GitHub from Public Repo (`sea-fr/sea`)

Run directly from a clone of `https://github.com/sea-fr/sea` (or via `.github/workflows/publish.yml`):

```bash
# Preview dual publish (@sea-fr/* -> npm + GitHub Packages + GitHub Release) without uploading
npm run publish:public:dry-run

# Staging publish to npm (tag: staging, clean release version) + GitHub Packages + GitHub Pre-release
NPM_TOKEN=<npm_token> GITHUB_TOKEN=<gh_token> npm run publish:public:staging

# Production publish to npm (tag: latest) + GitHub Packages + GitHub Release
NPM_TOKEN=<npm_token> GITHUB_TOKEN=<gh_token> npm run publish:public:prod

# Target only one registry when needed
NPM_TOKEN=<npm_token> node scripts/publish-public.mjs --prod --npm-only
GITHUB_TOKEN=<gh_token> node scripts/publish-public.mjs --prod --github-only
```

Or run individual registry scripts separately:

```bash
# Staging npm preview / staged upload (@sea-fr/*, dist-tag: staging, clean release version without -staging.<timestamp> suffix)
npm run publish:npm:staging:dry-run
NPM_TOKEN=<token> npm run publish:npm:staging

# Production npm staged upload (@sea-fr/*, dist-tag: latest, no 2FA during upload)
NPM_TOKEN=<token> npm run publish:npm

# Direct npm publish (requires OIDC Trusted Publishing, Bypass-2FA token, or --otp=<code>)
NPM_TOKEN=<token> npm run publish:npm:direct

# Review & approve staged packages with 2FA after CI completes:
npm stage list
npm stage approve <stage-id>
# Or approve all staged monorepo packages as one batch on https://www.npmjs.com (Profile -> Staged Packages)

# Publish @sea-fr/* to GitHub Packages + GitHub Release on sea-fr/sea (auto-extracts CHANGELOG.md notes)
npm run publish:github:dry-run
GITHUB_TOKEN=<token> npm run publish:github

# Extract matching CHANGELOG.md section into .release-artifacts/RELEASE_NOTES.md for any version/tag
node scripts/publish-github.mjs --extract-notes --tag v2.0.0 --notes-out .release-artifacts/RELEASE_NOTES.md
```

> **Staged Publishing (`npm >= 11.15.0`)**: `.github/workflows/publish.yml` installs `npm@^11.15.0` and uses `npm stage publish` by default (`staged_publish: true`). Packages are uploaded to npm's staging queue without requiring a 2FA prompt (`EOTP`), and maintainers approve all staged packages together on `npmjs.com` -> **Staged Packages** (with a single 2FA confirmation) or via `npm stage approve`. Set `staged_publish: false` (or pass `--no-stage`) only when using direct publish.

---

## 6. VS Code Extension (`sea-fr.sea-vscode`) — Marketplace & Open VSX

```bash
# Build standalone .release-artifacts/sea-vscode-<version>.vsix
npm run vscode:package

# Preview or publish to VS Code Marketplace + Open VSX
npm run publish:vscode:dry-run
VSCE_PAT=<token> OVSX_PAT=<token> npm run publish:vscode
```

---

## 7. GitHub Actions Secrets Reference

Never commit credentials to git. Configure secrets in the repository where each workflow runs:

### Public Repository (`sea-fr/sea` — `.github/workflows/publish.yml`, `.github/workflows/two-way-sync.yml`)

- `NPM_TOKEN` — **Granular Access Token** from `npmjs.com` -> **Access Tokens** with **Read and write** permission for the `@sea-fr` organization/packages (classic automation tokens are retired). **Required for the very first publish** of new `@sea-fr/*` packages (npm OIDC Trusted Publishing cannot create brand-new unpublished packages). With **npm Staged Publishing** (`staged_publish: true`, default), CI runs `npm stage publish` so a standard Read/Write Granular Access Token **without** Bypass 2FA uploads cleanly without `EOTP`; after packages exist on `npmjs.org`, you may optionally link **npm Trusted Publishing (OIDC)** (`sea-fr/sea`, `.github/workflows/publish.yml`) per package and remove `NPM_TOKEN`.
- `GITHUB_TOKEN` — Built-in GitHub Actions token (already provided automatically on `sea-fr/sea` for GitHub Packages & Releases)
- `VSCE_PAT` — Azure DevOps PAT (`Marketplace -> Manage`) for `sea-fr.sea-vscode`
- `OVSX_PAT` — Open VSX PAT for publishing `sea-fr.sea-vscode` to `open-vsx.org`
- `PRIVATE_REPO_TOKEN` — GitHub PAT with `Contents: Read and write`, `Pull requests: Read and write`, and `Workflows: Read and write` (or Classic PAT `repo` + `workflow`) for pushing 2-way sync branches & opening PRs in the private monorepo
- `PRIVATE_REPO` — Private target repo slug (`owner/private-repo`)
- `PRIVATE_REPO_URL` — HTTPS clone URL of the private target repo

### Private Monorepo (`.github/workflows/sync-public.yml`)

- `GH_PAT` (or `PUBLIC_REPO_TOKEN`) — Fine-grained PAT (Resource owner `sea-fr`) with `Contents: Read and write` + `Workflows: Read and write` on `sea-fr/sea` (or Classic PAT with `repo` + `workflow`), required by `.github/workflows/sync-public.yml`
- `PUBLIC_REPO_URL` — Optional HTTPS clone URL override for the public target repo (defaults to `https://github.com/sea-fr/sea.git`)
