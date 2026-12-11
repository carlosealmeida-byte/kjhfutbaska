// Prévia da abertura de pacotes (Fase 5, em construção).
//
// O que é: a apresentação da abertura — pacote, luz na cor da melhor carta, ruptura, revelação
// da melhor carta com efeito que depende da raridade/tier (intensidade 1–5 do perfil) e a grade
// com todas as cartas. Sem "walkout" (nação/clube/jogador entrando em etapas), a pedido do usuário.
//
// O que NÃO é ainda: o sorteio de verdade. Aqui o sorteio é de DEMONSTRAÇÃO, feito no navegador
// com cartas reais do banco, e nada entra na coleção. O sorteio oficial será no servidor, numa
// transação, antes de qualquer animação (docs/PACK_OPENING_SPEC.md, seção 5.1).

import { renderCard } from './card.js';

/** Pacotes da prévia. Faixas de overall com peso; "garantia" = pelo menos 1 carta na faixa. */
export const PREVIEW_PACKS = [
  { id: 'basico', name: 'Pacote Básico', size: 3, hue: 'bronze', odds: [[0, 74, 70], [75, 84, 27], [85, 89, 2.5], [90, 99, 0.5]] },
  { id: 'ouro', name: 'Pacote Ouro', size: 5, hue: 'gold', odds: [[0, 74, 45], [75, 84, 45], [85, 89, 8], [90, 99, 2]], guarantee: [80, 99] },
  { id: 'premium', name: 'Pacote Premium', size: 10, hue: 'violet', odds: [[0, 74, 35], [75, 84, 48], [85, 89, 13], [90, 99, 4]], guarantee: [85, 99] },
  { id: 'lendario', name: 'Pacote Lendário', size: 1, hue: 'royal', odds: [[90, 99, 100]] },
];

/**
 * Nível do efeito (1–5): o maior entre a intensidade do perfil da raridade/tier e o overall
 * (86+ → 3, 90+ → 4). Assim um ouro 91 do futebol também ganha explosão, como em jogos de pacote.
 */
export function effectLevel(card, profile) {
  const byOvr = card.overall >= 90 ? 4 : card.overall >= 86 ? 3 : 1;
  return Math.max(1, Math.min(5, Math.max(profile?.intensity ?? 1, byOvr)));
}

const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const rnd = (n) => Math.floor(Math.random() * n);

/** Sorteio de demonstração (no navegador). Não vale para o jogo de verdade. */
export function demoDraw(pool, pack) {
  const out = [];
  const used = new Set();
  const inBand = (lo, hi) => pool.filter((c) => c.overall >= lo && c.overall <= hi && !used.has(c.id));
  const take = (lo, hi) => {
    let list = inBand(lo, hi);
    if (!list.length) list = inBand(0, hi); // faixa vazia: cai para baixo, nunca para cima
    if (!list.length) list = inBand(0, 99);
    if (!list.length) return null;
    const c = list[rnd(list.length)];
    used.add(c.id);
    return c;
  };
  const total = pack.odds.reduce((s, o) => s + o[2], 0);
  if (pack.guarantee) { const g = take(...pack.guarantee); if (g) out.push(g); }
  while (out.length < pack.size) {
    let r = Math.random() * total;
    const band = pack.odds.find((o) => (r -= o[2]) < 0) ?? pack.odds[pack.odds.length - 1];
    const c = take(band[0], band[1]);
    if (!c) break;
    out.push(c);
  }
  return out;
}

