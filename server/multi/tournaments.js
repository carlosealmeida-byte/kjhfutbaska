// Rivals Championship (Fase 7): campeonato de mata-mata entre amigos. Regras em
// docs/rebranding/GDD_RIVALS_CHAMPIONSHIP.md.
//
// Cada partida é uma sala de Fatal ou de Draft 1×1 criada pelo campeonato (rooms.createMatchRoom),
// já com os dois jogadores; quando a sala termina, rooms chama hooks.matchFinished DENTRO da
// mesma transação e a chave avança aqui. Uma partida só tem resultado uma vez (repetir não faz nada).
//
// Formatos: "mata-mata" (chave direta) e "grupos" (todos contra todos no grupo, com tabela e saldo;
// os dois primeiros vão ao mata-mata: 1 grupo → final; 2 grupos → semifinais cruzadas e final).

import crypto from 'node:crypto';
import { newId, nowIso } from '../lib/ids.js';
import { PackError, rngFrom } from '../packs/engine.js';
import { categoriesOf, normalizeRules } from '../game/fatal.js';
import { mpConfig } from './rooms.js';

const CODE_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
// posições da chave pela ordem sorteada (índice 0 = 1º sorteado): 1×4, 2×3 | 1×8, 4×5, 2×7, 3×6
const BRACKET = { 4: [[0, 3], [1, 2]], 8: [[0, 7], [3, 4], [1, 6], [2, 5]] };
const ROUND_NAME = { 1: 'Final', 2: 'Semifinal', 4: 'Quartas de final' };
const FORMATS = ['mata-mata', 'grupos'];
const GAMES = ['fatal', 'draft'];
const GROUP_PTS = { win: 3, draw: 1, loss: 0 };

/** Grupos pela ordem sorteada: até 4 jogadores, um grupo; de 5 a 8, dois grupos em "serpentina". */
export function makeGroups(order) {
  if (order.length <= 4) return [{ name: 'A', players: [...order] }];
  const g = [[], []];
  order.forEach((uid, i) => g[[0, 1, 1, 0][i % 4]].push(uid));
  return g.map((players, k) => ({ name: 'AB'[k], players }));
}
/** Todos contra todos (método do círculo): lista de rodadas, cada uma com pares que podem jogar ao mesmo tempo. */
export function roundRobin(players) {
  const list = players.length % 2 ? [...players, null] : [...players];
  const n = list.length, out = [];
  for (let r = 0; r < n - 1; r++) {
    const pairs = [];
    for (let i = 0; i < n / 2; i++) { const a = list[i], b = list[n - 1 - i]; if (a && b) pairs.push([a, b]); }
    out.push(pairs);
    list.splice(1, 0, list.pop());
  }
  return out;
}
/**
 * Tabela do grupo. Critérios: pontos (3/1/0), saldo, pró (rodadas do Fatal ou pontos do Draft),
 * confronto direto e, por fim, a ordem do sorteio.
 */
export function standings(group, order) {
  const row = new Map(group.players.map((uid) => [uid, { user_id: uid, played: 0, win: 0, draw: 0, loss: 0, pf: 0, pa: 0, pts: 0 }]));
  for (const m of group.matches) {
    if (!m.done) continue;
    const [sa, sb] = m.score ?? [0, 0];
    for (const [uid, f, a] of [[m.a, sa, sb], [m.b, sb, sa]]) {
      const r = row.get(uid);
      r.played++; r.pf += Number(f) || 0; r.pa += Number(a) || 0;
      const res = m.winner == null ? 'draw' : m.winner === uid ? 'win' : 'loss';
      r[res]++; r.pts += GROUP_PTS[res];
    }
  }
  const h2h = (x, y) => { const m = group.matches.find((k) => k.done && ((k.a === x && k.b === y) || (k.a === y && k.b === x))); return m?.winner === x ? -1 : m?.winner === y ? 1 : 0; };
  return [...row.values()].map((r) => ({ ...r, diff: r.pf - r.pa }))
    .sort((x, y) => y.pts - x.pts || y.diff - x.diff || y.pf - x.pf || h2h(x.user_id, y.user_id) || order.indexOf(x.user_id) - order.indexOf(y.user_id));
}

