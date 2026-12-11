// Abertura de pacotes (prévia da Fase 5).
//
// Apresentação: palco escuro com feixes de luz e névoa → pacote 3D que segue o mouse → carga
// (a luz muda para a cor da melhor carta e a fenda do pacote acende) → o pacote rasga com luz
// saindo → a carta surge DE COSTAS, girando → vira em 3D com impacto (flash, onda de luz,
// partículas, tremor) → reflexo holográfico e o nome da raridade entrando → grade com todas,
// cada carta virando. Sem "walkout" (nação/clube/jogador em etapas), a pedido do usuário.
// Tudo escala com o nível do efeito (1–5), que vem da raridade/tier e do overall.
// Som gerado no navegador (WebAudio), sem arquivos de terceiros; pode ser desligado.
//
// O sorteio aqui é de DEMONSTRAÇÃO (no navegador, cartas reais do banco) e nada entra na coleção.
// O sorteio oficial será no servidor, numa transação, antes da animação (docs/PACK_OPENING_SPEC.md).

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

/** Tempos (ms) de cada etapa por nível: carga, rasgo, giro de costas, suspense, virada. */
export function timingFor(lvl) {
  return {
    charge: [0, 650, 850, 1250, 1650, 2100][lvl],
    rip: 520,
    spin: [0, 520, 620, 760, 900, 1000][lvl],
    hold: [0, 0, 150, 550, 900, 1300][lvl],
    flip: [0, 380, 440, 560, 720, 900][lvl],
  };
}

const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const rnd = (n) => Math.floor(Math.random() * n);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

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

// ------------------------------------------------------------------ partículas com brilho
/** Brasas/poeira de luz num canvas próprio do palco. Sprites pré-renderizados (rápido). */
class Embers {
  constructor(canvas) {
    this.c = canvas;
    this.x = canvas.getContext('2d');
    this.p = [];
    this.sprites = new Map();
    this.ambient = { color: '#9fb4d0', rate: 10, rise: 26 };
    this.raf = 0;
    this.resize();
    this.tick = this.tick.bind(this);
  }
  resize() {
    const dpr = Math.min(2, devicePixelRatio || 1);
    this.w = this.c.clientWidth; this.h = this.c.clientHeight;
    this.c.width = Math.round(this.w * dpr); this.c.height = Math.round(this.h * dpr);
    this.x.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  sprite(color) {
    if (this.sprites.has(color)) return this.sprites.get(color);
    const s = document.createElement('canvas');
    s.width = s.height = 64;
    const g = s.getContext('2d');
    const grd = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    grd.addColorStop(0, '#ffffff');
    grd.addColorStop(0.18, color);
    grd.addColorStop(0.45, `${color}55`);
    grd.addColorStop(1, `${color}00`);
    g.fillStyle = grd;
    g.fillRect(0, 0, 64, 64);
    this.sprites.set(color, s);
    return s;
  }
  add(o) { if (this.p.length < 700) this.p.push({ life: 0, ...o }); }
  setAmbient(a) { Object.assign(this.ambient, a); }
  /** Explosão a partir de um ponto: faíscas rápidas com arrasto + poeira lenta. */
  burst(cx, cy, color, n, power = 1) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = (120 + Math.random() * 520) * power;
      this.add({ x: cx, y: cy, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 60, drag: 2.4, g: 40, size: 3 + Math.random() * 9, ttl: 0.7 + Math.random() * 1.1, color, spark: Math.random() < 0.55 });
    }
  }
  start() { if (!this.raf) { this.last = performance.now(); this.raf = requestAnimationFrame(this.tick); } }
  stop() { cancelAnimationFrame(this.raf); this.raf = 0; }
  tick(now) {
    const dt = Math.min(0.05, (now - this.last) / 1000);
    this.last = now;
    const a = this.ambient;
    this.carry = (this.carry ?? 0) + a.rate * dt;
    while (this.carry >= 1) {
      this.carry--;
      const depth = Math.random();
      this.add({ x: Math.random() * this.w, y: this.h + 10, vx: (Math.random() - 0.5) * 14, vy: -(a.rise * (0.5 + depth)), drag: 0, g: 0,
        size: 2 + depth * 7, ttl: 4 + Math.random() * 4, color: a.color, flicker: Math.random() * 6, depth });
    }
    const x = this.x;
    x.clearRect(0, 0, this.w, this.h);
    x.globalCompositeOperation = 'lighter';
    this.p = this.p.filter((q) => (q.life += dt) < q.ttl);
    for (const q of this.p) {
      const k = Math.exp(-q.drag * dt);
      q.vx *= k; q.vy = q.vy * k + q.g * dt;
      q.x += q.vx * dt; q.y += q.vy * dt;
      const t = q.life / q.ttl;
      let alpha = t < 0.15 ? t / 0.15 : 1 - (t - 0.15) / 0.85;
      if (q.flicker != null) alpha *= 0.55 + 0.45 * Math.sin(now / 300 + q.flicker * 10);
      x.globalAlpha = Math.max(0, alpha) * (q.depth != null ? 0.35 + q.depth * 0.5 : 1);
      const s = q.size * (q.spark ? 1 : 1.6);
      if (q.spark) {
        // faísca: rastro alongado na direção do movimento
        const ang = Math.atan2(q.vy, q.vx), len = Math.min(26, Math.hypot(q.vx, q.vy) * 0.045) + s;
        x.save(); x.translate(q.x, q.y); x.rotate(ang);
        x.drawImage(this.sprite(q.color), -len, -s / 2, len * 2, s);
        x.restore();
      } else x.drawImage(this.sprite(q.color), q.x - s, q.y - s, s * 2, s * 2);
    }
    x.globalAlpha = 1;
    x.globalCompositeOperation = 'source-over';
    this.raf = requestAnimationFrame(this.tick);
  }
}

