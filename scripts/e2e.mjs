#!/usr/bin/env node
// Fase 11: testes de ponta a ponta no navegador (Chromium via Playwright).
//
//   npm run test:e2e
//
// Banco em memória com o seed real (nada é gravado em data/). Percorre os fluxos principais
// como um jogador faria, clicando na interface:
//   perfil (criar, sair, entrar com PIN) → moedas do dia → abrir pacote (completo e rápido)
//   → coleção → Draft contra o computador → Fatal contra a IA → desafios → progresso
//   → sala de Fatal entre dois amigos (duas janelas) → chat e revanche → proposta de troca aceita e
//   confirmada → contraproposta.
// Falha se algum passo não acontecer ou se houver erro no console da página.
// Capturas: artifacts/e2e/*.png (fora do git).

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { openDatabase } from '../server/db/index.js';
import { SyncService } from '../server/import/service.js';
import { createServer } from '../server/index.js';
import { syncPackDefinitions } from '../server/packs/engine.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const OUT = path.join(ROOT, 'artifacts', 'e2e');
const require = createRequire(import.meta.url);

function loadPlaywright() {
  try { return require('playwright'); } catch { /* tenta o caminho global */ }
  try { return require(path.join(process.env.NODE_PATH ?? '', 'playwright')); } catch { return null; }
}

const results = [];
const consoleErrors = [];
const httpErrors = []; // respostas 4xx/5xx vistas pelas páginas (diagnóstico)
let base = '';

async function step(name, fn) {
  const t0 = Date.now();
  try {
    await fn();
    results.push({ name, ok: true, ms: Date.now() - t0 });
    console.log(`OK    ${name} (${Date.now() - t0} ms)`);
  } catch (e) {
    results.push({ name, ok: false, error: String(e?.message ?? e).split('\n')[0] });
    // a 1ª linha diz o que deu errado; a do "waiting for" diz em qual seletor (para achar instabilidade)
    const lines = String(e?.message ?? e).split('\n');
    console.log(`FALHA ${name}: ${lines[0]}${lines.find((l) => /waiting for/.test(l)) ? `\n      ${lines.find((l) => /waiting for/.test(l)).trim()}` : ''}`);
    throw e;
  }
}
const expect = (cond, msg) => { if (!cond) throw new Error(msg); };

async function api(method, url, body, token) {
  const res = await fetch(`${base}/api${url}`, { method, headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  return res.json();
}

async function newPage(browser, who) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(`${who}: ${m.text()}`); });
  page.on('pageerror', (e) => consoleErrors.push(`${who}: ${e.message} @ ${(e.stack ?? '').split('\n').slice(1, 3).join(' <- ').trim()}`));
  // pedido recusado pelo servidor: guarda o quê e o porquê (o console só diz "status 400")
  page.on('response', async (r) => {
    if (r.status() < 400 || r.status() === 401) return;
    const body = await r.text().catch(() => '');
    httpErrors.push(`${who}: ${r.status()} ${r.request().method()} ${new URL(r.url()).pathname} ${body.slice(0, 160)}`);
  });
  page.on('dialog', (d) => d.accept());
  // janela de confirmação do jogo (ui-dialog.js): aceita como o dialog acima, clicando no botão de verdade
  await page.addInitScript(() => {
    new MutationObserver(() => {
      const yes = document.querySelector('.ui-ask:not([data-e2e]) .ui-ask-row .btn:last-child');
      if (yes) { yes.closest('.ui-ask').dataset.e2e = '1'; setTimeout(() => yes.click(), 60); }
    }).observe(document, { childList: true, subtree: true }); // document: o <html> ainda não existe aqui
  });
  page.setDefaultTimeout(15000);
  return page;
}
const shot = (page, name) => page.screenshot({ path: path.join(OUT, `${name}.png`) });
// Espera a tela pronta e a rede quieta: a tela pode se redesenhar quando chegam dados (cartas,
// avisos), e um clique logo antes disso cai num botão que já saiu da página.
const go = async (page, hash) => {
  await page.goto(`${base}/${hash}`);
  await page.waitForSelector('body[data-ready="1"]', { timeout: 20000 });
  await page.waitForLoadState('networkidle', { timeout: 5000 }).catch(() => {});
};
const coinsOf = () => Number(document.querySelector('#wallet .pk-coins b')?.textContent.replace(/\D/g, '') || 0);

