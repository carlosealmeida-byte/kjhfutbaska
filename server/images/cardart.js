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
import { openZip } from '../lib/zip.js';

const ALIASES = JSON.parse(fs.readFileSync(new URL('../catalog/card-art-aliases.json', import.meta.url), 'utf8'));
/** Apelidos conferidos (mesma pessoa, grafia diferente) do esporte: Map(nome normalizado → nome no KJH). */
export function aliasesOf(sport, extra = {}) {
  return new Map(Object.entries({ ...(ALIASES[sport] ?? {}), ...extra }).map(([k, v]) => [normalizeText(k), v]));
}

/**
 * Regra do usuário: com artes importadas suficientes num esporte, pacotes, Draft, times da IA e
 * Fatal usam SÓ jogadores que têm arte (evita cartas geradas que não existem no jogo de origem,
 * ex.: um Pixel de quem nunca teve essa carta). Abaixo do mínimo a regra fica desligada para o
 * jogo não quebrar (não dá para montar times com poucos jogadores).
 * Devolve um trecho SQL "AND <coluna> IN (...)" ou '' quando a regra não vale.
 */
export const ART_ONLY_MIN_PLAYERS = 30;
// No modo 'sempre', o esporte só fecha abaixo deste número de jogadores com foto: o suficiente para um
// baralho do Fatal (7) e um quinteto. Acima dele, só os jogadores com foto aparecem, sejam quantos forem
// (pedido do usuário em 18/12/2026: "somente os jogadores que tiver foto no minhas cartas").
export const ART_ONLY_MIN_TO_PLAY = 8;
const SPORT_RE = /^[a-z]+$/;
export const ART_OVR_TOLERANCE = 2;
/**
 * "Só cartas com foto" (Etapa 6, parte 34): 'sempre' esconde as cartas sem foto do usuário e fecha o
 * esporte que ainda não tem ART_ONLY_MIN_PLAYERS jogadores com foto; 'auto' (o de antes) só filtra a
 * partir desse mínimo e, abaixo dele, mostra todas. Nada é apagado: com a foto, a carta volta.
 * O jogo grava 'sempre' na primeira abertura; bancos sem a escolha (testes) ficam em 'auto'.
 */
export function artOnlyMode(db) {
  const v = db.get("SELECT value_json FROM settings WHERE key = 'art_only_mode'")?.value_json;
  try { return JSON.parse(v) === 'sempre' ? 'sempre' : 'auto'; } catch { return 'auto'; }
}
export function setArtOnlyMode(db, mode) {
  if (!['sempre', 'auto'].includes(mode)) throw Object.assign(new Error('Modo inválido: sempre ou auto'), { status: 400 });
  db.run(`INSERT INTO settings (key, value_json) VALUES ('art_only_mode', ?) ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json`, [JSON.stringify(mode)]);
  return mode;
}
export function artOnlyClause(db, sport, player = 'player_id', overall = 'overall') {
  if (!SPORT_RE.test(sport)) return '';
  const n = db.get('SELECT COUNT(DISTINCT player_id) AS n FROM card_art WHERE sport = ?', [sport])?.n ?? 0;
  if (n < ART_ONLY_MIN_PLAYERS && artOnlyMode(db) !== 'sempre') return '';
  // só o jogador com arte e, se a arte diz o overall (nome do arquivo / cartas.csv da extensão),
  // só a versão da carta com esse overall: nada de versões inventadas em outros tiers
  // Fase 2a: arte ligada a uma carta própria (card_art.card_id) mostra só essa carta; o jogador que tem
  // alguma arte ligada não aparece mais com a carta estimada.
  const idCol = player.replace(/player_id$/, 'id');
  return ` AND (EXISTS (SELECT 1 FROM card_art lk WHERE lk.card_id = ${idCol})
    OR (${player} IN (SELECT player_id FROM card_art WHERE sport = '${sport}')
      AND NOT EXISTS (SELECT 1 FROM card_art l2 WHERE l2.player_id = ${player} AND l2.card_id IS NOT NULL)
      AND (NOT EXISTS (SELECT 1 FROM card_art ah WHERE ah.sport = '${sport}' AND ah.player_id = ${player} AND ah.ovr_hint IS NOT NULL)
        OR EXISTS (SELECT 1 FROM card_art ah WHERE ah.sport = '${sport}' AND ah.player_id = ${player} AND ABS(ah.ovr_hint - ${overall}) <= ${ART_OVR_TOLERANCE}))))`;
}
export function artOnlyStatus(db, sport) {
  const n = db.get('SELECT COUNT(DISTINCT player_id) AS n FROM card_art WHERE sport = ?', [sport])?.n ?? 0;
  const mode = artOnlyMode(db);
  return { players_with_art: n, min: mode === 'sempre' ? ART_ONLY_MIN_TO_PLAY : ART_ONLY_MIN_PLAYERS, mode, active: n >= ART_ONLY_MIN_PLAYERS || mode === 'sempre',
    closed: mode === 'sempre' && n < ART_ONLY_MIN_TO_PLAY };
}

