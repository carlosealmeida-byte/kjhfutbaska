// Serviço de atualização: seed offline, atualização manual/automática, API admin.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { SyncService } from '../server/import/service.js';
import { WikidataSource } from '../server/import/wikidata.js';
import { writeSnapshotFile, readSnapshotFile } from '../server/import/apply.js';
import { parseImageInfo } from '../server/import/commons.js';
import { createServer, isLocalRequest } from '../server/index.js';
import { memoryDb } from './helpers.js';
import { makeWorld, fakeWikidataClient, fakeConfig } from './fixtures/wikidata-fake.js';

const freeExt = { License: { value: 'cc0' }, LicenseShortName: { value: 'CC0' }, Artist: { value: 'Autor Teste' } };
const fakeCommons = () => ({
  async imageInfo(names) {
    return new Map(names.map((n) => [n, parseImageInfo({ title: `File:${n}`, imageinfo: [{ url: 'https://upload.example/a.jpg', thumburl: 'https://upload.example/a-480.jpg', sha1: 'z1', mime: 'image/jpeg', extmetadata: freeExt }] })]));
  },
  async download() {
    return Buffer.from([0xff, 0xd8, 0xff, 0xd9]);
  },
});

async function setup(world = makeWorld()) {
  const ctx = await memoryDb();
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kjh-sync-'));
  const seedDir = path.join(dataDir, 'seed');
  fs.mkdirSync(seedDir);
  const sync = new SyncService({
    ...ctx, dataDir, seedDir, log: () => {},
    wikidataFactory: () => new WikidataSource({ client: fakeWikidataClient(world), config: fakeConfig }),
    commonsFactory: fakeCommons,
  });
  return { ...ctx, sync, world, dataDir, seedDir, cleanup: () => { ctx.db.close(); fs.rmSync(dataDir, { recursive: true, force: true }); } };
}

test('seed offline é aplicado só quando não há jogadores do Wikidata', async () => {
  const t = await setup();
  assert.deepEqual(t.sync.applySeedsIfEmpty(), []); // sem arquivo de seed
  const snap = await new WikidataSource({ client: fakeWikidataClient(makeWorld()), config: fakeConfig }).fetchSnapshot('football');
  writeSnapshotFile(path.join(t.seedDir, 'football.wikidata.json'), snap);
  assert.deepEqual(readSnapshotFile(path.join(t.seedDir, 'football.wikidata.json')).players, snap.players, 'formato de arquivo ida e volta');
  const applied = t.sync.applySeedsIfEmpty();
  assert.equal(applied.length, 1);
  assert.equal(applied[0].inserted, 3);
  assert.equal(t.repos.sync.get(applied[0].syncRunId).trigger, 'seed');
  assert.deepEqual(t.sync.applySeedsIfEmpty(), [], 'não reaplica');
  t.cleanup();
});

test('run(): Wikidata + fotos, snapshot salvo, uma atualização por vez', async () => {
  const t = await setup();
  const pending = t.sync.run({ sport: 'football' });
  await assert.rejects(t.sync.run({ sport: 'football' }), (e) => e.status === 409);
  const out = await pending;
  assert.equal(out.data.stats.inserted, 3);
  assert.ok(fs.existsSync(out.data.snapshot_file));
  assert.equal(out.images.stats.downloaded, 1);
  const st = t.sync.status();
  assert.equal(st.running, null);
  assert.equal(st.sports.football.players, 3);
  assert.equal(st.sports.football.images.with_image, 1);
  assert.ok(st.sports.football.last_data_sync.finished_at);
  t.cleanup();
});

test('falha na fonte registra execução com erro e não altera dados', async () => {
  const t = await setup();
  t.sync.wikidataFactory = () => ({ fetchSnapshot: async () => { throw new Error('sem conexão'); } });
  await assert.rejects(t.sync.run({ sport: 'football' }), /sem conexão/);
  const [run] = t.repos.sync.list();
  assert.equal(run.status, 'failed');
  assert.equal(run.error, 'sem conexão');
  assert.equal(t.repos.players.count('football'), 0);
  t.cleanup();
});

