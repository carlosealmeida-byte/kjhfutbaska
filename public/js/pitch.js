// Campo animado do futebol (Prompt Master, Entrega 4). Mesmo desenho da quadra (arena.js): tela
// própria em Canvas 2D, placar de transmissão, faixa do lance e controles. As etapas vêm de
// pitch-timeline.js, que vem do lance a lance do motor (gols, cartões, substituições, lesões,
// pênaltis e a camada de chances). A tela não decide nada: o resultado já está gravado.
import { renderCard } from './card.js';
import { buildPitchTimeline, pitchStepAt, pitchStats } from './pitch-timeline.js';
import { prefs, setPrefs } from './prefs.js';
import { mixer } from './audio.js';
import { fbMomentum } from './momentum.js';

const L = 105, Wd = 68;
// posição-base de cada função para quem ataca para a direita (gol próprio em x = 0)
const BASE = { GOL: [5, 34], ZAG: [19, 34], LD: [24, 58], LE: [24, 10], VOL: [35, 34], MC: [44, 34], MEI: [58, 34], MD: [55, 57], ME: [55, 11], PD: [74, 56], PE: [74, 12], SA: [76, 34], ATA: [86, 34] };
const COLOR = { mine: '#20d695', other: '#ff7935' };
const SPEEDS = [1, 2, 4, 8];
const RES_TEXT = { defesa: 'Defesa do goleiro', fora: 'Para fora', bloqueio: 'Chute bloqueado' };
const surname = (n) => String(n ?? '').trim().split(/\s+/).slice(-1)[0] || '—';

