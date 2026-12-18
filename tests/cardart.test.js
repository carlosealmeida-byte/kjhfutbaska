// Importação local de artes de carta (pasta do usuário): ligação por nome, mapa CSV,
// ambíguos, repetidas, modo teste, escolha pelo overall e remoção. Sem rede.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { parseArtName, importCardArt, readMap, artsOf, pickArt, removeCardArt, normalizeText, readCardList, autoImportInbox, autoImportDownloads, sportOfGameFolder, manageData, searchPlayers, linkPending, artChoices, chooseArt } from '../server/images/cardart.js';
import { cardViewer } from '../server/cards/view.js';
import { memoryDb, demoPlayer, demoCard } from './helpers.js';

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
  // carta 100 (existe no 2K): o overall 100 é lido do nome; o id grande do fim não é overall
  assert.equal(parseArtName('Zach Edey - 100 - 2761632.webp').ovr_hint, 100);
  assert.equal(parseArtName('Jrue Holiday - 100 - 512.webp').ovr_hint, 100);
  assert.equal(parseArtName('LeBron James - 95 - 77.png').ovr_hint, 95, 'o número do fim é o id, não o overall');
  assert.equal(readCardList('nome;overall;carta;arquivo\nZach Edey;100;Dark Matter;z.png').get('z.png')?.overall ?? [...readCardList('nome;overall;carta;arquivo\nZach Edey;100;Dark Matter;z.png').values()][0].overall, 100);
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
  assert.equal(pickArt(arts, 80).id, 2, 'sem igual: a de overall mais perto');
  assert.equal(pickArt([{ id: 5, ovr_hint: null }, { id: 4, ovr_hint: null }], 80).id, 5, 'sem overall: a mais recente');
  assert.equal(pickArt([{ id: 1, ovr_hint: 86 }, { id: 2, ovr_hint: 90 }], 88).id, 2, 'empate: a maior');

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

// .zip mínimo ("stored" e "deflate") para os testes
function crc32(buf) {
  let c = ~0;
  for (const b of buf) { c ^= b; for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1)); }
  return ~c >>> 0;
}
function makeZip(files) {
  const locals = [], cens = [];
  let off = 0;
  for (const [i, [name, data]] of files.entries()) {
    const deflate = i % 2 === 1;
    const body = deflate ? zlib.deflateRawSync(data) : data;
    const n = Buffer.from(name, 'utf8');
    const lh = Buffer.alloc(30); lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt16LE(0x800, 6); lh.writeUInt16LE(deflate ? 8 : 0, 8);
    lh.writeUInt32LE(crc32(data), 14); lh.writeUInt32LE(body.length, 18); lh.writeUInt32LE(data.length, 22); lh.writeUInt16LE(n.length, 26);
    const ch = Buffer.alloc(46); ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(20, 4); ch.writeUInt16LE(20, 6); ch.writeUInt16LE(0x800, 8); ch.writeUInt16LE(deflate ? 8 : 0, 10);
    ch.writeUInt32LE(crc32(data), 16); ch.writeUInt32LE(body.length, 20); ch.writeUInt32LE(data.length, 24); ch.writeUInt16LE(n.length, 28); ch.writeUInt32LE(off, 42);
    locals.push(lh, n, body); cens.push(ch, n);
    off += 30 + n.length + body.length;
  }
  const cd = Buffer.concat(cens);
  const end = Buffer.alloc(22); end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(off, 16);
  return Buffer.concat([...locals, cd, end]);
}

test('lista cartas.csv: nome, overall e nome da carta pelo arquivo (extensão diferente)', () => {
  const m = readCardList('\uFEFFid;nome;overall;carta;arquivo\n"1";"LeBron James";"98";"Season 2 / Fright";"LeBron James - 98 - 1.png"\n');
  assert.deepEqual(m.get('lebron james - 98 - 1'), { nome: 'LeBron James', overall: 98, carta: 'Season 2 / Fright', posicao: null });
  assert.equal(readCardList('a;b\n1;2').size, 0, 'sem coluna arquivo: ignora');
});

