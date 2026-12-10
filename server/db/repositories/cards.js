// Cartas (FootballCard / BasketballCard). Cada versão de um jogador é uma
// linha independente e imutável (trigger no banco). Evoluções e novas
// temporadas criam novas linhas com parent_card_id.

import { newId, parseJsonColumns } from '../../lib/ids.js';
import { attributeCatalog } from '../catalog.js';

function expectedAttributeKeys(sport, position) {
  const cat = attributeCatalog()[sport];
  if (!cat) throw new Error(`Esporte inválido: ${sport}`);
  const positions = new Set(cat.positions.map((p) => p.code));
  if (!positions.has(position)) throw new Error(`Posição inválida para ${sport}: ${position}`);
  const set =
    sport === 'football'
      ? cat.attribute_sets[position === 'GOL' ? 'goalkeeper' : 'outfield']
      : cat.attribute_sets.all;
  return set.map((a) => a.key);
}

/** Valida posição, overall e o conjunto exato de atributos (1..100 inteiros). */
export function validateCard(card) {
  const keys = expectedAttributeKeys(card.sport, card.position);
  if (!Number.isInteger(card.overall) || card.overall < 1 || card.overall > 100) {
    throw new Error(`Overall inválido: ${card.overall}`);
  }
  const attrs = card.attributes ?? {};
  const missing = keys.filter((k) => !(k in attrs));
  const extra = Object.keys(attrs).filter((k) => !keys.includes(k));
  if (missing.length || extra.length) {
    throw new Error(`Atributos inválidos. Faltando: [${missing}] Sobrando: [${extra}]`);
  }
  for (const k of keys) {
    const v = attrs[k];
    if (!Number.isInteger(v) || v < 1 || v > 100) throw new Error(`Atributo ${k} fora do intervalo 1..100: ${v}`);
  }
  const altPositions = card.alt_positions ?? [];
  for (const p of altPositions) expectedAttributeKeys(card.sport, p);
  if (!card.rating_model) throw new Error('rating_model é obrigatório (como o overall foi calculado)');
}

export function cardsRepository(db) {
  return {
    /** Cria uma carta nova. Retorna a carta. */
    create(card) {
      validateCard(card);
      const id = card.id ?? newId('crd');
      db.run(
        `INSERT INTO cards (id, sport, player_id, rarity_id, promotion_id, season_id, version_label, overall, position,
           alt_positions_json, attributes_json, badges_json, team_id, league_id, nation_id, image_id, parent_card_id,
           rating_model, source_note, is_obtainable)
         VALUES (:id, :sport, :player_id, :rarity_id, :promotion_id, :season_id, :version_label, :overall, :position,
           :alt_positions_json, :attributes_json, :badges_json, :team_id, :league_id, :nation_id, :image_id, :parent_card_id,
           :rating_model, :source_note, :is_obtainable)`,
        {
          id,
          sport: card.sport,
          player_id: card.player_id,
          rarity_id: card.rarity_id,
          promotion_id: card.promotion_id ?? null,
          season_id: card.season_id,
          version_label: card.version_label ?? null,
          overall: card.overall,
          position: card.position,
          alt_positions_json: card.alt_positions ?? [],
          attributes_json: card.attributes,
          badges_json: card.badges ?? [],
          team_id: card.team_id ?? null,
          league_id: card.league_id ?? null,
          nation_id: card.nation_id ?? null,
          image_id: card.image_id ?? null,
          parent_card_id: card.parent_card_id ?? null,
          rating_model: card.rating_model,
          source_note: card.source_note ?? null,
          is_obtainable: card.is_obtainable ?? true,
        },
      );
      return this.get(id);
    },

    /**
     * Cria uma nova versão a partir de outra carta (evolução, nova temporada,
     * promoção). A carta original é preservada.
     */
    createVersion(fromCardId, changes) {
      const base = this.get(fromCardId);
      if (!base) throw new Error(`Carta não encontrada: ${fromCardId}`);
      return this.create({
        ...base,
        id: undefined,
        attributes: { ...base.attributes, ...(changes.attributes ?? {}) },
        ...Object.fromEntries(Object.entries(changes).filter(([k]) => k !== 'attributes')),
        parent_card_id: fromCardId,
      });
    },

    get(id) {
      return parseJsonColumns(db.get('SELECT * FROM cards WHERE id = ?', [id]));
    },

    /** Todas as versões de um jogador, da maior para a menor. */
    listByPlayer(playerId) {
      return db.all('SELECT * FROM cards WHERE player_id = ? ORDER BY overall DESC, created_at', [playerId]).map(parseJsonColumns);
    },

    list(sport, { rarityId = null, seasonId = null, minOverall = null, maxOverall = null, obtainableOnly = true, limit = 100, offset = 0 } = {}) {
      const where = ['sport = :sport'];
      const params = { sport, limit, offset };
      if (rarityId) { where.push('rarity_id = :rarityId'); params.rarityId = rarityId; }
      if (seasonId) { where.push('season_id = :seasonId'); params.seasonId = seasonId; }
      if (minOverall != null) { where.push('overall >= :minOverall'); params.minOverall = minOverall; }
      if (maxOverall != null) { where.push('overall <= :maxOverall'); params.maxOverall = maxOverall; }
      if (obtainableOnly) where.push('is_obtainable = 1');
      return db
        .all(`SELECT * FROM cards WHERE ${where.join(' AND ')} ORDER BY overall DESC, id LIMIT :limit OFFSET :offset`, params)
        .map(parseJsonColumns);
    },

    count(sport, { obtainableOnly = true } = {}) {
      return db.get(`SELECT COUNT(*) AS n FROM cards WHERE sport = ? ${obtainableOnly ? 'AND is_obtainable = 1' : ''}`, [sport]).n;
    },

    /** Única alteração permitida após a criação: disponibilidade em pacotes. */
    setObtainable(id, obtainable) {
      return db.run('UPDATE cards SET is_obtainable = ? WHERE id = ?', [obtainable ? 1 : 0, id]).changes > 0;
    },
  };
}
