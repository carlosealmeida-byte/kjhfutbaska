// Fase 11: revisão de segurança. Entradas malformadas em todas as rotas (nunca erro 500),
// travessia de pastas, recursos de outro perfil, administração só no computador que hospeda,
// trava do PIN e cabeçalhos. Jogadores daqui são de demonstração (fonte 'demo').
import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import { memoryDb, demoPlayer, demoCard, footballAttrs, goalkeeperAttrs } from './helpers.js';
import { syncPackDefinitions } from '../server/packs/engine.js';
import { createServer } from '../server/index.js';

const POS = ['GOL', 'ZAG', 'LD', 'LE', 'VOL', 'MC', 'MEI', 'MD', 'ME', 'PD', 'PE', 'SA', 'ATA'];

async function world({ host = '127.0.0.1' } = {}) {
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
  const server = createServer({ db: ctx.db, repos: ctx.repos });
  await new Promise((r) => server.listen(0, host, r));
  const port = server.address().port;
  const raw = async (method, url, body, token, { ct = 'application/json', base = `http://127.0.0.1:${port}` } = {}) => {
    const res = await fetch(base + url, { method, headers: { 'content-type': ct, ...(token ? { authorization: `Bearer ${token}` } : {}) }, body });
    const text = await res.text();
    let json = null;
    try { json = JSON.parse(text); } catch { /* não é JSON */ }
    return { status: res.status, body: json, text, headers: res.headers };
  };
  const profile = async (username) => (await raw('POST', '/api/profiles', JSON.stringify({ username, pin: '1234' }))).body;
  const close = () => new Promise((r) => { server.closeAllConnections?.(); server.close(r); });
  return { ...ctx, port, raw, profile, close };
}

