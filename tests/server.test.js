import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from '../server/index.js';
import { memoryDb } from './helpers.js';
import { listMigrations } from '../server/db/migrate.js';

async function withServer(fn) {
  const ctx = await memoryDb();
  const server = createServer(ctx);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    await fn(base);
  } finally {
    server.close();
    ctx.db.close();
  }
}

test('GET /api/health informa schema e temporadas', async () => {
  await withServer(async (base) => {
    const res = await fetch(`${base}/api/health`);
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.ok, true);
    assert.equal(body.schemaVersion, listMigrations().at(-1).version);
    assert.equal(body.sports.football.season, '2026/27');
    assert.equal(body.sports.basketball.season, '2026-27');
  });
});

test('GET /api/:sport/rarities e /api/sources', async () => {
  await withServer(async (base) => {
    const bk = await (await fetch(`${base}/api/basketball/rarities`)).json();
    assert.equal(bk.length, 16);
    const sources = await (await fetch(`${base}/api/sources`)).json();
    assert.ok(sources.find((s) => s.id === 'wikidata' && s.license === 'CC0-1.0'));
    assert.equal((await fetch(`${base}/api/handebol/rarities`)).status, 404);
    assert.equal((await fetch(`${base}/api/health`, { method: 'POST' })).status, 405);
  });
});
