// Posições dos jogadores a partir das cartas baixadas pela extensão "Baixar Cartas" (uso local).
//
// A extensão salva <Downloads>/2kdb-cartas/<jogo>/cartas.json com a posição de cada carta
// ("PG/SG" no 2kdb; "LE" + outras posições no fut.gg). Aqui cada carta é ligada a um jogador do
// banco pelo NOME (mesma regra das artes: sem ligação segura, fica de fora; nada é chutado) e a
// posição do jogador passa a ser a das cartas dele:
// - vale o jogo mais novo que tiver carta dele (NBA 2K27 antes do 2K26);
// - entre as cartas desse jogo, a posição principal mais comum (empate: a carta de menor overall,
//   que é a mais próxima da carta base); as outras posições vêm depois, das mais comuns às menos.
// O resultado fica em player_card_positions e é aplicado em players. Como a atualização automática
// dos elencos reescreve players, applyCardPositions roda de novo antes de gerar as cartas base.

import fs from 'node:fs';
import path from 'node:path';
import { aliasesOf, matchPlayer, normalizeText, playerIndex, sportOfGameFolder } from './cardart.js';

const BASKETBALL = new Set(['PG', 'SG', 'SF', 'PF', 'C']);
// fut.gg (posições do EA FC em português) → posições do modelo KJH
const FOOTBALL = {
  GOL: 'GOL', LD: 'LD', LE: 'LE', ADD: 'LD', ADE: 'LE', ZAG: 'ZAG', ZAD: 'ZAG', ZAE: 'ZAG', LIB: 'ZAG',
  VOL: 'VOL', VOD: 'VOL', VOE: 'VOL', MC: 'MC', MCD: 'MC', MCE: 'MC', MEI: 'MEI', MAD: 'MEI', MAE: 'MEI',
  MD: 'MD', ME: 'ME', PD: 'PD', PE: 'PE', SA: 'SA', SAD: 'SA', SAE: 'SA', ATA: 'ATA', ATD: 'ATA', ATE: 'ATA',
};

/** Posições de uma carta (a primeira é a principal), já nos códigos do jogo. */
export function positionsOfCard(sport, stats) {
  if (!stats) return [];
  const out = [];
  const add = (p) => { if (p && !out.includes(p)) out.push(p); };
  if (sport === 'basketball') {
    for (const p of String(stats['posição'] ?? '').toUpperCase().split(/[\s/,|-]+/)) if (BASKETBALL.has(p)) add(p);
  } else if (sport === 'football') {
    for (const p of [stats['posição'], ...String(stats['outras posições'] ?? '').split(/[\s/,|]+/)]) add(FOOTBALL[String(p ?? '').toUpperCase()]);
  }
  return out;
}

/** Ano do jogo pelo nome da pasta ("NBA 2K27" → 27, "FC 26" → 26). */
const yearOf = (name) => Number((String(name).match(/(\d{2})\s*$/) || [])[1] || 0);

/** Lê os cartas.json das pastas de jogo da extensão. */
export function readCardLists(downloadsDir) {
  const out = [];
  if (!downloadsDir || !fs.existsSync(downloadsDir) || !fs.statSync(downloadsDir).isDirectory()) return out;
  for (const e of fs.readdirSync(downloadsDir, { withFileTypes: true })) {
    if (!e.isDirectory()) continue;
    const sport = sportOfGameFolder(e.name);
    const file = path.join(downloadsDir, e.name, 'cartas.json');
    if (!sport || !fs.existsSync(file)) continue;
    const st = fs.statSync(file);
    out.push({ sport, edition: e.name, year: yearOf(e.name), file, sig: `${e.name}|${st.size}|${Math.round(st.mtimeMs)}` });
  }
  return out;
}