test('importa direto do .zip, usa o cartas.csv e a importação automática roda uma vez só', async () => {
  const t = tmp();
  try {
    const { db, lebron, curry } = await setup();
    const csv = 'id;nome;overall;carta;arquivo\n"7";"LeBron James";"97";"Season 2 / Fright";"LeBron James - 97 - 7.png"\n';
    const zip = makeZip([
      ['NBA 2K27/', Buffer.alloc(0)],
      ['NBA 2K27/LeBron James - 97 - 7.webp', PNG(11)],
      ['NBA 2K27/Stephen Curry - 99 - 8.webp', PNG(12)],
      ['NBA 2K27/Fulana WNBA - 90 - 9.webp', PNG(13)],
      ['NBA 2K27/cartas.csv', Buffer.from(csv)],
    ]);
    const inbox = path.join(t.root, 'minhas-cartas');
    fs.mkdirSync(path.join(inbox, 'basquete'), { recursive: true });
    fs.writeFileSync(path.join(inbox, 'basquete', 'NBA 2K27.zip'), zip);
    const logs = [];
    const got = await autoImportInbox(db, { inboxDir: inbox, artDir: t.artDir, log: (x) => logs.push(x) });
    assert.equal(got.length, 1);
    assert.equal(got[0].importadas, 2);
    assert.equal(got[0].nao_ligadas, 1, 'jogador que não existe no jogo fica de fora');
    const lb = artsOf(db, lebron.id)[0];
    assert.equal(lb.label, 'Season 2 / Fright');
    assert.equal(lb.ovr_hint, 97);
    assert.equal(lb.edition, 'NBA 2K27');
    assert.match(lb.source_label, /minhas-cartas/);
    assert.equal(fs.readFileSync(path.join(t.artDir, lb.local_path)).toString('latin1').slice(-6), 'fim-11', 'conteúdo do .zip (stored) intacto');
    assert.equal(fs.readFileSync(path.join(t.artDir, artsOf(db, curry.id)[0].local_path)).toString('latin1').slice(-6), 'fim-12', 'conteúdo do .zip (deflate) intacto');
    assert.ok(fs.existsSync(path.join(inbox, 'futebol')), 'cria a pasta do futebol');
    assert.equal((await autoImportInbox(db, { inboxDir: inbox, artDir: t.artDir, log: () => {} })).length, 0, 'segunda vez: nada a fazer');
    assert.equal(db.get('SELECT COUNT(*) AS n FROM card_art').n, 2);
    // histórico para a tela "Artes": um registro, com o arquivo sem jogador listado para revisar
    const m = manageData(db, { sport: 'basketball' });
    assert.equal(m.importing.running, false, 'terminou: nada em andamento');
    assert.equal(m.history.length, 1);
    assert.equal(m.history[0].importadas, 2);
    assert.deepEqual(m.history[0].pending.map((x) => x.arquivo ?? x.file ?? x.nome ?? JSON.stringify(x)).some((x) => /Fulana/.test(x)), true);
    assert.equal(m.total, 2);
    assert.equal(manageData(db, { sport: 'basketball', q: 'lebron' }).arts.length, 1);
    // ligar à mão o arquivo pendente: importa da origem e some da revisão; a ligação fica para a próxima vez
    const fulana = m.history[0].pending.find((x) => /Fulana/.test(x.arquivo)).arquivo;
    assert.equal(searchPlayers(db, 'basketball', 'curr').some((p) => p.id === curry.id), true);
    const out = await linkPending(db, { artDir: t.artDir, importId: m.history[0].id, arquivo: fulana, playerId: curry.id });
    assert.equal(out.imported, true);
    assert.equal(artsOf(db, curry.id).length, 2);
    assert.equal(manageData(db, { sport: 'basketball' }).history[0].pending.length, 0);
    await assert.rejects(linkPending(db, { artDir: t.artDir, importId: m.history[0].id, arquivo: fulana, playerId: curry.id }), /não está pendente/);
    db.run('DELETE FROM card_art WHERE player_id = ? AND original_name = ?', [curry.id, fulana]);
    assert.deepEqual(await autoImportInbox(db, { inboxDir: path.join(t.root, 'nao-existe'), artDir: t.artDir }), []);
  } finally { t.cleanup(); }
});

test('pasta de jogo da extensão: NBA 2K → basquete, FC → futebol, o resto fica de fora', () => {
  assert.equal(sportOfGameFolder('NBA 2K27'), 'basketball');
  assert.equal(sportOfGameFolder('NBA 2K20'), 'basketball');
  assert.equal(sportOfGameFolder('FC 27'), 'football');
  assert.equal(sportOfGameFolder('Outros'), null);
  assert.equal(sportOfGameFolder('fotos da viagem'), null);
});

