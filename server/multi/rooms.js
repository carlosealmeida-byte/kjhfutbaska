// Salas entre amigos (Fase 9): código de 5 letras, participantes, limite, prontidão e início.
//
// Modos:
// - draft: todos montam um draft com a MESMA semente (mesmas opções nas mesmas posições);
//   quando todos entregam o time, a sala fecha com o ranking por pontos (overall + química)
//   e prêmio em moedas por colocação.
// - fatal: 1 contra 1 com o baralho de cada um (7 cartas da coleção). Quem escolhe a categoria
//   alterna; a carta de quem escolheu fica escondida até o outro responder.
//
// Toda mudança aumenta state_version; o hub de WebSocket envia o estado novo a quem está na sala,
// e quem reconecta manda a última versão que viu para receber o estado atual.
// Tudo é validado aqui, no servidor: jogada fora da vez, carta que não está na mão etc. são recusadas.

import crypto from 'node:crypto';
import { newId, nowIso } from '../lib/ids.js';
import { titleName } from '../game/progress.js';
import { PackError, rngFrom } from '../packs/engine.js';
import { modesCatalog, categoriesOf, cardValues, fatalConfig, aiMove, duelResult, checkRoomRules, allowedCategories } from '../game/fatal.js';

const CODE_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // sem 0/O, 1/I/L
const today = () => Math.floor(Date.now() / 86400e3);
export const mpConfig = () => modesCatalog().multiplayer;

