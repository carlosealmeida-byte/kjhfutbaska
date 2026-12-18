// Testes funcionais das partidas no navegador (Prompt Master, seções 36 e 37). Roda com:
//   NODE_PATH=$(npm root -g) npm run test:partidas
// Para cada esporte, com uma partida simulada pelo motor e cartas de teste:
//  - pausar não muda o placar nem duplica lances na lista;
//  - mudar a velocidade, ligar/desligar "só destaques" e "simular até o fim" terminam no placar do motor;
//  - o pós-jogo mostra o mesmo placar, e os pontos/gols dos jogadores somam o placar;
//  - pré-jogo, quadra/campo e pós-jogo cabem nas resoluções da seção 36 (botões visíveis, sem rolagem lateral);
//  - abrir e fechar 6 partidas seguidas não deixa telas, nem memória crescendo (heap depois de coletar).
import { createRequire } from 'node:module';
import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
process.env.KJH_ART_ONLY = 'auto';
const { rngFrom } = await import(`${root}/server/packs/engine.js`);
const H = await import(`${root}/tests/helpers.js`);
const engines = { football: await import(`${root}/server/squad/football.js`), basketball: await import(`${root}/server/squad/basketball.js`) };
const { startServer } = await import(`${root}/server/index.js`);

const F = ['GOL', 'LD', 'ZAG', 'ZAG', 'LE', 'VOL', 'MC', 'MEI', 'PD', 'ATA', 'PE'], POS = ['PG', 'SG', 'SF', 'PF', 'C'];
function makeMatch(sport, seed) {
  const card = (id, pos, o) => ({ id, player_id: `p${id}`, player_name: `Teste ${id.toUpperCase()}`, overall: o, position: pos, alt_positions: [], sport,
    attributes: sport === 'football' ? (pos === 'GOL' ? H.goalkeeperAttrs(o) : H.footballAttrs(o)) : H.basketballAttrs(o), rarity: { id: 'x', name: 'Ouro' }, rarity_id: 'x' });
  const L = sport === 'football' ? F : POS;
  const side = (sd, o) => ({ name: sd === 'h' ? 'Meu time' : 'Rivais', formation: sport === 'football' ? '4-3-3' : 'quinteto',
    players: L.map((p, i) => ({ card: card(`${sd}${i}`, p, o + (i % 3)), pos: p, chem: 2 })), bench: sport === 'football' ? [0, 1, 2].map((i) => card(`${sd}b${i}`, 'MC', o - 2)) : [] });
  const home = side('h', 84), away = side('a', 83);
  const m = engines[sport].simulateMatch({ home, away, rng: rngFrom(seed), knockout: true });
  const pub = (s) => ({ name: s.name, formation: s.formation, rating: 84, players: s.players.map((p) => ({ card_id: p.card.id, pos: p.pos, chem: p.chem })), bench: s.bench.map((c) => c.id) });
  m.home = pub(home); m.away = pub(away);
  m.cards = Object.fromEntries([...home.players.map((p) => p.card), ...home.bench, ...away.players.map((p) => p.card), ...away.bench].map((c) => [c.id, c]));
  return m;
}

const fails = [];
const ok = (cond, msg) => { if (!cond) fails.push(msg); console.log(`${cond ? 'OK   ' : 'FALHA'} ${msg}`); };
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kjh-partidas-'));
const app = await startServer({ port: 0, host: '127.0.0.1', dataDir, cardsDir: path.join(dataDir, 'none'), autoSync: false });
const browser = await chromium.launch({ args: ['--js-flags=--expose-gc'] });

/** Abre a partida pela mesma função do jogo (playMatch), com o pré-jogo ligado. */
async function open(page, match) {
  await page.evaluate(async (m) => {
    const { playMatch } = await import('/js/squad.js');
    const { ProfileBook } = await import('/js/profiles.js');
    window.__profiles ??= await ProfileBook.load();
    const el = (tag, attrs = {}, ...kids) => { const e = document.createElement(tag); for (const [k, v] of Object.entries(attrs)) { if (v == null || v === false) continue; if (k === 'class') e.className = v; else if (k.startsWith('on')) e.addEventListener(k.slice(2), v); else if (k === 'style') e.style.cssText = v; else if (k === 'html') e.innerHTML = v; else e.setAttribute(k, v === true ? '' : v); } for (const kid of kids.flat(Infinity)) if (kid != null && kid !== false) e.append(kid instanceof Node ? kid : document.createTextNode(String(kid))); return e; };
    window.__done = 0;
    playMatch({ el, profiles: window.__profiles, match: m, userSide: 'home', reward: 100, onDone: () => { window.__done++; } });
  }, match);
}
const score = (page, sel) => page.$$eval(sel, (n) => n.map((x) => Number(x.textContent)));
const fits = (page, sel) => page.evaluate((s) => { const r = document.querySelector(s)?.getBoundingClientRect(); return !!r && r.bottom <= innerHeight + 1 && r.right <= innerWidth + 1 && document.documentElement.scrollWidth <= innerWidth; }, sel);

