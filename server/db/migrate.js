// Executor de migrations: aplica server/db/migrations/NNN_nome.sql em ordem,
// cada uma dentro de uma transação, registrando em schema_migrations.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const MIGRATIONS_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), 'migrations');

/** Lista as migrations disponíveis no disco, ordenadas pela versão. */
export function listMigrations(dir = MIGRATIONS_DIR) {
  return fs
    .readdirSync(dir)
    .filter((f) => /^\d{3}_[\w-]+\.sql$/.test(f))
    .map((f) => ({ version: Number(f.slice(0, 3)), name: f.replace(/\.sql$/, ''), file: path.join(dir, f) }))
    .sort((a, b) => a.version - b.version);
}

function ensureTable(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS schema_migrations (
    version    INTEGER PRIMARY KEY,
    name       TEXT NOT NULL,
    applied_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
  )`);
}

export function appliedVersions(db) {
  ensureTable(db);
  return db.all('SELECT version, name, applied_at FROM schema_migrations ORDER BY version');
}

/**
 * Aplica as migrations pendentes. Idempotente.
 * @returns {{applied: string[], current: number}}
 */
export function migrate(db, { dir = MIGRATIONS_DIR } = {}) {
  ensureTable(db);
  const done = new Set(appliedVersions(db).map((r) => r.version));
  const applied = [];
  for (const m of listMigrations(dir)) {
    if (done.has(m.version)) continue;
    const sql = fs.readFileSync(m.file, 'utf8');
    db.transaction(() => {
      db.exec(sql);
      db.run('INSERT INTO schema_migrations (version, name) VALUES (?, ?)', [m.version, m.name]);
    });
    applied.push(m.name);
  }
  const current = db.get('SELECT MAX(version) AS v FROM schema_migrations')?.v ?? 0;
  return { applied, current };
}
