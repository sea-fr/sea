import { afterEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { runCli } from '@sea/cli';

const ROOT = path.resolve(import.meta.dirname, '..');
const tempDirs: string[] = [];

function makeTempDir(prefix = 'sea-ex-test-'): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  delete process.env.DATABASE_PATH;
  for (const dir of tempDirs.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('examples/ and templates/ production readiness', () => {
  const EXAMPLE_DIRS = [
    'examples/counter',
    'examples/fullstack-todos',
    'examples/fullstack-saas-workspace',
    'examples/ssg-docs-portal',
  ] as const;

  const TEMPLATE_DIRS = [
    'templates/spa',
    'templates/fullstack',
    'templates/fullstack-auth-db',
    'templates/fullstack-production',
  ] as const;

  it.each([...EXAMPLE_DIRS, ...TEMPLATE_DIRS])(
    '%s has valid manifest and passes `sea lint` (0 diagnostics & 0 formatting issues)',
    async (relDir) => {
      const fullDir = path.join(ROOT, relDir);
      expect(fs.existsSync(fullDir), `${relDir} must exist`).toBe(true);

      const cliPkg = JSON.parse(
        fs.readFileSync(path.join(ROOT, 'packages/cli/package.json'), 'utf8')
      ) as { version: string };

      const pkgPath = path.join(fullDir, 'package.json');
      expect(fs.existsSync(pkgPath), `${relDir}/package.json must exist`).toBe(true);
      const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8')) as {
        name: string;
        version: string;
        dependencies?: Record<string, string>;
        devDependencies?: Record<string, string>;
      };
      expect(pkg.name).toBeTruthy();
      expect(pkg.version).toBe(cliPkg.version);

      const allDeps = { ...pkg.dependencies, ...pkg.devDependencies };
      const seaFrDeps = Object.entries(allDeps).filter(([dep]) => dep.startsWith('@sea-fr/'));
      expect(
        seaFrDeps.length > 0,
        `${relDir} should use @sea-fr/* workspace/published scope`
      ).toBe(true);
      for (const [dep, range] of seaFrDeps) {
        expect(dep).not.toBe('@sea-fr/env');
        expect(range).toBe(`^${cliPkg.version}`);
      }
      expect(allDeps['sea-auth']).toBeUndefined();
      expect(Object.keys(allDeps).some((dep) => dep.startsWith('@sea-auth/'))).toBe(false);

      const logs: string[] = [];
      const errors: string[] = [];
      const code = await runCli(['lint', fullDir], {
        log: (m) => logs.push(m),
        error: (m) => errors.push(m),
      });

      expect(errors, `${relDir} sea lint errors:\n${errors.join('\n')}`).toEqual([]);
      expect(code, `${relDir} sea lint exit code`).toBe(0);
      expect(logs.join('\n')).toContain('0 formatting issues');
    }
  );

  it('examples/fullstack-saas-workspace runs real SQLite CRUD, auth hashing, Standard Schema validation, and EN/ID i18n', async () => {
    const tmpDir = makeTempDir();
    process.env.DATABASE_PATH = path.join(tmpDir, 'saas.sqlite');

    const dbMod = await import(
      pathToFileURL(path.join(ROOT, 'examples/fullstack-saas-workspace/src/lib/server/db.ts')).href
    );
    const schemasMod = await import(
      pathToFileURL(path.join(ROOT, 'examples/fullstack-saas-workspace/src/lib/schemas.ts')).href
    );
    const i18nMod = await import(
      pathToFileURL(path.join(ROOT, 'examples/fullstack-saas-workspace/src/lib/i18n.ts')).href
    );
    const { verifyPassword } = await import('@sea-fr/kit/auth');

    dbMod.resetDbForTesting();
    await dbMod.ensureSeeded();

    // 1. Auth seed + PBKDF2 password verification
    const admin = await dbMod.findUserByEmail('ADMIN@SEA.DEV');
    expect(admin).not.toBeNull();
    expect(admin?.role).toBe('admin');
    expect(await verifyPassword('sea-prod-demo-123', admin!.passwordHash)).toBe(true);
    expect(await verifyPassword('wrong-password', admin!.passwordHash)).toBe(false);

    // 2. Standard Schema v1 validation
    const invalidProj = await schemasMod.projectSchema['~standard'].validate({
      title: 'ab',
      client: 'x',
      budgetUsd: 10,
    });
    expect('issues' in invalidProj && invalidProj.issues?.length).toBe(3);

    const validProj = await schemasMod.projectSchema['~standard'].validate({
      title: 'Sea Production Rollout',
      client: 'Nusantara Retail',
      budgetUsd: '15000',
    });
    expect('value' in validProj).toBe(true);
    if (!('value' in validProj)) throw new Error('Expected valid project');

    // 3. Relational SQLite persistence (projects -> invoices -> mark paid)
    const createdProject = await dbMod.insertProject(validProj.value);
    expect(createdProject.id).toBeGreaterThan(2);
    const projects = await dbMod.listProjects();
    expect(projects.some((p: { title: string }) => p.title === 'Sea Production Rollout')).toBe(true);

    const invoiceInput = await schemasMod.invoiceSchema['~standard'].validate({
      projectId: createdProject.id,
      summary: 'Phase 1 Production Milestone',
      amountUsd: 5000,
    });
    expect('value' in invoiceInput).toBe(true);
    if (!('value' in invoiceInput)) throw new Error('Expected valid invoice');

    const invoice = await dbMod.insertInvoice(invoiceInput.value);
    expect(invoice.status).toBe('open');
    expect(invoice.projectTitle).toBe('Sea Production Rollout');

    expect(await dbMod.markInvoicePaid(invoice.id)).toBe(true);
    const updatedInvoices = await dbMod.listInvoices();
    const matchedInvoice = updatedInvoices.find((inv: { id: number }) => inv.id === invoice.id);
    expect(matchedInvoice?.status).toBe('paid');

    // 4. EN/ID i18n + pluralization + localized currency
    const i18nEn = i18nMod.createAppI18n('en');
    expect(i18nEn.t('nav.workspace')).toBe('Admin Workspace');
    expect(i18nEn.t('catalog.count', { count: 1 })).toBe('1 project persisted in SQLite');
    expect(i18nEn.t('catalog.count', { count: 3 })).toBe('3 projects persisted in SQLite');
    expect(i18nMod.formatLocalizedBudget(i18nEn, 1000)).toContain('1,000');

    const i18nId = i18nMod.createAppI18n('id');
    expect(i18nId.t('nav.workspace')).toBe('Ruang Admin');
    expect(i18nId.t('catalog.count', { count: 3 })).toBe('3 proyek tersimpan di SQLite');
    expect(i18nMod.formatLocalizedBudget(i18nId, 1000)).toMatch(/16\.?000\.?000/);

    dbMod.resetDbForTesting();
  });

  it('examples/ssg-docs-portal validates inquiries, persists leads in SQLite, and formats EN/ID docs copy', async () => {
    const tmpDir = makeTempDir();
    process.env.DATABASE_PATH = path.join(tmpDir, 'docs-leads.sqlite');

    const dbMod = await import(
      pathToFileURL(path.join(ROOT, 'examples/ssg-docs-portal/src/lib/server/db.ts')).href
    );
    const schemasMod = await import(
      pathToFileURL(path.join(ROOT, 'examples/ssg-docs-portal/src/lib/schemas.ts')).href
    );
    const i18nMod = await import(
      pathToFileURL(path.join(ROOT, 'examples/ssg-docs-portal/src/lib/i18n.ts')).href
    );

    const invalid = await schemasMod.contactSchema['~standard'].validate({
      name: 'A',
      email: 'bad-email',
      topic: '',
      message: 'short',
    });
    expect('issues' in invalid && invalid.issues?.length).toBe(4);

    const valid = await schemasMod.contactSchema['~standard'].validate({
      name: 'Rina Kusuma',
      email: 'rina@sea-fr.dev',
      topic: 'Production Adoption',
      message: 'We are deploying SeaKit SSG + SQLite in production next quarter.',
    });
    expect('value' in valid).toBe(true);
    if (!('value' in valid)) throw new Error('Expected valid contact inquiry');

    const saved = await dbMod.insertInquiry(valid.value);
    expect(saved.name).toBe('Rina Kusuma');

    const all = await dbMod.listInquiries();
    expect(all.some((row: { email: string }) => row.email === 'rina@sea-fr.dev')).toBe(true);

    const docsEn = i18nMod.createDocsI18n('en');
    const docsId = i18nMod.createDocsI18n('id');
    expect(docsEn.t('nav.routing')).toBe('Routing Guide');
    expect(docsId.t('nav.routing')).toBe('Panduan Routing');
  });
});
