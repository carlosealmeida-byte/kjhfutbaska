// Fotos de jogadores do Wikimedia Commons, com verificação de licença.
//
// O arquivo de foto vem do Wikidata (P18). Para cada arquivo, a API do
// Commons informa licença, autor, SHA-1 e uma miniatura redimensionada
// (iiurlwidth), que é baixada para o cache local e versionada.
//
// Só licenças livres reconhecidas são aceitas (lista branca). Qualquer outra
// coisa (NC, ND, uso justo, licença ausente ou desconhecida) é rejeitada e o
// motivo fica registrado em image_rejections. Atribuição (autor + licença) é
// guardada para ser exibida no jogo, como exigem as licenças CC BY / BY-SA.

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { HttpClient } from './http.js';

export const COMMONS_API = 'https://commons.wikimedia.org/w/api.php';
export const DEFAULT_THUMB_WIDTH = 480;
const MAX_TITLES = 50; // limite da API para usuários comuns

const stripHtml = (s) =>
  String(s ?? '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

const meta = (ext, key) => (ext?.[key]?.value == null ? null : String(ext[key].value));

/**
 * Classifica a licença de um arquivo a partir do extmetadata do Commons.
 * @returns {{ok: boolean, code: string|null, name: string|null, url: string|null, reason: string|null, restrictions: string|null}}
 */
export function classifyLicense(ext) {
  const code = (meta(ext, 'License') ?? '').toLowerCase().trim() || null;
  const name = stripHtml(meta(ext, 'LicenseShortName')) || null;
  const url = meta(ext, 'LicenseUrl');
  const restrictions = stripHtml(meta(ext, 'Restrictions')) || null;
  const out = { code, name, url, restrictions };
  if (meta(ext, 'NonFree') === 'true') return { ...out, ok: false, reason: 'arquivo marcado como não livre (NonFree)' };
  const probe = `${code ?? ''} ${(name ?? '').toLowerCase()}`;
  if (/\bnc\b|-nc-|noncommercial|non-commercial/.test(probe)) return { ...out, ok: false, reason: 'licença com restrição não comercial (NC)' };
  if (/\bnd\b|-nd-|noderiv|no derivatives/.test(probe)) return { ...out, ok: false, reason: 'licença sem obras derivadas (ND)' };
  if (/fair ?use|non-free/.test(probe)) return { ...out, ok: false, reason: 'uso justo / não livre' };
  if (!code && !name) return { ...out, ok: false, reason: 'licença ausente' };
  const c = code ?? '';
  const allowed =
    c === 'cc0' || /^cc0-1\.0$/.test(c) ||
    /^pd(-|$)/.test(c) ||
    /^cc-by(-sa)?-\d(\.\d)?(-[a-z]{2,3})?$/.test(c) ||
    (!c && /^(cc0|public domain|cc by(-sa)? \d(\.\d)?)/i.test(name ?? ''));
  if (!allowed) return { ...out, ok: false, reason: `licença não reconhecida na lista de permitidas: ${code ?? name}` };
  return { ...out, ok: true, reason: null };
}

/** Normaliza uma página da resposta prop=imageinfo. */
export function parseImageInfo(page) {
  const title = page.title?.replace(/^File:/, '') ?? null;
  if (page.missing || !page.imageinfo?.length) return { title, missing: true };
  const ii = page.imageinfo[0];
  const ext = ii.extmetadata ?? {};
  const license = classifyLicense(ext);
  const author = stripHtml(meta(ext, 'Artist')) || null;
  const credit = stripHtml(meta(ext, 'Credit')) || null;
  return {
    title,
    missing: false,
    url: ii.url,
    thumb_url: ii.thumburl ?? ii.url,
    width: ii.thumbwidth ?? ii.width ?? null,
    height: ii.thumbheight ?? ii.height ?? null,
    description_url: ii.descriptionurl ?? null,
    sha1: ii.sha1 ?? null,
    mime: ii.mime ?? null,
    license,
    author,
    credit,
    attribution: [author ?? 'Autor desconhecido', license.name ?? license.code, 'via Wikimedia Commons'].filter(Boolean).join(', '),
  };
}

const EXT_BY_MIME = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif', 'image/svg+xml': 'png', 'image/tiff': 'jpg' };

export class CommonsSource {
  constructor({ client = null, endpoint = COMMONS_API, thumbWidth = DEFAULT_THUMB_WIDTH } = {}) {
    this.client = client ?? new HttpClient({ minIntervalMs: 1000 });
    this.endpoint = endpoint;
    this.thumbWidth = thumbWidth;
  }

  /** Metadados de até N arquivos (em lotes de 50). Chave = nome do arquivo com espaços. */
  async imageInfo(fileNames) {
    const out = new Map();
    const names = [...new Set(fileNames)];
    for (let i = 0; i < names.length; i += MAX_TITLES) {
      const part = names.slice(i, i + MAX_TITLES);
      const params = new URLSearchParams({
        action: 'query', format: 'json', formatversion: '2', prop: 'imageinfo',
        iiprop: 'url|sha1|size|mime|extmetadata', iiurlwidth: String(this.thumbWidth),
        iiextmetadatafilter: 'License|LicenseShortName|LicenseUrl|Artist|Credit|NonFree|Restrictions|AttributionRequired',
        titles: part.map((n) => `File:${n}`).join('|'),
      });
      const json = await this.client.json(`${this.endpoint}?${params}`);
      const normalized = new Map((json.query?.normalized ?? []).map((n) => [n.to.replace(/^File:/, ''), n.from.replace(/^File:/, '')]));
      for (const page of json.query?.pages ?? []) {
        const info = parseImageInfo(page);
        out.set(normalized.get(info.title) ?? info.title, info);
      }
    }
    return out;
  }

  download(url) {
    return this.client.buffer(url);
  }
}

/**
 * Sincroniza as fotos dos jogadores de um esporte.
 * - pula jogadores cuja foto atual já corresponde ao arquivo/SHA-1 da fonte;
 * - pula arquivos já rejeitados com o mesmo SHA-1;
 * - foto nova ou alterada => nova versão (a antiga é preservada).
 * @returns {Promise<{syncRunId: string, stats: object}>}
 */
export async function syncPlayerImages(db, repos, { sport, source = new CommonsSource(), imagesDir, limit = Infinity, order = 'id', trigger = 'manual', log = () => {} }) {
  if (!imagesDir) throw new Error('imagesDir é obrigatório');
  const syncRunId = repos.sync.start({ sourceId: 'wikimedia_commons', sport, trigger });
  const stats = { candidates: 0, checked: 0, downloaded: 0, unchanged: 0, rejected: 0, missing: 0, errors: 0, licenses: {} };
  try {
    const players = db
      .all(
        `SELECT id, json_extract(extra_json, '$.image_file') AS file FROM players
          WHERE sport = ? AND is_active = 1 AND json_extract(extra_json, '$.image_file') IS NOT NULL
          ORDER BY ${order === 'overall' ? '(SELECT MAX(c.overall) FROM cards c WHERE c.player_id = players.id) DESC, id' : 'id'}`,
        [sport],
      )
      .slice(0, limit);
    // Todos são consultados (só metadados, 50 por requisição): o Commons permite
    // reenviar um arquivo com o mesmo nome, então a comparação é pelo SHA-1.
    stats.candidates = players.length;

    const infos = await source.imageInfo(players.map((p) => p.file));
    for (const p of players) {
      const info = infos.get(p.file);
      stats.checked++;
      if (!info || info.missing) {
        stats.missing++;
        repos.images.reject({ player_id: p.id, remote_name: p.file, reason: 'arquivo não encontrado no Commons' });
        continue;
      }
      const prev = repos.images.rejection(p.id, p.file);
      if (prev && prev.remote_sha1 && prev.remote_sha1 === info.sha1) { stats.unchanged++; continue; }
      if (!info.license.ok) {
        stats.rejected++;
        repos.images.reject({ player_id: p.id, remote_name: p.file, remote_sha1: info.sha1, reason: info.license.reason, license: info.license.code ?? info.license.name });
        continue;
      }
      const cur = repos.images.current(p.id);
      if (cur && cur.remote_sha1 && cur.remote_sha1 === info.sha1) { stats.unchanged++; continue; }
      try {
        const bytes = await source.download(info.thumb_url);
        const version = repos.images.history(p.id).length + 1;
        const ext = EXT_BY_MIME[info.mime] ?? (path.extname(new URL(info.thumb_url).pathname).slice(1).toLowerCase() || 'jpg');
        const rel = path.posix.join(sport, p.id, `v${version}.${ext}`);
        const abs = path.join(imagesDir, rel);
        fs.mkdirSync(path.dirname(abs), { recursive: true });
        fs.writeFileSync(abs, bytes);
        repos.images.addVersion({
          player_id: p.id, source_id: 'wikimedia_commons', source_url: info.thumb_url, remote_name: p.file, local_path: rel,
          width: info.width, height: info.height, sha256: crypto.createHash('sha256').update(bytes).digest('hex'),
          license: info.license.name ?? info.license.code, license_code: info.license.code, license_url: info.license.url,
          author: info.author, attribution: info.attribution, remote_sha1: info.sha1, mime: info.mime, description_url: info.description_url,
        });
        stats.downloaded++;
        const key = info.license.code ?? info.license.name;
        stats.licenses[key] = (stats.licenses[key] ?? 0) + 1;
      } catch (err) {
        stats.errors++;
        log(`[commons] falha ao baixar ${p.file}: ${err.message}`);
      }
    }
  } catch (err) {
    repos.sync.finish(syncRunId, { status: 'failed', stats, error: err.message });
    throw err;
  }
  const status = stats.errors ? 'partial' : 'success';
  repos.sync.finish(syncRunId, { status, stats });
  log(`[commons] ${sport}: ${stats.downloaded} baixadas, ${stats.rejected} rejeitadas, ${stats.unchanged} sem mudança, ${stats.errors} erros`);
  return { syncRunId, stats };
}