// ------------------------------------------------------------------ som (WebAudio, gerado)
class Sfx {
  constructor() { this.on = localStorage.getItem('kjh.packSound') !== 'off'; this.ctx = null; }
  toggle() { this.on = !this.on; localStorage.setItem('kjh.packSound', this.on ? 'on' : 'off'); if (!this.on) this.ctx?.suspend(); else this.ctx?.resume(); }
  get a() {
    if (!this.on) return null;
    try {
      this.ctx ??= new AudioContext();
      if (this.ctx.state === 'suspended') this.ctx.resume();
      if (!this.master) { this.master = this.ctx.createGain(); this.master.gain.value = 0.55; this.master.connect(this.ctx.destination); }
      return this.ctx;
    } catch { return null; }
  }
  noise(sec) {
    const a = this.ctx, b = a.createBuffer(1, Math.ceil(a.sampleRate * sec), a.sampleRate), d = b.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    const s = a.createBufferSource(); s.buffer = b; return s;
  }
  env(g, t, peak, attack, release) { g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(peak, t + attack); g.gain.exponentialRampToValueAtTime(0.0001, t + attack + release); }
  /** Subida de tensão durante a carga. */
  riser(sec, lvl) {
    const a = this.a; if (!a) return;
    const t = a.currentTime, n = this.noise(sec + 0.2), f = a.createBiquadFilter(), g = a.createGain();
    f.type = 'bandpass'; f.Q.value = 3; f.frequency.setValueAtTime(260, t); f.frequency.exponentialRampToValueAtTime(2400 + lvl * 900, t + sec);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.18 + lvl * 0.05, t + sec); g.gain.exponentialRampToValueAtTime(0.0001, t + sec + 0.15);
    n.connect(f).connect(g).connect(this.master); n.start(t); n.stop(t + sec + 0.2);
    const o = a.createOscillator(), og = a.createGain();
    o.type = 'sawtooth'; o.frequency.setValueAtTime(55, t); o.frequency.exponentialRampToValueAtTime(110 + lvl * 30, t + sec);
    const lp = a.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 500;
    og.gain.setValueAtTime(0.0001, t); og.gain.exponentialRampToValueAtTime(0.05 + lvl * 0.02, t + sec); og.gain.exponentialRampToValueAtTime(0.0001, t + sec + 0.1);
    o.connect(lp).connect(og).connect(this.master); o.start(t); o.stop(t + sec + 0.15);
  }
  /** Rasgo do pacote. */
  rip() {
    const a = this.a; if (!a) return;
    const t = a.currentTime, n = this.noise(0.5), f = a.createBiquadFilter(), g = a.createGain();
    f.type = 'highpass'; f.frequency.setValueAtTime(5000, t); f.frequency.exponentialRampToValueAtTime(700, t + 0.35);
    this.env(g, t, 0.45, 0.01, 0.4);
    n.connect(f).connect(g).connect(this.master); n.start(t); n.stop(t + 0.5);
  }
  /** Giro da carta de costas. */
  whoosh(sec = 0.5) {
    const a = this.a; if (!a) return;
    const t = a.currentTime, n = this.noise(sec + 0.1), f = a.createBiquadFilter(), g = a.createGain();
    f.type = 'bandpass'; f.Q.value = 1.2; f.frequency.setValueAtTime(400, t); f.frequency.exponentialRampToValueAtTime(1800, t + sec * 0.6); f.frequency.exponentialRampToValueAtTime(500, t + sec);
    this.env(g, t, 0.22, sec * 0.5, sec * 0.5);
    n.connect(f).connect(g).connect(this.master); n.start(t); n.stop(t + sec + 0.1);
  }
  /** Impacto da virada: grave + estalo + brilho (níveis altos). */
  impact(lvl) {
    const a = this.a; if (!a) return;
    const t = a.currentTime;
    const o = a.createOscillator(), g = a.createGain();
    o.type = 'sine'; o.frequency.setValueAtTime(95 + lvl * 6, t); o.frequency.exponentialRampToValueAtTime(34, t + 0.7);
    this.env(g, t, 0.5 + lvl * 0.08, 0.005, 0.6 + lvl * 0.15);
    o.connect(g).connect(this.master); o.start(t); o.stop(t + 1.4);
    const n = this.noise(0.4), f = a.createBiquadFilter(), ng = a.createGain();
    f.type = 'lowpass'; f.frequency.setValueAtTime(3200, t); f.frequency.exponentialRampToValueAtTime(200, t + 0.35);
    this.env(ng, t, 0.35, 0.003, 0.35);
    n.connect(f).connect(ng).connect(this.master); n.start(t); n.stop(t + 0.4);
    if (lvl >= 3) {
      const base = [523.25, 659.25, 783.99, 1046.5, 1318.5];
      base.slice(0, lvl).forEach((fr, i) => {
        const s = a.createOscillator(), sg = a.createGain();
        s.type = 'triangle'; s.frequency.value = fr * (lvl >= 5 ? 1.5 : 1); s.detune.value = (Math.random() - 0.5) * 12;
        this.env(sg, t + 0.04 + i * 0.05, 0.06, 0.02, 1.4 + lvl * 0.2);
        s.connect(sg).connect(this.master); s.start(t); s.stop(t + 3);
      });
    }
  }
  /** Carta entrando na grade. */
  tick(i) {
    const a = this.a; if (!a) return;
    const t = a.currentTime, o = a.createOscillator(), g = a.createGain();
    o.type = 'triangle'; o.frequency.value = 880 + i * 40;
    this.env(g, t, 0.05, 0.004, 0.09);
    o.connect(g).connect(this.master); o.start(t); o.stop(t + 0.12);
  }
}

