// Fase 2a do rebranding (17/12/2026): carta própria a partir da arte importada.
// Pedido: "não é só ouro: com base no nome das cartas já cria a separação pelas categorias (NBA: nebulosa;
// futebol: ícone/herói)". A arte com overall no cartas.csv vira uma versão de carta do jogador:
// - overall, categoria (nome da carta) e posição: os da carta importada (2KDB/FUTBIN, uso local);
// - raridade: basquete pelo tier do overall (como no MyTEAM); futebol pela categoria quando o nome bate
//   com uma raridade do jogo (ex.: "Herói", "Ídolo"), senão pelo overall, guardando a categoria;
// - atributos: os da carta estimada do jogador ajustados à diferença de overall, marcados como estimados.
// Nada é sobrescrito: a carta estimada continua existindo; cartas são imutáveis.
import { normalizeText, parseArtName } from '../images/cardart.js';
import { loadRatingModel } from './model.js';

const clamp = (v) => Math.max(1, Math.min(99, Math.round(v)));

/** Raridade de futebol pelo nome da categoria (o nome mais longo que cabe no rótulo vence). */
function footballRarityByLabel(db, label) {
  if (!label) return null;
  const want = ` ${normalizeText(label)} `;
  let best = null;
  for (const r of db.all("SELECT id, name FROM card_rarities WHERE sport = 'football'")) {
    const n = normalizeText(r.name);
    if (n && want.includes(` ${n} `) && (!best || n.length > best.n.length)) best = { id: r.id, n };
  }
  return best?.id ?? null;
}

// Materiais e cores das raridades criadas para categorias novas (escolhidos pelo nome, sempre iguais).
const CATEGORY_MATERIALS = ['foil', 'aurora', 'prism', 'holographic', 'energy', 'marble', 'neon', 'electric', 'cosmic', 'lava', 'ice', 'royal'];
const hash = (s) => { let h = 2166136261; for (const ch of s) h = Math.imul(h ^ ch.codePointAt(0), 16777619); return h >>> 0; };
function hslHex(h, s, l) {
  const a = s * Math.min(l, 1 - l);
  const f = (n) => { const k = (n + h / 30) % 12; return Math.round(255 * (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)))).toString(16).padStart(2, '0'); };
  return `#${f(0)}${f(8)}${f(4)}`;
}
/** Visual próprio de uma categoria: matiz e material tirados do nome (texto claro sobre fundo escuro). */
export function categoryVisual(label) {
  const h = hash(normalizeText(label));
  const hue = h % 360;
  return {
    material: CATEGORY_MATERIALS[(h >>> 9) % CATEGORY_MATERIALS.length], extends: '_event', template: 'fut', generated: true,
    colors: { primary: hslHex(hue, 0.55, 0.34), secondary: hslHex(hue, 0.6, 0.12), accent: hslHex((hue + 40) % 360, 0.85, 0.66), text: '#f6f7fb' },
  };
}
/**
 * Raridade própria para uma categoria nova do futebol (decisão do usuário, 18/12/2026): criada uma vez,
 * com o nome da categoria e visual próprio; as próximas cartas da mesma categoria usam a mesma.
 */
export function ensureCategoryRarity(db, repos, label) {
  const name = String(label ?? '').replace(/\s+/g, ' ').trim().slice(0, 60);
  const slug = normalizeText(name).replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 40);
  if (!slug) return null;
  const id = `fb_cat_${slug}`;
  if (repos.catalog.getRarity(id)) return id;
  repos.catalog.createRarity('football', {
    id, name, category: 'event', is_special: true, sort_order: 5000, reference: 'categoria das cartas importadas',
    description: `Criada para a categoria "${name}" das cartas importadas.`, visual: categoryVisual(name),
  });
  return id;
}

