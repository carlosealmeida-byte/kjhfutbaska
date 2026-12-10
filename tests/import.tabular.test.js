// Importação manual CSV/JSON com fonte e licença declaradas.
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseCsv, parseTable, normalizeRows, importPlayersTable } from '../server/import/tabular.js';
import { memoryDb } from './helpers.js';

const SOURCE = { id: 'user_planilha_teste', name: 'Planilha de teste', license: 'dados de teste criados para o teste automatizado' };

test('parseCsv lida com aspas, aspas escapadas, ; como separador e CRLF', () => {
  const rows = parseCsv('﻿external_id;full_name;team\r\n1;"Nome; com ponto e vírgula";"Time ""Teste"""\r\n2;Outro;\r\n');
  assert.deepEqual(rows, [
    { external_id: '1', full_name: 'Nome; com ponto e vírgula', team: 'Time "Teste"' },
    { external_id: '2', full_name: 'Outro', team: '' },
  ]);
  assert.throws(() => parseCsv('a,b\n"x,1'), /aspas/);
  assert.deepEqual(parseTable('[{"external_id":"1"}]'), [{ external_id: '1' }]);
  assert.deepEqual(parseTable('{"players":[{"external_id":"2"}]}'), [{ external_id: '2' }]);
});

test('normalizeRows valida posições, datas, faixas e duplicatas', () => {
  const { rows, errors } = normalizeRows('basketball', [
    { external_id: 'a1', full_name: 'Teste A', primary_position: 'pg', positions: 'PG|SG', height_cm: '191' },
    { external_id: 'a2', full_name: 'Teste B', primary_position: 'ATA' },
    { external_id: 'a3', full_name: 'Teste C', birth_date: '01/02/2000' },
    { external_id: 'a1', full_name: 'Repetido' },
    { external_id: 'a5', full_name: 'Teste E', height_cm: '400' },
    { external_id: '', full_name: 'Sem id' },
  ]);
  assert.equal(rows.length, 1);
  assert.deepEqual(rows[0].positions, ['PG', 'SG']);
  assert.deepEqual(errors.map((e) => e.line), [3, 4, 5, 6, 7]);
});

test('importPlayersTable grava com fonte rastreável, é idempotente e registra alterações', async () => {
  const { db, repos } = await memoryDb();
  const csv = 'external_id,full_name,nation,team,league,primary_position,height_cm\nt1,Teste Um,Brasil,Time Teste,Liga Teste,ATA,180\nt2,Teste Dois,BR,Time Teste,Liga Teste,GOL,190\n';
  const first = importPlayersTable(db, repos, csv, { sport: 'football', source: SOURCE, trigger: 'test' });
  assert.equal(first.stats.inserted, 2);
  const src = repos.catalog.getDataSource('user_planilha_teste');
  assert.equal(src.kind, 'user');
  assert.equal(src.license, SOURCE.license);
  const p = repos.players.get('fbp_user_planilha_teste_t1');
  assert.equal(p.source_id, 'user_planilha_teste');
  assert.equal(p.is_demo, 0);
  assert.ok(p.team_id);
  // "Brasil" e "BR" não existem ainda: a primeira cria a nação; "BR" (iso2 ausente) cria outra
  assert.ok(p.nation_id);

  const again = importPlayersTable(db, repos, csv, { sport: 'football', source: SOURCE, trigger: 'test' });
  assert.equal(again.stats.unchanged, 2);
  assert.equal(repos.sync.changes(again.syncRunId).length, 0);

  const changed = importPlayersTable(db, repos, csv.replace('180', '181'), { sport: 'football', source: SOURCE, trigger: 'test', deactivateMissing: false });
  assert.deepEqual(repos.sync.changes(changed.syncRunId).map((c) => c.field), ['height_cm']);

  const onlyOne = importPlayersTable(db, repos, 'external_id,full_name\nt1,Teste Um\n', { sport: 'football', source: SOURCE, trigger: 'test', deactivateMissing: true });
  assert.equal(onlyOne.stats.deactivated, 1);
  assert.equal(repos.players.get('fbp_user_planilha_teste_t2').is_active, 0);
  db.close();
});

test('importPlayersTable: tudo ou nada e licença obrigatória', async () => {
  const { db, repos } = await memoryDb();
  const bad = 'external_id,full_name,primary_position\nx1,Ok,ATA\nx2,Ruim,XYZ\n';
  assert.throws(() => importPlayersTable(db, repos, bad, { sport: 'football', source: SOURCE }), (e) => e.details?.[0]?.line === 3);
  assert.equal(repos.players.count('football'), 0);
  const partial = importPlayersTable(db, repos, bad, { sport: 'football', source: SOURCE, allowPartial: true });
  assert.equal(partial.stats.inserted, 1);
  assert.equal(repos.sync.get(partial.syncRunId).status, 'partial');
  assert.throws(() => importPlayersTable(db, repos, bad, { sport: 'football', source: { ...SOURCE, license: '' } }), /licença/);
  assert.throws(() => importPlayersTable(db, repos, bad, { sport: 'football', source: { ...SOURCE, id: 'wikidata' } }), /id de fonte/);
  db.close();
});
