// Importador Wikidata (dados CC0): ligas, clubes/franquias, jogadores atuais
// e lendas, para futebol e basquete. Gera um "snapshot" normalizado que é
// aplicado ao banco por server/import/apply.js.
//
// Escolhas para que reimportar sem mudanças na fonte gere 0 alterações:
// todos os valores multivalorados (nacionalidade, foto, posições...) são
// escolhidos de forma determinística (ordenação estável).

import { readCatalogFile } from '../db/catalog.js';
import { HttpClient } from './http.js';
import { excludedLegendIds } from '../cards/legends.js';
import { ROSTER_KINDS, fetchRaw, parseInfoboxLeague, resolveUpdaterLeague, normalizeLeagueTitle } from './rosters.js';

const NATIONAL_TEAM_CLASS = 'Q1194951'; // "seleção nacional" (national sports team)
// As ligas configuradas são masculinas; jogadoras ligadas por engano ao item do
// clube masculino (comum no Wikidata) são filtradas. Ligas femininas exigiriam
// uma configuração própria.
const FEMALE = 'Q6581072';
const LOAN = 'Q2914547'; // "empréstimo" (qualificador P1642)
const YOUTH = 'Q1711289'; // "categorias de base" (qualificador P1642)
const SHORT_SPELL_DAYS = 400; // vínculo encerrado curto = provável empréstimo não marcado

export function loadImportConfig() {
  return readCatalogFile('import.json');
}

export const qidOf = (uri) => String(uri).split('/').pop();
const isQid = (s) => /^Q\d+$/.test(s);
const values = (qids) => {
  for (const q of qids) if (!isQid(q)) throw new Error(`QID inválido: ${q}`);
  return qids.map((q) => `wd:${q}`).join(' ');
};
const qidNum = (q) => Number(String(q).slice(1));
const byQid = (a, b) => qidNum(a) - qidNum(b);
const dateOnly = (v) => (v ? String(v).slice(0, 10) : null);

// ---------------------------------------------------------------- posições
const FOOTBALL_POSITION_RULES = [
  [/goal ?keeper/, 'GOL'],
  [/left[- ]?(back|wing[- ]?back|full[- ]?back)/, 'LE'],
  [/right[- ]?(back|wing[- ]?back|full[- ]?back)/, 'LD'],
  [/cent(re|er)[- ]?back|central defender|sweeper|libero/, 'ZAG'],
  [/wing[- ]?back|full[- ]?back/, 'LD'],
  [/defensive midfielder|holding midfielder|regista/, 'VOL'],
  [/attacking midfielder|playmaker|trequartista/, 'MEI'],
  [/left midfielder/, 'ME'],
  [/right midfielder/, 'MD'],
  [/left wing(er)?$|left winger|left forward/, 'PE'],
  [/right wing(er)?$|right winger|right forward/, 'PD'],
  [/second striker|deep-lying forward|false nine|support striker/, 'SA'],
  [/cent(re|er)[- ]?forward|striker|target man|poacher/, 'ATA'],
  [/winger|wide midfielder/, 'PD'],
  [/defender/, 'ZAG'],
  [/midfielder/, 'MC'],
  [/forward|attacker/, 'ATA'],
];
const BASKETBALL_POSITION_RULES = [
  [/point guard/, 'PG'],
  [/shooting guard/, 'SG'],
  [/small forward/, 'SF'],
  [/power forward/, 'PF'],
  [/cent(er|re)/, 'C'],
  [/guard/, 'SG'],
  [/forward/, 'SF'],
];
// Ordem de preferência para a posição principal (mais específica primeiro).
const PRIMARY_ORDER = {
  football: ['GOL', 'LE', 'LD', 'ZAG', 'VOL', 'MEI', 'ME', 'MD', 'PE', 'PD', 'SA', 'ATA', 'MC'],
  basketball: ['PG', 'SG', 'SF', 'PF', 'C'],
};

/** Converte o rótulo em inglês de uma posição do Wikidata no código do jogo. */
export function mapPosition(sport, englishLabel) {
  const label = String(englishLabel ?? '').toLowerCase().trim();
  if (!label) return null;
  const rules = sport === 'football' ? FOOTBALL_POSITION_RULES : BASKETBALL_POSITION_RULES;
  for (const [re, code] of rules) if (re.test(label)) return code;
  return null;
}

export function orderPositions(sport, codes) {
  const order = PRIMARY_ORDER[sport];
  return [...new Set(codes.filter(Boolean))].sort((a, b) => order.indexOf(a) - order.indexOf(b));
}

