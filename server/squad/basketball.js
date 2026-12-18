// Regras do time de basquete (Fase 7), sem banco: quinteto, posição compatível, química
// (franquia/conferência/nação), equilíbrio (perímetro/garrafão/defesa) e simulação do jogo
// posse a posse com box score. Mesma interface de football.js, usada por service.js.
//
// Configuração em server/catalog/squad.json (seção "basketball").

import { readCatalogFile } from '../db/catalog.js';
import { teamRating } from './football.js';

export { teamRating };

let cache = null;
export function squadCatalog() {
  if (cache) return cache;
  const raw = readCatalogFile('squad.json').basketball;
  for (const f of raw.formations) {
    if (f.slots.length !== 5) throw new Error(`Quinteto ${f.id} precisa de 5 posições`);
    for (const [p] of f.slots) if (!raw.positions_ok[p]) throw new Error(`Quinteto ${f.id}: posição desconhecida ${p}`);
  }
  cache = raw;
  return raw;
}
export const formationById = (id) => squadCatalog().formations.find((f) => f.id === id) ?? null;
// ok: posições de carta que jogam nesta vaga (a tela acende as vagas onde a carta selecionada joga)
export const publicFormation = (f) => ({ id: f.id, slots: f.slots.map(([pos, x, y], i) => ({ i, pos, x, y, ok: acceptedPositions(pos) })) });
export const acceptedPositions = (slotPos) => squadCatalog().positions_ok[slotPos] ?? [slotPos];
/** Último recurso quando não há carta da posição exata: as posições vizinhas. */
export const nearPositions = (slotPos) => squadCatalog().positions_near?.[slotPos] ?? acceptedPositions(slotPos);
export function fitsSlot(card, slotPos) {
  const ok = acceptedPositions(slotPos);
  return ok.includes(card.position) || (card.alt_positions ?? []).some((p) => ok.includes(p));
}
export const groupOf = (pos) => squadCatalog().groups[pos] ?? 'wing';

/**
 * Basquete não tem química (como no MyTEAM): a carta joga com 100% dos atributos com quaisquer
 * companheiros. Só a posição conta: fora da posição ela vale 0 (joga com o redutor mínimo).
 * Mantém o formato { per, total, in_position } usado pelo simulador e pelas telas.
 */
export function chemistry(formation, starters) {
  const full = squadCatalog().chemistry?.max_per_player ?? 3;
  const inPos = starters.map((c, i) => !!c && fitsSlot(c, formation.slots[i][0]));
  const per = starters.map((c, i) => (!c ? null : inPos[i] ? full : 0));
  return { per, total: per.reduce((a, x) => a + (x ?? 0), 0), in_position: inPos };
}

// ------------------------------------------------------------------ atributos
const A = (c, k) => c.attributes?.[k] ?? c.overall;
const mean = (...xs) => xs.reduce((a, x) => a + x, 0) / xs.length;
/** Notas de cada área a partir dos atributos da carta (sem atributo, usa o overall). */
export function skills(c) {
  return {
    three: A(c, 'three_point'),
    mid: A(c, 'mid_range'),
    inside: mean(A(c, 'close_shot'), A(c, 'driving_layup'), Math.max(A(c, 'driving_dunk'), A(c, 'standing_dunk')), A(c, 'post_control')),
    ft: A(c, 'free_throw'),
    pass: A(c, 'pass_accuracy'),
    handle: mean(A(c, 'ball_handle'), A(c, 'speed_with_ball')),
    perD: A(c, 'perimeter_defense'),
    intD: A(c, 'interior_defense'),
    stl: A(c, 'steal'),
    blk: A(c, 'block'),
    oreb: A(c, 'offensive_rebound'),
    dreb: A(c, 'defensive_rebound'),
    dunk: Math.max(A(c, 'driving_dunk'), A(c, 'standing_dunk')),
  };
}

