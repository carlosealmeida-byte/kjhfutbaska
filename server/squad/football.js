// Regras do time de futebol (Fase 6), sem banco: formações, posição compatível, química,
// overall do time e simulação de partida. Usado pelo Draft e pelo Squad Builder (service.js).
//
// Tudo é configurável em server/catalog/squad.json. A simulação recebe um gerador de números
// (rng) com semente, então a mesma partida com a mesma semente dá sempre o mesmo resultado.

import { readCatalogFile } from '../db/catalog.js';

let cache = null;
export function squadCatalog() {
  if (cache) return cache;
  const raw = readCatalogFile('squad.json').football;
  for (const f of raw.formations) {
    if (f.slots.length !== 11) throw new Error(`Formação ${f.id} precisa de 11 posições`);
    if (f.slots.filter(([p]) => p === 'GOL').length !== 1) throw new Error(`Formação ${f.id} precisa de 1 goleiro`);
    for (const [p] of f.slots) if (!raw.positions_ok[p]) throw new Error(`Formação ${f.id}: posição desconhecida ${p}`);
  }
  cache = raw;
  return raw;
}

export function formationById(id) {
  return squadCatalog().formations.find((f) => f.id === id) ?? null;
}

/** Formação para o cliente: posições com coordenadas. */
export function publicFormation(f) {
  // ok: posições de carta que jogam nesta vaga sem perder química (a tela acende essas vagas)
  return { id: f.id, slots: f.slots.map(([pos, x, y], i) => ({ i, pos, x, y, ok: acceptedPositions(pos) })) };
}

/** A carta joga nesta posição do esquema sem perder química? */
export function fitsSlot(card, slotPos) {
  const ok = squadCatalog().positions_ok[slotPos] ?? [slotPos];
  return ok.includes(card.position) || (card.alt_positions ?? []).some((p) => ok.includes(p));
}
/** Posições de carta aceitas numa posição do esquema. */
export const acceptedPositions = (slotPos) => squadCatalog().positions_ok[slotPos] ?? [slotPos];
export const nearPositions = acceptedPositions;
export const groupOf = (pos) => squadCatalog().groups[pos] ?? 'mid';

const stepPoints = (steps, n) => steps.reduce((pts, [need, p]) => (n >= need ? p : pts), 0);

/**
 * Química dos titulares. starters[i] corresponde à posição i da formação (null = vazia).
 * rulesOf(rarityId) → { league_bonus, nation_bonus, always_full } (de football.rarities.json).
 * @returns {{ per: (number|null)[], total: number, in_position: boolean[] }}
 */
export function chemistry(formation, starters, rulesOf = () => ({})) {
  const cfg = squadCatalog().chemistry;
  const inPos = starters.map((c, i) => !!c && fitsSlot(c, formation.slots[i][0]));
  const count = { club: new Map(), league: new Map(), nation: new Map() };
  const add = (m, k, n) => { if (k != null) m.set(k, (m.get(k) ?? 0) + n); };
  starters.forEach((c, i) => {
    if (!c || !inPos[i]) return;
    const r = rulesOf(c.rarity_id) ?? {};
    add(count.club, c.team_id, 1);
    add(count.league, c.league_id, r.league_bonus ?? 1);
    add(count.nation, c.nation_id, r.nation_bonus ?? 1);
  });
  const per = starters.map((c, i) => {
    if (!c) return null;
    if (!inPos[i]) return 0;
    const r = rulesOf(c.rarity_id) ?? {};
    if (r.always_full) return cfg.max_per_player;
    const pts = (c.team_id != null ? stepPoints(cfg.club, count.club.get(c.team_id)) : 0)
      + (c.league_id != null ? stepPoints(cfg.league, count.league.get(c.league_id)) : 0)
      + (c.nation_id != null ? stepPoints(cfg.nation, count.nation.get(c.nation_id)) : 0);
    return Math.min(cfg.max_per_player, pts);
  });
  return { per, total: per.reduce((a, x) => a + (x ?? 0), 0), in_position: inPos };
}

/**
 * Overall do time: média + correção (quanto cada um passa da média, somado e dividido pelo
 * número de jogadores), arredondado para baixo. Com posições vazias, usa só as preenchidas.
 */
export function teamRating(cards) {
  const list = cards.filter(Boolean).map((c) => c.overall);
  if (!list.length) return 0;
  const avg = list.reduce((a, x) => a + x, 0) / list.length;
  const corr = list.reduce((a, x) => a + Math.max(0, x - avg), 0);
  return Math.floor((avg * list.length + corr) / list.length);
}