test('entradas malformadas em todas as rotas: erro de cliente (4xx), nunca 500', async () => {
  const w = await world();
  try {
    const a = await w.profile('fuzz1');
    await w.profile('fuzz2');
    const ucs = w.db.all("SELECT id FROM cards WHERE position <> 'GOL' LIMIT 10").map((r) => w.repos.collection.grant(a.user.id, r.id, { via: 'admin' }).id);
    const t = a.token;
    const draft = (await w.raw('POST', '/api/football/draft', '{}', t)).body;
    const room = (await w.raw('POST', '/api/football/rooms', JSON.stringify({ mode: 'fatal' }), t)).body;
    const trade = (await w.raw('POST', '/api/football/trades', JSON.stringify({ to: 'fuzz2', offer: { user_card_ids: [ucs[0]] } }), t)).body;
    const fat = (await w.raw('POST', '/api/football/fatal', JSON.stringify({ difficulty: 'facil' }), t)).body;
    assert.ok(draft.id && room.id && trade.id && fat.id);
    const routes = [
      '/api/profiles', '/api/login', '/api/collection/sell',
      ...['formation', 'captain', 'options', 'pick', 'swap', 'finish', 'play', 'abandon'].map((x) => `/api/drafts/${draft.id}/${x}`),
      `/api/fatal/${fat.id}/play`, `/api/fatal/${fat.id}/abandon`,
      ...['ready', 'play', 'start', 'walkover', 'forfeit', 'leave'].map((x) => `/api/rooms/${room.id}/${x}`), '/api/rooms/join',
      ...['accept', 'reject', 'confirm', 'cancel'].map((x) => `/api/trades/${trade.id}/${x}`),
      '/api/user-packs/x/open', '/api/football/squad', '/api/football/squad/auto', '/api/football/squad/match', '/api/football/fatal',
      '/api/football/challenges/fb_ch_primeiros/check', '/api/football/challenges/fb_ch_primeiros/submit',
      '/api/football/missions/x/claim', '/api/football/achievements/x/claim', '/api/football/sets/x/claim',
      '/api/football/rooms', '/api/football/trades', '/api/football/packs/fb_bronze/open', '/api/football/daily', '/api/football/collection/seen',
      '/api/logout', // por último: encerra a sessão
    ];
    const bodies = ['{}', 'null', '[]', '"x"', '123', '{', 'a=b',
      JSON.stringify({ user_card_ids: 'x', card_id: {}, category: [], slot: 5, formation: null, code: 7, to: {}, offer: { user_card_ids: 'x' }, request: [1], coins: -5, ready: 'x', mode: {}, max_players: 'x', difficulty: [], username: {}, pin: [] }),
      JSON.stringify({ user_card_ids: [null, 1, {}], offer: { user_card_ids: [{}], coins: 1.5 }, request: { coins: 'abc' }, to: 'fuzz2', card_id: 'x'.repeat(10000), a: 's0', b: {} }),
      JSON.stringify({ offer: { user_card_ids: Array(3000).fill(ucs[1]), coins: 1e308 }, to: 'fuzz2', user_card_ids: Array(3000).fill('a') })];
    const bad = [];
    for (const u of routes) {
      for (const b of bodies) {
        const r = await w.raw('POST', u, b, t);
        if (r.status >= 500) bad.push(`${u} ${b.slice(0, 40)} → ${r.status} ${r.body?.error}`);
      }
    }
    for (const u of ['/api/football/cards?limit=abc&min=-5&q=%00', '/api/football/collection?limit=-1', '/api/football/history?limit=abc',
      '/api/football/sets?limit=99999&q=%25', '/api/football/tradeable/%E0%A4%A', '/api/cards/%E0%A4%A', '/api/images/abc', `/api/football/players?q=${'a'.repeat(5000)}`]) {
      const r = await w.raw('GET', u, undefined, t);
      if (r.status >= 500) bad.push(`GET ${u} → ${r.status}`);
    }
    assert.deepEqual(bad, []);
    // o corpo precisa ser um objeto JSON
    const t2 = (await w.profile('fuzz3')).token;
    assert.equal((await w.raw('POST', '/api/login', 'null')).status, 400);
    assert.equal((await w.raw('POST', '/api/football/trades', JSON.stringify({ to: 'fuzz2', offer: { user_card_ids: 'x' } }), t2)).status, 400);
    // nenhuma troca com moedas negativas/fracionadas foi criada
    const coinsBad = w.db.all("SELECT offer_json, request_json FROM trades").filter((r) => [JSON.parse(r.offer_json).coins, JSON.parse(r.request_json).coins].some((c) => !Number.isInteger(c) || c < 0));
    assert.deepEqual(coinsBad, []);
  } finally { await w.close(); }
});

test('arquivos: travessia de pastas não sai de public/; cabeçalhos de proteção', async () => {
  const w = await world();
  try {
    for (const u of ['/%2e%2e/%2e%2e/etc/passwd', '/..%2f..%2fpackage.json', '/%2e%2e%2fserver%2findex.js', '/css/..%2f..%2fdata%2fkjh.sqlite', '/x%00.js']) {
      const r = await w.raw('GET', u);
      assert.ok(!/"scripts"|createServer|root:/.test(r.text), `${u} vazou conteúdo`);
      assert.ok([200, 400, 404].includes(r.status), `${u} → ${r.status}`);
    }
    const page = await w.raw('GET', '/');
    assert.equal(page.headers.get('x-frame-options'), 'DENY');
    assert.equal(page.headers.get('x-content-type-options'), 'nosniff');
    assert.equal((await w.raw('GET', '/api/health')).headers.get('x-content-type-options'), 'nosniff');
  } finally { await w.close(); }
});

