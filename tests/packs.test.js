// Fase 5: pacotes no servidor. Jogadores aqui são de demonstração (fonte 'demo').
import test from 'node:test';
import assert from 'node:assert/strict';
import { memoryDb, demoPlayer, demoCard } from './helpers.js';
import { packCatalog, drawPack, rngFrom, packService, syncPackDefinitions, cardCount, sellValue, poolsOf } from '../server/packs/engine.js';
import { createServer } from '../server/index.js';
import { levelCurve } from '../server/game/progress.js';

const TIERS = [['bk_t01_ouro', 75], ['bk_t02_esmeralda', 81], ['bk_t03_safira', 85], ['bk_t04_rubi', 88], ['bk_t05_ametista', 90], ['bk_t06_diamante', 91],
  ['bk_t07_diamante_rosa', 92], ['bk_t08_nebulosa', 93], ['bk_t09_antimateria', 94], ['bk_t10_pixel', 95], ['bk_t11_magma', 96]];

/** Banco em memória com N cartas de demonstração em cada tier do basquete (até o Magma). */
async function bkWorld(perTier = 8) {
  const ctx = await memoryDb();
  let n = 0;
  for (const [rarity, ovr] of TIERS) {
    for (let i = 0; i < perTier; i++) {
      const p = demoPlayer(ctx.repos, 'basketball', ++n);
      demoCard(ctx.repos, 'basketball', p, { rarity_id: rarity, overall: ovr });
    }
  }
  syncPackDefinitions(ctx.db);
  return { ...ctx, packs: packService(ctx.db, ctx.repos) };
}

/** Grupos sintéticos grandes: pools[slot][opção] = 60 ids próprios. */
const synthPools = (pack) => pack.slots.map((s, si) => s.options.map((o, oi) => Array.from({ length: 60 }, (_, k) => `s${si}o${oi}c${k}`)));

test('catálogo: 11 pacotes de futebol, 13 de basquete, chances somando 100% em cada slot', () => {
  const cat = packCatalog();
  assert.equal(cat.football.length, 11);
  assert.equal(cat.basketball.length, 13);
  for (const p of [...cat.football, ...cat.basketball]) {
    for (const s of p.slots) assert.ok(Math.abs(s.options.reduce((a, o) => a + o.weight, 0) - 100) < 1e-9, p.id);
    assert.ok(Number.isInteger(p.price) && p.price >= 0, p.id);
  }
  // um pacote grátis por esporte, e é o mais fraco da loja (Bronze / Básico)
  assert.deepEqual(cat.football.filter((p) => !p.price).map((p) => p.id), ['fb_bronze']);
  assert.deepEqual(cat.basketball.filter((p) => !p.price).map((p) => p.id), ['bk_basico']);
});

