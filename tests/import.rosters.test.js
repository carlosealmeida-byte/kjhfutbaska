// Elencos atuais pela Wikipédia (predefinições da NBA e seções de elenco de
// clubes de futebol). Wikitexto SINTÉTICO, sem rede, com nomes "Teste".
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseNbaRoster, parseFootballSquad } from '../server/import/rosters.js';
import { WikidataSource } from '../server/import/wikidata.js';
import { makeWorld, fakeWikidataClient, fakeConfig, CLUB_A, CLUB_B } from './fixtures/wikidata-fake.js';

test('parseNbaRoster lê {{player2}} com dab, link, altura e peso', () => {
  const text = `{{NBA roster header|team=Time Teste}}
{{player2 | num = 7 | first = Ana | last = Teste | dab = basketball | pos = GF | ft = 6 | in = 8 | lbs = 230 | college = [[Universidade Teste|UT]] | DOB = 2001-02-03 | note = TW }}
{{player2 | num = 1 | first = Bruno | last = Exemplo | link = Bruno Exemplo Jr. | pos = C | ft = 7 | in = 0 | lbs = 250 }}
{{NBA roster footer
| head_coach =
* [[Técnico Teste]]
}}`;
  const r = parseNbaRoster(text);
  assert.equal(r.length, 2);
  assert.equal(r[0].title, 'Ana Teste (basketball)');
  assert.ok(r[0].alt_titles.includes('Ana Teste'));
  assert.equal(r[0].height_cm, 203.2);
  assert.equal(r[0].weight_kg, 104.3);
  assert.deepEqual(r[0].positions, ['SG', 'SF']);
  assert.equal(r[0].birth_date, '2001-02-03');
  assert.equal(r[0].note, 'TW');
  assert.equal(r[1].title, 'Bruno Exemplo Jr.');
  assert.equal(r[1].height_cm, 213.4);
  assert.deepEqual(r[1].positions, ['C']);
});

const fsPlayer = (n, name, pos = 'MF', other = '') => `{{Fs player|no=${n}|nat=Brazil|pos=${pos}|name=${name}${other ? `|other=${other}` : ''}}}`;

function squadArticle(names) {
  return `Texto do artigo.
==History==
{{Fs player|no=99|pos=FW|name=[[Jogador Antigo Teste]]}}
==Players==
===Current squad===
{{Fs start}}
${names.map((n, i) => fsPlayer(i + 1, n, i === 0 ? 'GK' : 'MF', i === 1 ? '<small>on loan from [[Outro Clube|Outro]]</small>' : '')).join('\n')}
${fsPlayer(50, 'Sem Artigo Teste')}
{{Fs end}}
===Out on loan===
{{Fs start}}
${fsPlayer(60, '[[Emprestado Teste]]', 'DF', 'on loan at [[Outro Clube]]')}
{{Fs end}}
==Women's team==
${fsPlayer(70, '[[Jogadora Teste]]', 'FW')}
`;
}

test('parseFootballSquad lê só o elenco atual (sem emprestados, sem time feminino)', () => {
  const r = parseFootballSquad(squadArticle(['[[Goleiro Teste|G. Teste]]', '[[Atacante Teste]]', '[[Meia Teste (footballer)|Meia]]']));
  assert.deepEqual(r.map((x) => x.title), ['Goleiro Teste', 'Atacante Teste', 'Meia Teste (footballer)']);
  assert.deepEqual(r[0].positions, ['GOL']);
  assert.equal(r[1].note, 'on loan from Outro');
  assert.deepEqual(parseFootballSquad('Artigo sem elenco.'), []);
});

test('fetchSnapshot usa o elenco da Wikipédia como clube atual e cai no Wikidata se a página falhar', async () => {
  const world = makeWorld();
  const filler = Array.from({ length: 9 }, (_, i) => `[[Reserva Teste ${i + 1}]]`); // sem item no Wikidata
  world.enwiki = { [CLUB_A]: 'Clube Teste A', [CLUB_B]: 'Clube Teste B' };
  // No Wikidata o goleiro está no clube B; o elenco atual da Wikipédia o coloca no A.
  world.pages = { 'Clube Teste A': squadArticle(['[[Goleiro Teste]]', '[[Atacante Teste]]', ...filler]) };
  world.titles = { 'Goleiro Teste': 'Q900000101', 'Atacante Teste': 'Q900000100' };
  const config = { ...fakeConfig, football: { ...fakeConfig.football, roster_source: 'enwiki_squad' } };
  const client = fakeWikidataClient(world);
  const snap = await new WikidataSource({ client, config }).fetchSnapshot('football');

  const gk = snap.players.find((p) => p.external_id === 'Q900000101');
  assert.equal(gk.team_id, `fbt_wd_${CLUB_A}`);
  assert.equal(gk.extra.roster_source, 'enwiki:Clube Teste A');
  assert.equal(gk.extra.jersey_number, '1');
  assert.equal(snap.stats.roster.clubs_with_roster, 1);
  assert.equal(snap.stats.roster.unmatched.length, 9);
  assert.deepEqual(snap.stats.roster.failed.map((f) => f.club), [CLUB_B]);
  assert.ok(client.pages.includes('Clube Teste B'), 'tentou a página do clube B');

  // página indisponível (ex.: limite de requisições): o clube usa o Wikidata
  world.failPages = ['Clube Teste A'];
  const fallback = await new WikidataSource({ client: fakeWikidataClient(world), config }).fetchSnapshot('football');
  assert.equal(fallback.stats.roster.clubs_with_roster, 0);
  assert.equal(fallback.players.find((p) => p.external_id === 'Q900000101').team_id, `fbt_wd_${CLUB_B}`);
  assert.match(fallback.stats.roster.failed[0].reason, /429/);
});