async function main() {
  const pw = loadPlaywright();
  if (!pw) { console.error('Playwright não encontrado. Instale com: npm i -D playwright && npx playwright install chromium'); process.exit(2); }
  fs.rmSync(OUT, { recursive: true, force: true });
  fs.mkdirSync(OUT, { recursive: true });

  const ctx = await openDatabase({ file: null });
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'kjh-e2e-'));
  const sync = new SyncService({ db: ctx.db, repos: ctx.repos, dataDir: tmp, log: () => {} });
  sync.applySeedsIfEmpty();
  sync.ensureBaseCards();
  syncPackDefinitions(ctx.db);
  const server = createServer({ ...ctx, sync });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
  const browser = await pw.chromium.launch();
  let failed = false;

  try {
    const A = await newPage(browser, 'ana');

    await step('perfil: criar pela tela de entrada', async () => {
      await go(A, '#/futebol/pacotes');
      await A.fill('input[name=new-username]', 'ana_e2e');
      await A.fill('input[name=new-display]', 'Ana');
      await A.fill('input[name=new-pin]', '4321');
      await A.click('button:has-text("Criar e começar")');
      await A.waitForSelector('.pk-list .pk-item');
      expect((await A.getAttribute('#wallet .pk-coins', 'title'))?.includes('Ana'), 'carteira não mostra o perfil');
    });

    await step('perfil: sair e entrar de novo com o PIN (PIN errado é recusado)', async () => {
      await A.click('#wallet .who-menu summary'); // menu do perfil
      await A.click('#wallet button:has-text("Sair")');
      const errs0 = consoleErrors.length;
      await A.waitForSelector('input[name=pin]');
      await A.fill('input[name=username]', 'ana_e2e');
      await A.fill('input[name=pin]', '0000');
      await A.click('form:has(input[name=pin]) button.btn');
      await A.waitForSelector('.msg.err:not([hidden])');
      // o 401 do PIN errado é esperado: o navegador o registra no console
      for (let i = consoleErrors.length - 1; i >= errs0; i--) if (/401/.test(consoleErrors[i])) consoleErrors.splice(i, 1);
      await A.fill('input[name=pin]', '4321');
      await A.click('form:has(input[name=pin]) button.btn');
      await A.waitForSelector('.pk-list .pk-item');
    });

    await step('loja: moedas do dia somam na carteira', async () => {
      // central de avisos: o sino mostra o bônus diário esperando
      await A.waitForSelector('#wallet .bell-n:not([hidden])');
      await A.click('#wallet .bell-menu summary');
      await A.waitForSelector('#wallet .notices a[data-kind=daily]');
      await A.waitForTimeout(250);
      await shot(A, '02a-avisos');
      await A.click('#wallet .bell-menu summary');
      const before = await A.evaluate(coinsOf);
      await A.click('button:has-text("Pegar RC do dia")');
      await A.waitForFunction((b) => Number(document.querySelector('#wallet .pk-coins b')?.textContent.replace(/\D/g, '') || 0) > b, before); // função, não texto: a CSP do jogo bloqueia eval
      await A.waitForSelector('button:has-text("Pegar RC do dia")', { state: 'hidden' });
    });

    await step('pacote: abertura completa (apresentação → revelação → grade final)', async () => {
      const before = await A.evaluate(coinsOf);
      await A.click('.pk-item button[data-pack="fb_prata"]'); // pago: as moedas têm de baixar
      await A.waitForSelector('.pk-stage');
      // a embalagem sai do lugar dela na loja (Prompt Master, Entrega 2)
      expect(await A.$eval('.pk-stage', (n) => n.classList.contains('from-shop')), 'a abertura não partiu da embalagem da loja');
      await A.waitForTimeout(600);
      await shot(A, '01-pack-stage');
      let parade = null;
      for (let i = 0; i < 60 && !(await A.$('.pk-sum')); i++) {
        parade ??= await A.$eval('.pk-parade-count', (n) => n.textContent).catch(() => null);
        await A.mouse.click(640, 450).catch(() => {});
        await A.waitForTimeout(300);
      }
      expect(/^Carta \d+ de \d+$/.test(parade ?? ''), `apresentação individual das outras cartas não apareceu (${parade})`);
      await A.waitForSelector('.pk-sum .pk-cell');
      await A.waitForTimeout(1800); // as cartas terminam de virar
      await shot(A, '02-pack-summary');
      await A.click('.pk-sum button:has-text("Voltar à loja")');
      await A.waitForSelector('.pk-stage', { state: 'detached' });
      await A.waitForFunction((b) => Number(document.querySelector('#wallet .pk-coins b')?.textContent.replace(/\D/g, '') || 0) < b, before);
    });

    await step('pacote: abertura rápida, Bronze grátis e histórico de pacotes', async () => {
      await A.check('.pk-opts input[type=checkbox] >> nth=0');
      const before = await A.evaluate(coinsOf);
      if (!(await A.textContent('.pk-item:has(button[data-pack="fb_bronze"]) .pk-price')).includes('Grátis')) throw new Error('Bronze não aparece como grátis');
      await A.click('.pk-item button[data-pack="fb_bronze"]');
      await A.waitForSelector('.pk-sum .pk-cell');
      await A.click('.pk-sum button:has-text("Voltar à loja")');
      await A.waitForSelector('.pk-hist .pk-hrow >> nth=1');
      if ((await A.evaluate(coinsOf)) !== before) throw new Error('o Bronze grátis cobrou moedas');
    });

    // cartas suficientes para Draft, Fatal e desafios (pelos mesmos pacotes da loja)
    const token = await A.evaluate(() => localStorage.getItem('kjh.session'));
    for (let i = 0; i < 8; i++) { const r = await api('POST', '/football/packs/fb_prata/open', {}, token); if (r.error) break; }

    await step('coleção: cartas abertas aparecem', async () => {
      await go(A, '#/futebol/colecao');
      await A.waitForSelector('.kcard');
      expect((await A.$$('.kcard')).length >= 10, 'poucas cartas na coleção');
      await shot(A, '03-collection');
    });

    await step('coleção 2.0: favoritar, lista de desejos, álbum e comparar duas cartas', async () => {
      await go(A, '#/futebol/colecao');
      await A.waitForSelector('.col-grid .card-cell');
      await A.click('.col-grid .card-cell >> nth=0');
      await A.click('.col-side-act button:has-text("Favoritar")');
      await A.waitForSelector('.col-grid .col-fav');
      await A.click('.col-side-act button:has-text("Comparar")');
      await A.click('.col-grid .card-cell >> nth=1');
      await A.click('.col-side-act button:has-text("Comparar")');
      await A.selectOption('.col-tools select >> nth=0', 'fav');
      await A.waitForFunction(() => document.querySelectorAll('.col-grid .card-cell').length === 1);
      await A.selectOption('.col-tools select >> nth=0', 'missing');
      await A.click('.col-wish >> nth=0');
      await A.waitForSelector('.col-wish.on');
      await A.selectOption('.col-tools select >> nth=0', 'wish');
      await A.waitForFunction(() => document.querySelectorAll('.col-grid .col-cell').length === 1);
      // álbum: páginas por clube com vagas numeradas; seta → vai para a próxima página
      await A.selectOption('.col-tools select >> nth=0', 'album');
      await A.waitForSelector('.al-grid .al-slot.got');
      const firstPage = await A.textContent('.al-head h2');
      await A.keyboard.press('ArrowRight');
      await A.waitForFunction((t) => document.querySelector('.al-head h2')?.textContent !== t, firstPage);
      await A.click('.al-kind:has-text("Raridades")');
      await A.waitForSelector('.al-tab.on');
      await shot(A, '03d-album');
      await A.click('.cmp-tray a:has-text("Comparar")');
      // as cartas vêm de pacotes aleatórios: goleiro × linha com o mesmo overall não tem nota maior; basta a tabela
      await A.waitForSelector('.cmp-table tbody tr');
      expect((await A.$$('.cmp-card')).length === 2, 'comparação sem as duas cartas');
      await shot(A, '03c-comparar');
      await A.click('.cmp-card button:has-text("Trocar") >> nth=0');
      await A.waitForSelector('.cmp-page a:has-text("Ir para a Coleção")');
    });

    await step('controle (gamepad simulado): RB/LB trocam o esporte, direcional anda pelo menu e A confirma', async () => {
      await go(A, '#/');
      await A.waitForSelector('.hm2-sport.on');
      // controle falso: a página lê navigator.getGamepads() a cada quadro
      await A.evaluate(() => {
        window.__pad = { index: 0, buttons: Array.from({ length: 16 }, () => ({ pressed: false })), axes: [0, 0] };
        Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: () => [window.__pad] });
        window.dispatchEvent(new Event('gamepadconnected'));
      });
      const press = async (i) => {
        await A.evaluate((b) => { window.__pad.buttons[b].pressed = true; }, i);
        await A.waitForTimeout(80);
        await A.evaluate((b) => { window.__pad.buttons[b].pressed = false; }, i);
        await A.waitForTimeout(80);
      };
      await press(5); // RB
      await A.waitForSelector('.hm2-sport.on:has-text("Basquete")');
      await press(4); // LB
      await A.waitForSelector('.hm2-sport.on:has-text("Futebol")');
      await press(13); // direcional para baixo
      expect(await A.evaluate(() => document.activeElement?.classList.contains('hm2-mode')), 'direcional não levou ao menu de modos');
      expect(await A.evaluate(() => document.documentElement.classList.contains('pad')), 'foco do controle não ficou visível');
      const before = await A.evaluate(() => location.hash);
      await press(0); // A
      await A.waitForFunction((h) => location.hash !== h, before);
      await A.evaluate(() => { Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: () => [] }); });
    });

    await step('início e perfil: barra de 6 destinos, melhor carta real e níveis', async () => {
      await go(A, '#/');
      const nav = await A.$$eval('#mainnav a', (as) => as.map((a) => a.textContent.trim()));
      expect(nav.join('|') === 'Início|Futebol|Basquete|Coleção|Social|Perfil', `barra principal: ${nav.join('|')}`);
      await A.waitForSelector('.hm-hero .kcard');
      const best = await A.$eval('.hm-hero', (a) => a.getAttribute('href'));
      expect(best?.startsWith('#/carta/'), 'melhor carta sem link para o detalhe');
      expect((await A.$$('.hm-recent a')).length > 0, 'últimas cartas vazias');
      await shot(A, '03b-home');
      // menu principal: E troca para o basquete (acento laranja), Q volta; setas andam pelos modos
      await A.keyboard.press('e');
      await A.waitForSelector('.hm2-sport.on:has-text("Basquete")');
      expect(await A.evaluate(() => document.body.dataset.sport) === 'basketball', 'acento não mudou para o basquete');
      await A.keyboard.press('q');
      await A.waitForSelector('.hm2-sport.on:has-text("Futebol")');
      await A.keyboard.press('ArrowDown');
      expect(await A.evaluate(() => document.activeElement?.classList.contains('hm2-mode')), 'setas não levam ao menu de modos');
      await A.click('#mainnav a:has-text("Perfil")');
      await A.waitForSelector('.pf-sport.fb dd');
      expect((await A.$$('.pf-sport')).length === 2, 'perfil sem os dois esportes');
      await A.click('#mainnav a:has-text("Coleção")');
      await A.waitForSelector('#sport-switch .seg a.on');
    });

    await step('Draft: formação → capitão → 11 posições → partida', async () => {
      await go(A, '#/futebol/draft');
      await A.click('.sq-intro .btn');
      await A.click('.sq-form');
      await A.waitForSelector('.sq-opt');
      await A.click('.sq-opt');
      await A.waitForSelector('.sq-pitch');
      for (let k = 0; k < 15; k++) {
        await A.waitForTimeout(150); // o campo redesenha depois de cada escolha
        if (!(await A.$('.sq-slot.empty'))) break;
        await A.locator('.sq-slot.empty').first().click();
        await A.waitForSelector('.sq-modal .sq-opt');
        await A.click('.sq-modal .sq-opt');
        await A.waitForFunction(() => !document.querySelector('.sq-modal'));
      }
      // selecionar um jogador acende as vagas onde ele joga e apaga as outras
      await A.locator('.sq-pitch .sq-slot').nth(10).click();
      await A.waitForSelector('.sq-slot.sel');
      const marked = (await A.$$('.sq-pitch .sq-slot.fit')).length + (await A.$$('.sq-pitch .sq-slot.nofit')).length;
      expect(marked === (await A.$$('.sq-pitch .sq-slot')).length - 1 && (await A.$$('.sq-pitch .sq-slot.nofit')).length >= 1, 'ao selecionar, cada outra vaga fica acesa (joga ali) ou apagada');
      await shot(A, '04b-draft-vagas');
      // goleiro (vaga 0) no lugar de um atacante: pede confirmação; cancelar não troca
      const lineup = () => A.$$eval('.sq-pitch .sq-slot', (n) => n.map((x) => x.getAttribute('aria-label')).join('|'));
      const before = await lineup();
      await A.locator('.sq-pitch .sq-slot').nth(0).click();
      await A.waitForSelector('.ui-ask');
      expect(/fora de posição/i.test(await A.textContent('.ui-ask')), 'aviso de fora de posição');
      await A.keyboard.press('Escape'); // cancela (o mesmo que o botão Cancelar)
      await A.waitForFunction(() => !document.querySelector('.ui-ask') && !document.querySelector('.sq-slot.sel'));
      await A.waitForTimeout(300);
      expect(await lineup() === before, 'cancelar o aviso não troca ninguém de lugar');
      // botão direito (ou toque longo) mostra as estatísticas da carta
      await A.locator('.sq-pitch .sq-slot').nth(10).click({ button: 'right' });
      await A.waitForSelector('.sq-stats-card .sq-attr-table tr');
      await A.waitForTimeout(400); // espera a janela terminar de entrar
      await shot(A, '04c-draft-estatisticas');
      await A.click('.sq-stats-list .btn');
      await A.waitForFunction(() => !document.querySelector('.sq-modal'));
      await shot(A, '04-draft-pitch');
      await A.click('text=Time pronto');
      await A.waitForSelector('.sq-rounds');
      await A.click('.sq-top .btn');
      // campo animado (Prompt Master, Entrega 4): placar ao vivo, simular até o fim, depois o resultado
      await A.waitForSelector('.pre-start');
      // pré-jogo (Prompt Master, seção 14): escudos, comparação e titulares antes da partida
      expect((await A.$$('.pre-lineup.home .pre-slot, .pre-lineup.away .pre-slot')).length >= 10, 'titulares dos dois times no pré-jogo');
      await A.waitForTimeout(1000); // espera a entrada das cartas
      await shot(A, '05a0-pre-jogo');
      await A.click('.pre-start');
      await A.waitForSelector('.pt-field');
      await A.waitForTimeout(1500);
      await shot(A, '05a-draft-campo');
      await A.click('.ar-btn:has-text("Simular até o fim")');
      await A.waitForSelector('.ar-live.final');
      const campo = await A.$$eval('.ar-sc', (n) => n.map((x) => x.textContent).join('x'));
      await A.click('.ar-ctrl .btn:has-text("Ver resultado")');
      // pós-jogo (Entrega 5): sequência de momentos, depois o resumo em abas
      await A.waitForSelector('.pgm-scene');
      await shot(A, '05b-pos-jogo-sequencia');
      await A.click('.pgm-ctrl .ar-btn:has-text("Ver resumo")');
      await A.waitForSelector('.pgm-foot .btn');
      const fim = await A.$$eval('.pgm-sc', (n) => n.map((x) => x.textContent).join('x'));
      expect(campo === fim, `placar do campo (${campo}) diferente do resultado (${fim})`);
      expect((await A.$$('.pgm-text p')).length >= 1, 'resumo automático da partida');
      await A.click('.pgm-tab[data-tab="players"]');
      await A.waitForSelector('.pgm-ptable tr[data-id]');
      await A.click('.pgm-ptable tr[data-id]');
      await A.waitForSelector('.pgm-side:not([hidden]) h3');
      await shot(A, '05-draft-match');
      await A.click('.pgm-foot .btn');
      await A.waitForSelector('.sq-rounds');
    });

    await step('Fatal contra a IA: partida até o fim', async () => {
      await go(A, '#/futebol/fatal');
      await A.click('.ft-diff >> nth=0');
      await A.waitForSelector('.ft-card');
      for (let k = 0; k < 40 && !(await A.$('.ft-end')); k++) {
        if (await A.$('.ft-duel')) { await A.click('.ft-duel'); await A.waitForTimeout(150); continue; }
        const card = await A.$('.ft-card:not([disabled])');
        if (!card) { await A.waitForTimeout(200); continue; }
        const answering = await A.$('.ft-val');
        await card.click();
        if (!answering) { await A.waitForSelector('.ft-cat'); await A.click('.ft-cat >> nth=1'); }
        await A.waitForTimeout(200);
      }
      await A.waitForSelector('.ft-end');
      await shot(A, '06-fatal-end');
    });

    await step('desafios: lista e entrega de um desafio', async () => {
      await go(A, '#/futebol/desafios');
      await A.waitForSelector('.ch-item');
      await A.waitForSelector('.ch-gr');
      expect(await A.$('.ch-item .pk-guar:has-text("semanal")'), 'desafio semanal com prazo');
      await shot(A, '07a-challenges');
      await A.click('[data-ch=fb_ch_primeiros] .btn');
      await A.waitForSelector('.ch-req.live li');
      await A.click('text=+ Escolher cartas');
      await A.waitForSelector('.sq-modal:last-of-type .sq-opts .sq-opt');
      const L = A.locator('.sq-modal:last-of-type .sq-opts .sq-opt');
      const n = await L.count();
      for (let i = 1; i <= Math.min(3, n); i++) await L.nth(n - i).click();
      await A.click('.sq-modal:last-of-type >> text=Pronto');
      await A.click('text=Entregar');
      await A.waitForTimeout(1000);
      await shot(A, '07-challenge');
      const list = await api('GET', '/football/challenges', null, token);
      const ch = list.find((c) => c.id === 'fb_ch_primeiros');
      expect(ch && (ch.completions > 0 || ch.available === false), `desafio não foi concluído: ${JSON.stringify(ch)?.slice(0, 200)}`);
    });

    await step('Draft League: monta o time no draft e joga a liga com ele', async () => {
      // o draft clássico do passo anterior pode continuar aberto (se ganhou a 1ª rodada): abandona antes
      await A.evaluate(async () => {
        const h = { Authorization: `Bearer ${localStorage.getItem('kjh.session')}`, 'content-type': 'application/json' };
        const cur = (await (await fetch('/api/football/draft', { headers: h })).json()).current;
        if (cur) await fetch(`/api/drafts/${cur.id}/abandon`, { method: 'POST', headers: h, body: '{}' });
      });
      await go(A, '#/futebol/draft');
      await A.waitForSelector('.sq-intro button[data-kind="liga"]');
      await shot(A, '05a-draft-intro');
      await A.click('.sq-intro button[data-kind="liga"]');
      await A.click('.sq-form');
      await A.waitForSelector('.sq-opt');
      await A.click('.sq-opt');
      await A.waitForSelector('.sq-pitch');
      for (let k = 0; k < 15; k++) {
        await A.waitForTimeout(150);
        if (!(await A.$('.sq-slot.empty'))) break;
        await A.locator('.sq-slot.empty').first().click();
        await A.waitForSelector('.sq-modal .sq-opt');
        await A.click('.sq-modal .sq-opt');
        await A.waitForFunction(() => !document.querySelector('.sq-modal'));
      }
      await A.click('text=Time pronto');
      await A.click('text=Começar a Draft League');
      await A.waitForSelector('.sq-top h2:has-text("Draft League")');
      await A.waitForSelector('.lg-table tbody tr:nth-child(8)');
      await A.click('.sq-top .btn:has-text("Jogar rodada")');
      await A.waitForSelector('.pre-start');
      await A.click('.pre-start');
      await A.waitForSelector('.pt-field');
      await A.click('.ar-btn:has-text("Simular até o fim")');
      await A.click('.ar-ctrl .btn:has-text("Ver resultado")');
      await A.keyboard.press('Escape');
      await A.waitForSelector('.pgm-foot .btn');
      await A.click('.pgm-foot .btn');
      await A.waitForSelector('.sq-top p:has-text("Rodada 2 de 7")');
      await shot(A, '05b-draft-league');
    });

    await step('progresso: nível, missões, conquistas, coleções de time e histórico', async () => {
      await go(A, '#/futebol/progresso');
      await A.waitForSelector('.pg-level');
      const claim = await A.$('.pg-item.claimable .btn');
      if (claim) { await claim.click(); await A.waitForTimeout(500); }
      await A.click('.pg-nav >> text=Conquistas');
      await A.waitForSelector('.pg-grid');
      await A.click('.pg-nav >> text=Coleções');
      await A.waitForSelector('.pg-set');
      await A.click('.pg-kinds >> text=Nações');
      await A.waitForSelector('.pg-kinds button[data-kind=nation]:not(.ghost)');
      await A.waitForSelector('.pg-set'); // coleções por nacionalidade
      await shot(A, '08a-progress-nations');
      await A.click('.pg-kinds >> text=Raridades');
      await A.waitForSelector('.pg-kinds button[data-kind=rarity]:not(.ghost)');
      await A.waitForSelector('.pg-set');
      await A.click('.pg-nav >> text=Histórico');
      await A.waitForSelector('.pg-hist');
      expect(/Draft|Fatal/.test(await A.textContent('.pg-hist')), 'histórico sem as partidas jogadas');
      await shot(A, '08-progress-history');
    });

    // ---- basquete: Draft com quinteto, jogo com box score e Meu time
    for (const pk of ['bk_safira', 'bk_esmeralda']) await api('POST', `/basketball/packs/${pk}/open`, {}, token);

    await step('basquete: Draft rápido grátis (capitão → quinteto e banco → um jogo com box score → reseta)', async () => {
      await go(A, '#/basquete/draft');
      const coinsBefore = await A.evaluate(() => document.querySelector('.sq-intro') && fetch('/api/me', { headers: { Authorization: `Bearer ${localStorage.getItem('kjh.session')}` } }).then((r) => r.json()).then((j) => j.progress?.basketball?.coins ?? null));
      await A.click('.sq-intro button[data-quick]');
      await A.waitForSelector('.sq-opt');
      await A.click('.sq-opt');
      await A.waitForSelector('.sq-court');
      for (let k = 0; k < 12; k++) {
        await A.waitForTimeout(150);
        if (!(await A.$('.sq-slot.empty'))) break;
        await A.locator('.sq-slot.empty').first().click();
        await A.waitForSelector('.sq-modal .sq-opt');
        await A.click('.sq-modal .sq-opt');
        await A.waitForFunction(() => !document.querySelector('.sq-modal'));
      }
      await shot(A, '11-bk-draft-court');
      await A.click('text=Time pronto');
      await A.waitForSelector('.sq-rounds');
      await A.click('.sq-top .btn');
      // quadra animada (Prompt Master, Entrega 3): placar ao vivo, simular até o fim, depois o resultado
      await A.waitForSelector('.pre-start');
      await A.click('.pre-start');
      await A.waitForSelector('.ar-court');
      await A.waitForTimeout(1500);
      await shot(A, '12a-bk-quadra');
      await A.click('.ar-btn:has-text("Simular até o fim")');
      await A.waitForSelector('.ar-live.final');
      const arena = await A.$$eval('.ar-sc', (n) => n.map((x) => x.textContent).join('x'));
      await A.click('.ar-ctrl .btn:has-text("Ver resultado")');
      await A.click('.pgm-ctrl .ar-btn:has-text("Ver resumo")');
      await A.waitForSelector('.pgm-foot .btn');
      const result = await A.$$eval('.pgm-sc', (n) => n.map((x) => x.textContent).join('x'));
      expect(arena === result, `placar da quadra (${arena}) diferente do resultado (${result})`);
      await A.click('.pgm-tab[data-tab="stats"]');
      expect((await A.$$('.pgm-statsfull .pgm-bar')).length >= 10, 'comparação entre os times');
      await A.click('.pgm-tab[data-tab="players"]');
      expect((await A.$$('.pgm-ptable tr[data-id]')).length >= 10, 'estatísticas dos dois times');
      await shot(A, '12-bk-boxscore');
      await A.click('.pgm-foot .btn');
      await A.waitForSelector('.sq-final h2:has-text("draft rápido")');
      const coinsAfter = await A.evaluate(() => fetch('/api/me', { headers: { Authorization: `Bearer ${localStorage.getItem('kjh.session')}` } }).then((r) => r.json()).then((j) => j.progress?.basketball?.coins ?? null));
      expect(coinsBefore == null || coinsAfter > coinsBefore, 'draft rápido não cobra e paga pelo resultado');
      await A.click('.sq-final button:has-text("Novo draft")');
      await A.waitForSelector('.sq-intro button[data-quick]');
    });

    await step('basquete: Meu time preenchido com a coleção', async () => {
      await go(A, '#/basquete/time');
      await A.waitForSelector('.sq-court');
      // espera a resposta do servidor: se falhar, a mensagem diz se o clique se perdeu ou se a tela não atualizou
      const [resp] = await Promise.all([
        A.waitForResponse((r) => r.url().includes('/squad/auto'), { timeout: 10000 }).catch(() => null),
        A.click('text=Preencher com as melhores'),
      ]);
      expect(resp, 'o clique em "Preencher com as melhores" não chegou ao servidor (botão trocado durante o desenho da tela?)');
      expect(resp.ok(), `o servidor recusou o preenchimento: ${resp.status()} ${await resp.text().catch(() => '')}`);
      // a coleção do teste vem de pacotes aleatórios: pode faltar carta de alguma posição (ex.: nenhum pivô).
      // Regra conferida: nenhuma vaga vazia tem um jogador de fora do quinteto que caberia nela.
      const sq = await resp.json();
      const owned = await api('GET', '/basketball/collection?limit=500', null, await A.evaluate(() => localStorage.getItem('kjh.session')));
      const fits = (c, slot) => (sq.positions_ok[slot] ?? [slot]).some((x) => x === c.position || (c.alt_positions ?? []).includes(x));
      const empty = sq.formation.slots.map((sl, i) => (sq.slots[i] ? null : sl.pos)).filter(Boolean);
      const inTeam = new Set(sq.slots.filter(Boolean).map((u) => sq.card_of[u]).map((id) => owned.cards.find((r) => r.card_id === id)?.card?.player_id));
      for (const pos of empty) expect(!owned.cards.some((r) => r.card && !inTeam.has(r.card.player_id) && fits(r.card, pos)), `vaga ${pos} ficou vazia, mas há jogador livre para ela`);
      await A.waitForFunction((n) => document.querySelectorAll('.sq-court .sq-slot:not(.empty)').length >= n, 5 - empty.length, { timeout: 10000 });
      await shot(A, '13-bk-squad');
    });

    await step('basquete: Liga — começa a temporada, joga uma rodada e a tabela anda', async () => {
      // a liga exige os 5 titulares; as cartas do teste vêm de pacotes aleatórios e pode faltar uma posição:
      // abre pacotes grátis até o "Preencher com as melhores" completar o quinteto (era a causa do 400 intermitente)
      const tk = await A.evaluate(() => localStorage.getItem('kjh.session'));
      let full = 0;
      for (let i = 0; i < 20; i++) {
        const sq = await api('GET', '/basketball/squad', null, tk);
        const auto = await api('POST', '/basketball/squad/auto', { formation: sq.formation?.id ?? '' }, tk);
        full = (auto.slots ?? []).filter(Boolean).length;
        if (full >= 5) break;
        await api('POST', '/basketball/packs/bk_basico/open', {}, tk);
      }
      expect(full >= 5, `quinteto incompleto mesmo depois de abrir pacotes (${full}/5)`);
      await go(A, '#/basquete/liga');
      await A.click('.sq-intro .btn:has-text("Começar temporada")');
      await A.waitForSelector('.lg-table tbody tr:nth-child(8)');
      await A.click('.sq-top .btn:has-text("Jogar rodada")');
      await A.waitForSelector('.pre-start');
      await A.click('.pre-start');
      await A.waitForSelector('.ar-court');
      await A.waitForTimeout(800);
      await A.click('.ar-btn:has-text("Simular até o fim")');
      await A.click('.ar-ctrl .btn:has-text("Ver resultado")');
      await A.keyboard.press('Escape');
      await A.waitForSelector('.pgm-foot .btn');
      await A.click('.pgm-foot .btn');
      await A.waitForSelector('.lg-table');
      const played = await A.$$eval('.lg-table tbody tr', (rows) => rows.map((r) => Number(r.children[2].textContent)));
      expect(played.length === 8 && played.every((n) => n === 1), 'todos jogaram a rodada 1');
      await shot(A, '13b-bk-liga');
    });

    // ---- dois jogadores: sala de Fatal e troca
    const B = await newPage(browser, 'bia');
    let C = null;
    await step('amigos: segunda pessoa entra por convite direto e as duas jogam o Fatal', async () => {
      const bia = await api('POST', '/profiles', { username: 'bia_e2e', pin: '1234' });
      for (let i = 0; i < 8; i++) { const r = await api('POST', '/football/packs/fb_prata/open', {}, bia.token); if (r.error) break; }
      await B.goto(`${base}/`);
      await B.evaluate((t) => localStorage.setItem('kjh.session', t), bia.token);
      await go(A, '#/futebol/amigos');
      await A.waitForSelector('.mp-conn[data-s=on]');
      await A.click('text=Criar sala de Fatal');
      await A.waitForSelector('.mp-code.big');
      const code = (await A.textContent('.mp-code.big')).trim();
      await go(B, '#/futebol/amigos');
      await B.reload(); // mudar só o "#" não recarrega: a sessão gravada agora só vale depois de recarregar
      await B.waitForSelector('body[data-ready="1"]');
      // convite direto: A chama B pelo nome; o convite chega ao vivo e B entra com um clique
      await A.fill('.mp-invite-form input', 'bia_e2e');
      await A.click('.mp-invite-form button');
      await B.waitForSelector(`.mp-invite:has-text("${code}")`);
      await B.click('.mp-invite >> text=Entrar');
      await B.waitForSelector('.mp-code.big');
      await A.waitForSelector('.mp-member:nth-child(2).on');
      // espectador: uma terceira pessoa assiste pelo código, sem ocupar vaga
      const caio = await api('POST', '/profiles', { username: 'caio_e2e', pin: '1234' });
      C = await newPage(browser, 'caio');
      await C.goto(`${base}/`);
      await C.evaluate((t) => localStorage.setItem('kjh.session', t), caio.token);
      await C.reload();
      await go(C, '#/futebol/amigos');
      await C.waitForSelector('body[data-ready="1"]');
      await C.fill('.mp-code-in', code);
      await C.click('form >> text=Assistir');
      await C.waitForSelector('.mp-spectator');
      await A.waitForSelector('.mp-specs:has-text("caio_e2e")');
      await A.click('text=Pronto com este baralho');
      await B.click('text=Pronto com este baralho');
      await A.waitForSelector('button:has-text("Começar"):not([disabled])');
      await A.click('text=Começar');
      await A.waitForSelector('.ft-hand');
      await B.waitForSelector('.ft-hand');
      for (let k = 0; k < 120; k++) {
        if ((await A.$('.ft-end')) && (await B.$('.ft-end'))) break;
        let acted = false;
        for (const P of [A, B]) {
          const card = await P.$('.ft-card:not([disabled])');
          if (!card) continue;
          const answering = await P.$('.ft-val');
          await card.click();
          if (!answering) { await P.waitForSelector('.ft-cat'); await P.click('.ft-cat >> nth=2'); }
          acted = true;
          await P.waitForTimeout(200);
          break;
        }
        if (!acted) await A.waitForTimeout(200);
      }
      await A.waitForSelector('.ft-end');
      await B.waitForSelector('.ft-end');
      await C.waitForSelector('.ft-end');
      expect(!(await C.$('.ft-hand')), 'espectador não tem mão');
      expect((await C.$$('.ft-log li')).length === 7, 'espectador vê as 7 rodadas');
      await shot(C, '09-room-fatal-espectador');
      await C.context().close();
      await shot(A, '09-room-fatal-a');
      await shot(B, '09-room-fatal-b');
    });

    await step('amigos: chat da sala (texto puro) e revanche com um clique', async () => {
      await A.fill('.mp-chat input', 'boa <b>partida</b>');
      await A.click('.mp-chat >> text=Enviar');
      await B.waitForSelector('.mp-chatlog li:has-text("boa <b>partida</b>")');
      expect(!(await B.$('.mp-chatlog b:has-text("partida")')), 'o HTML digitado não pode virar marcação');
      // silenciar some com as mensagens só para quem silenciou; desfazer traz de volta
      await B.click('.mp-chatlog li:has-text("partida") >> text=silenciar');
      await B.waitForSelector('.mp-unmute');
      expect(!(await B.$('.mp-chatlog li:has-text("partida")')), 'mensagem de quem foi silenciado continua aparecendo');
      await shot(B, '09a-chat-silenciado');
      await B.click('.mp-unmute');
      await B.waitForSelector('.mp-chatlog li:has-text("partida")');
      // o autor apaga a própria mensagem (o chat aceita ~1 mensagem por segundo)
      await A.waitForTimeout(900);
      await A.fill('.mp-chat input', 'mensagem errada');
      await A.click('.mp-chat >> text=Enviar');
      await B.waitForSelector('.mp-chatlog li:has-text("mensagem errada")');
      await A.click('.mp-chatlog li:has-text("mensagem errada") >> text=apagar');
      await B.waitForSelector('.mp-chatlog li:has-text("mensagem errada")', { state: 'detached' });
      await A.click('.ft-end >> text=Revanche');
      await A.waitForSelector('.mp-code.big');
      const code = (await A.textContent('.mp-code.big')).trim();
      await B.waitForSelector('text=Entrar na revanche');
      await B.click('text=Entrar na revanche');
      await B.waitForSelector(`.mp-code.big:has-text("${code}")`);
      await A.waitForSelector('.mp-member:nth-child(2).on');
      await shot(B, '09b-rematch');
      await A.click('text=Sair da sala');
    });

    await step('amigos: troca proposta, aceita e confirmada (atualização ao vivo nas duas telas)', async () => {
      await go(A, '#/futebol/amigos');
      await go(B, '#/futebol/amigos');
      await A.click('text=Propor troca');
      await A.selectOption('.mp-newtrade select', 'bia_e2e');
      await A.waitForSelector('button:has-text("Escolher cartas do amigo"):not([disabled])');
      await A.click('text=Escolher minhas cartas');
      await A.waitForSelector('.sq-modal:last-of-type .sq-opt');
      await A.locator('.sq-modal:last-of-type .sq-opts .sq-opt').nth(0).click();
      await A.click('.sq-modal:last-of-type >> text=Pronto');
      await A.click('text=Escolher cartas do amigo');
      await A.waitForSelector('.sq-modal:last-of-type .sq-opt');
      await A.locator('.sq-modal:last-of-type .sq-opts .sq-opt').nth(0).click();
      await A.click('.sq-modal:last-of-type >> text=Pronto');
      await A.click('text=Enviar proposta');
      await B.waitForSelector('.mp-trade.pending button:has-text("Aceitar")');
      await B.click('text=Aceitar');
      await A.waitForSelector('text=Confirmar troca');
      await A.click('text=Confirmar troca');
      await A.waitForSelector('.mp-trade.completed', { state: 'attached' });
      await B.waitForSelector('.mp-trade.completed', { state: 'attached' });
      await shot(B, '10-trade-done');
    });

    await step('amigos: contraproposta inverte a troca e recusa a original', async () => {
      await A.click('text=Propor troca');
      await A.selectOption('.mp-newtrade select', 'bia_e2e');
      await A.waitForSelector('button:has-text("Escolher cartas do amigo"):not([disabled])');
      await A.click('text=Escolher minhas cartas');
      await A.waitForSelector('.sq-modal:last-of-type .sq-opt');
      await A.locator('.sq-modal:last-of-type .sq-opts .sq-opt').nth(0).click();
      await A.click('.sq-modal:last-of-type >> text=Pronto');
      await A.click('text=Enviar proposta');
      await B.waitForSelector('.mp-trade.pending button:has-text("Contraproposta")');
      await B.click('.mp-trade.pending >> text=Contraproposta');
      await B.waitForSelector('.mp-newtrade select[disabled]');
      await B.fill('.mp-newtrade input[aria-label="RC que você pede"]', '50');
      await B.click('text=Enviar contraproposta');
      await A.waitForSelector('.mp-trade.pending .mp-tag:has-text("contraproposta")');
      await A.waitForSelector('.mp-trade.pending button:has-text("Aceitar")');
      await shot(A, '10b-counter');
    });

    await step('Rivals Championship: criar pela tela, amiga entra pelo código, chave com folga; retrospecto do Fatal jogado', async () => {
      await go(A, '#/futebol/amigos');
      await A.waitForSelector('.ch-box');
      // retrospecto: o Fatal entre amigos jogado acima aparece contra a Bia
      await A.waitForSelector('.ch-rivals tbody th:has-text("bia")');
      await A.fill('.ch-new input', 'Copa e2e');
      await A.click('.ch-new button:has-text("Criar campeonato")');
      await A.waitForSelector('.ch-head h1:has-text("Copa e2e")');
      const code = (await A.textContent('.ch-head .mp-code')).trim();
      await go(B, '#/futebol/amigos');
      await B.fill('.ch-box .mp-code-in', code);
      await B.click('.ch-box button:has-text("Entrar no campeonato")');
      await B.waitForSelector('.ch-head h1:has-text("Copa e2e")');
      const caio = await api('POST', '/profiles', { username: 'copa_e2e', pin: '1234' });
      const joined = await api('POST', '/championships/join', { code }, caio.token);
      expect(joined.players?.length === 3, `terceiro inscrito não entrou: ${JSON.stringify(joined).slice(0, 200)} (perfil: ${JSON.stringify(caio).slice(0, 120)})`);
      await A.reload();
      await A.click('.ch-head button:has-text("Começar campeonato")');
      await A.waitForSelector('.ch-bracket .ch-round >> nth=1');
      expect((await A.textContent('.ch-bracket')).includes('avançou direto (folga)'), '3 inscritos na chave de 4: falta a folga');
      await shot(A, '10c-campeonato');
    });

    await step('perfil: títulos e tela Artes com estado da regra, busca e histórico', async () => {
      await go(A, '#/perfil');
      // títulos de perfil: os bloqueados ficam em "Próximos títulos", desligados
      await A.click('.pf-locked summary');
      await A.waitForSelector('.pf-titles button[data-title=fb_l100][disabled]');
      // um quadro por esporte, sem "Moedas" repetido (a carteira é única, no cabeçalho)
      expect(!/Moedas/.test(await A.textContent('.pf-sports')), 'quadro de esporte ainda mostra moedas');
      await A.waitForSelector('.pf-head-balance b');
      // som e imagem: movimento reduzido e decorativas valem na hora e continuam depois de recarregar
      await A.selectOption('.pf-prefs select[data-pref=motion]', 'reduzido');
      await A.click('.pf-prefs input[data-pref=decor]');
      expect(await A.evaluate(() => document.documentElement.dataset.motion) === 'reduced', 'movimento reduzido não aplicado');
      await A.reload(); await A.waitForSelector('.pf-prefs select[data-pref=motion]');
      expect(await A.evaluate(() => [document.documentElement.dataset.motion, document.documentElement.dataset.decor].join()) === 'reduced,off', 'preferências não ficaram salvas');
      expect(await A.$eval('.pf-prefs select[data-pref=motion]', (s) => s.value) === 'reduzido', 'seletor não mostra o valor salvo');
      await A.selectOption('.pf-prefs select[data-pref=motion]', 'sistema');
      await A.click('.pf-prefs input[data-pref=decor]');
      expect(await A.evaluate(() => document.documentElement.dataset.decor) === 'on', 'decorativas não voltaram');
      await shot(A, '12-perfil-titulos');
      await A.click('a[href="#/artes"]');
      await A.waitForSelector('.arts-page h1:has-text("Artes de carta")');
      expect(!/\bnull\b|undefined/.test(await A.textContent('.arts-page')), 'texto "null"/"undefined" solto na tela Artes');
      await A.waitForSelector('.arts-page h3:has-text("Só cartas com foto")');
      // onde colocar as fotos: as três pastas com o caminho e o botão de procurar agora
      await A.waitForSelector('.arts-where .arts-folders li >> nth=2');
      expect(await A.$('.arts-where button:has-text("Procurar fotos agora")'), 'botão Procurar fotos agora');
      await A.click('.arts-where button:has-text("Procurar fotos agora")');
      await A.waitForSelector('.toast, [role="status"]', { timeout: 8000 }).catch(() => {});
      // embalagens (Prompt Master, Entrega 1): 6 vagas da demonstração; sem arquivo, mostra o nome esperado
      await A.click('a:has-text("Embalagens dos pacotes")');
      await A.waitForSelector('.pa-demo .pa-slot >> nth=5');
      expect((await A.$$('.pa-demo .pa-slot')).length === 6, 'demonstração sem os 6 modelos');
      expect((await A.textContent('.pa-demo')).includes('nebulosa.webp'), 'vaga sem arte não mostra o arquivo esperado');
      await shot(A, '12b-embalagens');
      await go(A, '#/artes');
      await A.waitForSelector('.arts-tabs button:has-text("Futebol")');
      await A.click('.arts-tabs button:has-text("Futebol")');
      await A.waitForSelector('.arts-tabs button[aria-selected="true"]:has-text("Futebol")');
      await shot(A, '11-artes');
    });

    await step('galeria: definir o desenho padrão de uma raridade (vale na grade e depois de recarregar)', async () => {
      await go(A, '#/basquete/raridades');
      await A.waitForSelector('.rarity-cell[data-style="bk_t01_ouro"] .kcard');
      expect(await A.$eval('.rarity-cell[data-style="bk_t01_ouro"] .kcard', (c) => c.classList.contains('pro')), 'Ouro começa na composição em camadas');
      await A.click('.rarity-cell[data-style="bk_t01_ouro"]');
      await A.click('.showcase .opts button[data-tpl="myteam"]');
      await A.click('.tpl-default >> text=Definir como padrão');
      await A.waitForSelector('.tpl-default >> text=Voltar ao original');
      await shot(A, '06c-galeria-padrao');
      await A.click('.showcase >> text=Fechar');
      await A.waitForFunction(() => !document.querySelector('.rarity-cell[data-style="bk_t01_ouro"] .kcard')?.classList.contains('pro'));
      await A.reload();
      await A.waitForSelector('.rarity-cell[data-style="bk_t01_ouro"] .kcard');
      expect(!(await A.$eval('.rarity-cell[data-style="bk_t01_ouro"] .kcard', (c) => c.classList.contains('pro'))), 'o padrão escolhido não ficou gravado');
      await A.click('.rarity-cell[data-style="bk_t01_ouro"]');
      await A.click('.tpl-default >> text=Voltar ao original');
      await A.click('.showcase >> text=Fechar');
    });

    await step('celular (390 px): nada passa da largura da tela e o menu "Mais" abre inteiro', async () => {
      const ctxM = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
      const M = await ctxM.newPage();
      M.on('pageerror', (e) => consoleErrors.push(`celular: ${e.message}`));
      const token = await A.evaluate(() => localStorage.getItem('kjh.session'));
      await M.goto(`${base}/`);
      await M.evaluate((t) => localStorage.setItem('kjh.session', t), token);
      for (const hash of ['#/', '#/futebol/pacotes', '#/futebol/draft', '#/basquete/liga', '#/futebol/amigos', '#/futebol/progresso']) {
        await go(M, hash);
        await M.waitForTimeout(400);
        const { sw, who } = await M.evaluate(() => {
          const w = document.documentElement.clientWidth;
          const free = (e) => { for (let x = e.parentElement; x; x = x.parentElement) if (getComputedStyle(x).overflowX !== 'visible') return false; return true; };
          const bad = [...document.querySelectorAll('body *')].filter((e) => e.getBoundingClientRect().right > w + 1 && free(e));
          return { sw: document.documentElement.scrollWidth - w, who: bad.slice(-3).map((e) => `${e.tagName.toLowerCase()}.${[...e.classList].join('.')}`).join(', ') };
        });
        expect(sw <= 2, `${hash}: a página passa ${sw}px da largura do celular (${who})`);
      }
      await go(M, '#/futebol/pacotes');
      await M.evaluate(() => document.querySelector('.subbar .more-menu')?.scrollIntoView({ inline: 'end' }));
      await M.click('.subbar .more-menu > summary');
      const vis = await M.evaluate(() => { const m = document.querySelector('.subbar .more-menu .menu-pop'); const b = m.getBoundingClientRect(); const hit = document.elementFromPoint(b.left + 20, b.top + 15); return b.right <= innerWidth + 1 && m.contains(hit); });
      expect(vis, 'o menu "Mais" abre cortado no celular');
      await shot(M, '13-celular-menu');
      await ctxM.close();
    });

    await step('sem erros no console da página', async () => {
      expect(!consoleErrors.length, consoleErrors.slice(0, 5).join(' | '));
    });
  } catch {
    failed = true;
  } finally {
    await browser.close();
    await new Promise((r) => { server.closeAllConnections?.(); server.close(r); });
    fs.rmSync(tmp, { recursive: true, force: true });
  }
  fs.writeFileSync(path.join(OUT, 'report.json'), JSON.stringify({ finished_at: new Date().toISOString(), results, console_errors: consoleErrors }, null, 2));
  const ok = results.filter((r) => r.ok).length;
  console.log(`\n${ok}/${results.length} passos OK${failed ? ' — FALHOU' : ''}. Capturas em artifacts/e2e/`);
  if (consoleErrors.length) console.log('erros no console:', consoleErrors.slice(0, 10));
  if (consoleErrors.length && httpErrors.length) console.log('respostas com erro:', httpErrors.slice(0, 10));
  process.exit(failed ? 1 : 0);
}

main().catch((e) => { console.error(e); process.exit(1); });
