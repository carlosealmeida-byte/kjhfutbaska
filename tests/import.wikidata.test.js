// Importador Wikidata + aplicação de snapshot, sem rede (cliente falso).
import test from 'node:test';
import assert from 'node:assert/strict';
import { WikidataSource, mapPosition, resolveCurrentClub, signatureClub } from '../server/import/wikidata.js';
import { applySnapshot } from '../server/import/apply.js';
import { memoryDb, demoCard } from './helpers.js';
import { makeWorld, fakeWikidataClient, fakeConfig, CLUB_A, CLUB_B, NATION } from './fixtures/wikidata-fake.js';

const fetchSnap = (world) => new WikidataSource({ client: fakeWikidataClient(world), config: fakeConfig }).fetchSnapshot('football');

test('mapPosition converte rótulos do Wikidata nos códigos do jogo', () => {
  assert.equal(mapPosition('football', 'goalkeeper'), 'GOL');
  assert.equal(mapPosition('football', 'centre-back'), 'ZAG');
  assert.equal(mapPosition('football', 'left-back'), 'LE');
  assert.equal(mapPosition('football', 'defensive midfielder'), 'VOL');
  assert.equal(mapPosition('football', 'right winger'), 'PD');
  assert.equal(mapPosition('football', 'centre-forward'), 'ATA');
  assert.equal(mapPosition('football', 'midfielder'), 'MC');
  assert.equal(mapPosition('basketball', 'point guard'), 'PG');
  assert.equal(mapPosition('basketball', 'center'), 'C');
  assert.equal(mapPosition('basketball', 'power forward'), 'PF');
  assert.equal(mapPosition('football', 'coach'), null);
});

test('resolveCurrentClub: empréstimo, base, vínculo antigo e registro parado', () => {
  const opts = { sitelinks: 50, undatedMinSitelinks: 25, staleBefore: '2017-06-01' };
  // empréstimo encerrado depois do início não invalida o clube de origem
  assert.equal(resolveCurrentClub([{ team: 'Q1', start: '2019-07-01' }, { team: 'Q2', start: '2020-01-01', end: '2020-06-30', loan: true }], opts).team, 'Q1');
  // vínculo encerrado posterior (não empréstimo, longo) = saiu do clube
  assert.equal(resolveCurrentClub([{ team: 'Q1', start: '2015-07-01' }, { team: 'Q2', start: '2018-01-01', end: '2023-06-30' }], opts), null);
  // o vínculo aberto mais recente vence
  assert.equal(resolveCurrentClub([{ team: 'Q1', start: '2018-01-01' }, { team: 'Q3', start: '2024-08-01' }], opts).team, 'Q3');
  // categoria de base é ignorada
  assert.equal(resolveCurrentClub([{ team: 'Q1', youth: true }, { team: 'Q2', start: '2018-01-01', end: '2025-01-01' }], opts), null);
  // seleção nacional nunca é clube
  assert.equal(resolveCurrentClub([{ team: 'Q9', start: '2022-01-01', national: true }], opts), null);
  // registro parado
  assert.equal(resolveCurrentClub([{ team: 'Q1', start: '2014-01-01' }], opts), null);
  // sem data: aceito só se único, sem outros vínculos datados e jogador conhecido
  assert.equal(resolveCurrentClub([{ team: 'Q1' }], opts).team, 'Q1');
  assert.equal(resolveCurrentClub([{ team: 'Q1' }], { ...opts, sitelinks: 5 }), null);
  assert.equal(resolveCurrentClub([{ team: 'Q1' }, { team: 'Q2', start: '2019-01-01', end: '2024-01-01' }], opts), null);
  // ... ou se já teve passagem encerrada pelo mesmo clube (voltou)
  assert.equal(resolveCurrentClub([{ team: 'Q1' }, { team: 'Q1', start: '2015-01-01', end: '2019-01-01' }, { team: 'Q2', start: '2019-01-01', end: '2024-01-01' }], opts).team, 'Q1');
});

test('signatureClub escolhe o vínculo mais longo, preferindo clubes importados', () => {
  const career = [{ team: 'Q1', start: '1990-01-01', end: '1992-01-01' }, { team: 'Q2', start: '1992-01-01', end: '2002-01-01' }];
  assert.equal(signatureClub(career).team, 'Q2');
  assert.equal(signatureClub(career, new Set(['Q1'])).team, 'Q1');
});

