#!/usr/bin/env node
// Verificação visual da interface (Fase 4), com Chromium via Playwright.
//
//   npm run test:visual
//
// - Banco em memória com o seed real (nada é gravado em data/).
// - Captura cada raridade/tier da galeria (artifacts/visual/rarities/<id>.png) e exige
//   que todas tenham perfil próprio e imagens diferentes entre si.
// - Mede quadros por segundo com 200 cartas na tela, passando o mouse e rolando.
// - Percorre pela interface: importação CSV, fila de revisão (ligar) e cadastro manual
//   "oficial" sem evidência (precisa ser rebaixado para "usuário").
// - Falha se houver erro no console da página.
//
// Requer o pacote "playwright" com Chromium instalado (npx playwright install chromium).

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { openDatabase } from '../server/db/index.js';
import { SyncService } from '../server/import/service.js';
import { createServer } from '../server/index.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const OUT = path.join(ROOT, 'artifacts', 'visual');
const require = createRequire(import.meta.url);

function loadPlaywright() {
  try { return require('playwright'); } catch { /* tenta o caminho global */ }
  try { return require(path.join(process.env.NODE_PATH ?? '', 'playwright')); } catch { return null; }
}

const report = { started_at: new Date().toISOString(), checks: [], fps: {}, rarities: {}, console_errors: [] };
const check = (name, ok, details = null) => { report.checks.push({ name, ok: !!ok, details }); console.log(`${ok ? 'OK  ' : 'FALHA'} ${name}${details ? ` — ${typeof details === 'string' ? details : JSON.stringify(details)}` : ''}`); };

