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

/**
 * Valida posição, overall e atributos (1..100 inteiros).
 * Cartas do modelo exigem o conjunto exato de atributos. Cartas importadas
 * (origin ≠ project) podem trazer só parte deles: o que não veio fica ausente
 * (attributes_complete = 0), nunca é preenchido com estimativa.
 */
export function validateCard(card) {
  const keys = expectedAttributeKeys(card.sport, card.position);
  if (!Number.isInteger(card.overall) || card.overall < 1 || card.overall > 100) {
    throw new Error(`Overall inválido: ${card.overall}`);
  }
  const attrs = card.attributes ?? {};
  const partialAllowed = (card.origin ?? 'project') !== 'project';
  const missing = keys.filter((k) => !(k in attrs));
  const extra = Object.keys(attrs).filter((k) => !keys.includes(k));
  if (extra.length || (missing.length && !partialAllowed)) {
    throw new Error(`Atributos inválidos. Faltando: [${missing}] Sobrando: [${extra}]`);
  }
  for (const k of Object.keys(attrs)) {
    const v = attrs[k];
    if (!Number.isInteger(v) || v < 1 || v > 100) throw new Error(`Atributo ${k} fora do intervalo 1..100: ${v}`);
  }
  const altPositions = card.alt_positions ?? [];
  for (const p of altPositions) expectedAttributeKeys(card.sport, p);
  if (!card.rating_model) throw new Error('rating_model é obrigatório (como o overall foi calculado)');
  if (card.origin === 'official' && !card.evidence?.official_url) {
    throw new Error('Carta "official" exige evidence.official_url de uma fonte oficial');
  }
  return { complete: missing.length === 0 };
}

