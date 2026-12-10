// Jogadores reais (FootballPlayer / BasketballPlayer), nações, ligas e equipes.
// Toda escrita vinda de importação registra origem e histórico (change_log).

import { parseJsonColumns, nowIso } from '../../lib/ids.js';

const SPORT_PREFIX = { football: 'fbp', basketball: 'bkp' };

/** Campos rastreados no histórico de alterações. */
const TRACKED = [
  'full_name', 'display_name', 'birth_date', 'nation_id', 'height_cm', 'weight_kg',
  'primary_position', 'positions_json', 'team_id', 'is_active', 'is_legend',
];

export function playerIdFor(sport, sourceId, externalId) {
  const prefix = SPORT_PREFIX[sport];
  if (!prefix) throw new Error(`Esporte inválido: ${sport}`);
  return `${prefix}_${sourceId}_${externalId}`;
}

function assertSport(sport) {
  if (!SPORT_PREFIX[sport]) throw new Error(`Esporte inválido: ${sport}`);
}

export function playersRepository(db) {
  function logChange({ syncRunId = null, entity, entityId, type, field = null, oldValue = null, newValue = null, sourceId = null }) {
    db.run(
      `INSERT INTO change_log (sync_run_id, entity, entity_id, change_type, field, old_value, new_value, source_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [syncRunId, entity, entityId, type, field, oldValue == null ? null : String(oldValue), newValue == null ? null : String(newValue), sourceId],
    );
  }

  return {
    upsertNation({ id, name, iso2 = null, iso3 = null, source_id = null }) {
      db.run(
        `INSERT INTO nations (id, name, iso2, iso3, source_id) VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET name = excluded.name, iso2 = COALESCE(excluded.iso2, iso2),
           iso3 = COALESCE(excluded.iso3, iso3), updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')`,
        [id, name, iso2, iso3, source_id],
      );
      return db.get('SELECT * FROM nations WHERE id = ?', [id]);
    },

    upsertLeague({ id, sport, name, short_name = null, nation_id = null, source_id = null, external_id = null }) {
      assertSport(sport);
      db.run(
        `INSERT INTO leagues (id, sport, name, short_name, nation_id, source_id, external_id) VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET name = excluded.name, short_name = excluded.short_name,
           nation_id = excluded.nation_id, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')`,
        [id, sport, name, short_name, nation_id, source_id, external_id],
      );
      return db.get('SELECT * FROM leagues WHERE id = ?', [id]);
    },

    upsertTeam({ id, sport, league_id = null, name, short_name = null, is_national = false, conference = null, division = null, colors = [], source_id = null, external_id = null }) {
      assertSport(sport);
      db.run(
        `INSERT INTO teams (id, sport, league_id, name, short_name, is_national, conference, division, colors_json, source_id, external_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET league_id = excluded.league_id, name = excluded.name,
           short_name = excluded.short_name, conference = excluded.conference, division = excluded.division,
           colors_json = excluded.colors_json, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')`,
        [id, sport, league_id, name, short_name, is_national, conference, division, colors, source_id, external_id],
      );
      return parseJsonColumns(db.get('SELECT * FROM teams WHERE id = ?', [id]));
    },

    listTeams(sport) {
      return db.all('SELECT * FROM teams WHERE sport = ? ORDER BY name', [sport]).map(parseJsonColumns);
    },

    /**
     * Insere ou atualiza um jogador vindo de uma fonte. Registra cada campo
     * alterado no change_log. Nunca apaga jogadores.
     * @returns {{player: object, change: 'insert'|'update'|'unchanged', fields: string[]}}
     */
    upsertFromSource(input, { syncRunId = null } = {}) {
      assertSport(input.sport);
      if (!input.source_id || !input.external_id) throw new Error('source_id e external_id são obrigatórios');
      if (!input.full_name) throw new Error('full_name é obrigatório');
      const id = playerIdFor(input.sport, input.source_id, input.external_id);
      const row = {
        id,
        sport: input.sport,
        full_name: input.full_name,
        display_name: input.display_name || input.full_name,
        birth_date: input.birth_date ?? null,
        nation_id: input.nation_id ?? null,
        height_cm: input.height_cm ?? null,
        weight_kg: input.weight_kg ?? null,
        primary_position: input.primary_position ?? null,
        positions_json: JSON.stringify(input.positions ?? []),
        team_id: input.team_id ?? null,
        is_active: input.is_active === false ? 0 : 1,
        is_legend: input.is_legend ? 1 : 0,
        is_demo: input.is_demo ? 1 : 0,
        source_id: input.source_id,
        external_id: String(input.external_id),
        extra_json: JSON.stringify(input.extra ?? {}),
      };

      return db.transaction(() => {
        const existing = db.get('SELECT * FROM players WHERE id = ?', [id]);
        let change = 'unchanged';
        const fields = [];
        if (!existing) {
          db.run(
            `INSERT INTO players (id, sport, full_name, display_name, birth_date, nation_id, height_cm, weight_kg,
               primary_position, positions_json, team_id, is_active, is_legend, is_demo, source_id, external_id, extra_json)
             VALUES (:id, :sport, :full_name, :display_name, :birth_date, :nation_id, :height_cm, :weight_kg,
               :primary_position, :positions_json, :team_id, :is_active, :is_legend, :is_demo, :source_id, :external_id, :extra_json)`,
            row,
          );
          change = 'insert';
          logChange({ syncRunId, entity: 'player', entityId: id, type: 'insert', sourceId: input.source_id });
        } else {
          if (existing.sport !== row.sport) throw new Error(`Jogador ${id} já existe em outro esporte`);
          for (const f of TRACKED) {
            if (String(existing[f] ?? '') !== String(row[f] ?? '')) {
              fields.push(f);
              logChange({ syncRunId, entity: 'player', entityId: id, type: 'update', field: f, oldValue: existing[f], newValue: row[f], sourceId: input.source_id });
            }
          }
          if (fields.length || existing.extra_json !== row.extra_json) {
            db.run(
              `UPDATE players SET full_name = :full_name, display_name = :display_name, birth_date = :birth_date,
                 nation_id = :nation_id, height_cm = :height_cm, weight_kg = :weight_kg,
                 primary_position = :primary_position, positions_json = :positions_json, team_id = :team_id,
                 is_active = :is_active, is_legend = :is_legend, extra_json = :extra_json, updated_at = :updated_at
               WHERE id = :id`,
              { ...row, updated_at: nowIso() },
            );
            change = 'update';
          }
        }
        if (input.details) this.setDetails(id, input.sport, input.details);
        return { player: this.get(id), change, fields };
      });
    },

    /** Marca como inativo (ex.: saiu da liga). Mantém o registro e as cartas. */
    deactivate(id, { syncRunId = null, sourceId = null } = {}) {
      const { changes } = db.run(
        "UPDATE players SET is_active = 0, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ? AND is_active = 1",
        [id],
      );
      if (changes) logChange({ syncRunId, entity: 'player', entityId: id, type: 'deactivate', field: 'is_active', oldValue: 1, newValue: 0, sourceId });
      return changes > 0;
    },

    setDetails(playerId, sport, d) {
      if (sport === 'football') {
        db.run(
          `INSERT INTO football_player_details (player_id, preferred_foot, national_team_id, caps, intl_goals)
           VALUES (?, ?, ?, ?, ?)
           ON CONFLICT(player_id) DO UPDATE SET preferred_foot = excluded.preferred_foot,
             national_team_id = excluded.national_team_id, caps = excluded.caps, intl_goals = excluded.intl_goals`,
          [playerId, d.preferred_foot ?? null, d.national_team_id ?? null, d.caps ?? null, d.intl_goals ?? null],
        );
      } else {
        db.run(
          `INSERT INTO basketball_player_details (player_id, jersey_number, draft_year, draft_round, draft_pick, wingspan_cm)
           VALUES (?, ?, ?, ?, ?, ?)
           ON CONFLICT(player_id) DO UPDATE SET jersey_number = excluded.jersey_number, draft_year = excluded.draft_year,
             draft_round = excluded.draft_round, draft_pick = excluded.draft_pick, wingspan_cm = excluded.wingspan_cm`,
          [playerId, d.jersey_number ?? null, d.draft_year ?? null, d.draft_round ?? null, d.draft_pick ?? null, d.wingspan_cm ?? null],
        );
      }
    },

    get(id) {
      const p = parseJsonColumns(db.get('SELECT * FROM players WHERE id = ?', [id]));
      if (!p) return null;
      const table = p.sport === 'football' ? 'football_player_details' : 'basketball_player_details';
      p.details = db.get(`SELECT * FROM ${table} WHERE player_id = ?`, [id]);
      return p;
    },

    list(sport, { activeOnly = false, limit = 100, offset = 0, search = null } = {}) {
      assertSport(sport);
      const where = ['sport = :sport'];
      const params = { sport, limit, offset };
      if (activeOnly) where.push('is_active = 1');
      if (search) {
        where.push('(kjh_norm(full_name) LIKE kjh_norm(:q) OR kjh_norm(display_name) LIKE kjh_norm(:q))');
        params.q = `%${search}%`;
      }
      return db
        .all(`SELECT * FROM players WHERE ${where.join(' AND ')} ORDER BY display_name LIMIT :limit OFFSET :offset`, params)
        .map(parseJsonColumns);
    },

    count(sport) {
      return db.get('SELECT COUNT(*) AS n FROM players WHERE sport = ?', [sport]).n;
    },

    history(playerId) {
      return db.all('SELECT * FROM change_log WHERE entity = ? AND entity_id = ? ORDER BY id', ['player', playerId]);
    },

    saveSeasonStats({ player_id, season_id, source_id, stats }) {
      db.run(
        `INSERT INTO player_season_stats (player_id, season_id, source_id, stats_json) VALUES (?, ?, ?, ?)
         ON CONFLICT(player_id, season_id, source_id) DO UPDATE SET stats_json = excluded.stats_json,
           fetched_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')`,
        [player_id, season_id, source_id, stats],
      );
    },

    seasonStats(playerId) {
      return db.all('SELECT * FROM player_season_stats WHERE player_id = ? ORDER BY season_id DESC', [playerId]).map(parseJsonColumns);
    },
  };
}