/**
 * Escolhe o vínculo atual entre todos os vínculos do jogador (abertos e
 * encerrados). Regras, para filtrar vínculos desatualizados no Wikidata:
 *  - só vínculos em aberto (sem data de fim) com clubes (não seleções e
 *    não categorias de base);
 *  - o mais recente (data de início) vence;
 *  - descartado se existir vínculo encerrado que começou depois dele
 *    (o jogador saiu e ninguém fechou o vínculo antigo), exceto empréstimos;
 *  - vínculo sem data de início só é aceito se for o único vínculo em aberto,
 *    o jogador for conhecido (sitelinks >= undatedMinSitelinks) e não tiver
 *    outros vínculos de clube com data (ou já tiver tido uma passagem
 *    encerrada pelo mesmo clube); do contrário costuma ser um dado antigo
 *    (ex.: base) que ninguém encerrou. Opcionalmente (undatedRecentSince),
 *    também é aceito se o evento datado mais recente da carreira for recente;
 *  - um único vínculo em aberto é exigido em todos os casos sem data.
 *  - registro parado: se o evento mais recente da carreira (início/fim de
 *    qualquer vínculo, inclusive seleções) é anterior a staleBefore, o
 *    Wikidata deixou de ser atualizado para esse jogador.
 * @param {{team:string,start:string|null,end?:string|null,national:boolean,loan?:boolean,youth?:boolean}[]} memberships
 * @param {{sitelinks?:number, undatedMinSitelinks?:number, staleBefore?:string|null, undatedRecentSince?:string|null}} [opts]
 */
export function resolveCurrentClub(memberships, { sitelinks = 0, undatedMinSitelinks = 0, staleBefore = null, undatedRecentSince = null } = {}) {
  const lastEvent = memberships.flatMap((m) => [m.start, m.end]).filter(Boolean).sort().pop();
  if (staleBefore && lastEvent && lastEvent < staleBefore) return null;
  const clubs = memberships.filter((m) => !m.national && !m.youth);
  const open = clubs.filter((m) => !m.end);
  if (!open.length) return null;
  const best = [...open].sort((a, b) => (b.start ?? '').localeCompare(a.start ?? '') || byQid(a.team, b.team))[0];
  if (!best.start) {
    // aceito se for o único vínculo em aberto e: o jogador não tem outros vínculos
    // datados, ou já teve uma passagem encerrada pelo mesmo clube (voltou ao clube).
    const otherDated = clubs.some((m) => m.start || m.end);
    const returned = clubs.some((m) => m.team === best.team && m.end);
    if (open.length !== 1) return null;
    if ((!otherDated || returned) && sitelinks >= undatedMinSitelinks) return best;
    // Regra opcional (basquete): no Wikidata da NBA quase nenhum vínculo com
    // franquia tem data, mas a carreira universitária tem. Se o evento datado
    // mais recente é recente, o vínculo sem data é o atual.
    return undatedRecentSince && lastEvent && lastEvent >= undatedRecentSince ? best : null;
  }
  // Empréstimos (marcados ou curtos) terminam com volta ao clube de origem: não invalidam o vínculo.
  const isLoanLike = (m) => m.loan || (Date.parse(m.end) - Date.parse(m.start)) / 86400e3 <= SHORT_SPELL_DAYS;
  const laterClosed = clubs.some((m) => m.end && m.start && m.start > best.start && m.team !== best.team && !isLoanLike(m));
  return laterClosed ? null : best;
}

/** Clube "marcante" de uma lenda: vínculo mais longo (anos), preferindo clubes conhecidos. */
export function signatureClub(career, preferred = new Set()) {
  const clubs = career.filter((m) => !m.national && !m.youth && m.start);
  if (!clubs.length) return null;
  const years = (m) => (Date.parse(m.end ?? m.start) - Date.parse(m.start)) / (365.25 * 86400e3);
  return [...clubs].sort(
    (a, b) => Number(preferred.has(b.team)) - Number(preferred.has(a.team)) || years(b) - years(a) || byQid(a.team, b.team),
  )[0];
}

/** Agrupa linhas SPARQL (uma por combinação) em um registro por jogador. */
export function aggregatePlayerRows(rows) {
  const map = new Map();
  for (const r of rows) {
    const p = qidOf(r.p.value);
    let a = map.get(p);
    if (!a) {
      a = { qid: p, label: null, born: new Set(), img: new Set(), links: 0, nat: new Set(), cit: new Set(), pos: new Set(), h: new Set(), w: new Set(), clubs: new Map() };
      map.set(p, a);
    }
    if (r.pLabel?.value && r.pLabel.value !== p) a.label = r.pLabel.value;
    if (r.born?.value) a.born.add(dateOnly(r.born.value));
    if (r.img?.value) a.img.add(decodeURIComponent(r.img.value.split('/Special:FilePath/').pop()).replace(/_/g, ' '));
    if (r.links?.value) a.links = Math.max(a.links, Number(r.links.value));
    if (r.nat?.value) a.nat.add(qidOf(r.nat.value));
    if (r.cit?.value) a.cit.add(qidOf(r.cit.value));
    if (r.pos?.value) a.pos.add(qidOf(r.pos.value));
    if (r.h?.value) a.h.add(Number(r.h.value));
    if (r.w?.value) a.w.add(Number(r.w.value));
    if (r.club?.value) a.clubs.set(qidOf(r.club.value), dateOnly(r.start?.value));
    if (r.died?.value) a.died = true;
  }
  return map;
}