// ------------------------------------------------------------------ Dynamic Duos (Draft Rivals)
const normName = (s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
/**
 * Duplas que valem entre estas cartas (em quadra, ou no elenco para a tela). Cada jogador entra em no máximo
 * 1 dupla e o time tem no máximo `max_active`. Retorna [{a, b, keys, ids:[idA, idB]}] na ordem do catálogo.
 */
export function squadDuos(cards) {
  const cfg = squadCatalog().duos;
  if (!cfg?.list?.length) return [];
  const byName = new Map();
  for (const c of cards.filter(Boolean)) if (!byName.has(normName(c.player_name))) byName.set(normName(c.player_name), c);
  const used = new Set();
  const out = [];
  for (const d of cfg.list) {
    if (out.length >= (cfg.max_active ?? 2)) break;
    const a = byName.get(normName(d.a)), b = byName.get(normName(d.b));
    if (!a || !b || used.has(a.player_id) || used.has(b.player_id)) continue;
    used.add(a.player_id); used.add(b.player_id);
    // bônus complementares: mesma franquia (time das duas cartas) e mesma coleção (série das duas cartas)
    const extras = [];
    if (cfg.bonus?.franchise && a.team_id && a.team_id === b.team_id) extras.push({ kind: 'franchise', label: 'Mesma franquia', boost: cfg.bonus.franchise });
    if (cfg.bonus?.theme && a.card_series && a.card_series === b.card_series) extras.push({ kind: 'theme', label: `Mesma coleção (${a.card_series})`, boost: cfg.bonus.theme });
    const boost = (cfg.boost ?? 3) + extras.reduce((t, e) => t + e.boost, 0);
    out.push({ a: d.a, b: d.b, keys: d.keys, boost, base_boost: cfg.boost ?? 3, extras, ids: [a.id, b.id], source: 'Draft Rivals' });
  }
  return out;
}

/** Equilíbrio do quinteto: perímetro, garrafão e defesa (médias de 0 a 99). */
export function balance(starters) {
  const list = starters.filter(Boolean).map(skills);
  if (!list.length) return { perimeter: 0, paint: 0, defense: 0 };
  const avg = (f) => Math.round(list.reduce((a, s) => a + f(s), 0) / list.length);
  return {
    perimeter: avg((s) => mean(s.three, s.mid, s.handle)),
    paint: avg((s) => mean(s.inside, s.oreb, s.dunk)),
    defense: avg((s) => mean(s.perD, s.intD, s.stl, s.blk, s.dreb)),
  };
}

// ------------------------------------------------------------------ partida
function pick(rng, items, weightOf) {
  const w = items.map(weightOf);
  const total = w.reduce((a, x) => a + x, 0);
  if (!total) return items[0];
  let r = rng() * total;
  for (let i = 0; i < items.length; i++) { r -= w[i]; if (r < 0) return items[i]; }
  return items[items.length - 1];
}
const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));

/**
 * Local do arremesso para a quadra animada (Prompt Master, Entrega 3), a partir do tipo que o motor
 * sorteou. Usa um hash próprio (não o rng do jogo): registrar o lance não muda resultado nenhum.
 * Devolve [distância, ângulo]: distância em fração do comprimento da quadra a partir do aro
 * (3 pontos ≈ 0,25), ângulo em graus (0 = de frente para a cesta, ±85 = canto).
 */
export function shotLoc(kind, key) {
  let h = 2166136261;
  for (const ch of String(key)) h = Math.imul(h ^ ch.codePointAt(0), 16777619) >>> 0;
  const r1 = (h & 0xffff) / 0xffff, r2 = (h >>> 16) / 0xffff;
  const d = kind === 'three' ? 0.255 + r1 * 0.035 : kind === 'mid' ? 0.1 + r1 * 0.1 : 0.015 + r1 * 0.05;
  const a = (r2 * 2 - 1) * (kind === 'inside' ? 60 : 85);
  return [Math.round(d * 1000) / 1000, Math.round(a)];
}

/**
 * Jogo de basquete simulado posse a posse. Lado: { name, formation, players: [{card, pos, chem}] (5), bench: [card] }.
 * @returns {{ score, winner, quarters, overtime, events, box, strength, penalties: null }}
 */