/** Calcula a posição de cada jogador a partir das cartas. Retorna Map(player_id → linha). */
export function computeCardPositions(db, lists, { sport }) {
  const index = playerIndex(db, sport);
  const alias = aliasesOf(sport);
  const byPlayer = new Map(); // player_id → Map(year → { edition, cards: [{ positions, overall }] })
  // O fut.gg mostra muitos jogadores só pelo sobrenome ("Mbappé"). Nesses casos liga pela
  // data de nascimento da carta + o nome: só se exatamente um jogador bater nos dois.
  const byBirth = new Map();
  for (const r of db.all('SELECT id, display_name, full_name, birth_date FROM players WHERE sport = ? AND birth_date IS NOT NULL', [sport])) {
    const date = String(r.birth_date).slice(0, 10);
    const words = new Set([r.display_name, r.full_name].filter(Boolean)
      .flatMap((n) => [normalizeText(n), normalizeText(n, { camel: false })]).flatMap((x) => x.split(' ')));
    (byBirth.get(date) ?? byBirth.set(date, []).get(date)).push({ id: r.id, words });
  }
  const byBirthAndName = (date, name) => {
    const want = normalizeText(name, { camel: false }).split(' ').filter(Boolean);
    if (!date || !want.length) return null;
    const hits = (byBirth.get(String(date).slice(0, 10)) ?? []).filter((p) => want.every((w) => p.words.has(w)));
    return hits.length === 1 ? hits[0].id : null;
  };
  const report = { cartas: 0, ligadas: 0, nao_ligadas: 0, ambiguas: 0, sem_posicao: 0 };
  for (const l of lists.filter((x) => x.sport === sport)) {
    let data;
    try { data = JSON.parse(fs.readFileSync(l.file, 'utf8').replace(/^\uFEFF/, '')); } catch { continue; }
    for (const c of data.cartas ?? []) {
      report.cartas++;
      if (c.repetida) continue;
      const positions = positionsOfCard(sport, c.stats);
      if (!positions.length || !c.nome) { report.sem_posicao++; continue; }
      const target = alias.get(normalizeText(c.nome));
      const texts = [target ?? c.nome, c.stats?.['nome completo'], c.stats?.apelido].filter(Boolean)
        .flatMap((t) => [normalizeText(t), normalizeText(t, { camel: false })]);
      const m = matchPlayer(index, [...new Set(texts)].join(' | '));
      let playerId = m.status === 'ok' ? m.player_id : null;
      if (!playerId) playerId = byBirthAndName(c.stats?.nascimento, c.stats?.['nome completo'] || c.nome)
        ?? (c.stats?.['nome completo'] ? byBirthAndName(c.stats?.nascimento, c.nome) : null);
      if (!playerId) { if (m.status === 'ambiguo') report.ambiguas++; else report.nao_ligadas++; continue; }
      report.ligadas++;
      const years = byPlayer.get(playerId) ?? byPlayer.set(playerId, new Map()).get(playerId);
      const y = years.get(l.year) ?? years.set(l.year, { edition: l.edition, cards: [] }).get(l.year);
      y.cards.push({ positions, overall: Number(c.overall) || 99 });
    }
  }
  const result = new Map();
  for (const [playerId, years] of byPlayer) {
    const newest = Math.max(...years.keys());
    const { edition, cards } = years.get(newest);
    const votes = new Map(), lowest = new Map(), all = new Map();
    for (const c of cards) {
      const p = c.positions[0];
      votes.set(p, (votes.get(p) ?? 0) + 1);
      lowest.set(p, Math.min(lowest.get(p) ?? 999, c.overall));
      for (const q of c.positions) all.set(q, (all.get(q) ?? 0) + 1);
    }
    const primary = [...votes.keys()].sort((a, b) => votes.get(b) - votes.get(a) || lowest.get(a) - lowest.get(b))[0];
    const positions = [primary, ...[...all.keys()].filter((p) => p !== primary).sort((a, b) => all.get(b) - all.get(a))];
    result.set(playerId, { player_id: playerId, sport, primary_position: primary, positions, edition, cards_count: cards.length });
  }
  return { result, report };
}

/**
 * Aplica as posições das cartas em players (só onde mudou). Chamada antes de gerar as cartas base,
 * porque a atualização dos elencos reescreve a posição. Retorna quantos jogadores mudaram.
 */
export function applyCardPositions(db, sport = null) {
  const rows = db.all(
    `SELECT c.player_id, c.primary_position, c.positions_json, p.primary_position AS cur_primary, p.positions_json AS cur_positions
       FROM player_card_positions c JOIN players p ON p.id = c.player_id
      WHERE (? IS NULL OR c.sport = ?)`, [sport, sport]);
  let changed = 0;
  for (const r of rows) {
    if (r.cur_primary === r.primary_position && r.cur_positions === r.positions_json) continue;
    db.run(`UPDATE players SET primary_position = ?, positions_json = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?`,
      [r.primary_position, r.positions_json, r.player_id]);
    changed++;
  }
  return changed;
}

/**
 * Lê os cartas.json da pasta da extensão e atualiza as posições. Só refaz a conta quando algum
 * cartas.json mudou ou entrou jogador novo. Retorna [{ sport, jogadores, mudaram, ...relatório }].
 */
export function syncCardPositions(db, { downloadsDir, log = console.log, force = false }) {
  const lists = readCardLists(downloadsDir);
  const out = [];
  for (const sport of ['basketball', 'football']) {
    const mine = lists.filter((l) => l.sport === sport);
    if (!mine.length) continue;
    const players = db.get('SELECT COUNT(*) AS n, COUNT(birth_date) AS b FROM players WHERE sport = ?', [sport]);
    const sig = JSON.stringify([...mine.map((l) => l.sig).sort(), players.n, players.b, 2]);
    const key = `card_positions_${sport}`;
    const row = db.get('SELECT value_json FROM settings WHERE key = ?', [key]);
    if (!force && row && JSON.parse(row.value_json) === sig) continue;
    const { result, report } = computeCardPositions(db, mine, { sport });
    db.transaction(() => {
      for (const r of result.values()) {
        db.run(`INSERT INTO player_card_positions (player_id, sport, primary_position, positions_json, edition, cards_count, source_label)
                VALUES (?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(player_id) DO UPDATE SET primary_position = excluded.primary_position, positions_json = excluded.positions_json,
                  edition = excluded.edition, cards_count = excluded.cards_count, source_label = excluded.source_label,
                  updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')`,
        [r.player_id, sport, r.primary_position, JSON.stringify(r.positions), r.edition, r.cards_count, `extensão Baixar Cartas (${r.edition})`]);
      }
      db.run(`INSERT INTO settings (key, value_json) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json`, [key, JSON.stringify(sig)]);
    });
    const mudaram = applyCardPositions(db, sport);
    log(`[posições] ${sport}: ${result.size} jogadores com posição das cartas (${mudaram} mudaram); ` +
      `${report.ligadas} cartas ligadas, ${report.nao_ligadas} sem jogador no jogo, ${report.ambiguas} ambíguas`);
    out.push({ sport, jogadores: result.size, mudaram, ...report });
  }
  return out;
}
