// Servidor Draft Rivals.
// Fase 1: saúde e catálogo. Fase 2: jogadores, fotos (com crédito/licença),
// histórico de alterações e administração das atualizações de dados.
// As rotas de jogo entram nas próximas fases (ver docs/ROADMAP.md).
//
// Rotas /api/admin/* só aceitam conexões do próprio computador (localhost):
// os amigos na rede local jogam, mas não disparam importações.

import http from 'node:http';
import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import { openDatabase, DEFAULT_DB_FILE } from './db/index.js';
import { SyncService } from './import/service.js';
import { generateBaseCards } from './cards/generate.js';
import { importCards, createManualCard, resolveReview } from './cards/import.js';
import { applyPromotion } from './cards/promotions.js';
import { cardViewer } from './cards/view.js';
import { cutoutPath } from './images/cutout.js';
import { attributeCatalog } from './db/catalog.js';
import { stylesFor } from './cards/styles.js';
import { importPlayersTable } from './import/tabular.js';
import { packService, syncPackDefinitions, sellValue, copyValue, PackError } from './packs/engine.js';
import { squadServices } from './squad/service.js';
import { artOnlyStatus, artOnlyClause, setArtOnlyMode, artOnlyMode, ART_ONLY_MIN_TO_PLAY, manageData, removeCardArt, searchPlayers, linkPending, artChoices, chooseArt, positionFilterByArt } from './images/cardart.js';
import { fatalService, categoriesOf } from './game/fatal.js';
import { challengeService, syncChallenges } from './game/challenges.js';
import { roomService, mpConfig } from './multi/rooms.js';
import { tournamentService } from './multi/tournaments.js';
import { packArtUrl, packArtFile, packArtDir, packArtConfig, namesFor, findPackArt } from './images/packart.js';
import { tradeService } from './multi/trades.js';
import { attachHub } from './multi/hub.js';
import { progressService, syncProgression, titleName } from './game/progress.js';
import { resetEconomy } from './game/reset.js';
import { syncArtCards } from './cards/fromArt.js';
import { applyLegendReview } from './cards/legends.js';

const SPORTS = new Set(['football', 'basketball']);
const MAX_BODY = 20 * 1024 * 1024;
const PUBLIC_DIR = fileURLToPath(new URL('../public/', import.meta.url));
const STATIC_TYPES = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.ico': 'image/x-icon',
  '.ogg': 'audio/ogg', '.mp3': 'audio/mpeg', '.wav': 'audio/wav', // sons opcionais em public/audio (Fase 3)
};
const IMAGE_TYPES = { '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp', '.gif': 'image/gif' };

function send(res, status, body) {
  const json = JSON.stringify(body);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
  res.end(json);
}

/** Interface (public/). Só arquivos dentro da pasta; SPA: caminhos sem extensão abrem o index.html. */
// Content-Security-Policy (auditoria, P1): só scripts, fontes e imagens do próprio jogo; nada de script embutido
// nem de outro site. style-src aceita 'unsafe-inline' porque as telas usam estilos calculados (larguras, cores).
const CSP = ["default-src 'self'", "script-src 'self'", "style-src 'self'", "img-src 'self' data: blob:",
  "font-src 'self' data:", "connect-src 'self' ws: wss:", "media-src 'self' data: blob:", "object-src 'none'", "base-uri 'self'",
  "frame-ancestors 'none'", "form-action 'self'"].join('; ');

function serveStatic(res, pathname) {
  let rel;
  try { rel = decodeURIComponent(pathname); } catch { throw new HttpError(400, 'Caminho inválido'); }
  if (rel.includes('\0')) throw new HttpError(400, 'Caminho inválido');
  if (rel === '/' || !path.extname(rel)) rel = '/index.html';
  const abs = path.resolve(PUBLIC_DIR, `.${rel}`);
  if (!abs.startsWith(PUBLIC_DIR) || !fs.existsSync(abs) || !fs.statSync(abs).isFile()) throw new HttpError(404, 'Arquivo não encontrado');
  const type = STATIC_TYPES[path.extname(abs).toLowerCase()];
  if (!type) throw new HttpError(404, 'Arquivo não encontrado');
  // A interface não pode ser embutida em outro site (evita clickjacking quando exposta na internet).
  res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-cache', 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'no-referrer',
    'Content-Security-Policy': CSP });
  return fs.createReadStream(abs).pipe(res);
}