test('pacote liberado por nível: loja mostra o cadeado, comprar exige o nível, prêmio abre sempre', async () => {
  const { db, repos, packs } = await bkWorld(6);
  const u = repos.users.create({ username: 'niv', pin: '1234', startingCoins: 100000 });
  const lockedNow = () => packs.shop('basketball', u.id).find((p) => p.id === 'bk_veterano');
  assert.deepEqual([lockedNow().min_level, lockedNow().locked], [15, true]);
  assert.equal(packs.shop('basketball').find((p) => p.id === 'bk_veterano').locked, false, 'sem jogador não diz que está travado');
  assert.throws(() => packs.open(u.id, 'basketball', 'bk_veterano', { seed: 'a' }), /liberado no nível 15/);
  assert.equal(repos.users.progress(u.id, 'basketball').coins, 100000, 'recusado não cobra');
  // pacote ganho de prêmio (free) abre mesmo antes do nível
  assert.equal(packs.open(u.id, 'basketball', 'bk_veterano', { seed: 'b', free: true }).items.length, 4);
  // XP suficiente para o nível 15 (pela mesma curva do Progresso) libera a compra
  const curve = levelCurve();
  let xp = 0; for (let L = 1; L < 15; L++) xp += curve.need(L);
  assert.equal(curve.levelOf(xp).level, 15);
  db.run('UPDATE user_progress SET xp = ? WHERE user_id = ? AND sport = ?', [xp, u.id, 'basketball']);
  assert.equal(lockedNow().locked, false);
  // aviso: liberado e ainda não visto na loja; abrir a loja marca como visto
  assert.deepEqual(packs.levelPacksUnseen(u.id, 'basketball').map((p) => p.id), ['bk_veterano']);
  packs.shop('basketball', u.id);
  assert.equal(packs.levelPacksUnseen(u.id, 'basketball').length, 1, 'só olhar sem markSeen não apaga o aviso');
  packs.shop('basketball', u.id, { markSeen: true });
  assert.deepEqual(packs.levelPacksUnseen(u.id, 'basketball'), []);
  const o = packs.open(u.id, 'basketball', 'bk_veterano', { seed: 'c' });
  assert.equal(o.items.length, 4);
  assert.equal(repos.users.progress(u.id, 'basketball').coins, 100000 - 16000);
  // o nível do futebol é outro: lá continua travado
  assert.equal(packs.shop('football', u.id).find((p) => p.id === 'fb_veterano').locked, true);
  db.close();
});

test('pacote grátis: abre sem moedas quantas vezes quiser; só a carta repetida pode ser vendida', async () => {
  const { db, repos, packs } = await bkWorld(4);
  const u = repos.users.create({ username: 'gil', pin: '1234', startingCoins: 0 });
  for (let i = 0; i < 6; i++) {
    const o = packs.open(u.id, 'basketball', 'bk_basico', { seed: `g${i}` });
    assert.equal(o.coins, 0);
    assert.equal(o.free_pack, true);
  }
  assert.equal(db.get('SELECT COUNT(*) AS n FROM user_cards WHERE user_id = ?', [u.id]).n, 30);
  // exclusivas de outros pacotes (Ametista para cima) nunca saem no grátis
  const tiers = db.all(`SELECT DISTINCT c.rarity_id AS r FROM user_cards uc JOIN cards c ON c.id = uc.card_id WHERE uc.user_id = ?`, [u.id]).map((x) => x.r);
  for (const t of tiers) assert.ok(['bk_t01_ouro', 'bk_t02_esmeralda', 'bk_t03_safira', 'bk_t04_rubi'].includes(t), t);
  // carta única: não vende; repetida: vende e a última cópia fica
  const col = packs.collection(u.id, 'basketball');
  const dup = col.rows.find((r) => r.copies > 1);
  const ids = dup.user_card_ids;
  const card = db.get('SELECT overall, kind FROM cards WHERE id = ?', [dup.card_id]);
  // cópia de pacote grátis vende por uma fração (o infinito não vira fonte de moedas) e a tela recebe o total real
  const mult = packCatalog().economy.free_pack_sell_multiplier;
  const each = Math.max(1, Math.round(sellValue(card) * mult));
  assert.ok(each < sellValue(card));
  assert.equal(dup.dup_sell_total, each * (ids.length - 1));
  assert.equal(packs.quickSell(u.id, ids.slice(1)).coins_earned, each * (ids.length - 1));
  assert.throws(() => packs.quickSell(u.id, [ids[0]]), /repetida/);
  assert.equal(db.get('SELECT COUNT(*) AS n FROM user_cards WHERE user_id = ? AND card_id = ?', [u.id, dup.card_id]).n, 1);
  db.close();
});

