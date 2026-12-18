// Quadra animada do basquete (Prompt Master, Entrega 3). Tela própria, Canvas 2D:
// quadra vista de cima, 10 marcadores que se movem com suavização, bola com altura e sombra,
// passes só quando houve assistência, arremesso em arco até o aro, rebote, placar de transmissão,
// faixa do lance e controles (pausa, 1x–8x, só destaques, simular até o fim, estatísticas, som, tela cheia).
// Tudo vem da linha do tempo (arena-timeline.js), que vem do lance a lance do motor: a tela não
// decide nada — o resultado já está gravado no servidor.
import { renderCard } from './card.js';
import { buildTimeline, stepAt, liveBox, clockAt, currentRun } from './arena-timeline.js';
import { prefs, setPrefs } from './prefs.js';
import { mixer } from './audio.js';
import { bkMomentum } from './momentum.js';

const L = 94, Wd = 50;                    // quadra em pés
const BX = { right: L - 5.25, left: 5.25 }; // centro dos aros
const SPOTS = [[24, 25], [20, 8], [21, 42], [11, 16], [5, 33]]; // ataque: distância da cesta, lateral (PG…C)
const COLOR = { mine: '#ff7935', other: '#20d695' };
const SPEEDS = [1, 2, 4, 8];
const KIND_TEXT = { three: 'Bola de três', mid: 'Meia distância', inside: 'Bandeja' };
const surname = (n) => String(n ?? '').trim().split(/\s+/).slice(-1)[0] || '—';
const mmss = (s) => `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const qName = (q) => (q <= 4 ? `${q}º Q` : `Prorr. ${q - 4}`);

/** Abre a quadra. finish() é chamado ao sair (mostra o resultado completo). */
export function liveArena({ el, profiles, match, userSide = 'home', finish }) {
  const cards = match.cards ?? {};
  const name = (id) => cards[id]?.player_name ?? '—';
  // momentum (seção 23): double-double, maior vantagem, recuperação e cesta no estouro, só com o que já aconteceu
  const mom = bkMomentum((s) => (s === 'h' ? match.home.name : match.away.name), name);
  const sideColor = (s) => ((s === 'h') === (userSide === 'home') ? COLOR.mine : COLOR.other);
  let highlights = false, speed = 2, paused = false, ended = false, silent = false;
  let TL = buildTimeline(match), steps = TL.steps;
  let tl = 0, last = -1, raf = 0, lastNow = performance.now();

  // ------------------------------------------------------------------ tela
  const scoreEl = { h: el('b', { class: 'ar-sc' }, '0'), a: el('b', { class: 'ar-sc' }, '0') };
  const per = el('span', { class: 'ar-per' }, '1º Q'), clk = el('span', { class: 'ar-clk' }, '12:00');
  const team = (s) => el('div', { class: `ar-team ${s}${(s === 'h') === (userSide === 'home') ? ' mine' : ''}`, style: `--tc:${sideColor(s)}` },
    el('span', { class: 'ar-name' }, s === 'h' ? match.home.name : match.away.name), el('i', { class: 'ar-poss', 'aria-hidden': 'true' }));
  const teams = { h: team('h'), a: team('a') };
  const fouls = el('span', { class: 'ar-fouls' }), tag = el('span', { class: 'ar-tag' });
  const live = el('span', { class: 'ar-live' }, el('i'), 'Ao vivo');
  const board = el('div', { class: 'ar-board', role: 'group', 'aria-label': 'Placar' },
    teams.h, scoreEl.h, el('div', { class: 'ar-mid' }, per, clk), scoreEl.a, teams.a);
  const canvas = el('canvas', { class: 'ar-court', 'aria-label': 'Quadra' });
  const strip = el('div', { class: 'ar-strip', 'aria-live': 'polite' });
  const banner = el('div', { class: 'ar-banner' });
  const feed = el('ol', { class: 'ar-feed', 'aria-label': 'Lances' });
  const statsBox = el('div', { class: 'ar-stats', hidden: true });
  const btn = (label, on, extra = {}) => el('button', { type: 'button', class: 'ar-btn', onclick: on, ...extra }, label);
  const pauseBtn = btn('Pausar', () => togglePause(), { 'aria-pressed': 'false' });
  const speedBtns = SPEEDS.map((s) => btn(`${s}x`, () => setSpeed(s), { 'data-speed': s }));
  const hlBtn = btn('Só destaques', () => toggleHighlights(), { 'aria-pressed': 'false' });
  const endBtn = btn('Simular até o fim', () => toEnd(), { class: 'ar-btn wide' });
  const statsBtn = btn('Estatísticas', () => toggleStats(), { 'aria-pressed': 'false' });
  const soundBtn = btn(prefs().muted ? 'Som: desligado' : 'Som: ligado', () => { setPrefs({ muted: !prefs().muted }); soundBtn.textContent = prefs().muted ? 'Som: desligado' : 'Som: ligado'; });
  const fsBtn = btn('Tela cheia', () => { if (document.fullscreenElement) document.exitFullscreen?.(); else root.requestFullscreen?.().catch(() => {}); });
  const ctrl = el('div', { class: 'ar-ctrl' }, pauseBtn, el('div', { class: 'ar-speeds', role: 'group', 'aria-label': 'Velocidade' }, speedBtns), hlBtn, endBtn, statsBtn, soundBtn, fsBtn);
  const courtWrap = el('div', { class: 'ar-courtwrap' }, canvas, strip, banner, statsBox);
  const root = el('section', { class: 'ar', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Partida ao vivo', tabindex: '-1' },
    el('header', { class: 'ar-top' }, el('span', { class: 'ar-brand' }, 'Draft Rivals'), live),
    el('div', { class: 'ar-boardwrap' }, board, el('div', { class: 'ar-sub' }, fouls, tag)),
    el('div', { class: 'ar-main' }, courtWrap, feed), ctrl);
  document.body.append(root);
  root.focus();

  // ------------------------------------------------------------------ quadra (desenhada uma vez)
  // opaco: o fundo é sempre a quadra inteira (compor a tela fica bem mais barato em monitores grandes)
  const ctx = canvas.getContext('2d', { alpha: false });
  let s = 10, W = 940, H = 500, dpr = 1, courtImg = null;
  function layout() {
    const box = courtWrap.getBoundingClientRect();
    dpr = Math.min(2, devicePixelRatio || 1);
    W = Math.max(320, Math.min(box.width, (box.height || 9999) * (L / Wd)));
    H = W * (Wd / L); s = W / L;
    canvas.style.width = `${W}px`; canvas.style.height = `${H}px`;
    canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
    courtImg = drawCourt();
  }
  function drawCourt() {
    const c = document.createElement('canvas');
    c.width = canvas.width; c.height = canvas.height;
    const g = c.getContext('2d');
    g.scale(dpr, dpr);
    // madeira escura em tábuas ao longo da quadra, com variação discreta (semente fixa: sempre igual)
    g.fillStyle = '#3a2314'; g.fillRect(0, 0, W, H);
    let seed = 7;
    const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    const band = H / 46;
    for (let y = 0; y < H; y += band) {
      let x = -rnd() * W * 0.3;
      while (x < W) {
        const len = W * (0.18 + rnd() * 0.25);
        const v = rnd();
        g.fillStyle = `rgba(${v > 0.5 ? '255,210,160' : '20,8,0'},${0.02 + rnd() * 0.05})`;
        g.fillRect(x, y, len, band);
        g.fillStyle = 'rgba(0,0,0,.22)'; g.fillRect(x, y, 1, band);
        x += len;
      }
      g.fillStyle = 'rgba(0,0,0,.18)'; g.fillRect(0, y, W, 0.6);
    }
    const sheen = g.createLinearGradient(0, 0, W, H);
    sheen.addColorStop(0, 'rgba(255,220,180,.06)'); sheen.addColorStop(0.5, 'rgba(255,220,180,0)'); sheen.addColorStop(1, 'rgba(0,0,0,.18)');
    g.fillStyle = sheen; g.fillRect(0, 0, W, H);
    const P = (x, y) => [x * s, y * s];
    g.strokeStyle = 'rgba(255,255,255,.78)'; g.lineWidth = Math.max(1.4, W / 640);
    // garrafão (escurecido) e linhas
    for (const right of [false, true]) {
      const bx = right ? BX.right : BX.left, dir = right ? -1 : 1, base = right ? L : 0;
      g.fillStyle = 'rgba(0,0,0,.22)';
      g.fillRect(...P(Math.min(base, base + dir * 19), 17), 19 * s, 16 * s);
      g.strokeRect(...P(Math.min(base, base + dir * 19), 17), 19 * s, 16 * s);
      g.beginPath(); g.arc(...P(base + dir * 19, 25), 6 * s, 0, Math.PI * 2); g.stroke();
      // linha de 3: cantos retos + arco
      const ang = Math.asin(22 / 23.75);
      g.beginPath(); g.moveTo(...P(base, 3)); g.lineTo(...P(bx + dir * 23.75 * Math.cos(ang), 3));
      g.arc(...P(bx, 25), 23.75 * s, right ? Math.PI + ang : -ang, right ? Math.PI - ang : ang, !right ? false : true);
      g.lineTo(...P(base, 47)); g.stroke();
      g.beginPath(); g.arc(...P(bx, 25), 4 * s, right ? Math.PI / 2 : -Math.PI / 2, right ? Math.PI * 1.5 : Math.PI / 2, false); g.stroke();
      // tabela e aro
      g.save(); g.strokeStyle = 'rgba(255,255,255,.9)'; g.lineWidth = Math.max(2, W / 420);
      g.beginPath(); g.moveTo(...P(base + dir * 4, 22)); g.lineTo(...P(base + dir * 4, 28)); g.stroke();
      g.strokeStyle = '#ff7a2e'; g.beginPath(); g.arc(...P(bx, 25), 0.85 * s, 0, Math.PI * 2); g.stroke(); g.restore();
    }
    g.strokeRect(1, 1, W - 2, H - 2);
    g.beginPath(); g.moveTo(...P(47, 0)); g.lineTo(...P(47, 50)); g.stroke();
    g.beginPath(); g.arc(...P(47, 25), 6 * s, 0, Math.PI * 2); g.stroke();
    // marca Draft Rivals no círculo central, discreta
    g.fillStyle = 'rgba(255,255,255,.14)'; g.font = `italic 900 ${Math.round(4.2 * s)}px "Barlow Condensed", sans-serif`;
    g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('DR', ...P(47, 25.3));
    const vig = g.createRadialGradient(W / 2, H / 2, H * 0.3, W / 2, H / 2, W * 0.62);
    vig.addColorStop(0, 'rgba(0,0,0,0)'); vig.addColorStop(1, 'rgba(0,0,0,.42)');
    g.fillStyle = vig; g.fillRect(0, 0, W, H);
    return c;
  }

  // ------------------------------------------------------------------ jogadores e bola
  const mk = new Map(); // id -> { x, y, tx, ty, side, n }
  let on = { h: [], a: [] };
  let possSide = 'h', holder = null, shooterAt = null, flash = 0;
  const ball = { x: 47, y: 25, z: 0 };
  const right = (sd, q) => ((sd === 'h') === (q <= 2));
  const basketOf = (sd, q) => ({ x: right(sd, q) ? BX.right : BX.left, y: 25 });
  const spot = (sd, q, i) => { const [d, y] = SPOTS[i] ?? SPOTS[0]; return { x: right(sd, q) ? BX.right - d : BX.left + d, y }; };
  const curQ = () => clockAt(steps[Math.max(0, last)]?.t ?? 0).q;
  function setLineup(o) {
    if (!o) return;
    const next = { h: o.h.map((x) => x[0]), a: o.a.map((x) => x[0]) };
    for (const sd of ['h', 'a']) next[sd].forEach((id, i) => {
      if (!mk.has(id)) mk.set(id, { x: 47 + (sd === 'h' ? -6 - i * 2 : 6 + i * 2), y: 50.5, tx: 47, ty: 25, side: sd, n: i + 1 }); // entra do banco
      const m = mk.get(id); m.side = sd; m.n = i + 1;
    });
    for (const [id, m] of mk) if (!next[m.side]?.includes(id)) { m.tx = m.x < 47 ? 30 : 64; m.ty = 52; m.out = true; } else m.out = false;
    on = next;
  }
  function attackSet(sd) {
    const q = curQ(), opp = sd === 'h' ? 'a' : 'h';
    on[sd].forEach((id, i) => { const p = spot(sd, q, i), m = mk.get(id); if (m) { m.tx = p.x; m.ty = p.y; } });
    on[opp].forEach((id, i) => { const m = mk.get(id); if (m) m.mark = on[sd][i] ?? on[sd][0]; });
    on[sd].forEach((id) => { const m = mk.get(id); if (m) m.mark = null; });
  }
  const pos = (id) => { const m = mk.get(id); return m ? { x: m.x, y: m.y } : { x: 47, y: 25 }; };

  // ------------------------------------------------------------------ etapas
  function onStart(st, i) {
    const q = clockAt(st.t).q;
    if (st.kind === 'poss') { possSide = st.side; setLineup(st.on); attackSet(st.side); holder = on[st.side][0]; shooterAt = null; }
    else if (st.kind === 'pass') { holder = st.to; }
    else if (st.kind === 'move') {
      const b = basketOf(possSide, q), [d, ang] = st.loc, dist = d * L, a = (ang * Math.PI) / 180;
      const m = mk.get(st.id);
      if (m) { m.tx = right(possSide, q) ? b.x - dist * Math.cos(a) : b.x + dist * Math.cos(a); m.ty = Math.max(1, Math.min(49, 25 + dist * Math.sin(a))); }
      holder = st.id;
    } else if (st.kind === 'shot') { shooterAt = pos(st.id); holder = null; }
    else if (st.kind === 'reb') {
      const b = basketOf(possSide, q), m = mk.get(st.id);
      if (m) { m.tx = b.x + (right(possSide, q) ? -5 : 5) * (st.o ? 1 : 1.1); m.ty = 25 + ((i % 3) - 1) * 5; }
      if (!st.o) possSide = possSide === 'h' ? 'a' : 'h';
    } else if (st.kind === 'ft') {
      const b = basketOf(possSide, q), m = mk.get(st.id);
      if (m) { m.tx = b.x + (right(possSide, q) ? -15 : 15); m.ty = 25; }
      holder = st.id;
    } else if (st.kind === 'to' && st.by) {
      const m = mk.get(st.by), h = pos(st.id); if (m) { m.tx = h.x; m.ty = h.y; }
    } else if (st.kind === 'period') {
      banner.replaceChildren(el('small', {}, st.q === 4 ? 'Fim do tempo normal' : st.q > 4 ? `Fim da prorrogação ${st.q - 4}` : st.q === 2 ? 'Intervalo' : `Fim do ${st.q}º quarto`),
        el('b', {}, `${match.home.name} ${st.sc[0]} × ${st.sc[1]} ${match.away.name}`));
      banner.classList.remove('on'); void banner.offsetWidth; banner.classList.add('on');
      if (!silent) mixer.play('buzina', 'sfx', buzzer, 700);
    } else if (st.kind === 'end') return ending();
    const moments = mom.step(st);
    if (!silent) { eventUI(st, i); showMoments(moments, st); }
  }
  /** Avisos de momentum: linha na lista, etiqueta no placar e, no estouro do relógio, a faixa. */
  function showMoments(list, st) {
    if (!list.length) return;
    const t = clockAt(Math.max(0, st.t - 1e-3)), when = `${qName(t.q)} ${mmss(t.left)}`;
    for (const m of list) {
      if (m.line) { feed.prepend(el('li', { class: 'mom' }, el('small', {}, when), el('span', {}, m.line))); while (feed.children.length > 9) feed.lastChild.remove(); }
      if (m.tag) later(st.d * 0.85, () => flashTag(m.tag));
      if (m.strip) later(st.d * 0.9, () => showStrip(m.strip.id, m.strip.big, m.strip.what, '', ''));
    }
  }
  /** Faixa do lance, lista de lances e sons (só para o que o motor registrou). */
  function eventUI(st, i) {
    const t = clockAt(Math.max(0, st.t - 1e-3)), when = `${qName(t.q)} ${mmss(t.left)}`;
    const box = () => liveBox(steps, i);
    const line = (text, cls = '') => { feed.prepend(el('li', { class: cls }, el('small', {}, when), el('span', {}, text))); while (feed.children.length > 9) feed.lastChild.remove(); };
    if (st.kind === 'shot') {
      const x = st.shot;
      if (x.res === 'made') {
        const what = x.dunk ? 'Enterrada' : KIND_TEXT[x.kind];
        line(`${name(x.id)}: ${what.toLowerCase()}${x.and1 ? ' + falta' : ''}${x.ast ? ` (assist. ${name(x.ast)})` : ''}`, `sc ${possSide}`);
        if (x.pts === 3 || x.dunk || x.and1) {
          const b = box()[x.id] ?? { pts: 0, reb: 0, ast: 0 };
          later(st.d * 0.7, () => showStrip(x.id, `+${x.pts + (x.and1 ? 1 : 0)}`, what + (x.and1 ? ' + falta' : ''), x.ast ? `Assistência de ${name(x.ast)}` : '', `${b.pts} PTS · ${b.reb} REB · ${b.ast} AST`));
        }
      } else if (x.res === 'blk') { line(`Toco de ${name(x.by)} em ${name(x.id)}`, 'def'); showStrip(x.by, 'TOCO', `em ${name(x.id)}`, '', ''); }
    } else if (st.kind === 'ft' && st.got) line(`${name(st.id)}: ${st.got} de ${st.n} lances livres`, `sc ${possSide}`);
    else if (st.kind === 'to' && st.by) { line(`Roubo de ${name(st.by)}`, 'def'); showStrip(st.by, 'ROUBO', `em cima de ${name(st.id)}`, '', ''); }
  }
  let stripTimer = 0;
  function showStrip(id, big, what, sub, stats) {
    const c = cards[id];
    strip.replaceChildren(
      c ? (() => { try { return el('div', { class: 'ar-strip-card' }, renderCard(c, profiles.for(c.rarity), { size: 70, still: true })); } catch { return null; } })() : null,
      el('b', { class: 'ar-strip-big' }, big),
      el('div', { class: 'ar-strip-txt' }, el('b', {}, name(id).toUpperCase()), el('span', {}, what), sub ? el('small', {}, sub) : null, stats ? el('small', { class: 'ar-strip-stats' }, stats) : null));
    strip.classList.add('on');
    clearTimeout(stripTimer);
    stripTimer = setTimeout(() => strip.classList.remove('on'), 2600 / Math.min(speed, 4));
  }
  const timers = new Set();
  const later = (ms, fn) => { const id = setTimeout(() => { timers.delete(id); fn(); }, ms / speed); timers.add(id); };

  // ------------------------------------------------------------------ sons (sintetizados, baixos)
  function swish(a, out) {
    const t = a.currentTime, len = 0.16, b = a.createBuffer(1, Math.ceil(a.sampleRate * len), a.sampleRate), d = b.getChannelData(0);
    for (let k = 0; k < d.length; k++) d[k] = (Math.random() * 2 - 1) * (1 - k / d.length);
    const src = a.createBufferSource(), f = a.createBiquadFilter(), g = a.createGain();
    src.buffer = b; f.type = 'bandpass'; f.frequency.value = 2600; f.Q.value = 0.8; g.gain.value = 0.18;
    src.connect(f).connect(g).connect(out); src.start(t);
  }
  function buzzer(a, out) {
    const t = a.currentTime, o = a.createOscillator(), g = a.createGain();
    o.type = 'square'; o.frequency.value = 196; g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.05, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.6);
    o.connect(g).connect(out); o.start(t); o.stop(t + 0.65);
  }

  // ------------------------------------------------------------------ placar
  let shown = [0, 0], prevLead = 0, foulCount = { h: 0, a: 0 }, foulQ = 1;
  function updateBoard(i, st, p) {
    // o placar muda quando a bola cai (no fim do voo), não antes
    const before = i > 0 ? steps[i - 1].sc : [0, 0];
    const sc = st.kind === 'shot' && st.shot.res === 'made' ? (p >= 0.78 ? st.sc : before) : st.kind === 'ft' ? (p >= 0.95 ? st.sc : before) : st.sc;
    for (const [k, sd] of [[0, 'h'], [1, 'a']]) {
      if (sc[k] !== shown[k]) {
        scoreEl[sd].textContent = String(sc[k]);
        scoreEl[sd].classList.remove('bump'); void scoreEl[sd].offsetWidth; scoreEl[sd].classList.add('bump');
        teams[sd].classList.remove('scored'); void teams[sd].offsetWidth; teams[sd].classList.add('scored');
        if (!silent && st.kind === 'shot') { mixer.play('cesta', 'sfx', swish, 300); flash = 1; }
      }
    }
    const lead = Math.sign(sc[0] - sc[1]);
    if (lead && prevLead && lead !== prevLead && !silent) flashTag('Muda a liderança');
    if (lead) prevLead = lead;
    shown = sc;
    const prevT = i > 0 ? steps[i - 1].t : 0;
    const t = prevT + (st.t - prevT) * Math.min(1, p);
    const c = clockAt(Math.max(0, t - 1e-3)); // o instante final de um período é 00:00 dele, não o começo do próximo
    per.textContent = qName(c.q); clk.textContent = mmss(c.left);
    if (c.q !== foulQ) { foulQ = c.q; foulCount = { h: 0, a: 0 }; }
    for (const sd of ['h', 'a']) teams[sd].classList.toggle('has-ball', possSide === sd && !ended);
    const run = currentRun(steps, i);
    if (!tag.dataset.flash) {
      tag.textContent = c.q >= 4 && c.left <= 120 && !ended ? 'Últimos 2 minutos'
        : run && run.pts >= 8 ? `Parcial ${run.side ? match.away.name : match.home.name} ${run.pts}–${run.against}` : '';
    }
    fouls.textContent = `Faltas no quarto: ${foulCount.h} × ${foulCount.a}`;
  }
  function flashTag(text) {
    tag.textContent = text; tag.dataset.flash = '1'; tag.classList.add('hot');
    setTimeout(() => { delete tag.dataset.flash; tag.classList.remove('hot'); }, 1800);
  }

  // ------------------------------------------------------------------ laço
  function frame(now) {
    const dt = Math.min(0.1, (now - lastNow) / 1000);
    lastNow = now;
    if (!paused && !ended) tl = Math.min(TL.total, tl + dt * 1000 * speed);
    const i = stepAt(steps, tl);
    while (last < i) {
      last++;
      if (steps[last].kind === 'foul') { const m = mk.get(steps[last].id); if (m) foulCount[m.side]++; }
      onStart(steps[last], last);
      if (ended) break;
    }
    const st = steps[i], p = st.d ? Math.min(1, (tl - st.at) / st.d) : 1;
    updateBoard(i, st, p);
    // movimento: suavização exponencial (nada de teletransporte); a defesa acompanha quem marca
    const q = clockAt(st.t).q, k = 1 - Math.exp(-dt * 5 * Math.min(speed, 4));
    for (const m of mk.values()) {
      if (m.mark) { const a = pos(m.mark), b = basketOf(possSide, q); m.tx = a.x + (b.x - a.x) * 0.28; m.ty = a.y + (b.y - a.y) * 0.28 + 1.2; }
      m.x += (m.tx - m.x) * k; m.y += (m.ty - m.y) * k;
    }
    ballAt(st, p, q, now);
    draw(st, p, q);
    if (!ended || tl < TL.total) raf = requestAnimationFrame(frame);
  }
  /** Onde está a bola nesta etapa (com altura z, para o arco e a sombra). */
  function ballAt(st, p, q, now) {
    const b = basketOf(possSide, q);
    const at = (id) => { const o = pos(id); ball.x = o.x + 0.8; ball.y = o.y + 0.6; ball.z = Math.abs(Math.sin(now / 160)) * 1.2; };
    if (st.kind === 'pass') { const a = pos(st.from), c = pos(st.to); ball.x = a.x + (c.x - a.x) * p; ball.y = a.y + (c.y - a.y) * p; ball.z = Math.sin(Math.PI * p) * 2.5; return; }
    if (st.kind === 'shot' && shooterAt) {
      const x = st.shot, peak = x.dunk ? 2 : x.kind === 'three' ? 14 : x.kind === 'mid' ? 11 : 7;
      const fl = 0.78; // parte do tempo em voo
      if (x.res === 'blk' && p > 0.3) { const k2 = (p - 0.3) / 0.7, o = pos(x.by); ball.x = o.x + (shooterAt.x - o.x) * 0.2 + k2 * 4 * (right(possSide, q) ? -1 : 1); ball.y = o.y + k2 * 3; ball.z = Math.max(0, 6 * (1 - k2)); return; }
      if (p <= fl) { const f = p / fl; ball.x = shooterAt.x + (b.x - shooterAt.x) * f; ball.y = shooterAt.y + (b.y - shooterAt.y) * f; ball.z = 4 + Math.sin(Math.PI * f) * peak; return; }
      const r = (p - fl) / (1 - fl);
      if (x.res === 'made') { ball.x = b.x; ball.y = b.y; ball.z = 4 * (1 - r); return; }
      ball.x = b.x + r * (right(possSide, q) ? -5 : 5); ball.y = b.y + Math.sin(r * 3) * 3; ball.z = 4 + Math.sin(Math.PI * r) * 3; return; // aro e quica
    }
    if (st.kind === 'ft') { const n = st.n || 1, f = (p * n) % 1, o = pos(st.id); ball.x = o.x + (b.x - o.x) * f; ball.y = o.y + (b.y - o.y) * f; ball.z = 4 + Math.sin(Math.PI * f) * 8; return; }
    if (st.kind === 'reb') { const o = pos(st.id); ball.x = b.x + (o.x - b.x) * p; ball.y = b.y + (o.y - b.y) * p; ball.z = 5 * (1 - p); if (p >= 1) holder = st.id; return; }
    if (st.kind === 'to') { const a = pos(st.id); if (st.by) { const c = pos(st.by); ball.x = a.x + (c.x - a.x) * p; ball.y = a.y + (c.y - a.y) * p; } else { ball.x = a.x; ball.y = a.y + (a.y < 25 ? -1 : 1) * p * 20; } ball.z = 1; return; }
    if (st.kind === 'period' || st.kind === 'end') { ball.x += (47 - ball.x) * 0.1; ball.y += (25 - ball.y) * 0.1; ball.z = 0; return; }
    if (holder) at(holder);
  }
  function draw(st, p, q) {
    const g = ctx;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, W, H);
    if (courtImg) g.drawImage(courtImg, 0, 0, W, H);
    // trajetória curva e discreta durante o voo
    if (st.kind === 'shot' && shooterAt && st.shot.res !== 'blk' && p < 0.8) {
      const b = basketOf(possSide, q), mx = (shooterAt.x + b.x) / 2, my = (shooterAt.y + b.y) / 2 - (st.shot.kind === 'three' ? 6 : 3);
      g.save(); g.setLineDash([4, 5]); g.strokeStyle = 'rgba(255,255,255,.55)'; g.lineWidth = 1.5;
      g.beginPath(); g.moveTo(shooterAt.x * s, shooterAt.y * s); g.quadraticCurveTo(mx * s, my * s, b.x * s, b.y * s); g.stroke(); g.restore();
    }
    // aro "balança" quando a bola cai
    if (flash > 0) { const b = basketOf(possSide, q); g.strokeStyle = `rgba(255,255,255,${flash})`; g.lineWidth = 2; g.beginPath(); g.arc(b.x * s, b.y * s, (1.2 + (1 - flash) * 2) * s, 0, Math.PI * 2); g.stroke(); flash = Math.max(0, flash - 0.05); }
    const r = Math.max(9, 1.45 * s);
    for (const [id, m] of mk) {
      if (m.out && m.y > 50) continue;
      g.fillStyle = 'rgba(0,0,0,.35)'; g.beginPath(); g.ellipse(m.x * s + 2, m.y * s + 3, r, r * 0.7, 0, 0, Math.PI * 2); g.fill();
      g.fillStyle = sideColor(m.side); g.beginPath(); g.arc(m.x * s, m.y * s, r, 0, Math.PI * 2); g.fill();
      g.lineWidth = id === holder ? 3 : 1.5; g.strokeStyle = id === holder ? '#fff' : 'rgba(0,0,0,.45)'; g.stroke();
      g.fillStyle = '#0b0d10'; g.font = `800 ${Math.round(r * 1.05)}px "Barlow Condensed", sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText(String(m.n), m.x * s, m.y * s + 1);
      if (id === holder || (st.kind === 'shot' && id === st.id)) {
        g.font = `700 ${Math.round(r * 0.85)}px Barlow, sans-serif`; g.fillStyle = '#fff';
        g.fillText(surname(name(id)), m.x * s, m.y * s - r - 8);
      }
    }
    // bola: sombra no chão + bola subindo
    const bs = Math.max(4, 0.62 * s);
    g.fillStyle = 'rgba(0,0,0,.4)'; g.beginPath(); g.ellipse(ball.x * s, ball.y * s, bs, bs * 0.6, 0, 0, Math.PI * 2); g.fill();
    const lift = ball.z * s * 0.35;
    g.fillStyle = '#ff8a3d'; g.beginPath(); g.arc(ball.x * s, ball.y * s - lift, bs * (1 + ball.z / 40), 0, Math.PI * 2); g.fill();
    g.strokeStyle = 'rgba(40,15,0,.7)'; g.lineWidth = 1; g.stroke();
  }

  // ------------------------------------------------------------------ controles
  function togglePause() { paused = !paused; pauseBtn.textContent = paused ? 'Continuar' : 'Pausar'; pauseBtn.setAttribute('aria-pressed', String(paused)); }
  function setSpeed(v) { speed = v; for (const b of speedBtns) b.classList.toggle('on', Number(b.dataset.speed) === v); }
  function toggleHighlights() {
    highlights = !highlights;
    hlBtn.classList.toggle('on', highlights); hlBtn.setAttribute('aria-pressed', String(highlights));
    const cur = steps[Math.max(0, last)];
    const key = (x) => `${x.kind}:${x.t}:${x.id ?? ''}:${x.q ?? ''}`;
    TL = buildTimeline(match, { highlights }); steps = TL.steps;
    // continua na etapa seguinte à que já começou (a mesma etapa nas duas linhas do tempo tem o mesmo t),
    // para nenhum lance ser mostrado duas vezes; o placar e o relógio continuam de onde estavam
    const same = cur ? steps.findIndex((x) => key(x) === key(cur)) : -1;
    const j = Math.min(steps.length - 1, same >= 0 ? same + 1 : Math.max(0, steps.findIndex((x) => x.t > (cur?.t ?? 0))));
    tl = steps[j].at; last = j - 1;
  }
  function toEnd() {
    silent = true; tl = TL.total; frame(performance.now()); silent = false;
    feed.replaceChildren(el('li', { class: 'def' }, el('small', {}, 'Fim'), el('span', {}, 'Partida simulada até o fim: o placar e as estatísticas estão completos.')));
  }
  function toggleStats() {
    const open = statsBox.hidden;
    statsBox.hidden = !open; statsBtn.setAttribute('aria-pressed', String(open)); statsBtn.classList.toggle('on', open);
    if (open) paintStats();
  }
  function paintStats() {
    const box = liveBox(steps, Math.max(0, last));
    const tbl = (sd, label) => el('div', {}, el('h4', {}, label),
      el('table', {}, el('tr', {}, ...['Jogador', 'PTS', 'REB', 'AST', 'ROU', 'TOC', '3PT'].map((h) => el('th', {}, h))),
        ...Object.keys(match.box[sd === 'h' ? 'home' : 'away']).map((id) => [id, box[id] ?? { pts: 0, reb: 0, ast: 0, stl: 0, blk: 0, tpm: 0 }])
          .filter(([id, b]) => b.pts + b.reb + b.ast + b.stl + b.blk > 0 || on[sd].includes(id)).sort((x, y) => y[1].pts - x[1].pts)
          .map(([id, b]) => el('tr', {}, el('td', {}, name(id)), el('td', {}, el('b', {}, b.pts)), el('td', {}, b.reb), el('td', {}, b.ast), el('td', {}, b.stl), el('td', {}, b.blk), el('td', {}, b.tpm)))));
    statsBox.replaceChildren(tbl('h', match.home.name), tbl('a', match.away.name), el('button', { class: 'ar-btn', onclick: toggleStats }, 'Fechar'));
  }
  function ending() {
    ended = true;
    live.replaceChildren('Final'); live.classList.add('final');
    banner.replaceChildren(el('small', {}, match.overtime ? 'Fim de jogo, na prorrogação' : 'Fim de jogo'), el('b', {}, `${match.home.name} ${match.score.home} × ${match.score.away} ${match.away.name}`));
    banner.classList.add('on', 'final');
    if (!silent) mixer.play('buzina', 'sfx', buzzer, 700);
    ctrl.replaceChildren(el('button', { type: 'button', class: 'btn', onclick: close }, 'Ver resultado'), soundBtn, fsBtn);
    ctrl.querySelector('.btn').focus();
  }
  const onKey = (e) => {
    if (e.key === ' ') { e.preventDefault(); if (!ended) togglePause(); }
    else if (e.key === 'Escape') { e.preventDefault(); if (ended) close(); else toEnd(); }
    else if (/^[1-4]$/.test(e.key)) setSpeed(SPEEDS[Number(e.key) - 1]);
  };
  const onResize = () => layout();
  function close() {
    cancelAnimationFrame(raf);
    for (const id of timers) clearTimeout(id);
    clearTimeout(stripTimer);
    document.removeEventListener('keydown', onKey); removeEventListener('resize', onResize);
    if (document.fullscreenElement === root) document.exitFullscreen?.().catch(() => {});
    root.remove();
    finish?.();
  }
  document.addEventListener('keydown', onKey);
  addEventListener('resize', onResize);
  setSpeed(speed);
  layout();
  raf = requestAnimationFrame(frame);
  return close;
}
