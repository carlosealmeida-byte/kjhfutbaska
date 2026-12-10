// Elencos atuais a partir das predefinições de elenco da Wikipédia em inglês
// (ex.: "Template:Los Angeles Lakers roster"), lidas como wikitexto bruto
// (index.php?action=raw). Usado na NBA, onde os vínculos do Wikidata quase
// nunca têm data e não indicam a franquia atual.
//
// A Wikipédia é usada SÓ para saber quem está em qual elenco hoje (e, se o
// Wikidata não tiver, número, altura e peso). A identidade continua vindo do
// Wikidata (CC0), ligada pelo artigo do jogador. O texto da Wikipédia é
// CC BY-SA 4.0: a fonte fica registrada em cada jogador (extra.roster_source).

export const ENWIKI = 'https://en.wikipedia.org/w/index.php';

/** Lê os parâmetros "a = b | c = d" de uma chamada de predefinição (sem aninhamento profundo). */
function templateParams(body) {
  const params = {};
  let depth = 0;
  let cur = '';
  const parts = [];
  for (let i = 0; i < body.length; i++) {
    const two = body.slice(i, i + 2);
    if (two === '[[' || two === '{{') { depth++; cur += two; i++; continue; }
    if (two === ']]' || two === '}}') { depth--; cur += two; i++; continue; }
    if (body[i] === '|' && depth === 0) { parts.push(cur); cur = ''; continue; }
    cur += body[i];
  }
  parts.push(cur);
  for (const part of parts) {
    const eq = part.indexOf('=');
    if (eq > 0) params[part.slice(0, eq).trim().toLowerCase()] = part.slice(eq + 1).trim();
  }
  return params;
}

const POS = { G: ['PG', 'SG'], F: ['SF', 'PF'], C: ['C'], GF: ['SG', 'SF'], FC: ['PF', 'C'] };

/**
 * Extrai os jogadores de uma predefinição de elenco da NBA ({{player2 ...}}).
 * @returns {{title: string, alt_titles: string[], num: string|null, pos: string|null, positions: string[], height_cm: number|null, weight_kg: number|null, birth_date: string|null, note: string|null}[]}
 */