class HttpError extends Error {
  constructor(status, message, details) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

export function isLocalRequest(req) {
  const a = req.socket.remoteAddress ?? '';
  return a === '127.0.0.1' || a === '::1' || a === '::ffff:127.0.0.1';
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > MAX_BODY) {
        reject(new HttpError(413, 'Corpo da requisição grande demais'));
        req.destroy();
      } else chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

async function readJson(req) {
  const text = await readBody(req);
  if (!text) return {};
  let value;
  try {
    value = JSON.parse(text);
  } catch {
    throw new HttpError(400, 'JSON inválido');
  }
  // Todas as rotas esperam um objeto: null, listas e valores soltos são recusados aqui.
  if (value === null || typeof value !== 'object' || Array.isArray(value)) throw new HttpError(400, 'O corpo da requisição deve ser um objeto JSON');
  return value;
}

const intParam = (v, def, min, max) => {
  const n = v == null ? def : Number(v);
  if (!Number.isInteger(n) || n < min || n > max) throw new HttpError(400, `Parâmetro fora do intervalo ${min}–${max}`);
  return n;
};

/**
 * Cria o servidor HTTP.
 * @param {{db: object, repos: object, sync?: SyncService, imagesDir?: string}} ctx
 */
export function createServer({ db, repos, sync = null, imagesDir = sync?.imagesDir ?? null, artDir = sync?.imagesDir ? path.join(path.dirname(sync.imagesDir), 'card-art') : null,
  cardsDir = null, downloadsCardsDir = null, rescanArt = async () => [] }) {
  const packs = packService(db, repos);
  // Proteção contra adivinhar o PIN: a cada 5 erros seguidos o perfil trava, e cada nova trava
  // dura o dobro da anterior (30 s, 1 min, 2 min... até 1 h). Só um acerto zera a contagem.
  // Fica no banco (tabela login_locks): reiniciar o servidor não zera a contagem.
  const failedLogins = {
    get: (k) => { const r = db.get('SELECT fails AS n, strikes, until_ms AS until FROM login_locks WHERE username = ?', [k]); return r ?? null; },
    delete: (k) => db.run('DELETE FROM login_locks WHERE username = ?', [k]),
    set: (k, v) => db.run(`INSERT INTO login_locks (username, fails, strikes, until_ms) VALUES (?, ?, ?, ?)
      ON CONFLICT(username) DO UPDATE SET fails = excluded.fails, strikes = excluded.strikes, until_ms = excluded.until_ms`, [k, v.n, v.strikes, v.until]),
    // nomes digitados que não existem também entram; limpa os que já não estão travados nem com erros
    prune: () => db.run('DELETE FROM login_locks WHERE fails = 0 AND until_ms < ? AND username NOT IN (SELECT LOWER(username) FROM users)', [Date.now()]),
    size: () => db.get('SELECT COUNT(*) AS n FROM login_locks').n,
  };
  // Limite de pedidos por IP para quem vem pela rede (o computador que hospeda não tem limite):
  // ações (POST) e criação de perfis. Janela fixa por IP; o mapa é limpo quando cresce demais.
  const RATE = { write: { max: 120, windowMs: 10e3 }, profiles: { max: 10, windowMs: 3600e3 } };
  // `write` fica na memória (janela curta); `profiles` fica no banco (tabela rate_limits).
  const dbHits = (kind) => ({
    get: (ip) => db.get('SELECT start_ms AS start, n FROM rate_limits WHERE kind = ? AND ip = ?', [kind, ip]) ?? undefined,
    set: (ip, h) => db.run(`INSERT INTO rate_limits (kind, ip, start_ms, n) VALUES (?, ?, ?, ?)
      ON CONFLICT(kind, ip) DO UPDATE SET start_ms = excluded.start_ms, n = excluded.n`, [kind, ip, h.start, h.n]),
    get size() { return db.get('SELECT COUNT(*) AS n FROM rate_limits WHERE kind = ?', [kind]).n; },
    prune: (cutoff) => db.run('DELETE FROM rate_limits WHERE kind = ? AND start_ms < ?', [kind, cutoff]),
  });
  const memHits = () => {
    const m = new Map();
    return { get: (ip) => m.get(ip), set: (ip, h) => m.set(ip, h), get size() { return m.size; },
      prune: (cutoff) => { for (const [k, v] of m) if (v.start < cutoff) m.delete(k); } };
  };
  const hits = { write: memHits(), profiles: dbHits('profiles') };
  const limited = (kind, req) => {
    if (isLocalRequest(req)) return;
    const ip = req.socket.remoteAddress ?? '?';
    const { max, windowMs } = RATE[kind];
    const map = hits[kind];
    const now = Date.now();
    let h = map.get(ip);
    if (!h || now - h.start >= windowMs) {
      if (map.size > 5000) map.prune(now - windowMs);
      h = { start: now, n: 0 };
    }
    h.n++;
    map.set(ip, h);
    if (h.n > max) {
      const wait = Math.ceil((h.start + windowMs - now) / 1000);
      throw new HttpError(429, kind === 'profiles'
        ? `Muitos perfis criados a partir deste aparelho. Tente de novo em ${wait >= 120 ? `${Math.ceil(wait / 60)} minutos` : `${wait} segundos`}.`
        : `Muitas ações seguidas deste aparelho. Espere ${wait} segundo${wait === 1 ? '' : 's'}.`);
    }
  };
  const viewCards = (ids) => {
    const view = cardViewer(repos, db, imagesDir);
    return ids.map((id) => { const c = repos.cards.get(id); return c ? view(c) : null; });
  };
  const withViews = (opening, userId = null) => {
    const views = viewCards(opening.items.map((i) => i.card_id));
    // Fase 6: carta da lista de desejos do jogador ganha o aviso na revelação
    const wished = userId ? repos.collection.wishedAmong(userId, opening.items.map((i) => i.card_id)) : new Set();
    return { ...opening, items: opening.items.map((it, i) => ({ ...it, card: views[i], sell_value: views[i] ? copyValue({ overall: views[i].overall, kind: views[i].kind }, opening.pack_id) : 0,
      ...(wished.has(it.card_id) ? { wished: true } : {}) })) };
  };
  const squads = squadServices(db, repos, packs);
  const fatal = fatalService(db, repos, squads);
  syncChallenges(db);
  const challenges = challengeService(db, repos, packs, squads);
  syncProgression(db);
  const progress = progressService(db, repos, packs);
  const rooms = roomService(db, repos, { squads, fatal });
  const championships = tournamentService(db, repos, rooms); // Fase 7: Rivals Championship
  const trades = tradeService(db, repos, { squads });
  // Fase 13: um relógio de fundo expira trocas paradas e encerra drafts de sala vencidos, mesmo
  // sem ninguém mexer na tela (as telas abertas recebem o aviso pelo WebSocket).
  const housekeeping = setInterval(() => {
    try {
      const n = trades.sweep() + rooms.closeExpiredDrafts().length;
      if (n) db.flush();
    } catch (err) { console.error('[manutenção]', err.message); }
  }, 30e3);
  housekeeping.unref?.();
  // Fatal entre amigos: tempo por jogada (quem estourou o prazo joga a melhor carta automaticamente)
  const moveClock = setInterval(() => {
    try { if (rooms.autoMoves().length) db.flush(); } catch (err) { console.error('[relógio do Fatal]', err.message); }
  }, 5e3);
  moveClock.unref?.();
  /** Junta as cartas (visão completa) a um objeto que lista card_ids. */
  const withCards = (obj) => {
    if (!obj) return obj;
    const ids = obj.card_ids ?? [];
    const views = viewCards(ids);
    return { ...obj, cards: Object.fromEntries(ids.map((id, i) => [id, views[i]])) };
  };
  const game = (fn) => { try { return fn(); } catch (e) { if (e instanceof PackError) throw new HttpError(e.status, e.message); if (/insuficientes/.test(e.message)) throw new HttpError(402, e.message); throw e; } };

  /** Rotas do jogo. Retorna {status, body} ou undefined quando a rota não é daqui. */
  async function gameRoutes(req, url, parts, method) {
    const auth = /^Bearer (.+)$/.exec(req.headers.authorization ?? '')?.[1] ?? null;
    const me = () => {
      const u = repos.users.userBySession(auth);
      if (!u) throw new HttpError(401, 'Entre com seu perfil para jogar');
      return u;
    };
    const route = `${method} /${parts.slice(1).join('/')}`;
    const progressOf = (uid) => Object.fromEntries(['football', 'basketball'].map((s) => {
      const p = repos.users.progress(uid, s);
      return [s, { coins: p.coins, xp: p.xp, level: p.level, daily_available: packs.dailyAvailable(uid, s), stats: repos.users.stats(uid, s) }];
    }));

    // Central de avisos (Etapa 6): o que está esperando o jogador nos dois esportes, com o link.
    // Carteira única (Rivals Credits): saldo e últimas transações
    if (route === 'GET /wallet') return { body: repos.users.wallet(me().id) };
    if (route === 'GET /notices') {
      const u = me();
      const SL = { football: 'futebol', basketball: 'basquete' };
      const out = [];
      for (const s of ['football', 'basketball']) {
        const name = s === 'football' ? 'Futebol' : 'Basquete';
        const push = (kind, n, text, href) => { if (n > 0) out.push({ sport: s, kind, count: n, text: `${name}: ${text}`, href }); };
        push('daily', packs.dailyAvailable(u.id, s) ? 1 : 0, 'bônus diário disponível', '#/');
        const ms = progress.missions(u.id, s);
        const mc = [...ms.daily.list, ...ms.weekly.list].filter((m) => m.status === 'claimable').length;
        push('missions', mc, `${mc} ${mc === 1 ? 'missão pronta' : 'missões prontas'} para resgatar`, `#/${SL[s]}/progresso`);
        const ac = progress.achievements(u.id, s).filter((a) => a.status === 'claimable').length;
        push('achievements', ac, `${ac} ${ac === 1 ? 'conquista' : 'conquistas'} para resgatar`, `#/${SL[s]}/progresso/conquistas`);
        const sc = ['team', 'nation', 'rarity', ...(s === 'football' ? ['league'] : [])].reduce((t, kind) => t + progress.sets(u.id, s, { kind, limit: 1 }).claimable, 0);
        push('sets', sc, `${sc} ${sc === 1 ? 'coleção completa' : 'coleções completas'} para resgatar`, `#/${SL[s]}/progresso/colecoes`);
        const lp = packs.levelPacksUnseen(u.id, s);
        push('level-packs', lp.length, lp.length === 1 ? `pacote ${lp[0].name} liberado no nível ${lp[0].min_level}` : `${lp.length} pacotes novos liberados pelo nível`, `#/${SL[s]}/pacotes`);
        const pk = packs.ownedPacks(u.id, s).length;
        push('packs', pk, `${pk} ${pk === 1 ? 'pacote guardado' : 'pacotes guardados'} para abrir`, `#/${SL[s]}/pacotes`);
        const inv = rooms.invites(u.id, s).length;
        push('invites', inv, `${inv} ${inv === 1 ? 'convite' : 'convites'} para sala`, `#/${SL[s]}/amigos`);
        const ci = championships.invites(u.id, s).length;
        push('championship-invites', ci, `${ci} ${ci === 1 ? 'convite' : 'convites'} para campeonato`, `#/${SL[s]}/amigos`);
        const tr = trades.list(u.id, s).filter((t) => (t.status === 'pending' && t.direction === 'in') || (t.status === 'accepted' && t.direction === 'out')).length;
        push('trades', tr, `${tr} ${tr === 1 ? 'troca esperando' : 'trocas esperando'} você`, `#/${SL[s]}/amigos`);
      }
      return { body: { total: out.reduce((t, x) => t + x.count, 0), notices: out } };
    }
    if (route === 'GET /titles') return { body: progress.titles(me().id) };
    if (route === 'POST /titles') {
      const u = me();
      const b = await readJson(req);
      const out = game(() => progress.setTitle(u.id, b.title == null ? null : String(b.title)));
      db.flush();
      return { body: out };
    }
    if (route === 'GET /profiles') return { body: repos.users.list().map((u) => ({ id: u.id, username: u.username, display_name: u.display_name })) };
    if (route === 'POST /profiles') {
      limited('profiles', req);
      const b = await readJson(req);
      let user;
      try { user = repos.users.create({ username: b.username, displayName: b.display_name, pin: String(b.pin ?? ''), startingCoins: packs.startingCoins() }); }
      catch (e) { throw new HttpError(400, /UNIQUE/.test(e.message) ? 'Esse nome de usuário já existe' : e.message); }
      const { token } = repos.users.login(user.username, String(b.pin));
      db.flush();
      return { status: 201, body: { user, token } };
    }
    if (route === 'POST /login') {
      const b = await readJson(req);
      const key = String(b.username ?? '').toLowerCase();
      const f = failedLogins.get(key);
      if (f && f.until > Date.now()) {
        const secs = Math.ceil((f.until - Date.now()) / 1000);
        throw new HttpError(429, `Muitas tentativas. Espere ${secs >= 120 ? `${Math.ceil(secs / 60)} minutos` : `${secs} segundos`}.`);
      }
      try {
        const out = repos.users.login(String(b.username ?? ''), String(b.pin ?? ''));
        failedLogins.delete(key);
        db.flush();
        return { body: out };
      } catch (e) {
        const n = (f?.n ?? 0) + 1;
        const strikes = (f?.strikes ?? 0) + (n >= 5 ? 1 : 0);
        if (failedLogins.size() > 5000) failedLogins.prune();
        failedLogins.set(key, { n: n >= 5 ? 0 : n, strikes, until: n >= 5 ? Date.now() + Math.min(3600e3, 30e3 * 2 ** (strikes - 1)) : 0 });
        db.flush();
        throw new HttpError(401, e.message);
      }
    }
    if (route === 'POST /logout') { if (auth) repos.users.logout(auth); return { body: { ok: true } }; }
    if (route === 'GET /me') { const u = me(); return { body: { user: { ...u, title_name: titleName(u.avatar?.title) }, progress: progressOf(u.id) } }; }

    if (route === 'POST /collection/sell') {
      const u = me();
      const b = await readJson(req);
      const out = game(() => packs.quickSell(u.id, b.user_card_ids));
      db.flush();
      return { body: out };
    }
    if (parts[1] === 'openings' && parts[2]) {
      const u = me();
      if (method === 'GET' && parts.length === 3) {
        const o = packs.opening(u.id, parts[2]);
        if (!o) throw new HttpError(404, 'Abertura não encontrada');
        return { body: withViews(o, u.id) };
      }
      if (method === 'POST' && parts[3] === 'pick' && parts.length === 4) {
        const b = await readJson(req);
        const out = game(() => packs.pick(u.id, parts[2], String(b.card_id ?? '')));
        db.flush();
        return { body: withViews(out, u.id) };
      }
    }

    // ---- Draft (Fase 6): ações sobre um draft existente
    if (parts[1] === 'drafts' && parts[2]) {
      const u = me();
      const id = parts[2];
      const act = parts[3] ?? '';
      if (method === 'GET' && parts.length === 3) return { body: withCards(game(() => squads.draft.get(u.id, id))) };
      if (method === 'POST' && parts.length === 4) {
        const b = await readJson(req);
        const run = {
          formation: () => squads.draft.chooseFormation(u.id, id, String(b.formation ?? '')),
          captain: () => squads.draft.chooseCaptain(u.id, id, String(b.card_id ?? '')),
          options: () => squads.draft.slotOptions(u.id, id, String(b.slot ?? '')),
          pick: () => squads.draft.pick(u.id, id, String(b.slot ?? ''), String(b.card_id ?? '')),
          swap: () => squads.draft.swap(u.id, id, String(b.a ?? ''), String(b.b ?? '')),
          finish: () => squads.draft.finish(u.id, id),
          abandon: () => squads.draft.abandon(u.id, id),
        }[act];
        if (run) { const out = game(run); db.flush(); return { body: withCards(out) }; }
        if (act === 'play') {
          const out = game(() => squads.draft.play(u.id, id));
          db.flush();
          return { body: { draft: withCards(out.draft), match: withCards(out.match), coins: out.coins } };
        }
      }
    }
    // ---- Liga (Etapa 4B): ações sobre uma temporada
    if (parts[1] === 'seasons' && parts[2] && parts.length === 4 && method === 'POST') {
      const u = me();
      if (parts[3] === 'abandon') { const out = game(() => squads.league.abandon(u.id, parts[2])); db.flush(); return { body: out }; }
      if (parts[3] === 'play') {
        const out = game(() => squads.league.play(u.id, parts[2]));
        db.flush();
        return { body: { league: out.league, match: out.match ? withCards(out.match) : null, coins: out.coins } };
      }
    }
    // ---- Fatal (Fase 8): ações sobre uma partida existente
    if (parts[1] === 'fatal' && parts[2]) {
      const u = me();
      const id = parts[2];
      if (method === 'GET' && parts.length === 3) return { body: withCards(game(() => fatal.get(u.id, id))) };
      if (method === 'POST' && parts[3] === 'play' && parts.length === 4) {
        const b = await readJson(req);
        const out = game(() => fatal.play(u.id, id, { card_id: String(b.card_id ?? ''), category: b.category == null ? null : String(b.category) }));
        db.flush();
        return { body: { game: withCards(out.game), coins: out.coins } };
      }
      if (method === 'POST' && parts[3] === 'abandon' && parts.length === 4) { const out = game(() => fatal.abandon(u.id, id)); db.flush(); return { body: withCards(out) }; }
    }
    // ---- Salas entre amigos (Fase 9)
    if (parts[1] === 'rooms' && parts[2]) {
      const u = me();
      const id = parts[2];
      if (method === 'GET' && parts.length === 3) {
        if (!rooms.canView(id, u.id)) throw new HttpError(404, 'Sala não encontrada');
        return { body: withCards(game(() => rooms.out(id, u.id))) };
      }
      if (method === 'POST' && parts.length === 4) {
        const b = await readJson(req);
        const run = {
          leave: () => rooms.leave(u.id, id),
          ready: () => rooms.ready(u.id, id, { ready: b.ready !== false, user_card_ids: Array.isArray(b.user_card_ids) ? b.user_card_ids : null }),
          start: () => rooms.start(u.id, id),
          play: () => rooms.play(u.id, id, { card_id: String(b.card_id ?? ''), category: b.category == null ? null : String(b.category) }),
          forfeit: () => rooms.forfeit(u.id, id),
          walkover: () => rooms.claimWalkover(u.id, id),
          close: () => rooms.closeDraft(u.id, id),
          chat: () => rooms.chat(u.id, id, b.text),
          'chat-delete': () => rooms.chatDelete(u.id, id, String(b.id ?? '')),
          mute: () => { if (!rooms.canView(id, u.id)) throw new HttpError(404, 'Sala não encontrada'); rooms.mute(u.id, String(b.user_id ?? ''), b.muted !== false); return rooms.out(id, u.id); },
          rematch: () => rooms.rematch(u.id, id),
          invite: () => rooms.invite(u.id, id, b.username),
        }[parts[3]];
        if (run) { const out = game(run); db.flush(); return { body: out.members ? withCards(out) : out }; }
      }
    }
    if (route === 'POST /rooms/spectate') {
      const u = me();
      const b = await readJson(req);
      const out = game(() => rooms.spectate(u.id, b.code));
      db.flush();
      return { body: withCards(out) };
    }
    // ---- Rivals Championship (Fase 7)
    if (route === 'POST /championships/join') {
      const u = me();
      const b = await readJson(req);
      const out = game(() => championships.join(u.id, b.code));
      db.flush();
      return { body: out };
    }
    if (parts[1] === 'championships' && parts[2] && parts[2] !== 'join') {
      const u = me();
      const id = parts[2];
      if (method === 'GET' && parts.length === 3) return { body: game(() => championships.out(id, u.id)) };
      if (method === 'POST' && parts.length === 4) {
        const b = await readJson(req);
        const run = {
          start: () => championships.start(u.id, id),
          leave: () => championships.leave(u.id, id),
          walkover: () => championships.walkover(u.id, id, b.match_id),
          invite: () => championships.invite(u.id, id, b.username),
        }[parts[3]];
        if (run) { const out = game(run); db.flush(); return { body: out }; }
      }
    }
    if (route === 'POST /rooms/join') {
      const u = me();
      const b = await readJson(req);
      const out = game(() => rooms.join(u.id, b.code));
      db.flush();
      return { body: withCards(out) };
    }
    // ---- Trocas (Fase 9)
    if (parts[1] === 'trades' && parts[2] && parts.length === 4 && method === 'POST') {
      const u = me();
      if (parts[3] === 'counter') {
        const b = await readJson(req);
        const out = game(() => trades.counter(u.id, parts[2], { offer: b.offer, request: b.request }));
        db.flush();
        return { body: withCards(out) };
      }
      const run = { accept: trades.accept, reject: trades.reject, cancel: trades.cancel, confirm: trades.confirm }[parts[3]];
      if (run) { const out = game(() => run.call(trades, u.id, parts[2])); db.flush(); return { body: withCards(out) }; }
    }

    // ---- Pacotes de recompensa guardados
    if (parts[1] === 'user-packs' && parts[2] && parts[3] === 'open' && parts.length === 4 && method === 'POST') {
      const u = me();
      const out = game(() => packs.openOwned(u.id, parts[2]));
      db.flush();
      return { body: withViews(out, u.id) };
    }
    if (parts[1] === 'matches' && parts[2] && parts.length === 3 && method === 'GET') {
      const u = me();
      return { body: withCards(game(() => squads.match.get(u.id, parts[2]))) };
    }

    if (!SPORTS.has(parts[1])) return undefined;
    const sport = parts[1];
    const sub0 = parts.slice(2).join('/');
    // "Só cartas com foto": esporte sem fotos suficientes fica fechado para jogar e abrir pacote
    if (method === 'POST' && (/^(league|draft|fatal|rooms)(\/|$)/.test(sub0) || sub0 === 'squad/match' || (parts[2] === 'packs' && parts[4] === 'open'))) {
      const st = artOnlyStatus(db, sport);
      if (st.closed) throw new HttpError(409, `O ${sport === 'football' ? 'futebol' : 'basquete'} abre quando tiver fotos de ${st.min} jogadores (agora: ${st.players_with_art}). Veja Perfil → Artes para saber onde colocar.`);
    }
    if (sub0 === 'league' || sub0 === 'league/history') {
      const u = me();
      if (method === 'GET' && sub0 === 'league') return { body: { config: squads.league.config(sport, u.id), current: squads.league.current(u.id, sport), current_draft: squads.league.current(u.id, sport, 'draft') } };
      if (method === 'GET' && sub0 === 'league/history') return { body: squads.league.history(u.id, sport) };
      if (method === 'POST' && sub0 === 'league') {
        const b = await readJson(req).catch(() => ({}));
        const out = game(() => squads.league.start(u.id, sport, { draftId: typeof b?.draft_id === 'string' ? b.draft_id : null })); db.flush(); return { status: 201, body: out };
      }
    }
    if (['draft', 'drafts', 'squad', 'squad/auto', 'squad/match'].includes(sub0)) {
      const u = me();
      if (method === 'GET' && sub0 === 'draft') return { body: { config: squads.draft.config(sport), current: withCards(squads.draft.current(u.id, sport)) } };
      if (method === 'POST' && sub0 === 'draft') {
        const b = await readJson(req).catch(() => ({}));
        const out = game(() => squads.draft.start(u.id, sport, { quick: b?.quick === true, kind: b?.kind === 'liga' ? 'liga' : null })); db.flush(); return { status: 201, body: withCards(out) };
      }
      if (method === 'GET' && sub0 === 'drafts') return { body: squads.draft.history(u.id, sport, { limit: intParam(url.searchParams.get('limit'), 20, 1, 100) }) };
      const sqOut = (sq) => withCards({ ...sq, card_ids: [...new Set(Object.values(sq.card_of))] });
      if (method === 'GET' && sub0 === 'squad') return { body: sqOut(squads.squad.get(u.id, sport)) };
      if (method === 'POST' && sub0 === 'squad') { const b = await readJson(req); const out = game(() => squads.squad.save(u.id, sport, b)); db.flush(); return { body: sqOut(out) }; }
      if (method === 'POST' && sub0 === 'squad/auto') { const b = await readJson(req); const out = game(() => squads.squad.auto(u.id, sport, String(b.formation ?? ''))); db.flush(); return { body: sqOut(out) }; }
      if (method === 'POST' && sub0 === 'squad/match') {
        const b = await readJson(req);
        const out = game(() => squads.squad.friendly(u.id, sport, String(b.difficulty ?? '')));
        db.flush();
        return { body: { match: withCards(out.match), coins: out.coins } };
      }
    }

    if (sub0 === 'fatal' || sub0 === 'fatal/history') {
      const u = me();
      if (method === 'GET' && sub0 === 'fatal') {
        return { body: { config: fatal.config(sport), rewarded_left: fatal.rewardedLeft(u.id, sport), current: withCards(fatal.current(u.id, sport)),
          ...(() => { const d = fatal.deckFor(u.id, sport); return { suggested: d.ids, suggested_from: d.from }; })() } };
      }
      if (method === 'GET' && sub0 === 'fatal/history') return { body: fatal.history(u.id, sport, { limit: intParam(url.searchParams.get('limit'), 10, 1, 50) }) };
      if (method === 'POST' && sub0 === 'fatal') {
        const b = await readJson(req);
        const out = game(() => fatal.start(u.id, sport, { difficulty: String(b.difficulty ?? ''), user_card_ids: Array.isArray(b.user_card_ids) ? b.user_card_ids : null }));
        db.flush();
        return { status: 201, body: withCards(out) };
      }
    }
    if (parts[2] === 'challenges') {
      const u = me();
      if (method === 'GET' && parts.length === 3) return { body: challenges.list(u.id, sport) };
      if (method === 'GET' && parts.length === 4 && parts[3] === 'groups') return { body: challenges.groups(u.id, sport) };
      if (method === 'POST' && parts.length === 5 && ['check', 'submit'].includes(parts[4])) {
        const b = await readJson(req);
        if (parts[4] === 'check') return { body: game(() => challenges.check(u.id, sport, parts[3], b.user_card_ids)) };
        const out = game(() => challenges.submit(u.id, sport, parts[3], b.user_card_ids));
        db.flush();
        return { body: out };
      }
    }
    // Progressão (Fase 10): nível, missões, conquistas, coleções de time, histórico.
    if (parts[2] === 'progress' && parts.length === 3 && method === 'GET') return { body: progress.overview(me().id, sport) };
    if (parts[2] === 'history' && parts.length === 3 && method === 'GET') return { body: progress.history(me().id, sport, { limit: url.searchParams.get('limit') }) };
    if (parts[2] === 'sets' && method === 'GET') {
      const u = me();
      if (parts.length === 3) return { body: game(() => progress.sets(u.id, sport, { q: url.searchParams.get('q') ?? '', limit: url.searchParams.get('limit'), kind: url.searchParams.get('kind') ?? 'team' })) };
      if (parts.length === 4) {
        const d = game(() => progress.setDetail(u.id, sport, decodeURIComponent(parts[3])));
        if (url.searchParams.get('views') !== '1') return { body: d };
        // álbum: numeração estável (overall, depois nome) e vagas em páginas, cada uma com a carta pronta para desenhar
        const sorted = [...d.players].sort((a, b) => b.overall - a.overall || a.name.localeCompare(b.name, 'pt') || a.player_id.localeCompare(b.player_id));
        const offset = intParam(url.searchParams.get('offset'), 0, 0, 1e6), limit = intParam(url.searchParams.get('limit'), 40, 1, 60);
        const page = sorted.slice(offset, offset + limit);
        const ids = page.map((p) => p.card_id).filter(Boolean);
        const views = viewCards(ids);
        const byId = new Map(ids.map((id, i) => [id, views[i]]));
        return { body: { ...d, players_total: sorted.length, offset, limit,
          players: page.map((p, i) => ({ ...p, number: offset + i + 1, card: p.card_id ? byId.get(p.card_id) ?? null : null })) } };
      }
    }
    if (method === 'POST' && parts.length === 5 && parts[4] === 'swap' && parts[2] === 'missions') {
      const out = game(() => progress.swapMission(me().id, sport, decodeURIComponent(parts[3])));
      db.flush();
      return { body: out };
    }
    if (method === 'POST' && parts.length === 5 && parts[4] === 'claim' && ['missions', 'achievements', 'sets'].includes(parts[2])) {
      const u = me();
      const id = decodeURIComponent(parts[3]);
      const run = { missions: () => progress.claimMission(u.id, sport, id), achievements: () => progress.claimAchievement(u.id, sport, id), sets: () => progress.claimSet(u.id, sport, id) }[parts[2]];
      const out = game(run);
      db.flush();
      return { body: out };
    }
    if (parts[2] === 'championships' && parts.length === 3) {
      const u = me();
      if (method === 'GET') {
        return { body: { list: championships.mine(u.id, sport), invites: championships.invites(u.id, sport),
          config: { ...mpConfig().championship, categories: categoriesOf(sport).map(({ key, name }) => ({ key, name })) } } };
      }
      if (method === 'POST') {
        const b = await readJson(req);
        const out = game(() => championships.create(u.id, { sport, name: b.name, size: b.size, move_seconds: b.move_seconds ?? null, format: b.format ?? 'mata-mata', game: b.game ?? 'fatal', rules: b.rules ?? null }));
        db.flush();
        return { status: 201, body: out };
      }
    }
    // retrospecto entre amigos (Multiplayer 2.0)
    if (parts[2] === 'rivals' && parts.length === 3 && method === 'GET') return { body: rooms.rivals(me().id, sport) };
    if (parts[2] === 'rooms' && parts.length === 3) {
      const u = me();
      if (method === 'GET') return { body: { config: rooms.config(), rooms: rooms.mine(u.id, sport), invites: rooms.invites(u.id, sport) } };
      if (method === 'POST') {
        const b = await readJson(req);
        const out = game(() => rooms.create(u.id, { sport, mode: String(b.mode ?? ''), max_players: b.max_players }));
        db.flush();
        return { status: 201, body: withCards(out) };
      }
    }
    if (parts[2] === 'trades' && parts.length === 3) {
      const u = me();
      if (method === 'GET') return { body: trades.list(u.id, sport).map(withCards) };
      if (method === 'POST') {
        const b = await readJson(req);
        const out = game(() => trades.offer(u.id, { sport, to: b.to, offer: b.offer, request: b.request, hours: b.hours ?? null }));
        db.flush();
        return { status: 201, body: withCards(out) };
      }
    }
    if (method === 'GET' && parts[2] === 'tradeable' && parts[3] && parts.length === 4) {
      me();
      const owner = repos.users.getByUsername(decodeURIComponent(parts[3]));
      if (!owner) throw new HttpError(404, 'Jogador não encontrado');
      const list = trades.tradeable(owner.id, sport);
      const views = viewCards(list.map((x) => x.card_id));
      return { body: list.map((x, i) => ({ ...x, card: views[i] })) };
    }
    if (method === 'GET' && parts[2] === 'user-packs' && parts.length === 3) return { body: packs.ownedPacks(me().id, sport).map((p) => ({ ...p, art_url: packArtUrl(cardsDir, sport, { id: p.pack_id, name: p.name }) })) };
    const sub = parts.slice(2).join('/');
    // Prompt Master: a embalagem usa a arte externa (pasta local) quando ela existe
    if (method === 'GET' && sub === 'packs') return { body: packs.shop(sport, repos.users.userBySession(auth)?.id ?? null, { markSeen: true }).map((p) => ({ ...p, art_url: packArtUrl(cardsDir, sport, p) })) };
    if (method === 'POST' && parts[2] === 'packs' && parts[3] && parts[4] === 'open' && parts.length === 5) {
      const u = me();
      const out = game(() => packs.open(u.id, sport, parts[3]));
      db.flush();
      return { body: withViews(out, u.id) };
    }
    if (method === 'GET' && sub === 'openings') {
      const u = me();
      return { body: packs.history(u.id, sport, { limit: intParam(url.searchParams.get('limit'), 20, 1, 100) }).map((o) => withViews(o, u.id)) };
    }
    if (method === 'POST' && sub === 'daily') {
      const u = me();
      const out = game(() => packs.daily(u.id, sport));
      db.flush();
      return { body: out };
    }
    if (method === 'GET' && sub === 'collection') {
      const u = me();
      const q = url.searchParams;
      const res = packs.collection(u.id, sport, { rarity: q.get('rarity') || null, q: q.get('q') || null, onlyDuplicates: q.get('dup') === '1',
        limit: intParam(q.get('limit'), 120, 1, 500), offset: intParam(q.get('offset'), 0, 0, 1e7) });
      const views = viewCards(res.rows.map((r) => r.card_id));
      return { body: {
        total: res.total,
        cards: res.rows.map((r, i) => ({ ...r, card: views[i], sell_value: views[i] ? sellValue({ overall: views[i].overall, kind: views[i].kind }) : 0 })),
        completion: repos.collection.completion(u.id, sport),
        by_rarity: packs.progressByRarity(u.id, sport),
      } };
    }
    if (method === 'GET' && sub === 'collection/missing') {
      const u = me();
      const q = url.searchParams;
      const ids = packs.missing(u.id, sport, { rarity: q.get('rarity') || null, limit: intParam(q.get('limit'), 60, 1, 300), offset: intParam(q.get('offset'), 0, 0, 1e7) });
      return { body: { cards: viewCards(ids) } };
    }
    // Fase 6: favoritos e lista de desejos (views=1 traz as cartas para a tela)
    if (method === 'GET' && sub === 'marks') {
      const u = me();
      const m = repos.collection.marks(u.id, sport);
      if (url.searchParams.get('views') !== '1') return { body: m };
      const ids = [...new Set([...m.fav, ...m.wish])];
      const views = viewCards(ids);
      const owned = new Set(ids.length ? db.all(`SELECT DISTINCT card_id FROM user_cards WHERE user_id = ? AND card_id IN (${ids.map(() => '?').join(',')})`, [u.id, ...ids]).map((r) => r.card_id) : []);
      return { body: { ...m, cards: Object.fromEntries(ids.map((id, i) => [id, views[i]]).filter(([, v]) => v)), owned: [...owned] } };
    }
    if (method === 'POST' && sub === 'marks') {
      const u = me();
      const b = await readJson(req);
      const card = typeof b.card_id === 'string' ? db.get('SELECT sport FROM cards WHERE id = ?', [b.card_id]) : null;
      if (!card) throw new HttpError(404, 'Carta não encontrada');
      if (card.sport !== sport) throw new HttpError(400, 'A carta é de outro esporte');
      let out;
      try { out = repos.collection.setMark(u.id, b.card_id, b.kind, b.on !== false); } catch (e) { if (e.status) throw new HttpError(e.status, e.message); throw e; }
      db.flush();
      return { body: out };
    }
    if (method === 'POST' && sub === 'collection/seen') {
      const u = me();
      const n = packs.markSeen(u.id, sport);
      db.flush();
      return { body: { updated: n } };
    }
    return undefined;
  }

  async function handle(req, res) {
    const url = new URL(req.url, 'http://localhost');
    const parts = url.pathname.split('/').filter(Boolean);
    const method = req.method;

    if (parts[0] === 'api' && method !== 'GET' && method !== 'HEAD') limited('write', req);

    // ------------------------------------------------------------ administração
    if (parts[0] === 'api' && parts[1] === 'admin') {
      if (!isLocalRequest(req)) throw new HttpError(403, 'Administração disponível apenas no computador que hospeda o servidor');
      const route = `${method} /${parts.slice(2).join('/')}`;
      if (route === 'GET /sync/status') {
        if (!sync) throw new HttpError(503, 'Serviço de atualização desativado');
        return send(res, 200, sync.status());
      }
      if (route === 'GET /sync/runs') return send(res, 200, repos.sync.list({ limit: intParam(url.searchParams.get('limit'), 50, 1, 500) }));
      if (method === 'GET' && parts[2] === 'sync' && parts[3] === 'runs' && parts[4] && parts[5] === 'changes') {
        const run = repos.sync.get(parts[4]);
        if (!run) throw new HttpError(404, 'Execução não encontrada');
        return send(res, 200, { run, changes: repos.sync.changes(parts[4]) });
      }
      if (route === 'POST /sync') {
        if (!sync) throw new HttpError(503, 'Serviço de atualização desativado');
        const body = await readJson(req);
        if (!SPORTS.has(body.sport)) throw new HttpError(400, 'Informe sport: football ou basketball');
        if (sync.current) throw new HttpError(409, `Já existe uma atualização em andamento (${sync.current.sport})`);
        // Roda em segundo plano; o andamento é consultado em /sync/status e /sync/runs.
        sync.run({ sport: body.sport, images: body.images !== false, trigger: 'manual' }).catch((e) => console.error('[sync]', e.message));
        return send(res, 202, { started: true, sport: body.sport });
      }
      if (route === 'GET /auto-update') {
        if (!sync) throw new HttpError(503, 'Serviço de atualização desativado');
        return send(res, 200, sync.getAuto());
      }
      if (route === 'PUT /auto-update') {
        if (!sync) throw new HttpError(503, 'Serviço de atualização desativado');
        try {
          return send(res, 200, sync.setAuto(await readJson(req)));
        } catch (e) {
          if (e instanceof HttpError) throw e;
          throw new HttpError(400, e.message);
        }
      }
      if (route === 'POST /import/players') {
        const body = await readJson(req);
        if (!SPORTS.has(body.sport)) throw new HttpError(400, 'Informe sport: football ou basketball');
        if (typeof body.content !== 'string' && !Array.isArray(body.content)) throw new HttpError(400, 'Envie o conteúdo CSV/JSON em "content"');
        try {
          const out = importPlayersTable(db, repos, body.content, {
            sport: body.sport, source: body.source ?? {}, format: body.format ?? null,
            allowPartial: !!body.allow_partial, deactivateMissing: !!body.deactivate_missing,
          });
          db.flush();
          return send(res, 200, out);
        } catch (e) {
          throw new HttpError(400, e.message, e.details);
        }
      }
      // ---- cartas (Fase 3) ----
      const badRequest = (fn) => { try { return fn(); } catch (e) { throw new HttpError(400, e.message, e.stats ? { stats: e.stats } : e.details); } };
      if (route === 'POST /cards/generate') {
        const body = await readJson(req);
        if (!SPORTS.has(body.sport)) throw new HttpError(400, 'Informe sport: football ou basketball');
        const out = badRequest(() => generateBaseCards(db, repos, body.sport, { seasonId: body.season_id ?? null }));
        db.flush();
        return send(res, 200, out);
      }
      if (route === 'POST /cards/import') {
        const body = await readJson(req);
        if (!SPORTS.has(body.sport)) throw new HttpError(400, 'Informe sport: football ou basketball');
        if (typeof body.content !== 'string') throw new HttpError(400, 'Envie o conteúdo CSV/JSON em "content"');
        const out = badRequest(() => importCards(db, repos, body.content, {
          sport: body.sport, format: body.format ?? null, preset: body.preset ?? 'generic', source: body.source ?? {},
          evidence: body.evidence ?? null, gameVersion: body.game_version ?? null, seasonId: body.season_id ?? null,
          allowPartial: !!body.allow_partial, columns: body.columns ?? null,
        }));
        db.flush();
        return send(res, 200, out);
      }
      if (route === 'POST /cards/manual') {
        const body = await readJson(req);
        if (!SPORTS.has(body.sport)) throw new HttpError(400, 'Informe sport: football ou basketball');
        const out = badRequest(() => createManualCard(db, repos, body));
        db.flush();
        return send(res, 200, out);
      }
      if (route === 'GET /cards/reviews') {
        const sport = url.searchParams.get('sport');
        if (!SPORTS.has(sport)) throw new HttpError(400, 'Informe sport');
        return send(res, 200, repos.cards.listReviews(sport, { status: url.searchParams.get('status') ?? 'pending',
          limit: intParam(url.searchParams.get('limit'), 100, 1, 1000), offset: intParam(url.searchParams.get('offset'), 0, 0, 1e7) }));
      }
      if (method === 'POST' && parts[2] === 'cards' && parts[3] === 'reviews' && parts[4] && parts.length === 5) {
        const body = await readJson(req);
        const out = badRequest(() => resolveReview(db, repos, parts[4], { action: body.action, playerId: body.player_id ?? null }));
        db.flush();
        return send(res, 200, out);
      }
      if (route === 'GET /promotions') {
        const sport = url.searchParams.get('sport');
        if (!SPORTS.has(sport)) throw new HttpError(400, 'Informe sport');
        return send(res, 200, repos.promotions.list(sport));
      }
      if (route === 'POST /promotions') {
        const body = await readJson(req);
        const out = badRequest(() => repos.promotions.create(body));
        db.flush();
        return send(res, 201, out);
      }
      if (method === 'POST' && parts[2] === 'promotions' && parts[3] && parts[4] === 'apply' && parts.length === 5) {
        const out = badRequest(() => applyPromotion(db, repos, parts[3]));
        db.flush();
        return send(res, 200, out);
      }
      if (route === 'GET /images/rejections') return send(res, 200, repos.images.rejections({ limit: intParam(url.searchParams.get('limit'), 200, 1, 2000) }));
      throw new HttpError(404, 'Rota de administração não encontrada');
    }

    // ------------------------------------------------------------ jogo (Fase 5): perfis, loja, coleção
    if (parts[0] === 'api') {
      const out = await gameRoutes(req, url, parts, method);
      if (out !== undefined) return send(res, out.status ?? 200, out.body);
    }

    // tela Artes (Etapa 4): ligar e apagar mudam arquivos do computador, então vêm antes da trava de GET
    if (url.pathname === '/api/card-art/link' && req.method === 'POST') {
      if (!isLocalRequest(req)) throw new HttpError(403, 'Só dá para ligar artes no computador onde o jogo está instalado');
      if (!artDir) throw new HttpError(404, 'Pasta de artes indisponível');
      const b = await readJson(req);
      if (!Number.isInteger(b.import_id) || typeof b.player_id !== 'string' || typeof b.arquivo !== 'string') throw new HttpError(400, 'Dados inválidos');
      try {
        const out = await linkPending(db, { artDir, importId: b.import_id, arquivo: b.arquivo, playerId: b.player_id });
        db.flush();
        return send(res, 200, out);
      } catch (e) { if (e.status) throw new HttpError(e.status, e.message); throw e; }
    }
    // Zerar moedas e cartas de todos os perfis (mantém os perfis). Só neste computador, com a palavra de confirmação.
    if (url.pathname === '/api/economy/reset' && req.method === 'POST') {
      if (!isLocalRequest(req)) throw new HttpError(403, 'Só dá para zerar no computador onde o jogo está instalado');
      const b = await readJson(req).catch(() => ({}));
      if (b.confirm !== 'ZERAR') throw new HttpError(400, 'Digite ZERAR para confirmar');
      const out = resetEconomy(db, { startingCoins: packs.startingCoins() });
      return send(res, 200, { ...out, backup: out.backup ? path.basename(out.backup) : null });
    }
    // Tela Artes (Etapa 6, parte 34): regra "só cartas com foto", abrir a pasta das fotos e procurar agora.
    if (['/api/card-art/mode', '/api/card-art/open-folder', '/api/card-art/rescan'].includes(url.pathname) && req.method === 'POST') {
      if (!isLocalRequest(req)) throw new HttpError(403, 'Só dá para fazer isso no computador onde o jogo está instalado');
      const b = await readJson(req).catch(() => ({}));
      if (url.pathname === '/api/card-art/mode') {
        try { setArtOnlyMode(db, b.mode); } catch (e) { throw new HttpError(e.status ?? 400, e.message); }
        db.flush();
        return send(res, 200, { mode: b.mode, art_only: Object.fromEntries(['football', 'basketball'].map((sp) => [sp, artOnlyStatus(db, sp)])) });
      }
      if (url.pathname === '/api/card-art/open-folder') {
        // só as pastas conhecidas do jogo (nada vem do pedido além do nome da pasta)
        const dir = { futebol: cardsDir && path.join(cardsDir, 'futebol'), basquete: cardsDir && path.join(cardsDir, 'basquete'), extensao: downloadsCardsDir,
          'embalagens-futebol': packArtDir(cardsDir, 'football'), 'embalagens-basquete': packArtDir(cardsDir, 'basketball') }[b.which];
        if (!dir) throw new HttpError(400, 'Pasta desconhecida');
        fs.mkdirSync(dir, { recursive: true });
        openFolder(dir);
        return send(res, 200, { opened: dir });
      }
      const got = await rescanArt();
      return send(res, 200, { imported: got.reduce((t, x) => t + (x.importadas ?? 0), 0), positions: got.reduce((t, x) => t + (x.posicoes ?? 0), 0), items: got.length });
    }
    if (url.pathname === '/api/card-art/choose' && req.method === 'POST') {
      // a arte vale para todo mundo que joga neste computador: só quem está nesta máquina escolhe
      if (!isLocalRequest(req)) throw new HttpError(403, 'Só dá para escolher a arte no computador onde o jogo está instalado');
      const b = await readJson(req);
      if (typeof b.card_id !== 'string' || !(b.art_id === null || Number.isInteger(b.art_id))) throw new HttpError(400, 'Dados inválidos');
      try {
        const out = chooseArt(db, b.card_id, b.art_id);
        db.flush();
        return send(res, 200, out);
      } catch (e) { if (e.status) throw new HttpError(e.status, e.message); throw e; }
    }
    if (parts[0] === 'api' && parts[1] === 'card-art' && /^\d+$/.test(parts[2] ?? '') && parts.length === 3 && req.method === 'DELETE') {
      // apagar arte mexe nos arquivos do computador: só de quem está nesta máquina (não de amigos na rede)
      if (!isLocalRequest(req)) throw new HttpError(403, 'Só dá para apagar artes no computador onde o jogo está instalado');
      if (!artDir) throw new HttpError(404, 'Arte não encontrada');
      const n = removeCardArt(db, { artDir, id: Number(parts[2]) });
      if (!n) throw new HttpError(404, 'Arte não encontrada');
      db.flush();
      return send(res, 200, { removed: n });
    }
    if (method !== 'GET') throw new HttpError(405, 'Método não suportado');

    // Endereços desta máquina na rede local: é o que os amigos abrem no navegador (Fase 9).
    if (url.pathname === '/api/network') {
      // hosting=false: o servidor só aceita conexões deste computador (aplicativo fora do modo "Hospedar para amigos")
      const port = req.socket.localPort;
      const bound = server.address()?.address;
      const hosting = bound !== '127.0.0.1' && bound !== '::1';
      // local: este pedido veio do próprio computador (as telas de importação e revisão só valem aqui)
      return send(res, 200, { port, hosting, local: isLocalRequest(req), lan: hosting ? lanAddresses(port) : [] });
    }
    if (url.pathname === '/api/health') {
      const schema = db.get('SELECT MAX(version) AS v FROM schema_migrations')?.v ?? 0;
      return send(res, 200, {
        ok: true,
        schemaVersion: schema,
        sports: Object.fromEntries(
          [...SPORTS].map((s) => [s, { players: repos.players.count(s), cards: repos.cards.count(s), season: repos.catalog.currentSeason(s)?.label ?? null }]),
        ),
      });
    }
    // /api/:sport/rarities | seasons | players | teams
    if (parts[0] === 'api' && SPORTS.has(parts[1]) && parts.length === 3) {
      const sport = parts[1];
      if (parts[2] === 'rarities') return send(res, 200, repos.catalog.listRarities(sport));
      if (parts[2] === 'seasons') return send(res, 200, repos.catalog.listSeasons(sport));
      if (parts[2] === 'teams') return send(res, 200, repos.players.listTeams(sport));
      if (parts[2] === 'evolutions') return send(res, 200, repos.evolutions.list(sport));
      if (parts[2] === 'attributes') return send(res, 200, attributeCatalog()[sport]);
      if (parts[2] === 'styles') return send(res, 200, stylesFor(sport, repos));
      if (parts[2] === 'leagues') return send(res, 200, db.all('SELECT id, name, short_name FROM leagues WHERE sport = ? ORDER BY name', [sport]));
      if (parts[2] === 'cards') {
        const q = url.searchParams;
        const num = (k) => (q.get(k) != null && q.get(k) !== '' && Number.isFinite(Number(q.get(k))) ? Number(q.get(k)) : null);
        const str = (k) => q.get(k) || null;
        // filtro de posição pela carta (parte 33): resolve a posição efetiva das cartas de quem tem posição na arte
        const positionByArt = str('position') ? positionFilterByArt(db, sport, str('position')) : null;
        const out = repos.cards.search(sport, {
          positionByArt,
          rarityId: str('rarity'), seasonId: str('season'), origin: str('origin'), kind: str('kind'), playerId: str('player'),
          teamId: str('team'), leagueId: str('league'), nationId: str('nation'), position: str('position'), q: str('q'), withPhoto: q.get('photo') === '1',
          sort: str('sort') ?? 'overall', minOverall: num('min'), maxOverall: num('max'),
          currentOnly: q.get('versions') !== 'all', limit: intParam(q.get('limit'), 50, 1, 500), offset: intParam(q.get('offset'), 0, 0, 1e7),
          extraSql: artOnlyClause(db, sport, 'c.player_id', 'c.overall'), // só cartas com foto (quando a regra vale)
        });
        const view = cardViewer(repos, db, imagesDir);
        return send(res, 200, { total: out.total, cards: out.cards.map(view), stats: repos.cards.stats(sport) });
      }
      if (parts[2] === 'players') {
        const q = url.searchParams;
        return send(res, 200, {
          total: repos.players.count(sport),
          players: repos.players.list(sport, {
            activeOnly: q.get('active') !== 'all',
            search: q.get('q') || null,
            limit: intParam(q.get('limit'), 50, 1, 500),
            offset: intParam(q.get('offset'), 0, 0, 1e7),
          }),
        });
      }
    }
    if (parts[0] === 'api' && parts[1] === 'players' && parts[2] && parts.length === 3) {
      const p = repos.players.get(parts[2]);
      if (!p) throw new HttpError(404, 'Jogador não encontrado');
      const image = repos.images.current(p.id);
      return send(res, 200, {
        ...p,
        source: repos.catalog.getDataSource(p.source_id),
        image: image && { id: image.id, url: `/api/images/${image.id}`, author: image.author, license: image.license, license_url: image.license_url, attribution: image.attribution, description_url: image.description_url, version: image.version },
        history: repos.players.history(p.id),
        cards: repos.cards.search(p.sport, { playerId: p.id, limit: 100 }).cards.map(cardViewer(repos, db, imagesDir)),
      });
    }
    if (parts[0] === 'api' && parts[1] === 'cards' && parts[2] && parts.length === 3) {
      const c = repos.cards.get(parts[2]);
      if (!c) throw new HttpError(404, 'Carta não encontrada');
      const lineage = repos.cards.lineage(c.id).slice(1).map((x) => ({ id: x.id, overall: x.overall, kind: x.kind, origin: x.origin, version_label: x.version_label, created_at: x.created_at }));
      const later = db.all('SELECT id, overall, kind, origin, version_label, created_at FROM cards WHERE parent_card_id = ? ORDER BY created_at, id', [c.id]);
      const season = repos.catalog.getSeason(c.season_id);
      return send(res, 200, {
        ...cardViewer(repos, db, imagesDir)(c),
        rarity: repos.catalog.getRarity(c.rarity_id),
        season: season && { id: season.id, label: season.label },
        evidence: c.evidence ?? {},
        rating_model: c.rating_model,
        rating_inputs: c.rating_inputs ?? null,
        physical: c.physical ?? {},
        source: repos.catalog.getDataSource(c.source_id),
        source_record_id: c.source_record_id ?? null,
        source_updated_at: c.source_updated_at ?? null,
        imported_at: c.imported_at ?? null,
        previous_versions: lineage,
        derived_cards: later,
      });
    }
    if (parts[0] === 'api' && parts[1] === 'images' && /^\d+$/.test(parts[2] ?? '') && (parts.length === 3 || (parts.length === 4 && parts[3] === 'cut'))) {
      const img = repos.images.get(Number(parts[2]));
      if (!img?.local_path || !imagesDir) throw new HttpError(404, 'Imagem não encontrada');
      const orig = path.resolve(imagesDir, img.local_path);
      const abs = parts[3] === 'cut' ? cutoutPath(orig) : orig;
      if (!abs.startsWith(path.resolve(imagesDir) + path.sep) || !fs.existsSync(abs)) throw new HttpError(404, 'Imagem não encontrada');
      res.writeHead(200, {
        'Content-Type': IMAGE_TYPES[path.extname(abs).toLowerCase()] ?? 'application/octet-stream',
        'Cache-Control': 'public, max-age=86400',
        'X-Image-License': encodeURIComponent(img.license ?? ''),
        'X-Image-Author': encodeURIComponent(img.author ?? ''),
        ...(parts[3] === 'cut' ? { 'X-Image-Modified': 'background-removed' } : {}),
      });
      return fs.createReadStream(abs).pipe(res);
    }
    // Prompt Master, Entrega 1: arte externa das embalagens (pasta local minhas-cartas/embalagens)
    if (url.pathname === '/api/pack-art' && req.method === 'GET') {
      const cfg = packArtConfig();
      const sportOut = (sp) => packs.shop(sp, null).map((p) => {
        const hit = findPackArt(cardsDir, sp, p);
        return { id: p.id, name: p.name, names: namesFor(sp, p), file: hit?.file ?? null, art_url: hit ? packArtUrl(cardsDir, sp, p) : null };
      });
      return send(res, 200, { spec: cfg.spec, demo: cfg.demo, series_rule: cfg.series,
        folders: isLocalRequest(req) ? { football: packArtDir(cardsDir, 'football'), basketball: packArtDir(cardsDir, 'basketball') } : null,
        football: sportOut('football'), basketball: sportOut('basketball') });
    }
    if (parts[0] === 'pack-art' && parts.length === 3 && req.method === 'GET') {
      const abs = packArtFile(cardsDir, parts[1], decodeURIComponent(parts[2]));
      if (!abs) throw new HttpError(404, 'Arte de embalagem não encontrada');
      res.writeHead(200, { 'Content-Type': IMAGE_TYPES[path.extname(abs).toLowerCase()] ?? 'application/octet-stream', 'Cache-Control': 'private, max-age=86400' });
      return fs.createReadStream(abs).pipe(res);
    }
    if (url.pathname === '/api/card-art/choices' && req.method === 'GET') {
      const out = artChoices(db, url.searchParams.get('card') ?? '');
      if (!out) throw new HttpError(404, 'Carta não encontrada');
      return send(res, 200, out);
    }
    if (url.pathname === '/api/card-art/manage' && req.method === 'GET') {
      const sp = url.searchParams.get('sport');
      if (!SPORTS.has(sp)) throw new HttpError(400, 'Esporte inválido');
      return send(res, 200, manageData(db, { sport: sp, q: (url.searchParams.get('q') ?? '').slice(0, 60),
        limit: Math.min(200, Math.max(1, Number(url.searchParams.get('limit')) || 60)), offset: Math.max(0, Number(url.searchParams.get('offset')) || 0) }));
    }
    if (url.pathname === '/api/card-art/players' && req.method === 'GET') {
      const sp = url.searchParams.get('sport');
      if (!SPORTS.has(sp)) throw new HttpError(400, 'Esporte inválido');
      return send(res, 200, { players: searchPlayers(db, sp, (url.searchParams.get('q') ?? '').trim().slice(0, 60)) });
    }
    if (url.pathname === '/api/card-art') {
      const rows = db.all('SELECT sport, COUNT(*) AS n, COUNT(DISTINCT player_id) AS players FROM card_art GROUP BY sport');
      return send(res, 200, { counts: Object.fromEntries(rows.map((r) => [r.sport, r.n])), players: Object.fromEntries(rows.map((r) => [r.sport, r.players])),
        art_only: Object.fromEntries(['football', 'basketball'].map((sp) => [sp, artOnlyStatus(db, sp)])),
        // caminhos das pastas só para quem está neste computador (têm o nome do usuário do Windows)
        folders: isLocalRequest(req) ? { futebol: cardsDir && path.join(cardsDir, 'futebol'), basquete: cardsDir && path.join(cardsDir, 'basquete'), extensao: downloadsCardsDir } : null,
        note: 'Artes importadas pelo usuário de uma pasta local; uso local, não são dados oficiais.' });
    }
    if (parts[0] === 'api' && parts[1] === 'card-art' && /^\d+$/.test(parts[2] ?? '') && parts.length === 3) {
      // Arte de carta importada pelo usuário (uso local): servida só desta pasta de dados.
      const a = db.get('SELECT * FROM card_art WHERE id = ?', [Number(parts[2])]);
      if (!a || !artDir) throw new HttpError(404, 'Arte não encontrada');
      const abs = path.resolve(artDir, a.local_path);
      if (!abs.startsWith(path.resolve(artDir) + path.sep) || !fs.existsSync(abs)) throw new HttpError(404, 'Arte não encontrada');
      res.writeHead(200, {
        'Content-Type': IMAGE_TYPES[path.extname(abs).toLowerCase()] ?? 'application/octet-stream',
        'Cache-Control': 'private, max-age=86400',
        'X-Art-Source': encodeURIComponent(a.source_label ?? ''),
      });
      return fs.createReadStream(abs).pipe(res);
    }
    if (url.pathname === '/api/sources') return send(res, 200, repos.catalog.listDataSources());
    if (parts[0] !== 'api') return serveStatic(res, url.pathname);
    throw new HttpError(404, 'Rota não encontrada');
  }

  const server = http.createServer((req, res) => {
    handle(req, res).catch((err) => {
      if (err instanceof HttpError) return send(res, err.status, { error: err.message, ...(err.details ? { details: err.details } : {}) });
      console.error('[http]', err);
      return send(res, 500, { error: 'Erro interno' });
    });
  });
  // Tempo real (Fase 9): salas e trocas por WebSocket em /ws. O banco é gravado após cada mudança.
  attachHub(server, { repos, rooms, trades, decorate: withCards });
  rooms.onChange(() => db.flush());
  server.on('close', () => { clearInterval(housekeeping); clearInterval(moveClock); });
  server.services = { rooms, trades }; // para testes e manutenção
  return server;
}

/** Endereços IPv4 desta máquina na rede local, no formato que os amigos abrem no navegador. */
export function lanAddresses(port) {
  return Object.values(os.networkInterfaces()).flat()
    .filter((n) => n && n.family === 'IPv4' && !n.internal).map((n) => `http://${n.address}:${port}`);
}

/** Abre uma pasta no gerenciador de arquivos (Explorer, Finder ou o do Linux). Falha em silêncio. */
function openFolder(dir) {
  const [cmd, args] = process.platform === 'win32' ? ['explorer.exe', [dir]] : process.platform === 'darwin' ? ['open', [dir]] : ['xdg-open', [dir]];
  try { const child = spawn(cmd, args, { detached: true, stdio: 'ignore', windowsHide: false }); child.on('error', () => {}); child.unref(); } catch {}
}

/** Abre o navegador padrão (Windows, macOS ou Linux). Falha em silêncio: o endereço já foi mostrado. */
function openBrowser(url) {
  // Windows: rundll32 (FileProtocolHandler) abre o navegador padrão de forma confiável; se falhar,
  // tenta "cmd /c start" e por último o explorer.
  const tries = process.platform === 'win32'
    ? [['rundll32', ['url.dll,FileProtocolHandler', url]], ['cmd', ['/c', 'start', '""', url]], ['explorer.exe', [url]]]
    : process.platform === 'darwin' ? [['open', [url]]] : [['xdg-open', [url]]];
  const attempt = (i) => {
    if (i >= tries.length) return;
    try {
      const child = spawn(tries[i][0], tries[i][1], { detached: true, stdio: 'ignore', windowsHide: true, windowsVerbatimArguments: tries[i][0] === 'cmd' });
      child.on('error', () => attempt(i + 1));
      child.on('exit', (code) => { if (code && tries[i][0] !== 'explorer.exe') attempt(i + 1); });
      child.unref();
    } catch { attempt(i + 1); }
  };
  attempt(0);
  console.log(`Abrindo o navegador em ${url}`);
}

/**
 * Sobe o jogo completo (banco em arquivo, seed, artes da pasta do usuário, loja, atualização automática).
 * Usado pelo `npm start`/"Jogar Draft Rivals.bat" (main abaixo) e pelo aplicativo de Windows (electron/main.mjs).
 * @param {object} [o]
 * @param {number} [o.port] 0 = porta livre qualquer
 * @param {string} [o.host] '0.0.0.0' = amigos na rede entram; '127.0.0.1' = só este computador
 * @param {string} [o.dataDir] pasta do banco, fotos e artes (padrão: KJH_DATA_DIR ou ./data)
 * @param {string} [o.cardsDir] pasta minhas-cartas lida na abertura
 * @param {string} [o.downloadsCardsDir] pasta onde a extensão "Baixar Cartas" salva, lida na abertura
 *   (padrão: KJH_DOWNLOADS_CARDS_DIR ou Downloads/2kdb-cartas; vazio = não lê)
 * @param {boolean} [o.autoSync] atualização automática de jogadores (padrão: sim)
 * @returns {Promise<{ url: string, port: number, host: string, lan: string[], dataDir: string, close: () => Promise<void> }>}
 */
const ART_RESCAN_MS = Number(process.env.KJH_ART_RESCAN_MS) || 120_000;

export async function startServer({ port = 7777, host = '0.0.0.0', dataDir = path.dirname(DEFAULT_DB_FILE), cardsDir = process.env.KJH_CARDS_DIR || fileURLToPath(new URL('../minhas-cartas/', import.meta.url)), downloadsCardsDir = process.env.KJH_DOWNLOADS_CARDS_DIR ?? path.join(os.homedir(), 'Downloads', '2kdb-cartas'), autoSync = true } = {}) {
  fs.mkdirSync(dataDir, { recursive: true });
  const { db, repos } = await openDatabase({ file: path.join(dataDir, 'kjh.sqlite') });
  const sync = new SyncService({ db, repos, dataDir });
  sync.applySeedsIfEmpty(); // funciona offline: dados reais do seed embutido
  sync.ensureBaseCards(); // cartas base estimadas (modelo KJH) se ainda não existirem
  const retired = applyLegendReview(db); // curadoria das lendas (server/catalog/legends-review.json)
  if (retired) console.log(`[lendas] ${retired} carta(s) de lenda excluída(s) pela curadoria saíram dos pacotes`);
  // Artes de carta deixadas em minhas-cartas/basquete ou minhas-cartas/futebol (.zip ou pasta):
  // importadas uma única vez, ficam guardadas em <dados>/card-art. Uso local; a pasta fica fora do git.
  try {
    const { autoImportInbox, autoImportDownloads } = await import('./images/cardart.js');
    const artDir = path.join(dataDir, 'card-art');
    const got = await autoImportInbox(db, { inboxDir: cardsDir, artDir });
    // e as que a extensão "Baixar Cartas" salvou em Downloads/2kdb-cartas/<jogo> (sem precisar mover nada)
    const fromExt = await autoImportDownloads(db, { downloadsDir: downloadsCardsDir, artDir });
    // fase 2a: arte com overall vira carta própria (uma vez por arte)
    for (const sp of ['football', 'basketball']) syncArtCards(db, repos, sp);
    db.flush();
  } catch (err) { console.error('[artes] falha na importação automática:', err.message); }
  syncPackDefinitions(db); // loja de pacotes (server/catalog/packs.json)
  if (autoSync) sync.startAuto();
  // Com o jogo aberto, confere a pasta da extensão a cada 2 minutos: as cartas que ela baixar em
  // segundo plano entram sem precisar fechar e abrir o jogo.
  // Primeira abertura desta versão: "só cartas com foto" (KJH_ART_ONLY=auto mantém o modo antigo, ex.: testes).
  if (!db.get("SELECT 1 FROM settings WHERE key = 'art_only_mode'")) { setArtOnlyMode(db, process.env.KJH_ART_ONLY === 'auto' ? 'auto' : 'sempre'); db.flush(); }
  // Uma vez (18/12/2026): quem ficou em "mostrar também as cartas sem foto" mas já tem fotos para jogar
  // volta para "só cartas com foto" (o usuário quer só os jogadores com foto; o botão de liberar era
  // para um computador sem fotos). Sem fotos suficientes, nada muda.
  if (process.env.KJH_ART_ONLY !== 'auto' && !db.get("SELECT 1 FROM settings WHERE key = 'art_only_fix_20261218'")) {
    const enough = ['football', 'basketball'].some((sp) => artOnlyStatus(db, sp).players_with_art >= ART_ONLY_MIN_TO_PLAY);
    if (enough && artOnlyMode(db) === 'auto') setArtOnlyMode(db, 'sempre');
    db.run("INSERT INTO settings (key, value_json) VALUES ('art_only_fix_20261218', 'true')");
    db.flush();
  }
  // Relê minhas-cartas e a pasta da extensão (só o que é novo). Usada no relógio e no botão "Procurar fotos agora".
  let artBusy = null;
  const rescanArt = () => artBusy ?? (artBusy = (async () => {
    try {
      const { autoImportInbox, autoImportDownloads } = await import('./images/cardart.js');
      const artDir = path.join(dataDir, 'card-art');
      const got = [...(cardsDir ? await autoImportInbox(db, { inboxDir: cardsDir, artDir }) : []),
        ...(downloadsCardsDir ? await autoImportDownloads(db, { downloadsDir: downloadsCardsDir, artDir }) : [])];
      if (got.length) {
        for (const sp of ['football', 'basketball']) syncArtCards(db, repos, sp);
        db.flush();
      }
      return got;
    } catch (err) { console.error('[artes] falha ao ler as pastas de fotos:', err.message); return []; } finally { artBusy = null; }
  })());
  const artTimer = setInterval(rescanArt, ART_RESCAN_MS);
  artTimer.unref?.();
  const server = createServer({ db, repos, sync, cardsDir, downloadsCardsDir, rescanArt });
  try {
    await new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(port, host, () => { server.off('error', reject); resolve(); });
    });
  } catch (err) { // porta ocupada etc.: não deixa o banco aberto
    sync.stopAuto();
    db.close();
    throw err;
  }
  const realPort = server.address().port;
  let closed = false;
  const close = async () => {
    if (closed) return;
    closed = true;
    if (artTimer) clearInterval(artTimer);
    sync.stopAuto();
    server.closeAllConnections?.();
    await new Promise((r) => server.close(() => r()));
    db.close(); // grava o banco em disco
  };
  return { url: `http://localhost:${realPort}`, port: realPort, host, lan: host === '0.0.0.0' ? lanAddresses(realPort) : [], dataDir, close };
}

async function main() {
  const app = await startServer({ port: Number(process.env.PORT || 7777), host: process.env.HOST || '0.0.0.0' });
  console.log(`Draft Rivals rodando em ${app.url}${app.host === '0.0.0.0' ? ' (amigos na mesma rede: http://IP-DESTE-PC:' + app.port + ')' : ''}`);
  // "Jogar Draft Rivals.bat" define KJH_OPEN=1: o próprio servidor abre o navegador quando está pronto.
  if (process.env.KJH_OPEN === '1') openBrowser(app.url);
  const shutdown = async () => {
    await app.close().catch(() => {});
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
  // Windows: fechar a janela do console (SIGHUP) ou Ctrl+Break (SIGBREAK) também salvam antes de sair.
  if (process.platform === 'win32') { process.on('SIGHUP', shutdown); process.on('SIGBREAK', shutdown); }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