test('10.000 aberturas de cada pacote ficam a ±2 pontos percentuais das chances declaradas', () => {
  const cat = packCatalog();
  for (const p of [...cat.football, ...cat.basketball]) {
    const pools = synthPools(p);
    const rng = rngFrom(`estatistica-${p.id}`);
    const hits = p.slots.map((s) => s.options.map(() => 0));
    const N = 10000;
    for (let i = 0; i < N; i++) for (const d of drawPack(p, pools, rng)) hits[d.slot][d.option]++;
    p.slots.forEach((s, si) => s.options.forEach((o, oi) => {
      const got = (hits[si][oi] / (N * s.count)) * 100;
      assert.ok(Math.abs(got - o.weight) <= 2, `${p.id} slot ${si} ${o.label}: declarado ${o.weight}%, saiu ${got.toFixed(2)}%`);
    }));
  }
});

test('garantias respeitadas em 100% das aberturas (com as cartas de verdade do grupo)', async () => {
  const { db } = await bkWorld();
  const rarityOf = new Map(db.all('SELECT id, rarity_id FROM cards').map((r) => [r.id, r.rarity_id]));
  for (const p of packCatalog().basketball) {
    const gi = p.slots.findIndex((s) => s.guarantee);
    if (gi < 0) continue;
    const allowed = new Set(p.slots[gi].options.flatMap((o) => o.rarities));
    const pools = poolsOf(db, 'basketball', p);
    const rng = rngFrom(`garantia-${p.id}`);
    for (let i = 0; i < 2000; i++) {
      const drawn = drawPack(p, pools, rng);
      assert.equal(drawn.length, cardCount(p));
      assert.equal(new Set(drawn.map((d) => d.card_id)).size, drawn.length, 'sem repetida no mesmo pacote');
      assert.ok(drawn.filter((d) => d.slot === gi).every((d) => allowed.has(rarityOf.get(d.card_id))), `${p.id}: garantia quebrada`);
    }
  }
  db.close();
});

test('mesma semente = mesmo sorteio (dá para rever e auditar)', () => {
  const p = packCatalog().football[3];
  const pools = synthPools(p);
  assert.deepEqual(drawPack(p, pools, rngFrom('abc')), drawPack(p, pools, rngFrom('abc')));
  assert.notDeepEqual(drawPack(p, pools, rngFrom('abc')), drawPack(p, pools, rngFrom('abd')));
});

test('abertura é atômica: moedas + cartas + histórico, ou nada', async () => {
  const { db, repos, packs } = await bkWorld();
  const u = repos.users.create({ username: 'ana', pin: '1234', startingCoins: 10000 });
  const o = packs.open(u.id, 'basketball', 'bk_rubi', { seed: 's1' });
  assert.equal(o.coins, 2000);
  assert.equal(o.items.length, 5);
  assert.equal(db.get('SELECT COUNT(*) AS n FROM user_cards WHERE user_id = ?', [u.id]).n, 5);
  assert.equal(db.get('SELECT COUNT(*) AS n FROM pack_openings WHERE user_id = ?', [u.id]).n, 1);
  assert.equal(repos.users.stats(u.id, 'basketball').packs_opened, 1);

  // sem moedas: nada muda
  assert.throws(() => packs.open(u.id, 'basketball', 'bk_rubi'), /insuficientes/);
  // falha no meio (3ª carta): moedas, coleção e histórico voltam ao que eram
  const grant = repos.collection.grant;
  let calls = 0;
  repos.collection.grant = (...a) => { if (++calls === 3) throw new Error('falha simulada'); return grant.apply(repos.collection, a); };
  assert.throws(() => packs.open(u.id, 'basketball', 'bk_basico'), /falha simulada/);
  repos.collection.grant = grant;
  assert.equal(repos.users.progress(u.id, 'basketball').coins, 2000);
  assert.equal(db.get('SELECT COUNT(*) AS n FROM user_cards WHERE user_id = ?', [u.id]).n, 5);
  assert.equal(db.get('SELECT COUNT(*) AS n FROM pack_openings WHERE user_id = ?', [u.id]).n, 1);
  db.close();
});

