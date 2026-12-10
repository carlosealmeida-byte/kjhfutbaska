// Adaptador SQLite baseado em sql.js (SQLite compilado para WebAssembly).
//
// Por que sql.js: não exige compilação nativa (better-sqlite3 precisa ser
// recompilado para cada versão do Electron/Windows), funciona igual em Node,
// Electron e nos testes. O banco vive em memória e é gravado em disco de forma
// atômica (arquivo temporário + rename) após cada escrita, com debounce.
//
// Toda a aplicação conversa com o banco só por esta interface
// (run / get / all / transaction / flush / close). Trocar o motor no futuro
// (ex.: node:sqlite) exige mudar apenas este arquivo.

import fs from 'node:fs';
import path from 'node:path';
import initSqlJs from 'sql.js';

let sqlPromise = null;
function loadSql() {
  if (!sqlPromise) sqlPromise = initSqlJs();
  return sqlPromise;
}

/** Converte parâmetros JS em valores aceitos pelo SQLite. */
function normalizeParams(params) {
  if (params == null) return undefined;
  const conv = (v) => {
    if (v === undefined) return null;
    if (typeof v === 'boolean') return v ? 1 : 0;
    if (v instanceof Date) return v.toISOString();
    if (v !== null && typeof v === 'object' && !(v instanceof Uint8Array)) return JSON.stringify(v);
    return v;
  };
  if (Array.isArray(params)) return params.map(conv);
  const out = {};
  for (const [k, v] of Object.entries(params)) {
    const key = /^[:@$]/.test(k) ? k : `:${k}`;
    out[key] = conv(v);
  }
  return out;
}

export class Database {
  /**
   * @param {object} opts
   * @param {string|null} opts.file Caminho do arquivo .sqlite (null = só memória)
   * @param {number} [opts.flushDelayMs] Atraso do salvamento automático
   */
  static async open({ file = null, flushDelayMs = 200 } = {}) {
    const SQL = await loadSql();
    let data;
    if (file && fs.existsSync(file)) data = fs.readFileSync(file);
    const db = new Database(new SQL.Database(data), file, flushDelayMs);
    db._applyPragmas();
    return db;
  }

  constructor(raw, file, flushDelayMs) {
    this.raw = raw;
    this.file = file;
    this.flushDelayMs = flushDelayMs;
    this._txDepth = 0;
    this._dirty = false;
    this._timer = null;
    this._closed = false;
  }

  _applyPragmas() {
    this.raw.run('PRAGMA foreign_keys = ON');
    // busca de nomes sem acento/maiúsculas ("Jokic" encontra "Jokić"); export() também apaga funções
    this.raw.create_function('kjh_norm', (s) => (s == null ? null : String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()));
  }

  _assertOpen() {
    if (this._closed) throw new Error('Banco de dados já foi fechado');
  }

  /** Executa um comando de escrita. Retorna { changes, lastInsertRowid }. */
  run(sql, params) {
    this._assertOpen();
    this.raw.run(sql, normalizeParams(params));
    const changes = this.raw.getRowsModified();
    const id = this.raw.exec('SELECT last_insert_rowid()')[0]?.values[0][0] ?? null;
    this._markDirty();
    return { changes, lastInsertRowid: id };
  }

  /** Executa várias instruções SQL (migrations). */
  exec(sql) {
    this._assertOpen();
    this.raw.exec(sql);
    this._markDirty();
  }

  /** Retorna todas as linhas como objetos. */
  all(sql, params) {
    this._assertOpen();
    const stmt = this.raw.prepare(sql);
    try {
      const p = normalizeParams(params);
      if (p !== undefined) stmt.bind(p);
      const rows = [];
      while (stmt.step()) rows.push(stmt.getAsObject());
      return rows;
    } finally {
      stmt.free();
    }
  }

  /** Retorna a primeira linha ou null. */
  get(sql, params) {
    return this.all(sql, params)[0] ?? null;
  }

  /**
   * Executa fn dentro de uma transação. Suporta aninhamento via SAVEPOINT.
   * Se fn lançar erro, tudo é desfeito e o erro é propagado.
   */
  transaction(fn) {
    this._assertOpen();
    const depth = this._txDepth;
    const sp = `sp_${depth}`;
    this.raw.run(depth === 0 ? 'BEGIN' : `SAVEPOINT ${sp}`);
    this._txDepth++;
    try {
      const result = fn(this);
      if (result && typeof result.then === 'function') {
        throw new Error('transaction() não aceita funções assíncronas');
      }
      this._txDepth--;
      this.raw.run(depth === 0 ? 'COMMIT' : `RELEASE ${sp}`);
      this._markDirty();
      return result;
    } catch (err) {
      this._txDepth--;
      if (depth === 0) this.raw.run('ROLLBACK');
      else {
        this.raw.run(`ROLLBACK TO ${sp}`);
        this.raw.run(`RELEASE ${sp}`);
      }
      throw err;
    }
  }

  _markDirty() {
    this._dirty = true;
    if (!this.file || this._txDepth > 0) return;
    if (this._timer) return;
    this._timer = setTimeout(() => {
      this._timer = null;
      try {
        this.flush();
      } catch (err) {
        console.error('[db] falha ao salvar:', err);
      }
    }, this.flushDelayMs);
    if (this._timer.unref) this._timer.unref();
  }

  /** Grava o banco em disco imediatamente (escrita atômica). */
  flush() {
    if (!this.file || !this._dirty || this._closed) return false;
    if (this._txDepth > 0) throw new Error('Não é possível salvar no meio de uma transação');
    const bytes = this.raw.export();
    // export() reabre o banco internamente e perde os PRAGMAs.
    this._applyPragmas();
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    const tmp = `${this.file}.tmp-${process.pid}`;
    fs.writeFileSync(tmp, bytes);
    fs.renameSync(tmp, this.file);
    this._dirty = false;
    return true;
  }

  close() {
    if (this._closed) return;
    if (this._timer) {
      clearTimeout(this._timer);
      this._timer = null;
    }
    this.flush();
    this.raw.close();
    this._closed = true;
  }
}