export function parseNbaRoster(wikitext) {
  const out = [];
  const re = /\{\{\s*player2\s*\|/gi;
  let m;
  while ((m = re.exec(wikitext))) {
    // encontra o fim da predefinição respeitando aninhamento
    let depth = 1;
    let i = m.index + m[0].length;
    for (; i < wikitext.length && depth; i++) {
      if (wikitext.startsWith('{{', i)) { depth++; i++; } else if (wikitext.startsWith('}}', i)) { depth--; i++; }
    }
    const p = templateParams(wikitext.slice(m.index + m[0].length, i - 2));
    const first = p.first ?? '';
    const last = p.last ?? '';
    if (!last && !p.link) continue;
    const base = `${first} ${last}`.trim();
    const title = p.link || (p.dab ? `${base} (${p.dab})` : base);
    const alt = [...new Set([title, base, `${base} (basketball)`].filter((t) => t && t !== title))];
    const ft = Number(p.ft);
    const inch = Number(p.in ?? 0);
    const lbs = Number(p.lbs);
    const pos = (p.pos ?? '').toUpperCase().replace(/[^GFC]/g, '') || null;
    out.push({
      title,
      alt_titles: alt,
      num: p.num || null,
      pos,
      positions: POS[pos] ?? [],
      height_cm: Number.isFinite(ft) && ft > 0 ? Math.round((ft * 12 + (Number.isFinite(inch) ? inch : 0)) * 2.54 * 10) / 10 : null,
      weight_kg: Number.isFinite(lbs) && lbs > 0 ? Math.round(lbs * 0.45359237 * 10) / 10 : null,
      birth_date: /^\d{4}-\d{2}-\d{2}$/.test(p.dob ?? '') ? p.dob : null,
      note: p.note || null,
    });
  }
  return out;
}

export const rosterTemplateTitle = (teamArticle) => `Template:${teamArticle} roster`;

/** Baixa o wikitexto bruto de uma página. Devolve null se não existir. */
export async function fetchRaw(client, title) {
  const url = `${ENWIKI}?title=${encodeURIComponent(title.replace(/ /g, '_'))}&action=raw`;
  try {
    return (await client.buffer(url)).toString('utf8');
  } catch (err) {
    if (err.status === 404) return null;
    throw err;
  }
}

const FB_POS = { GK: ['GOL'], DF: ['ZAG'], MF: ['MC'], FW: ['ATA'] };
const SQUAD_HEADINGS = [/^current squad$/i, /^first[- ]team squad$/i, /^first[- ]team$/i, /^squad$/i, /^current roster$/i, /^roster$/i, /^players$/i];
const STOP_SUBSECTION = /loan|reserve|youth|academy|under-?\d|\bu-?\d\d\b|\bb team\b|women|retired|other players|former|notable|record|captain|staff|management|coach|statistic/i;

/**
 * Extrai o elenco principal de um artigo de clube de futebol ({{Fs player}}).
 * Usa a seção "Current squad"/"First-team squad" e ignora emprestados a
 * outros clubes, base, reservas e time feminino.
 */
export function parseFootballSquad(wikitext) {
  const lines = wikitext.split('\n');
  const headings = [];
  lines.forEach((l, i) => {
    const m = l.match(/^(={2,6})\s*(.*?)\s*\1\s*$/);
    if (m) headings.push({ i, level: m[1].length, title: m[2].replace(/\[\[(?:[^|\]]*\|)?([^\]]*)\]\]/g, '$1').trim() });
  });
  let start = null;
  for (const re of SQUAD_HEADINGS) {
    start = headings.find((h) => re.test(h.title));
    if (start) break;
  }
  if (!start) return [];
  const next = headings.find((h) => h.i > start.i && (h.level <= start.level || STOP_SUBSECTION.test(h.title)));
  const section = lines.slice(start.i + 1, next ? next.i : lines.length).join('\n');
  const out = [];
  const re = /\{\{\s*fs player\s*\|/gi;
  let m;
  while ((m = re.exec(section))) {
    let depth = 1;
    let i = m.index + m[0].length;
    for (; i < section.length && depth; i++) {
      if (section.startsWith('{{', i)) { depth++; i++; } else if (section.startsWith('}}', i)) { depth--; i++; }
    }
    const p = templateParams(section.slice(m.index + m[0].length, i - 2));
    const link = (p.name ?? '').match(/\[\[([^|\]#]+)/);
    if (!link) continue; // sem artigo = sem ligação segura com o Wikidata
    const pos = (p.pos ?? '').toUpperCase().trim() || null;
    out.push({
      title: link[1].trim().replace(/_/g, ' '),
      alt_titles: [],
      num: p.no || null,
      pos,
      positions: FB_POS[pos] ?? [],
      height_cm: null,
      weight_kg: null,
      birth_date: null,
      note: (p.other ?? '').replace(/<[^>]*>/g, '').replace(/\[\[(?:[^|\]]*\|)?([^\]]*)\]\]/g, '$1').trim() || null,
    });
  }
  return out;
}

/** Como achar e ler o elenco de cada tipo de fonte configurada. */
export const ROSTER_KINDS = {
  enwiki_nba: { page: (article) => rosterTemplateTitle(article), parse: parseNbaRoster, min: 5 },
  enwiki_squad: { page: (article) => article, parse: parseFootballSquad, min: 11 },
};

/**
 * Liga atual informada na infobox do clube. A infobox costuma usar uma
 * predefinição "updater" por país ({{English football updater|Arsenal}}),
 * mas pode trazer o link direto.
 * @returns {{template: string, key: string} | {title: string} | null}
 */
export function parseInfoboxLeague(wikitext) {
  const m = wikitext.match(/^\s*\|\s*league\s*=\s*(.+)$/im);
  if (!m) return null;
  const value = m[1].trim();
  const upd = value.match(/^\{\{\s*([^|{}]*?updater)\s*\|\s*([^|{}]+?)\s*\}\}/i);
  if (upd) return { template: upd[1].trim(), key: upd[2].trim() };
  const link = value.match(/\[\[([^|\]#]+)/);
  return link ? { title: normalizeLeagueTitle(link[1]), season: seasonStartYear(link[1]) } : null;
}

/** Ano de início da temporada no título ("2025–26 Premier League" -> 2025; "2026 ..." -> 2026; sem ano -> null). */
export function seasonStartYear(title) {
  const m = String(title).replace(/_/g, ' ').match(/^(\d{4})(?:\s*[–-]\s*\d{2,4})?\s+/);
  return m ? Number(m[1]) : null;
}

/** "2025–26 Premier League" -> "Premier League"; "2026 Campeonato Brasileiro Série A" -> "Campeonato Brasileiro Série A"; "2026–27 Liga MX season" -> "Liga MX". */
export function normalizeLeagueTitle(title) {
  return String(title).replace(/_/g, ' ').replace(/^\d{4}(?:\s*[–-]\s*\d{2,4})?\s+/, '').replace(/\s+season$/i, '').trim();
}

/**
 * Procura "| CHAVE2 = [[Temporada Liga|...]]" no wikitexto da predefinição updater.
 * @returns {{title: string, season: number|null} | null}
 */
export function resolveUpdaterLeague(updaterText, key) {
  const esc = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const m = updaterText.match(new RegExp(`\\|\\s*${esc}2\\s*=\\s*\\[\\[([^|\\]#]+)`));
  return m ? { title: normalizeLeagueTitle(m[1]), season: seasonStartYear(m[1]) } : null;
}