async function main() {
  const pw = loadPlaywright();
  if (!pw) { console.error('Playwright não encontrado. Instale com: npm i -D playwright && npx playwright install chromium'); process.exit(2); }
  fs.rmSync(OUT, { recursive: true, force: true });
  fs.mkdirSync(path.join(OUT, 'rarities'), { recursive: true });

  // servidor com banco em memória + seed real
  const ctx = await openDatabase({ file: null });
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'kjh-visual-'));
  const sync = new SyncService({ db: ctx.db, repos: ctx.repos, dataDir: tmp, log: () => {} });
  sync.applySeedsIfEmpty();
  sync.ensureBaseCards();
  const server = createServer({ ...ctx, sync });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;

  const browser = await pw.chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1400, height: 900 }, deviceScaleFactor: 1 });
  page.on('console', (m) => { if (m.type() === 'error') report.console_errors.push(m.text()); });
  page.on('pageerror', (e) => report.console_errors.push(String(e)));
  // documento novo a cada tela: só trocar o hash manteria estilos injetados (ex.: animações pausadas)
  const go = async (hash) => {
    await page.goto('about:blank');
    await page.goto(`${base}/${hash}`);
    await page.waitForSelector('body[data-ready="1"]', { timeout: 20000 });
  };

  try {
    // ---- 1. galeria: uma captura por modelo (raridade, tier, promoção ou série)
    const hashes = new Map();
    let total = 0;
    let expected = 0;
    for (const [sport, slug] of [['football', 'futebol'], ['basketball', 'basquete']]) {
      await go(`#/${slug}/raridades`);
      expected += await page.evaluate(async (s) => (await (await fetch(`/api/${s}/styles`)).json()).styles.length, sport);
      await page.addStyleTag({ content: '*{animation-play-state:paused !important}' });
      await page.waitForTimeout(400);
      await page.screenshot({ path: path.join(OUT, `gallery-${sport}.png`), fullPage: true });
      const cells = await page.$$('.rarity-cell[data-style]');
      for (const cell of cells) {
        const id = await cell.getAttribute('data-style');
        const file = path.join(OUT, 'rarities', `${id}.png`);
        const card = await cell.$('.kcard');
        await card.scrollIntoViewIfNeeded();
        const png = await card.screenshot({ path: file });
        const h = crypto.createHash('sha1').update(png).digest('hex');
        report.rarities[id] = { sport, template: await card.getAttribute('data-tpl'), sha1: h };
        hashes.set(h, [...(hashes.get(h) ?? []), id]);
        total++;
      }
    }
    const dupes = [...hashes.values()].filter((ids) => ids.length > 1);
    const wrongTpl = Object.entries(report.rarities)
      .filter(([, r]) => !(r.sport === 'football' ? r.template?.startsWith('fut') : r.template?.startsWith('myteam'))).map(([id]) => id);
    check('todos os modelos da galeria capturados', total === expected && total >= 90, `${total} de ${expected}`);
    check('nenhum modelo com visual idêntico a outro', !dupes.length, dupes.length ? dupes : null);
    check('futebol usa template de futebol e basquete o de basquete', !wrongTpl.length, wrongTpl.length ? wrongTpl : null);

    // filtros da galeria
    await go('#/basquete/raridades?tipo=serie');
    check('filtro por tipo (séries do basquete)', (await page.$$('.rarity-cell')).length === 12);
    await go('#/futebol/raridades?ed=fc26');
    const fc26 = await page.$$eval('.rarity-cell', (x) => x.length);
    check('filtro por edição (FC 26)', fc26 > 0 && fc26 < 62, `${fc26}`);

    // comparação do visual do basquete: os 28 estilos com a composição em camadas
    await go('#/basquete/piloto');
    await page.waitForSelector('.pilot-row');
    const pro = await page.$$eval('.pilot-row', (rows) => rows.map((r) => {
      const c = r.querySelector('.kcard.pro');
      return { ok: !!c && !!c.querySelector('.pro-frame.back') && !!c.querySelector('.pro-frame.front') && !!c.querySelector('.pro-photo img, .pro-na'), art: c?.dataset.art };
    }));
    check('comparação: 28 estilos com moldura em camadas e foto ou "imagem indisponível"', pro.length === 28 && pro.every((x) => x.ok), `${pro.filter((x) => x.ok).length}/${pro.length}`);
    check('comparação: cada estilo com arte de fundo própria', new Set(pro.map((x) => x.art)).size === pro.length);
    await page.screenshot({ path: path.join(OUT, 'comparar-basquete.png') });

    // ---- 2. vitrine: efeitos, opções de desenho, comparação e versão estática
    for (const [slug, id] of [['basquete', 'bk_t16_goat'], ['futebol', 'fb_idolo']]) {
      await go(`#/${slug}/raridades`);
      await page.click(`.rarity-cell[data-style="${id}"]`);
      await page.waitForSelector('.showcase .kcard');
      await page.waitForTimeout(1100);
      await page.screenshot({ path: path.join(OUT, `showcase-${id}.png`) });
      await (await page.$$('.showcase .opts button'))[1].click();
      const tpl2 = await page.getAttribute('.showcase .stage-cards .kcard', 'data-tpl');
      await page.selectOption('.showcase select', { index: 1 });
      const n = await page.$$eval('.showcase .stage-cards .kcard', (x) => x.length);
      await page.click('.showcase button:has-text("Ver estática")');
      const still = await page.$eval('.showcase .stage-cards .kcard', (c) => c.classList.contains('still'));
      check(`vitrine ${id}: opção de desenho, comparação e versão estática`,
        tpl2 === (id.startsWith('fb') ? 'fut-arc' : 'myteam') && n === 2 && still, { tpl2, n, still });
      await page.keyboard.press('Escape');
      check(`vitrine ${id} abre e fecha com Esc`, (await page.$('.showcase')) === null);
    }

    // ---- 3. desempenho: 200 cartas, três cenários
    // parado: só as animações próprias da grade; mouse: brilho/inclinação/camada .live seguindo o
    // cursor; rolagem: mouse + saltos de ~1 tela (pinta uma tela inteira de cartas novas por vez).
    // Os limites abaixo protegem contra regressão; a meta da Fase 4 é 60 fps (ver report.json).
    // Sem GPU (SwiftShader) a rolagem fica em ~50–56 fps; caixas simples no lugar das cartas dão 60.
    const measure = async (mode, ms) => {
      await page.evaluate(() => {
        window.__frames = [];
        let last = performance.now();
        const loop = (t) => { window.__frames.push(t - last); last = t; window.__raf = requestAnimationFrame(loop); };
        window.__raf = requestAnimationFrame(loop);
      });
      const t0 = Date.now();
      let i = 0;
      while (Date.now() - t0 < ms) {
        if (mode === 'parado') await page.waitForTimeout(50);
        else await page.mouse.move(60 + ((i * 37) % 1280), 140 + ((i * 23) % 700), { steps: 2 });
        if (mode === 'rolagem' && i % 25 === 0) await page.mouse.wheel(0, i % 50 === 0 ? 900 : -600);
        i++;
      }
      const frames = await page.evaluate(() => { cancelAnimationFrame(window.__raf); return window.__frames.slice(5); });
      const avg = frames.reduce((a, b) => a + b, 0) / frames.length;
      const sorted = [...frames].sort((a, b) => a - b);
      return { frames: frames.length, avg_fps: Math.round(10000 / avg) / 10, p95_frame_ms: Math.round(sorted[Math.floor(sorted.length * 0.95)] * 10) / 10,
        long_frames_pct: Math.round((frames.filter((f) => f > 25).length / frames.length) * 1000) / 10 };
    };
    const browserInfo = await page.evaluate(() => {
      const gl = document.createElement('canvas').getContext('webgl');
      const ext = gl && gl.getExtension('WEBGL_debug_renderer_info');
      return { renderer: ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : (gl ? 'webgl sem info' : 'sem webgl') };
    });
    report.environment = { ...browserInfo, cpus: os.cpus().length, headless: true };
    const minFps = { parado: 58, mouse: 55, rolagem: 48 };
    for (const [sport, slug] of [['football', 'futebol'], ['basketball', 'basquete']]) {
      await go(`#/${slug}/cartas?limit=200`);
      const n = await page.$$eval('#card-grid .kcard', (els) => els.length);
      check(`${sport}: 200 cartas na tela`, n === 200, `${n}`);
      await page.waitForTimeout(800);
      report.fps[sport] = { cards: n };
      for (const mode of Object.keys(minFps)) {
        await page.evaluate(() => window.scrollTo(0, 0));
        await page.waitForTimeout(300);
        const r = await measure(mode, 5000);
        report.fps[sport][mode] = r;
        check(`${sport}: ${mode} — fps médio ≥ ${minFps[mode]}`, r.avg_fps >= minFps[mode], r);
      }
      await page.screenshot({ path: path.join(OUT, `grid-200-${sport}.png`) });
    }
    console.log(`     ambiente de medição: ${JSON.stringify(report.environment)}`);

    // ---- 4. fluxos pela interface (dados no banco em memória)
    const p = await page.evaluate(async () => (await (await fetch('/api/basketball/players?limit=1')).json()).players[0]);
    const csv = ['name,birth_date,overall,position,three_point', `${p.full_name},${p.birth_date},77,${p.primary_position ?? 'PG'},70`, `${p.full_name},,78,PG,71`].join('\n');
    const csvFile = path.join(tmp, 'cartas.csv');
    fs.writeFileSync(csvFile, csv);
    await go('#/basquete/importar');
    await page.setInputFiles('form.panel input[type=file]', csvFile);
    await page.fill('input[name=source_id]', 'user_verificacao_visual');
    await page.fill('input[name=source_name]', 'Verificação visual');
    await page.fill('input[name=license]', 'dados de teste em memória');
    await page.click('form.panel button[type=submit] >> nth=0');
    await page.waitForSelector('.msg', { timeout: 10000 });
    const msg = await page.textContent('.msg');
    check('importação CSV pela interface: 1 criada e 1 para revisão', /1 criadas/.test(msg) && /1 para revisão/.test(msg), msg.trim());

    await go('#/basquete/revisao');
    const items = await page.$$('.review');
    check('fila de revisão mostra a linha só com nome', items.length === 1, `${items.length}`);
    await page.click('.review .cands button');
    await page.waitForSelector('#toast.on', { timeout: 5000 });
    check('ligar pela revisão remove o item da fila', (await page.$$('.review')).length === 0);

    await go('#/basquete/importar');
    await page.fill('form.panel >> nth=1 >> input[type=search]', p.display_name.slice(0, 6));
    await page.waitForSelector('.pick-list button', { timeout: 5000 });
    await page.click('.pick-list button >> nth=0');
    await page.fill('form.panel >> nth=1 >> input[type=number] >> nth=0', '90');
    await page.selectOption('form.panel >> nth=1 >> select >> nth=2', 'official');
    await page.click('form.panel >> nth=1 >> button[type=submit]');
    await page.waitForSelector('form.panel >> nth=1 >> .msg', { timeout: 5000 });
    const m2 = await page.textContent('form.panel >> nth=1 >> .msg');
    check('cadastro "oficial" sem evidência é gravado como usuário', /Digitada pelo usuário/.test(m2), m2.trim());
    await page.click('form.panel >> nth=1 >> .msg a');
    await page.waitForSelector('.origin-box');
    const label = await page.textContent('.origin-box b');
    await page.screenshot({ path: path.join(OUT, 'detail-user-card.png') });
    check('detalhe mostra o rótulo de origem', /Digitado pelo usuário/.test(label), label);

    check('nenhum erro no console da página', !report.console_errors.length, report.console_errors.slice(0, 5));
  } finally {
    await browser.close();
    server.close();
    ctx.db.close();
    fs.rmSync(tmp, { recursive: true, force: true });
  }
  report.finished_at = new Date().toISOString();
  fs.writeFileSync(path.join(OUT, 'report.json'), JSON.stringify(report, null, 2));
  const failed = report.checks.filter((c) => !c.ok);
  console.log(`\n${report.checks.length - failed.length}/${report.checks.length} verificações OK. Capturas em ${path.relative(ROOT, OUT)}/`);
  process.exitCode = failed.length ? 1 : 0;
}

main().catch((err) => { console.error(err); process.exit(1); });