test('recursos de outro perfil: não dá para ver nem mexer', async () => {
  const w = await world();
  try {
    const a = await w.profile('dona');
    const b = await w.profile('intrusa');
    const ucs = w.db.all("SELECT id FROM cards WHERE position <> 'GOL' LIMIT 10").map((r) => w.repos.collection.grant(a.user.id, r.id, { via: 'admin' }).id);
    const draft = (await w.raw('POST', '/api/football/draft', '{}', a.token)).body;
    const fat = (await w.raw('POST', '/api/football/fatal', JSON.stringify({ difficulty: 'facil', user_card_ids: ucs.slice(0, 7) }), a.token)).body;
    const room = (await w.raw('POST', '/api/football/rooms', JSON.stringify({ mode: 'draft' }), a.token)).body;
    await w.profile('terceira');
    const trade = (await w.raw('POST', '/api/football/trades', JSON.stringify({ to: 'terceira', offer: { user_card_ids: [ucs[9]] } }), a.token)).body;
    const tries = [
      ['GET', `/api/drafts/${draft.id}`], ['POST', `/api/drafts/${draft.id}/abandon`], ['GET', `/api/fatal/${fat.id}`], ['POST', `/api/fatal/${fat.id}/abandon`],
      ['GET', `/api/rooms/${room.id}`], ['POST', `/api/rooms/${room.id}/start`], ['POST', `/api/rooms/${room.id}/leave`],
      ['POST', `/api/trades/${trade.id}/accept`], ['POST', `/api/trades/${trade.id}/cancel`], ['POST', `/api/trades/${trade.id}/confirm`],
    ];
    for (const [m, u] of tries) {
      const r = await w.raw(m, u, m === 'POST' ? '{}' : undefined, b.token);
      assert.ok([403, 404].includes(r.status), `${m} ${u} → ${r.status}`);
    }
    // vender carta de outra pessoa
    assert.ok([400, 404, 409].includes((await w.raw('POST', '/api/collection/sell', JSON.stringify({ user_card_ids: [ucs[1]] }), b.token)).status));
    assert.equal(w.db.get('SELECT user_id FROM user_cards WHERE id = ?', [ucs[1]]).user_id, a.user.id);
    // sem sessão
    assert.equal((await w.raw('GET', `/api/drafts/${draft.id}`)).status, 401);
    // sessão encerrada não vale mais
    await w.raw('POST', '/api/logout', '{}', b.token);
    assert.equal((await w.raw('GET', '/api/me', undefined, b.token)).status, 401);
  } finally { await w.close(); }
});