test('cartas.csv: linha de carta repetida não muda a carta original', () => {
  const csv = 'id;nome;overall;carta;arquivo;repetida\n'
    + '"1";"Kawhi Leonard";"96";"Season 3";"Kawhi Leonard - 96 - 1.webp";""\n'
    + '"2";"Kawhi Leonard";"95";"Season 2";"Kawhi Leonard - 96 - 1.webp";"sim"\n';
  assert.deepEqual(readCardList(csv).get('kawhi leonard - 96 - 1'), { nome: 'Kawhi Leonard', overall: 96, carta: 'Season 3', posicao: null });
});

test('lê direto a pasta da extensão (Downloads/2kdb-cartas) e só importa o que é novo', async () => {
  const t = tmp();
  try {
    const { db, lebron, curry } = await setup();
    const dl = path.join(t.root, '2kdb-cartas');
    fs.mkdirSync(path.join(dl, 'NBA 2K27'), { recursive: true });
    fs.mkdirSync(path.join(dl, 'Outros'), { recursive: true });
    fs.writeFileSync(path.join(dl, 'NBA 2K27', 'LeBron James - 97 - 7.webp'), PNG(21));
    fs.writeFileSync(path.join(dl, 'NBA 2K27', 'cartas.csv'), 'id;nome;overall;carta;arquivo\n"7";"LeBron James";"97";"Season 3";"LeBron James - 97 - 7.webp"\n');
    fs.writeFileSync(path.join(dl, 'Outros', 'Stephen Curry - 99 - 8.webp'), PNG(22));
    const logs = [];
    const got = await autoImportDownloads(db, { downloadsDir: dl, artDir: t.artDir, log: (x) => logs.push(x) });
    assert.equal(got.length, 1, 'só a pasta de jogo');
    assert.equal(got[0].importadas, 1);
    const lb = artsOf(db, lebron.id)[0];
    assert.equal(lb.edition, 'NBA 2K27');
    assert.equal(lb.label, 'Season 3');
    assert.match(lb.source_label, /extensão/);
    assert.equal(artsOf(db, curry.id).length, 0, 'pasta "Outros" fica de fora');
    assert.equal((await autoImportDownloads(db, { downloadsDir: dl, artDir: t.artDir, log: () => {} })).length, 0, 'nada mudou: nada a fazer');
    // a extensão baixou mais cartas na mesma pasta: entra só a nova
    fs.writeFileSync(path.join(dl, 'NBA 2K27', 'Stephen Curry - 99 - 8.webp'), PNG(23));
    const again = await autoImportDownloads(db, { downloadsDir: dl, artDir: t.artDir, log: () => {} });
    assert.equal(again.length, 1);
    assert.equal(again[0].importadas, 1);
    assert.equal(again[0].repetidas, 1, 'a do LeBron já estava');
    assert.equal(artsOf(db, curry.id).length, 1);
    assert.deepEqual(await autoImportDownloads(db, { downloadsDir: path.join(t.root, 'nao-existe'), artDir: t.artDir }), []);
    assert.deepEqual(await autoImportDownloads(db, { downloadsDir: '', artDir: t.artDir }), [], 'vazio = desligado');
  } finally { t.cleanup(); }
});

