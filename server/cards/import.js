// Importação de CARTAS com ratings originais (CSV/JSON) e cadastro manual.
//
// Princípios (pedido do usuário, 10/12/2026):
// - Valores importados são gravados como vieram: nada é recalculado pelo modelo.
// - Atributo que não veio fica ausente (attributes_complete = 0); nunca é estimado.
// - Toda carta guarda a fonte, a classe (origin), a evidência, a versão do jogo e as datas.
// - "official" só com evidência oficial: URL num domínio oficial da 2K/EA. Sem isso, a
//   carta é rebaixada para "user" (digitada) e o motivo fica em evidence.downgrade_reason.
// - Ligação carta → jogador nunca é feita só pelo nome: precisa de data de nascimento,
//   altura (±3 cm) ou time que confirmem. Casos duvidosos vão para a fila de revisão.
// - Reimportação: valores iguais = nada muda; valores diferentes = nova versão
//   (parent_card_id); a carta antiga continua existindo.

import crypto from 'node:crypto';
import { parseCsv } from '../import/tabular.js';
import { attributeCatalog } from '../db/catalog.js';
import { nowIso } from '../lib/ids.js';

/** Domínios aceitos como evidência oficial. */
export const OFFICIAL_HOSTS = {
  basketball: ['nba.2k.com', '2k.com', 'www.2k.com', 'take2games.com', 'www.take2games.com'],
  football: ['ea.com', 'www.ea.com'],
};

export function isOfficialUrl(sport, url) {
  try {
    const host = new URL(url).hostname.toLowerCase();
    return (OFFICIAL_HOSTS[sport] ?? []).some((h) => host === h || host.endsWith(`.${h}`));
  } catch {
    return false;
  }
}

/** Decide a classe da carta a partir da classe pedida e da evidência. */
export function classifyOrigin(sport, requested, evidenceUrl) {
  const req = requested ?? 'user';
  if (!['official', 'community', 'user'].includes(req)) throw new Error(`Classe inválida: ${req}`);
  if (req !== 'official') return { origin: req, requested: req };
  if (evidenceUrl && isOfficialUrl(sport, evidenceUrl)) return { origin: 'official', requested: req };
  return {
    origin: 'user',
    requested: req,
    downgrade_reason: evidenceUrl
      ? `A evidência (${evidenceUrl}) não é de um domínio oficial; a carta fica como "digitada pelo usuário".`
      : 'Sem URL de evidência oficial; a carta fica como "digitada pelo usuário".',
  };
}