test('duplicadas marcadas, venda rápida e carta continua descoberta', async () => {
  const { db, repos, packs } = await bkWorld(1); // 1 carta por tier: o Magma repete
  const u = repos.users.create({ username: 'bia', pin: '1234', startingCoins: 500000 });
  const a = packs.open(u.id, 'basketball', 'bk_magma', { seed: 'x' });
  let b, k = 0;
  do { b = packs.open(u.id, 'basketball', 'bk_magma', { seed: `y${k++}` }); } while (b.items[0].card_id !== a.items[0].card_id);
  assert.equal(a.items[0].duplicate, false);
  assert.equal(b.items[0].duplicate, true);
  const before = repos.users.progress(u.id, 'basketball').coins;
  const card = db.get('SELECT overall, kind FROM cards WHERE id = ?', [b.items[0].card_id]);
  const sold = packs.quickSell(u.id, [b.items[0].user_card_id]);
  assert.equal(sold.coins_earned, sellValue(card));
  assert.equal(sold.coins, before + sellValue(card));
  assert.throws(() => packs.quickSell(u.id, [b.items[0].user_card_id]), /não encontrada/);
  assert.ok(repos.collection.completion(u.id, 'basketball').discovered >= 1);
  db.close();
});

test('pacote de escolha: cartas só entram depois do pick, e só uma vez', async () => {
  const { db, repos, packs } = await bkWorld();
  const u = repos.users.create({ username: 'caio', pin: '1234', startingCoins: 20000 });
  const o = packs.open(u.id, 'basketball', 'bk_escolha', { seed: 'p' });
  assert.equal(o.items.length, 3);
  assert.equal(db.get('SELECT COUNT(*) AS n FROM user_cards WHERE user_id = ?', [u.id]).n, 0);
  assert.throws(() => packs.pick(u.id, o.id, 'nao-existe'), /não é uma das opções/);
  const r = packs.pick(u.id, o.id, o.items[1].card_id);
  assert.equal(r.picked, o.items[1].card_id);
  assert.equal(db.get('SELECT COUNT(*) AS n FROM user_cards WHERE user_id = ?', [u.id]).n, 1);
  assert.throws(() => packs.pick(u.id, o.id, o.items[0].card_id), /já foi feita/);
  db.close();
});

test('recompensa diária: uma vez por dia, por esporte', async () => {
  const { db, repos, packs } = await bkWorld(1);
  const u = repos.users.create({ username: 'duda', pin: '1234' });
  assert.equal(packs.dailyAvailable(u.id, 'basketball'), true);
  const d = packs.daily(u.id, 'basketball');
  assert.equal(d.coins, packCatalog().economy.daily_coins);
  assert.throws(() => packs.daily(u.id, 'basketball'), /já recebida/);
  assert.equal(packs.dailyAvailable(u.id, 'football'), true);
  db.close();
});