test('escolha manual da arte: vale por cima da automática, só arte do mesmo jogador, volta ao automático', async () => {
  const t = tmp();
  try {
    const { db, repos } = await setup();
    fs.writeFileSync(path.join(t.src, 'LeBron James 98.png'), PNG(11));
    fs.writeFileSync(path.join(t.src, 'LeBron James 95.png'), PNG(12));
    fs.writeFileSync(path.join(t.src, 'Stephen Curry 97.png'), PNG(13));
    await importCardArt(db, { sport: 'basketball', dir: t.src, artDir: t.artDir, sourceLabel: 'teste' });
    const lebronId = db.get("SELECT id FROM players WHERE display_name = 'LeBron James'").id;
    const card = demoCard(repos, 'basketball', repos.players.get(lebronId), { overall: 98 });
    const id = (ovr) => db.get('SELECT id FROM card_art WHERE player_id = ? AND ovr_hint = ?', [lebronId, ovr]).id;
    const shown = () => cardViewer(repos, db)(repos.cards.get(card.id)).art;
    assert.deepEqual([shown().id, shown().chosen, shown().options], [id(98), false, 2]);
    let ch = artChoices(db, card.id);
    assert.deepEqual([ch.chosen_id, ch.auto_id, ch.arts.length], [null, id(98), 2]);
    ch = chooseArt(db, card.id, id(95));
    assert.equal(ch.chosen_id, id(95));
    assert.deepEqual([shown().id, shown().chosen], [id(95), true]);
    const curryArt = db.get("SELECT a.id FROM card_art a JOIN players p ON p.id = a.player_id WHERE p.display_name = 'Stephen Curry'").id;
    assert.throws(() => chooseArt(db, card.id, curryArt), /outro jogador/);
    assert.throws(() => chooseArt(db, card.id, 9999), /Arte não encontrada/);
    assert.throws(() => chooseArt(db, 'nada', id(95)), /Carta não encontrada/);
    assert.equal(chooseArt(db, card.id, null).chosen_id, null);
    assert.equal(shown().id, id(98));
    // apagar a arte escolhida apaga a escolha e a carta volta ao automático
    chooseArt(db, card.id, id(95));
    removeCardArt(db, { artDir: t.artDir, id: id(95) });
    assert.equal(artChoices(db, card.id).chosen_id, null);
    assert.equal(shown().id, id(98));
  } finally { t.cleanup(); }
});

test('posição pela carta: coluna posicao do cartas.csv vale no draft, no time e na tela da carta', async () => {
  const { parsePositions, cardPositionsByArt } = await import('../server/images/cardart.js');
  assert.deepEqual(parsePositions('basketball', 'SF/PF'), ['SF', 'PF']);
  assert.deepEqual(parsePositions('basketball', 'pg, sg'), ['PG', 'SG']);
  assert.deepEqual(parsePositions('football', 'CAM'), ['MEI']);
  assert.deepEqual(parsePositions('football', 'ST / LW'), ['ATA', 'PE']);
  assert.equal(parsePositions('basketball', 'xyz'), null);
  const t = tmp();
  try {
    const { db, repos } = await setup();
    const lebronId = db.get("SELECT id FROM players WHERE display_name = 'LeBron James'").id;
    const card = demoCard(repos, 'basketball', repos.players.get(lebronId), { overall: 98, position: 'PG' });
    fs.writeFileSync(path.join(t.src, 'LeBron James - 98 - 1.png'), PNG(21));
    // primeira importação sem a coluna: vale a posição do banco
    fs.writeFileSync(path.join(t.src, 'cartas.csv'), 'id;nome;overall;carta;arquivo\n1;LeBron James;98;Série 1;LeBron James - 98 - 1.png\n');
    await importCardArt(db, { sport: 'basketball', dir: t.src, artDir: t.artDir, sourceLabel: 'teste' });
    const view = () => cardViewer(repos, db)(repos.cards.get(card.id));
    assert.equal(view().position, 'PG');
    // a extensão nova baixa a lista com a posição da carta: a mesma imagem ganha a posição
    fs.writeFileSync(path.join(t.src, 'cartas.csv'), 'id;nome;overall;carta;arquivo;repetida;posicao\n1;LeBron James;98;Série 1;LeBron James - 98 - 1.png;;SF/PF\n');
    const r = await importCardArt(db, { sport: 'basketball', dir: t.src, artDir: t.artDir, sourceLabel: 'teste' });
    assert.equal(r.posicoes, 1);
    await new Promise((ok) => setTimeout(ok, 2100)); // o mapa de posições é relido a cada 2 s
    const v = view();
    assert.deepEqual([v.position, v.alt_positions, v.position_from_art, v.db_position], ['SF', ['PF'], true, 'PG']);
    assert.deepEqual(cardPositionsByArt(db)({ id: card.id, player_id: lebronId, overall: 98 }), ['SF', 'PF']);
    // filtro de posição da tela de cartas: a carta aparece em SF (da arte) e não mais em PG (do banco)
    const { positionFilterByArt } = await import('../server/images/cardart.js');
    const ids = (pos) => repos.cards.search('basketball', { position: pos, positionByArt: positionFilterByArt(db, 'basketball', pos), limit: 500 }).cards.map((c) => c.id);
    assert.ok(ids('SF').includes(card.id), 'aparece pela posição da arte');
    assert.ok(!ids('PG').includes(card.id), 'não aparece mais pela posição do banco');
    const otherPg = repos.cards.search('basketball', { position: 'PG', limit: 500 }).cards.filter((c) => c.player_id !== lebronId);
    if (otherPg.length) assert.ok(ids('PG').includes(otherPg[0].id), 'quem não tem posição na arte segue a do banco');
  } finally { t.cleanup(); }
});

