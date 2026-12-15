// Draft e time da coleção (Squad Builder) do futebol (Fase 6) e do basquete (Fase 7).
//
// Draft: paga a entrada → escolhe a formação (futebol: 6 opções; basquete: quinteto fixo) → o capitão
// (5 opções) → toca em cada posição e escolhe 1 de 5 cartas compatíveis → reservas → joga até 4
// partidas de mata-mata contra times da IA (montados com cartas reais do banco) → recompensa em
// moedas (e pacote para o campeão). Todo sorteio é feito no servidor com a semente do draft; opções
// já sorteadas ficam gravadas, então recarregar a página não troca as opções. As cartas do draft
// NÃO entram na coleção.
//
// Squad Builder: o time do jogador com as cartas da coleção (tabela squads), química, overall e
// amistosos contra a IA com moedas nas primeiras partidas do dia.
//
// As regras de cada esporte (formações, química, simulação) ficam em football.js e basketball.js,
// com a mesma interface.

import crypto from 'node:crypto';
import { newId, nowIso } from '../lib/ids.js';
import { PackError, rngFrom, getPack } from '../packs/engine.js';
import { artOnlyClause } from '../images/cardart.js';
import * as football from './football.js';
import * as basketball from './basketball.js';

const RULES = { football, basketball };
const today = () => Math.floor(Date.now() / 86400e3);
export const rulesFor = (sport) => {
  const r = RULES[sport];
  if (!r) throw new PackError(400, 'Esporte inválido');
  return r;
};

