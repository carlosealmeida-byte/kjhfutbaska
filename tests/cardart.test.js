// Importação local de artes de carta (pasta do usuário): ligação por nome, mapa CSV,
// ambíguos, repetidas, modo teste, escolha pelo overall e remoção. Sem rede.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parseArtName, importCardArt, readMap, artsOf, pickArt, removeCardArt, normalizeText } from '../server/images/cardart.js';
import { memoryDb, demoPlayer } from './helpers.js';

const PNG = (seed) => Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 1, 0, 0, 0, 1, 0x80, 8, 6, 0, 0, 0]),
  Buffer.from(`fim-${seed}`),
]);

function tmp() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'kjh-art-'));
  const src = path.join(root, 'NBA 2K27');
  fs.mkdirSync(path.join(src, 'Galaxy Opal'), { recursive: true });
  return { root, src, artDir: path.join(root, 'card-art'), cleanup: () => fs.rmSync(root, { recursive: true, force: true }) };
}

async function setup() {
  const { db, repos } = await memoryDb();
  const lebron = demoPlayer(repos, 'basketball', 1, { full_name: 'LeBron James', display_name: 'LeBron James' });
  const curry = demoPlayer(repos, 'basketball', 2, { full_name: 'Stephen Curry', display_name: 'Stephen Curry' });
  const seth = demoPlayer(repos, 'basketball', 3, { full_name: 'Seth Curry', display_name: 'Seth Curry' });
  const ja = demoPlayer(repos, 'basketball', 4, { full_name: 'Anthony Davis', display_name: 'Anthony Davis' });
  const jb = demoPlayer(repos, 'basketball', 5, { full_name: 'Anthony Davis', display_name: 'Anthony Davis', external_id: 'demo-basketball-5b' });
  return { db, repos, lebron, curry, seth, ja, jb };
}

test('nome do arquivo: texto normalizado e overall sugerido', () => {
  const a = parseArtName('Galaxy Opal/LeBronJames_99_GalaxyOpal.png');
  assert.equal(a.ovr_hint, 99);
  assert.match(a.text, /galaxy opal le bron james 99/);
  assert.match(parseArtName('LeBron James 99.png').text, /lebron james 99/);
  assert.equal(parseArtName('stephen-curry.webp').ovr_hint, null);
  assert.equal(parseArtName('Nikola Jokić 2027 card.png').ovr_hint, null, 'ano não é overall');
  assert.equal(normalizeText("Amar'e Stoudemire"), 'amare stoudemire');
});

test('importa por nome, não chuta ambíguos/desconhecidos e ignora repetidas', async () => {
  const t = tmp();
  try {
    const { db, lebron, curry } = await setup();
    fs.writeFileSync(path.join(t.src, 'Galaxy Opal', 'LeBron James 98.png'), PNG(1));
    fs.writeFileSync(path.join(t.src, 'stephen_curry_97_dark_matter.png'), PNG(2));
    fs.writeFileSync(path.join(t.src, 'Galaxy Opal', 'lebron_james_99.png'), PNG(9)); // sem a maiúscula do meio
    fs.writeFileSync(path.join(t.src, 'stephen_curry_copia.png'), PNG(2)); // mesmo conteúdo
    fs.writeFileSync(path.join(t.src, 'Anthony Davis 95.png'), PNG(3)); // dois jogadores com o mesmo nome
    fs.writeFileSync(path.join(t.src, 'Jogador Inexistente 90.png'), PNG(4));
    fs.writeFileSync(path.join(t.src, 'leia-me.txt'), 'não é imagem');

    const dry = await importCardArt(db, { sport: 'basketball', dir: t.src, artDir: t.artDir, sourceLabel: 'teste', dryRun: true });
    assert.equal(dry.importadas, 4);
    assert.equal(db.get('SELECT COUNT(*) AS n FROM card_art').n, 0, 'modo teste não grava');
    assert.equal(fs.existsSync(t.artDir), false, 'modo teste não copia');

    const r = await importCardArt(db, { sport: 'basketball', dir: t.src, artDir: t.artDir, sourceLabel: '2KDB (salvo pelo usuário)', edition: 'NBA 2K27' });
    assert.equal(r.importadas, 3);
    assert.equal(r.repetidas, 1);
    assert.equal(r.ambiguas, 1);
    assert.equal(r.nao_ligadas, 1);
    assert.ok(r.itens.find((x) => x.status === 'ambiguo').candidatos.length === 2);
    assert.ok(!r.itens.some((x) => x.arquivo.endsWith('.txt')), 'só imagens');

    const lb = artsOf(db, lebron.id);
    assert.equal(lb.length, 2);
    assert.deepEqual(lb.map((a) => a.ovr_hint).sort(), [98, 99]);
    assert.ok(lb.every((a) => a.label === 'galaxy opal'), lb.map((a) => a.label).join());
    assert.equal(lb[0].source_label, '2KDB (salvo pelo usuário)');
    assert.equal(lb[0].edition, 'NBA 2K27');
    assert.equal(lb[0].width, 256);
    assert.ok(fs.existsSync(path.join(t.artDir, lb[0].local_path)));
    assert.equal(artsOf(db, curry.id)[0].label, 'dark matter');

    const again = await importCardArt(db, { sport: 'basketball', dir: t.src, artDir: t.artDir, sourceLabel: 'x' });
    assert.equal(again.importadas, 0, 'reimportar não duplica');
    assert.equal(again.repetidas, 4);
  } finally { t.cleanup(); }
});