test('fase 2a: arte com overall vira carta própria (tier pelo overall no basquete, posição e categoria da carta)', async () => {
  const { syncArtCards } = await import('../server/cards/fromArt.js');
  const { artOnlyClause, setArtOnlyMode } = await import('../server/images/cardart.js');
  const t = tmp();
  try {
    const { db, repos } = await setup();
    const lebronId = db.get("SELECT id FROM players WHERE display_name = 'LeBron James'").id;
    const base = demoCard(repos, 'basketball', repos.players.get(lebronId), { overall: 85, position: 'SF' });
    fs.writeFileSync(path.join(t.src, 'LeBron James - 93 - 1.png'), PNG(31));
    fs.writeFileSync(path.join(t.src, 'cartas.csv'), 'id;nome;overall;carta;arquivo;repetida;posicao\n1;LeBron James;93;Galaxy Opal Season 3;LeBron James - 93 - 1.png;;PF/C\n');
    await importCardArt(db, { sport: 'basketball', dir: t.src, artDir: t.artDir, sourceLabel: 'teste', edition: 'NBA 2K27' });
    const r = syncArtCards(db, repos, 'basketball');
    assert.equal(r.created, 1);
    const art = db.get('SELECT * FROM card_art WHERE player_id = ?', [lebronId]);
    const c = repos.cards.get(art.card_id);
    assert.deepEqual([c.overall, c.kind, c.origin, c.position, c.alt_positions, c.card_series, c.parent_card_id], [93, 'imported', 'community', 'PF', ['C'], 'Galaxy Opal Season 3', base.id]);
    assert.equal(c.rarity_id, repos.catalog.basketballTierForOverall(93).id, 'tier pelo overall, como no MyTEAM');
    assert.ok(Object.values(c.attributes).every((v) => v >= 1 && v <= 99));
    assert.equal(c.attributes.three_point ?? c.attributes[Object.keys(c.attributes)[0]], Math.min(99, (base.attributes.three_point ?? base.attributes[Object.keys(base.attributes)[0]]) + 8), 'atributos da base + diferença de overall');
    assert.equal(repos.cards.get(base.id).overall, 85, 'a carta estimada não muda');
    // a carta nova mostra a arte; a estimada não (a arte é da outra carta)
    const view = cardViewer(repos, db);
    assert.equal(view(repos.cards.get(c.id)).art?.id, art.id);
    assert.equal(view(repos.cards.get(base.id)).art, null);
    // só com foto: aparece a versão da arte, não a estimada
    setArtOnlyMode(db, 'sempre');
    const shown = db.all(`SELECT c.id FROM cards c WHERE c.sport = 'basketball' AND c.player_id = ?${artOnlyClause(db, 'basketball', 'c.player_id', 'c.overall')}`, [lebronId]).map((x) => x.id);
    assert.deepEqual(shown, [c.id]);
    // rodar de novo não duplica
    assert.equal(syncArtCards(db, repos, 'basketball').created, 0);
  } finally { t.cleanup(); }
});

