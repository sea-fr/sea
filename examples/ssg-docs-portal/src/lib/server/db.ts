import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

export interface InquiryRecord {
  readonly id: number;
  readonly name: string;
  readonly email: string;
  readonly topic: string;
  readonly message: string;
  readonly createdAt: string;
}

let dbInstance: DatabaseSync | null = null;
let initialized = false;

export function getDb(): DatabaseSync {
  if (!dbInstance) {
    const dbPath = process.env.DATABASE_PATH || './data/docs-leads.db';
    if (dbPath !== ':memory:') {
      fs.mkdirSync(path.dirname(path.resolve(dbPath)), { recursive: true });
    }
    dbInstance = new DatabaseSync(dbPath);
    dbInstance.exec(`
      CREATE TABLE IF NOT EXISTS inquiries (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        email TEXT NOT NULL,
        topic TEXT NOT NULL,
        message TEXT NOT NULL,
        created_at TEXT NOT NULL
      );
    `);
  }
  return dbInstance;
}

export function ensureSeeded(): void {
  if (initialized) return;
  const db = getDb();
  const count = db.prepare('SELECT COUNT(*) as total FROM inquiries').get() as { total: number };
  if (count.total === 0) {
    db.prepare(
      'INSERT INTO inquiries (name, email, topic, message, created_at) VALUES (?, ?, ?, ?, ?)'
    ).run(
      'Budi Santoso',
      'budi@enterprise.id',
      'Production Adoption',
      'Exploring SeaKit SSR and zero-VDOM components for high-traffic commerce portal.',
      '2026-12-05T10:00:00.000Z'
    );
  }
  initialized = true;
}

export async function insertInquiry(input: {
  name: string;
  email: string;
  topic: string;
  message: string;
}): Promise<InquiryRecord> {
  ensureSeeded();
  const createdAt = new Date().toISOString();
  const res = getDb()
    .prepare(
      'INSERT INTO inquiries (name, email, topic, message, created_at) VALUES (?, ?, ?, ?, ?)'
    )
    .run(input.name, input.email, input.topic, input.message, createdAt);

  return {
    id: Number(res.lastInsertRowid),
    name: input.name,
    email: input.email,
    topic: input.topic,
    message: input.message,
    createdAt,
  };
}

export async function listInquiries(): Promise<InquiryRecord[]> {
  ensureSeeded();
  return getDb()
    .prepare('SELECT id, name, email, topic, message, created_at as createdAt FROM inquiries ORDER BY id DESC')
    .all() as unknown as InquiryRecord[];
}
