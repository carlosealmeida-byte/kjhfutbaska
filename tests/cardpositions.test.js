// Posições dos jogadores pelas cartas baixadas pela extensão (cartas.json). Sem rede.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { positionsOfCard, syncCardPositions, applyCardPositions } from '../server/images/cardpositions.js';
import { generateBaseCards } from '../server/cards/generate.js';
import { memoryDb, demoPlayer } from './helpers.js';

function downloads(lists) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'kjh-pos-'));
  for (const [game, cartas] of Object.entries(lists)) {
    fs.mkdirSync(path.join(root, game), { recursive: true });
    fs.writeFileSync(path.join(root, game, 'cartas.json'), '\uFEFF' + JSON.stringify({ jogo: game, cartas }));
  }
  return { root, cleanup: () => fs.rmSync(root, { recursive: true, force: true }) };
}
const card = (nome, overall, pos, extra = {}) => ({ nome, overall, stats: { 'posição': pos, ...extra } });
const quiet = () => {};

test('posições da carta nos códigos do jogo', () => {
  assert.deepEqual(positionsOfCard('basketball', { 'posição': 'PG/SG' }), ['PG', 'SG']);
  assert.deepEqual(positionsOfCard('basketball', { 'posição': 'PF / C' }), ['PF', 'C']);
  assert.deepEqual(positionsOfCard('basketball', { 'posição': 'G' }), []);
  assert.deepEqual(positionsOfCard('football', { 'posição': 'LE', 'outras posições': 'ZAG ME' }), ['LE', 'ZAG', 'ME']);
  assert.deepEqual(positionsOfCard('football', { 'posição': 'ADE', 'outras posições': 'MCE LE' }), ['LE', 'MC']);
  assert.deepEqual(positionsOfCard('basketball', null), []);
});

test('jogo mais novo vale, posição mais comum vence, e só refaz quando muda', async () => {
  const { db, repos } = await memoryDb();
  const lebron = demoPlayer(repos, 'basketball', 1, { full_name: 'LeBron James', display_name: 'LeBron James' });
  const curry = demoPlayer(repos, 'basketball', 2, { full_name: 'Stephen Curry', display_name: 'Stephen Curry' });
  const ja = demoPlayer(repos, 'basketball', 3, { full_name: 'Ja Morant', display_name: 'Ja Morant' });
  const d = downloads({
    'NBA 2K27': [
      card('LeBron James', 99, 'PF/C'), card('LeBron James', 90, 'SF/PF'), card('LeBron James', 95, 'SF/PF'),
      card('Fulano Que Nao Existe', 80, 'PG'),
    ],
    'NBA 2K26': [card('LeBron James', 88, 'PG'), card('Stephen Curry', 90, 'PG/SG')],
    'Outra pasta': [card('Ja Morant', 90, 'C')],
  });
  try {
    const got = syncCardPositions(db, { downloadsDir: d.root, log: quiet });
    assert.equal(got.length, 1);
    assert.equal(got[0].jogadores, 2);
    assert.equal(got[0].nao_ligadas, 1, 'nome sem jogador no jogo fica de fora');
    const pl = (id) => db.get('SELECT primary_position, positions_json FROM players WHERE id = ?', [id]);
    assert.deepEqual({ ...pl(lebron.id) }, { primary_position: 'SF', positions_json: JSON.stringify(['SF', 'PF', 'C']) }, '2K27 (mais novo) e SF (2 de 3 cartas)');
    assert.equal(pl(curry.id).primary_position, 'PG', 'só tem carta no 2K26: vale o 2K26');
    assert.deepEqual(JSON.parse(pl(curry.id).positions_json), ['PG', 'SG']);
    assert.equal(pl(ja.id).primary_position, 'PG', 'pasta que não é de jogo não conta');
    const row = db.get('SELECT edition, cards_count FROM player_card_positions WHERE player_id = ?', [lebron.id]);
    assert.equal(row.edition, 'NBA 2K27');
    assert.equal(row.cards_count, 3);

    assert.deepEqual(syncCardPositions(db, { downloadsDir: d.root, log: quiet }), [], 'nada mudou: não refaz');

    // a atualização dos elencos reescreve a posição; aplicar (e gerar as cartas) põe a das cartas de volta
    db.run("UPDATE players SET primary_position = 'PG', positions_json = '[\"PG\"]' WHERE id = ?", [lebron.id]);
    assert.equal(applyCardPositions(db, 'basketball'), 1);
    assert.equal(pl(lebron.id).primary_position, 'SF');
    db.run("UPDATE players SET primary_position = 'PG' WHERE id = ?", [lebron.id]);
    generateBaseCards(db, repos, 'basketball', { trigger: 'test' });
    assert.equal(pl(lebron.id).primary_position, 'SF', 'gerar as cartas base reaplica as posições das cartas');
  } finally {
    d.cleanup();
  }
});

test('futebol: posições do fut.gg viram as do jogo', async () => {
  const { db, repos } = await memoryDb();
  const p = demoPlayer(repos, 'football', 1, { full_name: 'Alexia Putellas', display_name: 'Alexia Putellas' });
  const d = downloads({ 'FC 27': [card('Alexia Putellas', 91, 'MCE', { 'outras posições': 'MEI ATA' })] });
  try {
    syncCardPositions(db, { downloadsDir: d.root, log: quiet });
    const r = db.get('SELECT primary_position, positions_json FROM players WHERE id = ?', [p.id]);
    assert.equal(r.primary_position, 'MC');
    assert.deepEqual(JSON.parse(r.positions_json), ['MC', 'MEI', 'ATA']);
  } finally {
    d.cleanup();
  }
});