export const ART_EXT = new Set(['.png', '.jpg', '.jpeg', '.webp']);
// Posições impressas nas cartas (2K, FC em inglês ou português) → códigos do jogo.
const FB_POS = { GK: 'GOL', GOL: 'GOL', CB: 'ZAG', ZAG: 'ZAG', RB: 'LD', RWB: 'LD', LD: 'LD', LB: 'LE', LWB: 'LE', LE: 'LE', CDM: 'VOL', VOL: 'VOL',
  CM: 'MC', MC: 'MC', CAM: 'MEI', MEI: 'MEI', RM: 'MD', MD: 'MD', LM: 'ME', ME: 'ME', RW: 'PD', PD: 'PD', LW: 'PE', PE: 'PE', CF: 'SA', SA: 'SA', ST: 'ATA', ATA: 'ATA' };
const BK_POS = { PG: 'PG', SG: 'SG', SF: 'SF', PF: 'PF', C: 'C' };
/** "SF/PF", "SF, PF", "CAM" → ["SF","PF"] / ["MEI"]; null se nada for reconhecido. */
export function parsePositions(sport, text) {
  if (!text) return null;
  const map = sport === 'basketball' ? BK_POS : FB_POS;
  const out = [];
  for (const t of String(text).toUpperCase().split(/[^A-Z]+/)) if (map[t] && !out.includes(map[t])) out.push(map[t]);
  return out.length ? out : null;
}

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

/** Lê o nome do arquivo: texto para busca, overall sugerido (40 a 100; cartas 100 existem no 2K) e nome-base. */
export function parseArtName(relPath) {
  const parts = relPath.split(/[\\/]/);
  const base = parts.pop().replace(/\.[^.]+$/, '');
  const raw = [...parts, base].join(' ');
  // as duas leituras ("LeBronJames" → "le bron james" e "lebronjames"), para casar "LeBron James" e "lebron_james"
  const split = normalizeText(raw), flat = normalizeText(raw, { camel: false });
  const text = split === flat ? split : `${split} | ${flat}`;
  const nums = [...normalizeText(base).matchAll(/\b(\d{2,3})\b/g)].map((m) => Number(m[1])).filter((n) => n >= 40 && n <= 100);
  // padrões das extensões: "Nome - 100 - 2761632" e "Nome - 78 - Raro - 220383" (futebol): o overall é o
  // número depois do nome (o do fim é o id do site) e o trecho do meio, quando há, é o tipo da carta
  const ext = /^(.+?) - (\d{2,3})(?: - (.+?))? - \d+$/.exec(base);
  const mid = ext ? Number(ext[2]) : null;
  if (mid != null && mid >= 40 && mid <= 100) return { base, text, ovr_hint: mid, name: ext[1].trim(), card_type: ext[3]?.trim() || null };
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
/**
 * Busca por nome único ou sobrenome ("Pedri", "Abada", "Aaronson"): o índice principal só tem nomes de 2+
 * palavras. Um candidato só: liga. Vários: desempata pelo overall da carta do arquivo, escolhendo o
 * jogador cuja carta tem o overall mais perto, só se a diferença for clara (senão fica "ambíguo").
 */
export function surnameMatcher(db, sport) {
  const byKey = new Map();
  const add = (k, row) => { if (!k || k.length < 3) return; if (!byKey.has(k)) byKey.set(k, new Map()); byKey.get(k).set(row.id, row); };
  const ovr = new Map(db.all('SELECT player_id, MAX(overall) AS o FROM cards WHERE sport = ? GROUP BY player_id', [sport]).map((r) => [r.player_id, r.o]));
  for (const r of db.all('SELECT id, display_name, full_name FROM players WHERE sport = ?', [sport])) {
    for (const n of [r.display_name, r.full_name].filter(Boolean)) {
      const norm = normalizeText(n.replace(/\s*\([^)]*\)\s*/g, ' '), { camel: false });
      const words = norm.split(' ').filter(Boolean);
      if (words.length === 1) add(words[0], r);           // nome único (Pedri, Neymar)
      if (words.length >= 2) add(words.at(-1), r);        // sobrenome
      if (words.length >= 3) add(words.slice(-2).join(' '), r); // sobrenome composto (van dijk, de jong)
    }
  }
  return (name, ovrHint) => {
    const key = normalizeText(String(name ?? ''), { camel: false });
    const found = byKey.get(key);
    if (!found?.size) return { status: 'nao_ligado' };
    const list = [...found.values()];
    if (list.length === 1) return { status: 'ok', player_id: list[0].id, name: list[0].display_name, words: new Set(key.split(' ')) };
    if (ovrHint != null) {
      const ranked = list.map((p) => ({ p, d: ovr.has(p.id) ? Math.abs(ovr.get(p.id) - ovrHint) : 99 })).sort((a, b) => a.d - b.d);
      if (ranked[0].d <= 4 && ranked[1].d - ranked[0].d >= 3) return { status: 'ok', player_id: ranked[0].p.id, name: ranked[0].p.display_name, words: new Set(key.split(' ')) };
    }
    return { status: 'ambiguo', candidates: list.slice(0, 8).map((p) => p.id) };
  };
}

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
    else out.push(path.relative(base, abs));
  }
  return out.sort();
}

