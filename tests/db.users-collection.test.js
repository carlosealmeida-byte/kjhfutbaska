import test from 'node:test';
import assert from 'node:assert/strict';
import { openDatabase } from '../server/db/index.js';
import { memoryDb, tempDbFile, demoPlayer, demoCard } from './helpers.js';

test('usuário: criação, login por PIN e sessão', async () => {
  const { db, repos } = await memoryDb();
  const u = repos.users.create({ username: 'carlos', displayName: 'Carlos', pin: '1234' });
  assert.equal(u.pin_hash, undefined, 'hash do PIN nunca sai do repositório');
  const stored = db.get('SELECT pin_hash FROM users WHERE id = ?', [u.id]).pin_hash;
  assert.ok(stored.startsWith('scrypt$') && !stored.includes('1234'));
  assert.throws(() => repos.users.login('carlos', '0000'), /incorretos/);
  const { token } = repos.users.login('CARLOS', '1234');
  assert.equal(repos.users.userBySession(token).id, u.id);
  assert.ok(repos.users.logout(token));
  assert.equal(repos.users.userBySession(token), null);
  assert.throws(() => repos.users.create({ username: 'Carlos', pin: '9999' }), /UNIQUE/);
  assert.throws(() => repos.users.create({ username: 'x', pin: '9999' }), /3 a 24/);
  assert.throws(() => repos.users.create({ username: 'outro', pin: '12' }), /PIN/);
  db.close();
});

test('carteira única (RC) para os dois esportes, com histórico, e saldo nunca negativo', async () => {
  const { db, repos } = await memoryDb();
  const u = repos.users.create({ username: 'ana', pin: '1234', startingCoins: 100 });
  repos.users.addCoins(u.id, 'football', 50);
  assert.equal(repos.users.progress(u.id, 'football').coins, 150);
  assert.equal(repos.users.progress(u.id, 'basketball').coins, 150, 'o mesmo saldo nos dois esportes');
  repos.users.addCoins(u.id, 'basketball', -30, 'pacote');
  assert.equal(repos.users.progress(u.id, 'football').coins, 120);
  assert.throws(() => repos.users.addCoins(u.id, 'basketball', -121), /insuficientes/);
  assert.throws(() => db.run('UPDATE wallets SET balance = -1 WHERE user_id = ?', [u.id]), /CHECK/);
  const w = repos.users.wallet(u.id);
  assert.equal(w.balance, 120);
  assert.deepEqual(w.history.map((t) => [t.amount, t.balance_after, t.sport, t.kind]),
    [[-30, 120, 'basketball', 'pacote'], [50, 150, 'football', 'jogo'], [100, 100, null, 'inicio']]);
  repos.users.incrementStat(u.id, 'football', 'packs_opened');
  repos.users.incrementStat(u.id, 'football', 'packs_opened', 2);
  assert.deepEqual(repos.users.stats(u.id, 'football'), { packs_opened: 3 });
  assert.deepEqual(repos.users.stats(u.id, 'basketball'), {});
  db.close();
});

test('coleção: cópias, duplicadas, novas e % de conclusão', async () => {
  const { db, repos } = await memoryDb();
  const u = repos.users.create({ username: 'bia', pin: '1234' });
  const p1 = demoPlayer(repos, 'football', 1);
  const p2 = demoPlayer(repos, 'football', 2);
  const c1 = demoCard(repos, 'football', p1);
  demoCard(repos, 'football', p2);
  demoCard(repos, 'football', p2, { rarity_id: 'fb_selecao_rodada', overall: 85 });
  const bkCard = demoCard(repos, 'basketball', demoPlayer(repos, 'basketball'));

  repos.collection.grant(u.id, c1.id, { via: 'pack', ref: 'pack_x' });
  repos.collection.grant(u.id, c1.id, { via: 'pack' });
  repos.collection.grant(u.id, bkCard.id, { via: 'reward' });
  assert.throws(() => repos.collection.grant(u.id, c1.id, {}), /origem/);
  assert.throws(() => repos.collection.grant(u.id, 'nao-existe', { via: 'pack' }), /não encontrada/);

  assert.equal(repos.collection.list(u.id, 'football').length, 2);
  assert.equal(repos.collection.list(u.id, 'basketball').length, 1);
  assert.deepEqual(repos.collection.copies(u.id, 'football'), [{ card_id: c1.id, copies: 2 }]);
  assert.deepEqual(repos.collection.completion(u.id, 'football'), { total: 3, discovered: 1, owned: 1, missing: 2, percent: 33.3 });
  assert.equal(repos.collection.completion(u.id, 'football', { rarityId: 'fb_selecao_rodada' }).percent, 0);
  assert.equal(repos.collection.list(u.id, 'football', { onlyNew: true }).length, 2);
  assert.equal(repos.collection.markSeen(u.id, 'football'), 2);
  assert.equal(repos.collection.list(u.id, 'football', { onlyNew: true }).length, 0);
  assert.equal(repos.collection.list(u.id, 'basketball', { onlyNew: true }).length, 1);
  db.close();
});

test('tudo persiste em disco entre execuções', async () => {
  const { file, cleanup } = tempDbFile();
  try {
    let userId;
    let cardId;
    {
      const { db, repos } = await openDatabase({ file });
      userId = repos.users.create({ username: 'persistente', pin: '1234' }).id;
      cardId = demoCard(repos, 'football', demoPlayer(repos, 'football')).id;
      repos.collection.grant(userId, cardId, { via: 'starter' });
      repos.catalog.updateRarity('fb_ouro', { name: 'Ouro Clássico' });
      db.close();
    }
    {
      const { db, repos, migration } = await openDatabase({ file });
      assert.deepEqual(migration.applied, [], 'não reaplica migrations');
      assert.equal(repos.users.get(userId).username, 'persistente');
      assert.equal(repos.collection.list(userId, 'football')[0].id, cardId);
      assert.equal(repos.catalog.getRarity('fb_ouro').name, 'Ouro Clássico');
      db.close();
    }
  } finally {
    cleanup();
  }
});

test('migração da carteira (020): soma os saldos antigos de futebol e basquete, sem apagar nada', async () => {
  const fs = await import('node:fs');
  const os = await import('node:os');
  const path = await import('node:path');
  const { Database } = await import('../server/db/adapter.js');
  const { migrate } = await import('../server/db/migrate.js');
  const all = path.join(process.cwd(), 'server', 'db', 'migrations');
  const old = fs.mkdtempSync(path.join(os.tmpdir(), 'kjh-mig-'));
  for (const f of fs.readdirSync(all).filter((f) => f < '020')) fs.copyFileSync(path.join(all, f), path.join(old, f));
  const db = await Database.open();
  migrate(db, { dir: old });
  db.run("INSERT INTO users (id, username, display_name, pin_hash) VALUES ('u1', 'velho', 'velho', 'x')");
  db.run("INSERT INTO user_progress (user_id, sport, coins) VALUES ('u1', 'football', 7000), ('u1', 'basketball', 2500)");
  migrate(db, { dir: all });
  assert.equal(db.get("SELECT balance FROM wallets WHERE user_id = 'u1'").balance, 9500);
  assert.deepEqual(db.get("SELECT amount, kind FROM wallet_tx WHERE user_id = 'u1'"), { amount: 9500, kind: 'migracao: futebol + basquete' });
  assert.equal(db.get("SELECT SUM(coins) AS s FROM user_progress WHERE user_id = 'u1'").s, 9500, 'saldos antigos guardados');
  db.close();
  fs.rmSync(old, { recursive: true, force: true });
});
