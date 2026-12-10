// Catálogo visual da galeria (server/catalog/card-styles.json) unido às raridades do banco.
// Separa: raridade jogável (rarity_id), tier (basquete), série/promoção, edição, template e
// perfil visual. Raridades criadas pelo usuário entram como estilos "jogáveis" sem referência.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const FILE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'catalog', 'card-styles.json');
let cached = null;

export function loadStyleCatalog() {
  cached ??= JSON.parse(fs.readFileSync(FILE, 'utf8'));
  return cached;
}

/**
 * Estilos de uma modalidade, prontos para a galeria.
 * @returns {{editions: object[], templates: object[], styles: object[]}}
 */
export function stylesFor(sport, repos) {
  const cat = loadStyleCatalog();
  const rarities = repos.catalog.listRarities(sport);
  const byId = new Map(rarities.map((r) => [r.id, r]));
  const styles = cat.styles.filter((s) => s.sport === sport).map((s) => {
    const rarity = byId.get(s.rarity_id ?? s.tier_id ?? s.series) ?? null;
    return { ...s, profile: s.id, rarity, active: s.rarity_id ? !!byId.get(s.rarity_id)?.enabled : null };
  });
  const known = new Set(cat.styles.map((s) => s.rarity_id).filter(Boolean));
  for (const r of rarities) {
    if (known.has(r.id)) continue;
    styles.push({
      id: r.id, sport, name: r.name, category: r.category ?? 'custom', kind: 'criada', tier: r.tier_order ?? null, rarity_id: r.id, series: null,
      editions: [], template: null, options: cat.templates.filter((t) => t.sport === sport).map((t) => t.id), deco: null,
      status: 'jogavel', reference: null, profile: r.id, rarity: r, active: !!r.enabled,
    });
  }
  return {
    editions: cat.editions.filter((e) => e.sport === sport),
    templates: cat.templates.filter((t) => t.sport === sport),
    styles,
  };
}