async function imageSize(buf) {
  try { const sharp = (await import('sharp')).default; const m = await sharp(buf).metadata(); return { width: m.width ?? null, height: m.height ?? null }; } catch { /* sharp é opcional */ }
  if (buf.length > 24 && buf.toString('ascii', 1, 4) === 'PNG') return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
  return { width: null, height: null };
}

/** Entradas da origem: pasta ou arquivo .zip. Cada uma { rel, read() }. */
function sourceEntries(src) {
  if (/\.zip$/i.test(src) && fs.statSync(src).isFile()) {
    return openZip(src).map((z) => ({ rel: z.name, read: () => z.read() })).sort((a, b) => a.rel.localeCompare(b.rel));
  }
  return walk(src).map((rel) => ({ rel, read: () => fs.readFileSync(path.join(src, rel)) }));
}

const fileKey = (rel) => path.posix.basename(rel.replace(/\\/g, '/')).replace(/\.[^.]+$/, '').toLowerCase();

function splitCsvLine(line, sep) {
  const out = [];
  let cur = '', q = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (q) { if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++; } else if (ch === '"') q = false; else cur += ch; }
    else if (ch === '"') q = true;
    else if (ch === sep) { out.push(cur); cur = ''; }
    else cur += ch;
  }
  out.push(cur);
  return out.map((x) => x.trim());
}

/**
 * Lista de cartas que acompanha a pasta (ex.: cartas.csv com "id;nome;overall;carta;arquivo").
 * Retorna Map(nome-do-arquivo-sem-extensão → { nome, overall, carta }). Só colunas conhecidas.
 */
export function readCardList(text) {
  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/).filter((l) => l.trim());
  if (!lines.length) return new Map();
  const sep = lines[0].includes(';') ? ';' : lines[0].includes('\t') ? '\t' : ',';
  const head = splitCsvLine(lines[0], sep).map((h) => normalizeText(h));
  const col = (...names) => head.findIndex((h) => names.includes(h));
  const iFile = col('arquivo', 'file', 'filename'), iName = col('nome', 'name', 'jogador', 'player');
  const iOvr = col('overall', 'ovr'), iCard = col('carta', 'card', 'versao', 'serie');
  const iDup = col('repetida', 'duplicate');
  const iPos = col('posicao', 'posicoes', 'position', 'positions', 'pos');
  const out = new Map();
  if (iFile < 0) return out;
  for (const l of lines.slice(1)) {
    const c = splitCsvLine(l, sep);
    if (!c[iFile]) continue;
    // linha de carta repetida (imagem igual à de outra carta): aponta para o arquivo da outra; não muda nada
    if (iDup >= 0 && /^(sim|s|yes|y|1|true)$/i.test(c[iDup] || '')) continue;
    const ovr = iOvr >= 0 ? Number(c[iOvr]) : NaN;
    out.set(fileKey(c[iFile]), { nome: iName >= 0 ? c[iName] || null : null, overall: Number.isInteger(ovr) && ovr >= 40 && ovr <= 100 ? ovr : null, carta: iCard >= 0 ? c[iCard] || null : null,
      posicao: iPos >= 0 ? c[iPos] || null : null });
  }
  return out;
}

/**
 * Importa uma pasta ou um .zip. Retorna o relatório { importadas, repetidas, nao_ligadas, ambiguas, itens }.
 * Se houver um .csv com a coluna "arquivo" (ex.: cartas.csv), ele dá o nome, o overall e o nome da carta.
 * @param {object} o
 * @param {string} o.dir pasta ou arquivo .zip de origem (do computador do usuário)
 * @param {string} o.artDir destino (<dados>/card-art)
 * @param {string} o.sourceLabel origem informada pelo usuário (ex.: "2KDB (salvo pelo usuário)")
 * @param {string} [o.edition] edição informada (ex.: "NBA 2K27")
 * @param {Map}    [o.map] mapa arquivo → jogador
 * @param {boolean} [o.dryRun] só testa a ligação, sem copiar nem gravar
 */