test('Coleção 2.0: favorito só em carta que tem, lista de desejos com aviso na abertura, marcas por esporte', async () => {
  const ctx = await bkWorld();
  const server = createServer(ctx);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const j = async (path, opts = {}) => { const r = await fetch(base + path, { ...opts, body: opts.body ? JSON.stringify(opts.body) : undefined }); return { status: r.status, body: await r.json() }; };
  try {
    const created = await j('/api/profiles', { method: 'POST', body: { username: 'fav', pin: '4321' } });
    const H = { Authorization: `Bearer ${created.body.token}` };
    assert.equal((await j('/api/basketball/marks', { method: 'POST', body: { card_id: 'x', kind: 'fav' } })).status, 401, 'pede perfil');
    const missing = (await j('/api/basketball/collection/missing?limit=3', { headers: H })).body.cards;
    // favorito exige ter a carta; desejo não
    assert.equal((await j('/api/basketball/marks', { method: 'POST', headers: H, body: { card_id: missing[0].id, kind: 'fav' } })).status, 409);
    assert.equal((await j('/api/basketball/marks', { method: 'POST', headers: H, body: { card_id: missing[0].id, kind: 'wish' } })).status, 200);
    assert.equal((await j('/api/basketball/marks', { method: 'POST', headers: H, body: { card_id: missing[0].id, kind: 'zzz' } })).status, 400);
    assert.equal((await j('/api/basketball/marks', { method: 'POST', headers: H, body: { card_id: 'nao-existe', kind: 'wish' } })).status, 404);
    const fbCard = ctx.db.get("SELECT id FROM cards WHERE sport = 'football' LIMIT 1");
    if (fbCard) assert.equal((await j('/api/basketball/marks', { method: 'POST', headers: H, body: { card_id: fbCard.id, kind: 'wish' } })).status, 400, 'carta de outro esporte');

    const open = await j('/api/basketball/packs/bk_safira/open', { method: 'POST', headers: H });
    const got = open.body.items[0].card_id;
    assert.equal((await j('/api/basketball/marks', { method: 'POST', headers: H, body: { card_id: got, kind: 'fav' } })).status, 200);
    assert.equal((await j('/api/basketball/marks', { method: 'POST', headers: H, body: { card_id: got, kind: 'wish' } })).status, 200);
    const m = (await j('/api/basketball/marks?views=1', { headers: H })).body;
    assert.deepEqual(m.fav, [got]);
    assert.ok(m.wish.includes(missing[0].id) && m.wish.includes(got));
    assert.ok(m.cards[got].overall && m.owned.includes(got) && !m.owned.includes(missing[0].id));
    // a mesma abertura, vista de novo, marca a carta desejada
    const again = await j(`/api/openings/${open.body.id}`, { headers: H });
    assert.equal(again.body.items.find((i) => i.card_id === got).wished, true);
    assert.ok(again.body.items.filter((i) => i.card_id !== got).every((i) => !i.wished));
    // desmarcar
    assert.equal((await j('/api/basketball/marks', { method: 'POST', headers: H, body: { card_id: got, kind: 'fav', on: false } })).status, 200);
    assert.deepEqual((await j('/api/basketball/marks', { headers: H })).body.fav, []);
  } finally { server.close(); }
});

test('HTTP: perfil → loja → abrir → coleção → histórico → vender', async () => {
  const ctx = await bkWorld();
  const server = createServer(ctx);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const j = async (path, opts = {}) => { const r = await fetch(base + path, opts); return { status: r.status, body: await r.json() }; };
  try {
    const shop = await j('/api/basketball/packs');
    assert.equal(shop.status, 200);
    assert.equal(shop.body.length, 13);
    assert.ok(shop.body[0].slots[0].options[0].percent > 0);
    assert.equal((await j('/api/basketball/packs/bk_basico/open', { method: 'POST' })).status, 401);

    const created = await j('/api/profiles', { method: 'POST', body: JSON.stringify({ username: 'eva', display_name: 'Eva', pin: '4321' }) });
    assert.equal(created.status, 201);
    const H = { Authorization: `Bearer ${created.body.token}` };
    const me = await j('/api/me', { headers: H });
    assert.equal(me.body.progress.basketball.coins, packCatalog().economy.starting_coins);

    const open = await j('/api/basketball/packs/bk_safira/open', { method: 'POST', headers: H });
    assert.equal(open.status, 200);
    assert.equal(open.body.items.length, 5);
    assert.ok(open.body.items.every((i) => i.card && i.card.overall));

    const col = await j('/api/basketball/collection', { headers: H });
    assert.equal(col.body.cards.reduce((a, c) => a + c.copies, 0), 5);
    assert.ok(col.body.by_rarity.length > 0);
    const missing = await j('/api/basketball/collection/missing?limit=5', { headers: H });
    assert.equal(missing.body.cards.length, 5);

    const hist = await j('/api/basketball/openings', { headers: H });
    assert.equal(hist.body[0].id, open.body.id);
    const again = await j(`/api/openings/${open.body.id}`, { headers: H });
    assert.deepEqual(again.body.items.map((i) => i.card_id), open.body.items.map((i) => i.card_id));

    const only = await j('/api/collection/sell', { method: 'POST', headers: H, body: JSON.stringify({ user_card_ids: [open.body.items[0].user_card_id] }) });
    assert.equal(only.status, 409); // carta única não vende
    // abre o grátis até repetir alguma carta e vende a repetida
    let dup;
    for (let i = 0; i < 40 && !dup; i++) {
      await j('/api/basketball/packs/bk_basico/open', { method: 'POST', headers: H });
      dup = (await j('/api/basketball/collection?dup=1', { headers: H })).body.cards[0];
    }
    const sell = await j('/api/collection/sell', { method: 'POST', headers: H, body: JSON.stringify({ user_card_ids: dup.user_card_ids.slice(1) }) });
    assert.equal(sell.status, 200);
    assert.ok(sell.body.coins_earned > 0);

    // PIN errado 5 vezes trava o login por 30 s
    for (let i = 0; i < 5; i++) assert.equal((await j('/api/login', { method: 'POST', body: JSON.stringify({ username: 'eva', pin: '0000' }) })).status, 401);
    assert.equal((await j('/api/login', { method: 'POST', body: JSON.stringify({ username: 'eva', pin: '4321' }) })).status, 429);
  } finally {
    server.close();
    ctx.db.close();
  }
});