const firstSorted = (set, cmp) => [...set].sort(cmp)[0] ?? null;

/** Transforma um agregado em registro de jogador do snapshot. */
export function toSnapshotPlayer(sport, a, { positionLabels, teamId, isLegend = false, extra = {} }) {
  const posCodes = orderPositions(sport, [...a.pos].map((q) => mapPosition(sport, positionLabels.get(q))));
  const heightM = firstSorted(a.h, (x, y) => y - x);
  const weight = firstSorted(a.w, (x, y) => y - x);
  const heightCm = heightM && heightM > 1.4 && heightM < 2.4 ? Math.round(heightM * 1000) / 10 : null;
  return {
    external_id: a.qid,
    full_name: a.label,
    display_name: a.label,
    birth_date: firstSorted(a.born),
    nation_id: firstSorted(a.nat, byQid) ?? firstSorted(a.cit, byQid),
    height_cm: heightCm,
    weight_kg: weight && weight > 45 && weight < 170 ? Math.round(weight * 10) / 10 : null,
    primary_position: posCodes[0] ?? null,
    positions: posCodes,
    team_id: teamId,
    is_legend: isLegend,
    extra: {
      sitelinks: a.links,
      image_file: firstSorted(a.img),
      positions_raw: [...a.pos].sort(byQid),
      ...extra,
    },
  };
}

// ---------------------------------------------------------------- consultas
const LABEL = 'SERVICE wikibase:label { bd:serviceParam wikibase:language "pt,mul,en". }';

export const queries = {
  seasonClubs: (league, since) => `SELECT DISTINCT ?club ?clubLabel WHERE {
  ?season wdt:P3450 wd:${league} ; wdt:P580 ?start ; wdt:P1923 ?club .
  FILTER(?start >= "${since}T00:00:00Z"^^xsd:dateTime) ${LABEL} }`,

  leagueClubs: (league, clubClass) => `SELECT DISTINCT ?club ?clubLabel WHERE {
  ?club p:P118 ?ls . ?ls ps:P118 wd:${league} . FILTER NOT EXISTS { ?ls pq:P582 ?e }
  ?club wdt:P31/wdt:P279* wd:${clubClass} . FILTER NOT EXISTS { ?club wdt:P576 ?d } ${LABEL} }`,

  teamDetails: (teams) => `SELECT ?club ?short ?part ?partLabel ?partOf ?partOfLabel WHERE {
  VALUES ?club { ${values(teams)} }
  OPTIONAL { ?club wdt:P1813 ?short . FILTER(LANG(?short) IN ("en","mul","pt")) }
  OPTIONAL { ?club wdt:P361 ?part . OPTIONAL { ?part wdt:P361 ?partOf } } ${LABEL} }`,

  playersAtClubs: (clubs, occupation, bornAfter) => `SELECT ?p ?pLabel ?club ?start ?born ?img ?links ?nat ?cit ?pos ?h ?w WHERE {
  VALUES ?club { ${values(clubs)} }
  ?p p:P54 ?st . ?st ps:P54 ?club . FILTER NOT EXISTS { ?st pq:P582 ?e }
  OPTIONAL { ?st pq:P580 ?start }
  ?p wdt:P106 wd:${occupation} ; wdt:P569 ?born . FILTER(?born >= "${bornAfter}T00:00:00Z"^^xsd:dateTime)
  FILTER NOT EXISTS { ?p wdt:P570 ?died }
  FILTER NOT EXISTS { ?p wdt:P21 wd:${FEMALE} }
  ?p wikibase:sitelinks ?links .
  OPTIONAL { ?p wdt:P1532 ?nat } OPTIONAL { ?p wdt:P27 ?cit } OPTIONAL { ?p wdt:P413 ?pos } OPTIONAL { ?p wdt:P18 ?img }
  OPTIONAL { ?p p:P2048/psn:P2048/wikibase:quantityAmount ?h } OPTIONAL { ?p p:P2067/psn:P2067/wikibase:quantityAmount ?w }
  ${LABEL} }`,

  careers: (players) => `SELECT ?p ?team ?teamLabel ?start ?end ?national ?loan ?youth WHERE {
  VALUES ?p { ${values(players)} }
  ?p p:P54 ?st . ?st ps:P54 ?team . OPTIONAL { ?st pq:P580 ?start } OPTIONAL { ?st pq:P582 ?end }
  BIND(EXISTS { ?st pq:P1642 wd:${LOAN} } AS ?loan) BIND(EXISTS { ?st pq:P1642 wd:${YOUTH} } AS ?youth)
  BIND(EXISTS { ?team wdt:P31/wdt:P279* wd:${NATIONAL_TEAM_CLASS} } AS ?national) ${LABEL} }`,

  // Lendas: pessoas da ocupação com muitos artigos na Wikipédia, nascidas antes
  // do corte e sem vínculo iniciado recentemente. O filtro "jogou em clube das
  // ligas importadas" é aplicado depois, no código (consulta mais leve).
  legends: (occupation, l) => `SELECT ?p ?pLabel ?born ?img ?links ?nat ?cit ?pos ?h ?w WHERE {
  ?p wdt:P106 wd:${occupation} ; wikibase:sitelinks ?links ; wdt:P569 ?born .
  FILTER(?links >= ${Number(l.min_sitelinks)} && ?born < "${l.born_before}T00:00:00Z"^^xsd:dateTime)
  FILTER NOT EXISTS { ?p p:P54 ?s2 . ?s2 pq:P580 ?st2 . FILTER NOT EXISTS { ?s2 pq:P582 ?e2 } FILTER(?st2 >= "${l.inactive_since}T00:00:00Z"^^xsd:dateTime) }
  FILTER NOT EXISTS { ?p wdt:P21 wd:${FEMALE} }
  OPTIONAL { ?p wdt:P1532 ?nat } OPTIONAL { ?p wdt:P27 ?cit } OPTIONAL { ?p wdt:P413 ?pos } OPTIONAL { ?p wdt:P18 ?img }
  OPTIONAL { ?p p:P2048/psn:P2048/wikibase:quantityAmount ?h } OPTIONAL { ?p p:P2067/psn:P2067/wikibase:quantityAmount ?w }
  ${LABEL} }`,

  enwikiTitles: (items) => `SELECT ?i ?title WHERE { VALUES ?i { ${values(items)} }
  ?a schema:about ?i ; schema:isPartOf <https://en.wikipedia.org/> ; schema:name ?title . }`,

  itemsByEnwikiTitles: (titles) => `SELECT ?i ?title WHERE { VALUES ?title { ${titles.map((t) => `${JSON.stringify(t)}@en`).join(' ')} }
  ?a schema:about ?i ; schema:isPartOf <https://en.wikipedia.org/> ; schema:name ?title . }`,

  playersByIds: (players) => `SELECT ?p ?pLabel ?born ?died ?img ?links ?nat ?cit ?pos ?h ?w WHERE {
  VALUES ?p { ${values(players)} }
  ?p wikibase:sitelinks ?links . OPTIONAL { ?p wdt:P569 ?born } OPTIONAL { ?p wdt:P570 ?died }
  OPTIONAL { ?p wdt:P1532 ?nat } OPTIONAL { ?p wdt:P27 ?cit } OPTIONAL { ?p wdt:P413 ?pos } OPTIONAL { ?p wdt:P18 ?img }
  OPTIONAL { ?p p:P2048/psn:P2048/wikibase:quantityAmount ?h } OPTIONAL { ?p p:P2067/psn:P2067/wikibase:quantityAmount ?w }
  ${LABEL} }`,

  englishLabels: (items) => `SELECT ?i ?label WHERE { VALUES ?i { ${values(items)} } ?i rdfs:label ?label . FILTER(LANG(?label) = "en") }`,

  nations: (items) => `SELECT ?n ?nLabel ?iso2 ?iso3 WHERE { VALUES ?n { ${values(items)} }
  OPTIONAL { ?n wdt:P297 ?iso2 } OPTIONAL { ?n wdt:P298 ?iso3 } ${LABEL} }`,
};