export function tournamentService(db, repos, rooms) {
  const cfg = () => mpConfig().championship;
  const listeners = new Set();
  const changed = (id) => { for (const fn of listeners) fn(id); };

  function get(id) {
    const t = db.get('SELECT * FROM tournaments WHERE id = ?', [id]);
    if (!t) throw new PackError(404, 'Campeonato não encontrado');
    return { ...t, settings: JSON.parse(t.settings_json), state: JSON.parse(t.state_json) };
  }
  const players = (id) => db.all(`SELECT tp.user_id, u.username, u.display_name FROM tournament_players tp JOIN users u ON u.id = tp.user_id
                                  WHERE tp.tournament_id = ? ORDER BY tp.joined_at, tp.user_id`, [id]);
  const isPlayer = (id, userId) => !!db.get('SELECT 1 AS x FROM tournament_players WHERE tournament_id = ? AND user_id = ?', [id, userId]);
  function save(t) {
    db.run('UPDATE tournaments SET status = ?, settings_json = ?, state_json = ?, champion_user_id = ?, host_user_id = ?, updated_at = ?, finished_at = ? WHERE id = ?',
      [t.status, t.settings, t.state, t.champion_user_id ?? null, t.host_user_id, nowIso(), t.finished_at ?? null, t.id]);
  }
  function newCode() {
    const n = mpConfig().code_length;
    for (let i = 0; i < 50; i++) {
      const code = Array.from(crypto.randomBytes(n), (b) => CODE_CHARS[b % CODE_CHARS.length]).join('');
      if (!db.get('SELECT 1 AS x FROM tournaments WHERE code = ?', [code])) return code;
    }
    throw new PackError(503, 'Não foi possível gerar um código de campeonato');
  }

  // ------------------------------------------------------------------ chave
  /** Cria a sala da partida quando os dois lados estão definidos. */
  function openMatch(t, m) {
    if (m.room_id || m.winner || !m.a || !m.b) return;
    m.room_id = rooms.createMatchRoom(t.sport, [m.a, m.b], { tournament: { id: t.id, match: m.id, name: t.name }, move_seconds: t.settings.move_seconds, mode: t.settings.game ?? 'fatal', rules: t.settings.rules ?? null });
    (t.state.new_rooms ??= []).push(m.room_id);
  }
  /** Partida decidida: o vencedor vai para a próxima rodada (ou é campeão). */
  function advance(t, r, i) {
    const m = t.state.rounds[r][i];
    const next = t.state.rounds[r + 1];
    if (!next) return finish(t, m);
    const nm = next[i >> 1];
    nm[i % 2 ? 'b' : 'a'] = m.winner;
    openMatch(t, nm);
  }
  function decide(t, r, i, winner, extra) {
    const m = t.state.rounds[r][i];
    if (m.winner) return false; // já decidida: repetir não faz nada
    Object.assign(m, { winner, ...extra });
    advance(t, r, i);
    return true;
  }
  function finish(t, final) {
    t.status = 'finished';
    t.champion_user_id = final.winner;
    t.finished_at = nowIso();
    const runner = final.a === final.winner ? final.b : final.a;
    const prize = cfg().prizes[String(t.size)] ?? {};
    t.state.prizes = {};
    for (const [uid, coins] of [[final.winner, prize.champion ?? 0], [runner, prize.runner_up ?? 0]]) {
      if (!uid || !coins) continue;
      repos.users.addCoins(uid, t.sport, coins, 'campeonato');
      t.state.prizes[uid] = coins;
    }
    repos.users.incrementStat(final.winner, t.sport, 'championship_titles');
  }
  const findMatch = (t, matchId) => {
    for (let r = 0; r < t.state.rounds.length; r++) {
      const i = t.state.rounds[r].findIndex((m) => m.id === matchId);
      if (i >= 0) return [r, i];
    }
    return null;
  };
  /** Partida da fase de grupos: [grupo, índice] ou null. */
  const findGroupMatch = (t, matchId) => {
    for (let g = 0; g < (t.state.groups ?? []).length; g++) {
      const i = t.state.groups[g].matches.findIndex((m) => m.id === matchId);
      if (i >= 0) return [g, i];
    }
    return null;
  };
  /** Na fase de grupos, abre as partidas cujos dois jogadores não estão em outra partida aberta do campeonato. */
  function openGroupMatches(t) {
    const all = t.state.groups.flatMap((g) => g.matches);
    const busy = new Set(all.filter((m) => m.room_id && !m.done).flatMap((m) => [m.a, m.b]));
    for (const m of all) {
      if (m.done || m.room_id || busy.has(m.a) || busy.has(m.b)) continue;
      openMatch(t, m);
      busy.add(m.a); busy.add(m.b);
    }
  }
  /** Resultado de uma partida de grupo (empate vale); com todos os jogos feitos, monta o mata-mata. */
  function decideGroup(t, g, i, winner, extra) {
    const m = t.state.groups[g].matches[i];
    if (m.done) return false;
    Object.assign(m, { done: true, winner: winner ?? null, ...extra });
    if (t.state.groups.every((gr) => gr.matches.every((x) => x.done))) {
      const tables = t.state.groups.map((gr) => standings(gr, t.state.order));
      const pairs = tables.length === 1 ? [[tables[0][0], tables[0][1]]] : [[tables[0][0], tables[1][1]], [tables[1][0], tables[0][1]]];
      t.state.qualified = tables.map((tb) => tb.slice(0, 2).map((r) => r.user_id));
      pairs.forEach(([x, y], k) => {
        const km = t.state.rounds[0][k];
        Object.assign(km, { a: x?.user_id ?? null, b: y?.user_id ?? null });
        if (km.a && km.b) openMatch(t, km); else decide(t, 0, k, km.a ?? km.b, { decided_by: 'folga' });
      });
    } else openGroupMatches(t);
    return true;
  }
  /** Resultado de uma sala que terminou: vencedor (ou null no empate), placar e como foi decidida. */
  function resultOf(t, room, m) {
    const st = room.state;
    if (room.mode === 'draft') {
      const rk = st.ranking ?? [];
      const of = (uid) => rk.find((e) => e.user_id === uid);
      const pa = of(m.a)?.points, pb = of(m.b)?.points;
      const score = [pa ?? 0, pb ?? 0];
      if (pa == null && pb == null) return { winner: null, score, how: 'os dois abandonaram' };
      if (pa == null || pb == null) return { winner: pa == null ? m.b : m.a, score, how: 'abandono do draft' };
      if (pa !== pb) return { winner: pa > pb ? m.a : m.b, score, how: 'pontos do time no draft' };
      const ra = of(m.a)?.rating ?? 0, rb = of(m.b)?.rating ?? 0;
      return ra !== rb ? { winner: ra > rb ? m.a : m.b, score, how: 'desempate pelo overall do time' } : { winner: null, score, how: 'empate no draft' };
    }
    const seatOf = (uid) => st.seats.indexOf(uid);
    const score = [st.score[seatOf(m.a)], st.score[seatOf(m.b)]];
    const how = st.ended_by === 'desistencia' ? 'desistência' : st.ended_by === 'wo' ? 'W.O.' : 'partida';
    if (st.result?.winner) return { winner: st.result.winner, score, how };
    // empate no Fatal: soma das categorias reveladas (o mata-mata usa; no grupo vale o empate)
    const sum = [0, 0];
    for (const rd of st.rounds ?? []) { sum[0] += Number(rd.values?.[0]) || 0; sum[1] += Number(rd.values?.[1]) || 0; }
    return sum[0] !== sum[1] ? { winner: st.seats[sum[0] > sum[1] ? 0 : 1], score, how: 'desempate pela soma das categorias', soft: true } : { winner: null, score, how: 'empate' };
  }

  /** Fim de uma sala de campeonato (chamado por rooms dentro da transação do fim da partida). */
  rooms.hooks.matchFinished = (room) => {
    const ref = room.settings.tournament;
    const t = get(ref.id);
    if (t.status !== 'playing') return;
    const g = findGroupMatch(t, ref.match);
    if (g) {
      const m = t.state.groups[g[0]].matches[g[1]];
      const r = resultOf(t, room, m);
      // no grupo, empate no Fatal é empate (o desempate pela soma das categorias só vale no mata-mata)
      const winner = r.soft ? null : r.winner;
      decideGroup(t, g[0], g[1], winner, { score: r.score, decided_by: r.soft ? 'empate' : r.how });
    } else {
      const at = findMatch(t, ref.match);
      if (!at) return;
      const m = t.state.rounds[at[0]][at[1]];
      const r = resultOf(t, room, m);
      // mata-mata não termina empatado: persistindo, avança quem foi sorteado antes
      const winner = r.winner ?? (t.state.order.indexOf(m.a) < t.state.order.indexOf(m.b) ? m.a : m.b);
      decide(t, at[0], at[1], winner, { score: r.score, decided_by: r.winner ? r.how : 'desempate pela ordem da chave' });
    }
    save(t);
    queueMicrotask(() => { flushRooms(t.id); changed(t.id); });
  };
  /** Avisa o WebSocket das salas novas (depois da transação). */
  function flushRooms(id) {
    const t = get(id);
    const ids = t.state.new_rooms ?? [];
    if (!ids.length) return;
    delete t.state.new_rooms;
    save(t);
    for (const rid of ids) rooms.notify(rid);
  }

  // ------------------------------------------------------------------ visão para a tela
  function out(t, viewerId) {
    const ps = players(t.id);
    const name = new Map(ps.map((p) => [p.user_id, p.display_name || p.username]));
    const total = t.state.rounds?.length ?? 0;
    const roomInfo = (rid) => (rid ? db.get('SELECT code, status, created_at FROM rooms WHERE id = ?', [rid]) : null);
    const ready = (rid, uid) => !!db.get('SELECT is_ready FROM room_members WHERE room_id = ? AND user_id = ?', [rid, uid])?.is_ready;
    const woAfter = cfg().walkover_minutes * 60e3;
    const matchOut = (m) => {
      const ri = roomInfo(m.room_id);
      const mine = viewerId && (m.a === viewerId || m.b === viewerId);
      const rdy = ri && ri.status === 'lobby' ? { a: ready(m.room_id, m.a), b: ready(m.room_id, m.b) } : null;
      const woAt = ri && ri.status === 'lobby' && rdy.a !== rdy.b ? new Date(Date.parse(ri.created_at) + woAfter).toISOString() : null;
      return { id: m.id, a: m.a, b: m.b, a_name: m.a ? name.get(m.a) : null, b_name: m.b ? name.get(m.b) : null,
        winner: m.winner ?? null, done: !!(m.done || m.winner), draw: !!m.done && !m.winner, score: m.score ?? null, decided_by: m.decided_by ?? null, round: m.round ?? null,
        room: ri ? { id: m.room_id, status: ri.status, code: mine ? ri.code : null } : null, ready: rdy, walkover_at: woAt, mine: !!mine };
    };
    const rounds = (t.state.rounds ?? []).map((list, r) => ({ name: ROUND_NAME[list.length] ?? `${r + 1}ª rodada`, matches: list.map(matchOut) }));
    const groups = (t.state.groups ?? []).map((g) => ({ name: g.name, matches: g.matches.map(matchOut),
      table: standings(g, t.state.order).map((r, k) => ({ ...r, name: name.get(r.user_id), place: k + 1, qualified: !!t.state.qualified?.flat().includes(r.user_id) })) }));
    const open = [...groups.flatMap((g) => g.matches), ...rounds.flatMap((r) => r.matches)].filter((m) => m.mine && !m.done && m.room && ['lobby', 'playing'].includes(m.room.status));
    const myMatch = open[0] ?? null;
    return {
      id: t.id, code: isPlayer(t.id, viewerId) ? t.code : null, sport: t.sport, name: t.name, size: t.size, status: t.status,
      host_user_id: t.host_user_id, me: viewerId, settings: t.settings, created_at: t.created_at, finished_at: t.finished_at,
      players: ps.map((p) => ({ user_id: p.user_id, name: p.display_name || p.username })),
      rules: t.settings.rules ? { ...t.settings.rules,
        rarity_name: t.settings.rules.rarity_id ? db.get('SELECT name FROM card_rarities WHERE id = ?', [t.settings.rules.rarity_id])?.name ?? null : null,
        banned_names: (t.settings.rules.banned_categories ?? []).map((k) => categoriesOf(t.sport).find((c) => c.key === k)?.name ?? k) } : null,
      invited: (t.settings.invites ?? []).filter((i) => !ps.some((p) => p.user_id === i.user_id)).map((i) => db.get('SELECT username, display_name FROM users WHERE id = ?', [i.user_id])).filter(Boolean).map((u) => u.display_name || u.username),
      rounds, groups, my_match: myMatch, my_matches: open, total_rounds: total, format: t.settings.format ?? 'mata-mata', game: t.settings.game ?? 'fatal',
      champion: t.champion_user_id ? { user_id: t.champion_user_id, name: name.get(t.champion_user_id) } : null,
      prizes: t.state.prizes ?? null, prize_table: cfg().prizes[String(t.size)] ?? null,
      min_players: cfg().min_players,
    };
  }

  // ------------------------------------------------------------------ API
  return {
    onChange(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    out(id, viewerId) {
      const t = get(id);
      if (!isPlayer(id, viewerId)) throw new PackError(404, 'Campeonato não encontrado');
      return out(t, viewerId);
    },
    /** Campeonatos de que o jogador participa neste esporte (andando primeiro) e os campeões. */
    mine(userId, sport) {
      const rows = db.all(`SELECT t.id FROM tournaments t JOIN tournament_players p ON p.tournament_id = t.id
                           WHERE p.user_id = ? AND t.sport = ? AND t.status != 'abandoned'
                           ORDER BY CASE WHEN t.status IN ('lobby','playing') THEN 0 ELSE 1 END, t.updated_at DESC LIMIT 20`, [userId, sport]);
      return rows.map((r) => out(get(r.id), userId));
    },
    create(userId, { sport, name, size = 4, move_seconds = null, format = 'mata-mata', game = 'fatal', rules = null }) {
      categoriesOf(sport);
      const c = cfg();
      const n = Number(size);
      if (!c.sizes.includes(n)) throw new PackError(400, `Tamanho inválido: ${c.sizes.join(' ou ')} vagas`);
      const nm = String(name ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, c.name_max);
      if (!nm) throw new PackError(400, 'Dê um nome ao campeonato');
      const ms = move_seconds == null ? null : Number(move_seconds);
      if (ms != null && !c.move_seconds_options.includes(ms)) throw new PackError(400, `Tempo por jogada: ${c.move_seconds_options.join(', ')} segundos`);
      if (!FORMATS.includes(format)) throw new PackError(400, 'Formato inválido: mata-mata ou grupos');
      if (!GAMES.includes(game)) throw new PackError(400, 'Partida inválida: fatal ou draft');
      // regras personalizadas só no Fatal (no Draft as opções já são sorteadas iguais para os dois)
      const rl = game === 'fatal' && rules ? normalizeRules(sport, rules) : {};
      if (rl.rarity_id && !db.get('SELECT 1 AS x FROM card_rarities WHERE id = ? AND sport = ?', [rl.rarity_id, sport])) throw new PackError(400, 'Raridade desconhecida');
      const id = newId('tn');
      db.transaction(() => {
        db.run('INSERT INTO tournaments (id, code, sport, name, host_user_id, size, settings_json, state_json) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
          [id, newCode(), sport, nm, userId, n, { format, game, ...(ms && game === 'fatal' ? { move_seconds: ms } : {}), ...(Object.keys(rl).length ? { rules: rl } : {}) }, {}]);
        db.run('INSERT INTO tournament_players (tournament_id, user_id) VALUES (?, ?)', [id, userId]);
      });
      changed(id);
      return out(get(id), userId);
    },
    join(userId, code) {
      const c = String(code ?? '').trim().toUpperCase();
      const row = db.get("SELECT id FROM tournaments WHERE code = ? AND status IN ('lobby','playing')", [c]);
      if (!row) throw new PackError(404, 'Nenhum campeonato aberto com esse código');
      db.transaction(() => {
        const t = get(row.id);
        if (isPlayer(t.id, userId)) return;
        if (t.status !== 'lobby') throw new PackError(409, 'Esse campeonato já começou');
        if (players(t.id).length >= t.size) throw new PackError(409, `Campeonato cheio (${t.size} vagas)`);
        db.run('INSERT INTO tournament_players (tournament_id, user_id) VALUES (?, ?)', [t.id, userId]);
        save(t);
      });
      changed(row.id);
      return out(get(row.id), userId);
    },
    /** Sair antes de começar. Sem ninguém, o campeonato é cancelado; sem o organizador, passa para o próximo. */
    leave(userId, id) {
      db.transaction(() => {
        const t = get(id);
        if (!isPlayer(id, userId)) throw new PackError(404, 'Campeonato não encontrado');
        if (t.status !== 'lobby') throw new PackError(409, 'O campeonato já começou: jogue ou desista da sua partida');
        db.run('DELETE FROM tournament_players WHERE tournament_id = ? AND user_id = ?', [id, userId]);
        const rest = players(id);
        if (!rest.length) t.status = 'abandoned';
        else if (t.host_user_id === userId) t.host_user_id = rest[0].user_id;
        save(t);
      });
      changed(id);
      return { ok: true };
    },
    /** Sorteia a chave (semente guardada) e abre as partidas da 1ª rodada; vaga sem jogador é folga. */
    start(userId, id, { seed = crypto.randomBytes(16).toString('hex') } = {}) {
      db.transaction(() => {
        const t = get(id);
        if (t.host_user_id !== userId) throw new PackError(403, 'Só quem criou o campeonato pode começar');
        if (t.status !== 'lobby') throw new PackError(409, 'O campeonato já começou');
        const ps = players(id).map((p) => p.user_id);
        if (ps.length < cfg().min_players) throw new PackError(409, `Precisa de pelo menos ${cfg().min_players} jogadores`);
        const rng = rngFrom(`${seed}:chave`);
        const order = [...ps];
        for (let k = order.length - 1; k > 0; k--) { const j = Math.floor(rng() * (k + 1)); [order[k], order[j]] = [order[j], order[k]]; }
        t.status = 'playing';
        for (const p of ps) repos.users.incrementStat(p, t.sport, 'championship_played');
        if (t.settings.format === 'grupos') {
          // fase de grupos: todos contra todos; depois, final (1 grupo) ou semifinais cruzadas e final (2 grupos)
          const groups = makeGroups(order).map((g) => ({ ...g,
            matches: roundRobin(g.players).flatMap((pairs, r) => pairs.map(([a, b], k) => ({ id: `g${g.name}${r + 1}${k + 1}`, a, b, round: r + 1 }))) }));
          const ko = groups.length === 1 ? [[{ id: 'f1', a: null, b: null }]] : [[{ id: 's1', a: null, b: null }, { id: 's2', a: null, b: null }], [{ id: 'f1', a: null, b: null }]];
          t.state = { seed, order, groups, rounds: ko };
          openGroupMatches(t);
          save(t);
          return;
        }
        const P = ps.length <= 4 ? 4 : 8;
        const rounds = [];
        for (let len = P / 2, r = 0; len >= 1; len /= 2, r++) rounds.push(Array.from({ length: len }, (_, i) => ({ id: `r${r + 1}m${i + 1}`, a: null, b: null })));
        BRACKET[P].forEach(([x, y], i) => Object.assign(rounds[0][i], { a: order[x] ?? null, b: order[y] ?? null }));
        t.state = { seed, order, rounds };
        rounds[0].forEach((m, i) => {
          if (m.a && m.b) openMatch(t, m);
          else decide(t, 0, i, m.a ?? m.b, { decided_by: 'folga' });
        });
        save(t);
      });
      flushRooms(id);
      changed(id);
      return out(get(id), userId);
    },
    /** W.O. de uma partida parada no lobby: um pronto, o outro não, depois do prazo. Só o organizador. */
    walkover(userId, id, matchId, { now = Date.now() } = {}) {
      db.transaction(() => {
        const t = get(id);
        if (t.host_user_id !== userId) throw new PackError(403, 'Só quem criou o campeonato decide por W.O.');
        if (t.status !== 'playing') throw new PackError(409, 'O campeonato não está em andamento');
        const gat = findGroupMatch(t, String(matchId ?? ''));
        const at = gat ? null : findMatch(t, String(matchId ?? ''));
        if (!at && !gat) throw new PackError(404, 'Partida não encontrada');
        const m = gat ? t.state.groups[gat[0]].matches[gat[1]] : t.state.rounds[at[0]][at[1]];
        if (m.winner || m.done || !m.room_id) throw new PackError(409, 'Essa partida já foi decidida');
        const room = db.get('SELECT status, created_at FROM rooms WHERE id = ?', [m.room_id]);
        if (room.status !== 'lobby') throw new PackError(409, 'A partida já começou: ela termina pelas regras do Fatal');
        const rdy = (uid) => !!db.get('SELECT is_ready FROM room_members WHERE room_id = ? AND user_id = ?', [m.room_id, uid])?.is_ready;
        const [ra, rb] = [rdy(m.a), rdy(m.b)];
        if (ra === rb) throw new PackError(409, ra ? 'Os dois já estão prontos' : 'Ninguém está pronto ainda: W.O. só contra quem não apareceu');
        if (now < Date.parse(room.created_at) + cfg().walkover_minutes * 60e3) throw new PackError(409, `Espere ${cfg().walkover_minutes} minutos desde a abertura da partida`);
        const winner = ra ? m.a : m.b;
        rooms.walkoverLobby(m.room_id, winner);
        if (gat) decideGroup(t, gat[0], gat[1], winner, { score: [0, 0], decided_by: 'W.O.' });
        else decide(t, at[0], at[1], winner, { decided_by: 'W.O.' });
        save(t);
      });
      flushRooms(id);
      changed(id);
      return out(get(id), userId);
    },
    /**
     * Convite direto pelo nome de usuário (versão 2): quem já está no campeonato chama um amigo enquanto
     * as inscrições estão abertas. O amigo vê o convite na aba Amigos e no sino, e entra com um clique.
     */
    invite(userId, id, username) {
      const name = String(username ?? '').trim();
      if (!name) throw new PackError(400, 'Informe o nome de usuário');
      const target = repos.users.getByUsername(name);
      if (!target) throw new PackError(404, 'Nenhum jogador com esse nome de usuário');
      db.transaction(() => {
        const t = get(id);
        if (!isPlayer(id, userId)) throw new PackError(404, 'Campeonato não encontrado');
        if (t.status !== 'lobby') throw new PackError(409, 'Só dá para convidar enquanto as inscrições estão abertas');
        if (target.id === userId || isPlayer(id, target.id)) throw new PackError(409, 'Esse jogador já está no campeonato');
        if (players(id).length >= t.size) throw new PackError(409, `Campeonato cheio (${t.size} vagas)`);
        const list = (t.settings.invites ?? []).filter((i) => i.user_id !== target.id);
        list.push({ user_id: target.id, by: userId, at: nowIso() });
        t.settings.invites = list.slice(-20);
        save(t);
      });
      changed(id);
      return { ok: true, invited: { username: target.username, display_name: target.display_name } };
    },
    /** Convites abertos para o jogador (campeonatos com inscrição aberta onde ele ainda não está). */
    invites(userId, sport = null) {
      return db.all(`SELECT id FROM tournaments WHERE status = 'lobby' ${sport ? 'AND sport = ?' : ''} AND settings_json LIKE ? ORDER BY updated_at DESC LIMIT 20`,
        sport ? [sport, `%${userId}%`] : [`%${userId}%`])
        .map(({ id }) => get(id))
        .filter((t) => (t.settings.invites ?? []).some((i) => i.user_id === userId) && !isPlayer(t.id, userId) && players(t.id).length < t.size)
        .map((t) => {
          const inv = t.settings.invites.find((i) => i.user_id === userId);
          const by = db.get('SELECT username, display_name FROM users WHERE id = ?', [inv.by]);
          return { id: t.id, code: t.code, name: t.name, size: t.size, players: players(t.id).length, by: by ? by.display_name || by.username : null };
        });
    },
    /** Zerar créditos e cartas: campeonatos abertos são cancelados (as salas das partidas também). */
    abandonOpen() { db.run("UPDATE tournaments SET status = 'abandoned', updated_at = ? WHERE status IN ('lobby','playing')", [nowIso()]); },
  };
}