test('atualização automática: configuração validada e execução quando vencida', async () => {
  const t = await setup();
  assert.equal(t.sync.getAuto().enabled, false);
  assert.deepEqual(t.sync.dueSports(), []);
  assert.throws(() => t.sync.setAuto({ interval_hours: 1 }), /6 e 720/);
  t.sync.setAuto({ enabled: true, interval_hours: 24, sports: ['football'], images: false });
  assert.deepEqual(t.sync.dueSports(), ['football']);
  const done = await t.sync.tick();
  assert.deepEqual(done, [{ sport: 'football', ok: true }]);
  assert.equal(t.repos.sync.lastSuccess('wikidata', 'football').trigger, 'auto');
  assert.deepEqual(t.sync.dueSports(), [], 'acabou de atualizar');
  assert.deepEqual(t.sync.dueSports(Date.now() + 25 * 3600e3), ['football']);
  t.cleanup();
});

async function withServer(t, fn) {
  const server = createServer({ db: t.db, repos: t.repos, sync: t.sync });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  try {
    await fn(`http://127.0.0.1:${server.address().port}`);
  } finally {
    server.close();
  }
}

test('API: jogadores, foto com crédito e rotas de administração', async () => {
  const t = await setup();
  await t.sync.run({ sport: 'football' });
  await withServer(t, async (base) => {
    const list = await (await fetch(`${base}/api/football/players?q=Atacante`)).json();
    assert.equal(list.players.length, 1);
    const detail = await (await fetch(`${base}/api/players/${list.players[0].id}`)).json();
    assert.equal(detail.source.id, 'wikidata');
    assert.equal(detail.image.license, 'CC0');
    assert.equal(detail.image.author, 'Autor Teste');
    const img = await fetch(`${base}${detail.image.url}`);
    assert.equal(img.status, 200);
    assert.equal(img.headers.get('content-type'), 'image/jpeg');
    assert.equal((await img.arrayBuffer()).byteLength, 4);
    assert.equal((await fetch(`${base}/api/images/99999`)).status, 404);
    assert.equal((await fetch(`${base}/api/players/nao-existe`)).status, 404);

    const runs = await (await fetch(`${base}/api/admin/sync/runs`)).json();
    assert.ok(runs.length >= 2);
    const changes = await (await fetch(`${base}/api/admin/sync/runs/${runs.find((r) => r.source_id === 'wikidata').id}/changes`)).json();
    assert.equal(changes.changes.length, 3);
    const auto = await fetch(`${base}/api/admin/auto-update`, { method: 'PUT', body: JSON.stringify({ enabled: true, interval_hours: 12 }) });
    assert.equal((await auto.json()).interval_hours, 12);
    const badAuto = await fetch(`${base}/api/admin/auto-update`, { method: 'PUT', body: JSON.stringify({ interval_hours: 0 }) });
    assert.equal(badAuto.status, 400);
    const imp = await fetch(`${base}/api/admin/import/players`, {
      method: 'POST',
      body: JSON.stringify({ sport: 'basketball', content: 'external_id,full_name,primary_position\nb1,Teste Basquete,PG\n', source: { id: 'user_api_teste', name: 'Teste API', license: 'dados de teste' } }),
    });
    assert.equal(imp.status, 200);
    assert.equal((await imp.json()).stats.inserted, 1);
    const badImp = await fetch(`${base}/api/admin/import/players`, { method: 'POST', body: JSON.stringify({ sport: 'basketball', content: 'external_id,full_name\nx1,\n', source: { id: 'user_api_teste', name: 'x', license: 'dados de teste' } }) });
    assert.equal(badImp.status, 400);
    assert.ok((await badImp.json()).details.length);
    const started = await fetch(`${base}/api/admin/sync`, { method: 'POST', body: JSON.stringify({ sport: 'football', images: false }) });
    assert.equal(started.status, 202);
    while (t.sync.current) await new Promise((r) => setTimeout(r, 10));
    assert.equal((await fetch(`${base}/api/football/players`, { method: 'POST' })).status, 405);
  });
  t.cleanup();
});

test('administração só aceita conexões locais', () => {
  assert.equal(isLocalRequest({ socket: { remoteAddress: '127.0.0.1' } }), true);
  assert.equal(isLocalRequest({ socket: { remoteAddress: '::ffff:127.0.0.1' } }), true);
  assert.equal(isLocalRequest({ socket: { remoteAddress: '192.168.0.20' } }), false);
  assert.equal(isLocalRequest({ socket: { remoteAddress: '::ffff:10.0.0.5' } }), false);
});
