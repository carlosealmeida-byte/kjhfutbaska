// Curadoria e auditoria das fotos: enquadramento estimado, pontuação das candidatas,
// troca de foto com histórico, licença obrigatória e catálogo de auditoria. Sem rede.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { framingMetrics } from '../server/images/cutout.js';
import { scoreCandidate, findCandidates, adoptPhoto, reviewPhoto, auditImages, parseCrop } from '../server/images/curation.js';
import { parseImageInfo } from '../server/import/commons.js';
import { memoryDb } from './helpers.js';

const ext = (license, shortName) => ({
  License: { value: license }, LicenseShortName: { value: shortName }, LicenseUrl: { value: `https://example.org/${license}` },
  Artist: { value: 'Fotógrafo Teste' },
});
const info = (title, license, shortName, { w = 900, h = 1300 } = {}) => {
  const p = parseImageInfo({ title: `File:${title}`, imageinfo: [{ url: `https://upload.example/${title}`, thumburl: `https://upload.example/t/${title}`,
    thumbwidth: w, thumbheight: h, width: w, height: h, sha1: `sha-${title}`, mime: 'image/jpeg', descriptionurl: `https://commons.example/File:${title}`, extmetadata: ext(license, shortName) }] });
  return p;
};

function fakeSource(files, { category = [], search = [] } = {}) {
  return {
    endpoint: 'https://commons.example/api.php',
    downloads: 0,
    client: {
      async json(url) {
        if (url.includes('list=categorymembers')) return { query: { categorymembers: category.map((t) => ({ title: `File:${t}` })) } };
        return { query: { search: search.map((t) => ({ title: `File:${t}` })) } };
      },
    },
    async imageInfo(names) { return new Map(names.map((n) => [n, files[n] ?? { title: n, missing: true }])); },
    async download(url) { this.downloads++; return Buffer.from(`bytes:${url}`); },
  };
}

test('enquadramento estimado pela caixa do jogador', () => {
  assert.equal(framingMetrics({ W: 1000, H: 1500, x0: 350, y0: 100, x1: 650, y1: 1300, count: 200000 }).framing, 'corpo_inteiro');
  assert.equal(framingMetrics({ W: 1000, H: 1000, x0: 100, y0: 200, x1: 900, y1: 999, count: 400000 }).framing, 'retrato');
  const half = framingMetrics({ W: 1000, H: 1400, x0: 200, y0: 80, x1: 800, y1: 1399, count: 500000 });
  assert.equal(half.framing, 'meio_corpo');
  assert.equal(half.touches.bottom, true);
  assert.equal(half.box.length, 4);
});

test('pontuação: foto de jogo vence retrato de evento', () => {
  const game = scoreCandidate({ title: 'Jogador Teste dunk vs Lakers 2014.jpg', width: 900, height: 1300 }, { sport: 'basketball', playerName: 'Jogador Teste' });
  const event = scoreCandidate({ title: 'Jogador Teste at White House ceremony.jpg', width: 900, height: 1300 }, { sport: 'basketball', playerName: 'Jogador Teste' });
  assert.ok(game.score > event.score);
  assert.match(game.reasons.join(';'), /jogo/);
  assert.match(event.reasons.join(';'), /retrato/);
  const lowres = scoreCandidate({ title: 'Jogador Teste game.jpg', width: 300, height: 400 }, { sport: 'basketball', playerName: 'Jogador Teste' });
  assert.match(lowres.reasons.join(';'), /resolução baixa/);
});

test('candidatas: só licença livre, sem duplicar, ordenadas pela pontuação', async () => {
  const files = {
    'Teste dunk vs Celtics.jpg': info('Teste dunk vs Celtics.jpg', 'cc-by-sa-4.0', 'CC BY-SA 4.0'),
    'Teste press conference.jpg': info('Teste press conference.jpg', 'cc-by-2.0', 'CC BY 2.0'),
    'Teste nc.jpg': info('Teste nc.jpg', 'cc-by-nc-2.0', 'CC BY-NC 2.0'),
  };
  const src = fakeSource(files, { category: ['Teste dunk vs Celtics.jpg', 'Teste nc.jpg'], search: ['Teste dunk vs Celtics.jpg', 'Teste press conference.jpg', 'Logo.svg'] });
  const out = await findCandidates({ playerName: 'Jogador Teste', sport: 'basketball', source: src });
  assert.deepEqual(out.map((c) => c.file), ['Teste dunk vs Celtics.jpg', 'Teste press conference.jpg']);
  assert.ok(out.every((c) => c.license_ok));
});

