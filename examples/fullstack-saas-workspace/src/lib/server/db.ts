import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { hashPassword } from '@sea-fr/kit/auth';

export interface UserRecord {
  readonly id: string;
  readonly email: string;
  readonly name: string;
  readonly role: string;
  readonly passwordHash: string;
}

export interface ProjectRecord {
  readonly id: number;
  readonly title: string;
  readonly client: string;
  readonly budgetUsd: number;
  readonly createdAt: string;
}

export interface InvoiceRecord {
  readonly id: number;
  readonly projectId: number;
  readonly projectTitle: string;
  readonly summary: string;
  readonly amountUsd: number;
  readonly status: 'open' | 'paid';
  readonly issuedAt: string;
}

let dbInstance: DatabaseSync | null = null;
let seeded = false;

export function resetDbForTesting(): void {
  if (dbInstance) {
    try {
      dbInstance.close();
    } catch {
      // Ignore already closed handles during test cleanup
    }
  }
  dbInstance = null;
  seeded = false;
}

export function getDb(): DatabaseSync {
  if (!dbInstance) {
    const dbPath = process.env.DATABASE_PATH || './data/saas-workspace.db';
    if (dbPath !== ':memory:') {
      fs.mkdirSync(path.dirname(path.resolve(dbPath)), { recursive: true });
    }
    dbInstance = new DatabaseSync(dbPath);
    dbInstance.exec(`
      PRAGMA foreign_keys = ON;
      CREATE TABLE IF NOT EXISTS users (
        id TEXT PRIMARY KEY,
        email TEXT NOT NULL UNIQUE,
        name TEXT NOT NULL,
        role TEXT NOT NULL,
        password_hash TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS projects (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        title TEXT NOT NULL,
        client TEXT NOT NULL,
        budget_usd INTEGER NOT NULL,
        created_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS invoices (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
        summary TEXT NOT NULL,
        amount_usd INTEGER NOT NULL,
        status TEXT NOT NULL DEFAULT 'open',
        issued_at TEXT NOT NULL
      );
    `);
  }
  return dbInstance;
}

export async function ensureSeeded(): Promise<void> {
  if (seeded) return;
  const db = getDb();

  const existingAdmin = db
    .prepare('SELECT id FROM users WHERE email = ?')
    .get('admin@sea.dev') as { id?: string } | undefined;

  if (!existingAdmin) {
    const adminHash = await hashPassword('sea-prod-demo-123');
    db.prepare(
      'INSERT INTO users (id, email, name, role, password_hash) VALUES (?, ?, ?, ?, ?)'
    ).run('usr_admin', 'admin@sea.dev', 'Aria Pratama', 'admin', adminHash);

    const memberHash = await hashPassword('sea-member-demo-123');
    db.prepare(
      'INSERT INTO users (id, email, name, role, password_hash) VALUES (?, ?, ?, ?, ?)'
    ).run('usr_member', 'member@sea.dev', 'Sari Wijaya', 'member', memberHash);
  }

  const projectCount = db.prepare('SELECT COUNT(*) as total FROM projects').get() as {
    total: number;
  };
  if (projectCount.total === 0) {
    const p1 = db
      .prepare('INSERT INTO projects (title, client, budget_usd, created_at) VALUES (?, ?, ?, ?)')
      .run('Edge Storefront Migration', 'Kopi Nusantara', 18000, '2026-12-01T08:00:00.000Z');
    const p2 = db
      .prepare('INSERT INTO projects (title, client, budget_usd, created_at) VALUES (?, ?, ?, ?)')
      .run('Telemetry Control Plane', 'Garuda Cloud', 32000, '2026-12-08T10:15:00.000Z');

    db.prepare(
      'INSERT INTO invoices (project_id, summary, amount_usd, status, issued_at) VALUES (?, ?, ?, ?, ?)'
    ).run(Number(p1.lastInsertRowid), 'Phase 1: SSR & CDN Setup', 6000, 'paid', '2026-12-02T09:00:00.000Z');
    db.prepare(
      'INSERT INTO invoices (project_id, summary, amount_usd, status, issued_at) VALUES (?, ?, ?, ?, ?)'
    ).run(Number(p2.lastInsertRowid), 'Architecture Audit & RBAC', 12500, 'open', '2026-12-09T11:30:00.000Z');
  }

  seeded = true;
}

export async function findUserByEmail(email: string): Promise<UserRecord | null> {
  await ensureSeeded();
  const row = getDb()
    .prepare('SELECT id, email, name, role, password_hash as passwordHash FROM users WHERE email = ?')
    .get(email.toLowerCase()) as UserRecord | undefined;
  return row ?? null;
}

export async function listProjects(): Promise<ProjectRecord[]> {
  await ensureSeeded();
  return getDb()
    .prepare(
      'SELECT id, title, client, budget_usd as budgetUsd, created_at as createdAt FROM projects ORDER BY id DESC'
    )
    .all() as unknown as ProjectRecord[];
}

export async function insertProject(input: {
  title: string;
  client: string;
  budgetUsd: number;
}): Promise<ProjectRecord> {
  await ensureSeeded();
  const createdAt = new Date().toISOString();
  const res = getDb()
    .prepare('INSERT INTO projects (title, client, budget_usd, created_at) VALUES (?, ?, ?, ?)')
    .run(input.title, input.client, input.budgetUsd, createdAt);

  return {
    id: Number(res.lastInsertRowid),
    title: input.title,
    client: input.client,
    budgetUsd: input.budgetUsd,
    createdAt,
  };
}

export async function listInvoices(): Promise<InvoiceRecord[]> {
  await ensureSeeded();
  return getDb()
    .prepare(
      `SELECT
         i.id,
         i.project_id as projectId,
         p.title as projectTitle,
         i.summary,
         i.amount_usd as amountUsd,
         i.status,
         i.issued_at as issuedAt
       FROM invoices i
       JOIN projects p ON p.id = i.project_id
       ORDER BY i.id DESC`
    )
    .all() as unknown as InvoiceRecord[];
}

export async function insertInvoice(input: {
  projectId: number;
  summary: string;
  amountUsd: number;
}): Promise<InvoiceRecord> {
  await ensureSeeded();
  const db = getDb();
  const proj = db
    .prepare('SELECT id, title FROM projects WHERE id = ?')
    .get(input.projectId) as { id: number; title: string } | undefined;
  if (!proj) {
    throw new Error(`Project #${input.projectId} not found.`);
  }
  const issuedAt = new Date().toISOString();
  const res = db
    .prepare(
      'INSERT INTO invoices (project_id, summary, amount_usd, status, issued_at) VALUES (?, ?, ?, ?, ?)'
    )
    .run(input.projectId, input.summary, input.amountUsd, 'open', issuedAt);

  return {
    id: Number(res.lastInsertRowid),
    projectId: proj.id,
    projectTitle: proj.title,
    summary: input.summary,
    amountUsd: input.amountUsd,
    status: 'open',
    issuedAt,
  };
}

export async function markInvoicePaid(invoiceId: number): Promise<boolean> {
  await ensureSeeded();
  const res = getDb()
    .prepare("UPDATE invoices SET status = 'paid' WHERE id = ?")
    .run(invoiceId);
  return Number(res.changes) > 0;
}
