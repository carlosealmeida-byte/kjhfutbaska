// Fatal (Fase 8): comparação de atributos contra a IA, para futebol e basquete.
//
// Cada lado tem um baralho de 7 cartas (o do jogador vem da coleção; o da IA, de cartas reais do
// banco perto da média do baralho do jogador, ajustada pela dificuldade). Em cada rodada um lado
// escolhe a carta e a categoria; o outro responde com uma carta sabendo a categoria. Maior valor
// vence a rodada, e quem escolhe alterna. Cada carta é usada uma vez. Ao fim das 7 rodadas, quem
// venceu mais rodadas ganha.
//
// Os valores são ATRIBUTOS DA CARTA (0–99) — no basquete, "Pontos", "Rebotes" etc. são médias de
// atributos da carta, não estatísticas de jogo. Todo sorteio usa a semente da partida, no servidor;
// a mão da IA só é revelada carta a carta.

import crypto from 'node:crypto';
import { readCatalogFile } from '../db/catalog.js';
import { newId, nowIso } from '../lib/ids.js';
import { PackError, rngFrom } from '../packs/engine.js';
import { artOnlyClause } from '../images/cardart.js';

let cached = null;
export function modesCatalog() {
  if (!cached) cached = readCatalogFile('modes.json');
  return cached;
}
const today = () => Math.floor(Date.now() / 86400e3);
const STAT = { win: 'fatal_wins', draw: 'fatal_draws', loss: 'fatal_losses' };

export const fatalConfig = () => modesCatalog().fatal;
export const categoriesOf = (sport) => {
  const c = fatalConfig().categories[sport];
  if (!c) throw new PackError(400, 'Esporte inválido');
  return c;
};

/**
 * Regras personalizadas de uma partida entre amigos (campeonato, Fase 7 v2):
 * { deck_avg_max?: número, rarity_id?: id, banned_categories?: [keys] }. Devolve as regras limpas.
 */
export function normalizeRules(sport, raw = {}) {
  const r = raw && typeof raw === 'object' ? raw : {};
  const out = {};
  const avg = r.deck_avg_max == null || r.deck_avg_max === '' ? null : Number(r.deck_avg_max);
  if (avg != null) {
    if (!Number.isInteger(avg) || avg < 50 || avg > 99) throw new PackError(400, 'Overall médio máximo: um número de 50 a 99');
    out.deck_avg_max = avg;
  }
  if (r.rarity_id) out.rarity_id = String(r.rarity_id);
  const keys = new Set(categoriesOf(sport).map((c) => c.key));
  const banned = [...new Set((Array.isArray(r.banned_categories) ? r.banned_categories : []).map(String))];
  for (const k of banned) if (!keys.has(k)) throw new PackError(400, `Categoria desconhecida: ${k}`);
  if (banned.length >= keys.size - 1) throw new PackError(400, 'Deixe pelo menos duas categorias liberadas');
  if (banned.length) out.banned_categories = banned;
  return out;
}
/** Confere um baralho (cartas carregadas) contra as regras; lança o motivo em português. */
export function checkRoomRules(rules, cards, rarityName = (id) => id) {
  if (!rules) return;
  if (rules.rarity_id) {
    const off = cards.find((c) => c.rarity_id !== rules.rarity_id);
    if (off) throw new PackError(400, `Regra do campeonato: só cartas ${rarityName(rules.rarity_id)} (${off.player_name} não é)`);
  }
  if (rules.deck_avg_max != null) {
    const avg = cards.reduce((t, c) => t + c.overall, 0) / cards.length;
    if (avg > rules.deck_avg_max) throw new PackError(400, `Regra do campeonato: overall médio do baralho até ${rules.deck_avg_max} (o seu: ${avg.toFixed(1).replace('.', ',')})`);
  }
}
/** Categorias que valem na partida (as proibidas saem). */
export const allowedCategories = (sport, rules) => categoriesOf(sport).filter((c) => !rules?.banned_categories?.includes(c.key));

/** Valor de uma carta numa categoria (overall ou média arredondada dos atributos). */
export function categoryValue(card, cat) {
  if (!cat.from) return card.overall;
  const vals = cat.from.map((k) => Number(card.attributes?.[k] ?? 0));
  return Math.round(vals.reduce((a, b) => a + b, 0) / vals.length);
}
export function cardValues(card, sport) {
  return Object.fromEntries(categoriesOf(sport).map((c) => [c.key, categoryValue(card, c)]));
}

