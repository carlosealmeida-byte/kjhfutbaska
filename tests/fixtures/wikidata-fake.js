// Cliente falso do Wikidata para testes (sem rede). Responde às consultas
// SPARQL do importador com dados SINTÉTICOS no mesmo formato da API real
// (application/sparql-results+json). Os itens têm QIDs fora do intervalo
// usado pelo Wikidata (Q9000000xx) e nomes "Teste": não são jogadores reais.

const E = 'http://www.wikidata.org/entity/';
const uri = (q) => ({ type: 'uri', value: E + q });
const lit = (v) => ({ type: 'literal', value: String(v) });
const date = (d) => ({ type: 'literal', datatype: 'http://www.w3.org/2001/XMLSchema#dateTime', value: `${d}T00:00:00Z` });
const bool = (b) => ({ type: 'literal', datatype: 'http://www.w3.org/2001/XMLSchema#boolean', value: String(b) });

export const LEAGUE = 'Q900000001';
export const NATION = 'Q900000002';
export const CLUB_A = 'Q900000010';
export const CLUB_B = 'Q900000011';
export const CLUB_OUT = 'Q900000012'; // clube fora das ligas importadas
export const NATIONAL = 'Q900000020';
export const POS_FW = 'Q900000030';
export const POS_GK = 'Q900000031';

/** Estado mutável: os testes alteram para simular mudanças na fonte. */
export function makeWorld() {
  return {
    clubs: { [CLUB_A]: 'Clube Teste A', [CLUB_B]: 'Clube Teste B' },
    players: {
      // atacante atual do clube A, com empréstimo encerrado depois do início
      Q900000100: { label: 'Atacante Teste', born: '2000-01-02', links: 40, nat: NATION, pos: [POS_FW], h: 1.82, img: 'Atacante Teste.jpg',
        career: [{ team: CLUB_A, start: '2020-07-01' }, { team: CLUB_OUT, start: '2021-01-01', end: '2021-06-30', loan: true }, { team: NATIONAL, start: '2019-01-01', national: true }] },
      // goleiro atual do clube B
      Q900000101: { label: 'Goleiro Teste', born: '1995-05-05', links: 30, nat: NATION, pos: [POS_GK], h: 1.95,
        career: [{ team: CLUB_B, start: '2022-07-01' }] },
      // vínculo antigo com A, mas hoje joga fora (vínculo encerrado posterior, não empréstimo)
      Q900000102: { label: 'Ex Jogador Teste', born: '1998-03-03', links: 20, nat: NATION, pos: [POS_FW],
        career: [{ team: CLUB_A, start: '2016-01-01' }, { team: CLUB_OUT, start: '2019-01-01', end: '2024-06-30' }] },
      // registro parado (último evento muito antigo)
      Q900000103: { label: 'Registro Parado Teste', born: '1996-01-01', links: 10, nat: NATION, pos: [POS_FW],
        career: [{ team: CLUB_B, start: '2014-01-01' }] },
    },
    legends: {
      Q900000200: { label: 'Lenda Teste', born: '1970-01-01', links: 120, nat: NATION, pos: [POS_FW],
        career: [{ team: CLUB_A, start: '1990-01-01', end: '2000-01-01' }, { team: CLUB_OUT, start: '2000-01-01', end: '2003-01-01' }] },
      // famoso por outro motivo; jogou só em clube fora das ligas importadas
      Q900000201: { label: 'Cientista Teste', born: '1960-01-01', links: 200, nat: NATION, pos: [POS_GK],
        career: [{ team: CLUB_OUT, start: '1978-01-01', end: '1980-01-01' }] },
    },
  };
}

function playerRows(qid, p, withClub) {
  const base = {
    p: uri(qid), pLabel: lit(p.label), born: date(p.born), links: lit(p.links), nat: uri(p.nat),
    ...(p.h ? { h: lit(p.h) } : {}),
    ...(p.img ? { img: uri(`http://commons.wikimedia.org/wiki/Special:FilePath/${encodeURIComponent(p.img.replace(/ /g, '_'))}`) } : {}),
  };
  const rows = [];
  const open = withClub ? p.career.filter((m) => !m.end && !m.national && withClub.includes(m.team)) : [null];
  for (const m of open) for (const pos of p.pos) rows.push({ ...base, pos: uri(pos), ...(m ? { club: uri(m.team), start: date(m.start) } : {}) });
  return rows;
}