// ------------------------------------------------------------------ partida
/**
 * Lado de uma partida:
 * { name, formation, players: [{ card, pos, chem }] (11), bench: [card] }
 * card = { id, player_name, overall, position, attributes }
 */
function effective(p) {
  const f = squadCatalog().rating.chem_factor_min;
  return p.card.overall * (f + (1 - f) * ((p.chem ?? 3) / 3)) * (1 - (p.tired ?? 0));
}
function lineStrength(players) {
  const g = { gk: [], def: [], mid: [], att: [] };
  for (const p of players) g[groupOf(p.pos)].push(effective(p));
  const avg = (a, fb) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : fb);
  const all = avg(players.map(effective), 60);
  const gk = avg(g.gk, all - 8), def = avg(g.def, all - 6), mid = avg(g.mid, all - 4), att = avg(g.att, all - 4);
  return { attack: att * 0.55 + mid * 0.35 + def * 0.1, defense: def * 0.5 + gk * 0.3 + mid * 0.2 };
}
const attr = (c, k) => c.attributes?.[k] ?? c.overall;
function weightedPick(rng, items, weightOf) {
  const w = items.map(weightOf);
  const total = w.reduce((a, x) => a + x, 0);
  if (!total) return null;
  let r = rng() * total;
  for (let i = 0; i < items.length; i++) { r -= w[i]; if (r < 0) return items[i]; }
  return items[items.length - 1];
}
const SCORE_W = { gk: 0, def: 1, mid: 3, att: 7 };

