// Curadoria das fotos dos jogadores.
//
// Problema que este módulo resolve: a foto que vem do Wikidata (P18) é a "foto principal"
// do jogador — muitas vezes um retrato atual, de terno, e não o atleta em quadra.
// Aqui o usuário (ou o projeto, com conferência visual) escolhe uma foto de AÇÃO entre os
// arquivos do Wikimedia Commons que mostram aquele jogador, com licença livre verificada.
//
// Regras:
// - só arquivos do Commons com licença aceita por classifyLicense (as mesmas da importação);
// - a candidata precisa citar o jogador no título ou estar na categoria do jogador no Commons;
// - nada é trocado sem um pedido explícito (adoptPhoto); a foto anterior fica no histórico;
// - o enquadramento (corpo inteiro / meio corpo / retrato) é ESTIMADO pela máscara do recorte
//   e fica marcado como estimado; "é foto de jogo" só vale depois da revisão humana (reviewed).

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { CommonsSource, parseImageInfo } from '../import/commons.js';
import { cutoutPath } from './cutout.js';

const ACTION_WORDS = /\b(dunk|dunking|layup|shoot|shooting|shot|jump ?shot|free throw|dribbl|drive|driving|rebound|block|pass|defen[cs]e|game|vs\.?|versus|against|playing|play|warm ?up|warmups|in action|court|celtics|lakers|bulls|warriors|knicks|heat|spurs|nets|bucks|suns|mavericks|nuggets|76ers|sixers|pistons|rockets|jazz|clippers|hawks|raptors|thunder|blazers|kings|magic|grizzlies|pelicans|pacers|cavaliers|wizards|hornets|timberwolves|olympic|fiba|eurobasket|all-star|nba)\b/i;
const PORTRAIT_WORDS = /\b(portrait|headshot|press conference|ceremony|award|visit|meets?|meeting|white house|premiere|red carpet|event|speaks?|speaking|interview|suit|signing|book|gala|festival|campaign|rally|honou?red|hall of fame|induction|retire(d|ment)|coach(ing)?|statue|mural|autograph|crop(ped)? face|selfie|wedding|funeral|memorial)\b/i;
const FOOTBALL_ACTION = /\b(match|game|vs\.?|versus|against|playing|goal|celebrat|training|warm ?up|kick|header|tackle|dribbl|fc|cf|united|city|real madrid|barcelona|bayern|juventus|psg|inter|milan|liverpool|chelsea|arsenal|world cup|copa|euro ?\d{4}|champions league|uefa|fifa|selección|seleção|national team)\b/i;

/** Pontuação de uma candidata (maior = mais provável de ser foto de jogo útil). Explica o porquê. */
export function scoreCandidate(info, { sport, playerName }) {
  const t = `${info.title ?? ''} ${info.description ?? ''}`;
  const reasons = [];
  let score = 0;
  const action = sport === 'football' ? FOOTBALL_ACTION : ACTION_WORDS;
  if (action.test(t)) { score += 3; reasons.push('título sugere jogo/ação'); }
  if (PORTRAIT_WORDS.test(t)) { score -= 4; reasons.push('título sugere evento/retrato'); }
  const h = info.height ?? 0, w = info.width ?? 0;
  if (h >= 1200) { score += 2; reasons.push('alta resolução'); } else if (h >= 700) score += 1; else { score -= 2; reasons.push('resolução baixa'); }
  if (h && w && h / w >= 1.15) { score += 1; reasons.push('vertical'); }
  const last = String(playerName ?? '').split(/\s+/).pop()?.toLowerCase();
  if (last && String(info.title ?? '').toLowerCase().includes(last)) { score += 1; reasons.push('nome no título'); }
  if (/\b(cropped)\b/i.test(info.title ?? '')) reasons.push('recorte de outra foto');
  if (/\b(19[5-9]\d|200\d)\b/.test(t)) reasons.push('foto de época');
  return { score, reasons };
}

