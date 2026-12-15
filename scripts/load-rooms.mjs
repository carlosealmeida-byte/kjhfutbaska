// Fase 11: teste de carga das salas entre amigos.
// Sobe um servidor com banco em memória (jogadores de DEMONSTRAÇÃO), cria N salas de Fatal
// e joga todas ao mesmo tempo: 2·N perfis, 2·N conexões WebSocket, cada jogada por HTTP e
// cada atualização recebida pelo WebSocket. Mede a latência e confere a consistência no fim.
// O servidor roda numa thread própria; os clientes ficam na thread principal.
//
//   npm run test:load                 (20 salas)
//   node scripts/load-rooms.mjs 50    (50 salas = 100 jogadores)
//   node scripts/load-rooms.mjs draft 10   (10 salas de Draft com 4 jogadores = 40 montando o time)
import { performance } from 'node:perf_hooks';
import { pathToFileURL } from 'node:url';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import WebSocket from 'ws';
import { memoryDb, demoPlayer, demoCard, footballAttrs, goalkeeperAttrs } from '../tests/helpers.js';
import { syncPackDefinitions } from '../server/packs/engine.js';
import { createServer } from '../server/index.js';

const POS = ['GOL', 'ZAG', 'LD', 'LE', 'VOL', 'MC', 'MEI', 'MD', 'ME', 'PD', 'PE', 'SA', 'ATA'];

const pct = (arr, p) => {
  if (!arr.length) return 0;
  const s = [...arr].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))];
};

/** Servidor de teste (roda numa thread separada, para os clientes não disputarem o mesmo processo). */
async function serverThread() {
  const ctx = await memoryDb();
  let n = 0;
  for (const pos of POS) {
    for (let i = 0; i < 12; i++) {
      const o = 70 + i * 2;
      const p = demoPlayer(ctx.repos, 'football', ++n, { primary_position: pos });
      demoCard(ctx.repos, 'football', p, { overall: o, position: pos, attributes: pos === 'GOL' ? goalkeeperAttrs(o) : footballAttrs(o) });
    }
  }
  syncPackDefinitions(ctx.db);
  const lineCards = ctx.db.all("SELECT id FROM cards WHERE position <> 'GOL' ORDER BY overall DESC, id").map((r) => r.id);
  const server = createServer({ db: ctx.db, repos: ctx.repos });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  parentPort.on('message', (m) => {
    if (m.type === 'grant') {
      // cada perfil recebe 30 cartas de linha (fatias diferentes, para os baralhos variarem)
      ctx.db.transaction(() => m.users.forEach((id, i) => lineCards.slice((i % 5) * 7, (i % 5) * 7 + 30).forEach((c) => ctx.repos.collection.grant(id, c, { via: 'admin' }))));
      parentPort.postMessage({ type: 'granted' });
    }
    if (m.type === 'check') {
      parentPort.postMessage({ type: 'checked',
        statuses: Object.fromEntries(m.rooms.map((id) => [id, ctx.db.get('SELECT status FROM rooms WHERE id = ?', [id])?.status])),
        cards: ctx.db.get('SELECT COUNT(*) AS n FROM user_cards').n });
    }
    if (m.type === 'stop') { server.closeAllConnections?.(); server.close(() => process.exit(0)); }
  });
  parentPort.postMessage({ type: 'listening', port: server.address().port });
}