/** Resultado de uma rodada: 'player' | 'ai' | 'draw'. */
export const roundWinner = (pv, av) => (pv > av ? 'player' : av > pv ? 'ai' : 'draw');

/**
 * Desempate do basquete (proposta aprovada, Entrega 1 §8): empatou na categoria, vence o maior
 * overall; se o overall também empatar, a rodada não conta (empate). Na categoria "Overall" não
 * há o que desempatar. O futebol continua sem desempate.
 * Devolve o índice do vencedor (0 ou 1), null para empate, e se o overall decidiu.
 */
export function duelResult(sport, catDef, cards) {
  const values = cards.map((c) => categoryValue(c, catDef));
  if (values[0] !== values[1]) return { values, winner: values[0] > values[1] ? 0 : 1, tiebreak: null };
  if (sport !== 'basketball' || !catDef.from) return { values, winner: null, tiebreak: null };
  const o = cards.map((c) => Number(c.overall) || 0);
  return { values, winner: o[0] === o[1] ? null : o[0] > o[1] ? 0 : 1, tiebreak: 'overall' };
}

/**
 * Jogada da IA.
 * - sem category (a IA escolhe): devolve {card, category}.
 * - com category (o jogador escolheu): devolve {card}.
 * Estratégias: random (sorteia), mixed (metade das vezes a melhor), greedy (sempre a melhor).
 */
export function aiMove({ rng, strategy, hand, sport, category = null, allowed = null }) {
  // allowed: categorias que a regra da partida permite (campeonato com categorias proibidas)
  const cats = allowed ? categoriesOf(sport).filter((c) => allowed.includes(c.key)) : categoriesOf(sport);
  const best = strategy === 'greedy' || (strategy === 'mixed' && rng() < 0.5);
  if (category) {
    const cat = cats.find((c) => c.key === category);
    if (!best) return { card: hand[Math.floor(rng() * hand.length)] };
    return { card: [...hand].sort((a, b) => categoryValue(b, cat) - categoryValue(a, cat) || a.id.localeCompare(b.id))[0] };
  }
  if (!best) {
    const card = hand[Math.floor(rng() * hand.length)];
    if (strategy === 'random') return { card, category: cats[Math.floor(rng() * cats.length)].key };
    // mixed: carta sorteada, mas na melhor categoria dela
    return { card, category: [...cats].sort((a, b) => categoryValue(card, b) - categoryValue(card, a))[0].key };
  }
  let top = null;
  for (const card of hand) {
    for (const c of cats) {
      const v = categoryValue(card, c);
      if (!top || v > top.v) top = { card, category: c.key, v };
    }
  }
  return { card: top.card, category: top.category };
}