test('infobox: liga atual via predefinição updater; clube que não está mais na liga sai', async () => {
  const { parseInfoboxLeague, resolveUpdaterLeague, normalizeLeagueTitle } = await import('../server/import/rosters.js');
  assert.deepEqual(parseInfoboxLeague('{{Infobox football club\n| league = {{Testland football updater|ClubeA}}\n}}'), { template: 'Testland football updater', key: 'ClubeA' });
  assert.deepEqual(parseInfoboxLeague('| league = [[2026 Liga Teste|Liga]]'), { title: 'Liga Teste', season: 2026 });
  assert.equal(parseInfoboxLeague('sem infobox'), null);
  const updater = '{{#switch: {{{1}}}\n| ClubeA = x | ClubeA2 = [[2026–27 Liga Teste|2026–27]] | ClubeA3 = y\n| ClubeB = x | ClubeB2 = [[2026 Segunda Teste|2026]]\n| ClubeC = x | ClubeC2 = [[2025–26 Segunda Teste|2025–26]]\n}}';
  assert.deepEqual(resolveUpdaterLeague(updater, 'ClubeA'), { title: 'Liga Teste', season: 2026 });
  assert.deepEqual(resolveUpdaterLeague(updater, 'ClubeB'), { title: 'Segunda Teste', season: 2026 });
  assert.equal(resolveUpdaterLeague(updater, 'ClubeZ'), null);
  assert.equal(normalizeLeagueTitle('2025–26 Premier League'), 'Premier League');

  const world = makeWorld();
  const filler = Array.from({ length: 9 }, (_, i) => `[[Reserva Teste ${i + 1}]]`);
  world.enwiki = { [CLUB_A]: 'Clube Teste A', [CLUB_B]: 'Clube Teste B', Q900000001: 'Liga Teste' };
  const page = (key, names) => `{{Infobox football club\n| league = {{Testland football updater|${key}}}\n}}\n${squadArticle(names)}`;
  world.pages = {
    'Clube Teste A': page('ClubeA', ['[[Atacante Teste]]', ...filler, '[[Reserva Teste 10]]']),
    'Clube Teste B': page('ClubeB', ['[[Goleiro Teste]]', ...filler, '[[Reserva Teste 10]]']),
    'Template:Testland football updater': updater,
  };
  world.titles = { 'Goleiro Teste': 'Q900000101', 'Atacante Teste': 'Q900000100' };
  const config = { ...fakeConfig, football: { ...fakeConfig.football, roster_source: 'enwiki_squad' } };
  const client = fakeWikidataClient(world);
  const snap = await new WikidataSource({ client, config }).fetchSnapshot('football');
  assert.deepEqual(snap.stats.roster.not_in_league, { [CLUB_B]: 'Segunda Teste' });
  assert.match(snap.stats.dropped[CLUB_B].reason, /Segunda Teste/);
  assert.equal(snap.players.find((p) => p.external_id === 'Q900000101'), undefined, 'goleiro do clube rebaixado fica de fora');
  assert.equal(snap.players.find((p) => p.external_id === 'Q900000100').team_id, `fbt_wd_${CLUB_A}`);
  assert.equal(client.pages.filter((t) => t.startsWith('Template:')).length, 1, 'updater baixado uma vez');

  // Predefinição ainda na temporada anterior (2025–26 < season_since 2026): não derruba nem realoca o clube.
  assert.deepEqual(resolveUpdaterLeague(updater, 'ClubeC'), { title: 'Segunda Teste', season: 2025 });
  world.pages['Clube Teste B'] = page('ClubeC', ['[[Goleiro Teste]]', ...filler, '[[Reserva Teste 10]]']);
  const stale = await new WikidataSource({ client: fakeWikidataClient(world), config }).fetchSnapshot('football');
  assert.deepEqual(stale.stats.roster.not_in_league, {});
  assert.equal(stale.stats.roster.league_unverified, 1);
  assert.deepEqual(stale.stats.roster.league_stale, { 2025: 1 });
  assert.equal(stale.players.find((p) => p.external_id === 'Q900000101').team_id, `fbt_wd_${CLUB_B}`);
});