/** Monta a tela. deps = { el, api, profiles, fx, frame, view, cleanup, sport }. */
export async function packsView(deps) {
  const { el, api, profiles, fx, frame, view, cleanup, sport } = deps;
  frame(sport, 'pacotes');
  const [top, low] = await Promise.all([
    api(`/api/${sport}/cards?limit=500&sort=overall`),
    api(`/api/${sport}/cards?limit=500&max=79&sort=name`),
  ]);
  const pool = [...new Map([...top.cards, ...low.cards].map((c) => [c.id, c])).values()];
  const intensity = (c) => effectLevel(c, profiles.for(c.rarity));

  let fast = localStorage.getItem('kjh.packFast') === '1';
  const fastBox = el('input', { type: 'checkbox', checked: fast ? true : null, onchange: () => { fast = fastBox.checked; localStorage.setItem('kjh.packFast', fast ? '1' : '0'); } });
  const odds = (p) => p.odds.map(([lo, hi, w]) => `${lo === 0 ? `até ${hi}` : `${lo}–${hi}`}: ${w}%`).join(' · ');
  const shop = el('section', { class: 'pk-shop' },
    el('div', { class: 'pk-note' }, el('b', {}, 'Prévia da abertura de pacotes. '),
      'O sorteio aqui é de demonstração, feito no seu navegador com cartas reais do banco, e nada entra na coleção. ',
      'O sorteio de verdade (no servidor, com moedas e coleção) é a próxima etapa.'),
    el('div', { class: 'pk-list' }, PREVIEW_PACKS.map((p) => el('article', { class: 'pk-item' },
      packEl(el, p, sport, 'small'),
      el('div', { class: 'pk-info' }, el('h3', {}, p.name), el('p', { class: 'muted small' }, `${p.size} ${p.size === 1 ? 'carta' : 'cartas'}${p.guarantee ? ` · garantia: 1 carta ${p.guarantee[0]}+` : ''}`),
        el('p', { class: 'small muted' }, `Chances por carta (overall): ${odds(p)}`),
        el('button', { class: 'btn', 'data-pack': p.id, onclick: () => open(p) }, 'Abrir'))))),
    el('label', { class: 'pk-fast' }, fastBox, ' Abertura rápida (vai direto para as cartas)'),
  );
  view.replaceChildren(shop);

  async function open(pack) {
    const cards = demoDraw(pool, pack).sort((a, b) => intensity(b) - intensity(a) || b.overall - a.overall);
    if (!cards.length) return;
    const best = cards[0];
    const prof = profiles.for(best.rarity);
    const lvl = effectLevel(best, prof);
    const stage = el('div', { class: 'pk-stage', 'data-lvl': lvl, 'data-phase': 'present', tabindex: '-1' });
    stage.style.setProperty('--rc', prof.accentColor ?? '#fff');
    stage.style.setProperty('--rc2', prof.primaryColor ?? '#444');
    const skipBtn = el('button', { class: 'btn ghost pk-skip' }, 'Pular');
    const hint = el('div', { class: 'pk-hint' }, 'Toque no pacote para abrir');
    const pk = packEl(el, pack, sport, 'big');
    stage.append(el('div', { class: 'pk-bg' }), el('div', { class: 'pk-rays' }), pk, hint, skipBtn);
    document.body.append(stage);
    stage.focus();

    let done = false;
    let advance = null; // resolve da espera atual (toque/tecla)
    const wait = (ms) => new Promise((r) => { const t = setTimeout(r, ms); advance = () => { clearTimeout(t); r(); }; });
    const waitTap = () => new Promise((r) => { advance = r; });
    const onKey = (e) => {
      if (e.key === 'Escape') { e.preventDefault(); if (!done) summary(); else close(); }
      else if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); advance?.(); }
    };
    const close = () => { stage.remove(); fx.stop(); document.removeEventListener('keydown', onKey); };
    cleanup.push(close);
    document.addEventListener('keydown', onKey);
    stage.addEventListener('click', (e) => { if (e.target.closest('button,a')) return; advance?.(); });

    const summary = () => {
      if (done) return;
      done = true;
      advance = null;
      fx.stop();
      stage.dataset.phase = 'summary';
      const size = cards.length <= 3 ? 220 : cards.length <= 5 ? 190 : 150;
      const grid = el('div', { class: 'pk-grid' }, cards.map((c, i) => {
        const p = profiles.for(c.rarity);
        return el('a', { class: 'pk-cell', href: `#/carta/${c.id}`, style: `--i:${i};--rc:${p.accentColor ?? '#fff'}`, 'data-lvl': effectLevel(c, p) },
          renderCard(c, p, { size, still: true }), el('span', { class: 'cap' }, `${c.player_name ?? c.player?.name ?? ''} · ${c.overall}`));
      }));
      stage.replaceChildren(el('div', { class: 'pk-bg' }), el('div', { class: 'pk-sum' },
        el('h2', {}, pack.name), grid,
        el('p', { class: 'small muted' }, 'Prévia: estas cartas não foram adicionadas à coleção.'),
        el('div', { class: 'row' }, el('button', { class: 'btn', onclick: () => { close(); open(pack); } }, 'Abrir outro'),
          el('button', { class: 'btn ghost', onclick: close }, 'Voltar à loja'))));
    };
    skipBtn.onclick = summary;

    if (fast || reduced()) { summary(); return; }
    const d = prof.durations ?? {};
    // 1. apresentação: espera o toque
    await waitTap(); if (done) return;
    hint.remove();
    // 2. antecipação: luz da cor da melhor carta vaza pelas bordas; mais forte e mais longa conforme o nível
    stage.dataset.phase = 'anticipate';
    await wait(Math.min(1600, Math.max(500, (d.anticipate ?? 600) * 0.8))); if (done) return;
    // 3. ruptura: o pacote se divide em faixas
    stage.dataset.phase = 'burst';
    tear(pk);
    await wait(Math.min(600, Math.max(300, d.burst ?? 300))); if (done) return;
    pk.remove();
    // 4. revelação da melhor carta, com efeito pelo nível
    const holder = el('div', { class: 'pk-card' });
    const size = Math.min(360, Math.round(innerHeight * 0.5));
    const card = renderCard(best, prof, { size });
    holder.append(el('div', { class: 'pk-ring' }), el('div', { class: 'pk-ring r2' }), card,
      el('div', { class: 'pk-cap' }, el('b', {}, best.player_name ?? best.player?.name ?? ''), ` · ${best.rarity?.name ?? ''} · ${best.overall}`));
    stage.append(el('div', { class: 'pk-flash' }), holder);
    stage.dataset.phase = 'reveal';
    requestAnimationFrame(() => {
      const b = card.getBoundingClientRect();
      const rect = { x: b.left, y: b.top, w: b.width, h: b.height };
      const parts = { ...(prof.particles ?? {}), color: prof.particles?.color ?? prof.accentColor };
      if (lvl >= 2) fx.burst(parts.count ? parts : { shape: 'spark', count: 30, color: prof.accentColor }, rect, [0, 0, 40, 90, 140, 180][lvl]);
      if (lvl >= 5) setTimeout(() => !done && fx.emit({ ...parts, count: Math.max(60, parts.count ?? 0) }, rect), 500);
    });
    skipBtn.textContent = cards.length > 1 ? 'Ver todas' : 'Concluir';
    stage.append(el('div', { class: 'pk-hint late' }, cards.length > 1 ? 'Toque para ver todas as cartas' : 'Toque para concluir'));
    await waitTap(); if (done) return;
    summary();
  }
}

