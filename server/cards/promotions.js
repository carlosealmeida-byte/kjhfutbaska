// Promoções: geram versões especiais a partir das cartas vigentes, com regras
// configuráveis. A carta de origem nunca é alterada (a nova aponta para ela).
//
// config = {
//   selection: { player_ids?, min_overall?, max_overall?, positions?, league_ids?, nation_ids?,
//                team_ids?, legends?: true|false, origins?: ['project', ...], top?: N },
//   boost: { overall?: +N, attributes?: +N | { chave: +N } },
//   version_label?: "texto"
// }
// A escolha é determinística: maior overall primeiro, desempate pelo id da carta.

import { newId, parseJsonColumns } from '../lib/ids.js';
import { computeOverall, loadRatingModel } from './model.js';
import { excludedLegendIds } from './legends.js';

export function promotionsRepository(db) {
  return {
    create({ id = null, sport, name, rarity_id, season_id = null, starts_at = null, ends_at = null, description = null, config = {} }) {
      if (!name) throw new Error('Nome da promoção é obrigatório');
      const rarity = db.get('SELECT sport FROM card_rarities WHERE id = ?', [rarity_id]);
      if (!rarity || rarity.sport !== sport) throw new Error(`Raridade inválida para ${sport}: ${rarity_id}`);
      const pid = id ?? newId('promo');
      db.run(
        `INSERT INTO promotions (id, sport, name, season_id, rarity_id, starts_at, ends_at, description, config_json)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [pid, sport, name, season_id, rarity_id, starts_at, ends_at, description, config],
      );
      return this.get(pid);
    },
    get(id) {
      return parseJsonColumns(db.get('SELECT * FROM promotions WHERE id = ?', [id]));
    },
    list(sport) {
      return db.all('SELECT * FROM promotions WHERE sport = ? ORDER BY created_at DESC', [sport]).map(parseJsonColumns);
    },
    setEnabled(id, enabled) {
      return db.run('UPDATE promotions SET enabled = ? WHERE id = ?', [enabled ? 1 : 0, id]).changes > 0;
    },
  };
}

function boosted(card, boost, model) {
  const attrs = { ...card.attributes };
  const b = boost?.attributes;
  for (const k of Object.keys(attrs)) {
    const add = typeof b === 'number' ? b : b?.[k] ?? 0;
    attrs[k] = Math.max(1, Math.min(99, attrs[k] + add));
  }
  let overall = card.overall + (boost?.overall ?? 0);
  // Para cartas do modelo, o overall acompanha os atributos (mesma fórmula da carta base).
  if (card.origin === 'project' && card.attributes_complete && b != null) {
    overall = Math.max(overall, computeOverall(card.sport, card.position, attrs, model));
  }
  return { attributes: attrs, overall: Math.max(1, Math.min(99, overall)) };
}

/** Aplica a promoção: cria uma carta especial por jogador selecionado (idempotente). */
export function applyPromotion(db, repos, promotionId, { model = loadRatingModel() } = {}) {
  const promo = repos.promotions.get(promotionId);
  if (!promo) throw new Error(`Promoção não encontrada: ${promotionId}`);
  if (!promo.enabled) throw new Error('Promoção desativada');
  const season = promo.season_id ? repos.catalog.getSeason(promo.season_id) : repos.catalog.currentSeason(promo.sport);
  const sel = promo.config.selection ?? {};
  // só cartas com todos os atributos: o bônus não pode inventar o que a fonte não trouxe
  const where = ['c.sport = ?', 'c.season_id = ?', 'c.superseded_by IS NULL', "c.kind IN ('base','legend','imported')", 'p.is_active = 1', 'c.attributes_complete = 1'];
  const params = [promo.sport, season.id];
  const inList = (col, vals) => { if (vals?.length) { where.push(`${col} IN (${vals.map(() => '?').join(',')})`); params.push(...vals); } };
  inList('c.player_id', sel.player_ids);
  inList('c.position', sel.positions);
  inList('c.league_id', sel.league_ids);
  inList('c.nation_id', sel.nation_ids);
  inList('c.team_id', sel.team_ids);
  inList('c.origin', sel.origins ?? ['project']);
  if (sel.min_overall != null) { where.push('c.overall >= ?'); params.push(sel.min_overall); }
  if (sel.max_overall != null) { where.push('c.overall <= ?'); params.push(sel.max_overall); }
  if (sel.legends === true) where.push('p.is_legend = 1');
  if (sel.legends === false) where.push('p.is_legend = 0');
  // lendas excluídas pela curadoria (técnicos, artistas) não ganham carta especial
  const excluded = [...excludedLegendIds(promo.sport)];
  if (excluded.length) { where.push(`NOT (p.is_legend = 1 AND COALESCE(p.external_id, '') IN (${excluded.map(() => '?').join(',')}))`); params.push(...excluded); }
  const candidates = db
    .all(`SELECT c.* FROM cards c JOIN players p ON p.id = c.player_id WHERE ${where.join(' AND ')} ORDER BY c.overall DESC, c.id`, params)
    .map(parseJsonColumns);
  // um jogador por promoção (a melhor carta dele que passa no filtro)
  const seen = new Set();
  const picked = [];
  for (const c of candidates) {
    if (seen.has(c.player_id)) continue;
    seen.add(c.player_id);
    picked.push(c);
    if (sel.top && picked.length >= sel.top) break;
  }
  const stats = { selected: picked.length, created: 0, already: 0 };
  const created = [];
  db.transaction(() => {
    for (const base of picked) {
      const exists = db.get('SELECT id FROM cards WHERE promotion_id = ? AND player_id = ?', [promo.id, base.player_id]);
      if (exists) { stats.already++; continue; }
      const { attributes, overall } = boosted(base, promo.config.boost, model);
      const rarity_id = promo.sport === 'basketball' && promo.config.rarity_by_overall
        ? repos.catalog.basketballTierForOverall(overall, { seasonId: season.id })?.id ?? promo.rarity_id
        : promo.rarity_id;
      const card = repos.cards.create({
        ...base, id: undefined, superseded_by: undefined, created_at: undefined,
        rarity_id, promotion_id: promo.id, overall, attributes,
        kind: 'promotion', origin: 'project', requested_origin: null, parent_card_id: base.id,
        version_label: promo.config.version_label ?? promo.name,
        rating_model: `${model.model_id}+promo`,
        source_id: 'kjh_model', source_record_id: null,
        evidence: { promotion: promo.id, based_on_card: base.id, based_on_origin: base.origin },
        source_note: base.origin === 'project' ? `Promoção KJH "${promo.name}"` : `Promoção KJH "${promo.name}" sobre carta ${base.origin}`,
        is_obtainable: true,
      });
      created.push(card.id);
      stats.created++;
    }
  });
  return { promotion: promo, stats, created };
}
