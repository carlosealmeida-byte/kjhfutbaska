// Prompt Master, Entrega 1: arte externa das embalagens (pasta local, fora do git).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { memoryDb } from './helpers.js';
import { syncPackDefinitions } from '../server/packs/engine.js';
import { createServer } from '../server/index.js';
import { namesFor, findPackArt, packArtFile, slugify } from '../server/images/packart.js';

// PNG de 1×1 (só para existir um arquivo de imagem válido)
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64');

test('arte de embalagem: nomes por pacote, apelidos do prompt e pacotes de série', () => {
  assert.deepEqual(namesFor('basketball', { id: 'bk_nebulosa' }), ['nebulosa', 'nebula']);
  assert.deepEqual(namesFor('football', { id: 'fb_idolo' }), ['idolo', 'icon']);
  assert.deepEqual(namesFor('football', { id: 'serie_fb_x', series: 'Destino à Glória' }), ['serie-destino-a-gloria']);
  assert.deepEqual(namesFor('football', { id: 'fb_novo_pacote' }), ['novo-pacote'], 'pacote sem lista usa o id');
  assert.equal(slugify('  Pixel / Magma!! '), 'pixel-magma');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kjh-pa-'));
  fs.mkdirSync(path.join(dir, 'embalagens', 'basquete'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'embalagens', 'basquete', 'nebula.webp'), PNG);
  assert.deepEqual(findPackArt(dir, 'basketball', { id: 'bk_nebulosa' }), { name: 'nebula', file: 'nebula.webp' }, 'apelido em inglês vale');
  assert.equal(findPackArt(dir, 'football', { id: 'fb_idolo' }), null);
  assert.equal(findPackArt(null, 'football', { id: 'fb_idolo' }), null, 'sem pasta de cartas: nada');
  // só nomes simples, só .webp/.png, só dentro da pasta do esporte
  assert.ok(packArtFile(dir, 'basquete', 'nebula.webp'));
  for (const bad of ['../x.webp', 'nebula.svg', 'Nebula.webp', '..%2Fx.png', 'a/b.png']) assert.equal(packArtFile(dir, 'basquete', bad), null, bad);
  assert.equal(packArtFile(dir, 'hoquei', 'nebula.webp'), null);
});

test('arte de embalagem: a loja manda art_url só quando o arquivo existe; a imagem é servida; a lista mostra o que falta', async () => {
  const ctx = await memoryDb();
  syncPackDefinitions(ctx.db);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kjh-pa-'));
  fs.mkdirSync(path.join(dir, 'embalagens', 'basquete'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'embalagens', 'basquete', 'nebulosa.png'), PNG);
  const server = createServer({ db: ctx.db, repos: ctx.repos, cardsDir: dir });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const shop = await (await fetch(`${base}/api/basketball/packs`)).json();
    const neb = shop.find((p) => p.id === 'bk_nebulosa');
    assert.match(neb.art_url, /^\/pack-art\/basquete\/nebulosa\.png\?v=\d+$/);
    assert.ok(shop.filter((p) => p.id !== 'bk_nebulosa').every((p) => p.art_url === null), 'sem arquivo, sem art_url (embalagem desenhada)');
    const img = await fetch(base + neb.art_url);
    assert.equal(img.status, 200);
    assert.equal(img.headers.get('content-type'), 'image/png');
    assert.deepEqual(Buffer.from(await img.arrayBuffer()), PNG);
    assert.equal((await fetch(`${base}/pack-art/basquete/..%2F..%2Fpackage.json`)).status, 404);
    assert.equal((await fetch(`${base}/pack-art/basquete/nada.png`)).status, 404);
    const list = await (await fetch(`${base}/api/pack-art`)).json();
    assert.deepEqual(list.demo.basketball, ['bk_basico', 'bk_nebulosa', 'bk_antimateria']);
    assert.equal(list.basketball.find((p) => p.id === 'bk_nebulosa').file, 'nebulosa.png');
    assert.equal(list.football.find((p) => p.id === 'fb_idolo').file, null);
    assert.deepEqual(list.football.find((p) => p.id === 'fb_idolo').names, ['idolo', 'icon']);
    assert.match(list.spec.size, /1024/);
  } finally { server.close(); }
});