// Tipos de carta comum do FC ("Raro", "Comum", "Ouro Raro"…): não são categoria especial. A carta vai para
// Bronze/Prata/Ouro pelo overall. Antes "Raro" virava uma categoria própria e o pacote Bronze ficava vazio.
const BASE_LABELS = new Set(['raro', 'rara', 'raros', 'comum', 'comuns', 'nao raro', 'nao rara', 'normal', 'base', 'rare', 'common', 'non rare',
  'bronze', 'prata', 'ouro', 'bronze raro', 'prata rara', 'prata raro', 'ouro raro', 'bronze comum', 'prata comum', 'ouro comum',
  'gold', 'silver', 'gold rare', 'silver rare', 'bronze rare', 'gold common', 'silver common', 'bronze common']);
export const isBaseLabel = (label) => BASE_LABELS.has(normalizeText(String(label ?? '')).replace(/[^a-z ]+/g, ' ').replace(/\s+/g, ' ').trim());
/** Série (categoria) da carta importada: nenhuma para os tipos comuns. */
const seriesOf = (sport, label) => (label && !(sport === 'football' && isBaseLabel(label)) ? label : null);

function footballBaseRarity(repos, overall, model) {
  for (const id of model.football.base_rarities) {
    const r = repos.catalog.getRarity(id);
    if (r && overall >= (r.ovr_min ?? 0) && overall <= (r.ovr_max ?? 100)) return id;
  }
  return model.football.base_rarities.at(-1);
}

function rarityFor(db, repos, sport, overall, label, seasonId, model) {
  if (sport === 'basketball') return repos.catalog.basketballTierForOverall(overall, { seasonId })?.id ?? null;
  if (isBaseLabel(label)) return footballBaseRarity(repos, overall, model);
  const byName = footballRarityByLabel(db, label);
  if (byName) return byName;
  // categoria que não bate com nenhuma raridade: ganha a sua (antes ficava na raridade da faixa de overall)
  const own = label ? ensureCategoryRarity(db, repos, label) : null;
  if (own) return own;
  return footballBaseRarity(repos, overall, model);
}

/**
 * Cartas já criadas com um tipo comum como categoria ("Raro" → raridade "Raro"): ganham uma versão nova
 * na raridade do overall (Bronze/Prata/Ouro), sem série; a antiga sai dos pacotes e fica com quem já tem
 * (cartas não são sobrescritas). As artes passam para a versão nova.
 */
function repairBaseLabelCards(db, repos, sport, model) {
  if (sport !== 'football') return 0;
  let n = 0;
  const rows = db.all(`SELECT id, overall, card_series, rarity_id FROM cards
                       WHERE sport = 'football' AND kind = 'imported' AND superseded_by IS NULL AND card_series IS NOT NULL`);
  for (const c of rows) {
    if (!isBaseLabel(c.card_series)) continue;
    const rarity = footballBaseRarity(repos, c.overall, model);
    try {
      const fresh = repos.cards.createVersion(c.id, { rarity_id: rarity, card_series: null,
        source_note: 'Overall da carta importada (uso local); atributos estimados, não oficiais. Raridade pelo overall (tipo comum de carta).' });
      repos.cards.supersede(c.id, fresh.id);
      db.run('UPDATE card_art SET card_id = ? WHERE card_id = ?', [fresh.id, c.id]);
      n++;
    } catch { /* fica como está; tenta de novo na próxima abertura */ }
  }
  return n;
}

/**
 * Cria (uma vez) a carta de cada arte com overall que ainda não tem carta. Retorna o que fez.
 * @returns {{created: number, linked: number, skipped: {no_base: number, error: number}}}
 */