test('só jogadores com arte importada: com artes suficientes, pacotes e Draft usam só eles', async () => {
  const { db, packs } = await bkWorld(4); // 44 cartas, 44 jogadores
  const { ART_ONLY_MIN_PLAYERS, artOnlyStatus } = await import('../server/images/cardart.js');
  const players = db.all("SELECT DISTINCT player_id AS p FROM cards WHERE sport = 'basketball' ORDER BY player_id").map((r) => r.p);
  const pool = () => poolsOf(db, 'basketball', packCatalog().basketball[0]).flat(2);
  const art = (ids) => ids.forEach((p, i) => db.run(`INSERT INTO card_art (sport, player_id, local_path, original_name, sha256, source_label, match_method)
    VALUES ('basketball', ?, 'x', 'x.png', ?, 'teste', 'nome')`, [p, `h${p}${i}`]));
  const all = pool().length;
  // poucas artes: regra desligada, nada some
  art(players.slice(0, 5));
  assert.equal(artOnlyStatus(db, 'basketball').active, false);
  assert.equal(pool().length, all);
  // artes suficientes: só os jogadores com arte
  art(players.slice(5, ART_ONLY_MIN_PLAYERS));
  assert.equal(artOnlyStatus(db, 'basketball').active, true);
  const withArt = new Set(players.slice(0, ART_ONLY_MIN_PLAYERS));
  const ids = pool();
  assert.ok(ids.length > 0 && ids.length < all);
  for (const id of ids) assert.ok(withArt.has(db.get('SELECT player_id FROM cards WHERE id = ?', [id]).player_id));
  // arte com overall no nome: só a versão com esse overall sai (±2)
  const p0 = db.get('SELECT player_id FROM cards WHERE id = ?', [ids[0]]).player_id; // um jogador que está neste pacote
  const ovr0 = db.get('SELECT overall FROM cards WHERE player_id = ?', [p0]).overall;
  db.run('UPDATE card_art SET ovr_hint = ? WHERE player_id = ?', [ovr0 + 10, p0]);
  assert.ok(!pool().some((id) => db.get('SELECT player_id FROM cards WHERE id = ?', [id]).player_id === p0), 'versão com outro overall não sai');
  db.run('UPDATE card_art SET ovr_hint = ? WHERE player_id = ?', [ovr0 + 1, p0]);
  assert.equal(pool().length, ids.length, 'overall batendo (±2) volta a sair');
  void packs;
  db.close();
});

