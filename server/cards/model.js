// Modelo KJH de overall ESTIMADO (kjh-v1). Documentação: docs/RATING_MODEL.md.
//
// Não é rating oficial. Entradas (todas reais, vindas da importação):
//   liga/franquia, notoriedade (nº de artigos da Wikipédia = sitelinks do
//   Wikidata), idade na data de início da temporada, posição, altura e peso.
// Saída determinística: mesma população + mesma configuração = mesmas cartas.

import { readCatalogFile, attributeCatalog } from '../db/catalog.js';

let cached = null;
export function loadRatingModel() {
  if (!cached) cached = readCatalogFile('rating-model.json');
  return cached;
}

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

/** Idade (anos fracionários) numa data de referência; null se a data de nascimento for desconhecida. */
export function ageOn(birthDate, refDate) {
  if (!birthDate) return null;
  const b = new Date(`${String(birthDate).slice(0, 10)}T00:00:00Z`);
  const r = new Date(`${String(refDate).slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(b.getTime()) || Number.isNaN(r.getTime())) return null;
  return (r - b) / (365.2425 * 864e5);
}

/** Função de posição relativa (mid-rank, 0..1) para uma lista de valores. */
export function midRank(values) {
  const v = [...values].sort((a, b) => a - b);
  return (x) => {
    let lo = 0;
    let hi = v.length;
    while (lo < hi) { const m = (lo + hi) >> 1; if (v[m] < x) lo = m + 1; else hi = m; }
    let end = lo;
    while (end < v.length && v[end] === x) end++;
    return v.length ? (lo + end) / 2 / v.length : 0.5;
  };
}

export function attributeKeys(sport, position) {
  const cat = attributeCatalog()[sport];
  if (sport === 'football') return cat.attribute_sets[position === 'GOL' ? 'goalkeeper' : 'outfield'].map((a) => a.key);
  return cat.attribute_sets.all.map((a) => a.key);
}

/** Pesos da posição como objeto { atributo: peso } normalizado (soma 1). */
export function positionWeights(sport, position, model = loadRatingModel()) {
  const cfg = model[sport];
  const raw = cfg.position_weights[position];
  if (!raw) return null;
  const obj = Array.isArray(raw) ? Object.fromEntries(cfg.attribute_order.map((k, i) => [k, raw[i]])) : raw;
  const sum = Object.values(obj).reduce((a, b) => a + b, 0);
  return Object.fromEntries(Object.entries(obj).map(([k, w]) => [k, w / sum]));
}

/** Overall de uma carta = média ponderada dos atributos pelos pesos da posição. */
export function computeOverall(sport, position, attributes, model = loadRatingModel()) {
  const w = positionWeights(sport, position, model);
  if (!w) throw new Error(`Posição sem pesos no modelo: ${sport}/${position}`);
  let s = 0;
  for (const [k, wk] of Object.entries(w)) s += wk * (attributes[k] ?? 0);
  return Math.round(s);
}

function profileOf(sport, position, model) {
  const cfg = model[sport];
  const raw = cfg.position_profiles[position];
  if (!raw) return null;
  return Array.isArray(raw) ? Object.fromEntries(cfg.attribute_order.map((k, i) => [k, raw[i]])) : raw;
}

/** Ajustes físicos (altura, peso, idade) somados ao perfil da posição. */
function physiqueOffsets(sport, position, player, age, model) {
  const ph = model[sport].physique;
  const off = {};
  const add = (k, v) => { off[k] = (off[k] ?? 0) + v; };
  if (sport === 'football') {
    if (position !== 'GOL') {
      if (player.height_cm >= ph.tall_from_cm) for (const [k, v] of Object.entries(ph.tall)) add(k, v);
      else if (player.height_cm && player.height_cm <= ph.short_to_cm) for (const [k, v] of Object.entries(ph.short)) add(k, v);
    }
    const speedKey = position === 'GOL' ? 'speed' : 'pace';
    if (age != null && age > ph.pace_decline_from_age) {
      add(speedKey, -Math.min(ph.pace_decline_max, (age - ph.pace_decline_from_age) * ph.pace_decline_per_year));
    }
    return off;
  }
  const cfg = model.basketball;
  if (player.height_cm) {
    const steps = clamp((player.height_cm - cfg.position_avg_height_cm[position]) / ph.height_per_step_cm, -ph.max_steps, ph.max_steps);
    for (const [k, v] of Object.entries(ph.height_effects)) add(k, v * steps);
  }
  if (player.weight_kg) add('strength', clamp((player.weight_kg - cfg.position_avg_weight_kg[position]) * ph.strength_per_kg, -ph.strength_max, ph.strength_max));
  if (age != null && age > ph.athletic_decline_from_age) {
    const d = Math.min(ph.athletic_decline_max, (age - ph.athletic_decline_from_age) * ph.athletic_decline_per_year);
    for (const k of ph.athletic_keys) add(k, -d);
  }
  return off;
}

/**
 * Atributos coerentes com um overall-alvo: perfil da posição + ajustes físicos,
 * deslocados para que a média ponderada (o overall) bata com o alvo.
 */
export function buildAttributes(sport, position, target, player = {}, age = null, model = loadRatingModel()) {
  const profile = profileOf(sport, position, model);
  if (!profile) throw new Error(`Posição sem perfil no modelo: ${sport}/${position}`);
  const keys = attributeKeys(sport, position);
  const phys = physiqueOffsets(sport, position, player, age, model);
  const w = positionWeights(sport, position, model);
  const raw = Object.fromEntries(keys.map((k) => [k, target + (profile[k] ?? 0) + (phys[k] ?? 0)]));
  let shift = target - keys.reduce((s, k) => s + w[k] * raw[k], 0);
  let attrs = null;
  let overall = null;
  for (let i = 0; i < 4; i++) {
    attrs = Object.fromEntries(keys.map((k) => [k, clamp(Math.round(raw[k] + shift), 1, 99)]));
    overall = computeOverall(sport, position, attrs, model);
    if (overall === target) break;
    shift += target - overall;
  }
  return { attributes: attrs, overall };
}

/** Badges do basquete derivados dos atributos (nomes próprios do projeto). */
export function deriveBadges(attributes, model = loadRatingModel()) {
  const cfg = model.basketball;
  const out = [];
  for (const b of cfg.badges) {
    const vals = b.attributes.map((k) => attributes[k]).filter((v) => v != null);
    if (vals.length !== b.attributes.length) continue;
    const v = Math.round(vals.reduce((a, c) => a + c, 0) / vals.length);
    let level = null;
    for (const l of cfg.badge_levels) if (v >= l.min) level = l;
    if (level) out.push({ id: b.id, name: b.name, category: b.category, level: level.id, level_name: level.name });
  }
  return out;
}

function softCap(o, from, range) {
  return o > from ? from + range * (1 - Math.exp(-(o - from) / range)) : o;
}

/**
 * Estima overall/atributos de uma população de jogadores de um esporte.
 * @param {string} sport
 * @param {Array<object>} players  jogadores ativos (com extra.sitelinks)
 * @param {{refDate: string, leagueQidOf: (p) => string|null, model?: object}} ctx
 * @returns {Map<string, object>} playerId -> { overall, position, attributes, badges, legend, inputs } ou { skipped }
 */
export function estimatePopulation(sport, players, { refDate, leagueQidOf, model = loadRatingModel() }) {
  const cfg = model[sport];
  const out = new Map();
  const fame = (p) => Math.log(1 + Number(p.extra?.sitelinks ?? 0));
  const positionOf = (p) => (p.primary_position && cfg.position_profiles[p.primary_position] ? p.primary_position : null);

  const current = [];
  const legends = [];
  for (const p of players) {
    if (!positionOf(p)) { out.set(p.id, { skipped: 'sem posição reconhecida na fonte' }); continue; }
    (p.is_legend ? legends : current).push(p);
  }

  // jogadores atuais
  const ages = new Map(current.map((p) => [p.id, ageOn(p.birth_date, refDate)]));
  const score = (p) => {
    const a = ages.get(p.id) ?? 27;
    return fame(p) - cfg.career_weight * Math.log(Math.max(1, a - cfg.career_start_age));
  };
  const sorted = current.map(score).sort((a, b) => a - b);
  const sQ = sorted[Math.floor(cfg.star_quantile * (sorted.length - 1))] ?? 0;
  const sMax = sorted.at(-1) ?? 0;
  const byLeague = new Map();
  for (const p of current) {
    const l = leagueQidOf(p) ?? '_sem_liga';
    if (!byLeague.has(l)) byLeague.set(l, []);
    byLeague.get(l).push(p);
  }
  for (const [league, list] of byLeague) {
    const rank = midRank(list.map(score));
    const base = cfg.league_base[league] ?? cfg.default_league_base;
    for (const p of list) {
      const s = score(p);
      const r = rank(s);
      const age = ages.get(p.id);
      const star = sMax > sQ ? cfg.star_bonus * Math.max(0, (s - sQ) / (sMax - sQ)) : 0;
      let ageAdj = 0;
      if (age != null && age > cfg.age_decline_from) ageAdj -= (age - cfg.age_decline_from) * cfg.age_decline_per_year;
      if (age != null && age < cfg.young_from) ageAdj -= (cfg.young_from - age) * cfg.young_penalty_per_year;
      const o = softCap(base + cfg.rank_spread * (r - 0.5) + star + ageAdj, cfg.soft_cap_from, cfg.soft_cap_range);
      const target = Math.round(clamp(o, cfg.min_overall, cfg.max_overall));
      const position = positionOf(p);
      const { attributes, overall } = buildAttributes(sport, position, target, p, age, model);
      out.set(p.id, {
        overall,
        position,
        attributes,
        badges: sport === 'basketball' ? deriveBadges(attributes, model) : [],
        legend: false,
        inputs: {
          model: model.model_id, league, league_base: base, sitelinks: Number(p.extra?.sitelinks ?? 0),
          age: age == null ? null : Math.round(age * 10) / 10, age_known: age != null,
          rank_in_league: Math.round(r * 1000) / 1000, star_bonus: Math.round(star * 10) / 10,
          age_adjust: Math.round(ageAdj * 10) / 10, target,
          height_cm: p.height_cm ?? null, weight_kg: p.weight_kg ?? null, ref_date: refDate,
        },
      });
    }
  }

  // lendas: versão de auge, pela notoriedade entre as lendas do esporte
  const lr = midRank(legends.map(fame));
  for (const p of legends) {
    const r = lr(fame(p));
    const target = Math.round(cfg.legends.min + (cfg.legends.max - cfg.legends.min) * r);
    const position = positionOf(p);
    const { attributes, overall } = buildAttributes(sport, position, target, { height_cm: p.height_cm, weight_kg: p.weight_kg }, null, model);
    out.set(p.id, {
      overall,
      position,
      attributes,
      badges: sport === 'basketball' ? deriveBadges(attributes, model) : [],
      legend: true,
      legend_rank: r,
      inputs: { model: model.model_id, legend: true, sitelinks: Number(p.extra?.sitelinks ?? 0), rank_among_legends: Math.round(r * 1000) / 1000, target, ref_date: refDate },
    });
  }
  return out;
}
