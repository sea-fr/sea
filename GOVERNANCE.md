# Governance

This document describes the governance, decision-making, and maintainer responsibilities for **Sea Framework** (`https://github.com/sea-fr/sea`).

---

## 1. Roles & Responsibilities

### Contributors
Anyone who participates in the community by filing issues, improving documentation or examples, answering questions, reviewing pull requests, or submitting code changes in accordance with our [Code of Conduct](./CODE_OF_CONDUCT.md) and [Contributing Guide](./CONTRIBUTING.md).

### Triagers & Reviewers
Active contributors granted permissions to label issues, verify minimal reproductions, run automated checks, and provide technical/security reviews on pull requests.

### Maintainers
Core stewards listed in [MAINTAINERS.md](./MAINTAINERS.md) and [.github/CODEOWNERS](./.github/CODEOWNERS). Maintainers are responsible for:
- Reviewing and merging pull requests while enforcing bundle-size budgets, test coverage, and security boundaries.
- Managing release versioning via Changesets (`.changeset/`), npm (`@sea-fr/*`), GitHub Packages, GitHub Releases, and the VS Code / Open VSX extension (`sea-fr.sea-vscode`).
- Synchronizing verified changes bidirectionally between internal development and `sea-fr/sea`.
- Handling private vulnerability disclosures under [SECURITY.md](./SECURITY.md).

---

## 2. Decision-Making & RFC Process

- **Bug Fixes & Small Improvements:** Decided via lazy consensus on pull requests after CI (`build:packages`, `lint`, `test`, `pr:review`, `publish:check`) passes and at least one maintainer approves.
- **Breaking Changes, Core Primitives & Compiler Semantics:** Require an Architecture Decision Record / proposal (`docs/architecture/ADR.md` or GitHub Issue/Discussion labeled `rfc`) reviewed by at least two maintainers before merging.
- **Security Fixes:** Coordinated privately via GitHub Security Advisories first; patched versions are published immediately via Changesets prior to public advisory disclosure.

---

## 3. Release Cadence & Versioning

Sea Framework follows **Semantic Versioning 2.0.0** managed through **Changesets** (`.changeset/`):
- Every user-facing package change in `packages/*` must carry a corresponding `.changeset/*.md` file describing the bump (`patch`, `minor`, `major`) and release summary.
- Prerelease / staging releases use `-staging.<timestamp>` snapshots on `--tag staging` before promoting `latest` builds.

---

## 4. Maintainer Updates

New maintainers are nominated by existing maintainers after sustained high-quality contributions and consensus approval. Maintainers stepping down move to Emeritus status in [MAINTAINERS.md](./MAINTAINERS.md).