export async function loadRooms({ rooms: nRooms = 20, timeoutMs = 120000, log = () => {} } = {}) {
  const worker = new Worker(new URL(import.meta.url), { workerData: { loadServer: true } });
  const ask = (msg, reply) => new Promise((resolve, reject) => {
    const on = (m) => { if (m.type === reply) { worker.off('message', on); resolve(m); } };
    worker.on('message', on);
    worker.once('error', reject);
    if (msg) worker.postMessage(msg);
  });
  const { port } = await ask(null, 'listening');
  const base = `http://127.0.0.1:${port}/api`;

  const httpMs = []; // só as jogadas
  let requests = 0;
  const pushMs = [];
  const errors = [];
  const call = async (method, url, body, token) => {
    const t0 = performance.now();
    const res = await fetch(base + url, { method, headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
    const json = await res.json();
    if (url.endsWith('/play')) httpMs.push(performance.now() - t0);
    requests++;
    if (res.status >= 500) errors.push(`${method} ${url} → ${res.status} ${json.error}`);
    return { status: res.status, body: json };
  };
  const ok = async (...a) => {
    const r = await call(...a);
    if (r.status >= 300) throw new Error(`${a[0]} ${a[1]} → ${r.status} ${r.body?.error}`);
    return r.body;
  };

  const started = performance.now();
  // perfis (o hash do PIN é de propósito lento: criamos em lotes)
  const players = [];
  for (let i = 0; i < nRooms * 2; i += 10) {
    const batch = await Promise.all(Array.from({ length: Math.min(10, nRooms * 2 - i) }, (_, k) => ok('POST', '/profiles', { username: `carga${i + k}`, pin: '1234' })));
    players.push(...batch.map((b) => ({ token: b.token, id: b.user.id })));
  }
  await ask({ type: 'grant', users: players.map((p) => p.id) }, 'granted');
  const setupMs = performance.now() - started;

  // salas: dono cria, convidado entra pelo código, os dois ficam prontos
  const rooms = await Promise.all(Array.from({ length: nRooms }, async (_, r) => {
    const [a, b] = [players[r * 2], players[r * 2 + 1]];
    const room = await ok('POST', '/football/rooms', { mode: 'fatal' }, a.token);
    await ok('POST', '/rooms/join', { code: room.code }, b.token);
    await ok('POST', `/rooms/${room.id}/ready`, {}, a.token);
    await ok('POST', `/rooms/${room.id}/ready`, {}, b.token);
    return { id: room.id, players: [a, b] };
  }));

  // cada jogador abre o WebSocket, acompanha a sua sala e joga quando for a vez dele
  const lastPlayAt = new Map(); // sala → momento da última jogada aceita (para medir a chegada pelo WS)
  let wsMessages = 0;
  const finished = new Map();
  const sockets = [];
  const allDone = new Promise((resolveAll, rejectAll) => {
    const timer = setTimeout(() => rejectAll(new Error(`tempo esgotado: ${finished.size}/${nRooms} salas terminaram`)), timeoutMs);
    const check = () => { if (finished.size === nRooms) { clearTimeout(timer); resolveAll(); } };
    for (const room of rooms) {
      for (const p of room.players) {
        const ws = new WebSocket(`ws://127.0.0.1:${port}/ws?token=${p.token}`);
        sockets.push(ws);
        let acted = -1; // versão em que este jogador já agiu
        ws.on('open', () => ws.send(JSON.stringify({ type: 'watch', room_id: room.id })));
        ws.on('error', (e) => errors.push(`ws: ${e.message}`));
        ws.on('message', async (raw) => {
          wsMessages++;
          const m = JSON.parse(String(raw));
          if (m.type !== 'room' || m.room.id !== room.id) return;
          const v = m.room;
          const at = lastPlayAt.get(room.id);
          if (at != null && v.fatal) pushMs.push(performance.now() - at);
          if (v.status === 'finished') { finished.set(room.id, v); check(); return; }
          const f = v.fatal;
          if (v.status !== 'playing' || !f || acted === v.version) return;
          const mine = f.seats[f.my_seat];
          const myTurn = f.pending ? f.pending.by !== mine : f.chooser === f.my_seat;
          if (!myTurn || !f.hand.length) return;
          acted = v.version;
          const body = f.pending ? { card_id: f.hand[0] } : { card_id: f.hand[0], category: f.categories[v.version % f.categories.length].key };
          const r = await call('POST', `/rooms/${room.id}/play`, body, p.token);
          if (r.status < 300) lastPlayAt.set(room.id, performance.now());
          else if (r.status !== 409) errors.push(`jogada recusada ${r.status}: ${r.body.error}`);
        });
      }
    }
  });
  await Promise.all(sockets.map((ws) => new Promise((r, j) => { ws.once('open', r); ws.once('error', j); })));
  const playStart = performance.now();
  await Promise.all(rooms.map((room) => ok('POST', `/rooms/${room.id}/start`, {}, room.players[0].token)));
  let failure = null;
  try { await allDone; } catch (e) { failure = e.message; }
  const playMs = performance.now() - playStart;

  // consistência: cada sala terminou com 7 rodadas, placar fechando e prêmios pagos; ninguém ficou com carta a mais ou a menos
  const problems = failure ? [failure] : [];
  const stored = await ask({ type: 'check', rooms: rooms.map((r) => r.id) }, 'checked');
  for (const room of rooms) {
    const v = finished.get(room.id);
    if (!v) continue;
    const f = v.fatal;
    if (f.rounds.length !== 7) problems.push(`${room.id}: ${f.rounds.length} rodadas`);
    if (f.score[0] + f.score[1] + f.draws !== 7) problems.push(`${room.id}: placar não fecha`);
    if (!f.prizes || room.players.some((p) => !(f.prizes[p.id] > 0))) problems.push(`${room.id}: prêmio faltando`);
    if (stored.statuses[room.id] !== 'finished') problems.push(`${room.id}: banco diz ${stored.statuses[room.id]}`);
  }
  const cardsNow = stored.cards;
  if (cardsNow !== players.length * 30) problems.push(`cartas dos perfis mudaram: ${cardsNow} ≠ ${players.length * 30}`);

  for (const ws of sockets) ws.terminate();
  await new Promise((r) => { worker.once('exit', r); worker.postMessage({ type: 'stop' }); });

  const report = {
    rooms: nRooms, players: players.length, finished: finished.size,
    setup_ms: Math.round(setupMs), play_ms: Math.round(playMs),
    requests, plays: httpMs.length, ws_messages: wsMessages,
    http_ms: { p50: +pct(httpMs, 50).toFixed(1), p95: +pct(httpMs, 95).toFixed(1), max: +Math.max(...httpMs).toFixed(1) },
    ws_push_ms: { p50: +pct(pushMs, 50).toFixed(1), p95: +pct(pushMs, 95).toFixed(1), max: +Math.max(0, ...pushMs).toFixed(1) },
    errors, problems,
  };
  log(report);
  return report;
}

/**
 * Carga das salas de Draft (Etapa 6): N salas com `perRoom` jogadores cada, todos montando o
 * draft ao mesmo tempo pela API (formação → capitão → cada posição → partidas). Confere no fim:
 * cada sala terminou, ranking com todos e ordenado, prêmio pago conforme a colocação, e a
 * coleção de ninguém mudou (as cartas do draft não entram na coleção).
 */
export async function loadDraftRooms({ rooms: nRooms = 6, perRoom = 4, timeoutMs = 120000, log = () => {} } = {}) {
  const worker = new Worker(new URL(import.meta.url), { workerData: { loadServer: true } });
  const ask = (msg, reply) => new Promise((resolve, reject) => {
    const on = (m) => { if (m.type === reply) { worker.off('message', on); resolve(m); } };
    worker.on('message', on);
    worker.once('error', reject);
    if (msg) worker.postMessage(msg);
  });
  const { port } = await ask(null, 'listening');
  const base = `http://127.0.0.1:${port}/api`;
  const stepMs = [];
  const errors = [];
  let requests = 0;
  const ok = async (method, url, body, token) => {
    const t0 = performance.now();
    const res = await fetch(base + url, { method, headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
    const json = await res.json();
    requests++;
    if (url.startsWith('/drafts/')) stepMs.push(performance.now() - t0);
    if (res.status >= 500) errors.push(`${method} ${url} → ${res.status} ${json.error}`);
    if (res.status >= 300) throw new Error(`${method} ${url} → ${res.status} ${json.error}`);
    return json;
  };
  const players = [];
  const total = nRooms * perRoom;
  for (let i = 0; i < total; i += 10) {
    const batch = await Promise.all(Array.from({ length: Math.min(10, total - i) }, (_, k) => ok('POST', '/profiles', { username: `dcarga${i + k}`, pin: '1234' })));
    players.push(...batch.map((b) => ({ token: b.token, id: b.user.id })));
  }
  await ask({ type: 'grant', users: players.map((p) => p.id) }, 'granted');
  const coinsOf = async (p) => (await ok('GET', '/me', null, p.token)).progress.football.coins;
  const rooms = await Promise.all(Array.from({ length: nRooms }, async (_, r) => {
    const ps = players.slice(r * perRoom, (r + 1) * perRoom);
    const room = await ok('POST', '/football/rooms', { mode: 'draft', max_players: perRoom }, ps[0].token);
    for (const p of ps.slice(1)) await ok('POST', '/rooms/join', { code: room.code }, p.token);
    await Promise.all(ps.map((p) => ok('POST', `/rooms/${room.id}/ready`, {}, p.token)));
    return { id: room.id, players: ps, coins0: await Promise.all(ps.map(coinsOf)) };
  }));
  const build = async (token, id) => {
    let d = await ok('GET', `/drafts/${id}`, null, token);
    if (d.step === 'formation') d = await ok('POST', `/drafts/${id}/formation`, { formation: d.formation_options[0].id }, token);
    d = await ok('POST', `/drafts/${id}/captain`, { card_id: d.captain_options[0] }, token);
    for (let i = 0; i < d.slots.length; i++) {
      if (d.slots[i]) continue;
      d = await ok('POST', `/drafts/${id}/options`, { slot: `s${i}` }, token);
      d = await ok('POST', `/drafts/${id}/pick`, { slot: `s${i}`, card_id: d.options[`s${i}`][0] }, token);
    }
    return ok('POST', `/drafts/${id}/finish`, {}, token);
  };
  const t0 = performance.now();
  let failure = null;
  const work = Promise.all(rooms.map(async (room) => {
    await ok('POST', `/rooms/${room.id}/start`, {}, room.players[0].token);
    await Promise.all(room.players.map(async (p) => {
      const v = await ok('GET', `/rooms/${room.id}`, null, p.token);
      await build(p.token, v.draft.my_draft_id);
    }));
  }));
  try {
    await Promise.race([work, new Promise((_, j) => setTimeout(() => j(new Error('tempo esgotado')), timeoutMs))]);
  } catch (e) { failure = e.message; }
  const playMs = performance.now() - t0;
  const problems = failure ? [failure] : [];
  let finished = 0;
  for (const room of rooms) {
    const v = await ok('GET', `/rooms/${room.id}`, null, room.players[0].token).catch((e) => { problems.push(e.message); return null; });
    if (v?.status !== 'finished') { problems.push(`${room.id}: status ${v?.status}`); continue; }
    finished++;
    const rk = v.draft.ranking ?? [];
    if (rk.length !== perRoom) problems.push(`${room.id}: ranking com ${rk.length}`);
    if (rk.some((r, i) => i && r.points > rk[i - 1].points)) problems.push(`${room.id}: ranking fora de ordem`);
    const coins1 = await Promise.all(room.players.map(coinsOf));
    for (const r of rk) {
      const i = room.players.findIndex((p) => p.id === r.user_id);
      if (coins1[i] - room.coins0[i] !== r.coins) problems.push(`${room.id}: prêmio de ${r.user_id} ${coins1[i] - room.coins0[i]} ≠ ${r.coins}`);
    }
  }
  const stored = await ask({ type: 'check', rooms: rooms.map((r) => r.id) }, 'checked');
  if (stored.cards !== players.length * 30) problems.push(`cartas dos perfis mudaram: ${stored.cards} ≠ ${players.length * 30}`);
  await new Promise((r) => { worker.once('exit', r); worker.postMessage({ type: 'stop' }); });
  const report = { rooms: nRooms, players: players.length, finished, play_ms: Math.round(playMs), requests,
    draft_step_ms: { p50: +pct(stepMs, 50).toFixed(1), p95: +pct(stepMs, 95).toFixed(1), max: +Math.max(0, ...stepMs).toFixed(1) }, errors, problems };
  log(report);
  return report;
}

if (!isMainThread && workerData?.loadServer) {
  await serverThread();
} else if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  if (process.argv[2] === 'draft') {
    const n = Math.max(1, Number(process.argv[3]) || 10);
    const d = await loadDraftRooms({ rooms: n, perRoom: 4 });
    console.log(`\nCarga: ${d.rooms} salas de Draft ao mesmo tempo (${d.players} jogadores montando o time)`);
    console.log(`  terminaram: ${d.finished}/${d.rooms}   tempo: ${d.play_ms} ms   pedidos HTTP: ${d.requests}`);
    console.log(`  passo do draft (HTTP) p50 ${d.draft_step_ms.p50} ms · p95 ${d.draft_step_ms.p95} ms · máx ${d.draft_step_ms.max} ms`);
    if (d.errors.length) console.log('  erros:', d.errors.slice(0, 10));
    if (d.problems.length) console.log('  inconsistências:', d.problems.slice(0, 10));
    const bad = d.errors.length || d.problems.length || d.finished !== d.rooms;
    console.log(bad ? '\nFALHOU' : '\nOK');
    process.exit(bad ? 1 : 0);
  }
  const nRooms = Math.max(1, Number(process.argv[2]) || 20);
  const r = await loadRooms({ rooms: nRooms });
  console.log(`\nCarga: ${r.rooms} salas de Fatal ao mesmo tempo (${r.players} jogadores, ${r.players} WebSockets)`);
  console.log(`  terminaram: ${r.finished}/${r.rooms}   tempo de jogo: ${r.play_ms} ms   pedidos HTTP: ${r.requests}   mensagens WS: ${r.ws_messages}`);
  console.log(`  jogada (HTTP) p50 ${r.http_ms.p50} ms · p95 ${r.http_ms.p95} ms · máx ${r.http_ms.max} ms`);
  console.log(`  chegada (WS)  p50 ${r.ws_push_ms.p50} ms · p95 ${r.ws_push_ms.p95} ms · máx ${r.ws_push_ms.max} ms (jogada → atualização na tela do outro)`);
  if (r.errors.length) console.log('  erros:', r.errors.slice(0, 10));
  if (r.problems.length) console.log('  inconsistências:', r.problems.slice(0, 10));
  const fail = r.errors.length || r.problems.length || r.finished !== r.rooms;
  console.log(fail ? '\nFALHOU' : '\nOK');
  process.exit(fail ? 1 : 0);
}
