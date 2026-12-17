import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { hashPassword } from '@sea-fr/kit/auth';

export interface ProjectRecord {
  readonly id: number;
  readonly title: string;
  readonly client: string;
  readonly budgetUsd: number;
  readonly createdAt: string;
}

export interface UserRecord {
  readonly id: string;
  readonly email: string;
  readonly name: string;
  readonly role: string;
  readonly passwordHash: string;
}

let dbInstance: DatabaseSync | null = null;
let initialized = false;

export function getDb(): DatabaseSync {
  if (!dbInstance) {
    const dbPath = process.env.DATABASE_PATH || './data/workspace.db';
    if (dbPath !== ':memory:') {
      fs.mkdirSync(path.dirname(path.resolve(dbPath)), { recursive: true });
    }
    dbInstance = new DatabaseSync(dbPath);
    dbInstance.exec(`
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
    `);
  }
  return dbInstance;
}

export async function ensureSeeded(): Promise<void> {
  if (initialized) return;
  const db = getDb();

  const existingUser = db
    .prepare('SELECT id FROM users WHERE email = ?')
    .get('admin@sea.dev') as { id?: string } | undefined;

  if (!existingUser) {
    const passwordHash = await hashPassword('sea-prod-demo-123');
    db.prepare(
      'INSERT INTO users (id, email, name, role, password_hash) VALUES (?, ?, ?, ?, ?)'
    ).run('usr_admin', 'admin@sea.dev', 'Lead Operator', 'admin', passwordHash);
  }

  const rowCount = db.prepare('SELECT COUNT(*) as total FROM projects').get() as { total: number };
  if (rowCount.total === 0) {
    db.prepare(
      'INSERT INTO projects (title, client, budget_usd, created_at) VALUES (?, ?, ?, ?)'
    ).run('Edge Checkout Launch', 'Kopi Nusantara', 14500, '2026-12-01T09:00:00.000Z');
    db.prepare(
      'INSERT INTO projects (title, client, budget_usd, created_at) VALUES (?, ?, ?, ?)'
    ).run('Realtime Telemetry Portal', 'Garuda Cloud', 24000, '2026-12-10T14:30:00.000Z');
  }

  initialized = true;
}

export async function listProjects(): Promise<ProjectRecord[]> {
  await ensureSeeded();
  const db = getDb();
  const rows = db
    .prepare(
      'SELECT id, title, client, budget_usd as budgetUsd, created_at as createdAt FROM projects ORDER BY id DESC'
    )
    .all() as Array<{
    id: number;
    title: string;
    client: string;
    budgetUsd: number;
    createdAt: string;
  }>;
  return rows;
}

export async function insertProject(input: {
  title: string;
  client: string;
  budgetUsd: number;
}): Promise<ProjectRecord> {
  await ensureSeeded();
  const db = getDb();
  const createdAt = new Date().toISOString();
  const info = db
    .prepare('INSERT INTO projects (title, client, budget_usd, created_at) VALUES (?, ?, ?, ?)')
    .run(input.title, input.client, input.budgetUsd, createdAt);

  return {
    id: Number(info.lastInsertRowid),
    title: input.title,
    client: input.client,
    budgetUsd: input.budgetUsd,
    createdAt,
  };
}

export async function findUserByEmail(email: string): Promise<UserRecord | null> {
  await ensureSeeded();
  const db = getDb();
  const row = db
    .prepare(
      'SELECT id, email, name, role, password_hash as passwordHash FROM users WHERE email = ?'
    )
    .get(email.toLowerCase()) as UserRecord | undefined;
  return row ?? null;
}