export function roomService(db, repos, { squads, fatal }) {
  const load = squads.load;
  const listeners = new Set(); // (roomId) => void — o hub se inscreve aqui
  const changed = (roomId) => { for (const fn of listeners) fn(roomId); };
  const inviteListeners = new Set(); // (userIds) => void — avisa convidados ao vivo
  const invited = (userIds) => { for (const fn of inviteListeners) fn(userIds); };
  const INVITES_KEEP = 20;
  const hooks = {}; // matchFinished(room): o campeonato (tournaments.js) se inscreve aqui (Fatal e Draft de sala)
  // Servidor acabou de subir: ninguém está conectado ainda. Quem estava "conectado" quando o
  // servidor caiu passa a contar como desconectado desde agora (vale para o W.O.).
  db.run("UPDATE room_members SET is_connected = 0, last_seen_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE is_connected = 1");

  function getRoom(roomId) {
    const r = db.get('SELECT * FROM rooms WHERE id = ?', [roomId]);
    if (!r) throw new PackError(404, 'Sala não encontrada');
    return { ...r, settings: JSON.parse(r.settings_json), state: JSON.parse(r.state_json) };
  }
  const members = (roomId) => db.all(
    `SELECT m.user_id, m.seat, m.is_ready, m.is_connected, m.last_seen_at, u.username, u.display_name, u.avatar_json
     FROM room_members m JOIN users u ON u.id = m.user_id WHERE m.room_id = ? ORDER BY m.seat`, [roomId]);
  const memberOf = (roomId, userId) => db.get('SELECT * FROM room_members WHERE room_id = ? AND user_id = ?', [roomId, userId]);
  function mustBeMember(room, userId) {
    if (!memberOf(room.id, userId)) throw new PackError(404, 'Sala não encontrada');
  }
  const isSpectator = (room, userId) => (room.settings.spectators ?? []).includes(userId);
  /** Membro ou espectador: pode ver a sala e usar o chat, mas só o membro joga. */
  function mustView(room, userId) {
    if (!memberOf(room.id, userId) && !isSpectator(room, userId)) throw new PackError(404, 'Sala não encontrada');
  }
  /** Grava estado e aumenta a versão (chamar dentro de transação). */
  function bump(room) {
    db.run('UPDATE rooms SET state_json = ?, settings_json = ?, status = ?, host_user_id = ?, state_version = state_version + 1, updated_at = ? WHERE id = ?',
      [room.state, room.settings, room.status, room.host_user_id, nowIso(), room.id]);
  }
  const touch = (roomId) => db.run('UPDATE rooms SET state_version = state_version + 1, updated_at = ? WHERE id = ?', [nowIso(), roomId]);

  function newCode() {
    const n = mpConfig().code_length;
    for (let tries = 0; tries < 50; tries++) {
      const code = Array.from(crypto.randomBytes(n), (b) => CODE_CHARS[b % CODE_CHARS.length]).join('');
      if (!db.get("SELECT 1 AS x FROM rooms WHERE code = ? AND status IN ('lobby','playing')", [code])) return code;
    }
    throw new PackError(503, 'Não foi possível gerar um código de sala');
  }

  const setStat = (userId, sport, k, v) => db.run(`INSERT INTO user_statistics (user_id, sport, key, value) VALUES (?, ?, ?, ?)
    ON CONFLICT(user_id, sport, key) DO UPDATE SET value = excluded.value`, [userId, sport, k, v]);
  /** Paga moedas respeitando o limite diário de partidas premiadas entre amigos. */
  function payPrize(userId, sport, coins) {
    const s = repos.users.stats(userId, sport);
    const n = (s.mp_day ?? -1) === today() ? (s.mp_today ?? 0) : 0;
    setStat(userId, sport, 'mp_day', today());
    setStat(userId, sport, 'mp_today', n + 1);
    if (n >= mpConfig().rewarded_per_day || !coins) return 0;
    repos.users.addCoins(userId, sport, coins);
    return coins;
  }

  // ------------------------------------------------------------------ chat (Fase 13)
  // Mensagens curtas, só texto (a tela usa textContent: nada de HTML), guardadas na sala.
  const CHAT_MAX = 200, CHAT_KEEP = 40, CHAT_GAP_MS = 800;
  const lastChat = new Map(); // `${room}:${user}` -> ms: no máximo ~1 mensagem por segundo
  /** Limpa o texto do chat: sem caracteres de controle, espaços colapsados, até CHAT_MAX. */
  function cleanChat(text) {
    const t = String(text ?? '').replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, ' ').replace(/\s+/g, ' ').trim();
    if (!t) throw new PackError(400, 'Mensagem vazia');
    if (t.length > CHAT_MAX) throw new PackError(400, `Mensagem longa demais (até ${CHAT_MAX} caracteres)`);
    return t;
  }

  /** Revanche do Fatal: o baralho que esta pessoa usou na sala anterior, se as cópias ainda valem. */
  function lastRoomDeck(room, userId) {
    const prev = room.settings.rematch_of && db.get('SELECT settings_json FROM rooms WHERE id = ?', [room.settings.rematch_of]);
    const ids = prev ? JSON.parse(prev.settings_json || '{}').deck_uc?.[userId] : null;
    if (!Array.isArray(ids) || !ids.length) return null;
    try { fatal.deckOf(userId, room.sport, ids); return ids; } catch { return null; }
  }

  /** Quem o usuário silenciou (guardado no perfil: vale em todas as salas e aparelhos). */
  function mutedBy(userId) {
    if (!userId) return [];
    const row = db.get('SELECT avatar_json FROM users WHERE id = ?', [userId]);
    const list = JSON.parse(row?.avatar_json || '{}').muted;
    return Array.isArray(list) ? list : [];
  }

  // ------------------------------------------------------------------ visão para o cliente
  /** O que cada participante vê. No Fatal, a carta escondida de quem escolheu não aparece para o outro. */
  function roomOut(room, viewerId) {
    const ms = members(room.id);
    const out = {
      id: room.id, code: room.code, sport: room.sport, mode: room.mode, status: room.status, version: room.state_version,
      max_players: room.max_players, host_user_id: room.host_user_id, me: viewerId, created_at: room.created_at,
      members: ms.map((m) => ({ user_id: m.user_id, username: m.username, display_name: m.display_name, seat: m.seat,
        title: titleName(JSON.parse(m.avatar_json || '{}').title),
        ready: !!m.is_ready, connected: !!m.is_connected, host: m.user_id === room.host_user_id, deck_ready: !!room.settings.decks?.[m.user_id] })),
      card_ids: [],
    };
    const st = room.state;
    if (room.mode === 'draft' && st.drafts) {
      out.draft = {
        seed: room.status === 'finished' ? st.seed : null,
        my_draft_id: st.drafts[viewerId] ?? null,
        entries: ms.map((m) => {
          const id = st.drafts[m.user_id];
          const row = id ? db.get('SELECT status, score FROM drafts WHERE id = ?', [id]) : null;
          return { user_id: m.user_id, status: row?.status ?? 'left', points: row?.status === 'finished' ? row.score : null };
        }),
        ranking: st.ranking ?? null,
        deadline_at: draftDeadline(st) ? new Date(draftDeadline(st)).toISOString() : null,
        closed_by: st.closed_by ?? null,
      };
    }
    const specs = room.settings.spectators ?? [];
    out.spectating = specs.includes(viewerId) && !ms.some((m) => m.user_id === viewerId);
    out.spectators = specs.length ? db.all(`SELECT id AS user_id, username FROM users WHERE id IN (${specs.map(() => '?').join(',')})`, specs) : [];
    const muted = new Set(mutedBy(viewerId));
    out.chat = (room.settings.chat ?? []).slice(-CHAT_KEEP).filter((c) => !muted.has(c.user_id));
    out.muted = muted.size ? db.all(`SELECT id AS user_id, username FROM users WHERE id IN (${[...muted].map(() => '?').join(',')})`, [...muted]) : [];
    out.rematch = room.settings.tournament ? null : room.settings.rematch ?? null;
    out.tournament = room.settings.tournament ?? null;
    out.rules = room.settings.rules ?? null; // regras do campeonato (Fatal): o lobby mostra e o baralho respeita
    out.my_last_deck = room.mode === 'fatal' && room.status === 'lobby' ? lastRoomDeck(room, viewerId) : null;
    if (room.mode === 'fatal' && st.seats) {
      const mine = st.seats.indexOf(viewerId);
      const other = mine === 0 ? 1 : 0;
      const revealed = st.rounds.flatMap((r) => r.cards);
      const myCards = mine >= 0 ? st.decks[mine] : [];
      const ids = [...new Set([...myCards, ...revealed])];
      out.fatal = {
        seats: st.seats, my_seat: mine, chooser: st.chooser, deck_size: st.decks[0].length,
        categories: allowedCategories(room.sport, room.settings.rules).map(({ key, short, name }) => ({ key, short, name })),
        hand: mine >= 0 ? st.hands[mine] : [], opponent_left: mine >= 0 ? st.hands[other].length : null,
        pending: st.pending ? { category: st.pending.category, by: st.seats[st.pending.by], my_card: st.pending.by === mine ? st.pending.card : null } : null,
        rounds: st.rounds, score: st.score, draws: st.draws, result: st.result ?? null, prizes: st.prizes ?? null, ended_by: st.ended_by ?? null,
        move_deadline: room.status === 'playing' && moveDeadline(st) ? new Date(moveDeadline(st)).toISOString() : null, move_seconds: moveSecondsOf(st),
        auto_moves: st.auto_moves ?? [],
        values: Object.fromEntries(ids.map((id) => [id, cardValues(load(id), room.sport)])),
      };
      out.card_ids = ids;
    }
    return out;
  }

  // ------------------------------------------------------------------ Fatal entre amigos: jogada e relógio
  const moveSeconds = () => mpConfig().move_seconds ?? 45;
  /** Prazo da jogada atual (ms desde 1970), ou null em partidas antigas sem horário. */
  // tempo por jogada: o da sala (regra do campeonato) ou o padrão
  const moveSecondsOf = (st) => st?.move_seconds ?? moveSeconds();
  const moveDeadline = (st) => (Number.isFinite(st?.turn_at) && st.hands?.[0]?.length ? st.turn_at + moveSecondsOf(st) * 1000 : null);

  /** Aplica uma jogada (escolha de categoria + carta, ou resposta). Valida a vez e a carta. */
  function applyMove(room, seat, card_id, category, now = Date.now()) {
    const st = room.state;
    // Primeiro a vez, depois a carta: quem joga fora de hora recebe o motivo certo.
    if (!st.pending && seat !== st.chooser) throw new PackError(409, 'Não é a sua vez: espere o outro jogador escolher');
    if (st.pending && seat === st.pending.by) throw new PackError(409, 'Você já escolheu: espere a resposta');
    if (!st.hands[seat].includes(card_id)) throw new PackError(400, 'Essa carta não está na sua mão');
    if (!st.pending) {
      const cat = String(category ?? '');
      if (!categoriesOf(room.sport).some((c) => c.key === cat)) throw new PackError(400, 'Escolha uma categoria válida');
      if (room.settings.rules?.banned_categories?.includes(cat)) throw new PackError(400, 'Essa categoria está proibida nas regras do campeonato');
      st.pending = { by: seat, card: card_id, category: cat };
    } else {
      const catDef = categoriesOf(room.sport).find((c) => c.key === st.pending.category);
      const cards = [];
      cards[st.pending.by] = st.pending.card;
      cards[seat] = card_id;
      const { values, winner, tiebreak } = duelResult(room.sport, catDef, cards.map((id) => load(id)));
      st.rounds.push({ n: st.rounds.length + 1, chooser: st.pending.by, category: catDef.key, cards, values, winner, ...(tiebreak ? { tiebreak } : {}) });
      if (winner == null) st.draws += 1; else st.score[winner] += 1;
      st.hands = st.hands.map((h, i) => h.filter((c) => c !== cards[i]));
      st.pending = null;
      st.chooser = 1 - st.chooser;
      if (!st.hands[0].length) finishFatal(room);
    }
    st.turn_at = now;
  }

  // ------------------------------------------------------------------ fim de draft de sala
  /** Prazo do draft de sala (ms desde 1970), ou null para salas antigas sem horário de início. */
  function draftDeadline(st) {
    const start = st?.started_at ? Date.parse(st.started_at) : NaN;
    return Number.isFinite(start) ? start + (mpConfig().draft_deadline_minutes ?? 15) * 60e3 : null;
  }
  function finishDraftRoom(room) {
    const st = room.state;
    const rows = Object.entries(st.drafts).map(([uid, did]) => {
      const d = squads.getDraftRow(uid, did);
      const sum = squads.summaryOf(d);
      return { user_id: uid, draft_id: did, status: d.status, points: d.status === 'finished' ? sum.points : null, rating: sum.rating, chemistry: sum.chemistry };
    });
    rows.sort((a, b) => (b.points ?? -1) - (a.points ?? -1) || b.rating - a.rating || a.user_id.localeCompare(b.user_id));
    const prizes = mpConfig().draft_prizes_by_place;
    let place = 0;
    st.ranking = rows.map((r, i) => {
      if (i === 0 || r.points !== rows[i - 1].points || r.rating !== rows[i - 1].rating) place = i + 1;
      const due = r.points == null ? 0 : (prizes[place - 1] ?? mpConfig().draft_participation);
      const coins = payPrize(r.user_id, room.sport, due);
      if (r.points != null) repos.users.incrementStat(r.user_id, room.sport, 'room_drafts');
      if (r.points != null && place === 1) repos.users.incrementStat(r.user_id, room.sport, 'room_draft_wins');
      return { ...r, place, coins };
    });
    room.status = 'finished';
    db.run('INSERT INTO matches (id, sport, mode, room_id, seed, participants_json, result_json, winner_user_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      [newId('mt'), room.sport, 'draft_room', room.id, st.seed, rows.map((r) => ({ user_id: r.user_id, draft_id: r.draft_id })), { ranking: st.ranking },
        st.ranking[0]?.points != null ? st.ranking[0].user_id : null]);
    // Draft como partida de campeonato (Fase 7, versão 2): a chave avança na mesma transação
    if (room.settings.tournament) hooks.matchFinished?.(room);
  }
  /** Começa o Draft de sala: um draft clássico por jogador, mesma semente (dentro de transação). */
  function beginDraftRoom(room, ms, seed) {
    room.state = { seed, drafts: {}, started_at: nowIso() }; // o prazo do draft conta daqui
    for (const m of ms) room.state.drafts[m.user_id] = squads.draft.start(m.user_id, room.sport, { seed, roomId: room.id }).id;
    room.status = 'playing';
  }

  squads.hooks.roomDraftDone = (roomId) => {
    if (!roomId) return;
    db.transaction(() => {
      const room = getRoom(roomId);
      if (room.status !== 'playing' || room.mode !== 'draft') return;
      const done = Object.values(room.state.drafts).every((did) => ['finished', 'abandoned'].includes(db.get('SELECT status FROM drafts WHERE id = ?', [did])?.status));
      if (done) finishDraftRoom(room);
      bump(room);
    });
    changed(roomId);
  };

  // ------------------------------------------------------------------ Fatal entre amigos
  function finishFatal(room, endedBy = null) {
    const st = room.state;
    const [a, b] = st.score;
    st.result = endedBy ? { winner: endedBy.winner } : { winner: a > b ? st.seats[0] : b > a ? st.seats[1] : null };
    st.ended_by = endedBy?.reason ?? null;
    const cfg = mpConfig().fatal;
    st.prizes = Object.fromEntries(st.seats.map((uid) => {
      const res = st.result.winner == null ? 'draw' : st.result.winner === uid ? 'win' : 'loss';
      const due = endedBy?.reason === 'desistencia' && res === 'loss' ? 0 : cfg[res];
      repos.users.incrementStat(uid, room.sport, { win: 'room_fatal_wins', draw: 'room_fatal_draws', loss: 'room_fatal_losses' }[res]);
      return [uid, payPrize(uid, room.sport, due)];
    }));
    st.pending = null;
    room.status = 'finished';
    db.run('INSERT INTO matches (id, sport, mode, room_id, seed, participants_json, result_json, winner_user_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      [newId('mt'), room.sport, 'fatal_room', room.id, st.seed, st.seats.map((uid, i) => ({ user_id: uid, deck: st.decks[i] })),
        { score: st.score, rounds: st.rounds, result: st.result, ended_by: st.ended_by, prizes: st.prizes }, st.result.winner]);
    // partida de campeonato: a chave avança na MESMA transação (resultado gravado uma vez só)
    if (room.settings.tournament) hooks.matchFinished?.(room);
  }
  /** Estado inicial do Fatal entre amigos (dentro de transação). O tempo por jogada da sala vale aqui. */
  function beginFatal(room, ms, seed) {
    const seats = ms.map((m) => m.user_id);
    const decks = seats.map((uid) => room.settings.decks[uid]);
    if (decks.some((d) => !d)) throw new PackError(409, 'Falta o baralho de alguém');
    const first = rngFrom(`${seed}:first`)() < 0.5 ? 0 : 1; // quem começa escolhendo
    Object.assign(room.state, { seed, seats, decks, hands: decks.map((d) => [...d]), rounds: [], score: [0, 0], draws: 0, chooser: first, pending: null, turn_at: Date.now(),
      ...(room.settings.move_seconds ? { move_seconds: room.settings.move_seconds } : {}) });
    room.status = 'playing';
  }
  function forfeitTx(room, userId) {
    if (room.mode !== 'fatal' || room.status !== 'playing') throw new PackError(409, 'Nada para desistir');
    finishFatal(room, { winner: room.state.seats.find((u) => u !== userId), reason: 'desistencia' });
    bump(room);
  }

  // ------------------------------------------------------------------ API
  const api = {
    hooks,
    /** Avisa quem acompanha a sala (o campeonato chama depois de criar ou mudar salas). */
    notify(roomId) { changed(roomId); },
    /**
     * Sala de uma partida de campeonato (Fatal ou Draft 1×1), já com os dois jogadores (chamar dentro de transação).
     * Fechada: ninguém mais entra, ninguém sai no lobby, começa sozinha com os dois prontos.
     */
    createMatchRoom(sport, [a, b], { tournament, move_seconds = null, mode = 'fatal', rules = null }) {
      categoriesOf(sport);
      if (!['fatal', 'draft'].includes(mode)) throw new PackError(400, 'Modo inválido: draft ou fatal');
      const id = newId('rm');
      db.run('INSERT INTO rooms (id, code, sport, mode, host_user_id, max_players, settings_json, state_json) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
        [id, newCode(), sport, mode, a, 2, { decks: {}, tournament, ...(move_seconds ? { move_seconds } : {}), ...(rules && mode === 'fatal' ? { rules } : {}) }, {}]);
      db.run('INSERT INTO room_members (room_id, user_id, seat, last_seen_at) VALUES (?, ?, 0, ?)', [id, a, nowIso()]);
      db.run('INSERT INTO room_members (room_id, user_id, seat, last_seen_at) VALUES (?, ?, 1, ?)', [id, b, nowIso()]);
      return id;
    },
    /** Encerra por W.O. uma sala de campeonato ainda no lobby (decisão do organizador). */
    walkoverLobby(roomId, winnerId) {
      const room = getRoom(roomId);
      if (room.status !== 'lobby' || !room.settings.tournament) throw new PackError(409, 'Essa partida não está esperando jogadores');
      room.status = 'abandoned';
      room.settings.walkover = { winner: winnerId, at: nowIso() };
      bump(room);
    },
    roomRow: (roomId) => getRoom(roomId),
    /**
     * Retrospecto entre amigos (Multiplayer 2.0): contra quem você já jogou neste esporte.
     * Fatal entre amigos (inclui partidas de campeonato): vitórias, empates e derrotas.
     * Draft de sala: quantas vezes você ficou à frente ou atrás da pessoa no ranking.
     * Tudo vem da tabela matches (o que o jogo gravou); nada é estimado.
     */
    rivals(userId, sport) {
      const rows = db.all(`SELECT m.mode, m.winner_user_id, m.participants_json, m.result_json, m.created_at FROM matches m
                           WHERE m.sport = ? AND m.mode IN ('fatal_room', 'draft_room')
                             AND EXISTS (SELECT 1 FROM json_each(m.participants_json) j WHERE json_extract(j.value, '$.user_id') = ?)
                           ORDER BY m.created_at`, [sport, userId]);
      const by = new Map();
      const of = (uid) => { if (!by.has(uid)) by.set(uid, { user_id: uid, fatal: { win: 0, draw: 0, loss: 0 }, draft: { ahead: 0, behind: 0, tied: 0 }, last_at: null }); return by.get(uid); };
      for (const r of rows) {
        const ps = JSON.parse(r.participants_json).map((p) => p.user_id);
        if (r.mode === 'fatal_room') {
          const opp = ps.find((u) => u !== userId);
          if (!opp) continue;
          const x = of(opp);
          x.fatal[r.winner_user_id == null ? 'draw' : r.winner_user_id === userId ? 'win' : 'loss']++;
          x.last_at = r.created_at;
        } else {
          const ranking = JSON.parse(r.result_json).ranking ?? [];
          const mine = ranking.find((e) => e.user_id === userId);
          if (!mine || mine.points == null) continue;
          for (const e of ranking) {
            if (e.user_id === userId || e.points == null) continue;
            const x = of(e.user_id);
            x.draft[mine.place < e.place ? 'ahead' : mine.place > e.place ? 'behind' : 'tied']++;
            x.last_at = r.created_at;
          }
        }
      }
      const ids = [...by.keys()];
      const names = new Map(ids.length ? db.all(`SELECT id, username, display_name FROM users WHERE id IN (${ids.map(() => '?').join(',')})`, ids).map((u) => [u.id, u]) : []);
      return [...by.values()].filter((x) => names.has(x.user_id))
        .map((x) => ({ ...x, username: names.get(x.user_id).username, name: names.get(x.user_id).display_name || names.get(x.user_id).username,
          games: x.fatal.win + x.fatal.draw + x.fatal.loss + x.draft.ahead + x.draft.behind + x.draft.tied }))
        .sort((a, b) => (b.last_at ?? '').localeCompare(a.last_at ?? '') || b.games - a.games);
    },
    onChange(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    onInvite(fn) { inviteListeners.add(fn); return () => inviteListeners.delete(fn); },

    /**
     * Convite direto (Etapa 6): um membro chama um amigo pelo nome de usuário, sem passar o
     * código. O convite fica guardado na sala enquanto ela espera jogadores; o convidado recebe
     * aviso ao vivo e entra com um clique (o mesmo caminho do código).
     */
    invite(userId, roomId, username) {
      const name = String(username ?? '').trim();
      if (!name) throw new PackError(400, 'Informe o nome de usuário');
      const target = repos.users.getByUsername(name);
      if (!target) throw new PackError(404, 'Nenhum jogador com esse nome de usuário');
      db.transaction(() => {
        const room = getRoom(roomId);
        mustBeMember(room, userId);
        if (room.status !== 'lobby') throw new PackError(409, 'Só dá para convidar enquanto a sala espera jogadores');
        if (target.id === userId) throw new PackError(400, 'Você já está na sala');
        if (memberOf(room.id, target.id)) throw new PackError(409, 'Esse jogador já está na sala');
        if (members(room.id).length >= room.max_players) throw new PackError(409, `Sala cheia (${room.max_players} jogadores)`);
        const list = (room.settings.invites ?? []).filter((i) => i.user_id !== target.id);
        list.push({ user_id: target.id, by: userId, at: nowIso() });
        room.settings.invites = list.slice(-INVITES_KEEP);
        bump(room);
      });
      changed(roomId);
      invited([target.id]);
      return { ok: true, invited: { id: target.id, username: target.username, display_name: target.display_name } };
    },

    /** Convites abertos para o jogador: salas ainda esperando, onde ele não entrou. */
    invites(userId, sport = null) {
      const rows = db.all(`SELECT id FROM rooms WHERE status = 'lobby' ${sport ? 'AND sport = ?' : ''} AND settings_json LIKE ?
                           ORDER BY updated_at DESC LIMIT 30`, sport ? [sport, `%${userId}%`] : [`%${userId}%`]);
      const out = [];
      for (const { id } of rows) {
        const room = getRoom(id);
        const inv = (room.settings.invites ?? []).find((i) => i.user_id === userId);
        if (!inv || memberOf(id, userId)) continue;
        const ms = members(id);
        if (ms.length >= room.max_players) continue;
        const by = ms.find((m) => m.user_id === inv.by) ?? db.get('SELECT username, display_name FROM users WHERE id = ?', [inv.by]);
        out.push({ room_id: id, code: room.code, sport: room.sport, mode: room.mode, players: ms.length, max_players: room.max_players,
          by: by ? { username: by.username, display_name: by.display_name } : null, at: inv.at });
      }
      return out;
    },
    out: (roomId, viewerId) => roomOut(getRoom(roomId), viewerId),
    isMember: (roomId, userId) => !!memberOf(roomId, userId),
    canView: (roomId, userId) => {
      const r = db.get('SELECT settings_json FROM rooms WHERE id = ?', [roomId]);
      return !!r && (!!memberOf(roomId, userId) || (JSON.parse(r.settings_json).spectators ?? []).includes(userId));
    },

    /**
     * Espectador (Etapa 6): com o código, assiste à sala sem ocupar vaga. Vê o mesmo que todos
     * (no Fatal, só as cartas já reveladas), recebe as mudanças ao vivo e pode usar o chat.
     */
    spectate(userId, code) {
      const c = String(code ?? '').trim().toUpperCase();
      const r = db.get("SELECT id FROM rooms WHERE code = ? AND status IN ('lobby','playing') ORDER BY created_at DESC LIMIT 1", [c]);
      if (!r) throw new PackError(404, 'Nenhuma sala aberta com esse código');
      if (memberOf(r.id, userId)) return roomOut(getRoom(r.id), userId); // jogador já está na sala
      db.transaction(() => {
        const room = getRoom(r.id);
        const specs = room.settings.spectators ?? [];
        if (specs.includes(userId)) return;
        const cap = mpConfig().max_spectators ?? 8;
        if (specs.length >= cap) throw new PackError(409, `A sala já tem ${cap} espectadores`);
        room.settings.spectators = [...specs, userId];
        bump(room);
      });
      changed(r.id);
      return roomOut(getRoom(r.id), userId);
    },
    viewers: (roomId) => members(roomId).map((m) => m.user_id),
    version: (roomId) => db.get('SELECT state_version AS v FROM rooms WHERE id = ?', [roomId])?.v ?? null,
    config: () => ({ ...mpConfig(), deck_size: fatalConfig().deck_size }),

    /** Salas do jogador (abertas primeiro, depois as últimas encerradas). */
    mine(userId, sport) {
      return db.all(`SELECT r.id FROM rooms r JOIN room_members m ON m.room_id = r.id WHERE m.user_id = ? AND r.sport = ?
                     ORDER BY CASE WHEN r.status IN ('lobby','playing') THEN 0 ELSE 1 END, r.updated_at DESC LIMIT 12`, [userId, sport])
        .map((r) => roomOut(getRoom(r.id), userId));
    },

    create(userId, { sport, mode, max_players = null }) {
      categoriesOf(sport);
      if (!['draft', 'fatal'].includes(mode)) throw new PackError(400, 'Modo inválido: draft ou fatal');
      const cap = mpConfig().max_players[mode];
      const max = mode === 'fatal' ? 2 : Math.min(cap, Math.max(2, Number(max_players) || cap));
      const id = newId('rm');
      db.transaction(() => {
        db.run('INSERT INTO rooms (id, code, sport, mode, host_user_id, max_players, settings_json, state_json) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
          [id, newCode(), sport, mode, userId, max, { decks: {} }, {}]);
        db.run('INSERT INTO room_members (room_id, user_id, seat, last_seen_at) VALUES (?, ?, 0, ?)', [id, userId, nowIso()]);
      });
      changed(id);
      return roomOut(getRoom(id), userId);
    },

    join(userId, code) {
      const c = String(code ?? '').trim().toUpperCase();
      let roomId;
      db.transaction(() => {
        const r = db.get("SELECT id FROM rooms WHERE code = ? AND status IN ('lobby','playing') ORDER BY created_at DESC LIMIT 1", [c]);
        if (!r) throw new PackError(404, 'Nenhuma sala aberta com esse código');
        const room = getRoom(r.id);
        roomId = room.id;
        if (memberOf(room.id, userId)) return; // já está: só volta para a sala
        if (room.settings.tournament) throw new PackError(409, 'Partida de campeonato: só os dois jogadores da partida entram');
        if (room.status !== 'lobby') throw new PackError(409, 'A partida dessa sala já começou');
        const ms = members(room.id);
        if (ms.length >= room.max_players) throw new PackError(409, `Sala cheia (${room.max_players} jogadores)`);
        const used = new Set(ms.map((m) => m.seat));
        let seat = 0;
        while (used.has(seat)) seat++;
        db.run('INSERT INTO room_members (room_id, user_id, seat, last_seen_at) VALUES (?, ?, ?, ?)', [room.id, userId, seat, nowIso()]);
        if (isSpectator(room, userId)) { room.settings.spectators = room.settings.spectators.filter((u) => u !== userId); bump(room); } else touch(room.id);
      });
      changed(roomId);
      return roomOut(getRoom(roomId), userId);
    },

    leave(userId, roomId) {
      db.transaction(() => {
        const room = getRoom(roomId);
        if (!memberOf(room.id, userId) && isSpectator(room, userId)) {
          room.settings.spectators = room.settings.spectators.filter((u) => u !== userId);
          return bump(room);
        }
        mustBeMember(room, userId);
        if (room.status === 'playing') {
          if (room.mode === 'fatal') return forfeitTx(room, userId);
          throw new PackError(409, 'O draft já começou: termine ou abandone o seu draft');
        }
        if (room.status !== 'lobby') return;
        if (room.settings.tournament) throw new PackError(409, 'Partida de campeonato: não dá para sair da sala. Se não puder jogar, o organizador decide por W.O.');
        db.run('DELETE FROM room_members WHERE room_id = ? AND user_id = ?', [roomId, userId]);
        delete room.settings.decks[userId];
        const rest = members(roomId);
        if (!rest.length) room.status = 'abandoned';
        else if (room.host_user_id === userId) room.host_user_id = rest[0].user_id;
        bump(room);
      });
      changed(roomId);
      return { ok: true };
    },

    /** Pronto / não pronto. No Fatal, "pronto" exige o baralho (7 cartas da coleção). */
    ready(userId, roomId, { ready = true, user_card_ids = null } = {}) {
      db.transaction(() => {
        const room = getRoom(roomId);
        mustBeMember(room, userId);
        if (room.status !== 'lobby') throw new PackError(409, 'A partida já começou');
        if (ready && room.mode === 'fatal') {
          room.settings.decks[userId] = fatal.deckOf(userId, room.sport, user_card_ids);
          // regras do campeonato (teto de overall médio, raridade única): conferidas ao ficar pronto
          checkRoomRules(room.settings.rules, room.settings.decks[userId].map((id) => load(id)), (rid) => repos.catalog.getRarity(rid)?.name ?? rid);
          // as cópias escolhidas ficam guardadas para a revanche sugerir o mesmo baralho
          if (user_card_ids?.length) (room.settings.deck_uc ??= {})[userId] = user_card_ids.map(String);
        }
        if (!ready) delete room.settings.decks[userId];
        db.run('UPDATE room_members SET is_ready = ? WHERE room_id = ? AND user_id = ?', [ready ? 1 : 0, roomId, userId]);
        // partida de campeonato: com os dois prontos, começa sozinha (ninguém precisa ser "dono" da sala)
        const ms = members(roomId);
        if (room.settings.tournament && ms.length === 2 && ms.every((m) => m.is_ready)) {
          const seed = crypto.randomBytes(16).toString('hex');
          if (room.mode === 'draft') beginDraftRoom(room, ms, seed); else beginFatal(room, ms, seed);
        }
        bump(room);
      });
      changed(roomId);
      return roomOut(getRoom(roomId), userId);
    },

    /** Só o dono da sala começa, com todos prontos e pelo menos 2 jogadores (Fatal: exatamente 2). */
    start(userId, roomId, { seed = crypto.randomBytes(16).toString('hex') } = {}) {
      db.transaction(() => {
        const room = getRoom(roomId);
        mustBeMember(room, userId);
        if (room.host_user_id !== userId) throw new PackError(403, 'Só quem criou a sala pode começar');
        if (room.status !== 'lobby') throw new PackError(409, 'A partida já começou');
        const ms = members(roomId);
        if (ms.length < 2) throw new PackError(409, 'Espere pelo menos mais um jogador');
        if (room.mode === 'fatal' && ms.length !== 2) throw new PackError(409, 'O Fatal é 1 contra 1');
        const notReady = ms.filter((m) => !m.is_ready);
        if (notReady.length) throw new PackError(409, `Ainda não estão prontos: ${notReady.map((m) => m.display_name || m.username).join(', ')}`);
        room.state = { seed };
        if (room.mode === 'draft') beginDraftRoom(room, ms, seed);
        else beginFatal(room, ms, seed);
        room.status = 'playing';
        bump(room);
      });
      changed(roomId);
      return roomOut(getRoom(roomId), userId);
    },

    /**
     * Fatal entre amigos. Quem escolhe manda card_id + category (a carta fica escondida);
     * quem responde manda só card_id e a rodada é revelada.
     */
    play(userId, roomId, { card_id, category = null }) {
      db.transaction(() => {
        const room = getRoom(roomId);
        mustBeMember(room, userId);
        if (room.mode !== 'fatal') throw new PackError(400, 'Essa sala não é de Fatal');
        if (room.status !== 'playing') throw new PackError(409, 'A partida não está em andamento');
        const seat = room.state.seats.indexOf(userId);
        if (seat < 0) throw new PackError(403, 'Você não joga nesta partida');
        applyMove(room, seat, card_id, category);
        bump(room);
      });
      changed(roomId);
      return roomOut(getRoom(roomId), userId);
    },

    /**
     * Tempo por jogada (Fatal entre amigos): quem estourou o prazo joga sozinho a melhor carta e
     * categoria. Chamado pelo relógio de fundo do servidor. Devolve as salas que andaram.
     */
    autoMoves({ now = Date.now() } = {}) {
      const moved = [];
      for (const { id } of db.all("SELECT id FROM rooms WHERE status = 'playing' AND mode = 'fatal'")) {
        db.transaction(() => {
          const room = getRoom(id);
          const st = room.state;
          const dl = st?.seats ? moveDeadline(st) : null;
          if (room.status !== 'playing' || dl == null || now < dl) return;
          const seat = st.pending ? 1 - st.pending.by : st.chooser;
          const hand = st.hands[seat].map(load);
          const mv = aiMove({ rng: () => 0, strategy: 'greedy', hand, sport: room.sport, category: st.pending?.category ?? null,
            allowed: allowedCategories(room.sport, room.settings.rules).map((c) => c.key) });
          (st.auto_moves ??= []).push({ seat, user_id: st.seats[seat], at: new Date(now).toISOString() });
          applyMove(room, seat, mv.card.id, mv.category ?? null, now);
          bump(room);
          moved.push(id);
        });
      }
      for (const id of moved) changed(id);
      return moved;
    },

    forfeit(userId, roomId) {
      db.transaction(() => { const room = getRoom(roomId); mustBeMember(room, userId); forfeitTx(room, userId); });
      changed(roomId);
      return roomOut(getRoom(roomId), userId);
    },

    /** W.O.: o outro jogador está desconectado há mais de walkover_seconds. */
    claimWalkover(userId, roomId, { now = Date.now() } = {}) {
      db.transaction(() => {
        const room = getRoom(roomId);
        mustBeMember(room, userId);
        if (room.mode !== 'fatal' || room.status !== 'playing') throw new PackError(409, 'Nada para reivindicar');
        const other = members(roomId).find((m) => m.user_id !== userId);
        const since = other?.last_seen_at ? Date.parse(other.last_seen_at) : 0;
        if (!other || other.is_connected || now - since < mpConfig().walkover_seconds * 1000) {
          throw new PackError(409, `O outro jogador precisa estar desconectado por ${mpConfig().walkover_seconds} segundos`);
        }
        finishFatal(room, { winner: userId, reason: 'wo' });
        bump(room);
      });
      changed(roomId);
      return roomOut(getRoom(roomId), userId);
    },

    /**
     * Encerrar o draft de sala sem esperar quem sumiu. Só quem já terminou pode encerrar, e só
     * depois do prazo ou quando todos que faltam estão desconectados há mais de walkover_seconds.
     * Os drafts não terminados contam como desistência; o ranking sai com quem terminou.
     */
    closeDraft(userId, roomId, { now = Date.now() } = {}) {
      db.transaction(() => {
        const room = getRoom(roomId);
        mustBeMember(room, userId);
        if (room.mode !== 'draft' || room.status !== 'playing') throw new PackError(409, 'Não há draft em andamento nesta sala');
        const st = room.state;
        const statusOf = (uid) => db.get('SELECT status FROM drafts WHERE id = ?', [st.drafts[uid]])?.status;
        if (statusOf(userId) !== 'finished') throw new PackError(409, 'Termine o seu time antes de encerrar a sala');
        const pending = Object.keys(st.drafts).filter((uid) => !['finished', 'abandoned'].includes(statusOf(uid)));
        if (!pending.length) throw new PackError(409, 'Todos já terminaram');
        const deadline = draftDeadline(st);
        const away = (uid) => {
          const m = memberOf(roomId, uid);
          const since = m?.last_seen_at ? Date.parse(m.last_seen_at) : 0;
          return !m || (!m.is_connected && now - since >= mpConfig().walkover_seconds * 1000);
        };
        const afterDeadline = deadline != null && now >= deadline;
        if (!afterDeadline && !pending.every(away)) {
          const left = deadline != null ? Math.ceil((deadline - now) / 60e3) : null;
          throw new PackError(409, left != null
            ? `Ainda dá tempo para os outros terminarem: falta${left === 1 ? '' : 'm'} ${left} min para o prazo`
            : 'Espere os outros terminarem');
        }
        st.closed_by = { user_id: userId, reason: afterDeadline ? 'prazo' : 'ausentes', at: new Date(now).toISOString() };
        bump(room);
        // o último abandono dispara o fim da sala (squads.hooks.roomDraftDone → finishDraftRoom)
        for (const uid of pending) squads.draft.abandon(uid, st.drafts[uid]);
      });
      changed(roomId);
      return roomOut(getRoom(roomId), userId);
    },

    /** Chat da sala (Fase 13): só membros, texto curto, sem HTML, com limite de frequência. */
    chat(userId, roomId, text, { now = Date.now() } = {}) {
      const t = cleanChat(text);
      const k = `${roomId}:${userId}`;
      if (now - (lastChat.get(k) ?? 0) < CHAT_GAP_MS) throw new PackError(429, 'Calma: espere um instante para mandar outra mensagem');
      db.transaction(() => {
        const room = getRoom(roomId);
        mustView(room, userId);
        const chat = room.settings.chat ?? [];
        chat.push({ id: newId('ch'), user_id: userId, text: t, at: new Date(now).toISOString() });
        room.settings.chat = chat.slice(-CHAT_KEEP);
        bump(room);
      });
      lastChat.set(k, now);
      changed(roomId);
      return roomOut(getRoom(roomId), userId);
    },

    /** Apaga uma mensagem do chat: quem escreveu ou quem criou a sala. */
    chatDelete(userId, roomId, msgId) {
      db.transaction(() => {
        const room = getRoom(roomId);
        mustView(room, userId);
        const chat = room.settings.chat ?? [];
        const msg = chat.find((c) => c.id === msgId);
        if (!msg) throw new PackError(404, 'Mensagem não encontrada');
        if (msg.user_id !== userId && room.host_user_id !== userId) throw new PackError(403, 'Só quem escreveu ou quem criou a sala pode apagar');
        room.settings.chat = chat.filter((c) => c.id !== msgId);
        bump(room);
      });
      changed(roomId);
      return roomOut(getRoom(roomId), userId);
    },

    /** Silencia (ou volta a mostrar) as mensagens de alguém para este usuário, em todas as salas. */
    mute(userId, targetId, on = true) {
      if (!targetId || targetId === userId) throw new PackError(400, 'Escolha outra pessoa');
      if (!db.get('SELECT id FROM users WHERE id = ?', [targetId])) throw new PackError(404, 'Pessoa não encontrada');
      const set = new Set(mutedBy(userId));
      if (on) set.add(targetId); else set.delete(targetId);
      repos.users.setAvatar(userId, { muted: set.size ? [...set] : null });
      return { muted: [...set] };
    },

    /**
     * Revanche (Fase 13): depois do fim, qualquer participante abre uma sala nova com o mesmo
     * esporte, modo e tamanho. A sala antiga passa a apontar para ela; os outros entram com um
     * clique (ninguém é colocado numa sala sem querer). Pedir de novo leva à mesma revanche.
     */
    rematch(userId, roomId) {
      const room = getRoom(roomId);
      mustBeMember(room, userId);
      if (room.status !== 'finished') throw new PackError(409, 'A revanche só sai depois do fim da partida');
      const prev = room.settings.rematch;
      if (prev) {
        const next = db.get('SELECT status, code FROM rooms WHERE id = ?', [prev.room_id]);
        if (next?.status === 'lobby') return this.join(userId, next.code);
        if (next && next.status !== 'abandoned') throw new PackError(409, 'A revanche já começou');
      }
      const out = this.create(userId, { sport: room.sport, mode: room.mode, max_players: room.max_players });
      db.transaction(() => {
        const r = getRoom(roomId);
        r.settings.rematch = { room_id: out.id, code: out.code, by: userId };
        bump(r);
        const n = getRoom(out.id);
        n.settings.rematch_of = roomId;
        bump(n);
      });
      changed(roomId);
      return roomOut(getRoom(out.id), userId);
    },

    /**
     * Fase 13: encerra sozinho os drafts de sala cujo prazo passou (chamado por um timer do
     * servidor). Quem não terminou conta como desistência, igual ao "Encerrar" manual.
     * Devolve os ids das salas encerradas.
     */
    closeExpiredDrafts({ now = Date.now() } = {}) {
      const closed = [];
      for (const { id } of db.all("SELECT id FROM rooms WHERE status = 'playing' AND mode = 'draft'")) {
        db.transaction(() => {
          const room = getRoom(id);
          const st = room.state;
          const deadline = draftDeadline(st);
          if (room.status !== 'playing' || !st?.drafts || deadline == null || now < deadline) return;
          const statusOf = (uid) => db.get('SELECT status FROM drafts WHERE id = ?', [st.drafts[uid]])?.status;
          const pending = Object.keys(st.drafts).filter((uid) => !['finished', 'abandoned'].includes(statusOf(uid)));
          st.closed_by = { user_id: null, reason: 'prazo', at: new Date(now).toISOString() };
          bump(room);
          for (const uid of pending) squads.draft.abandon(uid, st.drafts[uid]);
          if (!pending.length) squads.hooks.roomDraftDone(id);
          closed.push(id);
        });
      }
      for (const id of closed) changed(id);
      return closed;
    },

    /** Conectado/desconectado (chamado pelo hub de WebSocket). */
    setConnected(roomId, userId, on) {
      const m = memberOf(roomId, userId);
      if (!m || !!m.is_connected === !!on) return;
      db.run('UPDATE room_members SET is_connected = ?, last_seen_at = ? WHERE room_id = ? AND user_id = ?', [on ? 1 : 0, nowIso(), roomId, userId]);
      touch(roomId);
      changed(roomId);
    },
  };
  return api;
}
