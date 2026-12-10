// Ponto único de abertura do banco: abre, migra, sincroniza catálogo
// e expõe os repositórios.

import path from 'node:path';
import { Database } from './adapter.js';
import { migrate } from './migrate.js';
import { syncCatalog } from './catalog.js';
import { createRepositories } from './repositories/index.js';

export const DEFAULT_DB_FILE = path.resolve(process.env.KJH_DATA_DIR || 'data', 'kjh.sqlite');

/**
 * @param {object} [opts]
 * @param {string|null} [opts.file] arquivo do banco; null = memória (testes)
 * @returns {Promise<{db: Database, repos: ReturnType<typeof createRepositories>, migration: object, catalog: object}>}
 */
export async function openDatabase({ file = DEFAULT_DB_FILE, flushDelayMs } = {}) {
  const db = await Database.open({ file, flushDelayMs });
  const migration = migrate(db);
  const catalog = syncCatalog(db);
  db.flush();
  return { db, repos: createRepositories(db), migration, catalog };
}
