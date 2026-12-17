// Capturas automáticas da revelação de cada raridade jogável, pela mesma animação da abertura de
// pacotes (playOpening). Para cada raridade com carta no banco: abre um "pacote" só com essa carta,
// espera a fase "show" (carta revelada) e captura. No fim monta uma folha de contato por esporte.
// Uso: npm run revelacoes [-- pasta]  → padrão artifacts/revelacoes. Servidor próprio, dados temporários.
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { createRequire } from 'node:module';
const repo = new URL('..', import.meta.url).pathname.replace(/\/$/, '');
const { startServer } = await import(repo + '/server/index.js');
const require = createRequire(import.meta.url);
const pw = (() => { try { return require('playwright'); } catch { try { return require(path.join(process.env.NODE_PATH ?? '', 'playwright')); } catch { return null; } } })();
if (!pw) { console.error('Playwright não encontrado (mesmo requisito do npm run test:e2e).'); process.exit(2); }

const OUT = path.resolve(process.argv[2] ?? 'artifacts/revelacoes'); fs.mkdirSync(OUT, { recursive: true });
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kjh-rev-'));
process.env.KJH_ART_ONLY ??= 'auto'; // cartas de amostra sem foto: modo antigo
const app = await startServer({ port: 7792, host: '127.0.0.1', dataDir, cardsDir: path.join(dataDir, 'none'), autoSync: false });
const api = async (m, u, b, t) => (await fetch(app.url + '/api' + u, { method: m, headers: { 'content-type': 'application/json', ...(t ? { authorization: 'Bearer ' + t } : {}) }, body: b ? JSON.stringify(b) : undefined })).json();
const me = await api('POST', '/profiles', { username: 'revela', pin: '1234' });

const browser = await pw.chromium.launch();
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
const errors = [];
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
page.on('pageerror', (e) => errors.push(e.message));
await page.goto(app.url + '/');
await page.evaluate((t) => localStorage.setItem('kjh.session', t), me.token);
await page.reload();
await page.waitForSelector('body[data-ready="1"]', { timeout: 20000 });

const report = [];
for (const [sport, slug] of [['football', 'futebol'], ['basketball', 'basquete']]) {
  const styles = await api('GET', `/${sport}/styles`, null, me.token);
  const rarities = (styles.styles ?? styles).filter((s) => s.rarity_id && s.status === 'jogavel');
  const packs = await api('GET', `/${sport}/packs`, null, me.token);
  const pack = (packs.packs ?? packs)[0];
  for (const st of rarities) {
    const found = await api('GET', `/${sport}/cards?rarity=${encodeURIComponent(st.rarity_id)}&limit=1&sort=overall`, null, me.token);
    // Sem carta desta raridade no banco (promoções vêm da importação): usa a melhor carta real só com o
    // visual da raridade, marcada como amostra, como a galeria faz. Os dados do jogador não mudam.
    let card = found.cards?.[0];
    const sample = !card;
    if (sample) {
      const best = (await api('GET', `/${sport}/cards?limit=1&sort=overall`, null, me.token)).cards?.[0];
      if (!best) { report.push({ sport, rarity: st.rarity_id, name: st.name, shot: null, note: 'banco sem cartas' }); continue; }
      card = { ...best, styleSample: true, rarity_id: st.rarity_id, rarity: { ...(st.rarity ?? {}), id: st.rarity_id, name: st.name } };
    }
    const before = errors.length;
    const t0 = Date.now();
    // monta a abertura na própria página, com os módulos do jogo
    await page.evaluate(async ({ card, pack, sport }) => {
      const [{ playOpening, Sfx }, { ProfileBook }] = await Promise.all([import('/js/packfx.js'), import('/js/profiles.js')]);
      const el = (tag, attrs = {}, ...kids) => {
        const e = document.createElement(tag);
        for (const [k, v] of Object.entries(attrs ?? {})) {
          if (v == null || v === false) continue;
          if (k === 'class') e.className = v; else if (k.startsWith('on')) e.addEventListener(k.slice(2), v); else if (k === 'html') e.innerHTML = v; else e.setAttribute(k, v === true ? '' : v);
        }
        for (const kid of kids.flat()) if (kid != null && kid !== false) e.append(kid instanceof Node ? kid : document.createTextNode(String(kid)));
        return e;
      };
      window.__rev?.();
      const profiles = window.__revProfiles ??= await ProfileBook.load();
      const sfx = new Sfx(); sfx.on = false;
      window.__rev = playOpening({ el, profiles, pack, sport, items: [{ card, is_new: true }], sfx, summary: () => {}, onClose: () => {} });
    }, { card, pack, sport });
    await page.waitForSelector('.pk-stage[data-phase="present"]');
    const lvl = await page.getAttribute('.pk-stage', 'data-lvl');
    await page.waitForTimeout(400);
    await page.click('.pk-stage', { position: { x: 640, y: 400 } });
    let ok = true;
    await page.waitForSelector('.pk-stage[data-phase="show"]', { timeout: 20000 }).catch(() => { ok = false; });
    await page.waitForTimeout(500);
    const file = `${slug}-${st.rarity_id}.png`;
    await page.screenshot({ path: path.join(OUT, file) });
    report.push({ sport, rarity: st.rarity_id, name: st.name, sample, card: card.player_name, overall: card.overall, level: Number(lvl),
      ms_to_show: Date.now() - t0, reached_show: ok, errors: errors.slice(before), shot: file });
    await page.evaluate(() => { window.__rev?.(); window.__rev = null; document.querySelectorAll('.pk-stage').forEach((n) => n.remove()); });
  }
}

