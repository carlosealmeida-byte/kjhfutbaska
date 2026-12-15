// Capturas das telas principais (1280×800 e 1920×1080) com um perfil de teste e pacotes abertos.
// Uso: node scripts/capturas.mjs [pasta]  → padrão artifacts/capturas. Servidor próprio na porta 7791, dados temporários.
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
const repo = new URL('..', import.meta.url).pathname.replace(/\/$/, '');
const { startServer } = await import(repo + '/server/index.js');
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const pw = (() => { try { return require('playwright'); } catch { try { return require(path.join(process.env.NODE_PATH ?? '', 'playwright')); } catch { return null; } } })();
if (!pw) { console.error('Playwright não encontrado (mesmo requisito do npm run test:e2e).'); process.exit(2); }
const { chromium } = pw;
const OUT = process.argv[2] ?? 'artifacts/capturas'; fs.mkdirSync(OUT, { recursive: true });
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kjh-aud-'));
const app = await startServer({ port: 7791, host: '127.0.0.1', dataDir, cardsDir: path.join(dataDir, 'none'), autoSync: false });
const api = async (m, u, b, t) => (await fetch(app.url + '/api' + u, { method: m, headers: { 'content-type': 'application/json', ...(t ? { authorization: 'Bearer ' + t } : {}) }, body: b ? JSON.stringify(b) : undefined })).json();
const me = await api('POST', '/profiles', { username: 'ana', pin: '1234' });
for (const s of ['football', 'basketball']) { const packs = await api('GET', `/${s}/packs`, null, me.token); const id = (packs.packs ?? packs)[0]?.id; for (let i = 0; i < 6 && id; i++) await api('POST', `/${s}/packs/${id}/open`, {}, me.token); }
const browser = await chromium.launch();
const errors = [];
for (const [w, h] of [[1280, 800], [1920, 1080]]) {
  const p = await browser.newPage({ viewport: { width: w, height: h } });
  p.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await p.goto(app.url + '/'); await p.evaluate((t) => localStorage.setItem('kjh.session', t), me.token); await p.reload();
  for (const [name, hash] of [['home', '#/'], ['perfil', '#/perfil'], ['fut-pacotes', '#/futebol/pacotes'], ['fut-colecao', '#/futebol/colecao'], ['fut-time', '#/futebol/time'], ['fut-draft', '#/futebol/draft'], ['fut-fatal', '#/futebol/fatal'], ['fut-desafios', '#/futebol/desafios'], ['fut-amigos', '#/futebol/amigos'], ['fut-progresso', '#/futebol/progresso'], ['fut-cartas', '#/futebol/cartas'], ['bk-pacotes', '#/basquete/pacotes'], ['bk-colecao', '#/basquete/colecao'], ['bk-cartas', '#/basquete/cartas']]) {
    await p.evaluate((x) => { document.body.dataset.ready = '0'; location.hash = x; }, hash);
    await p.waitForSelector('body[data-ready="1"]', { timeout: 15000 }).catch(() => {});
    await p.waitForTimeout(900);
    await p.screenshot({ path: path.join(OUT, `${w}-${name}.png`) });
  }
  await p.close();
}
console.log('errors', errors.slice(0, 5));
await browser.close(); await app.close(); fs.rmSync(dataDir, { recursive: true, force: true });
