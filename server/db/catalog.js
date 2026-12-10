// Sincroniza os catálogos padrão (server/catalog/*.json) com o banco.
// Regra: só INSERE o que falta. Edições feitas pelo usuário (renomear raridade,
// mudar overall de referência, desativar) nunca são sobrescritas.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const CATALOG_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'catalog');

export function readCatalogFile(name) {
  return JSON.parse(fs.readFileSync(path.join(CATALOG_DIR, name), 'utf8'));
}

let attributesCache = null;
/** Definição de posições/atributos por esporte. */
export function attributeCatalog() {
  if (!attributesCache) attributesCache = readCatalogFile('attributes.json');
  return attributesCache;
}

function insertRarity(db, sport, r, sortOrder) {
  return db.run(
    `INSERT OR IGNORE INTO card_rarities
      (id, sport, name, category, tier_order, ovr_min, ovr_max, ovr_reference,
       is_special, enabled, sort_order, reference, description, visual_json, rules_json)
     VALUES (:id, :sport, :name, :category, :tier_order, :ovr_min, :ovr_max, :ovr_reference,
       :is_special, 1, :sort_order, :reference, :description, :visual_json, :rules_json)`,
    {
      id: r.id,
      sport,
      name: r.name,
      category: r.category ?? 'tier',
      tier_order: r.tier_order ?? null,
      ovr_min: r.ovr_min ?? null,
      ovr_max: r.ovr_max ?? null,
      ovr_reference: r.ovr_reference ?? null,
      is_special: r.is_special ?? sport === 'basketball',
      sort_order: sortOrder,
      reference: r.reference ?? null,
      description: r.description ?? null,
      visual_json: r.visual ?? {},
      rules_json: r.rules ?? {},
    },
  ).changes;
}

/**
 * Garante fontes de dados, temporadas e raridades padrão.
 * @returns {{sources:number, seasons:number, rarities:number}} quantos foram inseridos
 */
export function syncCatalog(db) {
  const base = readCatalogFile('base.json');
  const football = readCatalogFile('football.rarities.json');
  const basketball = readCatalogFile('basketball.tiers.json');
  const evolutions = readCatalogFile('evolutions.json');
  const inserted = { sources: 0, seasons: 0, rarities: 0, evolutions: 0 };

  db.transaction(() => {
    for (const s of base.data_sources) {
      inserted.sources += db.run(
        'INSERT OR IGNORE INTO data_sources (id, name, url, license, notes, kind) VALUES (?, ?, ?, ?, ?, ?)',
        [s.id, s.name, s.url, s.license, s.notes, s.kind ?? 'open_data'],
      ).changes;
      // A classe das fontes embutidas segue sempre o catálogo.
      db.run('UPDATE data_sources SET kind = ? WHERE id = ? AND kind <> ?', [s.kind ?? 'open_data', s.id, s.kind ?? 'open_data']);
    }
    for (const s of base.seasons) {
      // Só marca como atual se ainda não houver temporada atual para o esporte.
      const hasCurrent = db.get('SELECT 1 AS x FROM seasons WHERE sport = ? AND is_current = 1', [s.sport]);
      inserted.seasons += db.run(
        `INSERT OR IGNORE INTO seasons (id, sport, label, starts_on, ends_on, is_current)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [s.id, s.sport, s.label, s.starts_on, s.ends_on, s.is_current && !hasCurrent ? 1 : 0],
      ).changes;
    }
    football.rarities.forEach((r, i) => {
      inserted.rarities += insertRarity(db, 'football', r, (i + 1) * 10);
    });
    basketball.tiers.forEach((r, i) => {
      inserted.rarities += insertRarity(db, 'basketball', { ...r, category: 'tier' }, (i + 1) * 10);
    });
    for (const e of evolutions.evolutions) {
      inserted.evolutions += db.run(
        `INSERT OR IGNORE INTO card_evolutions (id, sport, name, description, requirements_json, levels_json)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [e.id, e.sport, e.name, e.description ?? null, e.requirements, e.levels],
      ).changes;
    }
  });
  return inserted;
}
