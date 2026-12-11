// Draft de futebol e Squad Builder (Fase 6).
//
// Draft: paga a entrada → escolhe a formação (6 opções) → o capitão (5 opções) → toca em cada
// posição e escolhe 1 de 5 cartas compatíveis → reservas → joga até 4 partidas de mata-mata
// contra times da IA (montados com cartas reais do banco) → recompensa em moedas (e pacote para o
// campeão). Todo sorteio é feito no servidor com a semente do draft; opções já sorteadas ficam
// gravadas, então recarregar a página não troca as opções. As cartas do draft NÃO entram na coleção.
//
// Squad Builder: o time do jogador com as cartas da coleção (tabela squads), química, overall e
// amistosos contra a IA com moedas nas primeiras partidas do dia.

import crypto from 'node:crypto';
import { newId, nowIso } from '../lib/ids.js';
import { PackError, rngFrom } from '../packs/engine.js';
import { squadCatalog, formationById, publicFormation, fitsSlot, acceptedPositions, chemistry, teamRating, simulateMatch } from './football.js';

const SPORT = 'football';
const today = () => Math.floor(Date.now() / 86400e3);

/** Carrega cartas (forma enxuta usada pelas regras do time). */
function cardLoader(db) {
  const memo = new Map();
  const one = (id) => {
    if (!id) return null;
    if (memo.has(id)) return memo.get(id);
    const r = db.get(`SELECT c.id, c.player_id, c.overall, c.position, c.alt_positions_json, c.attributes_json, c.team_id, c.league_id,
                             c.nation_id, c.rarity_id, c.kind, p.display_name AS player_name
                      FROM cards c JOIN players p ON p.id = c.player_id WHERE c.id = ? AND c.sport = ?`, [id, SPORT]);
    const card = r && { ...r, alt_positions: JSON.parse(r.alt_positions_json || '[]'), attributes: JSON.parse(r.attributes_json || '{}') };
    if (card) { delete card.alt_positions_json; delete card.attributes_json; }
    memo.set(id, card ?? null);
    return card ?? null;
  };
  return one;
}