for (const sport of ['basketball', 'football']) {
  const tag = sport === 'basketball' ? 'Basquete' : 'Futebol';
  const m = makeMatch(sport, `pc-${sport}`);
  const final = [m.score.home, m.score.away];
  const page = await (await browser.newContext({ viewport: { width: 1366, height: 768 } })).newPage();
  const errs = []; page.on('pageerror', (e) => errs.push(String(e))); page.on('console', (x) => { if (x.type() === 'error') errs.push(x.text()); });
  await page.goto(app.url + '/#/'); await page.waitForTimeout(500);
  await page.evaluate(() => localStorage.setItem('kjh.prefs', JSON.stringify({ muted: true })));
  await open(page, m);
  await page.waitForSelector('.pre-start');
  ok(await fits(page, '.pre-start'), `${tag}: pré-jogo cabe em 1366×768 (botão visível)`);
  await page.click('.pre-start');
  await page.waitForSelector('canvas.ar-court');
  ok(await fits(page, '.ar-ctrl'), `${tag}: controles da partida visíveis em 1366×768`);
  await page.click('.ar-btn:has-text("4x")'); await page.waitForTimeout(2500);
  // pausar: nada anda e nenhum lance aparece duas vezes
  await page.click('.ar-btn:has-text("Pausar")');
  const s1 = await score(page, '.ar-sc'), f1 = await page.$$eval('.ar-feed li', (n) => n.length);
  await page.waitForTimeout(1500);
  const s2 = await score(page, '.ar-sc'), f2 = await page.$$eval('.ar-feed li', (n) => n.length);
  ok(JSON.stringify(s1) === JSON.stringify(s2) && f1 === f2, `${tag}: pausado, placar e lista de lances não mudam`);
  await page.click('.ar-btn:has-text("Continuar")');
  await page.click('.ar-btn:has-text("8x")'); await page.waitForTimeout(1500);
  await page.click('.ar-btn:has-text("1x")'); await page.waitForTimeout(800);
  await page.click('.ar-btn:has-text("Só destaques")'); await page.waitForTimeout(1500);
  await page.click('.ar-btn:has-text("Só destaques")'); await page.waitForTimeout(800);
  const feed = await page.$$eval('.ar-feed li', (n) => n.map((x) => x.textContent));
  const dup = feed.filter((x, k) => feed.indexOf(x) !== k);
  ok(!dup.length, `${tag}: nenhum lance repetido na lista depois de pausar, mudar a velocidade e "só destaques"${dup.length ? ` (repetido: ${dup[0]})` : ''}`);
  const mid = await score(page, '.ar-sc');
  ok(mid[0] <= final[0] && mid[1] <= final[1], `${tag}: placar no meio do jogo nunca passa do final (${mid.join('×')} ≤ ${final.join('×')})`);
  await page.click('.ar-btn:has-text("Simular até o fim")');
  await page.waitForSelector('.ar-live.final');
  ok(JSON.stringify(await score(page, '.ar-sc')) === JSON.stringify(final), `${tag}: "simular até o fim" termina no placar do motor (${final.join('×')})`);
  await page.click('.ar-ctrl .btn:has-text("Ver resultado")');
  await page.keyboard.press('Escape');
  await page.waitForSelector('.pgm-foot .btn');
  ok(await fits(page, '.pgm-foot .btn'), `${tag}: pós-jogo cabe em 1366×768`);
  ok(JSON.stringify(await score(page, '.pgm-sc')) === JSON.stringify(final), `${tag}: pós-jogo com o mesmo placar`);
  await page.click('.pgm-tab[data-tab="players"]');
  const col = sport === 'basketball' ? 'PTS' : 'GOL';
  const sum = await page.evaluate((c) => {
    const ths = [...document.querySelectorAll('.pgm-ptable tr:first-child th')].map((t) => t.textContent.replace(/[▾▴]/g, '').trim());
    const k = ths.indexOf(c);
    const out = { home: 0, away: 0 };
    for (const tr of document.querySelectorAll('.pgm-ptable tr[data-id]')) out[tr.classList.contains('me') ? 'home' : 'away'] += Number(tr.children[k].textContent) || 0;
    return out;
  }, col);
  ok(sum.home === m.score.home && sum.away === m.score.away, `${tag}: ${col} dos jogadores somam o placar (${sum.home}×${sum.away})`);
  await page.click('.pgm-foot .btn');
  ok(await page.evaluate(() => window.__done === 1 && !document.querySelector('.ar, .pgm, .pre')), `${tag}: "Continuar" fecha tudo e avisa uma vez só`);
  // outras resoluções da seção 36
  for (const [w, h] of [[1280, 720], [1600, 900], [1920, 1080], [2560, 1440]]) {
    await page.setViewportSize({ width: w, height: h });
    await open(page, m);
    await page.waitForSelector('.pre-start');
    const a = await fits(page, '.pre-start');
    await page.click('.pre-start'); await page.waitForSelector('canvas.ar-court');
    const b = await fits(page, '.ar-ctrl');
    await page.click('.ar-btn:has-text("Simular até o fim")'); await page.click('.ar-ctrl .btn:has-text("Ver resultado")'); await page.keyboard.press('Escape');
    await page.waitForSelector('.pgm-foot .btn');
    const c = await fits(page, '.pgm-foot .btn');
    await page.click('.pgm-foot .btn');
    ok(a && b && c, `${tag}: ${w}×${h} — pré-jogo, partida e pós-jogo cabem na tela`);
  }
  // memória: 6 partidas abertas e fechadas, heap medido depois de coletar
  await page.setViewportSize({ width: 1366, height: 768 });
  // heap pelo protocolo do navegador, depois de forçar a coleta de lixo
  const cdp = await page.context().newCDPSession(page);
  const heap = async () => { await cdp.send('HeapProfiler.collectGarbage'); await cdp.send('HeapProfiler.collectGarbage'); return (await cdp.send('Runtime.getHeapUsage')).usedSize; };
  const baseLeft = await page.evaluate(() => document.querySelectorAll('.ar, .pgm, .pre, canvas').length);
  // uma partida antes de medir, para o navegador já ter carregado módulos e fontes
  await open(page, makeMatch(sport, `pc-${sport}-aquece`));
  await page.click('.pre-start'); await page.waitForSelector('canvas.ar-court');
  await page.click('.ar-btn:has-text("Simular até o fim")'); await page.click('.ar-ctrl .btn:has-text("Ver resultado")'); await page.keyboard.press('Escape');
  await page.waitForSelector('.pgm-foot .btn'); await page.click('.pgm-foot .btn');
  const before = await heap();
  for (let k = 0; k < 6; k++) {
    await open(page, makeMatch(sport, `pc-${sport}-${k}`));
    await page.click('.pre-start'); await page.waitForSelector('canvas.ar-court'); await page.waitForTimeout(400);
    await page.click('.ar-btn:has-text("Simular até o fim")'); await page.click('.ar-ctrl .btn:has-text("Ver resultado")'); await page.keyboard.press('Escape');
    await page.waitForSelector('.pgm-foot .btn'); await page.click('.pgm-foot .btn');
  }
  await page.waitForTimeout(500);
  const after = await heap();
  const left = await page.evaluate(() => [...document.querySelectorAll('.ar, .pgm, .pre, canvas')].map((x) => `${x.tagName}.${x.className}`));
  ok(left.length === baseLeft, `${tag}: depois de 6 partidas não sobra tela nem canvas da partida na página${left.length !== baseLeft ? ` (${left.join(', ')})` : ''}`);
  ok(after - before < 8e6, `${tag}: memória depois de 6 partidas cresce menos de 8 MB (${((after - before) / 1e6).toFixed(1)} MB)`);
  ok(errs.length === 0, `${tag}: sem erros no console${errs.length ? ` (${errs[0]})` : ''}`);
  await page.close();
}

await browser.close();
await app.close();
console.log(fails.length ? `\n${fails.length} verificação(ões) falharam.` : '\nTodas as verificações das partidas passaram.');
process.exit(fails.length ? 1 : 0);