test('fase 2a no futebol: categoria que bate com uma raridade (Herói) usa ela; a que não bate guarda o nome da série', async () => {
  const { syncArtCards } = await import('../server/cards/fromArt.js');
  const t = tmp();
  try {
    const { db, repos } = await setup();
    const veiga = demoPlayer(repos, 'football', 77, { full_name: 'Renato Veiga', display_name: 'Renato Veiga' });
    const ze = demoPlayer(repos, 'football', 78, { full_name: 'Ze Heroi', display_name: 'Ze Heroi' });
    demoCard(repos, 'football', veiga, { overall: 83, position: 'ZAG' });
    demoCard(repos, 'football', ze, { overall: 80 });
    const src = path.join(t.root, 'FC 27');
    fs.mkdirSync(src, { recursive: true });
    fs.writeFileSync(path.join(src, 'Renato Veiga - 84 - 5.webp'), PNG(41));
    fs.writeFileSync(path.join(src, 'Ze Heroi - 88 - 6.webp'), PNG(42));
    fs.writeFileSync(path.join(src, 'cartas.csv'), 'id;nome;overall;carta;arquivo;repetida;posicao\n5;Renato Veiga;84;Destino à Glória;Renato Veiga - 84 - 5.webp;;ZAG\n6;Ze Heroi;88;Herói;Ze Heroi - 88 - 6.webp;;ST\n');
    await importCardArt(db, { sport: 'football', dir: src, artDir: t.artDir, sourceLabel: 'teste', edition: 'FC 27' });
    assert.equal(syncArtCards(db, repos, 'football').created, 2);
    const cardOf = (pid) => repos.cards.get(db.get('SELECT card_id FROM card_art WHERE player_id = ?', [pid]).card_id);
    const v = cardOf(veiga.id), z = cardOf(ze.id);
    assert.deepEqual([v.overall, v.card_series, v.version_label], [84, 'Destino à Glória', 'Destino à Glória']);
    assert.notEqual(v.rarity_id, 'fb_heroi');
    // categoria nova ganha raridade própria (decisão de 18/12/2026), com nome e visual próprios
    assert.equal(v.rarity_id, 'fb_cat_destino_a_gloria');
    const rar = repos.catalog.getRarity(v.rarity_id);
    assert.deepEqual([rar.name, rar.category, rar.visual.generated], ['Destino à Glória', 'event', true]);
    assert.match(rar.visual.colors.primary, /^#[0-9a-f]{6}$/);
    // a mesma categoria em outra carta reaproveita a raridade (não cria outra)
    const { ensureCategoryRarity, categoryVisual } = await import('../server/cards/fromArt.js');
    assert.equal(ensureCategoryRarity(db, repos, 'Destino  à Glória'), v.rarity_id);
    assert.deepEqual(categoryVisual('Destino à Glória'), rar.visual, 'visual sempre igual para o mesmo nome');
    assert.deepEqual([z.overall, z.rarity_id, z.position], [88, 'fb_heroi', 'ATA']);
  } finally { t.cleanup(); }
});


test('futebol: tipo comum ("Raro") vai para Bronze/Prata/Ouro pelo overall, entra no pacote Bronze e corrige as cartas antigas', async () => {
  const { syncArtCards, isBaseLabel, ensureCategoryRarity } = await import('../server/cards/fromArt.js');
  const { setArtOnlyMode } = await import('../server/images/cardart.js');
  const { poolFor } = await import('../server/packs/engine.js');
  assert.ok(isBaseLabel('Raro') && isBaseLabel('ouro raro') && isBaseLabel('Rare') && !isBaseLabel('Seleção da Semana'));
  const t = tmp();
  try {
    const { db, repos } = await setup();
    const a = demoPlayer(repos, 'football', 60, { full_name: 'Abel Bronzeado', display_name: 'Abel Bronzeado' });
    const b = demoPlayer(repos, 'football', 70, { full_name: 'Beto Prateado', display_name: 'Beto Prateado' });
    demoCard(repos, 'football', a, { overall: 60 });
    const baseB = demoCard(repos, 'football', b, { overall: 70 });
    // carta "Raro" criada pela versão anterior (categoria própria "Raro"): tem de ganhar a versão certa
    const old = repos.cards.create({ ...baseB, id: undefined, kind: 'imported', origin: 'community', overall: 72, card_series: 'Raro', version_label: 'Raro',
      rarity_id: ensureCategoryRarity(db, repos, 'Raro'), parent_card_id: baseB.id });
    const src = path.join(t.root, 'FC 27');
    fs.mkdirSync(src, { recursive: true });
    fs.writeFileSync(path.join(src, 'Abel Bronzeado - 62 - Raro - 220383.webp'), PNG(51));
    fs.writeFileSync(path.join(src, 'Beto Prateado - 72 - Raro - 220384.webp'), PNG(52));
    await importCardArt(db, { sport: 'football', dir: src, artDir: t.artDir, sourceLabel: 'teste', edition: 'FC 27' });
    db.run('UPDATE card_art SET card_id = ? WHERE player_id = ?', [old.id, b.id]);
    const r = syncArtCards(db, repos, 'football');
    assert.equal(r.created, 1);
    assert.equal(r.rarity_fixed, 1);
    const cardOf = (pid) => repos.cards.get(db.get('SELECT card_id FROM card_art WHERE player_id = ?', [pid]).card_id);
    const ca = cardOf(a.id), cb = cardOf(b.id);
    assert.deepEqual([ca.overall, ca.rarity_id, ca.card_series, ca.version_label], [62, 'fb_bronze', null, 'Raro']);
    assert.deepEqual([cb.overall, cb.rarity_id, cb.card_series], [72, 'fb_prata', null]);
    const was = repos.cards.get(old.id);
    assert.deepEqual([was.superseded_by, was.rarity_id, was.overall], [cb.id, 'fb_cat_raro', 72], 'a antiga continua existindo, fora dos pacotes');
    // só com foto: o pacote Bronze tem a carta do arquivo "Raro" 62
    setArtOnlyMode(db, 'sempre');
    assert.deepEqual(poolFor(db, 'football', { rarities: ['fb_bronze'] }), [ca.id]);
    assert.deepEqual(poolFor(db, 'football', { rarities: ['fb_prata'] }), [cb.id]);
    assert.equal(syncArtCards(db, repos, 'football').rarity_fixed, undefined, 'rodar de novo não refaz');
  } finally { t.cleanup(); }
});

test('carta 100: arte com overall 100 vira a carta 100 do jogador, e a carta normal não usa mais essa arte', async () => {
  const { syncArtCards } = await import('../server/cards/fromArt.js');
  const t = tmp();
  try {
    const { db, repos } = await setup();
    const id = db.get("SELECT id FROM players WHERE display_name = 'LeBron James'").id;
    const base = demoCard(repos, 'basketball', repos.players.get(id), { overall: 79 });
    fs.writeFileSync(path.join(t.src, 'LeBron James - 100 - 77.png'), PNG(77));
    await importCardArt(db, { sport: 'basketball', dir: t.src, artDir: t.artDir, sourceLabel: 'teste' });
    // simula uma arte importada pela versão antiga (que não lia o 100): o overall ficou vazio
    db.run('UPDATE card_art SET ovr_hint = NULL WHERE player_id = ?', [id]);
    const r = syncArtCards(db, repos, 'basketball');
    assert.equal(r.ovr_fixed, 1, 'overall completado pelo nome do arquivo guardado');
    assert.equal(r.created, 1);
    const art = db.get('SELECT card_id, ovr_hint FROM card_art WHERE player_id = ?', [id]);
    const c100 = repos.cards.get(art.card_id);
    assert.deepEqual([art.ovr_hint, c100.overall], [100, 100]);
    assert.ok(c100.rarity_id, 'a carta 100 ganha tier');
    // a carta normal (79) não mostra a arte da 100
    const view = cardViewer(repos, db);
    assert.equal(view(repos.cards.get(base.id)).art, null, 'carta 79 sem a arte da 100');
    assert.ok(view(c100).art?.url, 'a carta 100 com a arte');
  } finally { t.cleanup(); }
});

test('futebol: arquivos "Sobrenome - 78 - Raro - id" ligam pelo sobrenome, desempatando pelo overall', async () => {
  const { surnameMatcher } = await import('../server/images/cardart.js');
  const { db, repos } = await memoryDb();
  const p = (n, name, ovr) => { const pl = demoPlayer(repos, 'football', n, { full_name: name, display_name: name }); demoCard(repos, 'football', pl, { overall: ovr }); return pl; };
  const abada = p(1, 'Liel Abada', 80);
  const aaronsonA = p(2, 'Brenden Aaronson', 75);
  const aaronsonB = p(3, 'Paxten Aaronson', 66);
  const pedri = p(4, 'Pedri', 86);
  p(5, 'Kevin Silva', 75); p(6, 'Bernardo Silva', 76);
  const find = surnameMatcher(db, 'football');
  assert.equal(find('Abada', 80).player_id, abada.id, 'sobrenome único');
  assert.equal(find('Pedri', 86).player_id, pedri.id, 'nome único');
  assert.equal(find('Aaronson', 75).player_id, aaronsonA.id, 'mesmo sobrenome: o overall desempata');
  assert.equal(find('Aaronson', 66).player_id, aaronsonB.id);
  assert.equal(find('Silva', 75).status, 'ambiguo', 'overall perto demais dos dois: não chuta');
  assert.equal(find('Ninguem', 80).status, 'nao_ligado');
  const info = parseArtName('FC 27/Aarón Escandell - 78 - Raro - 220383.webp');
  assert.deepEqual([info.name, info.ovr_hint, info.card_type], ['Aarón Escandell', 78, 'Raro']);
  assert.equal(parseArtName('Abada - 80 - Seleção da Semana - 505950.webp').card_type, 'Seleção da Semana');
});