// ------------------------------------------------------------------ camada de chances (Prompt Master, Entrega 4)
// O jogo (gols, cartões, substituições) é decidido minuto a minuto pelo sorteio principal. Para o campo
// animado, esta camada descreve as finalizações que NÃO viraram gol — chute para fora, defesa do
// goleiro, bloqueio — e os escanteios, na proporção da força de ataque de cada time em cada minuto e
// com quem estava em campo. Roda DEPOIS do jogo decidido, com gerador próprio semeado pelos dados da
// partida: não muda nenhum resultado. É estimativa do modelo, documentada como tal (não é dado oficial).
const CHANCE_X = 5.5;  // finalizações por gol esperado (≈ 10–14 por time num jogo equilibrado)
function seeded(str) {
  let h = 2166136261;
  for (const ch of String(str)) h = Math.imul(h ^ ch.codePointAt(0), 16777619) >>> 0;
  return () => { h = (h + 0x6d2b79f5) >>> 0; let t = Math.imul(h ^ (h >>> 15), 1 | h); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
function chancePlays({ start, events, lamLog, people, penalties }) {
  const R = seeded(`${start.h.map((x) => x[0]).join()}|${start.a.map((x) => x[0]).join()}|${events.map((e) => `${e.minute}${e.type}${e.card_id ?? ''}`).join()}`);
  const on = { h: new Map(start.h), a: new Map(start.a) };
  const key = { home: 'h', away: 'a' };
  const byMin = new Map();
  for (const e of events) if (!['half', 'end', 'pens'].includes(e.type)) { if (!byMin.has(e.minute)) byMin.set(e.minute, []); byMin.get(e.minute).push(e); }
  const loc = () => [Math.round(6 + R() * 22), Math.round((R() * 2 - 1) * 16)]; // metros da linha de fundo, desvio lateral
  const plays = [];
  const card = (id) => people.get(id);
  for (let minute = 1; minute <= 90; minute++) {
    const evs = byMin.get(minute) ?? [];
    for (let i = 0; i < evs.length; i++) {
      const e = evs[i], sd = key[e.team];
      if (e.type === 'goal') plays.push({ m: minute, s: sd, k: 'goal', id: e.card_id, ...(e.assist_id ? { ast: e.assist_id } : {}), sc: [e.score.home, e.score.away], loc: [Math.round(5 + R() * 15), Math.round((R() * 2 - 1) * 9)] });
      else if (e.type === 'yellow') plays.push({ m: minute, s: sd, k: 'yel', id: e.card_id });
      else if (e.type === 'red') { plays.push({ m: minute, s: sd, k: 'red', id: e.card_id }); on[sd].delete(e.card_id); }
      else if (e.type === 'sub') { const pos = on[sd].get(e.out_id) ?? card(e.card_id)?.position; on[sd].delete(e.out_id); on[sd].set(e.card_id, pos); plays.push({ m: minute, s: sd, k: 'sub', id: e.card_id, out: e.out_id }); }
      else if (e.type === 'injury') {
        plays.push({ m: minute, s: sd, k: 'inj', id: e.card_id });
        const replaced = evs.slice(i + 1).some((x) => x.type === 'sub' && x.out_id === e.card_id);
        if (!replaced) on[sd].delete(e.card_id);
      }
    }
    for (const side of ['home', 'away']) {
      const sd = key[side];
      if (R() >= Math.min(0.4, (lamLog[minute - 1]?.[side] ?? 0) / 90 * CHANCE_X)) continue;
      const field = [...on[sd]].filter(([, pos]) => pos !== 'GOL').map(([id, pos]) => ({ id, pos, c: card(id) })).filter((x) => x.c);
      if (!field.length) continue;
      const shooter = weightedPick(R, field, (x) => SCORE_W[groupOf(x.pos)] * (attr(x.c, 'shooting') / 70) ** 3);
      const creator = R() < 0.55 ? weightedPick(R, field.filter((x) => x !== shooter), (x) => ASSIST_W[groupOf(x.pos)] * (attr(x.c, 'passing') / 70) ** 3) : null;
      const r = R();
      const res = r < 0.36 ? 'defesa' : r < 0.8 ? 'fora' : 'bloqueio';
      const opp = sd === 'h' ? 'a' : 'h';
      const gk = [...on[opp]].find(([, pos]) => pos === 'GOL')?.[0] ?? null;
      plays.push({ m: minute, s: sd, k: 'chance', id: shooter.id, ...(creator ? { ast: creator.id } : {}), res, loc: loc(),
        ...(res === 'defesa' && gk ? { gk } : {}), ...(res !== 'fora' && R() < 0.33 ? { corner: 1 } : {}) });
    }
  }
  if (penalties?.kicks) for (const k of penalties.kicks) plays.push({ m: 90, s: key[k.team], k: 'pen', id: k.card_id, goal: !!k.goal });
  return plays;
}
/** Estatísticas da camada de chances (estimativa do modelo): finalizações, no alvo, defesas, escanteios e cartões. */
export function chanceStats(plays) {
  const st = { shots: [0, 0], on_target: [0, 0], saves: [0, 0], corners: [0, 0], yellow: [0, 0], red: [0, 0] };
  const i = (s) => (s === 'h' ? 0 : 1);
  for (const p of plays) {
    if (p.k === 'goal') { st.shots[i(p.s)]++; st.on_target[i(p.s)]++; }
    else if (p.k === 'chance') {
      st.shots[i(p.s)]++;
      if (p.res === 'defesa') { st.on_target[i(p.s)]++; st.saves[1 - i(p.s)]++; }
      if (p.corner) st.corners[i(p.s)]++;
    } else if (p.k === 'yel') st.yellow[i(p.s)]++;
    else if (p.k === 'red') st.red[i(p.s)]++;
  }
  return st;
}
const ASSIST_W = { gk: 0.2, def: 1.2, mid: 4, att: 3 };

/**
 * Simula 90 minutos (e pênaltis, se for mata-mata e empatar). Função pura com rng.
 * @returns {{ score: {home:number, away:number}, penalties: null|{home:number, away:number, kicks:object[]},
 *   winner: 'home'|'away'|'draw', events: object[], strength: object }}
 */
export function simulateMatch({ home, away, rng, knockout = false }) {
  const m = squadCatalog().match;
  const sides = { home: { ...home, players: home.players.map((p) => ({ ...p })), bench: [...(home.bench ?? [])].filter(Boolean) },
    away: { ...away, players: away.players.map((p) => ({ ...p })), bench: [...(away.bench ?? [])].filter(Boolean) } };
  const down = { home: 0, away: 0 }; // expulsos (cada um tira força do time até o fim)
  const pen = m.red_card_penalty ?? 3;
  const weaken = (x, n) => ({ attack: x.attack - pen * n, defense: x.defense - pen * n });
  const lambdas = () => {
    const h = weaken(lineStrength(sides.home.players), down.home), a = weaken(lineStrength(sides.away.players), down.away);
    const lam = (att, def) => Math.min(m.max_lambda, Math.max(m.min_lambda, m.base_goals * Math.exp((att - def) / m.spread)));
    return { home: lam(h.attack, a.defense), away: lam(a.attack, h.defense), h, a };
  };
  let lam = lambdas();
  // para a camada de chances: escalação inicial, força de ataque minuto a minuto e quem é quem
  const start = { h: sides.home.players.map((p) => [p.card.id, p.pos]), a: sides.away.players.map((p) => [p.card.id, p.pos]) };
  const lamLog = [];
  const people = new Map([...home.players.map((p) => p.card), ...(home.bench ?? []), ...away.players.map((p) => p.card), ...(away.bench ?? [])].filter(Boolean).map((c) => [c.id, c]));
  const strength = { home: { attack: Math.round(lam.h.attack), defense: Math.round(lam.h.defense) }, away: { attack: Math.round(lam.a.attack), defense: Math.round(lam.a.defense) } };
  const score = { home: 0, away: 0 };
  const events = [];
  const subMinute = { home: m.sub_minute[0] + Math.floor(rng() * (m.sub_minute[1] - m.sub_minute[0] + 1)), away: m.sub_minute[0] + Math.floor(rng() * (m.sub_minute[1] - m.sub_minute[0] + 1)) };

  // Cansaço: a partir de fatigue.start cada titular rende fatigue.per_min a menos por minuto (até
  // fatigue.max). Quem entrou do banco está descansado. Isso faz a substituição valer a pena.
  const fat = m.fatigue ?? null;
  const tiredAt = (minute) => (fat ? Math.min(fat.max, Math.max(0, minute - fat.start) * fat.per_min) : 0);
  const tire = (minute) => {
    if (!fat || minute < fat.start) return;
    for (const side of ['home', 'away']) for (const p of sides[side].players) if (!p.subbed_in) p.tired = tiredAt(minute);
  };
  const used = { home: 0, away: 0 }; // substituições feitas (lesão também gasta uma)
  const enter = (side, b, out, idx, minute, why = null) => {
    const s = sides[side];
    s.players[idx] = { card: b, pos: out.pos, chem: fitsSlot(b, out.pos) ? Math.max(1, (out.chem ?? 3) - 1) : 0, subbed_in: true };
    s.bench = s.bench.filter((x) => x !== b);
    used[side]++;
    events.push({ minute, type: 'sub', team: side, card_id: b.id, out_id: out.card.id, text: `${b.player_name} entra no lugar de ${out.card.player_name}${why ? ` (${why})` : ''}` });
  };
  const doSubs = (side, minute) => {
    const s = sides[side];
    // o titular rende, em média, o cansaço de agora até o fim; o reserva entra descansado
    const rest = 1 - (tiredAt(minute) + tiredAt(90)) / 2;
    const f = squadCatalog().rating.chem_factor_min;
    for (const b of [...s.bench].sort((x, y) => y.overall - x.overall)) {
      if (used[side] >= m.max_subs) break;
      // Entra no lugar do titular mais fraco (já contando o cansaço) de uma posição onde o reserva joga.
      const fresh = (p) => b.overall * (f + (1 - f) * Math.max(1, (p.chem ?? 3) - 1) / 3);
      const now = (p) => effective({ ...p, tired: 0 }) * rest;
      const cands = s.players.map((p, i) => [p, i]).filter(([p]) => !p.subbed_in && p.pos !== 'GOL' && fitsSlot(b, p.pos) && fresh(p) > now(p));
      if (!cands.length) continue;
      const [out, idx] = cands.sort((x, y) => now(x[0]) - now(y[0]))[0];
      enter(side, b, out, idx, minute);
    }
    lam = lambdas();
  };
  // Lesão: o jogador sai. Entra o melhor reserva da posição (ou o melhor que houver, fora de posição);
  // sem reserva ou sem substituição sobrando, o time fica com um a menos.
  const injuryMinute = (side, minute) => {
    const s = sides[side];
    if (s.players.length <= 7 || rng() >= (m.injury_per_team ?? 0) / 90) return;
    const p = s.players[Math.floor(rng() * s.players.length)];
    const idx = s.players.indexOf(p);
    events.push({ minute, type: 'injury', team: side, card_id: p.card.id, text: `${p.card.player_name} sai lesionado` });
    const pool = used[side] < m.max_subs ? [...s.bench].sort((x, y) => y.overall - x.overall) : [];
    const b = pool.find((x) => fitsSlot(x, p.pos)) ?? pool[0];
    if (b) enter(side, b, p, idx, minute, 'lesão');
    else { s.players = s.players.filter((x) => x !== p); down[side]++; }
    lam = lambdas();
  };

  const booked = new Set(); // quem já tem amarelo
  const CARD_W = { gk: 0.15, def: 3, mid: 2, att: 1 };
  const sendOff = (side, p, minute, second) => {
    const s = sides[side];
    s.players = s.players.filter((x) => x !== p);
    down[side]++;
    events.push({ minute, type: 'red', team: side, card_id: p.card.id, text: `${p.card.player_name} expulso${second ? ' (segundo amarelo)' : ''}` });
    lam = lambdas();
  };
  const cardsMinute = (side, minute) => {
    const s = sides[side];
    if (s.players.length <= 7) return; // abaixo de 7 o jogo acabaria: não expulsa mais
    if (rng() < (m.yellow_per_team ?? 0) / 90) {
      // quem já tem amarelo se cuida: chance bem menor de levar outro
      const p = weightedPick(rng, s.players, (x) => CARD_W[groupOf(x.pos)] * (booked.has(x) ? 0.3 : 1));
      if (!p) return;
      if (booked.has(p)) return sendOff(side, p, minute, true);
      booked.add(p);
      events.push({ minute, type: 'yellow', team: side, card_id: p.card.id, text: `Amarelo para ${p.card.player_name}` });
    } else if (rng() < (m.red_per_team ?? 0) / 90) {
      const p = weightedPick(rng, s.players, (x) => CARD_W[groupOf(x.pos)]);
      if (p) sendOff(side, p, minute, false);
    }
  };

  for (let minute = 1; minute <= 90; minute++) {
    if (fat && minute >= fat.start && minute % 5 === 0) { tire(minute); lam = lambdas(); }
    for (const side of ['home', 'away']) {
      if (minute === subMinute[side] && sides[side].bench.length) doSubs(side, minute);
      injuryMinute(side, minute);
      cardsMinute(side, minute);
      if (rng() >= lam[side] / 90) continue;
      const s = sides[side];
      const scorer = weightedPick(rng, s.players, (p) => SCORE_W[groupOf(p.pos)] * (attr(p.card, 'shooting') / 70) ** 3);
      const assist = rng() < m.assist_chance
        ? weightedPick(rng, s.players.filter((p) => p !== scorer), (p) => ASSIST_W[groupOf(p.pos)] * (attr(p.card, 'passing') / 70) ** 3)
        : null;
      score[side]++;
      events.push({ minute, type: 'goal', team: side, card_id: scorer.card.id, assist_id: assist?.card.id ?? null,
        text: `${scorer.card.player_name}${assist ? ` (assistência de ${assist.card.player_name})` : ''}`, score: { ...score } });
    }
    if (minute === 45) events.push({ minute, type: 'half', text: 'Intervalo', score: { ...score } });
    lamLog.push({ home: lam.home, away: lam.away });
  }
  events.push({ minute: 90, type: 'end', text: 'Fim de jogo', score: { ...score } });

  let winner = score.home > score.away ? 'home' : score.away > score.home ? 'away' : 'draw';
  let penalties = null;
  if (winner === 'draw' && knockout) {
    penalties = shootout(sides, rng);
    winner = penalties.home > penalties.away ? 'home' : 'away';
    events.push({ minute: 90, type: 'pens', text: `Pênaltis: ${penalties.home} x ${penalties.away}`, score: { ...score } });
  }
  const plays = chancePlays({ start, events, lamLog, people, penalties });
  return { score, penalties, winner, events, strength, start, plays, chances: chanceStats(plays) };
}

function shootout(sides, rng) {
  const order = (s) => [...s.players].filter((p) => p.pos !== 'GOL').sort((a, b) => attr(b.card, 'shooting') - attr(a.card, 'shooting'));
  const keeper = (s) => s.players.find((p) => p.pos === 'GOL')?.card ?? { overall: 70 };
  const takers = { home: order(sides.home), away: order(sides.away) };
  const gk = { home: keeper(sides.home), away: keeper(sides.away) };
  const res = { home: 0, away: 0, kicks: [] };
  const kick = (side, n) => {
    const t = takers[side][n % takers[side].length].card;
    const other = side === 'home' ? 'away' : 'home';
    const p = Math.min(0.93, Math.max(0.55, 0.76 + (attr(t, 'shooting') - gk[other].overall) / 200));
    const goal = rng() < p;
    if (goal) res[side]++;
    res.kicks.push({ team: side, card_id: t.id, name: t.player_name, goal });
  };
  for (let n = 0; n < 5; n++) {
    kick('home', n);
    if (res.home > res.away + (5 - n) || res.away > res.home + (4 - n)) break; // alguém já não alcança mais
    kick('away', n);
    if (res.away > res.home + (4 - n) || res.home > res.away + (4 - n)) break;
  }
  for (let n = 5; res.home === res.away && n < 40; n++) { kick('home', n); kick('away', n); }
  if (res.home === res.away) res.home++; // nunca acontece na prática: garante um vencedor
  return res;
}