export function simulateMatch({ home, away, rng, knockout = false }) {
  void knockout; // basquete não empata: sempre há prorrogação
  const m = squadCatalog().match;
  const f = squadCatalog().rating.chem_factor_min;
  const prep = (side) => {
    const mk = (card, pos, chem) => {
      const s = skills(card);
      const k = f + (1 - f) * ((chem ?? 3) / 3); // química pesa em tudo que o jogador faz
      for (const key of Object.keys(s)) s[key] *= k;
      return { card, pos, s, eff: card.overall * k };
    };
    return { name: side.name, starters: side.players.map((p) => mk(p.card, p.pos, p.chem)), bench: (side.bench ?? []).filter(Boolean).map((c) => ({ ...mk(c, c.position, 2), off: mk(c, c.position, 0) })) };
  };
  const T = { home: prep(home), away: prep(away) };
  const box = { home: {}, away: {} };
  const line = (side, p) => (box[side][p.card.id] ??= { pts: 0, reb: 0, ast: 0, stl: 0, blk: 0, tpm: 0, pf: 0, poss: 0 });
  for (const side of ['home', 'away']) for (const p of [...T[side].starters, ...T[side].bench]) line(side, p);

  // Segunda unidade: na janela de cada quarto, até N reservas descansam os titulares que mais jogaram
  // (de preferência numa posição que o reserva joga; fora de posição ele rende como química 0).
  const second = { home: null, away: null };
  const buildSecond = (side) => {
    const t = T[side];
    const on = [...t.starters];
    const used = new Set();
    const played = (i) => line(side, t.starters[i]).poss;
    for (const b of [...t.bench].sort((x, y) => y.eff - x.eff).slice(0, m.max_bench_on)) {
      const free = on.map((_, i) => i).filter((i) => !used.has(i)).sort((x, y) => played(y) - played(x));
      if (!free.length) break;
      const fit = free.find((i) => fitsSlot(b.card, t.starters[i].pos));
      const i = fit ?? free[0];
      on[i] = fit != null ? { ...b, pos: t.starters[i].pos } : { ...b.off, pos: t.starters[i].pos };
      used.add(i);
    }
    return on;
  };
  const baseLineup = (side, idx) => {
    if (idx < m.bench_window[0] || idx >= m.bench_window[1] || !T[side].bench.length) return T[side].starters;
    if (idx === m.bench_window[0] || !second[side]) second[side] = buildSecond(side);
    return second[side];
  };
  // Faltas pessoais: com 6 o jogador é excluído e o melhor reserva livre entra (fora de posição
  // rende como química 0). Sem reserva livre, entra um titular que está descansando; sem ninguém, o
  // excluído continua (para o time não ficar com 4).
  const fouled = { home: new Set(), away: new Set() };
  const lineup = (side, idx) => {
    const on = baseLineup(side, idx);
    if (!fouled[side].size || !on.some((p) => fouled[side].has(p.card.id))) return on;
    const used = new Set(on.map((p) => p.card.id));
    return on.map((p) => {
      if (!fouled[side].has(p.card.id)) return p;
      // reservas livres e, se todos já estão em quadra (rodízio do banco), um titular que está descansando
      const free = [...T[side].bench, ...T[side].starters].filter((b) => !used.has(b.card.id) && !fouled[side].has(b.card.id)).sort((x, y) => y.eff - x.eff);
      const b = free.find((x) => fitsSlot(x.card, p.pos)) ?? free[0];
      if (!b) return p;
      used.add(b.card.id);
      return fitsSlot(b.card, p.pos) ? { ...b, pos: p.pos } : { ...(b.off ?? b), pos: p.pos };
    });
  };
  // quem comete: de preferência o marcador, mas quem já está carregado de faltas se cuida
  // (quem acabou de chegar ao limite na mesma posse já está saindo: não comete outra)
  const fouler = (side, def, d) => {
    const ok = def.filter((p) => !fouled[side].has(p.card.id));
    return pick(rng, ok.length ? ok : def, (p) => (p === d ? 3 : 1) / (1 + line(side, p).pf ** 2));
  };
  const foul = (side, p, t) => {
    const l = line(side, p);
    l.pf++;
    cur?.a.push({ k: 'pf', id: p.card.id });
    if (l.pf === (m.foul_limit ?? 6)) {
      fouled[side].add(p.card.id);
      events.push({ t, type: 'foulout', team: side, card_id: p.card.id, text: `${p.card.player_name} excluído com ${l.pf} faltas`, score: { ...score }, hl: true });
    }
  };

  // Cansaço: cada jogador tem energia (0 a 1). Em quadra gasta por posse, no banco recupera; nos
  // intervalos todos recuperam. Sem energia o jogador rende até fatigue.max_penalty a menos.
  const fat = m.fatigue ?? null;
  const energy = { home: new Map(), away: new Map() };
  const en = (side, p) => energy[side].get(p.card.id) ?? 1;
  const tire = (side, on) => {
    if (!fat) return on;
    return on.map((p) => {
      const k = 1 - fat.max_penalty * (1 - en(side, p));
      if (k >= 1) return p;
      const s = {};
      for (const key of Object.keys(p.s)) s[key] = p.s[key] * k;
      return { ...p, s, eff: p.eff * k };
    });
  };
  // Dynamic Duos: com os dois em quadra, +boost nas notas do papel da dupla (atributo limitado a 99;
  // o overall e a carta não mudam). Guardamos quais duplas jogaram juntas para o resultado.
  const duosSeen = { home: new Map(), away: new Map() };
  const duoBoost = (side, on) => {
    const ds = squadDuos(on.map((p) => p.card));
    if (!ds.length) return on;
    const boost = new Map();
    for (const d of ds) {
      const k = `${d.a}|${d.b}`;
      if (!duosSeen[side].has(k)) {
        // nota original e com o bônus, por jogador (para a tela mostrar lado a lado; a carta não muda)
        const players = d.ids.map((id) => {
          const card = on.find((x) => x.card.id === id).card, base = skills(card);
          return { card_id: id, name: card.player_name,
            values: Object.fromEntries(d.keys.filter((key) => key in base).map((key) => [key, [Math.round(base[key]), Math.min(99, Math.round(base[key]) + d.boost)]])) };
        });
        duosSeen[side].set(k, { a: d.a, b: d.b, keys: d.keys, boost: d.boost, extras: d.extras ?? [], source: d.source, players });
      }
      for (const id of d.ids) boost.set(id, d);
    }
    return on.map((p) => {
      const d = boost.get(p.card.id);
      if (!d) return p;
      const s = { ...p.s };
      for (const k of d.keys) if (k in s) s[k] = Math.min(99, s[k] + d.boost);
      return { ...p, s, duo: `${d.a} + ${d.b}` };
    });
  };
  const spend = (idx) => {
    if (!fat) return;
    for (const side of ['home', 'away']) {
      const on = new Set(lineup(side, idx).map((p) => p.card.id));
      for (const p of [...T[side].starters, ...T[side].bench]) {
        const e = en(side, p);
        energy[side].set(p.card.id, on.has(p.card.id) ? Math.max(0, e - fat.drain) : Math.min(1, e + fat.recover));
      }
    }
  };
  const rest = (amount) => {
    if (!fat) return;
    for (const side of ['home', 'away']) for (const [id, e] of energy[side]) energy[side].set(id, Math.min(1, e + amount));
  };

  const score = { home: 0, away: 0 };
  const quarters = [];
  const events = [];
  // Lance a lance completo (Prompt Master, Entrega 3): cada posse com o quinteto (quando muda) e as
  // ações que o motor decidiu — perda, arremesso, assistência, toco, lance livre, rebote e falta.
  // É só registro: nenhuma chamada a mais ao rng.
  const plays = [];
  let cur = null, lastOn = '';
  const avg = (on, k) => on.reduce((a, p) => a + p.s[k], 0) / on.length;
  let clock = 0; // segundos de jogo

  const possession = (side, idx, t, t0 = t) => {
    const opp = side === 'home' ? 'away' : 'home';
    const off = duoBoost(side, tire(side, lineup(side, idx))), def = duoBoost(opp, tire(opp, lineup(opp, idx)));
    cur = { t0: Math.round(t0 * 10) / 10, t, s: side === 'home' ? 'h' : 'a', a: [] };
    const onH = side === 'home' ? off : def, onA = side === 'home' ? def : off;
    const onKey = [...onH, ...onA].map((p) => p.card.id).join();
    if (onKey !== lastOn) { cur.on = { h: onH.map((p) => [p.card.id, p.pos]), a: onA.map((p) => [p.card.id, p.pos]) }; lastOn = onKey; }
    plays.push(cur);
    for (const p of off) line(side, p).poss++;
    // falta fora do arremesso (marcação, bloqueio): só conta para o jogador
    if (rng() < (m.common_foul_chance ?? 0)) foul(opp, fouler(opp, def, null), t);
    const tov = clamp(m.turnover_base + (avg(def, 'stl') - avg(off, 'handle')) / 400, 0.06, 0.2);
    if (rng() < tov) {
      const to = { k: 'to', id: off[0].card.id, by: null };
      cur.a.push(to);
      if (rng() < 0.55) {
        const thief = pick(rng, def, (p) => (p.s.stl / 60) ** 3);
        line(opp, thief).stl++;
        to.by = thief.card.id;
        if (thief.s.stl > 80 && rng() < 0.25) events.push({ t, type: 'steal', team: opp, card_id: thief.card.id, text: `Roubo de ${thief.card.player_name}`, score: { ...score }, hl: true });
      }
      return;
    }
    for (let attempt = 0; attempt < 3; attempt++) {
      const shooter = pick(rng, off, (p) => (p.eff / 70) ** 3);
      const si = off.indexOf(shooter);
      const d = def[si] ?? def[0];
      const s = shooter.s;
      const kind = pick(rng, ['three', 'mid', 'inside'], (k) => ({ three: s.three ** 2 * 0.9, mid: s.mid ** 2 * 0.45, inside: s.inside ** 2 * 1.25 }[k]));
      let made;
      let blocked = null;
      if (kind === 'three') made = rng() < clamp(0.355 + (s.three - d.s.perD) / 260, 0.22, 0.52);
      else if (kind === 'mid') made = rng() < clamp(0.42 + (s.mid - d.s.perD) / 260, 0.3, 0.58);
      else {
        const rim = pick(rng, def, (p) => (p.s.blk / 60) ** 3);
        if (rng() < clamp(0.04 + (rim.s.blk - 60) / 500, 0.02, 0.14)) blocked = rim;
        made = !blocked && rng() < clamp(0.55 + (s.inside - (d.s.intD * 0.6 + rim.s.intD * 0.4)) / 240, 0.4, 0.72);
      }
      const shot = { k: 'sh', id: shooter.card.id, kind, loc: shotLoc(kind, `${t}:${attempt}:${shooter.card.id}`), res: 'miss' };
      cur.a.push(shot);
      if (blocked) {
        shot.res = 'blk'; shot.by = blocked.card.id;
        line(opp, blocked).blk++;
        if (rng() < 0.35) events.push({ t, type: 'block', team: opp, card_id: blocked.card.id, text: `Toco de ${blocked.card.player_name} em ${shooter.card.player_name}`, score: { ...score }, hl: true });
      }
      if (made) {
        const pts = kind === 'three' ? 3 : 2;
        score[side] += pts;
        line(side, shooter).pts += pts;
        if (pts === 3) line(side, shooter).tpm++;
        let assist = null;
        if (rng() < m.assist_chance) {
          assist = pick(rng, off.filter((p) => p !== shooter), (p) => (p.s.pass / 60) ** 4);
          line(side, assist).ast++;
        }
        let and1 = false;
        if (kind === 'inside' && rng() < m.foul_chance * 0.5) { foul(opp, fouler(opp, def, d), t); if (rng() < shooter.s.ft / 100) { score[side]++; line(side, shooter).pts++; and1 = true; } }
        const dunk = kind === 'inside' && s.dunk > 80 && rng() < 0.45;
        Object.assign(shot, { res: 'made', pts, sc: [score.home, score.away], ...(assist ? { ast: assist.card.id } : {}), ...(and1 ? { and1: true } : {}), ...(dunk ? { dunk: true } : {}) });
        const what = pts === 3 ? 'cesta de 3' : dunk ? 'enterrada' : kind === 'mid' ? 'arremesso de meia distância' : 'bandeja';
        events.push({ t, type: 'score', team: side, pts: pts + (and1 ? 1 : 0), card_id: shooter.card.id, assist_id: assist?.card.id ?? null,
          text: `${shooter.card.player_name}: ${what}${and1 ? ' + falta' : ''}${assist ? ` (assist. ${assist.card.player_name})` : ''}`,
          score: { ...score }, hl: pts === 3 || dunk || and1 });
        return;
      }
      // Falta no arremesso: 2 ou 3 lances livres.
      if (!blocked && rng() < m.foul_chance) {
        foul(opp, fouler(opp, def, d), t);
        const n = kind === 'three' ? 3 : 2;
        let got = 0;
        for (let k = 0; k < n; k++) if (rng() < clamp(shooter.s.ft / 100, 0.45, 0.95)) got++;
        shot.res = 'foul';
        cur.a.push({ k: 'ft', id: shooter.card.id, n, got, sc: [score.home + (side === 'home' ? got : 0), score.away + (side === 'away' ? got : 0)] });
        if (got) {
          score[side] += got;
          line(side, shooter).pts += got;
          events.push({ t, type: 'score', team: side, pts: got, card_id: shooter.card.id, text: `${shooter.card.player_name}: ${got} de ${n} lances livres`, score: { ...score }, hl: false });
        }
        return;
      }
      // Rebote.
      const orebP = clamp(m.oreb_base + (avg(off, 'oreb') - avg(def, 'dreb')) / 300, 0.15, 0.38);
      if (rng() < orebP) {
        const r = pick(rng, off, (p) => (p.s.oreb / 60) ** 4);
        line(side, r).reb++;
        cur.a.push({ k: 'rb', id: r.card.id, o: 1 });
        continue;
      }
      const r = pick(rng, def, (p) => (p.s.dreb / 60) ** 4);
      line(opp, r).reb++;
      cur.a.push({ k: 'rb', id: r.card.id });
      return;
    }
  };

  const period = (n, secs) => {
    const before = { ...score };
    for (let i = 0; i < n; i++) {
      for (const side of ['home', 'away']) {
        const t0 = clock;
        clock += secs / (n * 2);
        possession(side, i, Math.round(clock), t0);
      }
      spend(i);
    }
    return { home: score.home - before.home, away: score.away - before.away };
  };
  for (let q = 1; q <= 4; q++) {
    if (q > 1) rest(q === 3 ? fat?.halftime ?? 0 : fat?.break ?? 0);
    quarters.push(period(m.possessions_per_quarter, 720));
    events.push({ t: Math.round(clock), type: 'quarter', q, text: q === 2 ? 'Intervalo' : q === 4 ? 'Fim do tempo normal' : `Fim do ${q}º quarto`, score: { ...score }, hl: true });
  }
  let overtime = 0;
  while (score.home === score.away && overtime < 6) {
    overtime++;
    quarters.push(period(m.overtime_possessions, 300));
    events.push({ t: Math.round(clock), type: 'quarter', q: 4 + overtime, text: `Fim da prorrogação ${overtime}`, score: { ...score }, hl: true });
  }
  if (score.home === score.away) score.home++; // só por segurança: nunca empata
  events.push({ t: Math.round(clock), type: 'end', text: 'Fim de jogo', score: { ...score } });

  // Minutos aproximados pelas posses em quadra.
  const total = quarters.length ? (4 * 12 + overtime * 5) : 48;
  for (const side of ['home', 'away']) {
    const sum = Object.values(box[side]).reduce((a, b) => a + b.poss, 0) || 1;
    for (const b of Object.values(box[side])) { b.min = Math.round((b.poss / sum) * total * 5); delete b.poss; }
  }
  const bal = (side) => balance(side.players.map((p) => p.card));
  return { score, winner: score.home > score.away ? 'home' : 'away', quarters, overtime, events, plays, box, penalties: null, duration: Math.round(clock),
    strength: { home: bal(home), away: bal(away) },
    duos: { home: [...duosSeen.home.values()], away: [...duosSeen.away.values()] } };
}
