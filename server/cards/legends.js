// Curadoria das lendas (server/catalog/legends-review.json): pessoas que o Wikidata lista como
// jogadores mas são famosas por outro motivo (técnicos, artistas) não viram carta de lenda.
import fs from 'node:fs';

const FILE = new URL('../catalog/legends-review.json', import.meta.url);
let cache = null;

export function legendReview() {
  if (!cache) {
    const raw = JSON.parse(fs.readFileSync(FILE, 'utf8'));
    cache = {};
    for (const sport of ['football', 'basketball']) {
      const list = raw[sport]?.exclude ?? [];
      cache[sport] = new Map(list.map((x) => [x.external_id, x]));
    }
  }
  return cache;
}

/** QIDs excluídos das lendas de um esporte. */
export function excludedLegendIds(sport) {
  return new Set(legendReview()[sport]?.keys() ?? []);
}

/** O jogador (linha da tabela players ou do snapshot) é uma lenda excluída pela curadoria? */
export function isExcludedLegend(sport, player) {
  return !!player?.is_legend && excludedLegendIds(sport).has(player.external_id);
}

/**
 * Aplica a curadoria num banco que já existe (roda ao abrir o servidor): a carta vigente de cada
 * lenda excluída sai dos pacotes, do Draft e da IA. Cópias já obtidas continuam na coleção.
 * @returns {number} cartas retiradas agora
 */
export function applyLegendReview(db) {
  let retired = 0;
  for (const sport of ['football', 'basketball']) {
    const ids = [...excludedLegendIds(sport)];
    if (!ids.length) continue;
    retired += db.run(
      `UPDATE cards SET is_obtainable = 0
        WHERE is_obtainable = 1 AND sport = ? AND player_id IN (
          SELECT id FROM players WHERE sport = ? AND is_legend = 1 AND external_id IN (${ids.map(() => '?').join(',')}))`,
      [sport, sport, ...ids],
    ).changes;
  }
  return retired;
}