export const normalizeName = (s) =>
  String(s ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/\b(jr|sr|ii|iii|iv)\b\.?/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

// ---- aliases de colunas ----
const FIELD_ALIASES = {
  record_id: ['record_id', 'id', 'card_id', 'source_record_id'],
  player_id: ['player_id', 'kjh_player_id'],
  external_id: ['external_id', 'wikidata', 'wikidata_id', 'qid'],
  name: ['name', 'player', 'player_name', 'nome', 'jogador'],
  birth_date: ['birth_date', 'birthdate', 'dob', 'nascimento', 'data_nascimento'],
  team: ['team', 'time', 'club', 'clube'],
  overall: ['overall', 'ovr', 'rating'],
  position: ['position', 'pos', 'posicao', 'position_1', 'primary_position'],
  alt_positions: ['alt_positions', 'sec_position', 'secondary_position', 'position_2', 'posicoes_secundarias'],
  rarity: ['rarity', 'tier', 'raridade', 'card_tier'],
  series: ['series', 'collection', 'serie', 'colecao', 'promo', 'theme'],
  badges: ['badges'],
  height_cm: ['height_cm', 'altura_cm'],
  weight_kg: ['weight_kg', 'peso_kg'],
  wingspan_cm: ['wingspan_cm', 'envergadura_cm'],
  evidence_url: ['evidence_url', 'source_url', 'url', 'evidencia'],
  evidence_note: ['evidence_note', 'nota_evidencia'],
  source_updated_at: ['source_updated_at', 'updated_at', 'parsed_at', 'atualizado_em'],
  game_version: ['game_version', 'version', 'versao_jogo'],
};

const ATTRIBUTE_ALIASES = {
  basketball: {
    close_shot: ['close_shot', 'shot_close', 'csh'],
    driving_layup: ['driving_layup', 'layup', 'ban'],
    driving_dunk: ['driving_dunk', 'ent'],
    standing_dunk: ['standing_dunk', 'epa'],
    post_control: ['post_control'],
    mid_range: ['mid_range', 'mid_range_shot', 'shot_mid', 'med'],
    three_point: ['three_point', 'three_point_shot', 'shot_3pt', '3pt'],
    free_throw: ['free_throw', 'll'],
    ball_handle: ['ball_handle', 'drb'],
    speed_with_ball: ['speed_with_ball', 'vcb'],
    pass_accuracy: ['pass_accuracy', 'passing_accuracy'],
    perimeter_defense: ['perimeter_defense', 'dpe'],
    interior_defense: ['interior_defense', 'din'],
    steal: ['steal', 'rou'],
    block: ['block', 'toc'],
    offensive_rebound: ['offensive_rebound', 'rof'],
    defensive_rebound: ['defensive_rebound', 'rde'],
    speed: ['speed', 'vel'],
    agility: ['agility', 'agi'],
    strength: ['strength', 'for'],
    vertical: ['vertical', 'imp'],
  },
  football: {
    pace: ['pace', 'pac', 'rit'], shooting: ['shooting', 'sho', 'fin'], passing: ['passing', 'pas'],
    dribbling: ['dribbling', 'dri'], defending: ['defending', 'def'], physical: ['physical', 'phy', 'fis'],
    diving: ['diving', 'div', 'ela'], handling: ['handling', 'han', 'man'], kicking: ['kicking', 'kic', 'chu'],
    reflexes: ['reflexes', 'ref'], speed: ['speed', 'spd', 'vel'], positioning: ['positioning', 'gk_positioning', 'pos_gk'],
  },
};

const POSITION_ALIASES = {
  football: { GK: 'GOL', CB: 'ZAG', RB: 'LD', LB: 'LE', RWB: 'LD', LWB: 'LE', CDM: 'VOL', CM: 'MC', CAM: 'MEI', RM: 'MD', LM: 'ME', RW: 'PD', LW: 'PE', CF: 'SA', ST: 'ATA' },
  basketball: { G: 'PG', F: 'SF' },
};

const BADGE_LEVELS = { 1: 'bronze', 2: 'prata', 3: 'ouro', 4: 'hall_fama', 5: 'lendario',
  bronze: 'bronze', silver: 'prata', prata: 'prata', gold: 'ouro', ouro: 'ouro', hof: 'hall_fama', hall_of_fame: 'hall_fama',
  hall_fama: 'hall_fama', legend: 'lendario', legendary: 'lendario', lendario: 'lendario' };

const keyOf = (s) => String(s).trim().toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
const titleCase = (id) => id.split('_').filter(Boolean).map((w) => w[0].toUpperCase() + w.slice(1)).join(' ');

function parseDateLoose(v) {
  if (!v) return null;
  const s = String(v).trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  const d = new Date(`${s} UTC`);
  return Number.isNaN(d.getTime()) ? null : d.toISOString().slice(0, 10);
}

function parseBadges(v) {
  if (v == null || v === '') return [];
  if (Array.isArray(v)) return v.map((b) => ({ id: keyOf(b.id ?? b.name), name: b.name ?? titleCase(keyOf(b.id)), level: BADGE_LEVELS[keyOf(b.level)] ?? keyOf(b.level) }));
  if (typeof v === 'object') {
    return Object.entries(v)
      .filter(([, lvl]) => lvl != null && lvl !== 0 && lvl !== '' && BADGE_LEVELS[typeof lvl === 'number' ? lvl : keyOf(lvl)])
      .map(([id, lvl]) => ({ id: keyOf(id), name: titleCase(keyOf(id)), level: BADGE_LEVELS[typeof lvl === 'number' ? lvl : keyOf(lvl)] }));
  }
  return String(v).split(/[;|]/).map((x) => x.trim()).filter(Boolean).map((x) => {
    const [name, lvl] = x.split(':').map((t) => t.trim());
    return { id: keyOf(name), name, level: BADGE_LEVELS[keyOf(lvl ?? '')] ?? (lvl ? keyOf(lvl) : null) };
  });
}

/** Linha bruta → registro canônico (antes da validação). */
function canonicalize(sport, row, preset) {
  const lower = Object.fromEntries(Object.entries(row).map(([k, v]) => [keyOf(k), v]));
  const pick = (field) => {
    for (const a of FIELD_ALIASES[field]) if (lower[a] !== undefined && lower[a] !== '') return lower[a];
    return undefined;
  };
  // atributos podem vir no nível da linha ou dentro de "attrs"/"attributes"
  const attrSrc = { ...lower, ...Object.fromEntries(Object.entries(row.attrs ?? row.attributes ?? {}).map(([k, v]) => [keyOf(k), v])) };
  const attributes = {};
  const used = new Set();
  for (const [key, aliases] of Object.entries(ATTRIBUTE_ALIASES[sport])) {
    for (const a of aliases) {
      if (attrSrc[a] !== undefined && attrSrc[a] !== null && attrSrc[a] !== '') { attributes[key] = attrSrc[a]; used.add(a); break; }
    }
  }
  const extra = {};
  for (const [k, v] of Object.entries(row.attrs ?? row.attributes ?? {})) {
    const kk = keyOf(k);
    if (!used.has(kk) && typeof v === 'number') extra[kk] = v;
  }
  if (preset === '2kratings_csv') {
    for (const [k, v] of Object.entries(lower)) if (!used.has(k) && /^(group_|shot_iq|offensive_consistency|stamina|hustle|overall_durability|post_hook|post_fade|draw_foul|hands|pass_iq|pass_vision|help_defense_iq|pass_perception|defensive_consistency|intangibles|potential)/.test(k) && v !== '' && !Number.isNaN(Number(v))) extra[k] = Number(v);
  }
  let badges = parseBadges(pick('badges'));
  if (preset === '2kratings_csv') {
    badges = Object.entries(lower).filter(([k, v]) => k.startsWith('badge_') && v).map(([k, v]) => ({ id: k.slice(6), name: titleCase(k.slice(6)), level: BADGE_LEVELS[keyOf(v)] ?? keyOf(v) }));
  }
  let gameVersion = pick('game_version');
  if (gameVersion) gameVersion = String(gameVersion).toUpperCase().replace(/^2K/, '2K');
  // no 2kcn, "player_id" é o id do jogador no 2kdb, não no KJH
  if (preset === '2kcn' && lower.player_id != null) extra.source_player_id = Number(lower.player_id);
  return {
    record_id: pick('record_id') != null ? String(pick('record_id')) : null,
    player_id: preset === '2kcn' ? null : pick('player_id') ?? null,
    external_id: pick('external_id') ?? null,
    name: pick('name') ?? null,
    birth_date: parseDateLoose(pick('birth_date')),
    team: pick('team') ?? null,
    overall: pick('overall'),
    position: pick('position'),
    alt_positions: pick('alt_positions'),
    rarity: pick('rarity'),
    series: pick('series') ?? null,
    attributes,
    extra_attributes: extra,
    badges,
    physical: { height_cm: num(pick('height_cm')), weight_kg: num(pick('weight_kg')), wingspan_cm: num(pick('wingspan_cm')) },
    evidence_url: pick('evidence_url') ?? null,
    evidence_note: pick('evidence_note') ?? null,
    source_updated_at: pick('source_updated_at') ?? null,
    game_version: gameVersion ?? null,
  };
}
function num(v) { const n = Number(v); return v == null || v === '' || Number.isNaN(n) ? null : n; }

/** Lê o arquivo nos formatos aceitos. */
export function readCardRows(content, { format = null, preset = 'generic' } = {}) {
  const text = Buffer.isBuffer(content) ? content.toString('utf8') : String(content);
  const fmt = format ?? (text.trim().startsWith('{') || text.trim().startsWith('[') ? 'json' : 'csv');
  if (fmt === 'csv') return parseCsv(text);
  const data = JSON.parse(text);
  if (Array.isArray(data)) return data;
  if (Array.isArray(data.cards)) return data.cards;
  if (preset === '2kcn' || Object.values(data).every((v) => v && typeof v === 'object')) return Object.values(data);
  throw new Error('JSON não reconhecido: use uma lista de cartas, {"cards": [...]} ou o formato 2kcn');
}

function validate(sport, c, repos, seasonId) {
  const errors = [];
  const overall = Number(c.overall);
  if (!Number.isInteger(overall) || overall < 1 || overall > 100) errors.push(`overall inválido: ${c.overall}`);
  const positions = new Set(attributeCatalog()[sport].positions.map((p) => p.code));
  const mapPos = (p) => { const s = String(p ?? '').trim().toUpperCase(); return POSITION_ALIASES[sport][s] ?? s; };
  const position = mapPos(c.position);
  if (!positions.has(position)) errors.push(`posição inválida: ${c.position}`);
  const alt = (c.alt_positions == null ? [] : Array.isArray(c.alt_positions) ? c.alt_positions : String(c.alt_positions).split(/[\/,|;]/))
    .map(mapPos).filter((p) => p && p !== position);
  for (const p of alt) if (!positions.has(p)) errors.push(`posição secundária inválida: ${p}`);
  const attributes = {};
  const allowed = sport === 'football'
    ? attributeCatalog().football.attribute_sets[position === 'GOL' ? 'goalkeeper' : 'outfield'].map((a) => a.key)
    : attributeCatalog().basketball.attribute_sets.all.map((a) => a.key);
  for (const [k, v] of Object.entries(c.attributes)) {
    if (!allowed.includes(k)) continue; // ex.: atributos de goleiro numa linha de jogador de linha
    const n = Number(v);
    if (!Number.isInteger(n) || n < 1 || n > 100) errors.push(`atributo ${k} inválido: ${v}`);
    else attributes[k] = n;
  }
  for (const b of c.badges) if (!b.level || !Object.values(BADGE_LEVELS).includes(b.level)) errors.push(`nível de badge inválido: ${b.name}`);
  // raridade: id, nome ou referência do catálogo; número/valor desconhecido fica registrado sem chute
  let rarityId = null;
  let sourceTier = null;
  const rarities = repos.catalog.listRarities(sport, { includeDisabled: true });
  if (c.rarity != null && c.rarity !== '') {
    const k = keyOf(c.rarity);
    const hit = rarities.find((r) => keyOf(r.id) === k || keyOf(r.name) === k || (r.reference && keyOf(r.reference) === k));
    if (hit) rarityId = hit.id;
    else sourceTier = String(c.rarity);
  }
  if (!rarityId && Number.isInteger(overall)) {
    rarityId = sport === 'basketball'
      ? repos.catalog.basketballTierForOverall(overall, { seasonId })?.id
      : (['fb_bronze', 'fb_prata', 'fb_ouro'].find((id) => { const r = repos.catalog.getRarity(id); return overall >= r.ovr_min && overall <= r.ovr_max; }));
  }
  return { errors, value: { ...c, overall, position, alt_positions: alt, attributes, rarity_id: rarityId, source_tier: sourceTier } };
}

/** Procura o jogador com segurança. */
export function matchPlayer(db, sport, c) {
  if (c.player_id) {
    const p = db.get('SELECT id FROM players WHERE id = ? AND sport = ?', [c.player_id, sport]);
    return p ? { player_id: p.id, how: 'player_id' } : { reason: 'player_id_not_found', candidates: [] };
  }
  if (c.external_id) {
    const p = db.get('SELECT id FROM players WHERE external_id = ? AND sport = ?', [String(c.external_id), sport]);
    if (p) return { player_id: p.id, how: 'external_id' };
  }
  if (!c.name) return { reason: 'sem_nome', candidates: [] };
  const target = normalizeName(c.name);
  const all = db.all(
    `SELECT p.id, p.full_name, p.display_name, p.birth_date, p.height_cm, t.name AS team_name
       FROM players p LEFT JOIN teams t ON t.id = p.team_id WHERE p.sport = ?`,
    [sport],
  );
  const cands = all.filter((p) => normalizeName(p.display_name) === target || normalizeName(p.full_name) === target);
  const brief = cands.map((p) => ({ id: p.id, name: p.display_name, birth_date: p.birth_date, height_cm: p.height_cm, team: p.team_name }));
  if (!cands.length) return { reason: 'not_found', candidates: [] };
  if (c.birth_date) {
    const byDob = cands.filter((p) => p.birth_date && p.birth_date.slice(0, 10) === c.birth_date);
    if (byDob.length === 1) return { player_id: byDob[0].id, how: 'name+birth_date' };
    return { reason: byDob.length ? 'ambiguous' : 'birth_date_mismatch', candidates: brief };
  }
  const teamOk = (p) => c.team && p.team_name && (normalizeName(p.team_name).includes(normalizeName(c.team)) || normalizeName(c.team).includes(normalizeName(p.team_name)));
  const heightOk = (p) => c.physical?.height_cm && p.height_cm && Math.abs(p.height_cm - c.physical.height_cm) <= 3;
  const confirmed = cands.filter((p) => teamOk(p) || heightOk(p));
  if (confirmed.length === 1) return { player_id: confirmed[0].id, how: teamOk(confirmed[0]) ? 'name+team' : 'name+height' };
  return { reason: confirmed.length > 1 ? 'ambiguous' : 'only_name', candidates: brief };
}

const sameCard = (a, b) =>
  a.overall === b.overall && a.position === b.position && a.rarity_id === b.rarity_id
  && JSON.stringify(a.attributes) === JSON.stringify(b.attributes) && JSON.stringify(a.badges) === JSON.stringify(b.badges);

function recordIdOf(c) {
  if (c.record_id) return c.record_id;
  const h = crypto.createHash('sha1').update([normalizeName(c.name), c.player_id, c.external_id, c.series, c.rarity, c.game_version].join('|')).digest('hex');
  return `auto_${h.slice(0, 16)}`;
}

function buildCard(sport, v, playerId, opts, seasonId) {
  const evidenceUrl = v.evidence_url ?? opts.evidence?.url ?? null;
  const cls = classifyOrigin(sport, opts.source.kind, evidenceUrl);
  const evidence = {
    url: evidenceUrl,
    official_url: cls.origin === 'official' ? evidenceUrl : null,
    note: v.evidence_note ?? opts.evidence?.note ?? null,
    captured_at: opts.evidence?.captured_at ?? null,
    method: opts.method ?? 'file',
    file_sha256: opts.fileSha256 ?? null,
    preset: opts.preset ?? 'generic',
    ...(cls.downgrade_reason ? { downgrade_reason: cls.downgrade_reason } : {}),
  };
  return {
    sport, player_id: playerId, rarity_id: v.rarity_id, season_id: seasonId,
    version_label: [v.series, v.game_version].filter(Boolean).join(' · ') || 'Importada',
    overall: v.overall, position: v.position, alt_positions: v.alt_positions,
    attributes: v.attributes, badges: v.badges,
    extra_attributes: { ...v.extra_attributes, ...(v.source_tier ? { source_tier: v.source_tier } : {}) },
    physical: v.physical, rating_model: `import:${opts.source.id}`, origin: cls.origin, requested_origin: cls.requested,
    kind: 'imported', source_id: opts.source.id, source_record_id: recordIdOf(v), source_updated_at: v.source_updated_at,
    game_version: v.game_version ?? opts.gameVersion ?? null, imported_at: opts.importedAt, card_series: v.series,
    evidence, source_note: `Importada de ${opts.source.name}`,
  };
}

/**
 * Mapeamento de colunas definido pelo usuário: { "Coluna da planilha": "campo_do_kjh" }.
 * Permite aceitar exportações com outros nomes de coluna sem mudar código.
 * Campos aceitos: os de FIELD_ALIASES e os atributos do esporte (ex.: overall, three_point).
 */
export function applyColumnMap(row, columns, sport) {
  if (!columns || !Object.keys(columns).length) return row;
  const valid = new Set([...Object.keys(FIELD_ALIASES), ...Object.keys(ATTRIBUTE_ALIASES[sport])]);
  // o leitor de CSV pode normalizar cabeçalhos: compara ignorando maiúsculas, acentos e espaços
  const norm = (k) => keyOf(String(k).normalize('NFD').replace(/[\u0300-\u036f]/g, ''));
  const byNorm = new Map(Object.keys(row).map((k) => [norm(k), k]));
  const out = { ...row };
  for (const [src, dst] of Object.entries(columns)) {
    if (!valid.has(dst)) throw new Error(`Mapeamento inválido: "${src}" → "${dst}" (campo desconhecido)`);
    const key = byNorm.get(norm(src));
    if (key !== undefined) { const v = row[key]; delete out[key]; out[dst] = v; }
  }
  return out;
}

export function parseColumnMap(spec) {
  if (!spec) return null;
  if (typeof spec === 'object') return spec;
  return Object.fromEntries(String(spec).split(',').map((pair) => pair.split('=').map((t) => t.trim())).filter(([a, b]) => a && b));
}

/** Garante a fonte declarada (as fontes de importação manual são do usuário). */
function ensureSource(repos, source) {
  if (!source?.id) throw new Error('Informe a fonte (id, nome, licença/permissão, classe)');
  const existing = repos.catalog.getDataSource(source.id);
  if (existing && !source.id.startsWith('user_')) return { ...existing, kind: source.kind ?? existing.kind };
  const dsKind = source.ds_kind ?? (source.kind === 'official' ? 'official' : source.kind === 'community' ? 'community' : 'user');
  const ds = repos.catalog.ensureUserDataSource({ id: source.id, name: source.name, url: source.url ?? null, license: source.license, kind: dsKind, notes: source.notes ?? null });
  return { ...ds, kind: source.kind ?? 'user' };
}

/**
 * Importa cartas de CSV/JSON.
 * @param {object} opts { sport, format?, preset?: 'generic'|'2kcn'|'2kratings_csv', source: {id,name,license,url?,kind:'official'|'community'|'user'},
 *   gameVersion?, evidence?: {url?, note?, captured_at?}, seasonId?, allowPartial?, trigger?,
 *   columns?: {"Coluna": "campo"} | "Coluna=campo,Outra=campo" }
 */
export function importCards(db, repos, content, opts) {
  const { sport, preset = 'generic', allowPartial = false, trigger = 'manual' } = opts;
  if (!['football', 'basketball'].includes(sport)) throw new Error(`Esporte inválido: ${sport}`);
  const season = opts.seasonId ? repos.catalog.getSeason(opts.seasonId) : repos.catalog.currentSeason(sport);
  if (!season || season.sport !== sport) throw new Error('Temporada inválida');
  const text = Buffer.isBuffer(content) ? content.toString('utf8') : String(content);
  const fileSha256 = crypto.createHash('sha256').update(text).digest('hex');
  const rows = readCardRows(text, { format: opts.format, preset });
  const source = ensureSource(repos, opts.source);
  const ctx = { ...opts, source, fileSha256, importedAt: nowIso(), preset };
  if (preset === '2kratings_csv' && !ctx.gameVersion) ctx.gameVersion = null;

  const stats = { rows: rows.length, created: 0, versioned: 0, unchanged: 0, review: 0, review_already_pending: 0, errors: [],
    origin: {}, downgraded: 0, matched_by: {} };
  const runId = repos.sync.start({ sourceId: source.id, sport, trigger });
  try {
    db.transaction(() => {
      const columns = parseColumnMap(opts.columns);
      rows.forEach((raw, i) => {
        const c = canonicalize(sport, applyColumnMap(raw, columns, sport), preset);
        const { errors, value: v } = validate(sport, c, repos, season.id);
        if (errors.length) { stats.errors.push({ row: i + 1, name: c.name, errors }); return; }
        const m = matchPlayer(db, sport, v);
        if (!m.player_id) {
          const rid = recordIdOf(v);
          if (repos.cards.pendingReviewFor(source.id, rid)) { stats.review_already_pending++; return; }
          repos.cards.addReview({ sport, source_id: source.id, source_record_id: rid, row: v, reason: m.reason, candidates: m.candidates,
            options: { preset, gameVersion: ctx.gameVersion ?? null, evidence: ctx.evidence ?? null, seasonId: season.id, source_kind: source.kind, fileSha256 } });
          stats.review++;
          return;
        }
        stats.matched_by[m.how] = (stats.matched_by[m.how] ?? 0) + 1;
        const out = upsertImportedCard(repos, sport, v, m.player_id, ctx, season.id);
        stats[out.status]++;
        stats.origin[out.card.origin] = (stats.origin[out.card.origin] ?? 0) + 1;
        if (out.card.origin !== out.card.requested_origin) stats.downgraded++;
      });
      if (stats.errors.length && !allowPartial) {
        throw Object.assign(new Error(`${stats.errors.length} linha(s) com erro; nada foi gravado. Corrija ou use allowPartial.`), { stats });
      }
    });
    repos.sync.finish(runId, { status: stats.errors.length ? 'partial' : 'success', stats });
  } catch (err) {
    repos.sync.finish(runId, { status: 'failed', stats, error: String(err?.message ?? err) });
    throw Object.assign(err, { stats, syncRunId: runId });
  }
  return { syncRunId: runId, stats };
}

function upsertImportedCard(repos, sport, v, playerId, ctx, seasonId) {
  const desired = buildCard(sport, v, playerId, ctx, seasonId);
  const cur = repos.cards.currentBySourceRecord(desired.source_id, desired.source_record_id);
  if (cur && cur.player_id === playerId && sameCard(cur, desired) && cur.origin === desired.origin) return { status: 'unchanged', card: cur };
  const card = repos.cards.create({ ...desired, parent_card_id: cur?.id ?? null });
  if (cur) { repos.cards.supersede(cur.id, card.id); return { status: 'versioned', card }; }
  return { status: 'created', card };
}

/** Resolve um item da fila de revisão: liga a um jogador (cria a carta) ou ignora. */
export function resolveReview(db, repos, reviewId, { action, playerId = null }) {
  const rev = repos.cards.getReview(reviewId);
  if (!rev) throw new Error(`Revisão não encontrada: ${reviewId}`);
  if (rev.status !== 'pending') throw new Error('Esta revisão já foi resolvida');
  if (action === 'ignore') return { review: repos.cards.closeReview(reviewId, { status: 'ignored' }) };
  if (action !== 'link') throw new Error('Ação inválida (use link ou ignore)');
  const player = repos.players.get(playerId);
  if (!player || player.sport !== rev.sport) throw new Error('Jogador inválido para esta revisão');
  const source = repos.catalog.getDataSource(rev.source_id);
  let out;
  db.transaction(() => {
    const ctx = { source: { id: source.id, name: source.name, kind: rev.options.source_kind ?? source.kind }, gameVersion: rev.options.gameVersion,
      evidence: rev.options.evidence, fileSha256: rev.options.fileSha256, preset: rev.options.preset, importedAt: nowIso(), method: 'review' };
    out = upsertImportedCard(repos, rev.sport, rev.row, player.id, ctx, rev.options.seasonId);
    repos.cards.closeReview(reviewId, { status: 'linked', player_id: player.id, card_id: out.card.id });
  });
  return { review: repos.cards.getReview(reviewId), card: out.card };
}

/**
 * Cadastro manual de UMA carta (sem planilha). Mesmas regras da importação:
 * "official" só com URL de evidência oficial; sem ela a carta é "user".
 */
export function createManualCard(db, repos, input) {
  const { sport } = input;
  const source = input.source ?? { id: 'user_cadastro_manual', name: 'Cadastro manual', license: 'digitado pelo usuário', ds_kind: 'user' };
  const row = {
    player_id: input.player_id, overall: input.overall, position: input.position, alt_positions: input.alt_positions ?? [],
    rarity: input.rarity ?? null, series: input.series ?? null, badges: input.badges ?? [], attrs: input.attributes ?? {},
    height_cm: input.height_cm, weight_kg: input.weight_kg, wingspan_cm: input.wingspan_cm,
    evidence_url: input.evidence?.url ?? null, evidence_note: input.evidence?.note ?? null,
    game_version: input.game_version ?? null, record_id: input.record_id ?? null, source_updated_at: input.source_updated_at ?? null,
  };
  if (!row.player_id) throw new Error('Informe o jogador (player_id)');
  const res = importCards(db, repos, JSON.stringify([row]), {
    sport, source: { ...source, kind: input.kind ?? source.kind }, evidence: input.evidence, format: 'json', trigger: 'manual',
    method: 'manual',
  });
  const card = repos.cards.search(sport, { playerId: row.player_id, kind: 'imported', limit: 1 }).cards
    .find((c) => c.source_id === source.id) ?? null;
  return { ...res, card };
}

/**
 * Rótulo de origem exibido na carta e na API. Dado estimado nunca aparece como oficial.
 * @returns {{kind: string, label: string, source: string|null, evidence_url: string|null, note: string|null}}
 */
export function describeOrigin(card, source = null) {
  const ev = card.evidence ?? {};
  const name = source?.name ?? card.source_id ?? null;
  const base = { kind: card.origin, source: name, game_version: card.game_version ?? null, evidence_url: ev.url ?? null,
    source_updated_at: card.source_updated_at ?? null, imported_at: card.imported_at ?? null, note: null };
  if (card.origin === 'official') return { ...base, label: `Oficial${card.sport === 'basketball' ? ' 2K' : ''} (${name})`, evidence_url: ev.official_url };
  // fase 2a: carta criada a partir da arte que o usuário importou (overall e categoria da carta; atributos estimados)
  if (card.origin === 'community' && card.kind === 'imported' && !name) {
    return { ...base, label: 'Carta importada por você', source: null,
      note: 'Overall, categoria e posição vêm da carta que você importou. Os atributos são estimados a partir da carta base do jogador: não são os da carta original.' };
  }
  if (card.origin === 'community') return { ...base, label: `Comunidade: ${name}` };
  if (card.origin === 'user') {
    return { ...base, label: `Digitado pelo usuário: ${name}`, note: card.requested_origin === 'official' ? ev.downgrade_reason ?? 'Pedido como oficial, sem evidência oficial.' : null };
  }
  const what = card.kind === 'promotion' ? 'promoção' : card.kind === 'evolution' ? 'evolução' : null;
  return {
    ...base,
    label: what ? `Modelo KJH (${what})` : 'Estimado pelo modelo KJH',
    note: what && ev.based_on_origin && ev.based_on_origin !== 'project'
      ? `Valores alterados pelo jogo a partir de uma carta "${ev.based_on_origin}"; não são mais os valores da fonte.`
      : 'Não é rating oficial: estimado a partir de liga, notoriedade, idade, posição e físico.',
  };
}