// ------------------------------------------------------------------ tela
/** Monta a tela. deps = { el, api, profiles, fx, frame, view, cleanup, sport }. */
export async function packsView(deps) {
  const { el, api, profiles, frame, view, cleanup, sport } = deps;
  frame(sport, 'pacotes');
  const [top, low] = await Promise.all([
    api(`/api/${sport}/cards?limit=500&sort=overall`),
    api(`/api/${sport}/cards?limit=500&max=79&sort=name`),
  ]);
  const pool = [...new Map([...top.cards, ...low.cards].map((c) => [c.id, c])).values()];
  const levelOf = (c) => effectLevel(c, profiles.for(c.rarity));
  const sfx = new Sfx();

  let fast = localStorage.getItem('kjh.packFast') === '1';
  const fastBox = el('input', { type: 'checkbox', checked: fast ? true : null, onchange: () => { fast = fastBox.checked; localStorage.setItem('kjh.packFast', fast ? '1' : '0'); } });
  const soundBox = el('input', { type: 'checkbox', checked: sfx.on ? true : null, onchange: () => sfx.toggle() });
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
    el('div', { class: 'pk-opts' }, el('label', {}, fastBox, ' Abertura rápida (vai direto para as cartas)'), el('label', {}, soundBox, ' Som')),
  );
  view.replaceChildren(shop);

  async function open(pack) {
    const cards = demoDraw(pool, pack).sort((a, b) => levelOf(b) - levelOf(a) || b.overall - a.overall);
    if (!cards.length) return;
    const best = cards[0];
    const prof = profiles.for(best.rarity);
    const lvl = effectLevel(best, prof);
    const rc = prof.accentColor ?? '#ffffff';
    const T = timingFor(lvl);

    // ---- palco
    const canvas = el('canvas', { class: 'pk-embers' });
    const pk = packEl(el, pack, sport, 'big');
    const tilt = el('div', { class: 'pk-tilt' }, pk);
    const skipBtn = el('button', { class: 'pk-btn pk-skip' }, 'Pular');
    const soundBtn = el('button', { class: 'pk-btn pk-sound', title: 'Som' }, sfx.on ? 'Som: ligado' : 'Som: desligado');
    const hint = el('div', { class: 'pk-hint' }, 'Toque no pacote para abrir');
    const beams = el('div', { class: 'pk-beams' }, [0, 1, 2, 3, 4, 5, 6].map((i) => el('i', { style: `--b:${i}` })));
    const stage = el('div', { class: 'pk-stage', 'data-lvl': lvl, 'data-phase': 'present', tabindex: '-1' },
      el('div', { class: 'pk-vignette' }), beams, el('div', { class: 'pk-haze' }), el('div', { class: 'pk-floor' }), canvas,
      tilt, el('div', { class: 'pk-flash' }), el('div', { class: 'pk-shock' }), el('div', { class: 'pk-shock s2' }), hint, skipBtn, soundBtn);
    stage.style.setProperty('--rc', rc);
    stage.style.setProperty('--rc2', prof.primaryColor ?? rc);
    document.body.append(stage);
    const embers = new Embers(canvas);
    embers.start();
    stage.focus();

    // inclinação 3D pelo mouse (pacote e carta)
    const onMove = (e) => {
      const x = e.clientX / innerWidth - 0.5, y = e.clientY / innerHeight - 0.5;
      stage.style.setProperty('--mx', x.toFixed(3)); stage.style.setProperty('--my', y.toFixed(3));
    };
    stage.addEventListener('pointermove', onMove);

    let done = false, closed = false;
    let advance = null;
    const wait = (ms) => new Promise((r) => { const t = setTimeout(r, ms); advance = () => { clearTimeout(t); r(); }; });
    const waitTap = () => new Promise((r) => { advance = r; });
    const onKey = (e) => {
      if (e.key === 'Escape') { e.preventDefault(); if (!done) summary(); else close(); }
      else if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); advance?.(); }
    };
    const close = () => { if (closed) return; closed = true; embers.stop(); stage.remove(); document.removeEventListener('keydown', onKey); removeEventListener('resize', onResize); };
    const onResize = () => embers.resize();
    addEventListener('resize', onResize);
    cleanup.push(close);
    document.addEventListener('keydown', onKey);
    stage.addEventListener('click', (e) => { if (e.target.closest('button,a')) return; advance?.(); });
    soundBtn.onclick = () => { sfx.toggle(); soundBtn.textContent = sfx.on ? 'Som: ligado' : 'Som: desligado'; };

    const summary = () => {
      if (done) return;
      done = true;
      advance = null;
      stage.dataset.phase = 'summary';
      embers.setAmbient({ color: rc, rate: 6, rise: 18 });
      const size = cards.length <= 3 ? 230 : cards.length <= 5 ? 196 : 156;
      const grid = el('div', { class: 'pk-grid' }, cards.map((c, i) => {
        const p = profiles.for(c.rarity);
        const l = effectLevel(c, p);
        return el('a', { class: 'pk-cell', href: `#/carta/${c.id}`, style: `--i:${i};--rc:${p.accentColor ?? '#fff'};--size:${size}px`, 'data-lvl': l },
          el('div', { class: 'pk-deal' }, el('div', { class: 'pk-face back' }, cardBack(el, p)), el('div', { class: 'pk-face front' }, renderCard(c, p, { size, still: true }))),
          el('span', { class: 'cap' }, el('b', {}, c.player_name ?? c.player?.name ?? ''), ` · ${c.overall}`));
      }));
      for (const n of stage.querySelectorAll('.pk-tilt,.pk-reveal,.pk-hint,.pk-skip')) n.remove();
      stage.append(el('div', { class: 'pk-sum' },
        el('h2', {}, pack.name), grid,
        el('p', { class: 'small muted' }, 'Prévia: estas cartas não foram adicionadas à coleção.'),
        el('div', { class: 'row' }, el('button', { class: 'btn', onclick: () => { close(); open(pack); } }, 'Abrir outro'),
          el('button', { class: 'btn ghost', onclick: close }, 'Voltar à loja'))));
      cards.forEach((_, i) => setTimeout(() => !closed && sfx.tick(i), 260 + i * 110));
    };
    skipBtn.onclick = summary;

    if (fast || reduced()) { summary(); return; }

    // 1. apresentação
    await waitTap(); if (done) return;
    hint.classList.add('out');

    // 2. carga: luz vira a cor da carta, fenda acende, tremor cresce
    stage.dataset.phase = 'charge';
    stage.style.setProperty('--charge', `${T.charge}ms`);
    embers.setAmbient({ color: rc, rate: 10 + lvl * 8, rise: 30 + lvl * 14 });
    sfx.riser(T.charge / 1000, lvl);
    await wait(T.charge); if (done) return;

    // 3. rasgo
    stage.dataset.phase = 'rip';
    sfx.rip();
    const r0 = pk.getBoundingClientRect();
    embers.burst(r0.left + r0.width / 2, r0.top + r0.height * 0.34, rc, 30 + lvl * 12, 0.8);
    await wait(T.rip * 0.55); if (done) return;

    // 4. carta de costas, girando
    const size = Math.min(400, Math.round(innerHeight * 0.47));
    const front = renderCard(best, prof, { size });
    const flip = el('div', { class: 'pk-flip' }, el('div', { class: 'pk-face back' }, cardBack(el, prof)), el('div', { class: 'pk-face front' }, el('div', { class: 'pk-holo-wrap' }, front, el('div', { class: 'pk-holo' }))));
    flip.style.setProperty('--size', `${size}px`);
    flip.style.setProperty('--spin', `${T.spin}ms`);
    flip.style.setProperty('--flip', `${T.flip}ms`);
    const title = el('div', { class: 'pk-title' }, el('span', { class: 'pkt-rarity' }, best.rarity?.name ?? ''),
      el('span', { class: 'pkt-name' }, best.player_name ?? best.player?.name ?? ''), el('span', { class: 'pkt-ovr' }, `${best.overall}`));
    const reveal = el('div', { class: 'pk-reveal' }, el('div', { class: 'pk-cardtilt' }, el('div', { class: 'pk-spin' }, flip)), title);
    stage.append(reveal);
    stage.dataset.phase = 'spin';
    sfx.whoosh(T.spin / 1000);
    await wait(T.spin); if (done) return;
    tilt.remove();

    // 5. suspense (níveis altos): a costa pulsa na cor da carta
    if (T.hold) { stage.dataset.phase = 'hold'; await wait(T.hold); if (done) return; }

    // 6. virada com impacto
    stage.dataset.phase = 'flip';
    await sleep(T.flip * 0.45); if (done) return;
    stage.dataset.phase = 'impact';
    sfx.impact(lvl);
    const r = flip.getBoundingClientRect();
    if (lvl >= 2) embers.burst(r.left + r.width / 2, r.top + r.height / 2, rc, [0, 0, 50, 110, 170, 240][lvl], 0.7 + lvl * 0.16);
    if (lvl >= 4) setTimeout(() => !done && embers.burst(r.left + r.width / 2, r.top + r.height / 2, '#ffffff', 60, 1.2), 140);
    embers.setAmbient({ color: rc, rate: [0, 6, 10, 18, 28, 42][lvl], rise: 40 + lvl * 10 });
    await wait(T.flip * 0.55 + 250); if (done) return;
    stage.dataset.phase = 'show';
    const hint2 = el('div', { class: 'pk-hint late' }, cards.length > 1 ? 'Toque para ver todas as cartas' : 'Toque para concluir');
    stage.append(hint2);
    skipBtn.textContent = cards.length > 1 ? 'Ver todas' : 'Concluir';
    await waitTap(); if (done) return;
    summary();
  }
}

