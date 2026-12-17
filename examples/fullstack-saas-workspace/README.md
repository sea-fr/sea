# Fullstack SaaS Workspace (`@sea-fr/kit` + `@sea-fr/forms` + `@sea-fr/i18n` + SQLite)

Production reference application demonstrating how Sea's official packages compose cleanly without external glue frameworks:

- **`@sea-fr/kit` & `@sea-fr/kit/auth`**:
  - Composed server middleware via `sequence(i18nHandle, authHandle, securityHeaders)` in `src/hooks.server.ts`
  - Encrypted AES-256-GCM session cookies (`createAuthHandle`), CSRF origin enforcement, PBKDF2-SHA256 password verification (`verifyPassword`), and one-time flash notices
  - Route & API guards (`requireAuth`, `requireRole`) protecting `/workspace` and `/api/invoices`
  - Per-route ISR caching (`isr = { expiration: 60, tags: ['workspace:catalog'], allowQuery: ['lang'] }`) with instant tag invalidation (`event.invalidate('workspace:catalog')`) on form submit
- **`@sea-fr/forms`**:
  - Shared Standard Schema v1 validation (`src/lib/schemas.ts`), `createForm()`, `field.input`, `use:form.enhance`, and `action(schema, handler)` server error mapping
- **`@sea-fr/i18n`**:
  - Request-scoped SSR & reactive client localization (`en` & `id`), pluralization, cookie persistence (`sea_locale`), and localized currency/date formatting (`USD` / `IDR`)
- **Database (`node:sqlite`)**:
  - Relational SQLite tables (`users`, `projects`, `invoices`) initialized and seeded automatically in `src/lib/server/db.ts`

## Quick Start

```bash
cp .env.example .env
npm install
npm run dev
```

Demo operator accounts seeded automatically:

- **Admin**: `admin@sea.dev` / `sea-prod-demo-123`
- **Member**: `member@sea.dev` / `sea-member-demo-123`