/** Lista candidatas no Commons para um jogador (categoria + busca), já com licença classificada. */
export async function findCandidates({ playerName, sport, source = new CommonsSource({ thumbWidth: 900 }), limit = 40 }) {
  const client = source.client;
  const ep = source.endpoint;
  const titles = new Set();
  const cat = new URLSearchParams({ action: 'query', format: 'json', formatversion: '2', list: 'categorymembers', cmtitle: `Category:${playerName}`, cmtype: 'file', cmlimit: '200' });
  try {
    const j = await client.json(`${ep}?${cat}`);
    for (const m of j.query?.categorymembers ?? []) titles.add(m.title.replace(/^File:/, ''));
  } catch { /* sem categoria: segue só com a busca */ }
  const q = sport === 'football' ? `"${playerName}" football` : `"${playerName}" basketball`;
  const search = new URLSearchParams({ action: 'query', format: 'json', formatversion: '2', list: 'search', srnamespace: '6', srlimit: '50', srsearch: q });
  try {
    const j = await client.json(`${ep}?${search}`);
    for (const m of j.query?.search ?? []) titles.add(m.title.replace(/^File:/, ''));
  } catch { /* busca indisponível */ }
  const files = [...titles].filter((f) => /\.(jpe?g|png|webp)$/i.test(f));
  if (!files.length) return [];
  const infos = await source.imageInfo(files);
  const out = [];
  for (const f of files) {
    const info = infos.get(f);
    if (!info || info.missing) continue;
    const { score, reasons } = scoreCandidate({ ...info, title: f }, { sport, playerName });
    out.push({
      file: f, thumb_url: info.thumb_url, width: info.width, height: info.height, mime: info.mime,
      license: info.license?.name ?? info.license?.code ?? null, license_ok: !!info.license?.ok, license_reason: info.license?.ok ? null : info.license?.reason,
      author: info.author, description_url: info.description_url, score, reasons,
    });
  }
  return out.filter((c) => c.license_ok).sort((a, b) => b.score - a.score).slice(0, limit);
}

/**
 * Adota um arquivo do Commons como foto atual do jogador (nova versão; a anterior fica no histórico).
 * `cutter` opcional: se informado, o recorte é feito na hora.
 */
/**
 * Lê um corte "x,y,w,h" em frações da foto (0 a 1). Serve para isolar o jogador quando a foto de jogo
 * tem outra pessoa junto, antes do recorte de fundo.
 */
export function parseCrop(text) {
  if (text == null || text === '') return null;
  const v = String(text).split(',').map(Number);
  if (v.length !== 4 || v.some((n) => !Number.isFinite(n) || n < 0 || n > 1)) throw new Error('Corte inválido: use --crop x,y,largura,altura em frações de 0 a 1');
  const [x, y, w, h] = v;
  if (w <= 0 || h <= 0 || x + w > 1.0001 || y + h > 1.0001) throw new Error('Corte inválido: a região sai da foto');
  return { x, y, w, h };
}

async function cropBytes(bytes, crop) {
  const sharp = (await import('sharp')).default;
  const img = sharp(bytes);
  const m = await img.metadata();
  const left = Math.round(crop.x * m.width), top = Math.round(crop.y * m.height);
  const width = Math.min(m.width - left, Math.round(crop.w * m.width)), height = Math.min(m.height - top, Math.round(crop.h * m.height));
  const out = img.extract({ left, top, width, height });
  return m.format === 'png' ? out.png().toBuffer() : out.jpeg({ quality: 92 }).toBuffer();
}

export async function adoptPhoto(db, repos, { playerId, file, imagesDir, source = new CommonsSource({ thumbWidth: 1200 }), selectedBy = 'usuario', note = null, cutter = null, crop = null }) {
  const p = repos.players.get(playerId);
  if (!p) throw new Error('Jogador não encontrado');
  const info = (await source.imageInfo([file])).get(file);
  if (!info || info.missing) throw new Error('Arquivo não encontrado no Commons');
  if (!info.license.ok) throw new Error(`Licença não aceita: ${info.license.reason}`);
  let bytes = await source.download(info.thumb_url);
  if (crop) bytes = await cropBytes(bytes, crop);
  const version = repos.images.history(playerId).length + 1;
  const ext = /png/i.test(info.mime) ? 'png' : 'jpg';
  const rel = path.posix.join(p.sport, playerId, `v${version}.${ext}`);
  const abs = path.join(imagesDir, rel);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, bytes);
  const img = repos.images.addVersion({
    player_id: playerId, source_id: 'wikimedia_commons', source_url: info.thumb_url, remote_name: file, local_path: rel,
    width: info.width, height: info.height, sha256: crypto.createHash('sha256').update(bytes).digest('hex'),
    license: info.license.name ?? info.license.code, license_code: info.license.code, license_url: info.license.url,
    author: info.author, attribution: info.attribution, remote_sha1: info.sha1, mime: info.mime, description_url: info.description_url,
  });
  const cropNote = crop ? `corte ${[crop.x, crop.y, crop.w, crop.h].map((n) => n.toFixed(2)).join(',')}` : null;
  db.run('UPDATE player_images SET selected_by = ?, review_note = ? WHERE id = ?', [selectedBy, [cropNote, note].filter(Boolean).join(' · ') || null, img.id]);
  if (cutter) await cutImage(db, { imageId: img.id, imagesDir, cutter, crop });
  return repos.images.get(img.id);
}

