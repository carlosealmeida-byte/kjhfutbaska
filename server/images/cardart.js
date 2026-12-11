// Importação de artes de carta de uma pasta do computador do usuário (uso local).
//
// O usuário aponta uma pasta (ex.: "C:\...\2kdb-cartas\NBA 2K27") com imagens de cartas.
// Cada arquivo é ligado a um jogador do banco pelo NOME do arquivo (e das subpastas) ou por um
// mapa CSV "arquivo;jogador". Os arquivos são copiados para <dados>/card-art/<esporte>/ —
// pasta ignorada pelo git: nada disso vai para o repositório. Nada é baixado da internet.
//
// A arte é marcada com a origem informada pelo usuário; NÃO é dado oficial e não muda a carta
// (overall, atributos e raridade continuam os da carta). Sem ligação segura, o arquivo fica no
// relatório como "não ligado" ou "ambíguo" — nada é chutado.

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

export const ART_EXT = new Set(['.png', '.jpg', '.jpeg', '.webp']);
const IGNORE_WORDS = new Set(['nba', '2k', '2k23', '2k24', '2k25', '2k26', '2k27', '2kdb', 'myteam', 'card', 'carta', 'cards', 'cartas', 'png', 'jpg', 'jpeg', 'webp', 'copy', 'copia']);

/** Normaliza texto para comparação: sem acento, minúsculo, camelCase e separadores viram espaço. */
export function normalizeText(s, { camel = true } = {}) {
  const str = String(s ?? '');
  return (camel ? str.replace(/([a-z])([A-Z])/g, '$1 $2') : str)
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/['’`.]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/** Lê o nome do arquivo: texto para busca, overall sugerido (2 dígitos 40–99) e nome-base. */
export function parseArtName(relPath) {
  const parts = relPath.split(/[\\/]/);
  const base = parts.pop().replace(/\.[^.]+$/, '');
  const raw = [...parts, base].join(' ');
  // as duas leituras ("LeBronJames" → "le bron james" e "lebronjames"), para casar "LeBron James" e "lebron_james"
  const split = normalizeText(raw), flat = normalizeText(raw, { camel: false });
  const text = split === flat ? split : `${split} | ${flat}`;
  const nums = [...normalizeText(base).matchAll(/\b(\d{2})\b/g)].map((m) => Number(m[1])).filter((n) => n >= 40 && n <= 99);
  return { base, text, ovr_hint: nums.length ? nums[nums.length - 1] : null };
}

/** Índice de nomes dos jogadores do esporte (nome de exibição e nome completo). */
export function playerIndex(db, sport) {
  const rows = db.all('SELECT id, display_name, full_name FROM players WHERE sport = ?', [sport]);
  const names = [];
  for (const r of rows) {
    const norms = new Set();
    for (const n of [r.display_name, r.full_name].filter(Boolean)) {
      const clean = n.replace(/\s*\([^)]*\)\s*/g, ' ');
      norms.add(normalizeText(clean, { camel: false }));
      norms.add(normalizeText(clean));
    }
    const words = new Set([...norms].flatMap((x) => x.split(' ')));
    for (const norm of norms) if (norm.split(' ').length >= 2 && norm.length >= 5) names.push({ id: r.id, name: r.display_name, norm, words });
  }
  names.sort((a, b) => b.norm.length - a.norm.length);
  return names;
}

/**
 * Liga um texto a um jogador: o nome mais longo contido como palavras inteiras.
 * Dois jogadores diferentes com o mesmo melhor tamanho = ambíguo.
 */
export function matchPlayer(index, text) {
  const hay = ` ${text} `;
  let best = null;
  const tied = new Set();
  for (const p of index) {
    if (best && p.norm.length < best.norm.length) break;
    if (hay.includes(` ${p.norm} `)) {
      if (!best) best = p;
      else if (p.id !== best.id) tied.add(p.id);
    }
  }
  if (!best) return { status: 'nao_ligado' };
  if (tied.size) return { status: 'ambiguo', candidates: [best.id, ...tied] };
  return { status: 'ok', player_id: best.id, name: best.name, norm: best.norm, words: best.words };
}

/** Lê o mapa CSV opcional: "arquivo;jogador" (jogador = id ou nome). Aceita ; , ou tab. */
export function readMap(file) {
  const map = new Map();
  if (!file) return map;
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    if (!line.trim() || line.startsWith('#')) continue;
    const i = line.search(/[;\t]/) >= 0 ? line.search(/[;\t]/) : line.indexOf(',');
    if (i < 0) continue;
    const a = line.slice(0, i).trim().replace(/^"|"$/g, ''), b = line.slice(i + 1).trim().replace(/^"|"$/g, '');
    if (a && b && !/^arquivo$/i.test(a)) map.set(a.replace(/\\/g, '/').toLowerCase(), b);
  }
  return map;
}

function walk(dir, base = dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const abs = path.join(dir, e.name);
    if (e.isDirectory()) walk(abs, base, out);
    else if (ART_EXT.has(path.extname(e.name).toLowerCase())) out.push(path.relative(base, abs));
  }
  return out.sort();
}

async function imageSize(buf) {
  try { const sharp = (await import('sharp')).default; const m = await sharp(buf).metadata(); return { width: m.width ?? null, height: m.height ?? null }; } catch { /* sharp é opcional */ }
  if (buf.length > 24 && buf.toString('ascii', 1, 4) === 'PNG') return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
  return { width: null, height: null };
}