/** Sorteia k itens diferentes de uma lista (Fisher–Yates parcial). */
function sample(rng, list, k) {
  const a = [...list];
  const n = Math.min(k, a.length);
  for (let i = 0; i < n; i++) {
    const j = i + Math.floor(rng() * (a.length - i));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a.slice(0, n);
}

export function squadServices(db, repos, packs) {
  const load = cardLoader(db);
  const rulesCache = new Map();
  const rulesOf = (rid) => {
    if (!rulesCache.has(rid)) rulesCache.set(rid, repos.catalog.getRarity(rid)?.rules?.chem ?? {});
    return rulesCache.get(rid);
  };

  /** Ids das cartas atuais e obtíveis numa faixa de overall e em certas posições, sem jogadores já usados. */
  function candidates({ positions = null, min = 1, max = 100, excludePlayers = [] }) {
    const params = { s: SPORT, min, max };
    let where = 'c.sport = :s AND c.superseded_by IS NULL AND c.is_obtainable = 1 AND c.overall BETWEEN :min AND :max';
    if (positions) {
      where += ` AND c.position IN (${positions.map((_, i) => `:p${i}`).join(',')})`;
      positions.forEach((p, i) => { params[`p${i}`] = p; });
    }
    const rows = db.all(`SELECT c.id, c.player_id FROM cards c WHERE ${where} ORDER BY c.id`, params);
    const ex = new Set(excludePlayers);
    return rows.filter((r) => !ex.has(r.player_id));
  }

  /** k opções de cartas para uma posição, cada uma com um nível sorteado pelos pesos do draft. */
  function draftOptions(rng, { positions, excludePlayers, k }) {
    const tiers = squadCatalog().draft.tiers;
    const out = [];
    const used = new Set(excludePlayers);
    for (let n = 0; n < k; n++) {
      const order = [...tiers];
      let r = rng() * tiers.reduce((a, t) => a + t.weight, 0);
      let ti = 0;
      while (ti < tiers.length - 1 && (r -= tiers[ti].weight) >= 0) ti++;
      // Se o nível sorteado não tiver cartas, tenta os mais próximos (para baixo primeiro).
      const tryOrder = [ti, ...order.map((_, i) => i).filter((i) => i !== ti).sort((a, b) => Math.abs(a - ti) - Math.abs(b - ti) || a - b)];
      for (const t of tryOrder) {
        const pool = candidates({ positions, min: tiers[t].min, max: tiers[t].max, excludePlayers: [...used] });
        if (!pool.length) continue;
        const pick = pool[Math.floor(rng() * pool.length)];
        used.add(pick.player_id);
        out.push(pick.id);
        break;
      }
    }
    return out;
  }

  /** Time da IA: cartas reais do banco perto do overall pedido, numa formação sorteada. */
  function aiTeam(rng, target, name) {
    const forms = squadCatalog().formations;
    const f = forms[Math.floor(rng() * forms.length)];
    const used = [];
    const players = f.slots.map(([pos]) => {
      for (const spread of [2, 4, 7, 12, 30]) {
        const pool = candidates({ positions: acceptedPositions(pos), min: target - spread, max: target + spread, excludePlayers: used });
        if (pool.length) {
          const pick = pool[Math.floor(rng() * pool.length)];
          used.push(pick.player_id);
          return { card: load(pick.id), pos, chem: 3 };
        }
      }
      throw new PackError(409, 'Não há cartas suficientes no banco para montar o time da IA');
    });
    return { name, formation: f.id, players, bench: [], rating: teamRating(players.map((p) => p.card)) };
  }

  const view = (c) => c && { id: c.id, player_name: c.player_name, overall: c.overall, position: c.position };

  // ================================================================ DRAFT
  const draftCfg = () => squadCatalog().draft;

  function getDraft(userId, draftId) {
    const row = db.get('SELECT * FROM drafts WHERE id = ? AND user_id = ? AND sport = ?', [draftId, userId, SPORT]);
    if (!row) throw new PackError(404, 'Draft não encontrado');
    return { ...row, state: JSON.parse(row.state_json) };
  }
  const save = (d) => db.run('UPDATE drafts SET state_json = ?, status = ?, score = ?, finished_at = ? WHERE id = ?',
    [d.state, d.status, d.score ?? null, d.finished_at ?? null, d.id]);

  /** Resumo calculado do time do draft (química, overall, pontos). */
  function draftSummary(d) {
    const st = d.state;
    const f = st.formation ? formationById(st.formation) : null;
    const starters = f ? st.slots.map(load) : [];
    const chem = f ? chemistry(f, starters, rulesOf) : { per: [], total: 0, in_position: [] };
    const filled = starters.filter(Boolean);
    const rating = teamRating(filled);
    const count = (k) => new Set(filled.map((c) => c[k]).filter((x) => x != null)).size;
    return { rating, chemistry: chem.total, chem_per: chem.per, in_position: chem.in_position, filled: filled.length,
      leagues: count('league_id'), nations: count('nation_id'), clubs: count('team_id'), points: rating + chem.total };
  }

  function draftOut(d) {
    const st = d.state;
    const ids = new Set([...st.slots, ...st.bench, ...(st.captain_options ?? []), ...Object.values(st.options ?? {}).flat()].filter(Boolean));
    const f = st.formation ? formationById(st.formation) : null;
    return {
      id: d.id, status: d.status, seed: d.seed, created_at: d.created_at, finished_at: d.finished_at ?? null,
      step: st.step, formation: f ? publicFormation(f) : null,
      formation_options: (st.formation_options ?? []).map((id) => publicFormation(formationById(id))),
      captain_options: st.captain_options ?? [], captain: st.captain ?? null,
      slots: st.slots, bench: st.bench, options: st.options ?? {},
      rounds: st.rounds ?? [], rewards: st.rewards ?? null,
      next_round: d.status === 'playing' ? draftCfg().rounds[(st.rounds ?? []).length] ?? null : null,
      summary: draftSummary(d), card_ids: [...ids],
    };
  }

  const draft = {
    config() {
      const c = draftCfg();
      return { entry_cost: c.entry_cost, rounds: c.rounds, rewards_by_wins: c.rewards_by_wins, champion_pack: c.champion_pack,
        bench_size: squadCatalog().bench_size, pick_choices: c.pick_choices };
    },

    current(userId) {
      const row = db.get(`SELECT id FROM drafts WHERE user_id = ? AND sport = ? AND status IN ('building','playing')
                          ORDER BY created_at DESC, rowid DESC LIMIT 1`, [userId, SPORT]);
      return row ? draftOut(getDraft(userId, row.id)) : null;
    },

    get(userId, draftId) { return draftOut(getDraft(userId, draftId)); },

    history(userId, { limit = 20 } = {}) {
      return db.all(`SELECT id FROM drafts WHERE user_id = ? AND sport = ? AND status IN ('finished','abandoned')
                     ORDER BY COALESCE(finished_at, created_at) DESC, rowid DESC LIMIT ?`, [userId, SPORT, limit])
        .map((r) => draftOut(getDraft(userId, r.id)));
    },

    start(userId, { seed = crypto.randomBytes(16).toString('hex') } = {}) {
      const c = draftCfg();
      const id = newId('dr');
      db.transaction(() => {
        if (this.current(userId)) throw new PackError(409, 'Você já tem um draft em andamento. Termine ou abandone antes de começar outro.');
        const prog = repos.users.progress(userId, SPORT);
        if (!prog) throw new PackError(404, 'Jogador não encontrado');
        if (prog.coins < c.entry_cost) throw new PackError(402, `Moedas insuficientes: o draft custa ${c.entry_cost} e você tem ${prog.coins}`);
        if (c.entry_cost) repos.users.addCoins(userId, SPORT, -c.entry_cost);
        const forms = sample(rngFrom(`${seed}:formations`), squadCatalog().formations.map((f) => f.id), c.formation_choices);
        const bench = squadCatalog().bench_size;
        const state = { step: 'formation', formation_options: forms, formation: null, captain_options: [], captain: null,
          slots: Array(11).fill(null), bench: Array(bench).fill(null), options: {}, rounds: [], rewards: null, entry_cost: c.entry_cost };
        db.run('INSERT INTO drafts (id, sport, user_id, mode, seed, state_json, status) VALUES (?, ?, ?, ?, ?, ?, ?)',
          [id, SPORT, userId, 'solo', seed, state, 'building']);
        repos.users.incrementStat(userId, SPORT, 'drafts_started');
      });
      return { ...this.get(userId, id), coins: repos.users.progress(userId, SPORT).coins };
    },

    chooseFormation(userId, draftId, formationId) {
      const d = getDraft(userId, draftId);
      if (d.status !== 'building' || d.state.step !== 'formation') throw new PackError(409, 'A formação já foi escolhida');
      if (!d.state.formation_options.includes(formationId)) throw new PackError(400, 'Formação não está entre as opções');
      const f = formationById(formationId);
      const positions = [...new Set(f.slots.flatMap(([p]) => acceptedPositions(p)))];
      const c = draftCfg();
      const rng = rngFrom(`${d.seed}:captain`);
      const pool = candidates({ positions, min: c.captain_min_overall, max: 100 });
      // Um por jogador: nada de duas versões do mesmo jogador entre as opções.
      const seen = new Set();
      const opts = [];
      for (const r of sample(rng, pool, pool.length)) {
        if (seen.has(r.player_id)) continue;
        seen.add(r.player_id);
        opts.push(r.id);
        if (opts.length >= c.captain_choices) break;
      }
      if (!opts.length) throw new PackError(409, 'Não há cartas suficientes para sortear capitães');
      d.state.formation = formationId;
      d.state.captain_options = opts;
      d.state.step = 'captain';
      save(d);
      return draftOut(d);
    },

    chooseCaptain(userId, draftId, cardId) {
      const d = getDraft(userId, draftId);
      if (d.status !== 'building' || d.state.step !== 'captain') throw new PackError(409, 'O capitão já foi escolhido');
      if (!d.state.captain_options.includes(cardId)) throw new PackError(400, 'Carta não está entre as opções de capitão');
      const f = formationById(d.state.formation);
      const card = load(cardId);
      const natural = f.slots.findIndex(([p]) => acceptedPositions(p)[0] === card.position);
      const idx = natural >= 0 ? natural : f.slots.findIndex(([p]) => fitsSlot(card, p));
      d.state.slots[idx] = cardId;
      d.state.captain = cardId;
      d.state.step = 'squad';
      save(d);
      return draftOut(d);
    },

    /** Opções de uma posição ("s0".."s10" titulares, "b0".."b4" reservas). Sorteadas uma vez só. */
    slotOptions(userId, draftId, key) {
      const d = getDraft(userId, draftId);
      const st = d.state;
      if (d.status !== 'building' || st.step !== 'squad') throw new PackError(409, 'O time não está em montagem');
      const [kind, idx] = parseKey(key, st);
      if ((kind === 's' ? st.slots : st.bench)[idx]) throw new PackError(409, 'Essa posição já foi preenchida');
      if (!st.options[key]) {
        const f = formationById(st.formation);
        const inTeam = [...st.slots, ...st.bench].filter(Boolean).map((id) => load(id).player_id);
        const positions = kind === 's' ? acceptedPositions(f.slots[idx][0]) : null;
        // Semente por posição e número de sorteios já feitos: nada depende da ordem dos toques.
        const nth = Object.keys(st.options).length + st.slots.filter(Boolean).length + st.bench.filter(Boolean).length;
        const opts = draftOptions(rngFrom(`${d.seed}:${key}:${nth}`), { positions, excludePlayers: inTeam, k: draftCfg().pick_choices });
        if (!opts.length) throw new PackError(409, 'Não há cartas para essa posição');
        st.options[key] = opts;
        save(d);
      }
      return draftOut(d);
    },

    pick(userId, draftId, key, cardId) {
      const d = getDraft(userId, draftId);
      const st = d.state;
      if (d.status !== 'building' || st.step !== 'squad') throw new PackError(409, 'O time não está em montagem');
      const [kind, idx] = parseKey(key, st);
      const list = kind === 's' ? st.slots : st.bench;
      if (list[idx]) throw new PackError(409, 'Essa posição já foi preenchida');
      if (!(st.options[key] ?? []).includes(cardId)) throw new PackError(400, 'Carta não está entre as opções dessa posição');
      const pid = load(cardId).player_id;
      if ([...st.slots, ...st.bench].filter(Boolean).some((id) => load(id).player_id === pid)) throw new PackError(409, 'Esse jogador já está no seu time');
      list[idx] = cardId;
      delete st.options[key];
      save(d);
      return draftOut(d);
    },

    /** Troca duas posições (titular ↔ titular, titular ↔ reserva). */
    swap(userId, draftId, a, b) {
      const d = getDraft(userId, draftId);
      const st = d.state;
      if (d.status !== 'building' || st.step !== 'squad') throw new PackError(409, 'O time não está em montagem');
      const [ka, ia] = parseKey(a, st), [kb, ib] = parseKey(b, st);
      const la = ka === 's' ? st.slots : st.bench, lb = kb === 's' ? st.slots : st.bench;
      if (!la[ia] && !lb[ib]) throw new PackError(400, 'Nada para trocar');
      if (st.options[a] || st.options[b]) throw new PackError(409, 'Escolha a carta da posição antes de trocar');
      [la[ia], lb[ib]] = [lb[ib], la[ia]];
      save(d);
      return draftOut(d);
    },

    finish(userId, draftId) {
      const d = getDraft(userId, draftId);
      if (d.status !== 'building' || d.state.step !== 'squad') throw new PackError(409, 'O time não está em montagem');
      if (d.state.slots.some((x) => !x)) throw new PackError(400, 'Complete os 11 titulares antes de jogar');
      d.state.step = 'done';
      d.status = 'playing';
      d.state.options = {};
      d.score = draftSummary(d).points;
      save(d);
      return draftOut(d);
    },

    /** Joga a próxima rodada. Perder ou ganhar a final encerra o draft e dá a recompensa. */
    play(userId, draftId) {
      let out;
      db.transaction(() => {
        const d = getDraft(userId, draftId);
        if (d.status !== 'playing') throw new PackError(409, 'Este draft não está na fase de jogos');
        const st = d.state;
        const rounds = draftCfg().rounds;
        const ri = st.rounds.length;
        const round = rounds[ri];
        const rng = rngFrom(`${d.seed}:round:${ri}`);
        const f = formationById(st.formation);
        const starters = st.slots.map(load);
        const chem = chemistry(f, starters, rulesOf);
        const home = { name: 'Seu draft', formation: f.id, players: starters.map((c, i) => ({ card: c, pos: f.slots[i][0], chem: chem.per[i] })),
          bench: st.bench.map(load).filter(Boolean) };
        const away = aiTeam(rng, round.target, `IA · ${round.name}`);
        const sim = simulateMatch({ home, away, rng, knockout: true });
        const matchId = saveMatch({ mode: 'draft', seed: `${d.seed}:round:${ri}`, userId, home, away, sim, ref: d.id, round: round.name });
        const won = sim.winner === 'home';
        st.rounds.push({ round: round.name, match_id: matchId, won, score: sim.score, penalties: sim.penalties ? { home: sim.penalties.home, away: sim.penalties.away } : null,
          opponent: { name: away.name, rating: away.rating } });
        repos.users.incrementStat(userId, SPORT, won ? 'draft_wins' : 'draft_losses');
        if (!won || st.rounds.length === rounds.length) finishDraft(userId, d);
        else save(d);
        out = { draft: draftOut(d), match: matchOut(matchId) };
      });
      return { ...out, coins: repos.users.progress(userId, SPORT).coins };
    },

    abandon(userId, draftId) {
      let out;
      db.transaction(() => {
        const d = getDraft(userId, draftId);
        if (!['building', 'playing'].includes(d.status)) throw new PackError(409, 'Este draft já terminou');
        if (d.status === 'playing') finishDraft(userId, d); // já jogou: recebe pelo que ganhou
        else { d.status = 'abandoned'; d.finished_at = nowIso(); save(d); }
        out = draftOut(d);
      });
      return { ...out, coins: repos.users.progress(userId, SPORT).coins };
    },
  };

  function parseKey(key, st) {
    const m = /^([sb])(\d{1,2})$/.exec(String(key));
    if (!m) throw new PackError(400, 'Posição inválida');
    const idx = Number(m[2]);
    if (idx >= (m[1] === 's' ? st.slots.length : st.bench.length)) throw new PackError(400, 'Posição inválida');
    return [m[1], idx];
  }

  function finishDraft(userId, d) {
    const c = draftCfg();
    const wins = d.state.rounds.filter((r) => r.won).length;
    const coins = c.rewards_by_wins[Math.min(wins, c.rewards_by_wins.length - 1)] ?? 0;
    const champion = wins === c.rounds.length;
    if (coins) repos.users.addCoins(userId, SPORT, coins);
    let pack = null;
    if (champion && c.champion_pack) {
      const o = packs.open(userId, SPORT, c.champion_pack, { free: true, seed: `${d.seed}:premio` });
      pack = { opening_id: o.id, pack_id: o.pack_id, pack_name: o.pack_name };
    }
    d.state.rewards = { wins, coins, champion, pack };
    d.status = 'finished';
    d.finished_at = nowIso();
    d.score = draftSummary(d).points;
    save(d);
    if (champion) repos.users.incrementStat(userId, SPORT, 'draft_titles');
  }

  // ================================================================ PARTIDAS
  function saveMatch({ mode, seed, userId, home, away, sim, ref, round = null, extra = {} }) {
    const id = newId('mt');
    const side = (s) => ({ name: s.name, formation: s.formation, rating: teamRating(s.players.map((p) => p.card)),
      players: s.players.map((p) => ({ card_id: p.card.id, pos: p.pos, chem: p.chem })), bench: (s.bench ?? []).map((c) => c.id) });
    db.run('INSERT INTO matches (id, sport, mode, seed, participants_json, result_json, winner_user_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      [id, SPORT, mode, seed, { user_id: userId, ref, round, home: side(home), away: side(away) }, { ...sim, ...extra }, sim.winner === 'home' ? userId : null, nowIso()]);
    return id;
  }
  function matchOut(id) {
    const r = db.get('SELECT * FROM matches WHERE id = ?', [id]);
    if (!r) return null;
    const parts = JSON.parse(r.participants_json);
    const res = JSON.parse(r.result_json);
    const ids = new Set([...parts.home.players, ...parts.away.players].map((p) => p.card_id).concat(parts.home.bench ?? []));
    return { id: r.id, mode: r.mode, seed: r.seed, created_at: r.created_at, round: parts.round, home: parts.home, away: parts.away, ...res, card_ids: [...ids] };
  }
  function getMatch(userId, id) {
    const r = db.get('SELECT participants_json FROM matches WHERE id = ?', [id]);
    if (!r || JSON.parse(r.participants_json).user_id !== userId) throw new PackError(404, 'Partida não encontrada');
    return matchOut(id);
  }

  // ================================================================ SQUAD BUILDER
  const benchSize = () => squadCatalog().bench_size + 2; // o time da coleção tem 7 reservas

  function ownedCard(userId, ucId) {
    const r = db.get(`SELECT uc.id, uc.card_id FROM user_cards uc JOIN cards c ON c.id = uc.card_id WHERE uc.id = ? AND uc.user_id = ? AND c.sport = ?`, [ucId, userId, SPORT]);
    return r ? { user_card_id: r.id, ...load(r.card_id) } : null;
  }
  function activeSquad(userId) {
    return db.get('SELECT * FROM squads WHERE user_id = ? AND sport = ? AND is_active = 1', [userId, SPORT]);
  }
  function squadOut(userId) {
    const row = activeSquad(userId);
    const formation = formationById(row?.formation) ?? squadCatalog().formations[0];
    // Carta vendida depois de escalada: a posição volta a ficar vazia.
    const fix = (list, n) => Array.from({ length: n }, (_, i) => (list[i] && ownedCard(userId, list[i]) ? list[i] : null));
    const slots = fix(row ? JSON.parse(row.slots_json) : [], 11);
    const bench = fix(row ? JSON.parse(row.bench_json) : [], benchSize());
    const cards = slots.map((u) => u && ownedCard(userId, u));
    const chem = chemistry(formation, cards, rulesOf);
    const filled = cards.filter(Boolean);
    const stats = repos.users.stats(userId, SPORT);
    const rewardedToday = (stats.friendly_day ?? -1) === today() ? (stats.friendly_today ?? 0) : 0;
    return {
      id: row?.id ?? null, name: row?.name ?? 'Meu time', formation: publicFormation(formation),
      formations: squadCatalog().formations.map(publicFormation),
      positions_ok: Object.fromEntries(Object.entries(squadCatalog().positions_ok).filter(([k]) => !k.startsWith('_'))),
      slots, bench, card_of: Object.fromEntries([...slots, ...bench].filter(Boolean).map((u) => [u, ownedCard(userId, u).id])),
      summary: { rating: teamRating(filled), chemistry: chem.total, chem_per: chem.per, in_position: chem.in_position, filled: filled.length },
      friendly: { difficulties: squadCatalog().friendly.difficulties, rewarded_left: Math.max(0, squadCatalog().friendly.rewarded_per_day - rewardedToday) },
    };
  }

  const squad = {
    get: squadOut,

    /** Grava o time. Valida dono, esporte, cópias repetidas e jogador repetido. */
    save(userId, { formation, slots, bench = [], name = 'Meu time' }) {
      const f = formationById(formation);
      if (!f) throw new PackError(400, 'Formação inválida');
      if (!Array.isArray(slots) || slots.length !== 11) throw new PackError(400, 'O time precisa de 11 posições');
      if (!Array.isArray(bench) || bench.length > benchSize()) throw new PackError(400, `No máximo ${benchSize()} reservas`);
      const all = [...slots, ...bench].filter(Boolean);
      if (new Set(all).size !== all.length) throw new PackError(400, 'A mesma carta aparece duas vezes');
      const players = new Set();
      for (const u of all) {
        const c = ownedCard(userId, u);
        if (!c) throw new PackError(404, 'Carta não encontrada na sua coleção');
        if (players.has(c.player_id)) throw new PackError(400, `${c.player_name} aparece duas vezes no time`);
        players.add(c.player_id);
      }
      const nm = String(name).trim().slice(0, 40) || 'Meu time';
      const padBench = Array.from({ length: benchSize() }, (_, i) => bench[i] ?? null);
      db.transaction(() => {
        const cur = activeSquad(userId);
        if (cur) db.run('UPDATE squads SET name = ?, formation = ?, slots_json = ?, bench_json = ?, updated_at = ? WHERE id = ?', [nm, f.id, slots, padBench, nowIso(), cur.id]);
        else db.run('INSERT INTO squads (id, user_id, sport, name, formation, slots_json, bench_json, is_active) VALUES (?, ?, ?, ?, ?, ?, ?, 1)', [newId('sq'), userId, SPORT, nm, f.id, slots, padBench]);
      });
      return squadOut(userId);
    },

    /** Preenche com as melhores cartas da coleção (por overall), um jogador por posição. */
    auto(userId, formationId) {
      const f = formationById(formationId) ?? squadCatalog().formations[0];
      const owned = db.all(`SELECT uc.id AS uc, c.id FROM user_cards uc JOIN cards c ON c.id = uc.card_id
                            WHERE uc.user_id = ? AND c.sport = ? ORDER BY c.overall DESC, c.id`, [userId, SPORT])
        .map((r) => ({ uc: r.uc, card: load(r.id) }));
      const usedPlayers = new Set();
      const slots = Array(11).fill(null);
      // Posições mais difíceis de preencher primeiro (goleiro, laterais), depois o resto.
      const order = f.slots.map(([p], i) => [i, owned.filter((o) => fitsSlot(o.card, p)).length]).sort((a, b) => a[1] - b[1]).map(([i]) => i);
      for (const i of order) {
        const o = owned.find((x) => !usedPlayers.has(x.card.player_id) && fitsSlot(x.card, f.slots[i][0]));
        if (o) { slots[i] = o.uc; usedPlayers.add(o.card.player_id); }
      }
      const bench = [];
      for (const o of owned) {
        if (bench.length >= benchSize()) break;
        if (usedPlayers.has(o.card.player_id)) continue;
        bench.push(o.uc);
        usedPlayers.add(o.card.player_id);
      }
      return this.save(userId, { formation: f.id, slots, bench, name: activeSquad(userId)?.name ?? 'Meu time' });
    },

    /** Amistoso contra a IA com o time salvo. */
    friendly(userId, difficultyId, { seed = crypto.randomBytes(12).toString('hex') } = {}) {
      const cfg = squadCatalog().friendly;
      const diff = cfg.difficulties.find((x) => x.id === difficultyId);
      if (!diff) throw new PackError(400, 'Dificuldade inválida');
      let out;
      db.transaction(() => {
        const sq = squadOut(userId);
        if (sq.summary.filled < 11) throw new PackError(400, 'Escale os 11 titulares antes de jogar');
        const f = formationById(sq.formation.id);
        const rng = rngFrom(`${seed}:amistoso`);
        const home = { name: sq.name, formation: f.id,
          players: sq.slots.map((u, i) => ({ card: load(sq.card_of[u]), pos: f.slots[i][0], chem: sq.summary.chem_per[i] })),
          bench: sq.bench.filter(Boolean).map((u) => load(sq.card_of[u])) };
        const away = aiTeam(rng, diff.target, `IA · ${diff.name}`);
        const sim = simulateMatch({ home, away, rng, knockout: false });
        const stats = repos.users.stats(userId, SPORT);
        const n = (stats.friendly_day ?? -1) === today() ? (stats.friendly_today ?? 0) : 0;
        const result = sim.winner === 'home' ? 'win' : sim.winner === 'away' ? 'loss' : 'draw';
        const coins = n < cfg.rewarded_per_day ? diff[result] : 0;
        if (coins) repos.users.addCoins(userId, SPORT, coins);
        const set = (k, v) => db.run(`INSERT INTO user_statistics (user_id, sport, key, value) VALUES (?, ?, ?, ?)
                                       ON CONFLICT(user_id, sport, key) DO UPDATE SET value = excluded.value`, [userId, SPORT, k, v]);
        set('friendly_day', today());
        set('friendly_today', n + 1);
        repos.users.incrementStat(userId, SPORT, `friendly_${result}s`);
        const id = saveMatch({ mode: 'friendly', seed, userId, home, away, sim, ref: sq.id, round: `Amistoso ${diff.name}`, extra: { reward: { coins, result } } });
        out = matchOut(id);
      });
      return { match: out, coins: repos.users.progress(userId, SPORT).coins };
    },
  };

  return { draft, squad, match: { get: getMatch }, load, view };
}