/** Pacote: arte própria (folha metalizada com faixa e marca KJH), em CSS. */
function packEl(el, pack, sport, size) {
  return el('div', { class: `pk-pack ${size} ${sport === 'football' ? 'fb' : 'bk'}`, 'data-hue': pack.hue },
    el('div', { class: 'pk-foil' }),
    el('div', { class: 'pk-crimp top' }), el('div', { class: 'pk-crimp bottom' }),
    el('div', { class: 'pk-brand' }, el('span', {}, 'KJH'), el('small', {}, sport === 'football' ? 'FUT' : 'BASKA')),
    el('div', { class: 'pk-name' }, pack.name.replace('Pacote ', '')),
    el('div', { class: 'pk-count' }, `${pack.size}`));
}

/** Ruptura: copia o pacote em 6 faixas horizontais que se afastam em sentidos opostos. */
function tear(pk) {
  const n = 6;
  for (let i = 0; i < n; i++) {
    const strip = pk.cloneNode(true);
    strip.classList.add('pk-strip');
    strip.style.clipPath = `inset(${(i * 100) / n}% 0 ${100 - ((i + 1) * 100) / n}% 0)`;
    strip.style.setProperty('--dx', `${(i % 2 ? 1 : -1) * (60 + i * 12)}vw`);
    strip.style.setProperty('--rot', `${(i % 2 ? 1 : -1) * (4 + i)}deg`);
    pk.parentElement.append(strip);
    setTimeout(() => strip.remove(), 900);
  }
  pk.style.visibility = 'hidden';
}
