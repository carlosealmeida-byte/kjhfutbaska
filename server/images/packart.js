// Arte externa das embalagens (Prompt Master, Entrega 1). As imagens ficam na pasta local
// minhas-cartas/embalagens/<futebol|basquete>/ — fora do git, como as fotos das cartas — e o
// jogo usa a que existir para cada pacote (nomes em server/catalog/pack-art.json). Sem arquivo,
// a embalagem desenhada continua (e a tela de embalagens mostra o que falta, sem fingir arte pronta).
import fs from 'node:fs';
import path from 'node:path';
import { readCatalogFile } from '../db/catalog.js';

export const PACK_ART_EXT = ['.webp', '.png'];
const FOLDER = { football: 'futebol', basketball: 'basquete' };
const NAME_RE = /^[a-z0-9][a-z0-9-]{0,60}$/;
let cfg = null;
export const packArtConfig = () => (cfg ??= readCatalogFile('pack-art.json'));

/** "Destino à Glória" → "destino-a-gloria". */
export const slugify = (s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 50);

/** Nomes de arquivo aceitos para um pacote (sem extensão), na ordem de preferência. */
export function namesFor(sport, pack) {
  const list = packArtConfig()[sport]?.[pack.id];
  if (list?.length) return list;
  if (String(pack.id).startsWith('serie_')) return [`serie-${slugify(pack.series ?? pack.name)}`];
  return [slugify(String(pack.id).replace(/^(fb|bk)_/, ''))];
}

/** Pasta das embalagens de um esporte, ou null sem pasta de cartas configurada. */
export const packArtDir = (baseDir, sport) => (baseDir && FOLDER[sport] ? path.join(baseDir, 'embalagens', FOLDER[sport]) : null);

/** Arquivo existente para o pacote: { name, file } ou null. */
export function findPackArt(baseDir, sport, pack) {
  const dir = packArtDir(baseDir, sport);
  if (!dir || !fs.existsSync(dir)) return null;
  const files = new Set(fs.readdirSync(dir).map((f) => f.toLowerCase()));
  for (const name of namesFor(sport, pack)) {
    for (const ext of PACK_ART_EXT) if (files.has(name + ext)) return { name, file: name + ext };
  }
  return null;
}

/** URL pública da arte (com a data do arquivo, para o navegador não guardar a versão velha). */
export function packArtUrl(baseDir, sport, pack) {
  const hit = findPackArt(baseDir, sport, pack);
  if (!hit) return null;
  const v = Math.floor(fs.statSync(path.join(packArtDir(baseDir, sport), hit.file)).mtimeMs);
  return `/pack-art/${FOLDER[sport]}/${hit.file}?v=${v}`;
}

/** Caminho seguro do arquivo pedido em /pack-art/<pasta>/<arquivo>, ou null. */
export function packArtFile(baseDir, folder, file) {
  const sport = Object.keys(FOLDER).find((k) => FOLDER[k] === folder);
  const ext = path.extname(String(file)).toLowerCase();
  const name = String(file).slice(0, -ext.length);
  if (!sport || !PACK_ART_EXT.includes(ext) || !NAME_RE.test(name)) return null;
  const dir = packArtDir(baseDir, sport);
  const abs = dir && path.resolve(dir, name + ext);
  if (!abs || !abs.startsWith(path.resolve(dir) + path.sep) || !fs.existsSync(abs)) return null;
  return abs;
}