// ---------------------------------------------------------------- fonte
const ID_PREFIX = { football: { league: 'fbl', team: 'fbt' }, basketball: { league: 'bkl', team: 'bkt' } };
export const leagueId = (sport, q) => `${ID_PREFIX[sport].league}_wd_${q}`;
export const teamId = (sport, q) => `${ID_PREFIX[sport].team}_wd_${q}`;

function chunk(arr, n) {
  const out = [];
  for (let i = 0; i < arr.length; i += n) out.push(arr.slice(i, i + n));
  return out;
}

export class WikidataSource {
  /**
   * @param {object} [o]
   * @param {object} [o.client] cliente do SPARQL (json)
   * @param {object} [o.rosterClient] cliente da Wikipédia (buffer); padrão = client
   */
  constructor({ client = null, rosterClient = null, config = loadImportConfig(), log = () => {} } = {}) {
    this.config = config;
    this.client = client ?? new HttpClient({ minIntervalMs: config.wikidata.min_interval_ms });
    this.rosterClient = rosterClient ?? this.client;
    this.log = log;
  }

  /**
   * Elencos atuais pela Wikipédia (ligas com roster_source: "enwiki_nba" ou "enwiki_squad").
   * Devolve qid do jogador -> { club, entry, template } e os clubes cobertos.
   * Falhas por clube não interrompem: o clube cai no método do Wikidata.
   */
  /**
   * @param {string[]} clubs
   * @param {object} stats
   * @param {(club: string) => string} kindOf tipo de fonte do elenco do clube
   * @param {(club: string, currentLeagueTitle: string) => boolean|null} expectedLeague
   *   true = clube está numa liga importada; false = não está; null = não dá para saber
   */
  async rosters(clubs, stats, kindOf, expectedLeague = () => null) {
    const out = new Map();
    const covered = new Set();
    const notInLeague = new Map(); // clube -> liga atual informada na Wikipédia
    const updaters = new Map();
    const seasonYear = Number(this.config.wikidata.season_since.slice(0, 4));
    const leagueOfClub = async (raw) => {
      const info = parseInfoboxLeague(raw);
      if (!info) return null;
      if (info.title) return info;
      if (!updaters.has(info.template)) {
        updaters.set(info.template, await fetchRaw(this.rosterClient, `Template:${info.template}`).catch(() => null));
      }
      const text = updaters.get(info.template);
      return text ? resolveUpdaterLeague(text, info.key) : null;
    };
    const titleRows = await this._batched(clubs, queries.enwikiTitles);
    const titleOf = new Map(titleRows.map((r) => [qidOf(r.i.value), r.title.value]));
    const entries = [];
    stats.roster = { clubs_with_roster: 0, players: 0, unmatched: [], failed: [] };
    for (const club of clubs) {
      const article = titleOf.get(club);
      if (!article) { stats.roster.failed.push({ club, reason: 'sem artigo na Wikipédia em inglês' }); continue; }
      const kind = ROSTER_KINDS[kindOf(club)];
      const template = kind.page(article);
      let raw;
      try {
        raw = await fetchRaw(this.rosterClient, template);
      } catch (err) {
        stats.roster.failed.push({ club, reason: err.message.slice(0, 120) });
        continue;
      }
      // A infobox diz em que liga o clube está agora: clube rebaixado/promovido
      // ou ligado à liga por engano no Wikidata fica de fora.
      if (raw && kindOf(club) === 'enwiki_squad') {
        const info = await leagueOfClub(raw).catch(() => null);
        // Só confia na infobox se ela já estiver na temporada atual; a
        // predefinição de alguns países demora a virar a temporada.
        const fresh = info && (info.season == null || info.season >= seasonYear);
        const decision = fresh ? expectedLeague(club, info.title) : null;
        if (decision === false) {
          notInLeague.set(club, info.title);
          continue;
        }
        if (!fresh) {
          stats.roster.league_unverified = (stats.roster.league_unverified ?? 0) + 1;
          if (info) (stats.roster.league_stale ??= {})[info.season] = ((stats.roster.league_stale ?? {})[info.season] ?? 0) + 1;
        }
      }
      const parsed = raw ? kind.parse(raw) : [];
      if (parsed.length < kind.min) { stats.roster.failed.push({ club, reason: raw ? `elenco não encontrado ou curto (${parsed.length})` : 'página não encontrada' }); continue; }
      covered.add(club);
      stats.roster.clubs_with_roster++;
      for (const e of parsed) entries.push({ club, template, entry: e });
    }
    const allTitles = [...new Set(entries.flatMap((x) => [x.entry.title, ...x.entry.alt_titles]))].sort();
    const qidByTitle = new Map();
    for (const r of await this._batched(allTitles, queries.itemsByEnwikiTitles, 100)) qidByTitle.set(r.title.value, qidOf(r.i.value));
    for (const x of entries) {
      const qid = [x.entry.title, ...x.entry.alt_titles].map((t) => qidByTitle.get(t)).find(Boolean);
      if (!qid) { stats.roster.unmatched.push(x.entry.title); continue; }
      if (!out.has(qid)) out.set(qid, x);
    }
    stats.roster.players = out.size;
    this.log(`[wikipedia] elencos: ${covered.size}/${clubs.length} times, ${out.size} jogadores, ${stats.roster.unmatched.length} sem correspondência`);
    stats.roster.not_in_league = Object.fromEntries(notInLeague);
    return { byPlayer: out, covered, notInLeague };
  }