// folha de contato por esporte (miniaturas com nome, nível e tempo até a carta aparecer)
for (const slug of ['futebol', 'basquete']) {
  const rows = report.filter((r) => r.shot && r.shot.startsWith(slug));
  if (!rows.length) continue;
  const html = `<!doctype html><meta charset="utf-8"><style>body{margin:0;background:#0b0d12;color:#e8ecf3;font:13px system-ui}
    .g{display:grid;grid-template-columns:repeat(5,1fr);gap:8px;padding:8px}figure{margin:0}img{width:100%;display:block;border-radius:6px}
    figcaption{padding:3px 2px}b{display:block}</style><div class="g">${rows.map((r) => `<figure><img src="${r.shot}"><figcaption><b>${r.name}${r.sample ? ' (amostra)' : ''}</b>nível ${r.level} · ${(r.ms_to_show / 1000).toFixed(1)} s${r.reached_show ? '' : ' · NÃO CHEGOU À CARTA'}${r.errors.length ? ' · ERRO' : ''}</figcaption></figure>`).join('')}</div>`;
  const f = path.join(OUT, `folha-${slug}.html`);
  fs.writeFileSync(f, html);
  const sheet = await browser.newPage({ viewport: { width: 1600, height: 900 } });
  await sheet.goto('file://' + f);
  await sheet.waitForTimeout(300);
  await sheet.screenshot({ path: path.join(OUT, `folha-${slug}.png`), fullPage: true });
  await sheet.close();
}
fs.writeFileSync(path.join(OUT, 'relatorio.json'), JSON.stringify(report, null, 2));
await browser.close();
await app.close?.();
fs.rmSync(dataDir, { recursive: true, force: true });
const bad = report.filter((r) => r.shot && (!r.reached_show || r.errors.length));
console.log(`${report.filter((r) => r.shot).length} revelações capturadas (${report.filter((r) => r.sample).length} com carta de amostra), ${bad.length} com problema. Pasta: ${OUT}`);
for (const r of bad) console.log('  problema:', r.sport, r.rarity, r.reached_show ? '' : 'não chegou à carta', r.errors.join(' | '));
process.exit(bad.length ? 1 : 0);