test('fetchSnapshot monta snapshot determinístico com clubes, jogadores atuais e lendas', async () => {
  const snap = await fetchSnap(makeWorld());
  assert.equal(snap.format, 'kjh-snapshot');
  assert.equal(snap.license, 'CC0-1.0');
  const ids = snap.players.map((p) => p.external_id);
  assert.deepEqual(ids, ['Q900000100', 'Q900000101', 'Q900000200']); // ex-jogador e registro parado ficam de fora
  const fw = snap.players[0];
  assert.equal(fw.team_id, `fbt_wd_${CLUB_A}`);
  assert.equal(fw.primary_position, 'ATA');
  assert.equal(fw.height_cm, 182);
  assert.equal(fw.nation_id, NATION);
  assert.equal(fw.extra.image_file, 'Atacante Teste.jpg');
  assert.equal(snap.players[1].primary_position, 'GOL');
  assert.equal(snap.players[1].team_id, `fbt_wd_${CLUB_B}`);
  const legend = snap.players[2];
  assert.equal(legend.is_legend, true);
  assert.equal(legend.team_id, `fbt_wd_${CLUB_A}`); // clube marcante entre os importados
  assert.equal(snap.nations.find((n) => n.id === NATION).iso3, 'XTT');
  assert.equal(snap.teams.find((t) => t.external_id === CLUB_A).league_id, `fbl_wd_${snap.leagues[0].external_id}`);
  // mesma fonte => mesmo conteúdo (exceto o horário de geração)
  const again = await fetchSnap(makeWorld());
  assert.deepEqual({ ...again, generated_at: null, stats: null }, { ...snap, generated_at: null, stats: null });
});

test('applySnapshot: inserção, reimportação sem mudanças, alteração e desativação', async () => {
  const { db, repos } = await memoryDb();
  const world = makeWorld();
  const first = applySnapshot(db, repos, await fetchSnap(world), { trigger: 'test' });
  assert.equal(first.stats.inserted, 3);
  assert.equal(repos.sync.get(first.syncRunId).status, 'success');
  assert.equal(repos.players.count('football'), 3);

  // reimportar a mesma fonte não gera nenhuma alteração
  const second = applySnapshot(db, repos, await fetchSnap(world), { trigger: 'test' });
  assert.equal(second.stats.inserted, 0);
  assert.equal(second.stats.updated, 0);
  assert.equal(second.stats.unchanged, 3);
  assert.equal(repos.sync.changes(second.syncRunId).length, 0);

  // transferência: o goleiro vai do clube B para o A
  world.players.Q900000101.career.push({ team: CLUB_A, start: '2026-08-01' });
  world.players.Q900000101.career[0].end = '2026-07-31';
  const third = applySnapshot(db, repos, await fetchSnap(world), { trigger: 'test' });
  assert.equal(third.stats.updated, 1);
  const changes = repos.sync.changes(third.syncRunId);
  assert.deepEqual(changes.map((c) => [c.field, c.old_value, c.new_value]), [['team_id', `fbt_wd_${CLUB_B}`, `fbt_wd_${CLUB_A}`]]);

  // jogador some da fonte (saiu das ligas importadas): desativado, não apagado
  const card = demoCard(repos, 'football', repos.players.get('fbp_wikidata_Q900000100'));
  world.players.Q900000100.career.push({ team: 'Q900000099', start: '2026-09-01' });
  const fourth = applySnapshot(db, repos, await fetchSnap(world), { trigger: 'test' });
  assert.equal(fourth.stats.deactivated, 1);
  const gone = repos.players.get('fbp_wikidata_Q900000100');
  assert.ok(gone, 'o jogador continua no banco');
  assert.equal(gone.is_active, 0);
  assert.equal(repos.cards.get(card.id).overall, 80, 'a carta do jogador desativado continua');
  assert.equal(repos.sync.changes(fourth.syncRunId).find((c) => c.change_type === 'deactivate').entity_id, gone.id);

  // volta para a liga: reativado e registrado no histórico
  world.players.Q900000100.career.push({ team: CLUB_B, start: '2026-11-01' });
  const fifth = applySnapshot(db, repos, await fetchSnap(world), { trigger: 'test' });
  assert.equal(fifth.stats.reactivated, 1);
  assert.equal(repos.players.get(gone.id).is_active, 1);
  assert.ok(repos.players.history(gone.id).length >= 4);
  db.close();
});

test('applySnapshot rejeita snapshot inválido sem gravar nada', async () => {
  const { db, repos } = await memoryDb();
  assert.throws(() => applySnapshot(db, repos, { format: 'outro' }), /não é um snapshot/);
  const snap = await fetchSnap(makeWorld());
  snap.players.push({ ...snap.players[0] });
  assert.throws(() => applySnapshot(db, repos, snap), /duplicado/);
  assert.equal(repos.players.count('football'), 0);
  assert.equal(repos.sync.list().length, 0);
  db.close();
});