test('"Seth Curry" não vira "Stephen Curry" e mapa CSV resolve o resto', async () => {
  const t = tmp();
  try {
    const { db, seth, ja } = await setup();
    fs.writeFileSync(path.join(t.src, 'Seth Curry 80.png'), PNG(5));
    fs.writeFileSync(path.join(t.src, 'AD_95.png'), PNG(6));
    const mapFile = path.join(t.root, 'mapa.csv');
    fs.writeFileSync(mapFile, `arquivo;jogador\nAD_95.png;${ja.id}\n`);
    const r = await importCardArt(db, { sport: 'basketball', dir: t.src, artDir: t.artDir, sourceLabel: 'teste', map: readMap(mapFile) });
    assert.equal(r.importadas, 2);
    assert.equal(artsOf(db, seth.id).length, 1);
    const ad = artsOf(db, ja.id)[0];
    assert.equal(ad.match_method, 'mapa');
    assert.equal(ad.ovr_hint, 95);
  } finally { t.cleanup(); }
});

test('escolha da arte pelo overall da carta e remoção apaga as cópias', async () => {
  assert.equal(pickArt([], 90), null);
  const arts = [{ id: 3, ovr_hint: 95 }, { id: 2, ovr_hint: 90 }, { id: 1, ovr_hint: null }];
  assert.equal(pickArt(arts, 90).id, 2);
  assert.equal(pickArt(arts, 80).id, 3, 'sem igual: a mais recente');

  const t = tmp();
  try {
    const { db } = await setup();
    fs.writeFileSync(path.join(t.src, 'LeBron James 98.png'), PNG(7));
    fs.writeFileSync(path.join(t.src, 'Stephen Curry 97.png'), PNG(8));
    await importCardArt(db, { sport: 'basketball', dir: t.src, artDir: t.artDir, sourceLabel: 'teste' });
    const files = () => fs.readdirSync(path.join(t.artDir, 'basketball')).length;
    assert.equal(files(), 2);
    const one = db.get('SELECT id FROM card_art LIMIT 1').id;
    assert.equal(removeCardArt(db, { artDir: t.artDir, id: one }), 1);
    assert.equal(files(), 1);
    assert.equal(removeCardArt(db, { artDir: t.artDir, sport: 'basketball' }), 1);
    assert.equal(files(), 0);
    await assert.rejects(importCardArt(db, { sport: 'basketball', dir: path.join(t.root, 'nada'), artDir: t.artDir, sourceLabel: 'x' }), /Pasta não encontrada/);
  } finally { t.cleanup(); }
});