export function cardsRepository(db) {
  return {
    /** Cria uma carta nova. Retorna a carta. */
    create(card) {
      const { complete } = validateCard(card);
      const id = card.id ?? newId('crd');
      db.run(
        `INSERT INTO cards (id, sport, player_id, rarity_id, promotion_id, season_id, version_label, overall, position,
           alt_positions_json, attributes_json, badges_json, team_id, league_id, nation_id, image_id, parent_card_id,
           rating_model, source_note, is_obtainable, origin, requested_origin, kind, source_id, source_record_id,
           source_updated_at, game_version, imported_at, card_series, attributes_complete, extra_attributes_json,
           physical_json, evidence_json, rating_inputs_json)
         VALUES (:id, :sport, :player_id, :rarity_id, :promotion_id, :season_id, :version_label, :overall, :position,
           :alt_positions_json, :attributes_json, :badges_json, :team_id, :league_id, :nation_id, :image_id, :parent_card_id,
           :rating_model, :source_note, :is_obtainable, :origin, :requested_origin, :kind, :source_id, :source_record_id,
           :source_updated_at, :game_version, :imported_at, :card_series, :attributes_complete, :extra_attributes_json,
           :physical_json, :evidence_json, :rating_inputs_json)`,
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
          origin: card.origin ?? 'project',
          requested_origin: card.requested_origin ?? null,
          kind: card.kind ?? 'base',
          source_id: card.source_id ?? null,
          source_record_id: card.source_record_id ?? null,
          source_updated_at: card.source_updated_at ?? null,
          game_version: card.game_version ?? null,
          imported_at: card.imported_at ?? null,
          card_series: card.card_series ?? null,
          attributes_complete: complete,
          extra_attributes_json: card.extra_attributes ?? {},
          physical_json: card.physical ?? {},
          evidence_json: card.evidence ?? {},
          rating_inputs_json: card.rating_inputs ?? {},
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
        superseded_by: undefined,
        created_at: undefined,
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

    /** Versão vigente (não substituída) de uma carta de um tipo para jogador+temporada. */
    currentOf(playerId, seasonId, kinds = ['base', 'legend']) {
      return parseJsonColumns(
        db.get(
          `SELECT * FROM cards WHERE player_id = ? AND season_id = ? AND superseded_by IS NULL
             AND origin = 'project' AND kind IN (${kinds.map(() => '?').join(',')})
           ORDER BY created_at DESC LIMIT 1`,
          [playerId, seasonId, ...kinds],
        ),
      );
    },

    /** Versão vigente de uma carta importada, pelo registro na fonte. */
    currentBySourceRecord(sourceId, recordId) {
      return parseJsonColumns(
        db.get(
          'SELECT * FROM cards WHERE source_id = ? AND source_record_id = ? AND superseded_by IS NULL ORDER BY created_at DESC LIMIT 1',
          [sourceId, recordId],
        ),
      );
    },

    /** Marca a carta antiga como substituída pela nova (a antiga continua existindo). */
    supersede(oldId, newId_) {
      db.run('UPDATE cards SET superseded_by = ?, is_obtainable = 0 WHERE id = ?', [newId_, oldId]);
    },

    /** Cadeia de versões até a original (mais nova primeiro). */
    lineage(cardId) {
      const out = [];
      let cur = this.get(cardId);
      while (cur && out.length < 50) {
        out.push(cur);
        cur = cur.parent_card_id ? this.get(cur.parent_card_id) : null;
      }
      return out;
    },

    /** Listagem com filtros para a API. */
    search(sport, { rarityId = null, seasonId = null, origin = null, kind = null, playerId = null, minOverall = null,
      maxOverall = null, currentOnly = true, obtainableOnly = false, q = null, teamId = null, leagueId = null, nationId = null,
      position = null, positionByArt = null, withPhoto = false, sort = 'overall', limit = 50, offset = 0, extraSql = '' } = {}) {
      const where = ['c.sport = :sport'];
      if (extraSql) where.push(`1 = 1${extraSql}`); // ex.: "só cartas com foto" (artOnlyClause)
      const params = { sport, limit, offset };
      const add = (cond, key, val) => { if (val != null) { where.push(cond); params[key] = val; } };
      add('c.rarity_id = :rarityId', 'rarityId', rarityId);
      add('c.season_id = :seasonId', 'seasonId', seasonId);
      add('c.origin = :origin', 'origin', origin);
      add('c.kind = :kind', 'kind', kind);
      add('c.player_id = :playerId', 'playerId', playerId);
      add('c.overall >= :minOverall', 'minOverall', minOverall);
      add('c.overall <= :maxOverall', 'maxOverall', maxOverall);
      add('c.team_id = :teamId', 'teamId', teamId);
      add('c.league_id = :leagueId', 'leagueId', leagueId);
      add('c.nation_id = :nationId', 'nationId', nationId);
      if (position != null && positionByArt?.players?.length) {
        // posição pela carta (parte 33): jogador com posição impressa na arte segue a lista já resolvida
        // (positionByArt.ids = cartas desses jogadores cuja posição efetiva é a pedida); os outros, a do banco
        const pk = positionByArt.players.map((_, k) => `:pp${k}`);
        const ik = positionByArt.ids.map((_, k) => `:pi${k}`);
        positionByArt.players.forEach((v, k) => { params[`pp${k}`] = v; });
        positionByArt.ids.forEach((v, k) => { params[`pi${k}`] = v; });
        where.push(`((c.position = :position AND c.player_id NOT IN (${pk.join(',')}))${ik.length ? ` OR c.id IN (${ik.join(',')})` : ''})`);
        params.position = position;
      } else add('c.position = :position', 'position', position);
      if (q) { where.push('(kjh_norm(p.display_name) LIKE kjh_norm(:q) OR kjh_norm(p.full_name) LIKE kjh_norm(:q))'); params.q = `%${q}%`; }
      if (withPhoto) where.push('EXISTS (SELECT 1 FROM player_images pi WHERE pi.player_id = c.player_id AND pi.is_current = 1 AND pi.local_path IS NOT NULL)');
      if (currentOnly) where.push('c.superseded_by IS NULL');
      if (obtainableOnly) where.push('c.is_obtainable = 1');
      const w = where.join(' AND ');
      const order = { overall: 'c.overall DESC, c.id', name: 'p.display_name, c.overall DESC, c.id', recent: 'c.created_at DESC, c.id' }[sort] ?? 'c.overall DESC, c.id';
      const total = db.get(`SELECT COUNT(*) AS n FROM cards c JOIN players p ON p.id = c.player_id WHERE ${w}`, params).n;
      const rows = db
        .all(
          `SELECT c.*, p.display_name AS player_name FROM cards c JOIN players p ON p.id = c.player_id
           WHERE ${w} ORDER BY ${order} LIMIT :limit OFFSET :offset`,
          params,
        )
        .map(parseJsonColumns);
      return { total, cards: rows };
    },

    /** Contagens por origem e tipo (cartas vigentes). */
    stats(sport) {
      return db.all(
        `SELECT origin, kind, COUNT(*) AS n, MIN(overall) AS min_ovr, MAX(overall) AS max_ovr
         FROM cards WHERE sport = ? AND superseded_by IS NULL GROUP BY origin, kind ORDER BY origin, kind`,
        [sport],
      );
    },

    // ---- fila de revisão da importação ----
    addReview({ sport, source_id, source_record_id = null, row, options = {}, reason, candidates = [] }) {
      const id = newId('rev');
      db.run(
        `INSERT INTO card_import_reviews (id, sport, source_id, source_record_id, row_json, options_json, reason, candidates_json)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [id, sport, source_id, source_record_id, row, options, reason, candidates],
      );
      return this.getReview(id);
    },
    getReview(id) {
      return parseJsonColumns(db.get('SELECT * FROM card_import_reviews WHERE id = ?', [id]));
    },
    pendingReviewFor(sourceId, recordId) {
      return parseJsonColumns(
        db.get("SELECT * FROM card_import_reviews WHERE source_id = ? AND source_record_id = ? AND status = 'pending'", [sourceId, recordId]),
      );
    },
    listReviews(sport, { status = 'pending', limit = 100, offset = 0 } = {}) {
      return db
        .all('SELECT * FROM card_import_reviews WHERE sport = ? AND status = ? ORDER BY created_at, id LIMIT ? OFFSET ?', [sport, status, limit, offset])
        .map(parseJsonColumns);
    },
    closeReview(id, { status, player_id = null, card_id = null }) {
      db.run(
        "UPDATE card_import_reviews SET status = ?, player_id = ?, card_id = ?, resolved_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?",
        [status, player_id, card_id, id],
      );
      return this.getReview(id);
    },

    /** Única alteração permitida após a criação: disponibilidade em pacotes. */
    setObtainable(id, obtainable) {
      return db.run('UPDATE cards SET is_obtainable = ? WHERE id = ?', [obtainable ? 1 : 0, id]).changes > 0;
    },
  };
}
