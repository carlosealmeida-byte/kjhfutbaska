// Fase 12: aplicativo de Windows. Regras do app (electron/config.mjs) e o servidor embutido
// (startServer) com pasta de dados própria, modo "só este computador" e modo "hospedar para amigos".
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parseArgs, appPaths, readConfig, writeConfig, listenOptions, windowTitle, importLegacyData, DEFAULT_PORT } from '../electron/config.mjs';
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
  assert.equal(windowTitle({ hosting: false }), 'KJH FUT BASKA');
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
