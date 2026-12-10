// Execuções de sincronização/importação e configurações gerais.
import { newId, nowIso, parseJsonColumns } from '../../lib/ids.js';

export function syncRepository(db) {
  return {
    start({ sourceId, sport = null, trigger = 'manual' }) {
      const id = newId('sync');
      db.run('INSERT INTO sync_runs (id, sport, source_id, trigger) VALUES (?, ?, ?, ?)', [id, sport, sourceId, trigger]);
      return id;
    },

    finish(id, { status, stats = {}, error = null }) {
      if (!['success', 'partial', 'failed'].includes(status)) throw new Error(`Status inválido: ${status}`);
      db.run('UPDATE sync_runs SET status = ?, stats_json = ?, error = ?, finished_at = ? WHERE id = ?', [status, stats, error, nowIso(), id]);
      return this.get(id);
    },

    get(id) {
      return parseJsonColumns(db.get('SELECT * FROM sync_runs WHERE id = ?', [id]));
    },

    list({ limit = 50 } = {}) {
      return db.all('SELECT * FROM sync_runs ORDER BY started_at DESC LIMIT ?', [limit]).map(parseJsonColumns);
    },

    /** Última sincronização concluída com sucesso de uma fonte. */
    lastSuccess(sourceId, sport = null) {
      return parseJsonColumns(
        db.get(
          `SELECT * FROM sync_runs WHERE source_id = ? AND status IN ('success','partial')
             AND (? IS NULL OR sport = ?) ORDER BY finished_at DESC LIMIT 1`,
          [sourceId, sport, sport],
        ),
      );
    },

    changes(syncRunId) {
      return db.all('SELECT * FROM change_log WHERE sync_run_id = ? ORDER BY id', [syncRunId]);
    },
  };
}

export function settingsRepository(db) {
  return {
    get(key, fallback = null) {
      const row = db.get('SELECT value_json FROM settings WHERE key = ?', [key]);
      return row ? JSON.parse(row.value_json) : fallback;
    },
    set(key, value) {
      db.run(
        `INSERT INTO settings (key, value_json) VALUES (?, ?)
         ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')`,
        [key, JSON.stringify(value)],
      );
      return value;
    },
  };
}
