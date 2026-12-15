// Protótipo da Fase 2 (direção visual): abre docs/design/prototipo/fase2.html dentro do servidor do jogo
// com um perfil temporário e pacotes abertos, e salva as telas. Uso: npm run prototipo [html] [pasta]
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { createRequire } from 'node:module';
const repo = new URL('..', import.meta.url).pathname.replace(/\/$/, '');
const html = fs.readFileSync(process.argv[2] ?? path.join(repo, 'docs/design/prototipo/fase2.html'), 'utf8');
const OUT = process.argv[3] ?? 'artifacts/prototipo'; fs.mkdirSync(OUT, { recursive: true });
const { startServer } = await import(repo + '/server/index.js');
const require = createRequire(import.meta.url);
const { chromium } = (() => { try { return require('playwright'); } catch { return require(path.join(process.env.NODE_PATH ?? '', 'playwright')); } })();
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kjh-proto-'));
const app = await startServer({ port: 7793, host: '127.0.0.1', dataDir, cardsDir: path.join(dataDir, 'none'), autoSync: false });
const api = async (m, u, b, t) => (await fetch(app.url + '/api' + u, { method: m, headers: { 'content-type': 'application/json', ...(t ? { authorization: 'Bearer ' + t } : {}) }, body: b ? JSON.stringify(b) : undefined })).json();
const me = await api('POST', '/profiles', { username: 'ana', pin: '1234' });
for (const s of ['football', 'basketball']) {
  const shop = await api('GET', `/${s}/packs`, null, me.token);
  const list = shop.packs ?? shop;
  // Os mais baratos primeiro para ter volume; o último aberto é o mais caro que couber (vira o "resumo do pacote").
  for (let i = 0; i < 8; i++) await api('POST', `/${s}/packs/${list[0].id}/open`, {}, me.token);
  const pricey = [...list].filter((p) => !p.pick).sort((a, b) => b.price - a.price);
  for (const p of pricey) { const r = await api('POST', `/${s}/packs/${p.id}/open`, {}, me.token); if (!r.error) break; }
}
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: Number(process.env.DPR ?? 1) });
const errors = [];
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
page.on('pageerror', (e) => errors.push(String(e)));
await page.route(app.url + '/proto.html', (r) => r.fulfill({ contentType: 'text/html', body: html }));
await page.goto(app.url + '/'); await page.evaluate((t) => localStorage.setItem('kjh.session', t), me.token);
await page.goto(app.url + '/proto.html');
await page.waitForSelector('body[data-proto="ready"]', { timeout: 20000, state: 'attached' });
for (const id of ['logo', 'home', 'col-football', 'col-basketball', 'pk-football', 'pk-basketball']) {
  await page.evaluate((x) => window.show(x), id); await page.waitForTimeout(700);
  await page.screenshot({ path: path.join(OUT, `${id}.png`) });
}
console.log('errors', errors.slice(0, 5));
await browser.close(); await app.close(); fs.rmSync(dataDir, { recursive: true, force: true });
