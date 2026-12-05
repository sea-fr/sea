## Summary
Describe the changes made in this pull request and link any related issue.

## Packages Affected
- [ ] `@sea/compiler`
- [ ] `@sea/reactivity` / `@sea/dom` / `@sea/runtime`
- [ ] `@sea/server` / `@sea/router` / `@sea/kit`
- [ ] `@sea/vite-plugin` / `@sea/cli` / `@sea/language-server` / `prettier-plugin-sea`
- [ ] `@sea/testing` / `@sea/devtools`
- [ ] `@sea/interop` / `@sea/shared` / `@sea/types`
- [ ] `docs/` / `examples/` / `templates/` / `editors/vscode`

## Verification Checklist
- [ ] `npm run build:packages` succeeds
- [ ] `npm run lint` passes with zero errors
- [ ] `npm test` passes (and new tests cover the change)
- [ ] `npm run pr:review` passes with zero security/boundary errors
- [ ] `npm run publish:check` passes cleanly
- [ ] Added a `.changeset/*.md` entry via `npm run changeset:add` (if any `packages/*` changed)
- [ ] Updated `CHANGELOG.md` / `docs/` / `examples/` if public APIs changed