/**
 * Importa a pasta. Retorna o relatório { importadas, repetidas, nao_ligadas, ambiguas, itens }.
 * @param {object} o
 * @param {string} o.dir pasta de origem (do computador do usuário)
 * @param {string} o.artDir destino (<dados>/card-art)
 * @param {string} o.sourceLabel origem informada pelo usuário (ex.: "2KDB (salvo pelo usuário)")
 * @param {string} [o.edition] edição informada (ex.: "NBA 2K27")
 * @param {Map}    [o.map] mapa arquivo → jogador
 * @param {boolean} [o.dryRun] só testa a ligação, sem copiar nem gravar
 */
export async function importCardArt(db, { sport, dir, artDir, sourceLabel, edition = null, map = new Map(), dryRun = false }) {
  if (!sport) throw new Error('Informe o esporte');
  if (!dir || !fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) throw new Error(`Pasta não encontrada: ${dir}`);
  if (!sourceLabel) throw new Error('Informe a origem das imagens (--source)');
  const index = playerIndex(db, sport);
  const byId = new Map(db.all('SELECT id, display_name FROM players WHERE sport = ?', [sport]).map((r) => [r.id, r.display_name]));
  const report = { sport, dir, edition, source_label: sourceLabel, dry_run: dryRun, importadas: 0, repetidas: 0, nao_ligadas: 0, ambiguas: 0, itens: [] };
  const destDir = path.join(artDir, sport);
  if (!dryRun) fs.mkdirSync(destDir, { recursive: true });

  for (const rel of walk(dir)) {
    const info = parseArtName(rel);
    const relKey = rel.replace(/\\/g, '/').toLowerCase();
    let m;
    let method = 'nome';
    const mapped = map.get(relKey) ?? map.get(path.posix.basename(relKey));
    if (mapped) {
      method = 'mapa';
      m = byId.has(mapped) ? { status: 'ok', player_id: mapped, name: byId.get(mapped) } : matchPlayer(index, normalizeText(mapped));
    } else m = matchPlayer(index, info.text);
    const item = { arquivo: rel, status: m.status, jogador: m.name ?? null, player_id: m.player_id ?? null, ovr_hint: info.ovr_hint, metodo: method };
    if (m.status === 'ambiguo') { item.candidatos = m.candidates.map((id) => `${id} (${byId.get(id)})`); report.ambiguas++; report.itens.push(item); continue; }
    if (m.status !== 'ok') { report.nao_ligadas++; report.itens.push(item); continue; }

    const buf = fs.readFileSync(path.join(dir, rel));
    const sha = crypto.createHash('sha256').update(buf).digest('hex');
    if (db.get('SELECT id FROM card_art WHERE sport = ? AND sha256 = ?', [sport, sha])) { item.status = 'repetida'; report.repetidas++; report.itens.push(item); continue; }
    const ext = path.extname(rel).toLowerCase().replace('.jpeg', '.jpg');
    const local = path.posix.join(sport, `${sha.slice(0, 16)}${ext}`);
    // rótulo = o que sobra do nome do arquivo (ex.: "galaxy opal"), sem o nome do jogador e sem números
    const label = [...new Set(normalizeText(rel.replace(/\.[^.]+$/, '').replace(/[\\/]/g, ' ')).split(' ')
      .filter((w) => w && !/^\d+$/.test(w) && !IGNORE_WORDS.has(w) && !m.words?.has(w)))].join(' ') || null;
    if (!dryRun) {
      fs.writeFileSync(path.join(artDir, local), buf);
      const { width, height } = await imageSize(buf);
      db.run(`INSERT INTO card_art (sport, player_id, local_path, original_name, sha256, width, height, ovr_hint, label, edition, source_label, match_method)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [sport, m.player_id, local, rel, sha, width, height, info.ovr_hint, label, edition, sourceLabel, method]);
    }
    item.status = dryRun ? 'ligada (teste)' : 'importada';
    report.importadas++;
    report.itens.push(item);
  }
  return report;
}

/** Artes de um jogador, mais recente primeiro. */
export function artsOf(db, playerId) {
  return db.all('SELECT * FROM card_art WHERE player_id = ? ORDER BY id DESC', [playerId]);
}

/** Escolhe a arte para uma carta: a com overall sugerido igual ao da carta; senão a mais recente. */
export function pickArt(arts, overall) {
  if (!arts?.length) return null;
  return arts.find((a) => a.ovr_hint != null && a.ovr_hint === overall) ?? arts[0];
}

/** Remove artes importadas (todas do esporte ou uma só), apagando também as cópias locais. */
export function removeCardArt(db, { artDir, sport = null, id = null }) {
  const rows = id != null ? db.all('SELECT * FROM card_art WHERE id = ?', [id]) : db.all('SELECT * FROM card_art WHERE sport = ?', [sport]);
  for (const r of rows) {
    const abs = path.resolve(artDir, r.local_path);
    if (abs.startsWith(path.resolve(artDir) + path.sep) && fs.existsSync(abs)) fs.unlinkSync(abs);
    db.run('DELETE FROM card_art WHERE id = ?', [r.id]);
  }
  return rows.length;
}