export function fakeWikidataClient(world) {
  const calls = [];
  return {
    calls,
    pages: [],
    /** Wikipédia (index.php?action=raw): devolve world.pages[título] ou 404. */
    async buffer(url) {
      const title = decodeURIComponent(new URL(url).searchParams.get('title')).replace(/_/g, ' ');
      this.pages.push(title);
      if (world.failPages?.includes(title)) throw Object.assign(new Error('HTTP 429'), { status: 429 });
      if (!world.pages?.[title]) throw Object.assign(new Error('HTTP 404'), { status: 404 });
      return Buffer.from(world.pages[title]);
    },
    stats: { requests: 0, retries: 0, cacheHits: 0 },
    async json(url, init) {
      this.stats.requests++;
      const q = new URLSearchParams(init.body).get('query');
      calls.push(q);
      const valuesOf = () => [...(q.match(/VALUES \?\w+ \{([^}]*)\}/)?.[1].matchAll(/wd:(Q\d+)/g) ?? [])].map((m) => m[1]);
      let bindings = [];
      if (q.includes('wdt:P3450')) bindings = [];
      else if (q.includes('ps:P118')) bindings = Object.entries(world.clubs).map(([c, l]) => ({ club: uri(c), clubLabel: lit(l) }));
      else if (q.includes('VALUES ?club') && q.includes('wdt:P1532')) {
        const clubs = valuesOf();
        for (const [qid, p] of Object.entries(world.players)) if (p.career.some((m) => !m.end && clubs.includes(m.team))) bindings.push(...playerRows(qid, p, clubs));
      } else if (q.includes('pq:P1642')) {
        const all = { ...world.players, ...world.legends };
        for (const qid of valuesOf()) {
          for (const m of all[qid]?.career ?? []) {
            bindings.push({
              p: uri(qid), team: uri(m.team), teamLabel: lit(world.clubs[m.team] ?? `Time ${m.team}`),
              ...(m.start ? { start: date(m.start) } : {}), ...(m.end ? { end: date(m.end) } : {}),
              national: bool(!!m.national), loan: bool(!!m.loan), youth: bool(!!m.youth),
            });
          }
        }
      } else if (q.includes('schema:isPartOf') && q.includes('VALUES ?i')) {
        bindings = valuesOf().filter((x) => world.enwiki?.[x]).map((x) => ({ i: uri(x), title: lit(world.enwiki[x]) }));
      } else if (q.includes('schema:isPartOf') && q.includes('VALUES ?title')) {
        const titles = [...q.matchAll(/"((?:[^"\\]|\\.)*)"@en/g)].map((m) => JSON.parse(`"${m[1]}"`));
        bindings = titles.filter((t) => world.titles?.[t]).map((t) => ({ i: uri(world.titles[t]), title: lit(t) }));
      } else if (q.includes('VALUES ?p') && q.includes('OPTIONAL { ?p wdt:P569 ?born }')) {
        const all = { ...world.players, ...world.legends };
        for (const qid of valuesOf()) if (all[qid]) bindings.push(...playerRows(qid, all[qid], null));
      } else if (q.includes('; wikibase:sitelinks ?links ; wdt:P569')) {
        for (const [qid, p] of Object.entries(world.legends)) bindings.push(...playerRows(qid, p, null));
      } else if (q.includes('rdfs:label ?label')) {
        const labels = { [POS_FW]: 'forward', [POS_GK]: 'goalkeeper' };
        bindings = valuesOf().filter((x) => labels[x]).map((x) => ({ i: uri(x), label: lit(labels[x]) }));
      } else if (q.includes('wdt:P297')) {
        bindings = valuesOf().map((x) => ({ n: uri(x), nLabel: lit(x === NATION ? 'País Teste' : x), ...(x === NATION ? { iso2: lit('XT'), iso3: lit('XTT') } : {}) }));
      } else if (q.includes('wdt:P1813')) {
        bindings = valuesOf().map((x) => ({ club: uri(x) }));
      } else throw new Error(`consulta inesperada no teste: ${q.slice(0, 80)}`);
      return { head: { vars: [] }, results: { bindings } };
    },
  };
}

export const fakeConfig = {
  wikidata: {
    endpoint: 'https://query.wikidata.org/sparql', min_interval_ms: 0, batch_size: 250, club_batch_size: 12,
    born_after: '1981-01-01', min_current_players_per_club: 1, undated_min_sitelinks: 25, stale_after_years: 9, season_since: '2026-06-01',
  },
  football: {
    occupation: 'Q937857', club_class: 'Q476028',
    leagues: [{ qid: LEAGUE, name: 'Liga Teste', short: 'LT', nation: NATION, strength: 1 }],
    legends: { min_sitelinks: 70, born_before: '1988-01-01', inactive_since: '2021-01-01', limit: 10 },
  },
};
