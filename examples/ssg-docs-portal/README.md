# Multilingual SSG Documentation Portal (`@sea-fr/kit/adapter-static` + `@sea-fr/forms` + `@sea-fr/i18n` + SQLite)

Full static pre-rendering reference project for Sea:

- **`@sea-fr/kit/adapter-static`**:
  - Full pre-rendering (`export const prerender = true`) for `/`, `/en`, `/id`, `/en/guides/routing`, `/id/guides/routing`, `/contact`
  - Automated `sitemap.xml` and `robots.txt` generation
  - Precompressed asset pipeline emitting both `.gz` (Gzip) and `.br` (Brotli) sidecar files
  - Transparent Markdown content negotiation (`Accept: text/markdown` and `.md` URLs)
- **`@sea-fr/forms`**:
  - Typed Standard Schema v1 validation on the contact page (`contactSchema`), reporting field-level issues and submitting to server action
- **`@sea-fr/i18n`**:
  - Bilingual `en` and `id` dictionary routing with cookie persistence
- **SQLite Database**:
  - Lead / inquiry records captured in `src/lib/server/db.ts` via Node 22 built-in `node:sqlite`

## Quick Start

```bash
npm install
npm run dev
npm run build
npm run preview
```