/** Carrega cartas (forma enxuta usada pelas regras do time). Inclui a conferência do time (basquete). */
function cardLoader(db) {
  const memo = new Map();
  return (id) => {
    if (!id) return null;
    if (memo.has(id)) return memo.get(id);
    const r = db.get(`SELECT c.id, c.sport, c.player_id, c.overall, c.position, c.alt_positions_json, c.attributes_json, c.team_id, c.league_id,
                             c.nation_id, c.rarity_id, c.kind, c.season_id, p.display_name AS player_name, t.conference AS conference
                      FROM cards c JOIN players p ON p.id = c.player_id LEFT JOIN teams t ON t.id = c.team_id WHERE c.id = ?`, [id]);
    const card = r && { ...r, alt_positions: JSON.parse(r.alt_positions_json || '[]'), attributes: JSON.parse(r.attributes_json || '{}') };
    if (card) { delete card.alt_positions_json; delete card.attributes_json; }
    memo.set(id, card ?? null);
    return card ?? null;
  };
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
  const cat = (sport) => rulesFor(sport).squadCatalog();
  const hooks = {}; // Fase 9: a sala é avisada quando um draft de sala termina

  /** Cartas atuais e obtíveis numa faixa de overall e em certas posições, sem jogadores já usados. */
  function candidates({ sport, positions = null, min = 1, max = 100, excludePlayers = [] }) {
    const params = { s: sport, min, max };
    let where = 'c.sport = :s AND c.superseded_by IS NULL AND c.is_obtainable = 1 AND c.overall BETWEEN :min AND :max';
    if (positions) {
      where += ` AND c.position IN (${positions.map((_, i) => `:p${i}`).join(',')})`;
      positions.forEach((p, i) => { params[`p${i}`] = p; });
    }
    const rows = db.all(`SELECT c.id, c.player_id FROM cards c WHERE ${where}${artOnlyClause(db, sport, 'c.player_id', 'c.overall')} ORDER BY c.id`, params);
    const ex = new Set(excludePlayers);
    return rows.filter((r) => !ex.has(r.player_id));
  }

  /** k opções de cartas para uma posição, cada uma com um nível sorteado pelos pesos do draft. */
  function draftOptions(rng, { sport, positions, excludePlayers, k }) {
    const tiers = cat(sport).draft.tiers;
    const out = [];
    const used = new Set(excludePlayers);
    for (let n = 0; n < k; n++) {
      let r = rng() * tiers.reduce((a, t) => a + t.weight, 0);
      let ti = 0;
      while (ti < tiers.length - 1 && (r -= tiers[ti].weight) >= 0) ti++;
      // Se o nível sorteado não tiver cartas, tenta os mais próximos (para baixo primeiro).
      const tryOrder = [ti, ...tiers.map((_, i) => i).filter((i) => i !== ti).sort((a, b) => Math.abs(a - ti) - Math.abs(b - ti) || a - b)];
      for (const t of tryOrder) {
        const pool = candidates({ sport, positions, min: tiers[t].min, max: tiers[t].max, excludePlayers: [...used] });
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
  function aiTeam(rng, sport, target, name) {
    const R = rulesFor(sport);
    const forms = R.squadCatalog().formations;
    const f = forms[Math.floor(rng() * forms.length)];
    const used = [];
    const pickNear = (positions) => {
      for (const spread of [2, 4, 7, 12, 30]) {
        const pool = candidates({ sport, positions, min: target - spread, max: target + spread, excludePlayers: used });
        if (pool.length) {
          const pick = pool[Math.floor(rng() * pool.length)];
          used.push(pick.player_id);
          return load(pick.id);
        }
      }
      throw new PackError(409, 'Não há cartas suficientes no banco para montar o time da IA');
    };
    const players = f.slots.map(([pos]) => ({ card: pickNear(R.acceptedPositions(pos)), pos, chem: 3 }));
    // Basquete: a IA também tem reservas (rodízio); no futebol a IA joga com os 11.
    const bench = sport === 'basketball' ? f.slots.slice(0, 3).map(([pos]) => pickNear(R.acceptedPositions(pos))) : [];
    return { name, formation: f.id, players, bench, rating: R.teamRating(players.map((p) => p.card)) };
  }

  // ================================================================ DRAFT
  function getDraft(userId, draftId) {
    const row = db.get('SELECT * FROM drafts WHERE id = ? AND user_id = ?', [draftId, userId]);
    if (!row) throw new PackError(404, 'Draft não encontrado');
    return { ...row, state: JSON.parse(row.state_json) };
  }
  const save = (d) => db.run('UPDATE drafts SET state_json = ?, status = ?, score = ?, finished_at = ? WHERE id = ?',
    [d.state, d.status, d.score ?? null, d.finished_at ?? null, d.id]);

  /** Resumo de um time: overall, química, contagens, pontos e (basquete) equilíbrio. */
  function teamSummary(sport, formation, starters) {
    const R = rulesFor(sport);
    const chem = formation ? R.chemistry(formation, starters, rulesOf) : { per: [], total: 0, in_position: [] };
    const filled = starters.filter(Boolean);
    const rating = R.teamRating(filled);
    const count = (k) => new Set(filled.map((c) => c[k]).filter((x) => x != null)).size;
    const slots = formation?.slots.length ?? R.squadCatalog().formations[0].slots.length;
    // Basquete não tem química: os pontos do Draft são só o overall do time.
    const hasChem = sport !== 'basketball';
    return {
      rating, chemistry: hasChem ? chem.total : null, chem_max: hasChem ? slots * R.squadCatalog().chemistry.max_per_player : null, chem_per: chem.per, in_position: chem.in_position,
      filled: filled.length, size: slots, clubs: count('team_id'), nations: count('nation_id'),
      leagues: sport === 'basketball' ? count('conference') : count('league_id'), points: rating + (hasChem ? chem.total : 0),
      balance: R.balance ? R.balance(filled) : null,
    };
  }
  function draftSummary(d) {
    const f = d.state.formation ? rulesFor(d.sport).formationById(d.state.formation) : null;
    return teamSummary(d.sport, f, f ? d.state.slots.map(load) : []);
  }

  function draftOut(d) {
    const st = d.state;
    const R = rulesFor(d.sport);
    const ids = new Set([...st.slots, ...st.bench, ...(st.captain_options ?? []), ...Object.values(st.options ?? {}).flat()].filter(Boolean));
    const f = st.formation ? R.formationById(st.formation) : null;
    return {
      id: d.id, sport: d.sport, status: d.status, seed: d.seed, mode: d.mode ?? 'solo', room_id: d.room_id ?? null, created_at: d.created_at, finished_at: d.finished_at ?? null,
      step: st.step, formation: f ? R.publicFormation(f) : null,
      formation_options: (st.formation_options ?? []).map((id) => R.publicFormation(R.formationById(id))),
      captain_options: st.captain_options ?? [], captain: st.captain ?? null,
      slots: st.slots, bench: st.bench, options: st.options ?? {},
      rounds: st.rounds ?? [], rewards: st.rewards ?? null,
      kind: st.kind ?? 'classico',
      next_round: d.status === 'playing' ? roundsOf(d)[(st.rounds ?? []).length] ?? null : null,
      summary: draftSummary(d), card_ids: [...ids],
    };
  }

  const building = (d, step) => {
    if (d.status !== 'building' || d.state.step !== step) {
      throw new PackError(409, { formation: 'A formação já foi escolhida', captain: 'O capitão já foi escolhido', squad: 'O time não está em montagem' }[step]);
    }
  };

  const draft = {
    config(sport) {
      const c = cat(sport).draft;
      const pack = c.champion_pack ? getPack(sport, c.champion_pack) : null;
      return { entry_cost: c.entry_cost, rounds: c.rounds, rewards_by_wins: c.rewards_by_wins, champion_pack: c.champion_pack,
        champion_pack_name: pack?.name ?? null, bench_size: cat(sport).bench_size, pick_choices: c.pick_choices, quick: quickOf(sport) };
    },

    current(userId, sport) {
      const row = db.get(`SELECT id FROM drafts WHERE user_id = ? AND sport = ? AND mode = 'solo' AND status IN ('building','playing')
                          ORDER BY created_at DESC, rowid DESC LIMIT 1`, [userId, sport]);
      return row ? draftOut(getDraft(userId, row.id)) : null;
    },

    get(userId, draftId) { return draftOut(getDraft(userId, draftId)); },

    history(userId, sport, { limit = 20 } = {}) {
      return db.all(`SELECT id FROM drafts WHERE user_id = ? AND sport = ? AND mode = 'solo' AND status IN ('finished','abandoned')
                     ORDER BY COALESCE(finished_at, created_at) DESC, rowid DESC LIMIT ?`, [userId, sport, limit])
        .map((r) => draftOut(getDraft(userId, r.id)));
    },

    /**
     * Começa um draft. Com roomId (Fase 9): draft de sala — sem entrada, semente comum a todos da
     * sala, e no fim vai para o ranking da sala em vez dos jogos contra a IA.
     */
    start(userId, sport, { seed = crypto.randomBytes(16).toString('hex'), roomId = null, quick = false } = {}) {
      const R = rulesFor(sport);
      const c = R.squadCatalog().draft;
      const id = newId('dr');
      const kind = !roomId && quick ? 'rapido' : 'classico';
      const entry = roomId ? 0 : kind === 'rapido' ? cat(sport).quick_draft.entry_cost : c.entry_cost;
      db.transaction(() => {
        if (!roomId && this.current(userId, sport)) throw new PackError(409, 'Você já tem um draft em andamento. Termine ou abandone antes de começar outro.');
        const prog = repos.users.progress(userId, sport);
        if (!prog) throw new PackError(404, 'Jogador não encontrado');
        if (prog.coins < entry) throw new PackError(402, `Moedas insuficientes: o draft custa ${entry} e você tem ${prog.coins}`);
        if (entry) repos.users.addCoins(userId, sport, -entry);
        const forms = sample(rngFrom(`${seed}:formations`), R.squadCatalog().formations.map((f) => f.id), c.formation_choices);
        const size = R.squadCatalog().formations[0].slots.length;
        const state = { step: 'formation', formation_options: forms, formation: null, captain_options: [], captain: null,
          slots: Array(size).fill(null), bench: Array(R.squadCatalog().bench_size).fill(null), options: {}, rounds: [], rewards: null, entry_cost: entry, kind };
        db.run('INSERT INTO drafts (id, sport, user_id, room_id, mode, seed, state_json, status) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
          [id, sport, userId, roomId, roomId ? 'room' : 'solo', seed, state, 'building']);
        repos.users.incrementStat(userId, sport, 'drafts_started');
      });
      // Só uma formação possível (basquete): já escolhe e vai direto para o capitão.
      if (R.squadCatalog().formations.length === 1) this.chooseFormation(userId, id, R.squadCatalog().formations[0].id);
      return { ...this.get(userId, id), coins: repos.users.progress(userId, sport).coins };
    },

    chooseFormation(userId, draftId, formationId) {
      const d = getDraft(userId, draftId);
      building(d, 'formation');
      if (!d.state.formation_options.includes(formationId)) throw new PackError(400, 'Formação não está entre as opções');
      const R = rulesFor(d.sport);
      const f = R.formationById(formationId);
      const positions = [...new Set(f.slots.flatMap(([p]) => R.acceptedPositions(p)))];
      const c = R.squadCatalog().draft;
      const rng = rngFrom(`${d.seed}:captain`);
      const pool = candidates({ sport: d.sport, positions, min: c.captain_min_overall, max: 100 });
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
      building(d, 'captain');
      if (!d.state.captain_options.includes(cardId)) throw new PackError(400, 'Carta não está entre as opções de capitão');
      const R = rulesFor(d.sport);
      const f = R.formationById(d.state.formation);
      const card = load(cardId);
      const natural = f.slots.findIndex(([p]) => R.acceptedPositions(p)[0] === card.position);
      const idx = natural >= 0 ? natural : f.slots.findIndex(([p]) => R.fitsSlot(card, p));
      d.state.slots[idx] = cardId;
      d.state.captain = cardId;
      d.state.step = 'squad';
      save(d);
      return draftOut(d);
    },

    /** Opções de uma posição ("s0".. titulares, "b0".. reservas). Sorteadas uma vez só. */
    slotOptions(userId, draftId, key) {
      const d = getDraft(userId, draftId);
      const st = d.state;
      building(d, 'squad');
      const [kind, idx] = parseKey(key, st);
      if ((kind === 's' ? st.slots : st.bench)[idx]) throw new PackError(409, 'Essa posição já foi preenchida');
      if (!st.options[key]) {
        const R = rulesFor(d.sport);
        const f = R.formationById(st.formation);
        const inTeam = [...st.slots, ...st.bench].filter(Boolean).map((id) => load(id).player_id);
        const positions = kind === 's' ? R.acceptedPositions(f.slots[idx][0]) : null;
        // Semente por posição e número de sorteios já feitos: nada depende da ordem dos toques.
        const nth = Object.keys(st.options).length + st.slots.filter(Boolean).length + st.bench.filter(Boolean).length;
        const opts = draftOptions(rngFrom(`${d.seed}:${key}:${nth}`), { sport: d.sport, positions, excludePlayers: inTeam, k: R.squadCatalog().draft.pick_choices });
        if (!opts.length) throw new PackError(409, 'Não há cartas para essa posição');
        st.options[key] = opts;
        save(d);
      }
      return draftOut(d);
    },

    pick(userId, draftId, key, cardId) {
      const d = getDraft(userId, draftId);
      const st = d.state;
      building(d, 'squad');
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
      building(d, 'squad');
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
      building(d, 'squad');
      if (d.state.slots.some((x) => !x)) throw new PackError(400, `Complete os ${d.state.slots.length} titulares antes de jogar`);
      d.state.step = 'done';
      d.state.options = {};
      d.score = draftSummary(d).points;
      if (d.mode === 'room') {
        // Draft de sala: o time vai direto para o ranking da sala.
        d.status = 'finished';
        d.finished_at = nowIso();
        save(d);
        hooks.roomDraftDone?.(d.room_id, userId);
        return draftOut(getDraft(userId, d.id));
      }
      d.status = 'playing';
      save(d);
      return draftOut(d);
    },

    /** Joga a próxima rodada. Perder ou ganhar a final encerra o draft e dá a recompensa. */
    play(userId, draftId) {
      let out, sport;
      db.transaction(() => {
        const d = getDraft(userId, draftId);
        sport = d.sport;
        if (d.status !== 'playing') throw new PackError(409, 'Este draft não está na fase de jogos');
        const R = rulesFor(d.sport);
        const st = d.state;
        const rounds = roundsOf(d);
        const ri = st.rounds.length;
        const round = rounds[ri];
        const rng = rngFrom(`${d.seed}:round:${ri}`);
        const f = R.formationById(st.formation);
        const starters = st.slots.map(load);
        const chem = R.chemistry(f, starters, rulesOf);
        const home = { name: 'Seu draft', formation: f.id, players: starters.map((c, i) => ({ card: c, pos: f.slots[i][0], chem: chem.per[i] })),
          bench: st.bench.map(load).filter(Boolean) };
        const away = aiTeam(rng, d.sport, round.target, `IA · ${round.name}`);
        const sim = R.simulateMatch({ home, away, rng, knockout: true });
        const matchId = saveMatch({ sport: d.sport, mode: 'draft', seed: `${d.seed}:round:${ri}`, userId, home, away, sim, ref: d.id, round: round.name });
        const won = sim.winner === 'home';
        st.rounds.push({ round: round.name, match_id: matchId, won, score: sim.score, overtime: sim.overtime ?? 0,
          penalties: sim.penalties ? { home: sim.penalties.home, away: sim.penalties.away } : null,
          opponent: { name: away.name, rating: away.rating } });
        repos.users.incrementStat(userId, d.sport, won ? 'draft_wins' : 'draft_losses');
        if (sim.score?.home > 0) repos.users.incrementStat(userId, d.sport, 'scored', sim.score.home);
        if (!won || st.rounds.length === rounds.length) finishDraft(userId, d);
        else save(d);
        out = { draft: draftOut(d), match: matchOut(matchId) };
      });
      return { ...out, coins: repos.users.progress(userId, sport).coins };
    },

    abandon(userId, draftId) {
      let out;
      db.transaction(() => {
        const d = getDraft(userId, draftId);
        if (!['building', 'playing'].includes(d.status)) throw new PackError(409, 'Este draft já terminou');
        if (d.status === 'playing') finishDraft(userId, d); // já jogou: recebe pelo que ganhou
        else { d.status = 'abandoned'; d.finished_at = nowIso(); save(d); }
        if (d.mode === 'room') hooks.roomDraftDone?.(d.room_id, userId);
        out = draftOut(d);
      });
      return { ...out, coins: repos.users.progress(userId, out.sport).coins };
    },
  };

  function parseKey(key, st) {
    const m = /^([sb])(\d{1,2})$/.exec(String(key));
    if (!m) throw new PackError(400, 'Posição inválida');
    const idx = Number(m[2]);
    if (idx >= (m[1] === 's' ? st.slots.length : st.bench.length)) throw new PackError(400, 'Posição inválida');
    return [m[1], idx];
  }

  // Draft rápido (Etapa 4B): uma partida só, entrada grátis, moedas por resultado com limite diário
  function quickOf(sport) {
    const q = cat(sport).quick_draft;
    return q ? { entry_cost: q.entry_cost, round: q.round, rewards: q.rewards, rewarded_per_day: q.rewarded_per_day } : null;
  }
  function roundsOf(d) {
    return d.state.kind === 'rapido' ? [cat(d.sport).quick_draft.round] : cat(d.sport).draft.rounds;
  }
  function finishQuick(userId, d) {
    const q = cat(d.sport).quick_draft;
    const won = d.state.rounds.some((r) => r.won);
    const stats = repos.users.stats(userId, d.sport);
    const n = (stats.quick_draft_day ?? -1) === today() ? (stats.quick_draft_today ?? 0) : 0;
    const played = d.state.rounds.length > 0;
    const coins = played && n < q.rewarded_per_day ? q.rewards[won ? 'win' : 'loss'] : 0;
    if (coins) repos.users.addCoins(userId, d.sport, coins);
    if (played) {
      const set = (k, v) => db.run(`INSERT INTO user_statistics (user_id, sport, key, value) VALUES (?, ?, ?, ?)
                                     ON CONFLICT(user_id, sport, key) DO UPDATE SET value = excluded.value`, [userId, d.sport, k, v]);
      set('quick_draft_day', today());
      set('quick_draft_today', n + 1);
    }
    d.state.rewards = { wins: won ? 1 : 0, coins, champion: false, pack: null, quick: true, limit_reached: played && n >= q.rewarded_per_day };
    d.status = 'finished';
    d.finished_at = nowIso();
    d.score = draftSummary(d).points;
    save(d);
  }

  function finishDraft(userId, d) {
    if (d.state.kind === 'rapido') return finishQuick(userId, d);
    const c = cat(d.sport).draft;
    const wins = d.state.rounds.filter((r) => r.won).length;
    const coins = c.rewards_by_wins[Math.min(wins, c.rewards_by_wins.length - 1)] ?? 0;
    const champion = wins === c.rounds.length;
    if (coins) repos.users.addCoins(userId, d.sport, coins);
    let pack = null;
    if (champion && c.champion_pack) {
      // vai para "Seus pacotes" (abre quando quiser, com a animação), como os prêmios de desafio e de nível
      const g = packs.grantPack(userId, d.sport, c.champion_pack, `draft:${d.id}`);
      pack = { user_pack_id: g.id, pack_id: g.pack_id, pack_name: g.pack_name };
    }
    d.state.rewards = { wins, coins, champion, pack };
    d.status = 'finished';
    d.finished_at = nowIso();
    d.score = draftSummary(d).points;
    save(d);
    if (champion) repos.users.incrementStat(userId, d.sport, 'draft_titles');
  }

  // ================================================================ PARTIDAS
  function saveMatch({ sport, mode, seed, userId, home, away, sim, ref, round = null, extra = {} }) {
    const R = rulesFor(sport);
    const id = newId('mt');
    const side = (s) => ({ name: s.name, formation: s.formation, rating: R.teamRating(s.players.map((p) => p.card)),
      players: s.players.map((p) => ({ card_id: p.card.id, pos: p.pos, chem: p.chem })), bench: (s.bench ?? []).map((c) => c.id) });
    db.run('INSERT INTO matches (id, sport, mode, seed, participants_json, result_json, winner_user_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      [id, sport, mode, seed, { user_id: userId, ref, round, home: side(home), away: side(away) }, { ...sim, ...extra }, sim.winner === 'home' ? userId : null, nowIso()]);
    return id;
  }
  function matchOut(id) {
    const r = db.get('SELECT * FROM matches WHERE id = ?', [id]);
    if (!r) return null;
    const parts = JSON.parse(r.participants_json);
    const res = JSON.parse(r.result_json);
    const ids = new Set([...parts.home.players, ...parts.away.players].map((p) => p.card_id).concat(parts.home.bench ?? [], parts.away.bench ?? []));
    return { id: r.id, sport: r.sport, mode: r.mode, seed: r.seed, created_at: r.created_at, round: parts.round, home: parts.home, away: parts.away, ...res, card_ids: [...ids] };
  }
  function getMatch(userId, id) {
    const r = db.get('SELECT participants_json FROM matches WHERE id = ?', [id]);
    if (!r || JSON.parse(r.participants_json).user_id !== userId) throw new PackError(404, 'Partida não encontrada');
    return matchOut(id);
  }

  // ================================================================ SQUAD BUILDER
  const benchSize = (sport) => cat(sport).bench_size + (sport === 'football' ? 2 : 0); // time de futebol da coleção: 7 reservas

  function ownedCard(userId, sport, ucId) {
    const r = db.get(`SELECT uc.id, uc.card_id FROM user_cards uc JOIN cards c ON c.id = uc.card_id WHERE uc.id = ? AND uc.user_id = ? AND c.sport = ?`, [ucId, userId, sport]);
    return r ? { user_card_id: r.id, ...load(r.card_id) } : null;
  }
  function activeSquad(userId, sport) {
    return db.get('SELECT * FROM squads WHERE user_id = ? AND sport = ? AND is_active = 1', [userId, sport]);
  }
  function squadOut(userId, sport) {
    const R = rulesFor(sport);
    const row = activeSquad(userId, sport);
    const formation = R.formationById(row?.formation) ?? R.squadCatalog().formations[0];
    const n = formation.slots.length;
    // Carta vendida depois de escalada: a posição volta a ficar vazia.
    const fix = (list, len) => Array.from({ length: len }, (_, i) => (list[i] && ownedCard(userId, sport, list[i]) ? list[i] : null));
    const slots = fix(row ? JSON.parse(row.slots_json) : [], n);
    const bench = fix(row ? JSON.parse(row.bench_json) : [], benchSize(sport));
    const cards = slots.map((u) => u && ownedCard(userId, sport, u));
    const stats = repos.users.stats(userId, sport);
    const rewardedToday = (stats.friendly_day ?? -1) === today() ? (stats.friendly_today ?? 0) : 0;
    const fcfg = R.squadCatalog().friendly;
    return {
      id: row?.id ?? null, sport, name: row?.name ?? 'Meu time', formation: R.publicFormation(formation),
      formations: R.squadCatalog().formations.map(R.publicFormation),
      positions_ok: Object.fromEntries(Object.entries(R.squadCatalog().positions_ok).filter(([k]) => !k.startsWith('_'))),
      slots, bench, card_of: Object.fromEntries([...slots, ...bench].filter(Boolean).map((u) => [u, ownedCard(userId, sport, u).id])),
      summary: teamSummary(sport, formation, cards),
      friendly: { difficulties: fcfg.difficulties, rewarded_left: Math.max(0, fcfg.rewarded_per_day - rewardedToday) },
    };
  }

  const squad = {
    get: squadOut,

    /** Grava o time. Valida dono, esporte, cópias repetidas e jogador repetido. */
    save(userId, sport, { formation, slots, bench = [], name = 'Meu time' }) {
      const R = rulesFor(sport);
      const f = R.formationById(formation);
      if (!f) throw new PackError(400, 'Formação inválida');
      const n = f.slots.length;
      if (!Array.isArray(slots) || slots.length !== n) throw new PackError(400, `O time precisa de ${n} posições`);
      if (!Array.isArray(bench) || bench.length > benchSize(sport)) throw new PackError(400, `No máximo ${benchSize(sport)} reservas`);
      const all = [...slots, ...bench].filter(Boolean);
      if (new Set(all).size !== all.length) throw new PackError(400, 'A mesma carta aparece duas vezes');
      const players = new Set();
      for (const u of all) {
        const c = ownedCard(userId, sport, u);
        if (!c) throw new PackError(404, 'Carta não encontrada na sua coleção');
        if (players.has(c.player_id)) throw new PackError(400, `${c.player_name} aparece duas vezes no time`);
        players.add(c.player_id);
      }
      const nm = String(name).trim().slice(0, 40) || 'Meu time';
      const padBench = Array.from({ length: benchSize(sport) }, (_, i) => bench[i] ?? null);
      db.transaction(() => {
        const cur = activeSquad(userId, sport);
        if (cur) db.run('UPDATE squads SET name = ?, formation = ?, slots_json = ?, bench_json = ?, updated_at = ? WHERE id = ?', [nm, f.id, slots, padBench, nowIso(), cur.id]);
        else db.run('INSERT INTO squads (id, user_id, sport, name, formation, slots_json, bench_json, is_active) VALUES (?, ?, ?, ?, ?, ?, ?, 1)', [newId('sq'), userId, sport, nm, f.id, slots, padBench]);
      });
      return squadOut(userId, sport);
    },

    /** Preenche com as melhores cartas da coleção (por overall), um jogador por posição. */
    auto(userId, sport, formationId) {
      const R = rulesFor(sport);
      const f = R.formationById(formationId) ?? R.squadCatalog().formations[0];
      const owned = db.all(`SELECT uc.id AS uc, c.id FROM user_cards uc JOIN cards c ON c.id = uc.card_id
                            WHERE uc.user_id = ? AND c.sport = ? ORDER BY c.overall DESC, c.id`, [userId, sport])
        .map((r) => ({ uc: r.uc, card: load(r.id) }));
      const usedPlayers = new Set();
      const slots = Array(f.slots.length).fill(null);
      // Posições mais difíceis de preencher primeiro (goleiro, laterais, pivô), depois o resto.
      const order = f.slots.map(([p], i) => [i, owned.filter((o) => R.fitsSlot(o.card, p)).length]).sort((a, b) => a[1] - b[1]).map(([i]) => i);
      for (const i of order) {
        const o = owned.find((x) => !usedPlayers.has(x.card.player_id) && R.fitsSlot(x.card, f.slots[i][0]));
        if (o) { slots[i] = o.uc; usedPlayers.add(o.card.player_id); }
      }
      const bench = [];
      for (const o of owned) {
        if (bench.length >= benchSize(sport)) break;
        if (usedPlayers.has(o.card.player_id)) continue;
        bench.push(o.uc);
        usedPlayers.add(o.card.player_id);
      }
      return this.save(userId, sport, { formation: f.id, slots, bench, name: activeSquad(userId, sport)?.name ?? 'Meu time' });
    },

    /** Amistoso contra a IA com o time salvo. */
    friendly(userId, sport, difficultyId, { seed = crypto.randomBytes(12).toString('hex') } = {}) {
      const R = rulesFor(sport);
      const cfg = R.squadCatalog().friendly;
      const diff = cfg.difficulties.find((x) => x.id === difficultyId);
      if (!diff) throw new PackError(400, 'Dificuldade inválida');
      let out;
      db.transaction(() => {
        const sq = squadOut(userId, sport);
        if (sq.summary.filled < sq.slots.length) throw new PackError(400, `Escale os ${sq.slots.length} titulares antes de jogar`);
        const f = R.formationById(sq.formation.id);
        const rng = rngFrom(`${seed}:amistoso`);
        const home = { name: sq.name, formation: f.id,
          players: sq.slots.map((u, i) => ({ card: load(sq.card_of[u]), pos: f.slots[i][0], chem: sq.summary.chem_per[i] })),
          bench: sq.bench.filter(Boolean).map((u) => load(sq.card_of[u])) };
        const away = aiTeam(rng, sport, diff.target, `IA · ${diff.name}`);
        const sim = R.simulateMatch({ home, away, rng, knockout: false });
        const stats = repos.users.stats(userId, sport);
        const n = (stats.friendly_day ?? -1) === today() ? (stats.friendly_today ?? 0) : 0;
        const result = sim.winner === 'home' ? 'win' : sim.winner === 'away' ? 'loss' : 'draw';
        const coins = n < cfg.rewarded_per_day ? diff[result] : 0;
        if (coins) repos.users.addCoins(userId, sport, coins);
        const set = (k, v) => db.run(`INSERT INTO user_statistics (user_id, sport, key, value) VALUES (?, ?, ?, ?)
                                       ON CONFLICT(user_id, sport, key) DO UPDATE SET value = excluded.value`, [userId, sport, k, v]);
        set('friendly_day', today());
        set('friendly_today', n + 1);
        repos.users.incrementStat(userId, sport, `friendly_${result}s`);
        if (sim.score?.home > 0) repos.users.incrementStat(userId, sport, 'scored', sim.score.home);
        const id = saveMatch({ sport, mode: 'friendly', seed, userId, home, away, sim, ref: sq.id, round: `Amistoso ${diff.name}`, extra: { reward: { coins, result } } });
        out = matchOut(id);
      });
      return { match: out, coins: repos.users.progress(userId, sport).coins };
    },
  };

  return { draft, squad, match: { get: getMatch }, load, candidates, activeSquad, hooks, summaryOf: draftSummary, getDraftRow: getDraft };
}
