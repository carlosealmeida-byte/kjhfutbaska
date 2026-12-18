// Fase 9: salas, Draft e Fatal entre amigos, trocas e reconexão. Jogadores daqui são de demonstração.
import test from 'node:test';
import assert from 'node:assert/strict';
import WebSocket from 'ws';
import { memoryDb, demoPlayer, demoCard, footballAttrs, goalkeeperAttrs } from './helpers.js';
import { syncPackDefinitions } from '../server/packs/engine.js';
import { createServer } from '../server/index.js';

const POS = ['GOL', 'ZAG', 'LD', 'LE', 'VOL', 'MC', 'MEI', 'MD', 'ME', 'PD', 'PE', 'SA', 'ATA'];

async function world() {
  const ctx = await memoryDb();
  let n = 0;
  for (const pos of POS) {
    for (let i = 0; i < 12; i++) {
      const ovr = 70 + i * 2;
      const p = demoPlayer(ctx.repos, 'football', ++n, { primary_position: pos });
      demoCard(ctx.repos, 'football', p, { overall: ovr, position: pos, attributes: pos === 'GOL' ? goalkeeperAttrs(ovr) : footballAttrs(ovr) });
    }
  }
  syncPackDefinitions(ctx.db);
  const server = createServer({ db: ctx.db, repos: ctx.repos });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const port = server.address().port;
  const base = `http://127.0.0.1:${port}/api`;
  const call = async (method, url, body, token) => {
    const res = await fetch(base + url, { method, headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
    return { status: res.status, body: await res.json() };
  };
  const ok = async (...a) => {
    const r = await call(...a);
    assert.ok(r.status < 300, `${a[0]} ${a[1]} → ${r.status} ${JSON.stringify(r.body)}`);
    return r.body;
  };
  const players = async (names) => {
    const out = [];
    for (const username of names) {
      const { token, user } = await ok('POST', '/profiles', { username, pin: '1234' });
      out.push({ username, token, id: user.id });
    }
    return out;
  };
  /** Dá cartas de linha (sem goleiro) a um jogador; devolve user_card_ids. */
  const give = (userId, lo, hi) => ctx.db.all("SELECT id FROM cards WHERE position <> 'GOL' AND overall BETWEEN ? AND ? ORDER BY overall DESC, id", [lo, hi])
    .map((r) => ctx.repos.collection.grant(userId, r.id, { via: 'admin' }).id);
  const close = () => new Promise((r) => { server.closeAllConnections?.(); server.close(r); });
  return { ...ctx, server, port, call, ok, players, give, close };
}

/** Cliente WebSocket que guarda as mensagens e permite esperar por uma condição. */
function client(port, token) {
  const ws = new WebSocket(`ws://127.0.0.1:${port}/ws?token=${token}`);
  const msgs = [];
  const waiters = [];
  ws.on('message', (raw) => {
    const m = JSON.parse(String(raw));
    msgs.push(m);
    for (const w of [...waiters]) if (w.pred(m)) { waiters.splice(waiters.indexOf(w), 1); w.resolve(m); }
  });
  const wait = (pred, ms = 4000) => new Promise((resolve, reject) => {
    const hit = msgs.find(pred);
    if (hit) return resolve(hit);
    const t = setTimeout(() => reject(new Error('tempo esgotado esperando mensagem')), ms);
    waiters.push({ pred, resolve: (m) => { clearTimeout(t); resolve(m); } });
  });
  const opened = new Promise((r, j) => { ws.once('open', r); ws.once('error', j); });
  return { ws, msgs, wait, opened, send: (m) => ws.send(JSON.stringify(m)),
    close: () => new Promise((r) => { if (ws.readyState === ws.CLOSED) return r(); ws.once('close', r); ws.close(); }) };
}
const lastRoom = (c) => [...c.msgs].reverse().find((m) => m.type === 'room')?.room;

/** Monta um draft inteiro pela API: formação → capitão → cada posição. */
async function buildDraft(ok, token, draftId) {
  let d = await ok('GET', `/drafts/${draftId}`, null, token);
  if (d.step === 'formation') d = await ok('POST', `/drafts/${draftId}/formation`, { formation: d.formation_options[0].id }, token);
  d = await ok('POST', `/drafts/${draftId}/captain`, { card_id: d.captain_options[0] }, token);
  for (let i = 0; i < d.slots.length; i++) {
    if (d.slots[i]) continue;
    d = await ok('POST', `/drafts/${draftId}/options`, { slot: `s${i}` }, token);
    d = await ok('POST', `/drafts/${draftId}/pick`, { slot: `s${i}`, card_id: d.options[`s${i}`][0] }, token);
  }
  return ok('POST', `/drafts/${draftId}/finish`, {}, token);
}

test('salas: código, limite, prontidão, só o dono começa', async () => {
  const w = await world();
  try {
    const [a, b, c] = await w.players(['ana', 'bia', 'caio']);
    assert.equal((await w.call('POST', '/football/rooms', { mode: 'xadrez' }, a.token)).status, 400);
    const room = await w.ok('POST', '/football/rooms', { mode: 'draft', max_players: 2 }, a.token);
    assert.match(room.code, /^[A-Z2-9]{5}$/);
    assert.equal(room.max_players, 2);
    assert.equal((await w.call('POST', '/rooms/join', { code: 'ZZZZZ' }, b.token)).status, 404);
    await w.ok('POST', '/rooms/join', { code: room.code.toLowerCase() }, b.token);
    assert.equal((await w.call('POST', '/rooms/join', { code: room.code }, c.token)).status, 409, 'sala cheia');
    assert.equal((await w.call('GET', `/rooms/${room.id}`, null, c.token)).status, 404, 'quem não está na sala não vê');
    assert.equal((await w.call('POST', `/rooms/${room.id}/start`, {}, a.token)).status, 409, 'ninguém pronto');
    await w.ok('POST', `/rooms/${room.id}/ready`, {}, a.token);
    await w.ok('POST', `/rooms/${room.id}/ready`, {}, b.token);
    assert.equal((await w.call('POST', `/rooms/${room.id}/start`, {}, b.token)).status, 403, 'só o dono');
    // dono sai: a outra pessoa vira dona
    await w.ok('POST', `/rooms/${room.id}/leave`, {}, a.token);
    const r2 = await w.ok('GET', `/rooms/${room.id}`, null, b.token);
    assert.equal(r2.host_user_id, b.id);
    assert.equal(r2.members.length, 1);
  } finally { await w.close(); }
});

test('4 clientes ao mesmo tempo: criar sala, entrar, pronto, draft com a mesma semente, ranking e prêmio', async () => {
  const w = await world();
  const cs = [];
  try {
    const ps = await w.players(['jog1', 'jog2', 'jog3', 'jog4']);
    const room = await w.ok('POST', '/football/rooms', { mode: 'draft', max_players: 4 }, ps[0].token);
    await Promise.all(ps.slice(1).map((p) => w.ok('POST', '/rooms/join', { code: room.code }, p.token)));
    for (const p of ps) cs.push(client(w.port, p.token));
    await Promise.all(cs.map((c) => c.opened));
    for (const c of cs) c.send({ type: 'watch', room_id: room.id });
    await Promise.all(cs.map((c) => c.wait((m) => m.type === 'room' && m.room.members.length === 4 && m.room.members.every((x) => x.connected))));
    await Promise.all(ps.map((p) => w.ok('POST', `/rooms/${room.id}/ready`, {}, p.token)));
    const coins0 = await Promise.all(ps.map(async (p) => (await w.ok('GET', '/me', null, p.token)).progress.football.coins));
    const started = await w.ok('POST', `/rooms/${room.id}/start`, {}, ps[0].token);
    assert.equal(started.status, 'playing');
    // todo mundo recebe o início pelo WebSocket, cada um com o seu draft
    const views = await Promise.all(cs.map((c) => c.wait((m) => m.type === 'room' && m.room.status === 'playing')));
    const draftIds = views.map((v) => v.room.draft.my_draft_id);
    assert.equal(new Set(draftIds).size, 4);
    // mesma semente: as mesmas opções de formação para todos, e o draft de sala é grátis
    const ds = await Promise.all(ps.map((p, i) => w.ok('GET', `/drafts/${draftIds[i]}`, null, p.token)));
    assert.equal(new Set(ds.map((d) => d.seed)).size, 1);
    assert.deepEqual(ds[1].formation_options, ds[0].formation_options);
    assert.ok(ds.every((d) => d.mode === 'room'));
    assert.equal((await w.call('GET', `/drafts/${draftIds[1]}`, null, ps[0].token)).status, 404, 'draft de outra pessoa');
    await Promise.all(ps.map((p, i) => buildDraft(w.ok, p.token, draftIds[i])));
    const finals = await Promise.all(cs.map((c) => c.wait((m) => m.type === 'room' && m.room.status === 'finished')));
    const ranking = finals[0].room.draft.ranking;
    assert.equal(ranking.length, 4);
    assert.ok(ranking.every((r, i) => i === 0 || r.points <= ranking[i - 1].points), 'ordenado por pontos');
    assert.ok(finals.every((f) => JSON.stringify(f.room.draft.ranking) === JSON.stringify(ranking)), 'todos veem o mesmo ranking');
    const coins1 = await Promise.all(ps.map(async (p) => (await w.ok('GET', '/me', null, p.token)).progress.football.coins));
    for (const r of ranking) {
      const i = ps.findIndex((p) => p.id === r.user_id);
      assert.equal(coins1[i] - coins0[i], r.coins, 'prêmio pago conforme o ranking (sem cobrar entrada)');
    }
    assert.equal(ranking.find((r) => r.place === 1).coins, 1500);
  } finally { await Promise.all(cs.map((c) => c.close())); await w.close(); }
});

test('prazo do draft de sala: quem terminou encerra depois do prazo; quem sumiu fica sem colocação', async () => {
  const w = await world();
  const cs = [];
  try {
    const ps = await w.players(['jog1', 'jog2', 'jog3']);
    const room = await w.ok('POST', '/football/rooms', { mode: 'draft', max_players: 3 }, ps[0].token);
    for (const p of ps.slice(1)) await w.ok('POST', '/rooms/join', { code: room.code }, p.token);
    for (const p of ps) cs.push(client(w.port, p.token));
    await Promise.all(cs.map((c) => c.opened));
    for (const c of cs) c.send({ type: 'watch', room_id: room.id });
    await Promise.all(cs.map((c) => c.wait((m) => m.type === 'room' && m.room.members.every((x) => x.connected))));
    for (const p of ps) await w.ok('POST', `/rooms/${room.id}/ready`, {}, p.token);
    const started = await w.ok('POST', `/rooms/${room.id}/start`, {}, ps[0].token);
    const deadline = Date.parse(started.draft.deadline_at);
    assert.ok(Math.abs(deadline - Date.now() - 15 * 60e3) < 60e3, 'prazo de 15 minutos');
    const ids = await Promise.all(ps.map(async (p) => (await w.ok('GET', `/rooms/${room.id}`, null, p.token)).draft.my_draft_id));
    // só a jog1 e a jog2 terminam; a jog3 continua conectada montando
    await buildDraft(w.ok, ps[0].token, ids[0]);
    await buildDraft(w.ok, ps[1].token, ids[1]);
    const early = await w.call('POST', `/rooms/${room.id}/close`, {}, ps[0].token);
    assert.equal(early.status, 409, 'antes do prazo, com quem falta conectado, não encerra');
    assert.match(early.body.error, /prazo/);
    assert.equal((await w.call('POST', `/rooms/${room.id}/close`, {}, ps[2].token)).status, 409, 'quem não terminou não encerra');
    // o prazo passa (início da sala 16 minutos atrás)
    const st = JSON.parse(w.db.get('SELECT state_json FROM rooms WHERE id = ?', [room.id]).state_json);
    st.started_at = new Date(Date.now() - 16 * 60e3).toISOString();
    w.db.run('UPDATE rooms SET state_json = ? WHERE id = ?', [JSON.stringify(st), room.id]);
    const closed = await w.ok('POST', `/rooms/${room.id}/close`, {}, ps[1].token);
    assert.equal(closed.status, 'finished');
    assert.deepEqual(closed.draft.closed_by.reason, 'prazo');
    const rk = closed.draft.ranking;
    assert.equal(rk.filter((r) => r.points != null).length, 2);
    const late = rk.find((r) => r.user_id === ps[2].id);
    assert.equal(late.points, null);
    assert.equal(late.coins, 0);
    assert.equal(w.db.get('SELECT status FROM drafts WHERE id = ?', [ids[2]]).status, 'abandoned');
    // todo mundo recebe o fim pelo WebSocket
    await Promise.all(cs.map((c) => c.wait((m) => m.type === 'room' && m.room.status === 'finished')));
    assert.equal((await w.call('POST', `/rooms/${room.id}/close`, {}, ps[0].token)).status, 409, 'não encerra duas vezes');
  } finally { await Promise.all(cs.map((c) => c.close())); await w.close(); }
});

test('prazo do draft de sala: antes do prazo, encerra se quem falta caiu há mais que o tempo de W.O.', async () => {
  const w = await world();
  const cs = [];
  try {
    const ps = await w.players(['ana', 'bia']);
    const room = await w.ok('POST', '/football/rooms', { mode: 'draft', max_players: 3 }, ps[0].token);
    await w.ok('POST', '/rooms/join', { code: room.code }, ps[1].token);
    for (const p of ps) cs.push(client(w.port, p.token));
    await Promise.all(cs.map((c) => c.opened));
    for (const c of cs) c.send({ type: 'watch', room_id: room.id });
    await Promise.all(cs.map((c) => c.wait((m) => m.type === 'room' && m.room.members.every((x) => x.connected))));
    for (const p of ps) await w.ok('POST', `/rooms/${room.id}/ready`, {}, p.token);
    await w.ok('POST', `/rooms/${room.id}/start`, {}, ps[0].token);
    const myId = (await w.ok('GET', `/rooms/${room.id}`, null, ps[0].token)).draft.my_draft_id;
    await buildDraft(w.ok, ps[0].token, myId);
    // a Bia fecha o jogo no meio do draft
    await cs[1].close();
    await cs[0].wait((m) => m.type === 'room' && m.room.members.find((x) => x.user_id === ps[1].id).connected === false);
    const now = await w.call('POST', `/rooms/${room.id}/close`, {}, ps[0].token);
    assert.equal(now.status, 409, 'acabou de cair: ainda pode voltar');
    // passa o tempo de W.O. (última vez vista bem antes)
    w.db.run('UPDATE room_members SET last_seen_at = ? WHERE room_id = ? AND user_id = ?', [new Date(Date.now() - 3600e3).toISOString(), room.id, ps[1].id]);
    const closed = await w.ok('POST', `/rooms/${room.id}/close`, {}, ps[0].token);
    assert.equal(closed.status, 'finished');
    assert.equal(closed.draft.closed_by.reason, 'ausentes');
    assert.ok(Date.parse(closed.draft.deadline_at) > Date.now(), 'encerrou antes do prazo');
    assert.equal(closed.draft.ranking.find((r) => r.user_id === ps[1].id).points, null);
    assert.notEqual(closed.draft.ranking.find((r) => r.user_id === ps[0].id).points, null);
  } finally { await Promise.all(cs.map((c) => c.close())); await w.close(); }
});

test('reconexão: quem cai fica desconectado e, ao voltar com versão antiga, recebe o estado atual', async () => {
  const w = await world();
  try {
    const [a, b] = await w.players(['ana', 'bia']);
    const room = await w.ok('POST', '/football/rooms', { mode: 'draft', max_players: 3 }, a.token);
    await w.ok('POST', '/rooms/join', { code: room.code }, b.token);
    const ca = client(w.port, a.token), cb = client(w.port, b.token);
    await Promise.all([ca.opened, cb.opened]);
    ca.send({ type: 'watch', room_id: room.id });
    cb.send({ type: 'watch', room_id: room.id });
    await ca.wait((m) => m.type === 'room' && m.room.members.every((x) => x.connected));
    await cb.wait((m) => m.type === 'room' && m.room.members.every((x) => x.connected));
    const seen = lastRoom(cb);
    await cb.close();
    await ca.wait((m) => m.type === 'room' && m.room.members.find((x) => x.user_id === b.id).connected === false);
    // enquanto a Bia está fora, a sala muda
    await w.ok('POST', `/rooms/${room.id}/ready`, {}, a.token);
    const cb2 = client(w.port, b.token);
    await cb2.opened;
    cb2.send({ type: 'watch', room_id: room.id, version: seen.version });
    const fresh = await cb2.wait((m) => m.type === 'room');
    assert.ok(fresh.room.version > seen.version);
    assert.equal(fresh.room.members.find((x) => x.user_id === a.id).ready, true);
    // token inválido é recusado; quem não é da sala não acompanha
    const bad = new WebSocket(`ws://127.0.0.1:${w.port}/ws?token=falso`);
    await new Promise((r) => bad.once('error', r));
    const [c] = await w.players(['caio']);
    const cc = client(w.port, c.token);
    await cc.opened;
    cc.send({ type: 'watch', room_id: room.id });
    assert.equal((await cc.wait((m) => m.type === 'error')).message, 'Sala não encontrada');
    await Promise.all([ca.close(), cb2.close(), cc.close()]);
  } finally { await w.close(); }
});

test('fatal entre amigos: carta escondida, jogadas inválidas recusadas, partida até o fim, W.O.', async () => {
  const w = await world();
  try {
    const [a, b] = await w.players(['ana', 'bia']);
    w.give(a.id, 80, 92);
    const cb = w.give(b.id, 70, 78); // cartas diferentes das da Ana, para checar o que fica escondido
    const room = await w.ok('POST', '/football/rooms', { mode: 'fatal', max_players: 6 }, a.token);
    assert.equal(room.max_players, 2);
    await w.ok('POST', '/rooms/join', { code: room.code }, b.token);
    await w.ok('POST', `/rooms/${room.id}/ready`, {}, a.token);
    assert.equal((await w.call('POST', `/rooms/${room.id}/ready`, { user_card_ids: ['x'] }, b.token)).status, 400, 'baralho inválido');
    const bDeck = cb.slice(0, 7);
    await w.ok('POST', `/rooms/${room.id}/ready`, { user_card_ids: bDeck }, b.token);
    await w.ok('POST', `/rooms/${room.id}/start`, {}, a.token);
    const tok = { [a.id]: a.token, [b.id]: b.token };
    let ra;
    for (let n = 0; n < 7; n++) {
      ra = await w.ok('GET', `/rooms/${room.id}`, null, a.token);
      const chooser = ra.fatal.seats[ra.fatal.chooser];
      const responder = ra.fatal.seats.find((u) => u !== chooser);
      const cv = await w.ok('GET', `/rooms/${room.id}`, null, tok[chooser]);
      const rv = await w.ok('GET', `/rooms/${room.id}`, null, tok[responder]);
      // fora da vez / carta que não é sua / categoria inválida
      assert.equal((await w.call('POST', `/rooms/${room.id}/play`, { card_id: rv.fatal.hand[0], category: 'pace' }, tok[responder])).status, 409);
      assert.equal((await w.call('POST', `/rooms/${room.id}/play`, { card_id: 'nao-tenho', category: 'pace' }, tok[chooser])).status, 400);
      assert.equal((await w.call('POST', `/rooms/${room.id}/play`, { card_id: cv.fatal.hand[0], category: 'nada' }, tok[chooser])).status, 400);
      const chosen = cv.fatal.hand[0];
      await w.ok('POST', `/rooms/${room.id}/play`, { card_id: chosen, category: 'shooting' }, tok[chooser]);
      const hidden = await w.ok('GET', `/rooms/${room.id}`, null, tok[responder]);
      assert.equal(hidden.fatal.pending.category, 'shooting');
      assert.equal(hidden.fatal.pending.my_card, null);
      assert.ok(!hidden.card_ids.includes(chosen), 'a carta escolhida fica escondida de quem responde');
      assert.equal((await w.ok('GET', `/rooms/${room.id}`, null, tok[chooser])).fatal.pending.my_card, chosen);
      assert.equal((await w.call('POST', `/rooms/${room.id}/play`, { card_id: cv.fatal.hand[1], category: 'pace' }, tok[chooser])).status, 409, 'não joga duas vezes');
      await w.ok('POST', `/rooms/${room.id}/play`, { card_id: rv.fatal.hand[0] }, tok[responder]);
    }
    ra = await w.ok('GET', `/rooms/${room.id}`, null, a.token);
    assert.equal(ra.status, 'finished');
    assert.equal(ra.fatal.rounds.length, 7);
    assert.equal(ra.fatal.score[0] + ra.fatal.score[1] + ra.fatal.draws, 7);
    assert.ok(ra.fatal.prizes[a.id] > 0 && ra.fatal.prizes[b.id] > 0);
    assert.equal((await w.call('POST', `/rooms/${room.id}/play`, { card_id: 'x' }, a.token)).status, 409);
    // revanche: quem escolheu o baralho recebe o mesmo de volta; quem usou o automático não
    const re = await w.ok('POST', `/rooms/${room.id}/rematch`, {}, b.token);
    assert.deepEqual(re.my_last_deck, bDeck.map(String), 'revanche sugere o baralho da partida anterior');
    await w.ok('POST', `/rooms/${room.id}/rematch`, {}, a.token);
    assert.equal((await w.ok('GET', `/rooms/${re.id}`, null, a.token)).my_last_deck, null);
    await w.ok('POST', `/rooms/${re.id}/leave`, {}, a.token);
    await w.ok('POST', `/rooms/${re.id}/leave`, {}, b.token);
    // W.O.: só depois de o outro ficar desconectado pelo tempo configurado
    const r2 = await w.ok('POST', '/football/rooms', { mode: 'fatal' }, a.token);
    await w.ok('POST', '/rooms/join', { code: r2.code }, b.token);
    await w.ok('POST', `/rooms/${r2.id}/ready`, {}, a.token);
    await w.ok('POST', `/rooms/${r2.id}/ready`, {}, b.token);
    await w.ok('POST', `/rooms/${r2.id}/start`, {}, a.token);
    assert.equal((await w.call('POST', `/rooms/${r2.id}/walkover`, {}, a.token)).status, 409);
    w.db.run("UPDATE room_members SET is_connected = 0, last_seen_at = '2000-01-01T00:00:00Z' WHERE room_id = ? AND user_id = ?", [r2.id, b.id]);
    const wo = await w.ok('POST', `/rooms/${r2.id}/walkover`, {}, a.token);
    assert.equal(wo.fatal.result.winner, a.id);
    assert.equal(wo.fatal.ended_by, 'wo');
  } finally { await w.close(); }
});

test('trocas: oferta, aceite, confirmação atômica; recusa desbloqueia; histórico', async () => {
  const w = await world();
  try {
    const [a, b] = await w.players(['ana', 'bia']);
    const ca = w.give(a.id, 70, 74), cb = w.give(b.id, 90, 92);
    const ws = client(w.port, b.token);
    await ws.opened;
    assert.equal((await w.call('POST', '/football/trades', { to: 'ana', offer: { user_card_ids: [ca[0]] } }, a.token)).status, 400, 'consigo mesma');
    assert.equal((await w.call('POST', '/football/trades', { to: 'bia', offer: { user_card_ids: [cb[0]] } }, a.token)).status, 409, 'carta de outra pessoa');
    assert.equal((await w.call('POST', '/football/trades', { to: 'bia', offer: { user_card_ids: [ca[0]], coins: 10 ** 9 } }, a.token)).status, 402);
    const coinsA = (await w.ok('GET', '/me', null, a.token)).progress.football.coins;
    const coinsB = (await w.ok('GET', '/me', null, b.token)).progress.football.coins;
    let t = await w.ok('POST', '/football/trades', { to: 'bia', offer: { user_card_ids: [ca[0], ca[1]], coins: 100 }, request: { user_card_ids: [cb[0]] } }, a.token);
    await ws.wait((m) => m.type === 'trades');
    assert.equal(t.status, 'pending');
    assert.ok(t.cards[t.offer.cards[0].card_id].player_name);
    // carta oferecida fica bloqueada: não vende nem entra em outra troca
    assert.equal((await w.call('POST', '/collection/sell', { user_card_ids: [ca[0]] }, a.token)).status, 409);
    assert.equal((await w.call('POST', '/football/trades', { to: 'bia', offer: { user_card_ids: [ca[0]] } }, a.token)).status, 409);
    assert.equal((await w.call('POST', `/trades/${t.id}/confirm`, {}, a.token)).status, 409, 'antes do aceite');
    assert.equal((await w.call('POST', `/trades/${t.id}/accept`, {}, a.token)).status, 403, 'quem ofereceu não aceita');
    t = await w.ok('POST', `/trades/${t.id}/accept`, {}, b.token);
    assert.equal(t.status, 'accepted');
    t = await w.ok('POST', `/trades/${t.id}/confirm`, {}, a.token);
    assert.equal(t.status, 'completed');
    const owner = (uc) => w.db.get('SELECT user_id, locked, acquired_via FROM user_cards WHERE id = ?', [uc]);
    assert.equal(owner(ca[0]).user_id, b.id);
    assert.equal(owner(ca[1]).user_id, b.id);
    assert.equal(owner(cb[0]).user_id, a.id);
    assert.equal(owner(cb[0]).locked, 0);
    assert.equal(owner(cb[0]).acquired_via, 'trade');
    assert.equal((await w.ok('GET', '/me', null, a.token)).progress.football.coins, coinsA - 100);
    assert.equal((await w.ok('GET', '/me', null, b.token)).progress.football.coins, coinsB + 100);
    assert.deepEqual(t.history.map((h) => h.action), ['offer', 'accept', 'confirm']);
    assert.equal((await w.call('POST', `/trades/${t.id}/confirm`, {}, a.token)).status, 409, 'não confirma duas vezes');
    // recusa desbloqueia
    const t2 = await w.ok('POST', '/football/trades', { to: 'bia', offer: { user_card_ids: [ca[2]] } }, a.token);
    assert.equal(owner(ca[2]).locked, 1);
    await w.ok('POST', `/trades/${t2.id}/reject`, {}, b.token);
    assert.equal(owner(ca[2]).locked, 0);
    const list = await w.ok('GET', '/football/trades', null, a.token);
    assert.deepEqual(list.map((x) => x.status).sort(), ['completed', 'rejected']);
    const tradeable = await w.ok('GET', '/football/tradeable/bia', null, a.token);
    assert.ok(tradeable.some((x) => x.user_card_id === ca[0]));
    await ws.close();
  } finally { await w.close(); }
});

test('trocas concorrentes não duplicam nem perdem cartas', async () => {
  const w = await world();
  try {
    const [a, b, c] = await w.players(['ana', 'bia', 'caio']);
    const ca = w.give(a.id, 70, 72), cb = w.give(b.id, 90, 90), cc = w.give(c.id, 88, 88);
    const total = () => w.db.get('SELECT COUNT(*) AS n FROM user_cards').n;
    const n0 = total();
    // Bia e Caio pedem a MESMA carta da Ana ao mesmo tempo; Ana aceita as duas ao mesmo tempo.
    const [t1, t2] = await Promise.all([
      w.ok('POST', '/football/trades', { to: 'ana', offer: { user_card_ids: [cb[0]] }, request: { user_card_ids: [ca[0]] } }, b.token),
      w.ok('POST', '/football/trades', { to: 'ana', offer: { user_card_ids: [cc[0]] }, request: { user_card_ids: [ca[0]] } }, c.token),
    ]);
    const acc = await Promise.all([t1, t2].map((t) => w.call('POST', `/trades/${t.id}/accept`, {}, a.token)));
    assert.deepEqual(acc.map((r) => r.status).sort(), [200, 409], 'só um aceite reserva a carta');
    const winner = acc[0].status === 200 ? t1 : t2;
    const winnerTok = winner === t1 ? b.token : c.token;
    // confirmações simultâneas da mesma troca: só uma vale
    const conf = await Promise.all([1, 2, 3].map(() => w.call('POST', `/trades/${winner.id}/confirm`, {}, winnerTok)));
    assert.equal(conf.filter((r) => r.status === 200).length, 1);
    assert.equal(total(), n0, 'nenhuma carta criada ou perdida');
    assert.equal(w.db.get('SELECT user_id FROM user_cards WHERE id = ?', [ca[0]]).user_id, winner === t1 ? b.id : c.id);
    // carta sumiu entre o aceite e a confirmação: a troca falha e nada muda
    const [x] = w.give(a.id, 74, 74);
    const t3 = await w.ok('POST', '/football/trades', { to: 'bia', offer: { user_card_ids: [x] } }, a.token);
    await w.ok('POST', `/trades/${t3.id}/accept`, {}, b.token);
    w.db.run('DELETE FROM user_cards WHERE id = ?', [x]);
    const n1 = total();
    const f = await w.call('POST', `/trades/${t3.id}/confirm`, {}, a.token);
    assert.equal(f.status, 409);
    assert.equal(total(), n1);
    assert.equal((await w.ok('GET', '/football/trades', null, a.token)).find((t) => t.id === t3.id).status, 'failed');
  } finally { await w.close(); }
});

test('trocas: proposta parada expira em 48 h e libera as cartas; contraproposta inverte o sentido', async () => {
  const w = await world();
  try {
    const [a, b] = await w.players(['ana', 'bia']);
    const ca = w.give(a.id, 70, 74), cb = w.give(b.id, 90, 92);
    const locked = (uc) => w.db.get('SELECT locked FROM user_cards WHERE id = ?', [uc]).locked;
    // expiração: a proposta fica 49 h sem resposta
    const t = await w.ok('POST', '/football/trades', { to: 'bia', offer: { user_card_ids: [ca[0]] } }, a.token);
    assert.ok(Math.abs(Date.parse(t.expires_at) - Date.now() - 48 * 3600e3) < 60e3, 'expira em 48 h');
    assert.equal(locked(ca[0]), 1);
    w.db.run('UPDATE trades SET updated_at = ? WHERE id = ?', [new Date(Date.now() - 49 * 3600e3).toISOString(), t.id]);
    const list = await w.ok('GET', '/football/trades', null, b.token); // a lista já varre as vencidas
    const gone = list.find((x) => x.id === t.id);
    assert.equal(gone.status, 'cancelled');
    assert.equal(gone.expired, true);
    assert.equal(gone.expires_at, null);
    assert.equal(locked(ca[0]), 0, 'carta liberada');
    assert.equal((await w.call('POST', `/trades/${t.id}/accept`, {}, b.token)).status, 409, 'vencida não aceita');
    // prazo escolhido por quem propõe: 12 h vence antes, 72 h segura mais; valor fora da lista é recusado
    const cx = w.give(a.id, 80, 84);
    assert.equal((await w.call('POST', '/football/trades', { to: 'bia', offer: { user_card_ids: [cx[0]] }, hours: 5 }, a.token)).status, 400);
    const short = await w.ok('POST', '/football/trades', { to: 'bia', offer: { user_card_ids: [cx[0]] }, hours: 12 }, a.token);
    const long = await w.ok('POST', '/football/trades', { to: 'bia', offer: { user_card_ids: [cx[1]] }, hours: 72 }, a.token);
    assert.equal(short.expire_hours, 12);
    assert.ok(Math.abs(Date.parse(long.expires_at) - Date.now() - 72 * 3600e3) < 60e3, 'expira em 72 h');
    const aged = new Date(Date.now() - 49 * 3600e3).toISOString();
    w.db.run('UPDATE trades SET updated_at = ? WHERE id IN (?, ?)', [aged, short.id, long.id]);
    const after = await w.ok('GET', '/football/trades', null, a.token);
    assert.equal(after.find((x) => x.id === short.id).expired, true, '12 h: vencida');
    assert.equal(after.find((x) => x.id === long.id).status, 'pending', '72 h: ainda aberta depois de 49 h');
    await w.ok('POST', `/trades/${long.id}/cancel`, {}, a.token);
    // contraproposta: só quem recebeu, só aberta
    const t2 = await w.ok('POST', '/football/trades', { to: 'bia', offer: { user_card_ids: [ca[1]] }, request: { user_card_ids: [cb[0]] } }, a.token);
    assert.equal((await w.call('POST', `/trades/${t2.id}/counter`, { offer: { user_card_ids: [ca[2]] } }, a.token)).status, 403, 'quem ofereceu não contrapropõe');
    assert.equal((await w.call('POST', `/trades/${t2.id}/counter`, { offer: { user_card_ids: [ca[2]] } }, b.token)).status, 409, 'carta que não é dela: nada muda');
    assert.equal(locked(ca[1]), 1, 'a original segue aberta depois de uma contraproposta inválida');
    const c = await w.ok('POST', `/trades/${t2.id}/counter`, { offer: { user_card_ids: [cb[1]] }, request: { user_card_ids: [ca[1], ca[2]] } }, b.token);
    assert.equal(c.status, 'pending');
    assert.equal(c.counter_of, t2.id);
    assert.equal(c.from.username, 'bia');
    assert.equal(c.to.username, 'ana');
    const orig = (await w.ok('GET', '/football/trades', null, a.token)).find((x) => x.id === t2.id);
    assert.equal(orig.status, 'rejected');
    assert.equal(orig.countered_by, c.id);
    assert.equal(locked(ca[1]), 0, 'cartas da original liberadas');
    assert.equal(locked(cb[1]), 1, 'cartas da contraproposta bloqueadas');
    assert.equal((await w.call('POST', `/trades/${t2.id}/counter`, { offer: { user_card_ids: [cb[2]] } }, b.token)).status, 409, 'não contrapropõe duas vezes');
    // a autora original aceita a contraproposta e a bia confirma
    await w.ok('POST', `/trades/${c.id}/accept`, {}, a.token);
    const done = await w.ok('POST', `/trades/${c.id}/confirm`, {}, b.token);
    assert.equal(done.status, 'completed');
    assert.equal(w.db.get('SELECT user_id FROM user_cards WHERE id = ?', [cb[1]]).user_id, a.id);
    assert.equal(w.db.get('SELECT user_id FROM user_cards WHERE id = ?', [ca[2]]).user_id, b.id);
  } finally { await w.close(); }
});

test('draft de sala vencido encerra sozinho; chat curto sem HTML; revanche com os mesmos jogadores', async () => {
  const w = await world();
  try {
    const ps = await w.players(['jog1', 'jog2']);
    const room = await w.ok('POST', '/football/rooms', { mode: 'draft', max_players: 2 }, ps[0].token);
    await w.ok('POST', '/rooms/join', { code: room.code }, ps[1].token);
    // chat: membro fala, texto limpo, limites
    let r = await w.ok('POST', `/rooms/${room.id}/chat`, { text: '  bora   <b>jogar</b>\u0007 ' }, ps[0].token);
    assert.equal(r.chat.at(-1).text, 'bora <b>jogar</b>', 'texto guardado como texto puro; a tela não interpreta HTML');
    assert.equal(r.chat.at(-1).user_id, ps[0].id);
    assert.equal((await w.call('POST', `/rooms/${room.id}/chat`, { text: 'de novo' }, ps[0].token)).status, 429, 'uma mensagem por vez');
    assert.equal((await w.call('POST', `/rooms/${room.id}/chat`, { text: '   ' }, ps[1].token)).status, 400);
    assert.equal((await w.call('POST', `/rooms/${room.id}/chat`, { text: 'x'.repeat(201) }, ps[1].token)).status, 400);
    const [stranger] = await w.players(['fora']);
    assert.equal((await w.call('POST', `/rooms/${room.id}/chat`, { text: 'oi' }, stranger.token)).status, 404, 'quem não é da sala nem a enxerga');
    assert.equal((await w.call('POST', `/rooms/${room.id}/rematch`, {}, ps[0].token)).status, 409, 'revanche só depois do fim');
    for (const p of ps) await w.ok('POST', `/rooms/${room.id}/ready`, {}, p.token);
    await w.ok('POST', `/rooms/${room.id}/start`, {}, ps[0].token);
    // o chat continua depois do início
    r = await w.ok('POST', `/rooms/${room.id}/chat`, { text: 'boa sorte' }, ps[1].token);
    assert.deepEqual(r.chat.map((m) => m.text), ['bora <b>jogar</b>', 'boa sorte']);
    // moderação: silenciar vale só para quem silenciou; apagar só o autor ou quem criou a sala
    const [m0, m1] = r.chat;
    assert.equal((await w.call('POST', `/rooms/${room.id}/chat-delete`, { id: m0.id }, ps[1].token)).status, 403, 'não apaga a mensagem dos outros');
    assert.equal((await w.call('POST', `/rooms/${room.id}/mute`, { user_id: ps[1].id }, ps[1].token)).status, 400, 'não se silencia');
    r = await w.ok('POST', `/rooms/${room.id}/mute`, { user_id: ps[0].id }, ps[1].token);
    assert.deepEqual(r.chat.map((m) => m.text), ['boa sorte'], 'mensagens da pessoa silenciada somem');
    assert.deepEqual(r.muted.map((m) => m.username), ['jog1']);
    assert.equal((await w.ok('GET', `/rooms/${room.id}`, null, ps[0].token)).chat.length, 2, 'os outros continuam vendo');
    r = await w.ok('POST', `/rooms/${room.id}/mute`, { user_id: ps[0].id, muted: false }, ps[1].token);
    assert.equal(r.chat.length, 2);
    assert.deepEqual(r.muted, []);
    r = await w.ok('POST', `/rooms/${room.id}/chat-delete`, { id: m1.id }, ps[0].token);
    assert.deepEqual(r.chat.map((m) => m.text), ['bora <b>jogar</b>'], 'quem criou a sala apaga qualquer mensagem');
    assert.equal((await w.call('POST', `/rooms/${room.id}/chat-delete`, { id: m1.id }, ps[0].token)).status, 404);
    const ids = await Promise.all(ps.map(async (p) => (await w.ok('GET', `/rooms/${room.id}`, null, p.token)).draft.my_draft_id));
    await buildDraft(w.ok, ps[0].token, ids[0]); // só a jog1 termina
    // o prazo passa: o relógio do servidor encerra sem ninguém clicar
    const st = JSON.parse(w.db.get('SELECT state_json FROM rooms WHERE id = ?', [room.id]).state_json);
    assert.deepEqual(w.server.services.rooms.closeExpiredDrafts(), [], 'antes do prazo nada acontece');
    st.started_at = new Date(Date.now() - 16 * 60e3).toISOString();
    w.db.run('UPDATE rooms SET state_json = ? WHERE id = ?', [JSON.stringify(st), room.id]);
    assert.deepEqual(w.server.services.rooms.closeExpiredDrafts(), [room.id]);
    const fin = await w.ok('GET', `/rooms/${room.id}`, null, ps[1].token);
    assert.equal(fin.status, 'finished');
    assert.equal(fin.draft.closed_by.reason, 'prazo');
    assert.equal(fin.draft.closed_by.user_id, null, 'encerrada pelo relógio');
    assert.equal(fin.draft.ranking.find((x) => x.user_id === ps[1].id).points, null);
    // revanche: sala nova igual; a outra pessoa entra pela mesma revanche
    const re = await w.ok('POST', `/rooms/${room.id}/rematch`, {}, ps[1].token);
    assert.notEqual(re.id, room.id);
    assert.equal(re.mode, 'draft');
    assert.equal(re.max_players, 2);
    assert.equal(re.status, 'lobby');
    const old = await w.ok('GET', `/rooms/${room.id}`, null, ps[0].token);
    assert.equal(old.rematch.room_id, re.id);
    const joined = await w.ok('POST', `/rooms/${room.id}/rematch`, {}, ps[0].token);
    assert.equal(joined.id, re.id);
    assert.deepEqual(joined.members.map((m) => m.user_id).sort(), ps.map((p) => p.id).sort());
    assert.deepEqual(joined.chat, [], 'chat novo na revanche');
  } finally { await w.close(); }
});

test('fatal entre amigos: tempo por jogada esgotado joga sozinho pelo atrasado (escolha e resposta)', async () => {
  const w = await world();
  try {
    const [a, b] = await w.players(['caio', 'duda']);
    w.give(a.id, 80, 92);
    w.give(b.id, 70, 78);
    const room = await w.ok('POST', '/football/rooms', { mode: 'fatal' }, a.token);
    await w.ok('POST', '/rooms/join', { code: room.code }, b.token);
    await w.ok('POST', `/rooms/${room.id}/ready`, {}, a.token);
    await w.ok('POST', `/rooms/${room.id}/ready`, {}, b.token);
    await w.ok('POST', `/rooms/${room.id}/start`, {}, a.token);
    let r = await w.ok('GET', `/rooms/${room.id}`, null, a.token);
    assert.equal(r.fatal.move_seconds, 45);
    const dl = Date.parse(r.fatal.move_deadline);
    assert.ok(dl > Date.now() && dl - Date.now() <= 45e3 + 1000, 'prazo da jogada visível');
    // faz o prazo vencer (ninguém joga) e espera o relógio do servidor (a cada 5 s)
    const expire = () => {
      const row = w.db.get('SELECT state_json FROM rooms WHERE id = ?', [room.id]);
      const st = JSON.parse(row.state_json); st.turn_at = 0;
      w.db.run('UPDATE rooms SET state_json = ? WHERE id = ?', [JSON.stringify(st), room.id]);
    };
    const until = async (fn) => { for (let i = 0; i < 40; i++) { r = await w.ok('GET', `/rooms/${room.id}`, null, a.token); if (fn(r)) return; await new Promise((x) => setTimeout(x, 250)); } assert.fail('o relógio não jogou'); };
    expire();
    await until((x) => x.fatal.pending);
    assert.equal(r.fatal.auto_moves.length, 1, 'escolha automática registrada');
    expire();
    await until((x) => x.fatal.rounds.length === 1);
    assert.equal(r.fatal.auto_moves.length, 2);
    assert.equal(r.fatal.pending, null);
    assert.ok(Date.parse(r.fatal.move_deadline) > Date.now(), 'novo prazo para a próxima jogada');
  } finally { await w.close(); }
});

test('convite direto: pelo nome de usuário, aviso ao vivo, aparece na lista e some ao entrar', async () => {
  const w = await world();
  try {
    const [a, b, c] = await w.players(['ana', 'bia', 'caio']);
    const room = await w.ok('POST', '/football/rooms', { mode: 'draft', max_players: 2 }, a.token);
    const cb = client(w.port, b.token);
    await cb.opened;
    assert.equal((await w.call('POST', `/rooms/${room.id}/invite`, { username: 'ninguem' }, a.token)).status, 404);
    assert.equal((await w.call('POST', `/rooms/${room.id}/invite`, { username: 'ana' }, a.token)).status, 400, 'a si mesmo');
    assert.equal((await w.call('POST', `/rooms/${room.id}/invite`, { username: 'bia' }, c.token)).status, 404, 'quem não está na sala não convida');
    const out = await w.ok('POST', `/rooms/${room.id}/invite`, { username: 'bia' }, a.token);
    assert.equal(out.invited.username, 'bia');
    await cb.wait((m) => m.type === 'invites');
    const notices = await w.ok('GET', '/notices', null, b.token);
    const inv = notices.notices.find((x) => x.kind === 'invites');
    assert.deepEqual([inv.sport, inv.count, inv.href], ['football', 1, '#/futebol/amigos'], 'o convite aparece na central de avisos');
    assert.ok(notices.notices.some((x) => x.kind === 'daily'), 'bônus diário também');
    assert.equal(notices.total, notices.notices.reduce((t, x) => t + x.count, 0));
    assert.equal((await w.call('GET', '/notices')).status, 401);
    const list = (await w.ok('GET', '/football/rooms', null, b.token)).invites;
    assert.equal(list.length, 1);
    assert.equal(list[0].code, room.code);
    assert.equal(list[0].by.username, 'ana');
    assert.equal((await w.ok('GET', '/basketball/rooms', null, b.token)).invites.length, 0, 'outro esporte');
    assert.equal((await w.ok('GET', '/football/rooms', null, c.token)).invites.length, 0, 'só o convidado vê');
    await w.ok('POST', '/rooms/join', { code: list[0].code }, b.token);
    assert.equal((await w.ok('GET', '/football/rooms', null, b.token)).invites.length, 0, 'some depois de entrar');
    assert.equal((await w.call('POST', `/rooms/${room.id}/invite`, { username: 'caio' }, a.token)).status, 409, 'sala cheia');
    await cb.close();
  } finally { await w.close(); }
});

test('espectador: assiste pelo código sem ocupar vaga, não vê cartas escondidas, não joga, conversa e sai', async () => {
  const w = await world();
  try {
    const [a, b, c] = await w.players(['ana', 'bia', 'caio']);
    w.give(a.id, 80, 92);
    w.give(b.id, 70, 78);
    const room = await w.ok('POST', '/football/rooms', { mode: 'fatal' }, a.token);
    assert.equal((await w.call('POST', '/rooms/spectate', { code: 'ZZZZZ' }, c.token)).status, 404);
    const sv = await w.ok('POST', '/rooms/spectate', { code: room.code }, c.token);
    assert.equal(sv.spectating, true);
    assert.equal(sv.members.length, 1, 'espectador não ocupa vaga');
    assert.deepEqual(sv.spectators.map((x) => x.username), ['caio']);
    await w.ok('POST', '/rooms/join', { code: room.code }, b.token); // a vaga continua livre
    const cc = client(w.port, c.token);
    await cc.opened;
    cc.send({ type: 'watch', room_id: room.id });
    await cc.wait((m) => m.type === 'room' && m.room.id === room.id);
    await w.ok('POST', `/rooms/${room.id}/ready`, {}, a.token);
    await w.ok('POST', `/rooms/${room.id}/ready`, {}, b.token);
    assert.equal((await w.call('POST', `/rooms/${room.id}/ready`, {}, c.token)).status, 404, 'espectador não fica pronto');
    await w.ok('POST', `/rooms/${room.id}/start`, {}, a.token);
    await cc.wait((m) => m.type === 'room' && m.room.status === 'playing');
    const ra = await w.ok('GET', `/rooms/${room.id}`, null, a.token);
    const chooser = ra.fatal.seats[ra.fatal.chooser];
    const ct = chooser === a.id ? a.token : b.token;
    const hand = (await w.ok('GET', `/rooms/${room.id}`, null, ct)).fatal.hand;
    await w.ok('POST', `/rooms/${room.id}/play`, { card_id: hand[0], category: 'shooting' }, ct);
    const seen = await w.ok('GET', `/rooms/${room.id}`, null, c.token);
    assert.equal(seen.fatal.my_seat, -1);
    assert.deepEqual(seen.fatal.hand, []);
    assert.equal(seen.fatal.pending.my_card, null);
    assert.ok(!seen.card_ids.includes(hand[0]), 'a carta escolhida fica escondida do espectador');
    assert.equal((await w.call('POST', `/rooms/${room.id}/play`, { card_id: hand[1] }, c.token)).status, 404, 'espectador não joga');
    await w.ok('POST', `/rooms/${room.id}/chat`, { text: 'boa!' }, c.token);
    assert.equal((await w.ok('GET', `/rooms/${room.id}`, null, a.token)).chat.at(-1).text, 'boa!');
    await w.ok('POST', `/rooms/${room.id}/leave`, {}, c.token);
    assert.equal((await w.call('GET', `/rooms/${room.id}`, null, c.token)).status, 404, 'depois de sair não vê mais');
    assert.equal((await w.ok('GET', `/rooms/${room.id}`, null, a.token)).status, 'playing', 'saída do espectador não mexe na partida');
    await cc.close();
  } finally { await w.close(); }
});

/** Joga uma sala de Fatal entre amigos até o fim (quem escolhe usa a 1ª carta e a 1ª categoria). */
async function playFatal(w, roomId, tok) {
  for (let n = 0; n < 7; n++) {
    const any = await w.ok('GET', `/rooms/${roomId}`, null, Object.values(tok)[0]);
    const chooser = any.fatal.seats[any.fatal.chooser];
    const responder = any.fatal.seats.find((u) => u !== chooser);
    const cv = await w.ok('GET', `/rooms/${roomId}`, null, tok[chooser]);
    await w.ok('POST', `/rooms/${roomId}/play`, { card_id: cv.fatal.hand[0], category: cv.fatal.categories[1].key }, tok[chooser]);
    const rv = await w.ok('GET', `/rooms/${roomId}`, null, tok[responder]);
    await w.ok('POST', `/rooms/${roomId}/play`, { card_id: rv.fatal.hand[0] }, tok[responder]);
  }
}

test('Rivals Championship: chave com folga, salas fechadas que começam sozinhas, campeão e prêmio uma vez, W.O. e retrospecto', async () => {
  const w = await world();
  try {
    const ps = await w.players(['ana', 'bia', 'caio', 'duda']);
    const [a, b, c, d] = ps;
    for (const p of ps) w.give(p.id, 70, 92);
    const tok = Object.fromEntries(ps.map((p) => [p.id, p.token]));
    const coins = (p) => w.repos.users.progress(p.id, 'football').coins;
    assert.equal((await w.call('POST', '/football/championships', { name: 'Copa', size: 5 }, a.token)).status, 400);
    assert.equal((await w.call('POST', '/football/championships', { name: '   ', size: 4 }, a.token)).status, 400);
    assert.equal((await w.call('POST', '/football/championships', { name: 'Copa', size: 4, move_seconds: 7 }, a.token)).status, 400);
    const t0 = await w.ok('POST', '/football/championships', { name: 'Copa dos Amigos', size: 4, move_seconds: 30 }, a.token);
    await w.ok('POST', '/championships/join', { code: t0.code }, b.token);
    assert.equal((await w.call('POST', `/championships/${t0.id}/start`, {}, a.token)).status, 409, 'precisa de 3');
    await w.ok('POST', '/championships/join', { code: t0.code }, c.token);
    assert.equal((await w.call('GET', `/championships/${t0.id}`, null, d.token)).status, 404, 'quem não joga não vê');
    assert.equal((await w.call('POST', `/championships/${t0.id}/start`, {}, b.token)).status, 403, 'só quem criou começa');
    let t = await w.ok('POST', `/championships/${t0.id}/start`, {}, a.token);
    assert.equal((await w.call('POST', '/championships/join', { code: t0.code }, d.token)).status, 409, 'já começou');
    assert.equal(t.status, 'playing');
    assert.deepEqual(t.rounds.map((r) => r.name), ['Semifinal', 'Final']);
    const bye = t.rounds[0].matches.find((m) => m.decided_by === 'folga');
    const semi = t.rounds[0].matches.find((m) => m !== bye);
    assert.ok(bye && bye.winner && semi.room, '3 inscritos na chave de 4: uma folga e uma semifinal de verdade');
    assert.equal(t.rounds[1].matches[0].room, null, 'a final espera o vencedor da semifinal');
    // sala da semifinal: fechada para os outros, não dá para sair, começa sozinha com os dois prontos
    const room = await w.ok('GET', `/rooms/${semi.room.id}`, null, tok[semi.a]);
    assert.equal(room.tournament.id, t0.id);
    assert.equal((await w.call('POST', '/rooms/join', { code: room.code }, tok[bye.winner])).status, 409);
    assert.equal((await w.call('POST', `/rooms/${room.id}/leave`, {}, tok[semi.a])).status, 409);
    await w.ok('POST', `/rooms/${room.id}/ready`, {}, tok[semi.a]);
    const started = await w.ok('POST', `/rooms/${room.id}/ready`, {}, tok[semi.b]);
    assert.equal(started.status, 'playing', 'começou sem ninguém apertar "começar"');
    assert.equal(started.fatal.move_seconds, 30, 'tempo por jogada escolhido no campeonato');
    await playFatal(w, room.id, { [semi.a]: tok[semi.a], [semi.b]: tok[semi.b] });
    t = await w.ok('GET', `/championships/${t0.id}`, null, a.token);
    const s = t.rounds[0].matches.find((m) => m.id === semi.id);
    assert.ok(s.winner && ['partida', 'desempate pela soma das categorias', 'desempate pela ordem da chave'].includes(s.decided_by));
    const final = t.rounds[1].matches[0];
    assert.deepEqual([final.a, final.b].sort(), [bye.winner, s.winner].sort(), 'final com o da folga e o vencedor da semi');
    assert.ok(final.room?.id, 'sala da final aberta sozinha');
    // final decidida por desistência; o prêmio do campeonato sai uma vez só
    const fr = final.room.id;
    await w.ok('POST', `/rooms/${fr}/ready`, {}, tok[final.a]);
    await w.ok('POST', `/rooms/${fr}/ready`, {}, tok[final.b]);
    const champ = final.a, loser = final.b;
    const before = { champ: coins({ id: champ }), loser: coins({ id: loser }) };
    await w.ok('POST', `/rooms/${fr}/forfeit`, {}, tok[loser]);
    assert.equal((await w.call('POST', `/rooms/${fr}/forfeit`, {}, tok[loser])).status, 409, 'não desiste duas vezes');
    t = await w.ok('GET', `/championships/${t0.id}`, null, a.token);
    assert.equal(t.status, 'finished');
    assert.equal(t.champion.user_id, champ);
    assert.equal(t.rounds[1].matches[0].decided_by, 'desistência');
    assert.deepEqual(t.prizes, { [champ]: 1500, [loser]: 600 });
    const fatalWin = 300; // vitória no Fatal entre amigos (modes.json)
    assert.equal(coins({ id: champ }) - before.champ, 1500 + fatalWin);
    assert.equal(coins({ id: loser }) - before.loser, 600, 'desistente não leva prêmio da partida, só o de vice');
    assert.equal(w.repos.users.stats(champ, 'football').championship_titles, 1);
    const list = await w.ok('GET', '/football/championships', null, tok[champ]);
    assert.equal(list.list[0].champion.user_id, champ);
    // retrospecto: a final e a semifinal entram, contra cada adversário
    const rv = await w.ok('GET', '/football/rivals', null, tok[champ]);
    assert.equal(rv.find((x) => x.user_id === loser).fatal.win, 1);
    // W.O. pelo organizador: um pronto, o outro sumido, depois do prazo
    const t2 = await w.ok('POST', '/football/championships', { name: 'Copa 2', size: 4 }, a.token);
    for (const p of [b, c, d]) await w.ok('POST', '/championships/join', { code: t2.code }, p.token);
    const tt = await w.ok('POST', `/championships/${t2.id}/start`, {}, a.token);
    const m = tt.rounds[0].matches[0];
    assert.equal((await w.call('POST', `/championships/${t2.id}/walkover`, { match_id: m.id }, a.token)).status, 409, 'ninguém pronto ainda');
    await w.ok('POST', `/rooms/${m.room.id}/ready`, {}, tok[m.a]);
    assert.equal((await w.call('POST', `/championships/${t2.id}/walkover`, { match_id: m.id }, a.token)).status, 409, 'antes do prazo');
    w.db.run("UPDATE rooms SET created_at = '2000-01-01T00:00:00Z' WHERE id = ?", [m.room.id]);
    assert.equal((await w.call('POST', `/championships/${t2.id}/walkover`, { match_id: m.id }, b.token)).status, 403, 'só o organizador');
    const wo = await w.ok('POST', `/championships/${t2.id}/walkover`, { match_id: m.id }, a.token);
    const mm = wo.rounds[0].matches[0];
    assert.deepEqual([mm.winner, mm.decided_by], [m.a, 'W.O.']);
    assert.equal((await w.ok('GET', `/rooms/${m.room.id}`, null, tok[m.a])).status, 'abandoned');
  } finally { await w.close(); }
});

test('Rivals Championship, fase de grupos: todos contra todos, tabela com saldo, um jogo por vez e final com os 2 primeiros', async () => {
  const w = await world();
  try {
    const ps = await w.players(['gabi', 'hugo', 'iris', 'joao']);
    for (const p of ps) w.give(p.id, 70, 92);
    const tok = Object.fromEntries(ps.map((p) => [p.id, p.token]));
    assert.equal((await w.call('POST', '/football/championships', { name: 'X', size: 4, format: 'liga' }, ps[0].token)).status, 400);
    const t0 = await w.ok('POST', '/football/championships', { name: 'Copa Grupos', size: 4, format: 'grupos' }, ps[0].token);
    for (const p of ps.slice(1)) await w.ok('POST', '/championships/join', { code: t0.code }, p.token);
    let t = await w.ok('POST', `/championships/${t0.id}/start`, {}, ps[0].token);
    assert.equal(t.format, 'grupos');
    assert.equal(t.groups.length, 1);
    assert.equal(t.groups[0].matches.length, 6, '4 jogadores: 6 jogos no grupo');
    assert.deepEqual(t.rounds.map((r) => r.name), ['Final']);
    // cada jogador só tem uma partida aberta por vez
    const openNow = t.groups[0].matches.filter((m) => m.room);
    assert.equal(openNow.length, 2);
    assert.equal(new Set(openNow.flatMap((m) => [m.a, m.b])).size, 4);
    // joga o grupo: o "a" vence por desistência do "b", menos um jogo que vai até o fim
    let played = 0;
    while (true) {
      t = await w.ok('GET', `/championships/${t0.id}`, null, ps[0].token);
      const next = t.groups[0].matches.find((m) => m.room && !m.done);
      if (!next) break;
      await w.ok('POST', `/rooms/${next.room.id}/ready`, {}, tok[next.a]);
      await w.ok('POST', `/rooms/${next.room.id}/ready`, {}, tok[next.b]);
      if (played++ === 0) await playFatal(w, next.room.id, { [next.a]: tok[next.a], [next.b]: tok[next.b] });
      else await w.ok('POST', `/rooms/${next.room.id}/forfeit`, {}, tok[next.b]);
    }
    assert.equal(played, 6);
    const g = t.groups[0];
    assert.ok(g.matches.every((m) => m.done));
    const tb = g.table;
    // pontos batem com os resultados (3 vitória, 1 empate)
    for (const r of tb) assert.equal(r.pts, 3 * r.win + r.draw);
    assert.equal(tb.reduce((s, r) => s + r.played, 0), 12);
    for (let k = 1; k < tb.length; k++) assert.ok(tb[k - 1].pts >= tb[k].pts, 'tabela ordenada por pontos');
    assert.deepEqual(tb.filter((r) => r.qualified).map((r) => r.user_id), [tb[0].user_id, tb[1].user_id]);
    const final = t.rounds[0].matches[0];
    assert.deepEqual([final.a, final.b], [tb[0].user_id, tb[1].user_id], 'final: 1º contra 2º');
    assert.ok(final.room, 'sala da final aberta sozinha');
    await w.ok('POST', `/rooms/${final.room.id}/ready`, {}, tok[final.a]);
    await w.ok('POST', `/rooms/${final.room.id}/ready`, {}, tok[final.b]);
    await w.ok('POST', `/rooms/${final.room.id}/forfeit`, {}, tok[final.b]);
    t = await w.ok('GET', `/championships/${t0.id}`, null, ps[0].token);
    assert.equal(t.status, 'finished');
    assert.equal(t.champion.user_id, final.a);
  } finally { await w.close(); }
});

test('Rivals Championship com Draft: a partida é um draft 1×1 que começa sozinho e o maior time avança', async () => {
  const w = await world();
  try {
    const ps = await w.players(['kaio', 'lia', 'mel']);
    const tok = Object.fromEntries(ps.map((p) => [p.id, p.token]));
    const t0 = await w.ok('POST', '/football/championships', { name: 'Copa Draft', size: 4, game: 'draft' }, ps[0].token);
    assert.equal(t0.game, 'draft');
    for (const p of ps.slice(1)) await w.ok('POST', '/championships/join', { code: t0.code }, p.token);
    let t = await w.ok('POST', `/championships/${t0.id}/start`, {}, ps[0].token);
    const semi = t.rounds[0].matches.find((m) => m.room);
    const room = await w.ok('GET', `/rooms/${semi.room.id}`, null, tok[semi.a]);
    assert.equal(room.mode, 'draft');
    await w.ok('POST', `/rooms/${room.id}/ready`, {}, tok[semi.a]);
    const started = await w.ok('POST', `/rooms/${room.id}/ready`, {}, tok[semi.b]);
    assert.equal(started.status, 'playing', 'começa sozinho com os dois prontos');
    for (const uid of [semi.a, semi.b]) {
      const r = await w.ok('GET', `/rooms/${room.id}`, null, tok[uid]);
      await buildDraft(w.ok, tok[uid], r.draft.my_draft_id);
    }
    assert.equal((await w.ok('GET', `/rooms/${room.id}`, null, tok[semi.a])).status, 'finished');
    t = await w.ok('GET', `/championships/${t0.id}`, null, ps[0].token);
    const s = t.rounds[0].matches.find((m) => m.id === semi.id);
    assert.ok(s.winner);
    assert.ok(s.score[0] > 0 && s.score[1] > 0, 'placar = pontos do time de cada um');
    const want = s.score[0] !== s.score[1] ? (s.score[0] > s.score[1] ? semi.a : semi.b) : null;
    if (want) assert.equal(s.winner, want, 'avança quem fez mais pontos no draft');
    const final = t.rounds[1].matches[0];
    assert.ok(final.room && [final.a, final.b].includes(s.winner), 'final aberta com o vencedor');
    assert.equal((await w.ok('GET', `/rooms/${final.room.id}`, null, tok[final.a])).mode, 'draft');
  } finally { await w.close(); }
});

test('Rivals Championship: convite por nome e regras do Fatal (overall médio, raridade única, categoria proibida)', async () => {
  const w = await world();
  try {
    const ps = await w.players(['nina', 'otto', 'pia']);
    const [a, b, c] = ps;
    const tok = Object.fromEntries(ps.map((p) => [p.id, p.token]));
    const { config } = await w.ok('GET', '/football/championships', null, a.token);
    const cats = config.categories.map((x) => x.key);
    // regras inválidas
    assert.equal((await w.call('POST', '/football/championships', { name: 'X', size: 4, rules: { deck_avg_max: 120 } }, a.token)).status, 400);
    assert.equal((await w.call('POST', '/football/championships', { name: 'X', size: 4, rules: { banned_categories: ['nada'] } }, a.token)).status, 400);
    assert.equal((await w.call('POST', '/football/championships', { name: 'X', size: 4, rules: { banned_categories: cats.slice(1) } }, a.token)).status, 400, 'precisa de 2 categorias');
    const t0 = await w.ok('POST', '/football/championships', { name: 'Copa Regras', size: 4, rules: { deck_avg_max: 80, banned_categories: [cats[0]] } }, a.token);
    assert.deepEqual([t0.rules.deck_avg_max, t0.rules.banned_categories], [80, [cats[0]]]);
    // convite por nome: aparece para o convidado (lista e sino) e ele entra pelo código do convite
    assert.equal((await w.call('POST', `/championships/${t0.id}/invite`, { username: 'ninguem' }, a.token)).status, 404);
    await w.ok('POST', `/championships/${t0.id}/invite`, { username: 'otto' }, a.token);
    const inv = (await w.ok('GET', '/football/championships', null, b.token)).invites;
    assert.equal(inv.length, 1);
    assert.equal(inv[0].id, t0.id);
    const bell = await w.ok('GET', '/notices', null, b.token);
    assert.ok(bell.notices.some((n) => n.kind === 'championship-invites'), 'convite no sino');
    await w.ok('POST', '/championships/join', { code: inv[0].code }, b.token);
    assert.equal((await w.ok('GET', '/football/championships', null, b.token)).invites.length, 0, 'convite some depois de entrar');
    await w.ok('POST', '/championships/join', { code: t0.code }, c.token);
    const t = await w.ok('POST', `/championships/${t0.id}/start`, {}, a.token);
    const m = t.rounds[0].matches.find((x) => x.room);
    // baralho acima do teto: recusado ao ficar pronto
    const strong = w.give(m.a, 88, 99).slice(0, 7);
    const weak = w.give(m.b, 60, 74).slice(0, 7);
    const bad = await w.call('POST', `/rooms/${m.room.id}/ready`, { user_card_ids: strong }, tok[m.a]);
    assert.equal(bad.status, 400);
    assert.match(bad.body.error, /overall médio/);
    const okDeck = w.give(m.a, 60, 74).slice(-7);
    await w.ok('POST', `/rooms/${m.room.id}/ready`, { user_card_ids: okDeck }, tok[m.a]);
    const room = await w.ok('POST', `/rooms/${m.room.id}/ready`, { user_card_ids: weak }, tok[m.b]);
    assert.equal(room.status, 'playing');
    assert.ok(!room.fatal.categories.some((x) => x.key === cats[0]), 'categoria proibida não aparece');
    // jogar a categoria proibida é recusado
    const chooser = room.fatal.seats[room.fatal.chooser];
    const cv = await w.ok('GET', `/rooms/${m.room.id}`, null, tok[chooser]);
    assert.equal((await w.call('POST', `/rooms/${m.room.id}/play`, { card_id: cv.fatal.hand[0], category: cats[0] }, tok[chooser])).status, 400);
    // jogada automática (tempo esgotado): o relógio chama aiMove só com as categorias permitidas
    const { aiMove, checkRoomRules } = await import('../server/game/fatal.js');
    // regra de raridade única: carta de outra raridade é recusada com o motivo
    assert.throws(() => checkRoomRules({ rarity_id: 'fb_ouro' }, [{ rarity_id: 'fb_ouro', overall: 80, player_name: 'A' }, { rarity_id: 'fb_prata', overall: 70, player_name: 'B' }], () => 'Ouro'), /só cartas Ouro \(B não é\)/);
    assert.doesNotThrow(() => checkRoomRules({ rarity_id: 'fb_ouro', deck_avg_max: 85 }, [{ rarity_id: 'fb_ouro', overall: 84, player_name: 'A' }]));
    const hand = cv.fatal.hand.map((id) => w.repos.cards.get(id));
    for (const strategy of ['greedy', 'mixed', 'random']) {
      const mv = aiMove({ rng: Math.random, strategy, hand, sport: 'football', allowed: cats.slice(1) });
      assert.notEqual(mv.category, cats[0], `jogada automática (${strategy}) não usa a categoria proibida`);
    }
  } finally { await w.close(); }
});