test('adotar foto: nova versão, histórico preservado, licença obrigatória e auditoria', async () => {
  const ctx = await memoryDb();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kjh-cur-'));
  try {
    const { db, repos } = ctx;
    const p = repos.players.upsertFromSource({ sport: 'basketball', source_id: 'demo', external_id: 'cur-1', full_name: 'Jogador Curadoria', is_demo: true, extra: { image_file: 'Retrato.jpg' } }).player;
    // foto padrão do Wikidata (não escolhida)
    repos.images.addVersion({ player_id: p.id, source_id: 'wikimedia_commons', source_url: 'https://x/Retrato.jpg', remote_name: 'Retrato.jpg', local_path: 'basketball/x/v1.jpg', license: 'CC BY 2.0', height: 500 });
    let a = auditImages(db, { sport: 'basketball', imagesDir: dir })[0];
    assert.equal(a.from_wikidata, true);
    assert.ok(a.issues.includes('foto padrão do Wikidata (não escolhida)'));
    assert.ok(a.issues.includes('resolução baixa'));
    assert.equal(a.status, 'revisar');

    const files = {
      'Jogo.jpg': info('Jogo.jpg', 'cc-by-sa-2.0', 'CC BY-SA 2.0'),
      'Proibida.jpg': info('Proibida.jpg', 'cc-by-nd-4.0', 'CC BY-ND 4.0'),
    };
    const src = fakeSource(files);
    await assert.rejects(adoptPhoto(db, repos, { playerId: p.id, file: 'Proibida.jpg', imagesDir: dir, source: src }), /Licença não aceita/);
    const img = await adoptPhoto(db, repos, { playerId: p.id, file: 'Jogo.jpg', imagesDir: dir, source: src, selectedBy: 'projeto', note: 'teste' });
    assert.equal(img.version, 2);
    assert.equal(img.selected_by, 'projeto');
    assert.equal(repos.images.history(p.id).length, 2);
    assert.equal(repos.images.current(p.id).remote_name, 'Jogo.jpg');
    assert.ok(fs.existsSync(path.join(dir, img.local_path)));

    a = auditImages(db, { sport: 'basketball', imagesDir: dir })[0];
    assert.equal(a.from_wikidata, false);
    assert.ok(a.issues.includes('sem recorte'));
    fs.writeFileSync(path.join(dir, `${img.local_path}.cut.png`), 'png');
    reviewPhoto(db, { imageId: img.id, ok: true, note: 'é o jogador, em jogo' });
    a = auditImages(db, { sport: 'basketball', imagesDir: dir })[0];
    assert.equal(a.reviewed, 'aprovada');
    assert.equal(a.cutout, true);
    assert.equal(a.status, 'pronta');
    reviewPhoto(db, { imageId: img.id, ok: false });
    assert.equal(auditImages(db, { sport: 'basketball', imagesDir: dir })[0].status, 'trocar');
  } finally {
    ctx.db.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('corte para isolar o jogador: formato validado e aplicado antes do recorte', async (t) => {
  assert.equal(parseCrop(undefined), null);
  assert.deepEqual(parseCrop('0,0.3,0.56,0.62'), { x: 0, y: 0.3, w: 0.56, h: 0.62 });
  for (const bad of ['1,2', 'a,b,c,d', '0.5,0,0.6,1', '0,0,0,1', '-0.1,0,0.5,1']) assert.throws(() => parseCrop(bad), /Corte inválido/, bad);

  let sharp;
  try { sharp = (await import('sharp')).default; } catch { t.skip('sharp não instalado (dependência opcional)'); return; }
  const { db, repos } = await memoryDb();
  const pid = repos.players.upsertFromSource({ sport: 'basketball', source_id: 'demo', external_id: 'cur-crop', full_name: 'Jogador Corte', is_demo: true }).player.id;
  const jpg = await sharp({ create: { width: 400, height: 600, channels: 3, background: '#888' } }).jpeg().toBuffer();
  const src = fakeSource({ 'C.jpg': info('C.jpg', 'cc-by-sa-4.0', 'CC BY-SA 4.0') });
  src.download = async () => jpg;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kjh-crop-'));
  const img = await adoptPhoto(db, repos, { playerId: pid, file: 'C.jpg', imagesDir: dir, source: src, crop: parseCrop('0.25,0,0.5,0.5') });
  const meta = await sharp(path.join(dir, img.local_path)).metadata();
  assert.deepEqual([meta.width, meta.height], [200, 300]);
  assert.match(db.get('SELECT review_note FROM player_images WHERE id = ?', [img.id]).review_note, /corte 0\.25,0\.00,0\.50,0\.50/);
});
