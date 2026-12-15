// Fase 12: aplicativo de Windows. Regras do app (electron/config.mjs) e o servidor embutido
// (startServer) com pasta de dados própria, modo "só este computador" e modo "hospedar para amigos".
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { resolveUserDataDir, parseArgs, appPaths, readConfig, writeConfig, listenOptions, windowTitle, importLegacyData, DEFAULT_PORT,
  readBuildInfo, checkForUpdate, shouldNotify, readIgnoredUpdate, writeIgnoredUpdate, UPDATE_URL } from '../electron/config.mjs';
import { startServer } from '../server/index.js';

const tmpDir = (name) => fs.mkdtempSync(path.join(os.tmpdir(), `kjh-${name}-`));

test('app: argumentos do atalho, pastas em %APPDATA%, configuração e título', () => {
  assert.deepEqual(parseArgs([]), { hosting: null, smoke: false });
  assert.equal(parseArgs(['--hospedar']).hosting, true);
  assert.equal(parseArgs(['--so-este-pc']).hosting, false);
  assert.equal(parseArgs(['--smoke', 'x']).smoke, true);

  const p = appPaths('C:/Users/Ana/AppData/Roaming/KJH FUT BASKA');
  assert.ok(p.dataDir.endsWith(path.join('KJH FUT BASKA', 'dados')));
  assert.ok(p.cardsDir.endsWith('minhas-cartas'));

  const dir = tmpDir('cfg');
  const file = path.join(dir, 'config.json');
  assert.deepEqual(readConfig(file), { hosting: false, port: DEFAULT_PORT }, 'sem arquivo: só este computador');
  writeConfig(file, { hosting: true, port: 8123 });
  assert.deepEqual(readConfig(file), { hosting: true, port: 8123 });
  fs.writeFileSync(file, '{ quebrado');
  assert.deepEqual(readConfig(file), { hosting: false, port: DEFAULT_PORT }, 'arquivo estragado não impede de abrir');
  fs.writeFileSync(file, JSON.stringify({ hosting: 'sim', port: 99999 }));
  assert.deepEqual(readConfig(file), { hosting: false, port: DEFAULT_PORT });

  assert.deepEqual(listenOptions({ hosting: false }), { host: '127.0.0.1', port: DEFAULT_PORT });
  assert.deepEqual(listenOptions({ hosting: true, port: 8000 }), { host: '0.0.0.0', port: 8000 });
  assert.equal(windowTitle({ hosting: false }), 'Draft Rivals');
  // nome novo sem perder os dados: quem já tem a pasta antiga continua nela
  const ad = 'C:/AppData/Roaming';
  const has = (...names) => (p) => names.some((n) => p === path.join(ad, n));
  assert.equal(resolveUserDataDir(ad, has()), path.join(ad, 'Draft Rivals'), 'instalação nova');
  assert.equal(resolveUserDataDir(ad, has('KJH FUT BASKA')), path.join(ad, 'KJH FUT BASKA'), 'quem já jogava continua na pasta antiga');
  assert.equal(resolveUserDataDir(ad, has('KJH FUT BASKA', 'Draft Rivals')), path.join(ad, 'Draft Rivals'), 'se a nova já existe, usa a nova');
  assert.match(windowTitle({ hosting: true, lan: ['http://192.168.0.10:7777'] }), /192\.168\.0\.10:7777/);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('app: importar os dados do "Jogar KJH.bat" guarda o banco atual e copia fotos e artes', () => {
  const old = tmpDir('old');
  const app = tmpDir('app');
  assert.throws(() => importLegacyData(old, app), /kjh\.sqlite/);
  fs.writeFileSync(path.join(old, 'kjh.sqlite'), 'banco antigo');
  fs.mkdirSync(path.join(old, 'card-art'));
  fs.writeFileSync(path.join(old, 'card-art', 'a.webp'), 'arte');
  fs.writeFileSync(path.join(app, 'kjh.sqlite'), 'banco do app');
  const copied = importLegacyData(old, app);
  assert.deepEqual(copied, ['kjh.sqlite', 'card-art/']);
  assert.equal(fs.readFileSync(path.join(app, 'kjh.sqlite'), 'utf8'), 'banco antigo');
  assert.equal(fs.readFileSync(path.join(app, 'kjh.sqlite.antes-da-importacao'), 'utf8'), 'banco do app');
  assert.equal(fs.readFileSync(path.join(app, 'card-art', 'a.webp'), 'utf8'), 'arte');
  assert.throws(() => importLegacyData(app, app), /já é a pasta/);
  for (const d of [old, app]) fs.rmSync(d, { recursive: true, force: true });
});

test('app: aviso de nova versão compara o commit do app com o da release, sem travar sem internet', async () => {
  const A = 'a'.repeat(40);
  const B = 'b'.repeat(40);
  const dir = tmpDir('upd');
  const info = path.join(dir, 'build-info.json');
  assert.equal(readBuildInfo(info), null, 'rodando do código: sem commit, sem aviso');
  fs.writeFileSync(info, JSON.stringify({ commit: 'abc' }));
  assert.equal(readBuildInfo(info), null, 'commit inválido é ignorado');
  fs.writeFileSync(info, JSON.stringify({ commit: A }));
  assert.deepEqual(readBuildInfo(info), { commit: A });

  const answer = (status, body) => async (url) => { assert.equal(url, UPDATE_URL); return { ok: status === 200, status, text: async () => body }; };
  assert.deepEqual(await checkForUpdate({ local: { commit: A }, fetchImpl: answer(200, `${A}\n`) }), { available: false, local: A, remote: A });
  const novo = await checkForUpdate({ local: { commit: A }, fetchImpl: answer(200, `${B}\r\n`) });
  assert.deepEqual(novo, { available: true, local: A, remote: B });
  assert.equal(await checkForUpdate({ local: { commit: A }, fetchImpl: answer(404, 'Not Found') }), null);
  assert.equal(await checkForUpdate({ local: { commit: A }, fetchImpl: answer(200, '<html>página de login</html>') }), null, 'resposta estranha não vira aviso');
  assert.equal(await checkForUpdate({ local: { commit: A }, fetchImpl: async () => { throw new Error('offline'); } }), null);
  assert.equal(await checkForUpdate({ local: null, fetchImpl: () => assert.fail('nem tenta sem commit') }), null);
  const slow = (_url, { signal }) => new Promise((_r, reject) => signal.addEventListener('abort', () => reject(signal.reason)));
  assert.equal(await checkForUpdate({ local: { commit: A }, fetchImpl: slow, timeoutMs: 50 }), null, 'demora: desiste sem travar');

  const file = path.join(dir, 'atualizacao.json');
  assert.equal(readIgnoredUpdate(file), null);
  assert.equal(shouldNotify(novo, readIgnoredUpdate(file)), true);
  writeIgnoredUpdate(file, B); // "Agora não"
  assert.equal(shouldNotify(novo, readIgnoredUpdate(file)), false, 'não lembra de novo da mesma versão');
  assert.equal(shouldNotify({ available: true, local: A, remote: 'c'.repeat(40) }, readIgnoredUpdate(file)), true, 'versão mais nova ainda avisa');
  assert.equal(shouldNotify({ available: false, local: A, remote: A }, null), false);
  assert.equal(shouldNotify(null, null), false);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('servidor embutido: pasta de dados própria, só este computador × hospedar, dados mantidos ao reabrir', async () => {
  const dataDir = path.join(tmpDir('data'), 'dados');
  const cardsDir = tmpDir('cards');
  const local = await startServer({ port: 0, host: '127.0.0.1', dataDir, cardsDir, autoSync: false });
  try {
    assert.equal(local.host, '127.0.0.1');
    assert.deepEqual(local.lan, []);
    assert.ok(fs.existsSync(path.join(dataDir, 'kjh.sqlite')), 'banco criado na pasta do app');
    const net = await (await fetch(`${local.url}/api/network`)).json();
    assert.equal(net.hosting, false, 'a tela de amigos avisa que ninguém da rede entra');
    assert.deepEqual(net.lan, []);
    const created = await fetch(`${local.url}/api/profiles`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: 'ana_app', pin: '1234' }) });
    assert.equal(created.status, 201);
  } finally { await local.close(); }
  await local.close(); // fechar duas vezes não quebra

  // reabrindo hospedando: o mesmo banco, agora aberto na rede
  const host = await startServer({ port: 0, host: '0.0.0.0', dataDir, cardsDir, autoSync: false });
  try {
    const net = await (await fetch(`${host.url}/api/network`)).json();
    assert.equal(net.hosting, true);
    assert.deepEqual(host.lan, net.lan);
    const login = await fetch(`${host.url}/api/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: 'ana_app', pin: '1234' }) });
    assert.equal(login.status, 200, 'o perfil criado antes continua lá');
  } finally { await host.close(); }

  // porta ocupada: erro claro (o app usa isso para avisar quando o jogo antigo está aberto)
  const a = await startServer({ port: 0, host: '127.0.0.1', dataDir: path.join(tmpDir('d2'), 'dados'), cardsDir, autoSync: false });
  try {
    await assert.rejects(startServer({ port: a.port, host: '127.0.0.1', dataDir: path.join(tmpDir('d3'), 'dados'), cardsDir, autoSync: false }), { code: 'EADDRINUSE' });
  } finally { await a.close(); }
});

test('ao abrir, o jogo lê a pasta da extensão "Baixar Cartas" (Downloads/2kdb-cartas/<jogo>)', async () => {
  const dataDir = path.join(tmpDir('data-ext'), 'dados');
  const cardsDir = tmpDir('cards-ext');
  const downloads = tmpDir('downloads-ext');
  const png = Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 1, 0, 0, 0, 1, 0x80, 8, 6, 0, 0, 0]),
    Buffer.from('lebron'),
  ]);
  fs.mkdirSync(path.join(downloads, 'NBA 2K27'), { recursive: true });
  fs.writeFileSync(path.join(downloads, 'NBA 2K27', 'LeBron James - 97 - 7.png'), png);
  const game = await startServer({ port: 0, host: '127.0.0.1', dataDir, cardsDir, downloadsCardsDir: downloads, autoSync: false });
  try {
    const report = JSON.parse(fs.readFileSync(path.join(dataDir, 'card-art', 'relatorio-basketball-NBA_2K27.json'), 'utf8'));
    assert.equal(report.importadas, 1, 'a carta baixada pela extensão entrou no jogo');
    assert.match(report.source_label, /extensão/);
    assert.ok(fs.existsSync(path.join(downloads, 'NBA 2K27', 'LeBron James - 97 - 7.png')), 'o arquivo baixado continua no lugar');
  } finally { await game.close(); }
});