test('PIN: trava depois de 5 erros (até com o PIN certo) e não afeta outros perfis', async () => {
  const w = await world();
  try {
    await w.profile('alvo');
    await w.profile('outro');
    const login = (username, pin) => w.raw('POST', '/api/login', JSON.stringify({ username, pin }));
    for (let i = 0; i < 4; i++) assert.equal((await login('alvo', '0000')).status, 401);
    assert.equal((await login('alvo', '0000')).status, 401); // 5º erro: trava
    const locked = await login('alvo', '1234');
    assert.equal(locked.status, 429, 'travado mesmo com o PIN certo');
    assert.match(locked.body.error, /Espere (\d+) segundos/);
    assert.ok(Number(/(\d+) segundos/.exec(locked.body.error)[1]) <= 30);
    assert.equal((await login('ALVO', '1234')).status, 429, 'maiúsculas não escapam da trava');
    assert.equal((await login('outro', '1234')).status, 200, 'outro perfil continua entrando');
    // servidor reiniciado com o mesmo banco: a trava continua
    const again = createServer({ db: w.db, repos: w.repos });
    await new Promise((r) => again.listen(0, '127.0.0.1', r));
    try {
      const res = await fetch(`http://127.0.0.1:${again.address().port}/api/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: 'alvo', pin: '1234' }) });
      assert.equal(res.status, 429, 'reiniciar não zera a trava');
    } finally { await new Promise((r) => { again.closeAllConnections?.(); again.close(r); }); }
  } finally { await w.close(); }
});

test('administração só no computador que hospeda (pedido vindo da rede é recusado)', async (t) => {
  const lan = Object.values(os.networkInterfaces()).flat().find((n) => n && n.family === 'IPv4' && !n.internal)?.address;
  if (!lan) return t.skip('sem interface de rede além do loopback');
  const w = await world({ host: '0.0.0.0' });
  try {
    const fromLan = await w.raw('GET', '/api/admin/sync/runs', undefined, null, { base: `http://${lan}:${w.port}` });
    assert.equal(fromLan.status, 403);
    // a tela usa isso para esconder Importar/Revisão de quem vem pela rede
    assert.equal((await w.raw('GET', '/api/network', undefined, null, { base: `http://${lan}:${w.port}` })).body.local, false);
    assert.equal((await w.raw('GET', '/api/network')).body.local, true);
    const local = await w.raw('GET', '/api/admin/sync/runs');
    assert.equal(local.status, 200);
    // a interface e a API normal funcionam pela rede
    assert.equal((await w.raw('GET', '/api/health', undefined, null, { base: `http://${lan}:${w.port}` })).status, 200);
  } finally { await w.close(); }
});

test('limite por aparelho da rede: perfis por hora, ações por 10 s e conexões ao vivo; quem hospeda não tem limite', async (t) => {
  const lan = Object.values(os.networkInterfaces()).flat().find((n) => n && n.family === 'IPv4' && !n.internal)?.address;
  if (!lan) return t.skip('sem interface de rede além do loopback');
  const w = await world({ host: '0.0.0.0' });
  const net = { base: `http://${lan}:${w.port}` };
  try {
    // perfis: 10 por hora vindos da rede
    for (let i = 0; i < 10; i++) assert.equal((await w.raw('POST', '/api/profiles', JSON.stringify({ username: `rede${i}`, pin: '1234' }), null, net)).status, 201);
    const blocked = await w.raw('POST', '/api/profiles', JSON.stringify({ username: 'rede10', pin: '1234' }), null, net);
    assert.equal(blocked.status, 429);
    assert.match(blocked.body.error, /perfis/);
    assert.equal((await w.raw('POST', '/api/profiles', JSON.stringify({ username: 'local1', pin: '1234' }))).status, 201, 'no computador que hospeda, sem limite');
    // servidor reiniciado com o mesmo banco: o limite de perfis continua (fica na tabela rate_limits)
    const again = createServer({ db: w.db, repos: w.repos });
    await new Promise((r) => again.listen(0, '0.0.0.0', r));
    try {
      const res = await fetch(`http://${lan}:${again.address().port}/api/profiles`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: 'rede11', pin: '1234' }) });
      assert.equal(res.status, 429, 'reiniciar não zera o limite de perfis');
    } finally { await new Promise((r) => { again.closeAllConnections?.(); again.close(r); }); }
    // ações: 120 por 10 s (as 11 tentativas de criar perfil já contaram)
    const statuses = [];
    for (let i = 0; i < 112; i++) statuses.push((await w.raw('POST', '/api/logout', '{}', null, net)).status);
    assert.ok(statuses.slice(0, 109).every((s) => s !== 429), 'até o limite passa');
    assert.equal(statuses[109], 429, 'a 121ª ação em 10 s é recusada');
    assert.match((await w.raw('POST', '/api/logout', '{}', null, net)).body.error, /Espere \d+ segundo/);
    for (let i = 0; i < 130; i++) assert.notEqual((await w.raw('POST', '/api/logout', '{}')).status, 429, 'local sem limite');
    // leitura (GET) não entra na conta
    assert.equal((await w.raw('GET', '/api/health', undefined, null, net)).status, 200);
    // conexões ao vivo: até 20 por aparelho da rede
    const { default: WebSocket } = await import('ws');
    const tok = (await w.profile('ws_local')).token;
    const open = (host) => new Promise((resolve) => {
      const ws = new WebSocket(`ws://${host}:${w.port}/ws?token=${tok}`);
      ws.once('open', () => resolve({ ws, ok: true }));
      ws.once('unexpected-response', (_req, res) => resolve({ ws, ok: false, status: res.statusCode }));
      ws.once('error', () => resolve({ ws, ok: false }));
    });
    const socks = [];
    for (let i = 0; i < 20; i++) socks.push(await open(lan));
    assert.ok(socks.every((s) => s.ok));
    const extra = await open(lan);
    assert.equal(extra.ok, false);
    assert.equal(extra.status, 429);
    const local = await open('127.0.0.1');
    assert.equal(local.ok, true, 'conexão local continua');
    for (const s of [...socks, local]) s.ws.terminate();
  } finally { await w.close(); }
});

