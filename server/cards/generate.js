// Geração das cartas base (e de lendas) da temporada pelo modelo KJH.
//
// Regras:
// - Uma carta vigente por jogador e temporada (kind base/legend, origin project).
// - Se o modelo mudar o overall em >= revision_threshold, a posição, o time ou a
//   raridade, nasce uma NOVA versão (parent_card_id) e a antiga é marcada como
//   substituída e fora dos pacotes. Nada é sobrescrito nem apagado.
// - Jogador desativado: a carta vigente sai dos pacotes (is_obtainable = 0) e
//   continua na coleção de quem tem. Reativado: volta aos pacotes.
// - Temporada nova = cartas novas; as das temporadas antigas ficam intactas.

import { estimatePopulation, loadRatingModel } from './model.js';
import { isExcludedLegend } from './legends.js';
import { applyCardPositions } from '../images/cardpositions.js';

const qidOfExternal = (ext) => (ext && /^Q\d+$/.test(ext) ? ext : null);

function rarityFor(repos, sport, est, seasonId, model) {
  if (sport === 'basketball') return repos.catalog.basketballTierForOverall(est.overall, { seasonId })?.id;
  if (est.legend) {
    const l = model.football.legends;
    return est.legend_rank >= l.idolo_from_rank ? l.rarity_top : l.rarity_rest;
  }
  for (const id of model.football.base_rarities) {
    const r = repos.catalog.getRarity(id);
    if (r && est.overall >= (r.ovr_min ?? 0) && est.overall <= (r.ovr_max ?? 100)) return id;
  }
  return model.football.base_rarities.at(-1);
}

/**
 * Gera/atualiza as cartas base da temporada.
 * @returns {{syncRunId: string, stats: object}}
 */
export function generateBaseCards(db, repos, sport, { seasonId = null, trigger = 'manual', model = loadRatingModel() } = {}) {
  const season = seasonId ? repos.catalog.getSeason(seasonId) : repos.catalog.currentSeason(sport);
  if (!season || season.sport !== sport) throw new Error(`Temporada inválida para ${sport}: ${seasonId}`);
  const refDate = season.starts_on ?? `${new Date().toISOString().slice(0, 10)}`;
  // posições tiradas das cartas baixadas pelo usuário (a atualização dos elencos reescreve players)
  applyCardPositions(db, sport);
  const runId = repos.sync.start({ sourceId: 'kjh_model', sport, trigger });
  const stats = { season: season.id, model: model.model_id, players: 0, created: 0, revised: 0, unchanged: 0, skipped: 0,
    retired: 0, restored: 0, skipped_reasons: {}, by_rarity: {} };
  try {
    db.transaction(() => {
      const rows = db.all(
        `SELECT p.*, t.league_id AS league_id_, l.external_id AS league_external
           FROM players p LEFT JOIN teams t ON t.id = p.team_id LEFT JOIN leagues l ON l.id = t.league_id
          WHERE p.sport = ?`,
        [sport],
      ).map((r) => ({ ...r, extra: JSON.parse(r.extra_json || '{}') }));
      // lenda excluída pela curadoria conta como desativada: a carta sai dos pacotes (cópias ficam)
      const excludedLegend = (r) => isExcludedLegend(sport, r);
      const active = rows.filter((r) => r.is_active && !excludedLegend(r));
      stats.excluded_legends = rows.filter((r) => r.is_active && excludedLegend(r)).length;
      stats.players = active.length;
      const est = estimatePopulation(sport, active, {
        refDate,
        leagueQidOf: (p) => qidOfExternal(p.league_external) ?? p.league_id_ ?? null,
        model,
      });
      const threshold = model.revision_threshold ?? 2;

      for (const p of active) {
        const e = est.get(p.id);
        if (!e || e.skipped) {
          stats.skipped++;
          const why = e?.skipped ?? 'sem estimativa';
          stats.skipped_reasons[why] = (stats.skipped_reasons[why] ?? 0) + 1;
          continue;
        }
        const rarity = rarityFor(repos, sport, e, season.id, model);
        const desired = {
          sport, player_id: p.id, rarity_id: rarity, season_id: season.id,
          version_label: e.legend ? `Lenda ${season.label}` : `Base ${season.label}`,
          overall: e.overall, position: e.position,
          alt_positions: JSON.parse(p.positions_json || '[]').filter((x) => x !== e.position && model[sport].position_profiles[x]),
          attributes: e.attributes, badges: e.badges,
          team_id: e.legend ? null : p.team_id, league_id: e.legend ? null : p.league_id_ ?? null, nation_id: p.nation_id,
          image_id: repos.images.current(p.id)?.id ?? null,
          rating_model: model.model_id, origin: 'project', kind: e.legend ? 'legend' : 'base',
          source_id: 'kjh_model', rating_inputs: e.inputs,
          physical: { height_cm: p.height_cm ?? null, weight_kg: p.weight_kg ?? null },
          source_note: 'Estimado pelo modelo KJH (não é rating oficial).',
        };
        const cur = repos.cards.currentOf(p.id, season.id);
        if (!cur) {
          repos.cards.create(desired);
          stats.created++;
        } else {
          const material = Math.abs(cur.overall - desired.overall) >= threshold || cur.position !== desired.position
            || (cur.team_id ?? null) !== (desired.team_id ?? null) || cur.rarity_id !== desired.rarity_id || cur.kind !== desired.kind;
          if (material) {
            const next = repos.cards.create({ ...desired, parent_card_id: cur.id });
            repos.cards.supersede(cur.id, next.id);
            stats.revised++;
          } else {
            if (!cur.is_obtainable) { repos.cards.setObtainable(cur.id, true); stats.restored++; }
            stats.unchanged++;
          }
        }
        stats.by_rarity[rarity] = (stats.by_rarity[rarity] ?? 0) + 1;
      }

      // jogadores desativados: carta vigente sai dos pacotes, mas continua existindo
      for (const p of rows.filter((r) => !r.is_active || excludedLegend(r))) {
        const cur = repos.cards.currentOf(p.id, season.id);
        if (cur?.is_obtainable) { repos.cards.setObtainable(cur.id, false); stats.retired++; }
      }
    });
    repos.sync.finish(runId, { status: 'success', stats });
  } catch (err) {
    repos.sync.finish(runId, { status: 'failed', stats, error: String(err?.message ?? err) });
    throw err;
  }
  return { syncRunId: runId, stats };
}
