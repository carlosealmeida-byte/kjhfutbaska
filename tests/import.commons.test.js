// Fotos do Commons: lista branca de licenças, rejeição registrada, download,
// versionamento por SHA-1 e serviço do arquivo. Sem rede (fonte falsa).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { classifyLicense, parseImageInfo, syncPlayerImages } from '../server/import/commons.js';
import { memoryDb } from './helpers.js';

const ext = (license, shortName, more = {}) => ({
  License: { value: license }, LicenseShortName: { value: shortName }, LicenseUrl: { value: `https://example.org/${license}` },
  Artist: { value: '<a href="//commons.wikimedia.org/wiki/User:Fotografo">Fotógrafo Teste</a>' }, ...more,
});

test('classifyLicense aceita apenas licenças livres reconhecidas', () => {
  for (const [code, name] of [['cc-by-sa-4.0', 'CC BY-SA 4.0'], ['cc-by-2.0', 'CC BY 2.0'], ['cc0', 'CC0'], ['pd', 'Public domain'], ['cc-by-sa-3.0-de', 'CC BY-SA 3.0 de']]) {
    assert.equal(classifyLicense(ext(code, name)).ok, true, code);
  }
  const rejected = [
    [ext('cc-by-nc-2.0', 'CC BY-NC 2.0'), /não comercial/],
    [ext('cc-by-nd-4.0', 'CC BY-ND 4.0'), /derivadas/],
    [ext('fair use', 'Fair use'), /uso justo/],
    [ext('cc-by-sa-4.0', 'CC BY-SA 4.0', { NonFree: { value: 'true' } }), /NonFree/],
    [{}, /ausente/],
    [ext('gfdl', 'GFDL'), /não reconhecida/],
    [ext('', 'Some custom license'), /não reconhecida/],
  ];
  for (const [e, re] of rejected) {
    const r = classifyLicense(e);
    assert.equal(r.ok, false);
    assert.match(r.reason, re);
  }
});

test('parseImageInfo extrai autor sem HTML, miniatura e atribuição', () => {
  const info = parseImageInfo({
    title: 'File:Foto Teste.jpg',
    imageinfo: [{ url: 'https://upload.example/orig.jpg', thumburl: 'https://upload.example/480px.jpg', thumbwidth: 480, thumbheight: 640,
      descriptionurl: 'https://commons.example/File:Foto_Teste.jpg', sha1: 'abc', mime: 'image/jpeg', extmetadata: ext('cc-by-sa-4.0', 'CC BY-SA 4.0') }],
  });
  assert.equal(info.title, 'Foto Teste.jpg');
  assert.equal(info.author, 'Fotógrafo Teste');
  assert.equal(info.thumb_url, 'https://upload.example/480px.jpg');
  assert.equal(info.attribution, 'Fotógrafo Teste, CC BY-SA 4.0, via Wikimedia Commons');
  assert.equal(parseImageInfo({ title: 'File:X.jpg', missing: true }).missing, true);
});

function fakeCommons(files) {
  return {
    downloads: 0,
    async imageInfo(names) {
      return new Map(names.map((n) => [n, files[n] ? { title: n, missing: false, ...files[n], ...parseLicense(files[n]) } : { title: n, missing: true }]));
    },
    async download(url) {
      this.downloads++;
      return Buffer.from(`bytes:${url}`);
    },
  };
}
const parseLicense = (f) => {
  const p = parseImageInfo({ title: 'x', imageinfo: [{ url: f.thumb_url, thumburl: f.thumb_url, thumbwidth: 480, thumbheight: 600, sha1: f.sha1, mime: 'image/jpeg', descriptionurl: 'https://commons.example/x', extmetadata: f.ext }] });
  const { title, ...rest } = p;
  return rest;
};

async function setup() {
  const ctx = await memoryDb();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kjh-img-'));
  const add = (n, file) => ctx.repos.players.upsertFromSource({
    sport: 'football', source_id: 'demo', external_id: `img-${n}`, full_name: `Jogador Demo Foto ${n}`, is_demo: true, extra: { image_file: file },
  }).player;
  return { ...ctx, dir, add, cleanup: () => { ctx.db.close(); fs.rmSync(dir, { recursive: true, force: true }); } };
}

test('syncPlayerImages baixa fotos livres, rejeita as demais e versiona mudanças', async () => {
  const t = await setup();
  const ok = t.add(1, 'Livre.jpg');
  const nc = t.add(2, 'NaoComercial.jpg');
  const missing = t.add(3, 'Sumiu.jpg');
  const files = {
    'Livre.jpg': { thumb_url: 'https://upload.example/livre-480.jpg', sha1: 's1', ext: ext('cc-by-sa-4.0', 'CC BY-SA 4.0') },
    'NaoComercial.jpg': { thumb_url: 'https://upload.example/nc.jpg', sha1: 's2', ext: ext('cc-by-nc-2.0', 'CC BY-NC 2.0') },
  };
  const source = fakeCommons(files);

  const first = await syncPlayerImages(t.db, t.repos, { sport: 'football', source, imagesDir: t.dir, trigger: 'test' });
  assert.deepEqual([first.stats.downloaded, first.stats.rejected, first.stats.missing], [1, 1, 1]);
  const img = t.repos.images.current(ok.id);
  assert.equal(img.version, 1);
  assert.equal(img.license, 'CC BY-SA 4.0');
  assert.equal(img.author, 'Fotógrafo Teste');
  assert.ok(img.attribution.includes('via Wikimedia Commons'));
  assert.equal(img.remote_sha1, 's1');
  assert.ok(fs.existsSync(path.join(t.dir, img.local_path)));
  assert.equal(t.repos.images.current(nc.id), null, 'foto NC nunca é salva');
  assert.match(t.repos.images.rejection(nc.id, 'NaoComercial.jpg').reason, /não comercial/);
  assert.match(t.repos.images.rejection(missing.id, 'Sumiu.jpg').reason, /não encontrado/);
  assert.equal(t.repos.sync.get(first.syncRunId).source_id, 'wikimedia_commons');

  // sem mudança na fonte => nenhum download novo
  const second = await syncPlayerImages(t.db, t.repos, { sport: 'football', source, imagesDir: t.dir, trigger: 'test' });
  assert.equal(second.stats.downloaded, 0);
  assert.equal(second.stats.unchanged, 2);
  assert.equal(source.downloads, 1);

  // arquivo reenviado no Commons (SHA-1 novo) => versão 2, versão 1 preservada
  files['Livre.jpg'] = { ...files['Livre.jpg'], sha1: 's1b' };
  const third = await syncPlayerImages(t.db, t.repos, { sport: 'football', source, imagesDir: t.dir, trigger: 'test' });
  assert.equal(third.stats.downloaded, 1);
  const hist = t.repos.images.history(ok.id);
  assert.deepEqual(hist.map((h) => [h.version, h.is_current]), [[1, 0], [2, 1]]);
  assert.ok(fs.existsSync(path.join(t.dir, hist[0].local_path)), 'arquivo antigo mantido');
  t.cleanup();
});

test('addVersion exige licença e fonte', async () => {
  const t = await setup();
  const p = t.add(9, 'X.jpg');
  assert.throws(() => t.repos.images.addVersion({ player_id: p.id, source_id: 'wikimedia_commons', source_url: 'https://x' }), /license/);
  t.cleanup();
});
