import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Database } from '../server/db/adapter.js';
import { tempDbFile } from './helpers.js';

test('persiste em arquivo e recarrega após fechar', async () => {
  const { file, cleanup } = tempDbFile();
  try {
    const db = await Database.open({ file });
    db.exec('CREATE TABLE t (id INTEGER PRIMARY KEY, name TEXT)');
    db.run('INSERT INTO t (name) VALUES (?)', ['a']);
    db.close();
    assert.ok(fs.existsSync(file));
    const db2 = await Database.open({ file });
    assert.deepEqual(db2.all('SELECT name FROM t'), [{ name: 'a' }]);
    db2.close();
  } finally {
    cleanup();
  }
});

test('salvamento automático (debounce) grava sem close()', async () => {
  const { file, cleanup } = tempDbFile();
  try {
    const db = await Database.open({ file, flushDelayMs: 10 });
    db.exec('CREATE TABLE t (v INTEGER)');
    db.run('INSERT INTO t VALUES (42)');
    await new Promise((r) => setTimeout(r, 80));
    const copy = await Database.open({ file });
    assert.equal(copy.get('SELECT v FROM t').v, 42);
    copy.close();
    db.close();
  } finally {
    cleanup();
  }
});

test('chaves estrangeiras continuam ativas depois de flush()', async () => {
  const { file, cleanup } = tempDbFile();
  try {
    const db = await Database.open({ file });
    db.exec('CREATE TABLE p (id INTEGER PRIMARY KEY); CREATE TABLE c (pid INTEGER REFERENCES p(id))');
    db.flush();
    assert.throws(() => db.run('INSERT INTO c VALUES (999)'), /FOREIGN KEY/);
    db.close();
  } finally {
    cleanup();
  }
});

test('transação desfaz tudo em caso de erro', async () => {
  const db = await Database.open({ file: null });
  db.exec('CREATE TABLE t (v INTEGER UNIQUE)');
  assert.throws(() =>
    db.transaction(() => {
      db.run('INSERT INTO t VALUES (1)');
      db.run('INSERT INTO t VALUES (1)');
    }),
  );
  assert.equal(db.get('SELECT COUNT(*) AS n FROM t').n, 0);
  db.close();
});

test('transação aninhada (savepoint) desfaz só a parte interna', async () => {
  const db = await Database.open({ file: null });
  db.exec('CREATE TABLE t (v INTEGER)');
  db.transaction(() => {
    db.run('INSERT INTO t VALUES (1)');
    assert.throws(() =>
      db.transaction(() => {
        db.run('INSERT INTO t VALUES (2)');
        throw new Error('falha interna');
      }),
    );
  });
  assert.deepEqual(db.all('SELECT v FROM t'), [{ v: 1 }]);
  db.close();
});

test('parâmetros nomeados, booleanos e objetos JSON', async () => {
  const db = await Database.open({ file: null });
  db.exec('CREATE TABLE t (a INTEGER, b TEXT)');
  db.run('INSERT INTO t VALUES (:a, :b)', { a: true, b: { x: 1 } });
  assert.deepEqual(db.get('SELECT a, b FROM t'), { a: 1, b: '{"x":1}' });
  db.close();
});

test('rejeita função assíncrona em transaction()', async () => {
  const db = await Database.open({ file: null });
  assert.throws(() => db.transaction(async () => {}), /assíncronas/);
  db.close();
});