export function syncArtCards(db, repos, sport, { model = loadRatingModel() } = {}) {
  const out = { created: 0, linked: 0, skipped: { no_base: 0, error: 0 } };
  const has = db.get("SELECT 1 AS ok FROM pragma_table_info('card_art') WHERE name = 'card_id'");
  if (!has) return out;
  const season = repos.catalog.currentSeason(sport);
  if (!season) return out;
  const fixed = repairBaseLabelCards(db, repos, sport, model);
  if (fixed) out.rarity_fixed = fixed;
  // artes importadas antes de o jogo ler o overall 100 (só lia 40–99): o nome do arquivo guardado traz o
  // overall; completa aqui para a carta própria (100) ser criada e a carta normal largar essa arte
  for (const a of db.all('SELECT id, original_name FROM card_art WHERE sport = ? AND ovr_hint IS NULL AND card_id IS NULL', [sport])) {
    const ovr = a.original_name ? parseArtName(a.original_name).ovr_hint : null;
    if (ovr != null) { db.run('UPDATE card_art SET ovr_hint = ? WHERE id = ?', [ovr, a.id]); out.ovr_fixed = (out.ovr_fixed ?? 0) + 1; }
  }
  const arts = db.all('SELECT * FROM card_art WHERE sport = ? AND card_id IS NULL AND ovr_hint IS NOT NULL ORDER BY id', [sport]);
  for (const a of arts) {
    const base = repos.cards.currentOf(a.player_id, season.id) ?? db.get(
      "SELECT * FROM cards WHERE player_id = ? AND kind IN ('base','legend') ORDER BY created_at DESC LIMIT 1", [a.player_id]);
    if (!base) { out.skipped.no_base++; continue; }
    const baseCard = typeof base.attributes_json === 'string'
      ? { ...base, attributes: JSON.parse(base.attributes_json), alt_positions: JSON.parse(base.alt_positions_json || '[]') } : base;
    // mesma arte de novo (outra cópia do arquivo): reaproveita a carta já criada
    const same = db.get(`SELECT c.id FROM cards c JOIN card_art x ON x.card_id = c.id
                         WHERE c.player_id = ? AND c.overall = ? AND c.kind = 'imported' AND c.superseded_by IS NULL AND COALESCE(c.card_series, '') = COALESCE(?, '') LIMIT 1`,
    [a.player_id, a.ovr_hint, seriesOf(sport, a.label)]);
    if (same) { db.run('UPDATE card_art SET card_id = ? WHERE id = ?', [same.id, a.id]); out.linked++; continue; }
    const delta = a.ovr_hint - baseCard.overall;
    const attributes = Object.fromEntries(Object.entries(baseCard.attributes).map(([k, v]) => [k, clamp(v + delta)]));
    const pos = a.positions ? JSON.parse(a.positions) : null;
    const desired = {
      sport, player_id: a.player_id, season_id: season.id,
      rarity_id: rarityFor(db, repos, sport, a.ovr_hint, a.label, season.id, model) ?? baseCard.rarity_id,
      version_label: a.label || a.edition || 'Carta importada', card_series: seriesOf(sport, a.label),
      overall: a.ovr_hint, position: pos?.[0] ?? baseCard.position, alt_positions: pos ? pos.slice(1) : baseCard.alt_positions,
      attributes, badges: [], team_id: baseCard.team_id, league_id: baseCard.league_id, nation_id: baseCard.nation_id,
      image_id: baseCard.image_id ?? null, parent_card_id: baseCard.id,
      rating_model: 'carta importada (overall) + modelo KJH (atributos)', origin: 'community', kind: 'imported',
      game_version: a.edition ?? null, imported_at: a.imported_at,
      evidence: { note: `Atributos da carta base ajustados em ${delta >= 0 ? '+' : ''}${delta} (origem da imagem: ${a.source_label}).` },
      source_note: 'Overall da carta importada (uso local); atributos estimados, não oficiais.',
    };
    try {
      let card;
      try { card = repos.cards.create(desired); }
      catch { card = repos.cards.create({ ...desired, position: baseCard.position, alt_positions: baseCard.alt_positions }); }
      db.run('UPDATE card_art SET card_id = ? WHERE id = ?', [card.id, a.id]);
      out.created++;
    } catch { out.skipped.error++; }
  }
  return out;
}