/** Marca a foto atual como revisada (é o jogador, em quadra, recorte bom) ou recusada. */
export function reviewPhoto(db, { imageId, ok, note = null }) {
  db.run('UPDATE player_images SET reviewed = ?, review_note = COALESCE(?, review_note) WHERE id = ?', [ok ? 1 : -1, note, imageId]);
}

/** Recorta uma imagem e grava as métricas de enquadramento. */
export async function cutImage(db, { imageId, imagesDir, cutter, crop = null }) {
  const img = db.get('SELECT * FROM player_images WHERE id = ?', [imageId]);
  const abs = path.resolve(imagesDir, img.local_path);
  const res = await cutter.cut(abs, { withMetrics: true });
  if (!res) { db.run("UPDATE player_images SET framing = 'sem_pessoa' WHERE id = ?", [imageId]); return null; }
  fs.writeFileSync(cutoutPath(abs), res.png);
  db.run('UPDATE player_images SET framing = ?, cut_metrics_json = ? WHERE id = ?', [res.metrics.framing, JSON.stringify(crop ? { ...res.metrics, crop } : res.metrics), imageId]);
  return res.metrics;
}

/**
 * Auditoria de todas as fotos atuais: jogador, modalidade, origem, licença, resolução,
 * recorte, enquadramento estimado, revisão e problemas encontrados.
 */
export function auditImages(db, { sport = null, imagesDir }) {
  const rows = db.all(
    `SELECT i.*, p.display_name AS player_name, p.sport, json_extract(p.extra_json, '$.image_file') AS wikidata_file
       FROM player_images i JOIN players p ON p.id = i.player_id
      WHERE i.is_current = 1 ${sport ? 'AND p.sport = ?' : ''} ORDER BY p.sport, p.display_name`, sport ? [sport] : [],
  );
  return rows.map((r) => {
    const abs = r.local_path && imagesDir ? path.resolve(imagesDir, r.local_path) : null;
    const hasFile = !!abs && fs.existsSync(abs);
    const hasCut = !!abs && fs.existsSync(cutoutPath(abs));
    const issues = [];
    if (!hasFile) issues.push('arquivo ausente');
    if ((r.height ?? 0) < 700) issues.push('resolução baixa');
    if (!hasCut) issues.push('sem recorte');
    if (r.framing === 'retrato') issues.push('retrato (não é foto de jogo)');
    if (r.framing === 'sem_pessoa') issues.push('recorte não achou o jogador');
    if (r.selected_by == null) issues.push('foto padrão do Wikidata (não escolhida)');
    if (r.reviewed === 0) issues.push('não revisada');
    if (r.reviewed === -1) issues.push('recusada na revisão');
    return {
      image_id: r.id, player_id: r.player_id, player: r.player_name, sport: r.sport,
      source: r.source_id, file: r.remote_name, page: r.description_url, license: r.license, author: r.author,
      width: r.width, height: r.height, version: r.version, from_wikidata: r.remote_name === r.wikidata_file,
      selected_by: r.selected_by, cutout: hasCut, framing: r.framing ?? 'não medido', framing_estimated: true,
      reviewed: r.reviewed === 1 ? 'aprovada' : r.reviewed === -1 ? 'recusada' : 'pendente', note: r.review_note,
      status: r.reviewed === 1 && hasCut ? 'pronta' : r.reviewed === -1 ? 'trocar' : 'revisar', issues,
    };
  });
}

export { parseImageInfo };