export async function importCardArt(db, { sport, dir, artDir, sourceLabel, edition = null, map = new Map(), dryRun = false }) {
  if (!sport) throw new Error('Informe o esporte');
  if (!dir || !fs.existsSync(dir)) throw new Error(`Pasta não encontrada: ${dir}`);
  if (!fs.statSync(dir).isDirectory() && !/\.zip$/i.test(dir)) throw new Error(`Informe uma pasta ou um arquivo .zip: ${dir}`);
  if (!sourceLabel) throw new Error('Informe a origem das imagens (--source)');
  const index = playerIndex(db, sport);
  const byId = new Map(db.all('SELECT id, display_name FROM players WHERE sport = ?', [sport]).map((r) => [r.id, r.display_name]));
  const bySurname = surnameMatcher(db, sport);
  const report = { sport, dir, edition, source_label: sourceLabel, dry_run: dryRun, importadas: 0, repetidas: 0, nao_ligadas: 0, ambiguas: 0, lista: 0, itens: [] };
  const destDir = path.join(artDir, sport);
  if (!dryRun) fs.mkdirSync(destDir, { recursive: true });

  const alias = aliasesOf(sport);
  // ligações manuais da tela Artes valem como mapa (o mapa passado na chamada tem prioridade)
  map = new Map([...db.all('SELECT file_key, player_id FROM card_art_links WHERE sport = ?', [sport]).map((l) => [l.file_key, l.player_id]), ...map]);
  const entries = sourceEntries(dir);
  const list = new Map();
  for (const e of entries.filter((x) => /\.csv$/i.test(x.rel))) for (const [k, v] of readCardList(e.read().toString('utf8'))) list.set(k, v);
  report.lista = list.size;

  for (const { rel, read } of entries) {
    if (!ART_EXT.has(path.extname(rel).toLowerCase())) continue;
    const info = parseArtName(rel);
    const meta = list.get(fileKey(rel));
    if (meta?.overall != null) info.ovr_hint = meta.overall;
    const relKey = rel.replace(/\\/g, '/').toLowerCase();
    let m;
    let method = 'nome';
    const mapped = map.get(relKey) ?? map.get(path.posix.basename(relKey));
    if (mapped) {
      method = 'mapa';
      m = byId.has(mapped) ? { status: 'ok', player_id: mapped, name: byId.get(mapped) } : matchPlayer(index, normalizeText(mapped));
    } else {
      // nome do jogador: o da lista (cartas.csv) ou o do arquivo no padrão "Nome - 95 - 123"
      const name = meta?.nome ?? info.name ?? null;
      const target = name ? alias.get(normalizeText(name)) : null;
      if (target) { method = 'mapa'; m = matchPlayer(index, normalizeText(target, { camel: false })); }
      else if (name) {
        const n = normalizeText(name), f = normalizeText(name, { camel: false });
        m = matchPlayer(index, n === f ? n : `${n} | ${f}`);
        // nomes de uma palavra só ("Pedri", "Abada") ou que não casaram inteiros: sobrenome/nome único,
        // desempatado pelo overall da carta
        if (m.status !== 'ok') { const s1 = bySurname(name, info.ovr_hint); if (s1.status === 'ok' || (s1.status === 'ambiguo' && m.status !== 'ambiguo')) { m = s1; method = 'sobrenome'; } }
      } else m = matchPlayer(index, info.text);
    }
    const item = { arquivo: rel, status: m.status, jogador: m.name ?? null, player_id: m.player_id ?? null, ovr_hint: info.ovr_hint, metodo: method };
    if (m.status === 'ambiguo') { item.candidatos = m.candidates.map((id) => `${id} (${byId.get(id)})`); report.ambiguas++; report.itens.push(item); continue; }
    if (m.status !== 'ok') { report.nao_ligadas++; report.itens.push(item); continue; }

    const buf = read();
    const sha = crypto.createHash('sha256').update(buf).digest('hex');
    const positions = parsePositions(sport, meta?.posicao);
    const old = db.get('SELECT id, positions, ovr_hint, label FROM card_art WHERE sport = ? AND sha256 = ?', [sport, sha]);
    if (old) {
      // a mesma imagem de novo, agora com o overall (ex.: carta 100, que antes não era lido): completa, e a
      // carta própria dessa arte é criada na próxima sincronização (a carta normal deixa de usar esta arte)
      if (old.ovr_hint == null && info.ovr_hint != null && !dryRun) {
        db.run('UPDATE card_art SET ovr_hint = ?, label = COALESCE(label, ?) WHERE id = ?', [info.ovr_hint, meta?.carta ?? null, old.id]);
        report.overall_completado = (report.overall_completado ?? 0) + 1;
      }
      // a mesma imagem de novo: só completa a posição da carta, se a lista nova trouxer
      if (positions && !dryRun && old.positions !== JSON.stringify(positions)) { db.run('UPDATE card_art SET positions = ? WHERE id = ?', [JSON.stringify(positions), old.id]); report.posicoes = (report.posicoes ?? 0) + 1; }
      item.status = 'repetida'; report.repetidas++; report.itens.push(item); continue;
    }
    const ext = path.extname(rel).toLowerCase().replace('.jpeg', '.jpg');
    const local = path.posix.join(sport, `${sha.slice(0, 16)}${ext}`);
    // rótulo = nome da carta na lista; senão, o que sobra do nome do arquivo (ex.: "galaxy opal")
    const label = meta?.carta ?? info.card_type ?? ([...new Set(normalizeText(rel.replace(/\.[^.]+$/, '').replace(/[\\/]/g, ' ')).split(' ')
      .filter((w) => w && !/^\d+$/.test(w) && !IGNORE_WORDS.has(w) && !m.words?.has(w)))].join(' ') || null);
    if (!dryRun) {
      fs.writeFileSync(path.join(artDir, local), buf);
      const { width, height } = await imageSize(buf);
      db.run(`INSERT INTO card_art (sport, player_id, local_path, original_name, sha256, width, height, ovr_hint, label, edition, source_label, match_method, positions)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [sport, m.player_id, local, rel, sha, width, height, info.ovr_hint, label, edition, sourceLabel, method, positions ? JSON.stringify(positions) : null]);
    }
    item.status = dryRun ? 'ligada (teste)' : 'importada';
    report.importadas++;
    report.itens.push(item);
  }
  return report;
}

const INBOX_SPORT = { basquete: 'basketball', basketball: 'basketball', nba: 'basketball', futebol: 'football', football: 'football', fc: 'football' };

/**
 * Esporte pelo nome da pasta de jogo criada pela extensão "Baixar Cartas" (ferramentas/extensao-cartas):
 * "NBA 2K27" → basquete; "FC 27" (futbin) → futebol. Outras pastas: null (ficam de fora).
 */
export function sportOfGameFolder(name) {
  const n = normalizeText(name, { camel: false });
  if (/^(nba|2k)\b/.test(n) || /^nba ?2 ?k/.test(n)) return 'basketball';
  if (/^(fc|fifa|fut|ea sports fc)\b/.test(n)) return 'football';
  return INBOX_SPORT[n] ?? null;
}

/**
 * Assinatura de um item: muda quando o .zip muda ou quando entram/saem/mudam arquivos da pasta
 * (a data da pasta nem sempre muda quando um arquivo é trocado).
 */
function itemSignature(sport, name, abs, isDir) {
  if (!isDir) {
    const st = fs.statSync(abs);
    return `${sport}|${name}|${st.size}|${Math.round(st.mtimeMs)}`;
  }
  let n = 0, newest = 0, bytes = 0;
  for (const rel of walk(abs)) {
    const st = fs.statSync(path.join(abs, rel));
    n++; bytes += st.size; newest = Math.max(newest, Math.round(st.mtimeMs));
  }
  return `${sport}|${name}|pasta:${n}:${bytes}|${newest}`;
}

/** Importação em andamento (tela Artes mostra enquanto roda): item atual e quantos faltam. */
const importNow = { running: false, item: null, sport: null, index: 0, total: 0, started_at: null };
export const importProgress = () => ({ ...importNow });

/** Importa cada item { sport, name, abs, isDir } que mudou desde a última vez (lembrado em settings[key]). */
async function importItemsOnce(db, { items, key, artDir, log, sourceLabel }) {
  const row = db.get('SELECT value_json FROM settings WHERE key = ?', [key]);
  const seen = new Set(row ? JSON.parse(row.value_json) : []);
  const done = [];
  const todo = items.filter((it) => !seen.has(itemSignature(it.sport, it.name, it.abs, it.isDir)));
  if (todo.length) Object.assign(importNow, { running: true, total: todo.length, index: 0, started_at: new Date().toISOString() });
  try {
  for (const it of todo) {
    const sig = itemSignature(it.sport, it.name, it.abs, it.isDir);
    Object.assign(importNow, { item: it.name, sport: it.sport, index: importNow.index + 1 });
    const edition = it.name.replace(/\.zip$/i, '');
    log(`[artes] importando ${it.shown}…`);
    const r = await importCardArt(db, { sport: it.sport, dir: it.abs, artDir, sourceLabel: sourceLabel(it), edition });
    log(`[artes] ${it.name}: ${r.importadas} novas, ${r.repetidas} repetidas, ${r.nao_ligadas} sem jogador no jogo, ${r.ambiguas} ambíguas`);
    fs.mkdirSync(artDir, { recursive: true });
    fs.writeFileSync(path.join(artDir, `relatorio-${it.sport}-${edition.replace(/[^\w.-]+/g, '_')}.json`), JSON.stringify(r, null, 2));
    recordImport(db, it.sport, it.name, r, it.abs);
    seen.add(sig);
    done.push({ sport: it.sport, item: it.name, ...r, itens: undefined });
  }
  } finally { if (todo.length) Object.assign(importNow, { running: false, item: null, sport: null }); }
  if (done.length) {
    db.run(`INSERT INTO settings (key, value_json) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json`, [key, JSON.stringify([...seen])]);
  }
  return done;
}

/** Histórico (tela "Artes"): resumo + arquivos pendentes (sem jogador / ambíguos), no máximo 500. */
export function recordImport(db, sport, item, r, sourcePath = null) {
  const pending = (r.itens ?? []).filter((x) => x.status !== 'importada' && x.status !== 'repetida').slice(0, 500);
  db.run(`INSERT INTO card_art_imports (sport, item, source_label, importadas, repetidas, nao_ligadas, ambiguas, pending_json, source_path)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`, [sport, item, r.source_label ?? null, r.importadas, r.repetidas, r.nao_ligadas, r.ambiguas, JSON.stringify(pending), sourcePath]);
}

/** Busca de jogadores do esporte para ligar um arquivo pendente (tela Artes). */
export function searchPlayers(db, sport, q) {
  if (!q || q.length < 2) return [];
  return db.all(`SELECT id, display_name FROM players WHERE sport = ? AND (display_name LIKE ? OR full_name LIKE ?)
                 ORDER BY display_name LIMIT 8`, [sport, `%${q}%`, `%${q}%`]);
}

/**
 * Liga à mão um arquivo pendente de uma importação a um jogador: grava a ligação (vale nas próximas
 * importações) e importa de novo a origem, se ela ainda existir. Arquivos já importados são pulados (sha256).
 */
export async function linkPending(db, { artDir, importId, arquivo, playerId }) {
  const imp = db.get('SELECT * FROM card_art_imports WHERE id = ?', [importId]);
  if (!imp) throw Object.assign(new Error('Importação não encontrada'), { status: 404 });
  const pending = JSON.parse(imp.pending_json);
  if (!pending.some((p) => p.arquivo === arquivo)) throw Object.assign(new Error('Arquivo não está pendente nessa importação'), { status: 409 });
  const player = db.get('SELECT id, display_name FROM players WHERE id = ? AND sport = ?', [playerId, imp.sport]);
  if (!player) throw Object.assign(new Error('Jogador não encontrado neste esporte'), { status: 404 });
  const key = arquivo.replace(/\\/g, '/').toLowerCase();
  db.run(`INSERT INTO card_art_links (sport, file_key, player_id) VALUES (?, ?, ?)
          ON CONFLICT(sport, file_key) DO UPDATE SET player_id = excluded.player_id`, [imp.sport, key, player.id]);
  let imported = false;
  if (imp.source_path && fs.existsSync(imp.source_path)) {
    const r = await importCardArt(db, { sport: imp.sport, dir: imp.source_path, artDir, sourceLabel: imp.source_label ?? 'importação manual',
      edition: imp.item.replace(/\.zip$/i, '') });
    const it = r.itens.find((x) => x.arquivo === arquivo);
    imported = it?.status === 'importada' || it?.status === 'repetida';
  }
  if (imported) {
    db.run('UPDATE card_art_imports SET pending_json = ?, importadas = importadas + 1 WHERE id = ?',
      [JSON.stringify(pending.filter((p) => p.arquivo !== arquivo)), imp.id]);
  }
  return { player: player.display_name, imported, saved_for_next_import: true };
}

/** Dados da tela "Artes": estado da regra, artes (com busca) e histórico de importações. */
export function manageData(db, { sport, q = '', limit = 60, offset = 0 }) {
  const where = ['a.sport = :s'];
  const params = { s: sport, limit, offset };
  if (q) { where.push('(p.display_name LIKE :q OR p.full_name LIKE :q OR a.original_name LIKE :q)'); params.q = `%${q}%`; }
  const arts = db.all(`SELECT a.id, a.player_id, p.display_name AS player_name, a.ovr_hint, a.edition, a.source_label, a.original_name, a.imported_at
    FROM card_art a JOIN players p ON p.id = a.player_id WHERE ${where.join(' AND ')}
    ORDER BY a.imported_at DESC, a.id DESC LIMIT :limit OFFSET :offset`, params);
  const total = db.get(`SELECT COUNT(*) AS n FROM card_art a JOIN players p ON p.id = a.player_id WHERE ${where.join(' AND ')}`, params).n;
  const history = db.all('SELECT * FROM card_art_imports WHERE sport = ? ORDER BY imported_at DESC, id DESC LIMIT 20', [sport])
    .map((h) => ({ ...h, pending: JSON.parse(h.pending_json), pending_json: undefined }));
  return { sport, status: artOnlyStatus(db, sport), total, arts, history, importing: importProgress() };
}

/**
 * Importação automática ao iniciar o servidor: tudo o que estiver em <inbox>/basquete e
 * <inbox>/futebol (arquivos .zip ou pastas) é importado uma vez. Cada item é lembrado pelo
 * nome, tamanho e data; se mudar, é lido de novo (as imagens repetidas são ignoradas pelo SHA-256).
 */
export async function autoImportInbox(db, { inboxDir, artDir, log = console.log }) {
  if (!inboxDir || !fs.existsSync(inboxDir)) return [];
  for (const sub of ['basquete', 'futebol']) fs.mkdirSync(path.join(inboxDir, sub), { recursive: true });
  const items = [];
  for (const d of fs.readdirSync(inboxDir, { withFileTypes: true })) {
    const sport = d.isDirectory() ? INBOX_SPORT[normalizeText(d.name)] : null;
    if (!sport) continue;
    for (const e of fs.readdirSync(path.join(inboxDir, d.name), { withFileTypes: true })) {
      if (!(e.isDirectory() || /\.zip$/i.test(e.name))) continue;
      items.push({ sport, name: e.name, abs: path.join(inboxDir, d.name, e.name), isDir: e.isDirectory(), shown: `${d.name}/${e.name}` });
    }
  }
  return importItemsOnce(db, { items, key: 'card_art_inbox', artDir, log, sourceLabel: (it) => `pasta minhas-cartas (${it.name})` });
}

/**
 * Lê a pasta onde a extensão "Baixar Cartas" salva (padrão: Downloads/2kdb-cartas). Cada subpasta
 * de jogo ("NBA 2K27", "FC 27"…) vira uma importação; pastas de outros nomes ficam de fora.
 * Não move nem apaga nada: só copia as imagens novas para <dados>/card-art.
 */
export async function autoImportDownloads(db, { downloadsDir, artDir, log = console.log }) {
  if (!downloadsDir || !fs.existsSync(downloadsDir) || !fs.statSync(downloadsDir).isDirectory()) return [];
  const items = [];
  for (const e of fs.readdirSync(downloadsDir, { withFileTypes: true })) {
    if (!(e.isDirectory() || /\.zip$/i.test(e.name))) continue;
    const sport = sportOfGameFolder(e.name.replace(/\.zip$/i, ''));
    if (!sport) continue;
    items.push({ sport, name: e.name, abs: path.join(downloadsDir, e.name), isDir: e.isDirectory(), shown: `${path.basename(downloadsDir)}/${e.name}` });
  }
  return importItemsOnce(db, { items, key: 'card_art_downloads', artDir, log, sourceLabel: (it) => `extensão Baixar Cartas (${it.name})` });
}

/** Artes de um jogador, mais recente primeiro. */
export function artsOf(db, playerId) {
  return db.all('SELECT * FROM card_art WHERE player_id = ? ORDER BY id DESC', [playerId]);
}

/**
 * Escolhe a arte para uma carta: a de overall sugerido mais perto do overall da carta
 * (empate: a maior; igual vence sempre). Sem overall sugerido em nenhuma: a mais recente.
 */
/**
 * Arte que uma carta mostra: a escolhida à mão (se for do jogador); senão a ligada a esta carta (fase 2a);
 * senão a escolha automática entre as artes que não pertencem a outra carta.
 */
export function artForCard(arts, card, chosenId = null) {
  if (!arts?.length || !card) return null;
  if (chosenId != null) { const c = arts.find((a) => a.id === chosenId); if (c) return c; }
  const own = arts.find((a) => a.card_id && a.card_id === card.id);
  if (own) return own;
  return pickArt(arts.filter((a) => !a.card_id), card.overall);
}

export function pickArt(arts, overall) {
  if (!arts?.length) return null;
  const withOvr = arts.filter((a) => a.ovr_hint != null);
  if (!withOvr.length || overall == null) return arts[0];
  return withOvr.reduce((best, a) => {
    const d = Math.abs(a.ovr_hint - overall), bd = Math.abs(best.ovr_hint - overall);
    return d < bd || (d === bd && a.ovr_hint > best.ovr_hint) ? a : best;
  });
}

/** Artes do jogador de uma carta, com a escolhida à mão (se houver) e a que a escolha automática daria. */
export function artChoices(db, cardId) {
  const c = db.get('SELECT id, player_id, overall FROM cards WHERE id = ?', [cardId]);
  if (!c) return null;
  const arts = artsOf(db, c.player_id);
  const chosen = db.get('SELECT art_id FROM card_art_choice WHERE card_id = ?', [cardId])?.art_id ?? null;
  return { card_id: c.id, chosen_id: chosen, auto_id: artForCard(arts, c)?.id ?? null,
    arts: arts.map((a) => ({ id: a.id, url: `/api/card-art/${a.id}`, original_name: a.original_name, label: a.label, edition: a.edition, ovr_hint: a.ovr_hint, source_label: a.source_label })) };
}

/** Escolhe à mão a arte de uma carta (artId null volta à escolha automática). A arte tem de ser do mesmo jogador. */
export function chooseArt(db, cardId, artId) {
  const c = db.get('SELECT id, player_id FROM cards WHERE id = ?', [cardId]);
  if (!c) throw Object.assign(new Error('Carta não encontrada'), { status: 404 });
  if (artId == null) { db.run('DELETE FROM card_art_choice WHERE card_id = ?', [cardId]); return artChoices(db, cardId); }
  const a = db.get('SELECT id, player_id FROM card_art WHERE id = ?', [artId]);
  if (!a) throw Object.assign(new Error('Arte não encontrada'), { status: 404 });
  if (a.player_id !== c.player_id) throw Object.assign(new Error('Essa arte é de outro jogador'), { status: 409 });
  db.run(`INSERT INTO card_art_choice (card_id, art_id) VALUES (?, ?)
          ON CONFLICT(card_id) DO UPDATE SET art_id = excluded.art_id, chosen_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')`, [cardId, artId]);
  return artChoices(db, cardId);
}

/**
 * Posição pela carta (Etapa 6, parte 33): devolve (carta) → ["SF","PF"] quando a arte que essa carta
 * mostra (escolhida à mão ou pela automática) traz a posição impressa; senão null (vale a do banco).
 * Guarda o mapa por banco e só relê quando as artes ou as escolhas mudam (conferido a cada 2 s).
 */
const posCache = new WeakMap();
export function cardPositionsByArt(db) {
  let c = posCache.get(db);
  if (!c) posCache.set(db, (c = { at: 0, sig: null, byPlayer: new Map(), choice: new Map() }));
  if (Date.now() - c.at > 2000) {
    c.at = Date.now();
    const has = db.get("SELECT 1 AS ok FROM pragma_table_info('card_art') WHERE name = 'positions'");
    const sig = has ? JSON.stringify([db.get("SELECT COUNT(*) AS n, MAX(id) AS m, COUNT(positions) AS p, SUM(LENGTH(positions)) AS l FROM card_art"),
      db.get('SELECT COUNT(*) AS n, MAX(chosen_at) AS m, SUM(art_id) AS s FROM card_art_choice')]) : 'sem-coluna';
    if (sig !== c.sig) {
      c.sig = sig;
      c.byPlayer = new Map();
      c.choice = new Map();
      if (has) {
        for (const a of db.all(`SELECT id, player_id, ovr_hint, positions, card_id FROM card_art
                                WHERE player_id IN (SELECT player_id FROM card_art WHERE positions IS NOT NULL) ORDER BY id DESC`)) {
          if (!c.byPlayer.has(a.player_id)) c.byPlayer.set(a.player_id, []);
          c.byPlayer.get(a.player_id).push(a);
        }
        for (const r of db.all('SELECT card_id, art_id FROM card_art_choice')) c.choice.set(r.card_id, r.art_id);
      }
    }
  }
  const { byPlayer, choice } = c;
  const fn = (card) => {
    const arts = card && byPlayer.get(card.player_id);
    if (!arts) return null;
    const a = artForCard(arts, card, choice.get(card.id) ?? null);
    return a?.positions ? JSON.parse(a.positions) : null;
  };
  fn.players = () => [...byPlayer.keys()];
  return fn;
}

/**
 * Filtro de posição da tela de cartas (parte 33): para os jogadores com posição impressa na arte,
 * as cartas cuja posição efetiva (a da arte que a carta mostra, ou a do banco) é a pedida.
 * Devolve null quando nenhum jogador tem posição na arte (vale só a coluna do banco).
 */
export function positionFilterByArt(db, sport, position) {
  const byArt = cardPositionsByArt(db);
  const players = byArt.players();
  if (!players.length) return null;
  const rows = db.all(`SELECT id, player_id, overall, position FROM cards WHERE sport = ? AND player_id IN (${players.map(() => '?').join(',')})`, [sport, ...players]);
  return { players, ids: rows.filter((c) => (byArt(c)?.[0] ?? c.position) === position).map((c) => c.id) };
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