export function livePitch({ el, profiles, match, userSide = 'home', finish }) {
  const cards = match.cards ?? {};
  const name = (id) => cards[id]?.player_name ?? '—';
  const mine = (sd) => (sd === 'h') === (userSide === 'home');
  const colorOf = (sd) => (mine(sd) ? COLOR.mine : COLOR.other);
  const teamName = (sd) => (sd === 'h' ? match.home.name : match.away.name);
  let highlights = false, speed = 2, paused = false, ended = false, silent = false;
  let TL = buildPitchTimeline(match), steps = TL.steps;
  let tl = 0, last = -1, raf = 0, lastNow = performance.now();

  // ------------------------------------------------------------------ tela (mesmas classes da quadra)
  const scoreEl = { h: el('b', { class: 'ar-sc' }, '0'), a: el('b', { class: 'ar-sc' }, '0') };
  const per = el('span', { class: 'ar-per' }, '1º tempo'), clk = el('span', { class: 'ar-clk' }, "0'");
  const team = (sd) => el('div', { class: `ar-team ${sd}`, style: `--tc:${colorOf(sd)}` }, el('span', { class: 'ar-name' }, teamName(sd)), el('i', { class: 'ar-poss', 'aria-hidden': 'true' }));
  const teams = { h: team('h'), a: team('a') };
  const cardsEl = el('span', { class: 'ar-fouls' }), tag = el('span', { class: 'ar-tag' });
  const live = el('span', { class: 'ar-live' }, el('i'), 'Ao vivo');
  const board = el('div', { class: 'ar-board', role: 'group', 'aria-label': 'Placar' }, teams.h, scoreEl.h, el('div', { class: 'ar-mid' }, per, clk), scoreEl.a, teams.a);
  const canvas = el('canvas', { class: 'ar-court pt-field', 'aria-label': 'Campo' });
  const strip = el('div', { class: 'ar-strip pt-strip', 'aria-live': 'polite' });
  const banner = el('div', { class: 'ar-banner pt-banner' });
  const feed = el('ol', { class: 'ar-feed', 'aria-label': 'Lances' });
  const statsBox = el('div', { class: 'ar-stats', hidden: true });
  const btn = (label, on, extra = {}) => el('button', { type: 'button', class: 'ar-btn', onclick: on, ...extra }, label);
  const pauseBtn = btn('Pausar', () => togglePause(), { 'aria-pressed': 'false' });
  const speedBtns = SPEEDS.map((v) => btn(`${v}x`, () => setSpeed(v), { 'data-speed': v }));
  const hlBtn = btn('Só destaques', () => toggleHighlights(), { 'aria-pressed': 'false' });
  const endBtn = btn('Simular até o fim', () => toEnd(), { class: 'ar-btn wide' });
  const statsBtn = btn('Estatísticas', () => toggleStats(), { 'aria-pressed': 'false' });
  const soundBtn = btn(prefs().muted ? 'Som: desligado' : 'Som: ligado', () => { setPrefs({ muted: !prefs().muted }); soundBtn.textContent = prefs().muted ? 'Som: desligado' : 'Som: ligado'; });
  const fsBtn = btn('Tela cheia', () => { if (document.fullscreenElement) document.exitFullscreen?.(); else root.requestFullscreen?.().catch(() => {}); });
  const ctrl = el('div', { class: 'ar-ctrl' }, pauseBtn, el('div', { class: 'ar-speeds', role: 'group', 'aria-label': 'Velocidade' }, speedBtns), hlBtn, endBtn, statsBtn, soundBtn, fsBtn);
  const wrap = el('div', { class: 'ar-courtwrap' }, canvas, strip, banner, statsBox);
  const root = el('section', { class: 'ar pt', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Partida ao vivo', tabindex: '-1' },
    el('header', { class: 'ar-top' }, el('span', { class: 'ar-brand' }, 'Draft Rivals'), live),
    el('div', { class: 'ar-boardwrap' }, board, el('div', { class: 'ar-sub' }, cardsEl, tag)),
    el('div', { class: 'ar-main' }, wrap, feed), ctrl);
  document.body.append(root);
  root.focus();

  // ------------------------------------------------------------------ campo (desenhado uma vez)
  // opaco: o fundo é sempre o campo inteiro (compor a tela fica bem mais barato em monitores grandes)
  const ctx = canvas.getContext('2d', { alpha: false });
  let s = 10, W = 1050, H = 680, dpr = 1, fieldImg = null;
  function layout() {
    const box = wrap.getBoundingClientRect();
    dpr = Math.min(2, devicePixelRatio || 1);
    W = Math.max(320, Math.min(box.width, (box.height || 9999) * (L / Wd))); H = W * (Wd / L); s = W / L;
    canvas.style.width = `${W}px`; canvas.style.height = `${H}px`;
    canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
    fieldImg = drawField();
  }
  function drawField() {
    const c = document.createElement('canvas'); c.width = canvas.width; c.height = canvas.height;
    const g = c.getContext('2d'); g.scale(dpr, dpr);
    // gramado com faixas de corte e textura discreta (semente fixa)
    const bands = 14;
    for (let i = 0; i < bands; i++) { g.fillStyle = i % 2 ? '#2a7340' : '#2f7d46'; g.fillRect((i * W) / bands, 0, W / bands + 1, H); }
    let seed = 11;
    const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    for (let k = 0; k < 2200; k++) { g.fillStyle = rnd() > 0.5 ? 'rgba(255,255,255,.035)' : 'rgba(0,0,0,.05)'; g.fillRect(rnd() * W, rnd() * H, 1.2, 1.2); }
    const P = (x, y) => [x * s, y * s];
    g.strokeStyle = 'rgba(255,255,255,.85)'; g.lineWidth = Math.max(1.4, W / 700);
    g.strokeRect(...P(0, 0), L * s, Wd * s);
    g.beginPath(); g.moveTo(...P(52.5, 0)); g.lineTo(...P(52.5, 68)); g.stroke();
    g.beginPath(); g.arc(...P(52.5, 34), 9.15 * s, 0, Math.PI * 2); g.stroke();
    g.fillStyle = 'rgba(255,255,255,.85)'; g.beginPath(); g.arc(...P(52.5, 34), 0.35 * s, 0, Math.PI * 2); g.fill();
    for (const right of [false, true]) {
      const x0 = right ? L : 0, d = right ? -1 : 1;
      g.strokeRect(...P(Math.min(x0, x0 + d * 16.5), 34 - 20.16), 16.5 * s, 40.32 * s);
      g.strokeRect(...P(Math.min(x0, x0 + d * 5.5), 34 - 9.16), 5.5 * s, 18.32 * s);
      g.beginPath(); g.arc(...P(x0 + d * 11, 34), 0.3 * s, 0, Math.PI * 2); g.fill();
      const a = Math.acos(5.5 / 9.15);
      g.beginPath(); g.arc(...P(x0 + d * 11, 34), 9.15 * s, right ? Math.PI - a : -a, right ? Math.PI + a : a); g.stroke();
      // gol com rede
      g.save(); g.fillStyle = 'rgba(255,255,255,.12)'; g.fillRect(...P(right ? L : -2, 34 - 3.66), 2 * s, 7.32 * s);
      g.strokeStyle = 'rgba(255,255,255,.35)'; g.lineWidth = 0.6;
      for (let k = 0; k <= 8; k++) { g.beginPath(); g.moveTo(...P(right ? L : -2, 34 - 3.66 + k * 0.915)); g.lineTo(...P(right ? L + 2 : 0, 34 - 3.66 + k * 0.915)); g.stroke(); }
      g.strokeStyle = '#fff'; g.lineWidth = Math.max(2, W / 500); g.strokeRect(...P(right ? L : -2, 34 - 3.66), 2 * s, 7.32 * s); g.restore();
    }
    for (const [cx, cy, a0] of [[0, 0, 0], [L, 0, Math.PI / 2], [L, 68, Math.PI], [0, 68, Math.PI * 1.5]]) { g.beginPath(); g.arc(...P(cx, cy), 1 * s, a0, a0 + Math.PI / 2); g.stroke(); }
    g.fillStyle = 'rgba(255,255,255,.12)'; g.font = `italic 900 ${Math.round(6 * s)}px "Barlow Condensed", sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('DR', ...P(52.5, 34.4));
    const vig = g.createRadialGradient(W / 2, H / 2, H * 0.35, W / 2, H / 2, W * 0.65);
    vig.addColorStop(0, 'rgba(0,0,0,0)'); vig.addColorStop(1, 'rgba(0,0,0,.35)'); g.fillStyle = vig; g.fillRect(0, 0, W, H);
    return c;
  }

  // ------------------------------------------------------------------ jogadores
  const mk = new Map(); // id -> { x, y, tx, ty, side, pos, n, out, card }
  let half2 = false;
  const right = (sd) => (sd === 'h') !== half2; // casa ataca para a direita no 1º tempo
  const goalX = (sd) => (right(sd) ? L : 0);      // gol que o time ataca
  const ownGoalX = (sd) => (right(sd) ? 0 : L);
  function baseOf(id) {
    const m = mk.get(id);
    const [bx, by] = m.base;
    return right(m.side) ? { x: bx, y: by } : { x: L - bx, y: 68 - by };
  }
  function place(sd, list) {
    const count = {};
    for (const [, pos] of list) count[pos] = (count[pos] ?? 0) + 1;
    const seen = {};
    list.forEach(([id, pos], i) => {
      const k = seen[pos] = (seen[pos] ?? 0) + 1;
      const [bx, by] = BASE[pos] ?? BASE.MC;
      const off = (k - 1 - (count[pos] - 1) / 2) * 14;
      const m = { side: sd, pos, n: i + 1, base: [bx, Math.max(4, Math.min(64, by + off))] };
      mk.set(id, m);
      const b = baseOf(id); m.x = m.tx = b.x; m.y = m.ty = b.y;
    });
  }
  place('h', match.start?.h ?? []); place('a', match.start?.a ?? []);
  const gkOf = (sd) => [...mk.entries()].find(([, m]) => m.side === sd && m.pos === 'GOL' && !m.out)?.[0] ?? null;
  const pos = (id) => { const m = mk.get(id); return m ? { x: m.x, y: m.y } : { x: 52.5, y: 34 }; };
  const ball = { x: 52.5, y: 34, z: 0 };
  let holder = null, act = null, flash = 0;

  /** Time que ataca na próxima chance/gol: o meia dele fica com a bola enquanto nada acontece. */
  function nextAttack(i) {
    for (let k = i + 1; k < steps.length; k++) if (steps[k].play && ['chance', 'goal'].includes(steps[k].play.k)) return steps[k].play.s;
    return 'h';
  }
  const midOf = (sd) => [...mk.entries()].filter(([, m]) => m.side === sd && !m.out && ['MC', 'VOL', 'MEI'].includes(m.pos)).map(([id]) => id)[0]
    ?? [...mk.entries()].find(([, m]) => m.side === sd && !m.out && m.pos !== 'GOL')?.[0];

  // ------------------------------------------------------------------ etapas
  const started = new WeakSet(); // cada lance do motor começa uma vez só, mesmo se a linha do tempo for refeita
  function onStart(st, i) {
    if (st.play) { if (started.has(st.play)) return; started.add(st.play); }
    const p = st.play;
    if (st.kind === 'minute') { if (!act) holder = midOf(nextAttack(i)); return; }
    if (st.kind === 'half') {
      half2 = true;
      for (const id of mk.keys()) { const b = baseOf(id); const m = mk.get(id); m.tx = b.x; m.ty = b.y; }
      holder = null; ball.x = 52.5; ball.y = 34;
      showBanner('Intervalo', `${match.home.name} ${st.sc[0]} × ${st.sc[1]} ${match.away.name}`);
      if (!silent) mixer.play('apito', 'sfx', whistle, 600);
      return;
    }
    if (st.kind === 'shootout') { showBanner('Disputa de pênaltis', `${match.home.name} ${st.sc[0]} × ${st.sc[1]} ${match.away.name}`); act = { kind: 'shootout' }; return; }
    if (st.kind === 'end') return ending();
    if (!p) return;
    if (p.k === 'chance' || p.k === 'goal') {
      const gx = goalX(p.s), dir = gx === L ? -1 : 1;
      const [dist, off] = p.loc;
      const shot = { x: gx + dir * dist, y: 34 + (gx === L ? off : -off) };
      const gk = gkOf(p.s === 'h' ? 'a' : 'h');
      const target = p.k === 'goal' ? { x: gx - dir * 1.2, y: 34 + (off > 0 ? 1 : -1) * Math.min(3, Math.abs(off) / 3), z: 1 }
        : p.res === 'fora' ? { x: gx - dir * 2, y: 34 + (off >= 0 ? 1 : -1) * (5 + Math.abs(off) % 4), z: 2 }
          : p.res === 'defesa' ? { x: gx + dir * 1.5, y: 34 + off / 6, z: 1 } : { x: shot.x + dir * 3, y: shot.y + 2, z: 0 };
      act = { kind: p.k, p, side: p.s, shot, target, gk, from: pos(p.ast ?? p.id) };
      const sm = mk.get(p.id); if (sm) { sm.tx = shot.x; sm.ty = shot.y; }
      if (gk && p.res === 'defesa') { const g = mk.get(gk); g.tx = target.x; g.ty = target.y; }
      holder = p.ast ?? p.id;
    } else if (p.k === 'yel' || p.k === 'red') {
      act = { kind: p.k, id: p.id };
      if (p.k === 'red') { const m = mk.get(p.id); if (m) { m.tx = m.x; m.ty = m.y < 34 ? -5 : 73; m.out = true; } }
    } else if (p.k === 'sub') {
      const out = mk.get(p.out);
      if (out) {
        out.tx = 52.5; out.ty = -5; out.out = true;
        const m = { side: out.side, pos: out.pos, n: out.n, base: out.base, x: 52.5, y: -5 };
        mk.set(p.id, m); const b = baseOf(p.id); m.tx = b.x; m.ty = b.y;
      }
      act = { kind: 'sub', p };
    } else if (p.k === 'inj') act = { kind: 'inj', id: p.id };
    else if (p.k === 'pen') {
      const taker = mk.get(p.id), gx = L, gk = gkOf(p.s === 'h' ? 'a' : 'h');
      if (taker) { taker.tx = gx - 11.6; taker.ty = 34; }
      if (gk) { const g = mk.get(gk); g.tx = gx - 0.5; g.ty = 34; }
      ball.x = gx - 11; ball.y = 34;
      act = { kind: 'pen', p, gk };
    }
    const moments = mom.step(st);
    if (!silent) { eventUI(st, i); showMoments(moments, st); }
  }
  function showBanner(small, big) {
    banner.replaceChildren(el('small', {}, small), el('b', {}, big));
    banner.classList.remove('on'); void banner.offsetWidth; banner.classList.add('on');
  }
  function eventUI(st, i) {
    const p = st.play, when = `${st.m}'`;
    const line = (text, cls = '') => { feed.prepend(el('li', { class: cls }, el('small', {}, when), el('span', {}, text))); while (feed.children.length > 9) feed.lastChild.remove(); };
    if (p.k === 'goal') {
      line(`GOL de ${name(p.id)}${p.ast ? ` (assist. ${name(p.ast)})` : ''}`, `sc ${mine(p.s) ? 'me' : 'op'}`);
      later(PDUR_GOAL * 0.7, () => showStrip(p.id, 'GOL', `${name(p.id).toUpperCase()} — ${st.m}'`, p.ast ? `Assistência de ${name(p.ast)}` : 'Jogada individual', `${match.home.name} ${p.sc[0]} × ${p.sc[1]} ${match.away.name}`));
    } else if (p.k === 'chance' && p.res === 'defesa') line(`Defesa de ${p.gk ? name(p.gk) : 'goleiro'} em chute de ${name(p.id)}`, 'def');
    else if (p.k === 'chance' && p.corner) line(`Escanteio para ${teamName(p.s)}`, 'def');
    else if (p.k === 'yel') { line(`Amarelo para ${name(p.id)}`, 'card y'); }
    else if (p.k === 'red') { line(`Vermelho para ${name(p.id)}`, 'card r'); showStrip(p.id, 'VERMELHO', name(p.id).toUpperCase(), `${teamName(p.s)} com um a menos`, ''); }
    else if (p.k === 'sub') line(`Entra ${name(p.id)}, sai ${name(p.out)}`, 'sub');
    else if (p.k === 'inj') line(`${name(p.id)} sente lesão`, 'def');
    else if (p.k === 'pen') line(`Pênalti: ${name(p.id)} ${p.goal ? 'marca' : 'perde'}`, p.goal ? `sc ${mine(p.s) ? 'me' : 'op'}` : 'def');
  }
  const PDUR_GOAL = 3600;
  // momentum (seção 23): pressão, grande chance, virada, hat-trick e defesa decisiva, só com o que já aconteceu
  const mom = fbMomentum(teamName, name);
  function showMoments(list, st) {
    for (const m of list) {
      if (m.line) { feed.prepend(el('li', { class: 'mom' }, el('small', {}, `${st.m}'`), el('span', {}, m.line))); while (feed.children.length > 9) feed.lastChild.remove(); }
      if (m.tag) later((st.d ?? 1000) * 0.8, () => flashTag(m.tag));
      if (m.strip) later(PDUR_GOAL * 0.95, () => showStrip(m.strip.id, m.strip.big, m.strip.what, '', ''));
    }
  }
  function flashTag(text) {
    tag.textContent = text; tag.dataset.flash = '1'; tag.classList.add('hot');
    setTimeout(() => { delete tag.dataset.flash; tag.classList.remove('hot'); }, 1800);
  }
  let stripTimer = 0;
  function showStrip(id, big, title, sub, extra) {
    const c = cards[id];
    strip.replaceChildren(
      c ? (() => { try { return el('div', { class: 'ar-strip-card' }, renderCard(c, profiles.for(c.rarity), { size: 70, still: true })); } catch { return null; } })() : null,
      el('b', { class: 'ar-strip-big' }, big),
      el('div', { class: 'ar-strip-txt' }, el('b', {}, title), sub ? el('span', {}, sub) : null, extra ? el('small', { class: 'ar-strip-stats' }, extra) : null));
    strip.classList.add('on'); clearTimeout(stripTimer);
    stripTimer = setTimeout(() => strip.classList.remove('on'), 2800 / Math.min(speed, 4));
  }
  const timers = new Set();
  const later = (ms, fn) => { const id = setTimeout(() => { timers.delete(id); fn(); }, ms / speed); timers.add(id); };
  function whistle(a, out) {
    const t = a.currentTime;
    for (const k of [0, 0.22]) { const o = a.createOscillator(), g = a.createGain(); o.type = 'sine'; o.frequency.value = 2600; g.gain.setValueAtTime(0.0001, t + k); g.gain.exponentialRampToValueAtTime(0.05, t + k + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + k + 0.18); o.connect(g).connect(out); o.start(t + k); o.stop(t + k + 0.2); }
  }
  function net(a, out) {
    const t = a.currentTime, len = 0.25, b = a.createBuffer(1, Math.ceil(a.sampleRate * len), a.sampleRate), d = b.getChannelData(0);
    for (let k = 0; k < d.length; k++) d[k] = (Math.random() * 2 - 1) * (1 - k / d.length) ** 2;
    const src = a.createBufferSource(), f = a.createBiquadFilter(), g = a.createGain();
    src.buffer = b; f.type = 'lowpass'; f.frequency.value = 1400; g.gain.value = 0.22; src.connect(f).connect(g).connect(out); src.start(t);
  }

  // ------------------------------------------------------------------ placar
  let shown = [0, 0], shownPens = null;
  function updateBoard(i, st, p) {
    const before = i > 0 ? steps[i - 1].sc : [0, 0];
    const sc = st.play?.k === 'goal' ? (p >= 0.62 ? st.sc : before) : st.sc; // o placar muda quando a bola entra
    for (const [k, sd] of [[0, 'h'], [1, 'a']]) if (sc[k] !== shown[k]) {
      scoreEl[sd].textContent = String(sc[k]);
      scoreEl[sd].classList.remove('bump'); void scoreEl[sd].offsetWidth; scoreEl[sd].classList.add('bump');
      teams[sd].classList.remove('scored'); void teams[sd].offsetWidth; teams[sd].classList.add('scored');
      if (!silent) { mixer.play('rede', 'sfx', net, 400); flash = 1; }
    }
    shown = sc;
    const inPens = ['shootout', 'pen', 'end'].includes(st.kind) && steps.some((x) => x.kind === 'shootout') && i >= steps.findIndex((x) => x.kind === 'shootout');
    per.textContent = inPens ? 'Pênaltis' : st.m > 45 || half2 ? '2º tempo' : '1º tempo';
    clk.textContent = inPens ? `${st.pens[0]} – ${st.pens[1]}` : `${st.m}'`;
    const stt = pitchStats(steps, i);
    const icons = (k) => [stt.yellow[k] ? el('i', { class: 'pt-card y', title: 'Amarelos' }, String(stt.yellow[k])) : null, stt.red[k] ? el('i', { class: 'pt-card r', title: 'Vermelhos' }, String(stt.red[k])) : null];
    const anyCard = stt.yellow[0] + stt.yellow[1] + stt.red[0] + stt.red[1] > 0;
    cardsEl.replaceChildren(...(anyCard ? [el('span', {}, ...icons(0)), el('span', { class: 'muted' }, 'cartões'), el('span', {}, ...icons(1))] : []));
    if (!tag.dataset.flash) tag.textContent = !inPens && st.m >= 85 && !ended ? 'Reta final' : '';
    for (const sd of ['h', 'a']) teams[sd].classList.toggle('has-ball', !ended && act?.side === sd);
    if (inPens && shownPens !== `${st.pens}`) shownPens = `${st.pens}`;
  }

  // ------------------------------------------------------------------ laço
  function frame(now) {
    const dt = Math.min(0.1, (now - lastNow) / 1000); lastNow = now;
    if (!paused && !ended) tl = Math.min(TL.total, tl + dt * 1000 * speed);
    const i = pitchStepAt(steps, tl);
    while (last < i) {
      last++;
      const prev = steps[last - 1];
      if (prev && act && ['chance', 'goal', 'yel', 'red', 'sub', 'inj', 'pen'].includes(prev.kind)) settle(prev);
      onStart(steps[last], last);
      if (ended) break;
    }
    const st = steps[i], p = st.d ? Math.min(1, (tl - st.at) / st.d) : 1;
    updateBoard(i, st, p);
    moveTeams(dt);
    ballAt(st, p);
    draw(st, p);
    if (!ended || tl < TL.total) raf = requestAnimationFrame(frame);
  }
  /** Depois do lance: gol → saída do meio; fora → tiro de meta; defesa → bola com o goleiro; escanteio → bandeira. */
  function settle(prev) {
    const p = prev.play;
    if (p?.k === 'goal') { ball.x = 52.5; ball.y = 34; holder = midOf(p.s === 'h' ? 'a' : 'h'); for (const id of mk.keys()) { const b = baseOf(id); const m = mk.get(id); if (!m.out) { m.tx = b.x; m.ty = b.y; } } }
    else if (p?.k === 'chance') holder = p.res === 'defesa' && p.gk ? p.gk : p.corner ? p.id : gkOf(p.s === 'h' ? 'a' : 'h');
    act = null;
  }
  function moveTeams(dt) {
    const k = 1 - Math.exp(-dt * 3.5 * Math.min(speed, 4));
    // o bloco acompanha a bola (avança e recua), mantendo o desenho da formação
    const bx = (ball.x - 52.5) * 0.32, by = (ball.y - 34) * 0.12;
    for (const [id, m] of mk) {
      if (!m.out && !(act && (id === act.p?.id || id === act.gk || id === act.p?.ast))) {
        const b = baseOf(id);
        const gk = m.pos === 'GOL';
        m.tx = gk ? b.x + bx * 0.08 : b.x + bx;
        m.ty = gk ? 34 + (ball.y - 34) * 0.08 : b.y + by;
      }
      m.x += (m.tx - m.x) * k; m.y += (m.ty - m.y) * k;
      if (m.out && (m.y < -3 || m.y > 71)) mk.delete(id); // expulso ou substituído já saiu pela lateral
    }
  }
  function ballAt(st, p) {
    const hold = (id) => { const o = pos(id); ball.x += (o.x + 0.8 - ball.x) * 0.35; ball.y += (o.y + 0.5 - ball.y) * 0.35; ball.z = 0; };
    if (act && (act.kind === 'chance' || act.kind === 'goal')) {
      const { p: pl, target } = act;
      const sp = pos(pl.id);
      if (p < 0.3) return hold(pl.ast ?? pl.id);
      if (p < 0.5) { if (pl.ast) { const f = (p - 0.3) / 0.2, a = pos(pl.ast); ball.x = a.x + (sp.x - a.x) * f; ball.y = a.y + (sp.y - a.y) * f; ball.z = Math.sin(Math.PI * f) * 1.5; } else hold(pl.id); return; }
      if (p < 0.72) { const f = (p - 0.5) / 0.22; act.kick ??= { ...sp }; ball.x = act.kick.x + (target.x - act.kick.x) * f; ball.y = act.kick.y + (target.y - act.kick.y) * f; ball.z = Math.sin(Math.PI * f) * (pl.res === 'fora' ? 3 : 1.6); return; }
      ball.z = 0;
      if (pl.k === 'goal') { ball.x = target.x; ball.y = target.y; return; }
      if (pl.corner) { const f = (p - 0.72) / 0.28; const cy = target.y < 34 ? 0.6 : 67.4, cx = goalX(pl.s) === L ? L - 0.6 : 0.6; ball.x = target.x + (cx - target.x) * f; ball.y = target.y + (cy - target.y) * f; return; }
      if (pl.res === 'defesa' && act.gk) return hold(act.gk);
      return;
    }
    if (act?.kind === 'pen') {
      const pl = act.p, f = Math.max(0, (p - 0.35) / 0.4);
      const tx = L - (pl.goal ? -0.8 : 0.8), ty = 34 + (pl.goal ? 2.6 : 0.4);
      ball.x = L - 11 + (tx - (L - 11)) * Math.min(1, f); ball.y = 34 + (ty - 34) * Math.min(1, f); ball.z = 0;
      return;
    }
    if (st.kind === 'half' || st.kind === 'shootout' || st.kind === 'end') { ball.x += (52.5 - ball.x) * 0.1; ball.y += (34 - ball.y) * 0.1; return; }
    if (holder && mk.has(holder)) hold(holder);
  }
  function draw(st, p) {
    const g = ctx;
    g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, W, H);
    if (fieldImg) g.drawImage(fieldImg, 0, 0, W, H);
    if (act && (act.kind === 'chance' || act.kind === 'goal') && p >= 0.5 && p < 0.72 && act.kick) {
      g.save(); g.setLineDash([4, 5]); g.strokeStyle = 'rgba(255,255,255,.55)'; g.lineWidth = 1.5;
      g.beginPath(); g.moveTo(act.kick.x * s, act.kick.y * s); g.lineTo(act.target.x * s, act.target.y * s); g.stroke(); g.restore();
    }
    if (flash > 0 && act?.kind === 'goal') { const gx = goalX(act.side); g.fillStyle = `rgba(255,255,255,${flash * 0.35})`; g.fillRect((gx === L ? L : -2) * s, (34 - 3.66) * s, 2 * s, 7.32 * s); flash = Math.max(0, flash - 0.03); }
    const r = Math.max(7, 1.25 * s);
    for (const [id, m] of mk) {
      if (m.x < -4 || m.x > L + 4 || m.y < -4 || m.y > 72) continue;
      g.fillStyle = 'rgba(0,0,0,.3)'; g.beginPath(); g.ellipse(m.x * s + 2, m.y * s + 2.5, r, r * 0.7, 0, 0, Math.PI * 2); g.fill();
      g.fillStyle = m.pos === 'GOL' ? '#f2c94c' : colorOf(m.side); g.beginPath(); g.arc(m.x * s, m.y * s, r, 0, Math.PI * 2); g.fill();
      g.lineWidth = id === holder ? 3 : 1.4; g.strokeStyle = id === holder ? '#fff' : 'rgba(0,0,0,.45)'; g.stroke();
      g.fillStyle = '#0b0d10'; g.font = `800 ${Math.round(r * 1.05)}px "Barlow Condensed", sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(String(m.n), m.x * s, m.y * s + 1);
      const shooting = act && (act.kind === 'chance' || act.kind === 'goal' || act.kind === 'pen') && id === act.p?.id;
      if (id === holder || shooting) { g.font = `700 ${Math.round(r * 0.9)}px Barlow, sans-serif`; g.fillStyle = '#fff'; g.fillText(surname(name(id)), m.x * s, m.y * s - r - 8); }
      if (act && (act.kind === 'yel' || act.kind === 'red') && id === act.id) { g.fillStyle = act.kind === 'yel' ? '#f2c94c' : '#e5484d'; g.fillRect(m.x * s + r * 0.6, m.y * s - r * 2.4, r * 0.8, r * 1.1); }
    }
    const bs = Math.max(3.5, 0.55 * s), lift = ball.z * s * 0.4;
    g.fillStyle = 'rgba(0,0,0,.4)'; g.beginPath(); g.ellipse(ball.x * s, ball.y * s, bs, bs * 0.6, 0, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#ffffff'; g.beginPath(); g.arc(ball.x * s, ball.y * s - lift, bs, 0, Math.PI * 2); g.fill();
    g.strokeStyle = 'rgba(0,0,0,.6)'; g.lineWidth = 1; g.stroke();
  }

  // ------------------------------------------------------------------ controles
  function togglePause() { paused = !paused; pauseBtn.textContent = paused ? 'Continuar' : 'Pausar'; pauseBtn.setAttribute('aria-pressed', String(paused)); }
  function setSpeed(v) { speed = v; for (const b of speedBtns) b.classList.toggle('on', Number(b.dataset.speed) === v); }
  function toggleHighlights() {
    highlights = !highlights; hlBtn.classList.toggle('on', highlights); hlBtn.setAttribute('aria-pressed', String(highlights));
    const cur = steps[Math.max(0, last)];
    TL = buildPitchTimeline(match, { highlights }); steps = TL.steps;
    // continua na etapa seguinte à que já começou: o mesmo lance (mesmo objeto do motor) ou o mesmo minuto
    const same = cur ? steps.findIndex((x) => (cur.play ? x.play === cur.play : x.kind === cur.kind && x.m === cur.m)) : -1;
    const j = Math.min(steps.length - 1, same >= 0 ? same + 1 : Math.max(0, steps.findIndex((x) => x.m > (cur?.m ?? 0))));
    tl = steps[j].at; last = j - 1; act = null;
  }
  function toEnd() {
    silent = true; tl = TL.total; frame(performance.now()); silent = false;
    feed.replaceChildren(el('li', { class: 'def' }, el('small', {}, 'Fim'), el('span', {}, 'Partida simulada até o fim: o placar e os números estão completos.')));
  }
  function toggleStats() {
    const open = statsBox.hidden; statsBox.hidden = !open; statsBtn.classList.toggle('on', open); statsBtn.setAttribute('aria-pressed', String(open));
    if (!open) return;
    const st = pitchStats(steps, Math.max(0, last));
    const row = (label, k) => el('tr', {}, el('td', {}, el('b', {}, st[k][0])), el('th', { scope: 'row' }, label), el('td', {}, el('b', {}, st[k][1])));
    statsBox.replaceChildren(el('div', { class: 'pt-stats' }, el('h4', {}, `${match.home.name} × ${match.away.name}`),
      el('table', {}, row('Gols', 'goals'), row('Finalizações', 'shots'), row('No alvo', 'on_target'), row('Defesas', 'saves'), row('Escanteios', 'corners'), row('Amarelos', 'yellow'), row('Vermelhos', 'red')),
      el('p', { class: 'muted small' }, 'Finalizações, defesas e escanteios vêm da camada de chances do motor (estimativa do modelo, não dado oficial).')),
    el('button', { class: 'ar-btn', onclick: toggleStats }, 'Fechar'));
  }
  function ending() {
    ended = true; act = null;
    if (silent) for (const [id, m] of mk) { if (m.out) mk.delete(id); else { m.x = m.tx; m.y = m.ty; } }
    live.replaceChildren('Final'); live.classList.add('final');
    const pens = match.penalties ? ` (pênaltis ${match.penalties.home} × ${match.penalties.away})` : '';
    banner.replaceChildren(el('small', {}, 'Fim de jogo'), el('b', {}, `${match.home.name} ${match.score.home} × ${match.score.away} ${match.away.name}${pens}`));
    banner.classList.add('on', 'final');
    if (!silent) mixer.play('apito', 'sfx', whistle, 600);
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
    cancelAnimationFrame(raf); for (const id of timers) clearTimeout(id); clearTimeout(stripTimer);
    document.removeEventListener('keydown', onKey); removeEventListener('resize', onResize);
    if (document.fullscreenElement === root) document.exitFullscreen?.().catch(() => {});
    root.remove(); finish?.();
  }
  document.addEventListener('keydown', onKey); addEventListener('resize', onResize);
  setSpeed(speed); layout();
  raf = requestAnimationFrame(frame);
  return close;
}