export function fatalService(db, repos, squads) {
  const load = squads.load;
  const cfg = fatalConfig;
  const diffOf = (id) => cfg().difficulties.find((d) => d.id === id);

  function getGame(userId, id) {
    const row = db.get('SELECT * FROM fatal_games WHERE id = ? AND user_id = ?', [id, userId]);
    if (!row) throw new PackError(404, 'Partida do Fatal não encontrada');
    return { ...row, state: JSON.parse(row.state_json) };
  }
  const save = (g) => db.run('UPDATE fatal_games SET state_json = ?, status = ?, finished_at = ? WHERE id = ?',
    [g.state, g.status, g.finished_at ?? null, g.id]);

  /** Visão para o cliente: nunca inclui as cartas da IA que ainda não foram jogadas. */
  function gameOut(g) {
    const st = g.state;
    const ids = [...st.deck, ...st.rounds.map((r) => r.ai_card)];
    const values = Object.fromEntries(ids.map((id) => [id, cardValues(load(id), g.sport)]));
    return {
      id: g.id, sport: g.sport, status: g.status, difficulty: g.difficulty, difficulty_name: diffOf(g.difficulty)?.name ?? g.difficulty,
      seed: g.status === 'playing' ? null : g.seed, created_at: g.created_at, finished_at: g.finished_at ?? null,
      categories: categoriesOf(g.sport).map(({ key, short, name }) => ({ key, short, name })),
      deck: st.deck, hand: st.hand, ai_left: st.ai_hand.length, deck_size: st.deck.length,
      rounds: st.rounds, turn: st.turn, pending: st.pending ? { category: st.pending.category } : null,
      score: st.score, ai_avg: st.ai_avg, player_avg: st.player_avg, result: st.result ?? null, reward: st.reward ?? null,
      values, card_ids: ids,
    };
  }

  /** Quando é a vez da IA escolher, ela já escolhe a carta e a categoria (a carta fica escondida). */
  function prepareTurn(g) {
    const st = g.state;
    st.pending = null;
    if (st.turn !== 'ai' || !st.ai_hand.length) return;
    const rng = rngFrom(`${g.seed}:ai:${st.rounds.length}`);
    const m = aiMove({ rng, strategy: diffOf(g.difficulty).strategy, hand: st.ai_hand.map(load), sport: g.sport });
    st.pending = { category: m.category, ai_card: m.card.id };
  }

  const excluded = (sport) => cfg().exclude_positions[sport] ?? [];
  const eligible = (sport) => (card) => card && card.sport === sport && !excluded(sport).includes(card.position);

  /** Baralho automático: as melhores cartas elegíveis da coleção, um jogador de cada. */
  function autoDeck(userId, sport) {
    const ok = eligible(sport);
    const used = new Set();
    const out = [];
    for (const r of db.all(`SELECT uc.id AS uc, c.id FROM user_cards uc JOIN cards c ON c.id = uc.card_id WHERE uc.user_id = ? AND c.sport = ?${artOnlyClause(db, sport, 'c.player_id', 'c.overall')}
                             ORDER BY c.overall DESC, c.id, uc.acquired_at`, [userId, sport])) {
      const c = load(r.id);
      if (!ok(c) || used.has(c.player_id)) continue;
      used.add(c.player_id);
      out.push({ uc: r.uc, card: c.id });
      if (out.length === cfg().deck_size) break;
    }
    return out;
  }

  function checkDeck(userId, sport, userCardIds) {
    const n = cfg().deck_size;
    if (!Array.isArray(userCardIds) || userCardIds.length !== n) throw new PackError(400, `Escolha ${n} cartas para o baralho`);
    if (new Set(userCardIds).size !== n) throw new PackError(400, 'A mesma carta aparece duas vezes');
    const ok = eligible(sport);
    const players = new Set();
    return userCardIds.map((u) => {
      const r = db.get('SELECT card_id FROM user_cards WHERE id = ? AND user_id = ?', [String(u), userId]);
      const c = r && load(r.card_id);
      if (!c || c.sport !== sport) throw new PackError(404, 'Carta não encontrada na sua coleção');
      if (!ok(c)) throw new PackError(400, `${c.player_name}: goleiros não jogam o Fatal (os atributos deles são outros)`);
      if (players.has(c.player_id)) throw new PackError(400, `${c.player_name} aparece duas vezes no baralho`);
      players.add(c.player_id);
      return c.id;
    });
  }

  /** Baralho da IA: cartas reais perto da média pedida, sem repetir jogador, sem goleiros no futebol. */
  function aiDeck(rng, sport, target, excludePlayers) {
    const ex = excluded(sport);
    const used = [...excludePlayers];
    const out = [];
    for (let i = 0; i < cfg().deck_size; i++) {
      let pick = null;
      for (const spread of [2, 4, 7, 12, 30, 99]) {
        const pool = squads.candidates({ sport, min: target - spread, max: target + spread, excludePlayers: used })
          .filter((r) => !ex.includes(load(r.id).position));
        if (pool.length) { pick = pool[Math.floor(rng() * pool.length)]; break; }
      }
      if (!pick) throw new PackError(409, 'Não há cartas suficientes no banco para o baralho da IA');
      used.push(pick.player_id);
      out.push(pick.id);
    }
    return out;
  }

  const setStat = (userId, sport, k, v) => db.run(`INSERT INTO user_statistics (user_id, sport, key, value) VALUES (?, ?, ?, ?)
    ON CONFLICT(user_id, sport, key) DO UPDATE SET value = excluded.value`, [userId, sport, k, v]);
  const playedToday = (userId, sport) => {
    const s = repos.users.stats(userId, sport);
    return (s.fatal_day ?? -1) === today() ? (s.fatal_today ?? 0) : 0;
  };

  function finish(g, userId) {
    const st = g.state;
    const diff = diffOf(g.difficulty);
    const result = st.score.player > st.score.ai ? 'win' : st.score.player < st.score.ai ? 'loss' : 'draw';
    const n = playedToday(userId, g.sport);
    const perfect = result === 'win' && st.score.player === st.deck.length;
    const rewarded = n < cfg().rewarded_per_day;
    const coins = rewarded ? diff[result] + (perfect ? cfg().perfect_bonus : 0) : 0;
    if (coins) repos.users.addCoins(userId, g.sport, coins);
    setStat(userId, g.sport, 'fatal_day', today());
    setStat(userId, g.sport, 'fatal_today', n + 1);
    repos.users.incrementStat(userId, g.sport, STAT[result]);
    st.result = result;
    st.reward = { coins, perfect, rewarded };
    st.pending = null;
    g.status = 'finished';
    g.finished_at = nowIso();
    db.run('INSERT INTO matches (id, sport, mode, seed, participants_json, result_json, winner_user_id) VALUES (?, ?, ?, ?, ?, ?, ?)',
      [newId('mt'), g.sport, 'fatal', g.seed,
        [{ user_id: userId, deck: st.deck }, { ai: g.difficulty, deck: st.ai_deck }],
        { fatal_id: g.id, score: st.score, rounds: st.rounds, result, reward: st.reward },
        result === 'win' ? userId : null]);
  }

  return {
    config(sport) {
      const c = cfg();
      return { deck_size: c.deck_size, categories: categoriesOf(sport).map(({ key, short, name, from }) => ({ key, short, name, from: from ?? null })),
        difficulties: c.difficulties.map(({ id, name, delta, win, draw, loss }) => ({ id, name, delta, win, draw, loss })),
        perfect_bonus: c.perfect_bonus, rewarded_per_day: c.rewarded_per_day, excluded_positions: excluded(sport) };
    },

    /** Baralho validado (cartas escolhidas) ou sugerido: ids de carta. Usado também pelo Fatal entre amigos. */
    deckOf(userId, sport, userCardIds = null) {
      categoriesOf(sport);
      const deck = userCardIds?.length ? checkDeck(userId, sport, userCardIds) : autoDeck(userId, sport).map((x) => x.card);
      if (deck.length < cfg().deck_size) {
        throw new PackError(400, `Você precisa de ${cfg().deck_size} jogadores diferentes${excluded(sport).length ? ' (sem goleiros)' : ''} na coleção. Abra pacotes para conseguir mais.`);
      }
      return deck;
    },

    rewardedLeft(userId, sport) { return Math.max(0, cfg().rewarded_per_day - playedToday(userId, sport)); },

    current(userId, sport) {
      const row = db.get(`SELECT id FROM fatal_games WHERE user_id = ? AND sport = ? AND status = 'playing' ORDER BY created_at DESC, rowid DESC LIMIT 1`, [userId, sport]);
      return row ? gameOut(getGame(userId, row.id)) : null;
    },

    get(userId, id) { return gameOut(getGame(userId, id)); },

    history(userId, sport, { limit = 10 } = {}) {
      return db.all(`SELECT id FROM fatal_games WHERE user_id = ? AND sport = ? AND status IN ('finished','abandoned')
                     ORDER BY COALESCE(finished_at, created_at) DESC, rowid DESC LIMIT ?`, [userId, sport, limit])
        .map((r) => gameOut(getGame(userId, r.id)));
    },

    /** Baralho sugerido (as melhores cartas elegíveis, um jogador de cada): user_card_ids. */
    suggestDeck(userId, sport) { return autoDeck(userId, sport).map((x) => x.uc); },

    /**
     * Último baralho usado (user_card_ids da partida mais recente), se todas as cartas ainda
     * estiverem na coleção e continuarem válidas; senão null (a tela cai na sugestão).
     */
    lastDeck(userId, sport) {
      const row = db.get(`SELECT state_json FROM fatal_games WHERE user_id = ? AND sport = ? ORDER BY created_at DESC, rowid DESC LIMIT 1`, [userId, sport]);
      const ids = row ? JSON.parse(row.state_json).deck_uc : null;
      if (!Array.isArray(ids)) return null;
      try { checkDeck(userId, sport, ids); return ids; } catch { return null; }
    },

    /** O que a tela mostra: o último baralho (se ainda vale) ou o sugerido. */
    deckFor(userId, sport) {
      const last = this.lastDeck(userId, sport);
      return last ? { ids: last, from: 'last' } : { ids: this.suggestDeck(userId, sport), from: 'auto' };
    },

    start(userId, sport, { difficulty, user_card_ids = null, seed = crypto.randomBytes(12).toString('hex') } = {}) {
      categoriesOf(sport);
      const diff = diffOf(difficulty);
      if (!diff) throw new PackError(400, 'Dificuldade inválida');
      const id = newId('ft');
      db.transaction(() => {
        if (this.current(userId, sport)) throw new PackError(409, 'Você já tem uma partida do Fatal em andamento');
        const auto = user_card_ids?.length ? null : autoDeck(userId, sport);
        const deck = auto ? auto.map((x) => x.card) : checkDeck(userId, sport, user_card_ids);
        const deckUc = auto ? auto.map((x) => x.uc) : user_card_ids.map(String);
        if (deck.length < cfg().deck_size) {
          throw new PackError(400, `Você precisa de ${cfg().deck_size} jogadores diferentes${excluded(sport).length ? ' (sem goleiros)' : ''} na coleção. Abra pacotes para conseguir mais.`);
        }
        const cards = deck.map(load);
        const avg = Math.round(cards.reduce((a, c) => a + c.overall, 0) / cards.length);
        const ai = aiDeck(rngFrom(`${seed}:deck`), sport, avg + diff.delta, cards.map((c) => c.player_id));
        const aiAvg = Math.round(ai.map(load).reduce((a, c) => a + c.overall, 0) / ai.length);
        const state = { deck, deck_uc: deckUc, hand: [...deck], ai_deck: ai, ai_hand: [...ai], rounds: [], turn: 'player', pending: null,
          score: { player: 0, ai: 0, draw: 0 }, player_avg: avg, ai_avg: aiAvg };
        db.run('INSERT INTO fatal_games (id, user_id, sport, seed, difficulty, state_json) VALUES (?, ?, ?, ?, ?, ?)',
          [id, userId, sport, seed, diff.id, state]);
        repos.users.incrementStat(userId, sport, 'fatal_started');
      });
      return this.get(userId, id);
    },

    /** Joga uma rodada. Na vez do jogador: card_id + category. Na vez da IA (pending): só card_id. */
    play(userId, id, { card_id, category = null }) {
      let out;
      db.transaction(() => {
        const g = getGame(userId, id);
        if (g.status !== 'playing') throw new PackError(409, 'Essa partida já terminou');
        const st = g.state;
        if (!st.hand.includes(card_id)) throw new PackError(400, 'Essa carta não está na sua mão');
        let aiCard, cat;
        if (st.turn === 'ai') {
          if (!st.pending) prepareTurn(g);
          cat = st.pending.category;
          aiCard = st.pending.ai_card;
        } else {
          cat = String(category ?? '');
          if (!categoriesOf(g.sport).some((c) => c.key === cat)) throw new PackError(400, 'Escolha uma categoria válida');
          const rng = rngFrom(`${g.seed}:resp:${st.rounds.length}`);
          aiCard = aiMove({ rng, strategy: diffOf(g.difficulty).strategy, hand: st.ai_hand.map(load), sport: g.sport, category: cat }).card.id;
        }
        const catDef = categoriesOf(g.sport).find((c) => c.key === cat);
        const duel = duelResult(g.sport, catDef, [load(card_id), load(aiCard)]);
        const [pv, av] = duel.values;
        const winner = duel.winner === 0 ? 'player' : duel.winner === 1 ? 'ai' : 'draw';
        st.rounds.push({ n: st.rounds.length + 1, chooser: st.turn, category: cat, player_card: card_id, ai_card: aiCard, player_value: pv, ai_value: av, winner,
          ...(duel.tiebreak ? { tiebreak: duel.tiebreak } : {}) });
        st.score[winner] += 1;
        st.hand = st.hand.filter((c) => c !== card_id);
        st.ai_hand = st.ai_hand.filter((c) => c !== aiCard);
        if (!st.hand.length) finish(g, userId);
        else { st.turn = st.turn === 'player' ? 'ai' : 'player'; prepareTurn(g); }
        save(g);
        out = gameOut(g);
      });
      return { game: out, coins: repos.users.progress(userId, out.sport).coins };
    },

    /** Desiste: conta como derrota, sem moedas. */
    abandon(userId, id) {
      let out;
      db.transaction(() => {
        const g = getGame(userId, id);
        if (g.status !== 'playing') throw new PackError(409, 'Essa partida já terminou');
        g.status = 'abandoned';
        g.finished_at = nowIso();
        g.state.result = 'loss';
        g.state.reward = { coins: 0, perfect: false, rewarded: false };
        g.state.pending = null;
        repos.users.incrementStat(userId, g.sport, STAT.loss);
        save(g);
        out = gameOut(g);
      });
      return out;
    },
  };
}
