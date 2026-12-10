// Raridades/tiers (CardRarity), temporadas (Season) e fontes de dados.
import { parseJsonColumns, nowIso } from '../../lib/ids.js';

const EDITABLE_RARITY_FIELDS = new Set([
  'name', 'ovr_min', 'ovr_max', 'ovr_reference', 'enabled', 'sort_order', 'description', 'visual', 'rules',
]);

export function catalogRepository(db) {
  return {
    listRarities(sport, { includeDisabled = false } = {}) {
      return db
        .all(
          `SELECT * FROM card_rarities WHERE sport = ? ${includeDisabled ? '' : 'AND enabled = 1'}
           ORDER BY sort_order, id`,
          [sport],
        )
        .map(parseJsonColumns);
    },

    getRarity(id) {
      return parseJsonColumns(db.get('SELECT * FROM card_rarities WHERE id = ?', [id]));
    },

    /** Cria uma raridade nova (categoria configurável pelo usuário). */
    createRarity(sport, r) {
      if (!r.id || !r.name) throw new Error('id e name são obrigatórios');
      db.run(
        `INSERT INTO card_rarities (id, sport, name, category, tier_order, ovr_min, ovr_max, ovr_reference,
           is_special, sort_order, reference, description, visual_json, rules_json)
         VALUES (:id, :sport, :name, :category, :tier_order, :ovr_min, :ovr_max, :ovr_reference,
           :is_special, :sort_order, :reference, :description, :visual_json, :rules_json)`,
        {
          id: r.id, sport, name: r.name, category: r.category ?? 'event', tier_order: r.tier_order ?? null,
          ovr_min: r.ovr_min ?? null, ovr_max: r.ovr_max ?? null, ovr_reference: r.ovr_reference ?? null,
          is_special: r.is_special ?? true, sort_order: r.sort_order ?? 9999, reference: r.reference ?? null,
          description: r.description ?? null, visual_json: r.visual ?? {}, rules_json: r.rules ?? {},
        },
      );
      return this.getRarity(r.id);
    },

    /** Edita campos configuráveis de uma raridade. Não afeta cartas já criadas. */
    updateRarity(id, patch) {
      const sets = [];
      const params = { id, updated_at: nowIso() };
      for (const [k, v] of Object.entries(patch)) {
        if (!EDITABLE_RARITY_FIELDS.has(k)) throw new Error(`Campo não editável: ${k}`);
        const col = k === 'visual' || k === 'rules' ? `${k}_json` : k;
        sets.push(`${col} = :${col}`);
        params[col] = v;
      }
      if (!sets.length) return this.getRarity(id);
      const { changes } = db.run(`UPDATE card_rarities SET ${sets.join(', ')}, updated_at = :updated_at WHERE id = :id`, params);
      if (!changes) throw new Error(`Raridade não encontrada: ${id}`);
      return this.getRarity(id);
    },

    /**
     * Tier do basquete para um overall. Usa a configuração da temporada
     * (seasons.config_json.tier_overrides = { tierId: {ovr_min, ovr_max, ovr_reference} })
     * quando informada; senão, os valores do catálogo.
     */
    basketballTierForOverall(overall, { seasonId = null } = {}) {
      const overrides = seasonId ? this.getSeason(seasonId)?.config?.tier_overrides ?? {} : {};
      let match = null;
      for (const base of this.listRarities('basketball')) {
        const t = { ...base, ...(overrides[base.id] ?? {}) };
        const fits =
          t.ovr_reference != null ? overall >= t.ovr_reference : overall >= (t.ovr_min ?? 0) && overall <= (t.ovr_max ?? 100);
        if (fits && (!match || t.tier_order > match.tier_order)) match = t;
      }
      return match;
    },

    getSeason(id) {
      return parseJsonColumns(db.get('SELECT * FROM seasons WHERE id = ?', [id]));
    },

    listSeasons(sport) {
      return db.all('SELECT * FROM seasons WHERE sport = ? ORDER BY starts_on DESC, id', [sport]).map(parseJsonColumns);
    },

    currentSeason(sport) {
      return parseJsonColumns(db.get('SELECT * FROM seasons WHERE sport = ? AND is_current = 1', [sport]));
    },

    createSeason({ id, sport, label, starts_on = null, ends_on = null, config = {} }) {
      db.run(
        'INSERT INTO seasons (id, sport, label, starts_on, ends_on, config_json) VALUES (?, ?, ?, ?, ?, ?)',
        [id, sport, label, starts_on, ends_on, config],
      );
      return this.getSeason(id);
    },

    /** Troca a temporada atual. Cartas das temporadas antigas permanecem intactas. */
    setCurrentSeason(sport, seasonId) {
      db.transaction(() => {
        const s = db.get('SELECT sport FROM seasons WHERE id = ?', [seasonId]);
        if (!s || s.sport !== sport) throw new Error(`Temporada inválida para ${sport}: ${seasonId}`);
        db.run('UPDATE seasons SET is_current = 0 WHERE sport = ? AND is_current = 1', [sport]);
        db.run('UPDATE seasons SET is_current = 1 WHERE id = ?', [seasonId]);
      });
      return this.currentSeason(sport);
    },

    listDataSources() {
      return db.all('SELECT * FROM data_sources ORDER BY id');
    },

    getDataSource(id) {
      return db.get('SELECT * FROM data_sources WHERE id = ?', [id]);
    },

    /**
     * Registra (ou atualiza) uma fonte declarada pelo usuário em uma importação
     * manual. O id sempre começa com "user_" para nunca colidir com as fontes
     * embutidas. A licença/permissão declarada é obrigatória.
     */
    ensureUserDataSource({ id, name, url = null, license, kind = 'user', notes = null }) {
      if (!/^user_[a-z0-9_]{2,40}$/.test(id ?? '')) throw new Error('id de fonte inválido (use user_ + letras minúsculas/números/_)');
      if (!name) throw new Error('Nome da fonte é obrigatório');
      if (!license || String(license).trim().length < 3) throw new Error('Declare a licença ou permissão de uso dos dados');
      if (!['user', 'official', 'community', 'commercial_api', 'open_data'].includes(kind)) throw new Error(`Classe de fonte inválida: ${kind}`);
      db.run(
        `INSERT INTO data_sources (id, name, url, license, notes, kind) VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET name = excluded.name, url = excluded.url, license = excluded.license,
           notes = excluded.notes, kind = excluded.kind`,
        [id, name, url, license, notes, kind],
      );
      return this.getDataSource(id);
    },
  };
}