/** Costa da carta (desenho próprio KJH), na cor da raridade. */
function cardBack(el, prof) {
  const b = el('div', { class: 'pk-back' }, el('div', { class: 'pk-back-in' }, el('b', {}, 'KJH'), el('small', {}, 'FUT · BASKA')));
  b.style.setProperty('--bc', prof.accentColor ?? '#fff');
  b.style.setProperty('--bc2', prof.primaryColor ?? '#333');
  return b;
}

/** Pacote: arte própria (folha metalizada com faixa e marca KJH), em CSS. */
function packEl(el, pack, sport, size) {
  return el('div', { class: `pk-pack ${size} ${sport === 'football' ? 'fb' : 'bk'}`, 'data-hue': pack.hue },
    el('div', { class: 'pk-half top' }, packFace(el, pack, sport)),
    el('div', { class: 'pk-half bottom' }, packFace(el, pack, sport)),
    el('div', { class: 'pk-seam' }));
}
function packFace(el, pack, sport) {
  return el('div', { class: 'pk-art' },
    el('div', { class: 'pk-foil' }), el('div', { class: 'pk-gloss' }),
    el('div', { class: 'pk-crimp top' }), el('div', { class: 'pk-crimp bottom' }),
    el('div', { class: 'pk-brand' }, el('span', {}, 'KJH'), el('small', {}, sport === 'football' ? 'FUT' : 'BASKA')),
    el('div', { class: 'pk-name' }, pack.name.replace('Pacote ', '')),
    el('div', { class: 'pk-count' }, el('b', {}, `${pack.size}`), el('small', {}, pack.size === 1 ? 'CARTA' : 'CARTAS')));
}