test('venda: cópia de pacote pago vale o preço cheio e é a que sai primeiro; a de pacote grátis fica', async () => {
  const { db, repos, packs } = await bkWorld(4);
  const u = repos.users.create({ username: 'mix', pin: '1234', startingCoins: 100000 });
  const free = packs.open(u.id, 'basketball', 'bk_basico', { seed: 'mx-free' });
  const cardId = free.items[0].card_id;
  // mesma carta por um pacote pago (simulado: abertura paga gravada como origem da cópia)
  const paid = packs.open(u.id, 'basketball', 'bk_esmeralda', { seed: 'mx-paid' });
  db.run('UPDATE user_cards SET card_id = ? WHERE id = ?', [cardId, paid.items[0].user_card_id]);
  const row = packs.collection(u.id, 'basketball').rows.find((r) => r.card_id === cardId);
  const card = db.get('SELECT overall, kind FROM cards WHERE id = ?', [cardId]);
  assert.ok(row.copies >= 2);
  assert.notEqual(row.user_card_ids[0], paid.items[0].user_card_id, 'a cópia que fica é uma do pacote grátis');
  assert.ok(row.user_card_ids.slice(1).includes(paid.items[0].user_card_id), 'a cópia paga (mais valiosa) vai para a venda');
  const cheap = Math.max(1, Math.round(sellValue(card) * packCatalog().economy.free_pack_sell_multiplier));
  const value = (id) => (db.get('SELECT po.pack_id FROM user_cards uc JOIN pack_openings po ON po.id = uc.via_ref WHERE uc.id = ?', [id]).pack_id === 'bk_basico' ? cheap : sellValue(card));
  const expected = row.user_card_ids.slice(1).reduce((n, id) => n + value(id), 0);
  assert.ok(expected >= sellValue(card));
  assert.equal(row.dup_sell_total, expected);
  assert.equal(packs.quickSell(u.id, row.user_card_ids.slice(1)).coins_earned, expected);
  db.close();
});

test('pacotes por série: categoria das cartas importadas com 5+ jogadores vira pacote; sorteio só dela', async () => {
  const { db, repos, packs } = await bkWorld(2);
  const players = db.all("SELECT DISTINCT player_id AS p FROM cards WHERE sport = 'basketball' ORDER BY player_id").map((r) => r.p);
  const mk = (pid, series, ovr) => demoCard(repos, 'basketball', repos.players.get(pid), { overall: ovr, kind: 'imported', origin: 'community', card_series: series });
  const galaxy = players.slice(0, 6).map((p) => mk(p, 'Galaxy Opal Season 3', 93).id);
  players.slice(6, 10).forEach((p) => mk(p, 'Poucos Jogadores', 80)); // só 4: não vira pacote
  const u = repos.users.create({ username: 'serie', pin: '1234', startingCoins: 100000 });
  const shop = packs.shop('basketball', u.id);
  const sp = shop.filter((p) => p.series);
  assert.deepEqual(sp.map((p) => [p.id, p.name, p.price, p.cards, p.series_players]), [['serie_bk_galaxy_opal_season_3', 'Galaxy Opal Season 3', 40000, 1, 6]]);
  const o = packs.open(u.id, 'basketball', 'serie_bk_galaxy_opal_season_3', { seed: 'gx' });
  assert.equal(o.items.length, 1);
  assert.ok(galaxy.includes(o.items[0].card_id), 'só cartas da série');
  assert.equal(repos.users.progress(u.id, 'basketball').coins, 100000 - 40000);
  assert.equal(db.get("SELECT pack_id FROM pack_openings WHERE id = ?", [o.id]).pack_id, 'serie_bk_galaxy_opal_season_3');
  assert.throws(() => packs.open(u.id, 'basketball', 'serie_bk_poucos_jogadores'), /não encontrado/);
});
