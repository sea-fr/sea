# Security Policy

## Supported Versions

The Sea Framework maintainers provide security fixes for the active minor release line:

| Version | Supported |
| :--- | :--- |
| `0.1.x` | Yes |
| `< 0.1.0` | No |

---

## Reporting a Vulnerability

**Please do not report security vulnerabilities through public GitHub issues or pull requests.**

Instead, please report them privately via GitHub Security Advisories:

- **Advisory Portal:** [https://github.com/sea-fr/sea/security/advisories/new](https://github.com/sea-fr/sea/security/advisories/new)

When reporting a vulnerability, please include as much detail as possible to help reproduce and assess the issue quickly:

1. Affected package(s) (e.g., `@sea/server`, `@sea/compiler`, `@sea/kit`, `@sea/router`) and version.
2. Minimal `.sea` component, route handler, or SSR/adapter reproduction snippet.
3. Impact assessment (e.g., XSS bypass, request-context leakage across concurrent SSR requests, secret exposure, or path traversal).

We aim to acknowledge reports within **48 hours** and coordinate remediation before public disclosure.

---

## Security Architecture Notes

- **Template Interpolation & Escaping:** `{expr}` interpolations always write via DOM `Text.nodeValue` on the client and `escapeHtml()` / `escapeAttr()` / `escapeUrl()` on the server (`@sea/server`). Raw HTML insertion (`{@html expr}`) is strictly opt-in.
- **SSR Request Isolation:** Server rendering and router request state use isolated per-request context stacks (`AsyncLocalStorage` / synchronous context scopes) rather than module-level globals.
- **Environment Variable Boundaries:** Importing `@sea/env/static/private` or `@sea/env/dynamic/private` in client-bundled modules is rejected at build time by `@sea/vite-plugin` and `@sea/kit`.