test('zerar moedas e cartas: só no computador do jogo, com confirmação; mantém perfis e faz cópia do banco', async () => {
  const fs = await import('node:fs');
  const os = await import('node:os');
  const path = await import('node:path');
  const { openDatabase } = await import('../server/db/index.js');
  const { resetEconomy } = await import('../server/game/reset.js');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kjh-reset-'));
  const { db, repos } = await openDatabase({ file: path.join(dir, 'kjh.sqlite') });
  try {
    const u = repos.users.create({ username: 'mantem', pin: '1234', startingCoins: 15000 });
    repos.users.addCoins(u.id, 'football', 5000);
    const out = resetEconomy(db, { startingCoins: 15000 });
    assert.ok(out.backup && fs.existsSync(out.backup), 'cópia do banco antes de zerar');
    assert.equal(out.profiles, 1);
    assert.equal(repos.users.progress(u.id, 'football').coins, 15000);
    assert.equal(repos.users.get(u.id).username, 'mantem', 'perfil mantido');
    assert.equal(db.get('SELECT COUNT(*) AS n FROM user_cards').n, 0);
    assert.equal(repos.users.wallet(u.id).history[0].kind, 'reset');
  } finally { db.close(); fs.rmSync(dir, { recursive: true, force: true }); }
});

test('zerar pela rota HTTP: sem a palavra de confirmação dá 400; com ela, zera e mantém o perfil', async () => {
  const { memoryDb } = await import('./helpers.js');
  const { createServer } = await import('../server/index.js');
  const ctx = await memoryDb();
  const server = createServer({ db: ctx.db, repos: ctx.repos });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}/api`;
  const call = async (m, u, b, t) => { const r = await fetch(base + u, { method: m, headers: { 'content-type': 'application/json', ...(t ? { authorization: `Bearer ${t}` } : {}) }, body: b ? JSON.stringify(b) : undefined }); return { status: r.status, body: await r.json() }; };
  try {
    const t = (await call('POST', '/profiles', { username: 'rota', pin: '1234' })).body.token;
    assert.equal((await call('POST', '/economy/reset', {})).status, 400);
    const r = await call('POST', '/economy/reset', { confirm: 'ZERAR' });
    assert.equal(r.status, 200);
    assert.equal(r.body.profiles, 1);
    const w = (await call('GET', '/wallet', null, t)).body;
    assert.equal(w.history[0].kind, 'reset');
  } finally { server.close(); }
});

test('página do jogo sai com Content-Security-Policy restrita (só scripts do próprio jogo, sem eval)', async () => {
  const { memoryDb } = await import('./helpers.js');
  const { createServer } = await import('../server/index.js');
  const ctx = await memoryDb();
  const server = createServer({ db: ctx.db, repos: ctx.repos });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  try {
    const res = await fetch(`http://127.0.0.1:${server.address().port}/`);
    const csp = res.headers.get('content-security-policy') ?? '';
    assert.match(csp, /script-src 'self'(;|$)/);
    assert.doesNotMatch(csp, /unsafe-eval/);
    assert.match(csp, /frame-ancestors 'none'/);
    assert.match(csp, /object-src 'none'/);
  } finally { server.close(); }
});