  async sparql(query) {
    const body = new URLSearchParams({ query, format: 'json' }).toString();
    const json = await this.client.json(this.config.wikidata.endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/sparql-results+json' },
      body,
    });
    return json.results.bindings;
  }

  async _batched(items, build, size = this.config.wikidata.batch_size) {
    const rows = [];
    for (const part of chunk(items, size)) rows.push(...(await this.sparql(build(part))));
    return rows;
  }

  /** Clubes atuais de uma liga: participantes da temporada ou vínculo aberto com a liga. */
  async leagueClubs(sport, league) {
    const cfg = this.config[sport];
    let rows = await this.sparql(queries.seasonClubs(league.qid, this.config.wikidata.season_since));
    let method = 'season_participants';
    if (!rows.length) {
      rows = await this.sparql(queries.leagueClubs(league.qid, cfg.club_class ?? cfg.team_class));
      method = 'league_membership';
    }
    const clubs = new Map();
    for (const r of rows) clubs.set(qidOf(r.club.value), r.clubLabel?.value ?? qidOf(r.club.value));
    return { clubs, method };
  }

  /**
   * Busca tudo de um esporte e devolve um snapshot.
   * @param {'football'|'basketball'} sport
   * @param {{leagues?: string[], legends?: boolean}} [opts] leagues = QIDs (padrão: todas da config)
   */
  async fetchSnapshot(sport, { leagues: onlyLeagues = null, legends = true } = {}) {
    const cfg = this.config[sport];
    const wd = this.config.wikidata;
    const leagues = cfg.leagues.filter((l) => !onlyLeagues || onlyLeagues.includes(l.qid));
    const stats = { leagues: {}, dropped: {} };

    // 1) clubes por liga
    const clubLeague = new Map(); // club qid -> league qid
    const clubLabel = new Map();
    for (const league of leagues) {
      const { clubs, method } = await this.leagueClubs(sport, league);
      for (const [q, label] of clubs) {
        if (!clubLeague.has(q)) clubLeague.set(q, league.qid);
        clubLabel.set(q, label);
      }
      stats.leagues[league.qid] = { method, clubs_found: clubs.size };
      this.log(`[wikidata] ${sport} ${league.name}: ${clubs.size} clubes (${method})`);
    }

    // 2) elencos pela Wikipédia (ligas configuradas) + jogadores com vínculo
    //    aberto no Wikidata para os demais clubes
    const clubIds = [...clubLeague.keys()].sort(byQid);
    const rosterKind = new Map(leagues.filter((l) => l.roster_source ?? cfg.roster_source).map((l) => [l.qid, l.roster_source ?? cfg.roster_source]));
    for (const k of rosterKind.values()) if (!ROSTER_KINDS[k]) throw new Error(`roster_source desconhecido: ${k}`);
    const rosterCandidates = clubIds.filter((q) => rosterKind.has(clubLeague.get(q)));
    // títulos aceitos (Wikipédia em inglês) de cada liga: o do item + apelidos da config
    const leagueByTitle = new Map();
    if (rosterCandidates.length) {
      const rows = await this._batched(leagues.map((l) => l.qid), queries.enwikiTitles);
      for (const r of rows) leagueByTitle.set(normalizeLeagueTitle(r.title.value).toLowerCase(), qidOf(r.i.value));
      for (const l of leagues) for (const a of l.enwiki_aliases ?? []) leagueByTitle.set(normalizeLeagueTitle(a).toLowerCase(), l.qid);
    }
    stats.reassigned = {};
    const decideLeague = (club, currentTitle) => {
      const league = leagueByTitle.get(normalizeLeagueTitle(currentTitle).toLowerCase());
      if (!league) return leagueByTitle.size ? false : null;
      if (league !== clubLeague.get(club)) {
        // promovido/rebaixado entre ligas importadas: muda de liga
        stats.reassigned[club] = { from: clubLeague.get(club), to: league };
        clubLeague.set(club, league);
      }
      return true;
    };
    const roster = rosterCandidates.length
      ? await this.rosters(rosterCandidates, stats, (club) => rosterKind.get(clubLeague.get(club)), decideLeague)
      : { byPlayer: new Map(), covered: new Set(), notInLeague: new Map() };
    for (const [q, current] of roster.notInLeague) {
      stats.dropped[q] = { name: clubLabel.get(q), league: clubLeague.get(q), reason: `liga atual na Wikipédia: ${current}` };
    }
    const wdClubs = clubIds.filter((q) => !roster.covered.has(q) && !roster.notInLeague.has(q));
    const rows = await this._batched(wdClubs, (part) => queries.playersAtClubs(part, cfg.occupation, wd.born_after), wd.club_batch_size ?? 12);
    const agg = aggregatePlayerRows(rows);
    if (roster.byPlayer.size) {
      for (const [q, a] of aggregatePlayerRows(await this._batched([...roster.byPlayer.keys()].sort(byQid), queries.playersByIds))) {
        // proteção: artigo ligado a alguém já falecido não pode ser elenco atual
        if (a.died) { roster.byPlayer.delete(q); (stats.roster.rejected_deceased ??= []).push(q); continue; }
        agg.set(q, a);
      }
    }
    this.log(`[wikidata] ${sport}: ${agg.size} jogadores candidatos`);

    // 3) clube atual de cada jogador (vínculo aberto mais recente em qualquer clube)
    const memRows = await this._batched([...agg.keys()].sort(byQid), (part) => queries.careers(part));
    const memberships = new Map();
    for (const r of memRows) {
      const p = qidOf(r.p.value);
      if (!memberships.has(p)) memberships.set(p, []);
      memberships.get(p).push({
        team: qidOf(r.team.value), start: dateOnly(r.start?.value), end: dateOnly(r.end?.value), national: r.national?.value === 'true', loan: r.loan?.value === 'true', youth: r.youth?.value === 'true',
      });
    }
    const staleBefore = wd.stale_after_years
      ? `${Number(wd.season_since.slice(0, 4)) - wd.stale_after_years}${wd.season_since.slice(4)}`
      : null;
    const yearsBack = (n) => `${Number(wd.season_since.slice(0, 4)) - n}${wd.season_since.slice(4)}`;
    const undatedRecentSince = cfg.undated_recent_years ? yearsBack(cfg.undated_recent_years) : null;
    const current = new Map();
    for (const [p, list] of memberships) {
      const club = resolveCurrentClub(list, { sitelinks: agg.get(p)?.links ?? 0, undatedMinSitelinks: wd.undated_min_sitelinks ?? 0, staleBefore, undatedRecentSince });
      const national = list.filter((m) => m.national && !m.end).map((m) => m.team).sort(byQid)[0] ?? null;
      current.set(p, { club, national });
    }
    // elenco da Wikipédia é a referência do clube atual
    for (const [p, x] of roster.byPlayer) current.set(p, { club: { team: x.club, start: null }, national: current.get(p)?.national ?? null, roster: x });

    // 4) clubes com poucos jogadores atuais = vínculo com a liga desatualizado
    const perClub = new Map();
    for (const [p, c] of current) if (c.club && clubLeague.has(c.club.team) && agg.get(p)?.label) perClub.set(c.club.team, (perClub.get(c.club.team) ?? 0) + 1);
    const keptClubs = new Set([...perClub].filter(([, n]) => n >= (cfg.min_current_players_per_club ?? wd.min_current_players_per_club)).map(([q]) => q));
    for (const q of roster.covered) keptClubs.add(q);
    for (const q of clubIds) {
      if (!keptClubs.has(q) && !stats.dropped[q]) stats.dropped[q] = { name: clubLabel.get(q), league: clubLeague.get(q), current_players: perClub.get(q) ?? 0 };
    }

    // 5) lendas
    let legendAgg = new Map();
    const legendCareer = new Map();
    if (legends && cfg.legends) {
      const lrows = await this.sparql(queries.legends(cfg.occupation, cfg.legends));
      const candidates = [...aggregatePlayerRows(lrows).values()].filter((a) => a.label && !agg.has(a.qid));
      const crows = await this._batched(candidates.map((a) => a.qid).sort(byQid), (part) => queries.careers(part));
      const careers = new Map();
      for (const r of crows) {
        const p = qidOf(r.p.value);
        if (!careers.has(p)) careers.set(p, []);
        careers.get(p).push({
          team: qidOf(r.team.value), label: r.teamLabel?.value ?? null, start: dateOnly(r.start?.value), end: dateOnly(r.end?.value),
          national: r.national?.value === 'true', youth: r.youth?.value === 'true',
        });
      }
      // Só é lenda do jogo quem jogou (profissionalmente) em um clube das ligas
      // importadas. Isso elimina pessoas famosas por outro motivo que constam
      // como jogadores no Wikidata (ex.: atuaram na juventude em clubes amadores).
      const playedHere = (a) => (careers.get(a.qid) ?? []).some((m) => !m.national && !m.youth && clubLeague.has(m.team));
      const excluded = excludedLegendIds(sport); // curadoria: técnicos, artistas (server/catalog/legends-review.json)
      const top = candidates.filter((a) => playedHere(a) && !excluded.has(a.qid)).sort((a, b) => b.links - a.links || byQid(a.qid, b.qid)).slice(0, cfg.legends.limit);
      stats.legend_candidates = candidates.length;
      legendAgg = new Map(top.map((a) => [a.qid, a]));
      for (const a of top) {
        const list = careers.get(a.qid);
        legendCareer.set(a.qid, list);
        for (const m of list) clubLabel.set(m.team, m.label ?? m.team);
      }
      this.log(`[wikidata] ${sport}: ${legendAgg.size} lendas`);
    }

    // 6) rótulos de posições e nações
    const posQids = new Set();
    const natQids = new Set(leagues.map((l) => l.nation));
    for (const a of [...agg.values(), ...legendAgg.values()]) {
      a.pos.forEach((q) => posQids.add(q));
      a.nat.forEach((q) => natQids.add(q));
      a.cit.forEach((q) => natQids.add(q));
    }
    const positionLabels = new Map();
    for (const r of await this._batched([...posQids].sort(byQid), queries.englishLabels)) positionLabels.set(qidOf(r.i.value), r.label.value);

    // 7) monta jogadores
    const players = [];
    const teamsUsed = new Set();
    for (const [p, a] of agg) {
      const c = current.get(p);
      const r = c?.roster?.entry;
      if (!a.label && r) a.label = r.title.replace(/\s*\([^)]*\)$/, '');
      if (!a.label) { stats.dropped_no_label = (stats.dropped_no_label ?? 0) + 1; continue; }
      if (!c?.club || !keptClubs.has(c.club.team)) continue; // jogou nesses clubes mas o vínculo atual é outro
      teamsUsed.add(c.club.team);
      const pl = toSnapshotPlayer(sport, a, {
        positionLabels,
        teamId: teamId(sport, c.club.team),
        extra: {
          club_since: c.club.start,
          national_team: c.national,
          ...(r ? { roster_source: `enwiki:${c.roster.template}`, roster_article: r.title, jersey_number: r.num, roster_position: r.pos, roster_note: r.note } : {}),
        },
      });
      if (r) {
        // dados do elenco só completam o que o Wikidata não tem
        pl.birth_date ??= r.birth_date;
        pl.height_cm ??= r.height_cm;
        pl.weight_kg ??= r.weight_kg;
        if (!pl.positions.length && r.positions.length) {
          pl.positions = r.positions;
          pl.primary_position = r.positions[0];
        }
      }
      players.push(pl);
    }
    const legendPlayers = [];
    for (const [p, a] of legendAgg) {
      const career = (legendCareer.get(p) ?? []).sort((x, y) => (x.start ?? '').localeCompare(y.start ?? '') || byQid(x.team, y.team));
      const sig = signatureClub(career, new Set(clubLeague.keys()));
      if (sig) teamsUsed.add(sig.team);
      legendPlayers.push(toSnapshotPlayer(sport, a, {
        positionLabels,
        teamId: sig ? teamId(sport, sig.team) : null,
        isLegend: true,
        extra: { career: career.filter((m) => !m.national).map(({ team, start, end }) => ({ team, start, end })) },
      }));
    }
    players.push(...legendPlayers);
    players.sort((x, y) => byQid(x.external_id, y.external_id));
    players.forEach((pl) => pl.nation_id && natQids.add(pl.nation_id));

    const nationRows = await this._batched([...natQids].filter(Boolean).sort(byQid), queries.nations);
    const nations = new Map();
    for (const r of nationRows) {
      const id = qidOf(r.n.value);
      const prev = nations.get(id);
      nations.set(id, {
        id,
        name: r.nLabel?.value ?? id,
        iso2: [prev?.iso2, r.iso2?.value].filter(Boolean).sort()[0] ?? null,
        iso3: [prev?.iso3, r.iso3?.value].filter(Boolean).sort()[0] ?? null,
      });
    }

    // 8) detalhes dos times (sigla; conferência/divisão no basquete)
    const teamList = [...teamsUsed].sort(byQid);
    const details = new Map();
    for (const r of await this._batched(teamList, queries.teamDetails)) {
      const q = qidOf(r.club.value);
      const d = details.get(q) ?? { short: new Set(), parts: [] };
      if (r.short?.value) d.short.add(r.short.value);
      if (r.partLabel?.value) d.parts.push({ part: r.partLabel.value, partOf: r.partOfLabel?.value ?? null });
      details.set(q, d);
    }
    const teams = teamList.map((q) => {
      const d = details.get(q);
      const division = sport === 'basketball' ? d?.parts.map((x) => x.part).filter((n) => /division|divisão/i.test(n)).sort()[0] ?? null : null;
      const conference = sport === 'basketball' ? d?.parts.map((x) => x.partOf).filter((n) => n && /conference|confer/i.test(n)).sort()[0] ?? null : null;
      return {
        id: teamId(sport, q),
        external_id: q,
        league_id: clubLeague.has(q) && keptClubs.has(q) ? leagueId(sport, clubLeague.get(q)) : null,
        name: clubLabel.get(q) ?? q,
        short_name: d ? [...d.short].sort((a, b) => a.length - b.length || a.localeCompare(b))[0] ?? null : null,
        conference,
        division,
      };
    });

    // cobertura por liga: quantos clubes encontrados têm dados atuais suficientes
    for (const l of leagues) {
      const lid = leagueId(sport, l.qid);
      const kept = [...keptClubs].filter((q) => clubLeague.get(q) === l.qid);
      stats.leagues[l.qid].clubs_kept = kept.length;
      stats.leagues[l.qid].players = players.filter((p) => !p.is_legend && teams.find((t) => t.id === p.team_id)?.league_id === lid).length;
    }
    stats.players = players.length - legendPlayers.length;
    stats.legends = legendPlayers.length;
    stats.teams = teams.length;
    stats.with_image = players.filter((p) => p.extra.image_file).length;
    stats.without_position = players.filter((p) => !p.primary_position).length;
    stats.http = { ...this.client.stats };

    return {
      format: 'kjh-snapshot',
      version: 1,
      sport,
      source: 'wikidata',
      license: roster.covered.size ? 'CC0-1.0 (Wikidata) + CC BY-SA 4.0 (elencos da Wikipédia em inglês)' : 'CC0-1.0',
      sources: roster.covered.size ? ['wikidata', 'wikipedia_en'] : ['wikidata'],
      attribution: roster.covered.size
        ? 'Dados de jogadores: Wikidata (CC0). Elencos atuais: Wikipédia em inglês, colaboradores da Wikipédia (CC BY-SA 4.0).'
        : 'Dados de jogadores: Wikidata (CC0).',
      generated_at: new Date().toISOString(),
      scope: { leagues: leagues.map((l) => leagueId(sport, l.qid)), legends: !!(legends && cfg.legends) },
      nations: [...nations.values()].sort((a, b) => byQid(a.id, b.id)),
      leagues: leagues.map((l) => ({ id: leagueId(sport, l.qid), external_id: l.qid, name: l.name, short_name: l.short, nation_id: l.nation, strength: l.strength })),
      teams,
      players,
      stats,
    };
  }
}
