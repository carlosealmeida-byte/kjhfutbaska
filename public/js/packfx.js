// Abertura de pacotes: a cena (Fase 5).
//
// Desempenho: toda a luz (fundo, feixes girando, ondas de choque, faíscas, flash) é desenhada
// num único canvas, em resolução limitada e com sprites pré-renderizados. O DOM só move o
// pacote e a carta com transform/opacity. Nada de filter/blend em áreas grandes animadas.
//
// Sequência (cada etapa escala com o nível 1–5 da melhor carta):
//   pacote flutuando → carga (luz e faíscas sugadas para o pacote, na cor da carta a partir do
//   nível 2) → rasgo (flash e estouro) → pistas em texto (posição, nação, time; só nível 4–5)
//   → carta de costas vindo girando → suspense com batida → virada com impacto (onda de
//   choque, tremor, explosão de faíscas, feixes abrindo) → overall, raridade e nome →
//   grade com todas as cartas virando uma a uma.
// Sem "walkout" de jogador (pedido do usuário). Desenho, luzes e sons próprios.

import { renderCard } from './card.js';
import { prefs, setPrefs, reducedMotion, qualityFactor } from './prefs.js';
import { mixer } from './audio.js';

/**
 * Nível do efeito (1–5): o maior entre a intensidade do perfil da raridade/tier e o overall
 * (86+ → 3, 90+ → 4). Assim um ouro 91 do futebol também ganha explosão.
 */
export function effectLevel(card, profile) {
  const byOvr = card.overall >= 90 ? 4 : card.overall >= 86 ? 3 : 1;
  return Math.max(1, Math.min(5, Math.max(profile?.intensity ?? 1, byOvr)));
}

/** Tempos (ms) de cada etapa por nível. */
export function timingFor(lvl) {
  return {
    charge: [0, 700, 900, 1300, 1700, 2200][lvl],
    rip: 520,
    clue: [0, 0, 0, 0, 650, 750][lvl],
    spin: [0, 560, 640, 760, 880, 980][lvl],
    hold: [0, 0, 200, 650, 950, 1300][lvl],
    flip: [0, 420, 460, 560, 680, 820][lvl],
  };
}

const NEUTRAL = '#cfd9ea';
const CONFETTI = [[255, 90, 120], [255, 210, 80], [80, 220, 160], [90, 160, 255], [200, 120, 255], [255, 255, 255]];
const reduced = () => reducedMotion();
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

/** Normaliza qualquer cor CSS para [r,g,b]. */
let colorCtx = null;
function rgb(color) {
  colorCtx ??= document.createElement('canvas').getContext('2d');
  colorCtx.fillStyle = '#000';
  colorCtx.fillStyle = color || '#fff';
  const s = colorCtx.fillStyle;
  if (s.startsWith('#')) return [1, 3, 5].map((i) => parseInt(s.slice(i, i + 2), 16));
  const m = s.match(/[\d.]+/g) ?? [255, 255, 255];
  return m.slice(0, 3).map(Number);
}
/** Versão saturada e clara da cor (para a luz não ficar acinzentada). */
function vivid(c) {
  const [r, g, b] = c.map((v) => v / 255);
  const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
  let hh = 0;
  if (d) hh = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  hh = (hh * 60 + 360) % 360;
  if (d < 0.08) return c; // cinza/branco continua neutro
  const S = 0.9, L = 0.62, C = (1 - Math.abs(2 * L - 1)) * S, X = C * (1 - Math.abs(((hh / 60) % 2) - 1)), m = L - C / 2;
  const [r1, g1, b1] = hh < 60 ? [C, X, 0] : hh < 120 ? [X, C, 0] : hh < 180 ? [0, C, X] : hh < 240 ? [0, X, C] : hh < 300 ? [X, 0, C] : [C, 0, X];
  return [r1, g1, b1].map((v) => Math.round((v + m) * 255));
}
const mix = (a, b, t) => a.map((v, i) => Math.round(v + (b[i] - v) * t));
const css = (c, a = 1) => `rgba(${c[0]},${c[1]},${c[2]},${a})`;

// ================================================================== luz e partículas (canvas)
export class StageFX {
  constructor(canvas) {
    this.c = canvas;
    this.x = canvas.getContext('2d', { alpha: false });
    this.p = [];
    this.rings = [];
    this.sprites = new Map();
    // valores atuais e alvos (interpolados a cada quadro)
    this.v = { glow: 0.25, rays: 0.18, speed: 0.05, flash: 0, implode: 0, ambient: 6, floor: 0 };
    this.mat = 'dot';           // matéria da carta: muda poeira, explosão e luz (ver material())
    this.matCol = null;
    this.bolts = [];
    this.t = { ...this.v };
    this.col = rgb(NEUTRAL); this.colT = this.col;
    this.angle = 0;
    this.center = [0.5, 0.45];
    this.tick = this.tick.bind(this);
    this.resize();
  }
  resize() {
    // resolução limitada: luz é suave e não precisa de 4K. A qualidade (this.q) cai sozinha
    // se o computador não aguentar 60 quadros (ver tick), então PC fraco não engasga.
    const w = innerWidth, h = innerHeight;
    this.q ??= 0.8 * Math.max(0.55, qualityFactor()); // qualidade gráfica escolhida (prefs.js)
    const scale = Math.min(1, devicePixelRatio || 1, 1600 / w) * this.q;
    this.w = w; this.h = h;
    this.c.width = Math.round(w * scale); this.c.height = Math.round(h * scale);
    this.x.setTransform(scale, 0, 0, scale, 0, 0);
  }
  /** Alvos: glow, rays, speed, implode, ambient; color muda a cor da luz. */
  set(o) {
    const { color, ...rest } = o;
    Object.assign(this.t, rest);
    if (color) this.colT = vivid(rgb(color));
  }
  flash(a) { this.v.flash = Math.max(this.v.flash, a); }
  /** Matéria da carta (forma das partículas do perfil): ember, star, bubble, bolt, confetti, pixel, flake… */
  material(shape, color) { this.mat = shape || 'dot'; this.matCol = color ? rgb(color) : null; }
  ring(x, y, color, { speed = 900, width = 26, life = 0.9, delay = 0 } = {}) { this.rings.push({ x, y, c: rgb(color), speed, width, life, age: -delay }); }
  add(o) { if (this.p.length < 900) this.p.push({ life: 0, drag: 0, g: 0, ...o }); }
  burst(x, y, color, n, power = 1) {
    const c = rgb(color);
    n = Math.round(n * (0.5 + this.q * 0.6) * qualityFactor()); // menos faíscas quando a qualidade cai (ou na escolhida)
    const m = this.mat, mc = this.matCol ?? c;
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, sp = (160 + Math.random() * 640) * power;
      // parte das partículas vira a matéria da carta; o resto continua faísca/luz
      if (i % 3 === 0 && m !== 'dot' && m !== 'spark' && m !== 'dust') { this.matter(x, y, a, sp, mc); continue; }
      const spark = Math.random() < 0.6;
      this.add({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 40, drag: spark ? 2.2 : 3.2, g: spark ? 160 : 20,
        size: spark ? 2 + Math.random() * 3 : 5 + Math.random() * 12, ttl: 0.6 + Math.random() * (spark ? 1.0 : 1.4), c: Math.random() < 0.3 ? [255, 255, 255] : c, spark });
    }
  }
  /** Uma partícula com a forma da matéria. */
  matter(x, y, a, sp, c) {
    const R = Math.random;
    switch (this.mat) {
      case 'ember': // bomba de lava: sobe em leque e cai, esfriando de amarelo para vermelho escuro
        return this.add({ x, y, vx: Math.cos(a) * sp * 0.5, vy: -Math.abs(Math.sin(a)) * sp * 1.1 - 200, drag: 0.6, g: 900, size: 4 + R() * 7, ttl: 1.4 + R() * 1.2, c, shape: 'lava' });
      case 'bubble':
        return this.add({ x, y, vx: Math.cos(a) * sp * 0.6, vy: Math.sin(a) * sp * 0.6, drag: 2.6, g: -60, size: 6 + R() * 14, ttl: 1.6 + R() * 1.4, c, shape: 'ring' });
      case 'confetti':
        return this.add({ x, y, vx: Math.cos(a) * sp * 0.9, vy: Math.sin(a) * sp * 0.9 - 260, drag: 2.4, g: 420, size: 5 + R() * 5, ttl: 2 + R() * 1.5, c: CONFETTI[Math.floor(R() * CONFETTI.length)], shape: 'rect', spin: (R() - 0.5) * 16, rot: R() * 6 });
      case 'pixel':
        return this.add({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, drag: 3, g: 0, size: 4 + Math.floor(R() * 3) * 3, ttl: 0.8 + R(), c, shape: 'sq', step: true });
      case 'flake':
        return this.add({ x, y, vx: Math.cos(a) * sp * 0.7, vy: Math.sin(a) * sp * 0.7, drag: 2.8, g: 40, size: 5 + R() * 7, ttl: 1.6 + R() * 1.4, c, shape: 'flake', spin: (R() - 0.5) * 4, rot: R() * 6 });
      case 'star':
        return this.add({ x, y, vx: Math.cos(a) * sp * 0.8, vy: Math.sin(a) * sp * 0.8, drag: 3, g: 0, size: 6 + R() * 10, ttl: 0.9 + R() * 1.1, c, shape: 'glint', spin: (R() - 0.5) * 3, rot: 0 });
      case 'bolt':
        return this.add({ x, y, vx: Math.cos(a) * sp * 1.2, vy: Math.sin(a) * sp * 1.2, drag: 2, g: 0, size: 2 + R() * 2, ttl: 0.4 + R() * 0.5, c, spark: true });
      default:
        return this.add({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, drag: 3, g: 60, size: 3 + R() * 6, ttl: 1 + R(), c });
    }
  }
  /** Erupção (magma): coluna de bombas de lava saindo de (x, y), mais o chão em brasa. */
  erupt(x, y, color, n) {
    const c = rgb(color);
    n = Math.round(n * (0.5 + this.q * 0.6) * qualityFactor());
    for (let i = 0; i < n; i++) {
      const spread = (Math.random() - 0.5) * 1.1, sp = 700 + Math.random() * 700;
      this.add({ x: x + (Math.random() - 0.5) * 30, y, vx: Math.sin(spread) * sp * 0.75, vy: -Math.cos(spread) * sp, drag: 0.5, g: 1100, size: 3 + Math.random() * 8, ttl: 1.6 + Math.random() * 1.2, c, shape: 'lava' });
    }
  }
  /** Raios (tempestade/gama): descargas do alto da tela até (x, y). */
  strike(x, y, color, n = 3) {
    for (let i = 0; i < n; i++) {
      const pts = [];
      let px = x + (Math.random() - 0.5) * this.w * 0.6, py = -20;
      const steps = 12;
      for (let k = 0; k <= steps; k++) {
        const t = k / steps;
        pts.push([px + (x - px) * t + (k && k < steps ? (Math.random() - 0.5) * 70 : 0), py + (y - py) * t]);
      }
      this.bolts.push({ pts, c: rgb(color), age: -i * 0.07, life: 0.45 });
    }
  }
  start() { if (!this.raf) { this.last = performance.now(); this.raf = requestAnimationFrame(this.tick); } }
  stop() { cancelAnimationFrame(this.raf); this.raf = 0; }

  sprite(kind, c) {
    const key = `${kind}${c.join(',')}`;
    let s = this.sprites.get(key);
    if (s) return s;
    s = document.createElement('canvas');
    const g = s.getContext('2d');
    if (kind === 'dot') {
      s.width = s.height = 64;
      const r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
      r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(0.2, css(c, 0.95)); r.addColorStop(0.5, css(c, 0.3)); r.addColorStop(1, css(c, 0));
      g.fillStyle = r; g.fillRect(0, 0, 64, 64);
    } else { // feixe: faixa vertical que some nas bordas e na ponta
      s.width = 128; s.height = 1024;
      const hz = g.createLinearGradient(0, 0, 128, 0);
      hz.addColorStop(0, css(c, 0)); hz.addColorStop(0.35, css(c, 0.55)); hz.addColorStop(0.5, css(mix(c, [255, 255, 255], 0.3), 1)); hz.addColorStop(0.65, css(c, 0.55)); hz.addColorStop(1, css(c, 0));
      g.fillStyle = hz; g.fillRect(0, 0, 128, 1024);
      g.globalCompositeOperation = 'destination-in';
      const vt = g.createLinearGradient(0, 0, 0, 1024);
      vt.addColorStop(0, 'rgba(0,0,0,1)'); vt.addColorStop(0.35, 'rgba(0,0,0,.45)'); vt.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = vt; g.fillRect(0, 0, 128, 1024);
    }
    if (this.sprites.size > 40) this.sprites.clear();
    this.sprites.set(key, s);
    return s;
  }

  /** Poeira de fundo na forma da matéria. */
  ambientOne(w, h, ct) {
    const d = Math.random(), R = Math.random, mc = this.matCol ?? ct;
    switch (this.mat) {
      case 'ember': return this.add({ x: R() * w, y: h + 8, vx: (R() - 0.5) * 30, vy: -(60 + 120 * d), size: 1.5 + d * 3.5, ttl: 3 + R() * 2.5, c: mc, depth: d, flicker: R() * 6, spark: true });
      case 'bubble': return this.add({ x: R() * w, y: h + 20, vx: (R() - 0.5) * 10, vy: -(30 + 50 * d), size: 4 + d * 12, ttl: 6 + R() * 3, c: mc, depth: d, shape: 'ring', sway: R() * 6 });
      case 'flake': return this.add({ x: R() * w, y: -20, vx: (R() - 0.5) * 20, vy: 25 + 45 * d, size: 3 + d * 6, ttl: 9 + R() * 4, c: [235, 245, 255], depth: d, shape: 'flake', spin: (R() - 0.5), rot: R() * 6, sway: R() * 6 });
      case 'confetti': return this.add({ x: R() * w, y: -20, vx: (R() - 0.5) * 30, vy: 50 + 60 * d, size: 3 + d * 4, ttl: 9 + R() * 3, c: CONFETTI[Math.floor(R() * CONFETTI.length)], depth: d, shape: 'rect', spin: (R() - 0.5) * 6, rot: R() * 6, sway: R() * 6 });
      case 'star': return this.add({ x: R() * w, y: R() * h, vx: 0, vy: 0, size: 3 + d * 8, ttl: 1.2 + R() * 2, c: [255, 255, 255], depth: 0.6 + d * 0.4, shape: 'glint', rot: 0, spin: 0.4 });
      case 'pixel': return this.add({ x: Math.round(R() * w / 8) * 8, y: h + 8, vx: 0, vy: -(30 + 60 * d), size: 3 + Math.floor(d * 3) * 3, ttl: 5 + R() * 3, c: mc, depth: d, shape: 'sq', step: true });
      default: return this.add({ x: R() * w, y: h + 8, vx: (R() - 0.5) * 12, vy: -(18 + 40 * d), size: 2 + d * 6, ttl: 5 + R() * 3, c: ct, depth: d, flicker: R() * 6 });
    }
  }

  tick(now) {
    const raw = now - this.last;
    const dt = Math.min(0.05, raw / 1000);
    this.last = now;
    // qualidade adaptativa: média móvel do tempo de quadro; acima de ~22 ms baixa a resolução da luz
    this.avg = (this.avg ?? 16.7) * 0.92 + raw * 0.08;
    this.frames = (this.frames ?? 0) + 1;
    if (this.frames > 40 && this.avg > 22 && this.q > 0.45) { this.q = Math.max(0.45, this.q - 0.15); this.frames = 0; this.resize(); }
    const v = this.v, t = this.t, x = this.x, w = this.w, h = this.h;
    const ease = 1 - Math.exp(-dt * 5);
    for (const k of ['glow', 'rays', 'speed', 'implode', 'ambient', 'floor']) v[k] += (t[k] - v[k]) * ease;
    // gradientes usam a cor interpolada (suave); sprites usam a cor-alvo (criados uma vez por cor)
    this.col = mix(this.col, this.colT, 1 - Math.exp(-dt * 4));
    v.flash *= Math.exp(-dt * 5.5);
    const c = this.col, ct = this.colT;
    const cx = w * this.center[0], cy = h * this.center[1];

    // fundo: escuro com brilho da cor no centro
    x.globalCompositeOperation = 'source-over';
    x.globalAlpha = 1;
    x.fillStyle = '#04060a';
    x.fillRect(0, 0, w, h);
    const R = Math.hypot(w, h) * 0.6;
    const bg = x.createRadialGradient(cx, cy, 0, cx, cy, R);
    bg.addColorStop(0, css(mix(c, [8, 10, 16], 0.25), clamp(v.glow, 0, 1) * 0.8));
    bg.addColorStop(0.35, css(mix(c, [6, 8, 12], 0.7), clamp(v.glow, 0, 1) * 0.35));
    bg.addColorStop(1, 'rgba(4,6,10,0)');
    x.fillStyle = bg;
    x.fillRect(0, 0, w, h);

    x.globalCompositeOperation = 'lighter';
    // feixes de luz girando a partir do centro
    this.angle += v.speed * dt;
    if (v.rays > 0.01) {
      const ray = this.sprite('ray', ct), len = R * 1.15, n = 10;
      for (let i = 0; i < n; i++) {
        const wob = 0.55 + 0.45 * Math.sin(now / 900 + i * 1.7);
        x.globalAlpha = clamp(v.rays * wob * (i % 3 ? 0.55 : 1), 0, 1);
        x.save(); x.translate(cx, cy); x.rotate(this.angle * (i % 2 ? 1 : -0.6) + (i / n) * Math.PI * 2);
        const bw = 60 + (i % 4) * 34 + v.rays * 50;
        x.drawImage(ray, -bw / 2, 0, bw, len);
        x.restore();
      }
    }
    // ondas de choque
    this.rings = this.rings.filter((r) => (r.age += dt) < r.life);
    for (const r of this.rings) {
      if (r.age < 0) continue;
      const k = r.age / r.life, rad = r.speed * r.age * (1 - k * 0.35);
      x.globalAlpha = (1 - k) * (1 - k);
      x.strokeStyle = css(mix(r.c, [255, 255, 255], 0.35));
      x.lineWidth = r.width * (1 - k) + 2;
      x.beginPath(); x.arc(r.x, r.y, rad, 0, Math.PI * 2); x.stroke();
    }
    // poeira de luz subindo e implosão (faíscas sugadas para o centro na carga)
    this.carry = (this.carry ?? 0) + v.ambient * dt;
    while (this.carry >= 1) {
      this.carry--;
      this.ambientOne(w, h, ct);
    }
    this.icarry = (this.icarry ?? 0) + v.implode * 90 * dt;
    while (this.icarry >= 1) {
      this.icarry--;
      const a = Math.random() * Math.PI * 2, rr = Math.max(w, h) * (0.35 + Math.random() * 0.3);
      const sp = 420 + Math.random() * 380;
      this.add({ x: cx + Math.cos(a) * rr, y: cy + Math.sin(a) * rr, vx: -Math.cos(a) * sp, vy: -Math.sin(a) * sp, size: 2 + Math.random() * 3, ttl: (rr / sp) * 0.95, c: ct, spark: true });
    }
    this.p = this.p.filter((q) => (q.life += dt) < q.ttl);
    for (const q of this.p) {
      const kk = Math.exp(-q.drag * dt);
      q.vx *= kk; q.vy = q.vy * kk + q.g * dt;
      q.x += q.vx * dt; q.y += q.vy * dt;
      const tt = q.life / q.ttl;
      let a = tt < 0.12 ? tt / 0.12 : 1 - (tt - 0.12) / 0.88;
      if (q.flicker != null) a *= (0.5 + 0.5 * Math.sin(now / 280 + q.flicker * 9)) * (0.25 + q.depth * 0.45);
      x.globalAlpha = clamp(a, 0, 1);
      if (q.sway != null) q.x += Math.sin(now / 700 + q.sway) * 12 * dt;
      if (q.spin) q.rot += q.spin * dt;
      if (q.shape === 'lava') {
        // esfria com o tempo: branco-amarelo → laranja → vermelho escuro; rastro na direção do movimento
        const heat = 1 - tt;
        const col = heat > 0.6 ? mix([255, 170, 60], [255, 241, 192], (heat - 0.6) / 0.4) : mix([120, 20, 0], [255, 120, 20], heat / 0.6);
        const spr = this.sprite('dot', col);
        const ang = Math.atan2(q.vy, q.vx), len = Math.min(60, Math.hypot(q.vx, q.vy) * 0.06) + q.size * 2;
        x.save(); x.translate(q.x, q.y); x.rotate(ang);
        x.drawImage(spr, -len * 1.4, -q.size, len * 1.6, q.size * 2);
        x.restore();
        x.drawImage(spr, q.x - q.size * 1.8, q.y - q.size * 1.8, q.size * 3.6, q.size * 3.6);
      } else if (q.shape === 'ring') {
        x.strokeStyle = css(mix(q.c, [255, 255, 255], 0.6), 0.85); x.lineWidth = 1.5;
        x.beginPath(); x.arc(q.x, q.y, q.size, 0, Math.PI * 2); x.stroke();
        x.fillStyle = 'rgba(255,255,255,.9)'; x.beginPath(); x.arc(q.x - q.size * 0.35, q.y - q.size * 0.35, q.size * 0.18, 0, Math.PI * 2); x.fill();
      } else if (q.shape === 'rect') {
        x.save(); x.translate(q.x, q.y); x.rotate(q.rot); x.scale(1, Math.cos(q.rot * 2.3));
        x.fillStyle = css(q.c); x.fillRect(-q.size, -q.size * 0.45, q.size * 2, q.size * 0.9); x.restore();
      } else if (q.shape === 'sq') {
        x.fillStyle = css(mix(q.c, [255, 255, 255], 0.2));
        x.fillRect(Math.round(q.x / 4) * 4, Math.round(q.y / 4) * 4, q.size, q.size);
      } else if (q.shape === 'flake' || q.shape === 'glint') {
        const spr = this.sprite('dot', q.c), arms = q.shape === 'flake' ? 3 : 2, L = q.size * (q.shape === 'glint' ? 2.4 * Math.sin(Math.PI * tt) : 1.6);
        x.save(); x.translate(q.x, q.y); x.rotate(q.rot);
        for (let k = 0; k < arms; k++) { x.rotate(Math.PI / arms); x.drawImage(spr, -L, -L * 0.09, L * 2, L * 0.18); }
        x.restore();
      } else {
        const spr = this.sprite('dot', q.c);
        if (q.spark) {
          const ang = Math.atan2(q.vy, q.vx), len = Math.min(34, Math.hypot(q.vx, q.vy) * 0.05) + q.size * 2;
          x.save(); x.translate(q.x, q.y); x.rotate(ang);
          x.drawImage(spr, -len, -q.size, len * 2, q.size * 2);
          x.restore();
        } else x.drawImage(spr, q.x - q.size * 1.6, q.y - q.size * 1.6, q.size * 3.2, q.size * 3.2);
      }
    }
    // raios
    this.bolts = this.bolts.filter((b) => (b.age += dt) < b.life);
    for (const b of this.bolts) {
      if (b.age < 0) continue;
      const k = b.age / b.life, flick = k < 0.15 || (k > 0.3 && k < 0.45) ? 1 : 0.35;
      x.globalAlpha = (1 - k) * flick;
      x.lineJoin = 'round';
      for (const [lw, col] of [[14, css(b.c, 0.35)], [5, css(mix(b.c, [255, 255, 255], 0.5))], [1.6, '#fff']]) {
        x.strokeStyle = col; x.lineWidth = lw; x.beginPath();
        b.pts.forEach(([px, py], i) => (i ? x.lineTo(px, py) : x.moveTo(px, py)));
        x.stroke();
      }
    }
    // chão em brasa (magma): luz subindo da base da tela
    if (v.floor > 0.01) {
      x.globalAlpha = clamp(v.floor, 0, 1);
      const fl = x.createLinearGradient(0, h, 0, h * 0.45);
      fl.addColorStop(0, 'rgba(255,170,60,.9)'); fl.addColorStop(0.25, 'rgba(255,80,0,.45)'); fl.addColorStop(1, 'rgba(120,20,0,0)');
      x.fillStyle = fl; x.fillRect(0, h * 0.45, w, h * 0.55);
    }
    // flash
    if (v.flash > 0.01) {
      x.globalAlpha = clamp(v.flash, 0, 1);
      const f = x.createRadialGradient(cx, cy, 0, cx, cy, R);
      f.addColorStop(0, 'rgba(255,255,255,1)'); f.addColorStop(0.3, css(mix(c, [255, 255, 255], 0.5), 0.8)); f.addColorStop(1, css(c, 0));
      x.fillStyle = f; x.fillRect(0, 0, w, h);
    }
    x.globalCompositeOperation = 'source-over';
    x.globalAlpha = 1;
    this.raf = requestAnimationFrame(this.tick);
  }
}

// ================================================================== som (WebAudio, gerado)
export class Sfx {
  // Fase 3: toca pelo canal de efeitos do mixer (volume, mudo e limite de 3 sons em audio.js).
  // "Som: ligado/desligado" da abertura é o mudo geral das preferências.
  get on() { return !prefs().muted; }
  toggle() { setPrefs({ muted: !prefs().muted }); }
  get a() {
    if (!mixer.audible('sfx')) return null;
    const a = mixer.context;
    if (!a || !mixer.claim(600)) return null;
    this.ctx = a;
    if (!this.master) { this.master = a.createGain(); this.master.gain.value = 0.7; this.master.connect(mixer.bus.sfx); }
    return a;
  }
  noise(sec) {
    const a = this.ctx, b = a.createBuffer(1, Math.ceil(a.sampleRate * sec), a.sampleRate), d = b.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    const s = a.createBufferSource(); s.buffer = b; return s;
  }
  env(g, t, peak, attack, release) { g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(peak, t + attack); g.gain.exponentialRampToValueAtTime(0.0001, t + attack + release); }
  tone(type, f0, f1, t, peak, attack, release) {
    const a = this.ctx, o = a.createOscillator(), g = a.createGain();
    o.type = type; o.frequency.setValueAtTime(f0, t); if (f1) o.frequency.exponentialRampToValueAtTime(f1, t + attack + release);
    this.env(g, t, peak, attack, release);
    o.connect(g).connect(this.master); o.start(t); o.stop(t + attack + release + 0.05);
  }
  riser(sec, lvl) {
    const a = this.a; if (!a) return;
    const t = a.currentTime, n = this.noise(sec + 0.2), f = a.createBiquadFilter(), g = a.createGain();
    f.type = 'bandpass'; f.Q.value = 4; f.frequency.setValueAtTime(220, t); f.frequency.exponentialRampToValueAtTime(2600 + lvl * 900, t + sec);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.16 + lvl * 0.05, t + sec); g.gain.exponentialRampToValueAtTime(0.0001, t + sec + 0.12);
    n.connect(f).connect(g).connect(this.master); n.start(t); n.stop(t + sec + 0.2);
    this.tone('sawtooth', 48, 96 + lvl * 26, t, 0.05 + lvl * 0.02, sec * 0.9, 0.1);
  }
  rip() {
    const a = this.a; if (!a) return;
    const t = a.currentTime, n = this.noise(0.5), f = a.createBiquadFilter(), g = a.createGain();
    f.type = 'highpass'; f.frequency.setValueAtTime(5200, t); f.frequency.exponentialRampToValueAtTime(600, t + 0.35);
    this.env(g, t, 0.5, 0.008, 0.38);
    n.connect(f).connect(g).connect(this.master); n.start(t); n.stop(t + 0.5);
    this.tone('sine', 140, 45, t, 0.35, 0.005, 0.35);
  }
  whoosh(sec = 0.5) {
    const a = this.a; if (!a) return;
    const t = a.currentTime, n = this.noise(sec + 0.1), f = a.createBiquadFilter(), g = a.createGain();
    f.type = 'bandpass'; f.Q.value = 1.4; f.frequency.setValueAtTime(350, t); f.frequency.exponentialRampToValueAtTime(2000, t + sec * 0.6); f.frequency.exponentialRampToValueAtTime(450, t + sec);
    this.env(g, t, 0.24, sec * 0.5, sec * 0.5);
    n.connect(f).connect(g).connect(this.master); n.start(t); n.stop(t + sec + 0.1);
  }
  /** Batida grave (suspense e pistas). */
  thump(strength = 1) {
    const a = this.a; if (!a) return;
    this.tone('sine', 85, 38, a.currentTime, 0.45 * strength, 0.004, 0.32);
  }
  impact(lvl) {
    const a = this.a; if (!a) return;
    const t = a.currentTime;
    this.tone('sine', 100 + lvl * 6, 30, t, 0.6 + lvl * 0.07, 0.004, 0.7 + lvl * 0.15);
    const n = this.noise(0.5), f = a.createBiquadFilter(), ng = a.createGain();
    f.type = 'lowpass'; f.frequency.setValueAtTime(4200, t); f.frequency.exponentialRampToValueAtTime(180, t + 0.45);
    this.env(ng, t, 0.42, 0.003, 0.45);
    n.connect(f).connect(ng).connect(this.master); n.start(t); n.stop(t + 0.5);
    // carta muito boa: o acorde em arquivo (Kenney, CC0) por cima do impacto sintetizado
    if (lvl >= 4) mixer.play('revelacao', 'sfx', null, 600);
    if (lvl >= 3) {
      const base = [392, 523.25, 659.25, 783.99, 1046.5];
      base.slice(0, lvl).forEach((fr, i) => this.tone('triangle', fr * (lvl >= 5 ? 1.5 : 1), 0, t + 0.05 + i * 0.06, 0.05, 0.02, 1.3 + lvl * 0.25));
    }
  }
  tick(i) {
    const a = this.a; if (!a) return;
    this.tone('triangle', 820 + i * 45, 0, a.currentTime, 0.05, 0.004, 0.09);
  }
}

// ================================================================== cena
/** Costa da carta (desenho próprio Draft Rivals), na cor da raridade. */
export function cardBack(el, prof) {
  const b = el('div', { class: 'pk-back' }, el('div', { class: 'pk-back-in' }, duelMark('pk-back-mark'), el('small', {}, 'DRAFT RIVALS')));
  b.style.setProperty('--bc', prof.accentColor ?? '#fff');
  b.style.setProperty('--bc2', prof.primaryColor ?? '#333');
  return b;
}

/** Marca do Draft Rivals (proposta B aprovada em 17/12/2026: o par D R cortado por uma diagonal), em SVG. */
let markN = 0;
function duelMark(cls) {
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '4 16 94 68');
  svg.setAttribute('class', cls);
  svg.setAttribute('aria-hidden', 'true');
  const id = `pkcut${++markN}`;
  svg.innerHTML = `<defs><mask id="${id}"><rect width="100" height="100" fill="#fff"/><path d="M60 4 L40 96" stroke="#000" stroke-width="5"/></mask></defs><g fill="currentColor" fill-rule="evenodd" mask="url(#${id})"><path d="M8 20 H34 C46 20 52 28 52 40 V60 C52 72 46 80 34 80 H8 Z M22 33 H32 C36 33 38 35 38 40 V60 C38 65 36 67 32 67 H22 Z"/><path d="M56 20 H80 C89 20 94 26 94 35 V42 C94 49 90 53 85 55 L95 80 H80 L72 57 H70 V80 H56 Z M70 32 H78 C80 32 81 33 81 35 V43 C81 45 80 46 78 46 H70 Z"/></g>`;
  return svg;
}

/**
 * Pacote: arte própria em CSS. Cada pacote tem cor (hue) e padrão (motif) próprios no catálogo,
 * nome grande no meio, marca Duelo no topo e selo de "Grátis"/"Escolha" quando for o caso.
 */
/** Família da embalagem (Fase 2): a silhueta diz o tipo de pacote, não só a cor. */
export function packFamily(pack) {
  if (pack.series) return 'serie';
  if (pack.pick) return 'pasta';
  if (pack.min_level) return 'lacrado';
  if (pack.cards === 1) return 'caixa';
  return 'envelope';
}

export function packEl(el, pack, sport, size) {
  // Prompt Master: arte externa da embalagem (pasta local) quando existe. A imagem é a embalagem
  // inteira (nome da coleção incluído); preço, quantidade e selos ficam fora, na interface.
  // As duas metades continuam para o rasgo da abertura.
  if (pack.art_url) {
    const face = () => el('div', { class: 'pk-art pk-art-img' }, el('img', { src: pack.art_url, alt: '', draggable: 'false', decoding: 'async' }));
    return el('div', { class: `pk-pack has-art ${size} ${sport === 'football' ? 'fb' : 'bk'}`, 'data-family': packFamily(pack) },
      el('div', { class: 'pk-half top' }, face()), el('div', { class: 'pk-half bottom' }, face()), el('div', { class: 'pk-seam' }));
  }
  const ribbon = pack.price === 0 ? 'Grátis' : pack.pick ? 'Escolha' : null;
  const face = () => el('div', { class: 'pk-art' },
    el('div', { class: 'pk-motif' }), el('div', { class: 'pk-gloss' }),
    el('div', { class: 'pk-crimp top' }), el('div', { class: 'pk-crimp bottom' }),
    // sem "FUTEBOL"/"BASQUETE" na embalagem (Prompt Master §3): o esporte já está na tela
    el('div', { class: 'pk-brand' }, duelMark('pk-mark')),
    el('div', { class: `pk-name${Math.max(...String(pack.name).split(/\s+/).map((w) => w.length)) > 8 ? ' long' : ''}` }, pack.name),
    el('div', { class: 'pk-count' }, el('b', {}, `${pack.cards}`), el('small', {}, pack.pick ? 'OPÇÕES' : pack.cards === 1 ? 'CARTA' : 'CARTAS')),
    ribbon ? el('div', { class: 'pk-ribbon' }, ribbon) : null);
  return el('div', { class: `pk-pack ${size} ${sport === 'football' ? 'fb' : 'bk'}`, 'data-hue': pack.hue ?? 'gold', 'data-motif': pack.motif ?? 'plain', 'data-family': packFamily(pack) },
    el('div', { class: 'pk-half top' }, face()), el('div', { class: 'pk-half bottom' }, face()), el('div', { class: 'pk-seam' }));
}

/**
 * Toca a abertura. items = [{card, duplicate, user_card_id, sell_value}] já sorteados no servidor.
 * summary(stage, ctx) monta a grade final (venda e escolha ficam com quem chamou).
 * Retorna close().
 */
export function playOpening({ el, profiles, pack, sport, items, sfx, fast = false, summary, onClose, from = null }) {
  const levelOf = (c) => effectLevel(c, profiles.for(c.rarity));
  const order = items.map((it, i) => ({ ...it, i, lvl: levelOf(it.card) })).sort((a, b) => b.lvl - a.lvl || b.card.overall - a.card.overall);
  const best = order[0];
  const prof = profiles.for(best.card.rarity);
  const lvl = best.lvl;
  const rc = prof.accentColor ?? '#ffffff';
  const T = timingFor(lvl);

  const canvas = el('canvas', { class: 'pk-fx' });
  const pk = packEl(el, pack, sport, 'big');
  const packWrap = el('div', { class: 'pk-tilt' }, el('div', { class: 'pk-float' }, pk));
  // Prompt Master §10–11: a embalagem sai do lugar dela na loja e vai para o centro (transform só)
  const flipIn = el('div', { class: 'pk-flipin' }, packWrap);
  // ver todas as cartas a qualquer momento; clicar no palco pula só a etapa atual
  const skipBtn = el('button', { class: 'pk-btn pk-skip' }, items.length > 1 ? 'Ver todas as cartas' : 'Ver a carta');
  const soundBtn = el('button', { class: 'pk-btn pk-sound', title: 'Som' }, sfx.on ? 'Som: ligado' : 'Som: desligado');
  const hint = el('div', { class: 'pk-hint' }, 'Clique no pacote para abrir');
  const clue = el('div', { class: 'pk-clue' });
  const stage = el('div', { class: 'pk-stage', 'data-lvl': lvl, 'data-phase': 'present', tabindex: '-1' },
    canvas, el('div', { class: 'pk-vignette' }), flipIn, clue, hint, skipBtn, soundBtn);
  stage.style.setProperty('--rc', rc);
  stage.style.setProperty('--rc2', prof.primaryColor ?? rc);
  document.body.append(stage);
  const fx = new StageFX(canvas);
  if (from && !fast && !reduced()) {
    const to = pk.getBoundingClientRect(), box = flipIn.getBoundingClientRect();
    if (to.width && from.width) {
      const dx = from.left + from.width / 2 - (to.left + to.width / 2), dy = from.top + from.height / 2 - (to.top + to.height / 2);
      flipIn.style.transformOrigin = `${(to.left + to.width / 2 - box.left).toFixed(1)}px ${(to.top + to.height / 2 - box.top).toFixed(1)}px`;
      flipIn.style.transform = `translate(${dx.toFixed(1)}px, ${dy.toFixed(1)}px) scale(${(from.width / to.width).toFixed(3)})`;
      stage.classList.add('from-shop');
      flipIn.getBoundingClientRect(); // aplica a posição inicial antes da transição
      flipIn.style.transition = 'transform 460ms cubic-bezier(.22, 1, .36, 1)';
      flipIn.style.transform = '';
      flipIn.addEventListener('transitionend', () => { flipIn.style.transition = ''; }, { once: true });
    }
  }
  // A matéria da melhor carta (brasa, bolha, raio, confete…) só se revela a partir do nível 3:
  // abaixo disso a cena fica neutra para não entregar o resultado nem cansar.
  const mat = ['energy', 'lightning'].includes(prof.background) ? 'bolt' : prof.particles?.shape ?? 'dot';
  const matCol = prof.particles?.color ?? rc;
  const themed = lvl >= 3;
  stage.dataset.mat = themed ? mat : 'dot';
  fx.start();
  stage.focus();

  stage.addEventListener('pointermove', (e) => {
    stage.style.setProperty('--mx', (e.clientX / innerWidth - 0.5).toFixed(3));
    stage.style.setProperty('--my', (e.clientY / innerHeight - 0.5).toFixed(3));
  });

  let done = false, closed = false, advance = null;
  const timers = new Set();
  const later = (fn, ms) => { const id = setTimeout(() => { timers.delete(id); if (!closed) fn(); }, ms); timers.add(id); };
  const wait = (ms) => new Promise((r) => { const id = setTimeout(() => { timers.delete(id); r(); }, ms); timers.add(id); advance = () => { clearTimeout(id); timers.delete(id); r(); }; });
  const waitTap = () => new Promise((r) => { advance = r; });
  const onKey = (e) => {
    if (e.key === 'Escape') { e.preventDefault(); if (!done) toSummary(); else close(); }
    else if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); advance?.(); }
  };
  const onResize = () => fx.resize();
  const close = () => {
    if (closed) return;
    closed = true;
    for (const id of timers) clearTimeout(id);
    fx.stop(); stage.remove();
    document.removeEventListener('keydown', onKey); removeEventListener('resize', onResize);
    onClose?.();
  };
  addEventListener('resize', onResize);
  document.addEventListener('keydown', onKey);
  stage.addEventListener('click', (e) => { if (e.target.closest('button,a,.pk-cell')) return; advance?.(); });
  soundBtn.onclick = () => { sfx.toggle(); soundBtn.textContent = sfx.on ? 'Som: ligado' : 'Som: desligado'; };

  const center = (node) => { const r = node.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; };

  function toSummary() {
    if (done) return;
    done = true;
    advance = null;
    stage.dataset.phase = 'summary';
    for (const n of stage.querySelectorAll('.pk-flipin,.pk-tilt,.pk-reveal,.pk-hint,.pk-skip,.pk-clue,.pk-parade,.pk-parade-count')) n.remove();
    fx.center = [0.5, 0.45];
    fx.set({ glow: 0.3, rays: 0.12, speed: 0.04, implode: 0, ambient: 5, floor: Math.min(fx.t.floor, 0.18), color: rc });
    summary(stage, { order, close, fx, sfx, levelOf, later });
  }
  skipBtn.onclick = toSummary;

  (async () => {
    if (fast || reduced()) { toSummary(); return; }
    // carta da frente montada já na apresentação (fotos decodificadas antes da virada: sem engasgo)
    const size = Math.min(380, Math.round(innerHeight * 0.43));
    const front = renderCard(best.card, prof, { size });
    front.classList.add('pk-hero');
    for (const img of front.querySelectorAll('img')) img.decode?.().catch(() => {});

    // 1. apresentação
    fx.set({ glow: 0.28, rays: 0.22, speed: 0.06, ambient: 7 });
    await waitTap(); if (done) return;
    hint.classList.add('out');

    // 2. carga: a luz vai para a cor da carta (nível 2+), faíscas sugadas para o pacote
    stage.dataset.phase = 'charge';
    stage.style.setProperty('--charge', `${T.charge}ms`);
    const chargeColor = lvl >= 2 ? rc : NEUTRAL;
    fx.set({ color: chargeColor, glow: 0.35 + lvl * 0.1, rays: 0.3 + lvl * 0.12, speed: 0.25 + lvl * 0.25, implode: lvl >= 3 ? 0.4 + lvl * 0.25 : 0.15, ambient: 4 });
    if (themed) {
      fx.material(mat, matCol);
      // magma: a lava sobe pelo chão durante a carga
      if (mat === 'ember') fx.set({ floor: 0.25 + lvl * 0.08, ambient: 14 + lvl * 4 });
    }
    sfx.riser(T.charge / 1000, lvl);
    await wait(T.charge); if (done) return;

    // 3. rasgo
    stage.dataset.phase = 'rip';
    sfx.rip();
    const pr = pk.getBoundingClientRect();
    const px = pr.left + pr.width / 2, seamY = pr.top + pr.height * (pk.classList.contains('has-art') ? 0.07 : 0.34); // costura (com arte: selagem de cima)
    fx.set({ implode: 0, speed: 0.12 + lvl * 0.08, rays: 0.4 + lvl * 0.12 });
    fx.flash(0.35 + lvl * 0.08);
    fx.burst(px, seamY, chargeColor, 40 + lvl * 20, 0.8 + lvl * 0.1);
    fx.ring(px, seamY, chargeColor, { speed: 1100, width: 18, life: 0.7 });
    await wait(T.rip); if (done) return;
    flipIn.remove();

    // 4. pistas (nível 4–5): posição, nação, time
    if (T.clue) {
      const c = best.card;
      const clues = [
        ['POSIÇÃO', [c.position, ...(c.alt_positions ?? [])].filter(Boolean).slice(0, 2).join(' / ')],
        ['NAÇÃO', c.nation?.name],
        [sport === 'football' ? 'CLUBE' : 'TIME', c.team?.name],
      ].filter(([, val]) => val);
      stage.dataset.phase = 'clue';
      fx.set({ color: rc, glow: 0.5, rays: 0.55, speed: 0.15 });
      for (const [label, value] of clues) {
        clue.replaceChildren(el('small', {}, label), el('b', {}, value));
        clue.classList.remove('in'); void clue.offsetWidth; clue.classList.add('in');
        sfx.thump(0.8);
        fx.ring(innerWidth / 2, innerHeight * 0.45, rc, { speed: 1600, width: 14, life: 0.7 });
        await wait(T.clue); if (done) return;
      }
      clue.classList.remove('in');
    }

    // 5. carta de costas vindo girando
    const flip = el('div', { class: 'pk-flip' }, el('div', { class: 'pk-face back' }, cardBack(el, prof)),
      el('div', { class: 'pk-face front' }, front, el('div', { class: 'pk-sheen' })));
    flip.style.setProperty('--size', `${size}px`);
    stage.style.setProperty('--spin', `${T.spin}ms`);
    stage.style.setProperty('--flip', `${T.flip}ms`);
    const title = el('div', { class: 'pk-title' },
      el('span', { class: 'pkt-ovr' }, `${best.card.overall}`),
      el('span', { class: 'pkt-rarity' }, best.card.rarity?.name ?? ''),
      el('span', { class: 'pkt-name' }, best.card.player_name ?? best.card.player?.name ?? ''),
      best.duplicate ? el('span', { class: 'pkt-tag dup' }, 'Repetida') : el('span', { class: 'pkt-tag new' }, 'Nova'),
      best.wished ? el('span', { class: 'pkt-tag wish' }, '♥ Da sua lista de desejos') : null);
    // carta muito boa (nível 3+): holofotes girando atrás dela depois da virada
    const beams = lvl >= 3 ? el('div', { class: 'pk-beams', 'aria-hidden': 'true' }) : null;
    const reveal = el('div', { class: 'pk-reveal' }, beams, el('div', { class: 'pk-cardtilt' }, el('div', { class: 'pk-spin' }, flip)), title);
    stage.append(reveal);
    stage.dataset.phase = 'spin';
    fx.set({ color: lvl >= 2 ? rc : NEUTRAL, glow: 0.35 + lvl * 0.06, rays: 0.25 + lvl * 0.08, speed: 0.1 });
    sfx.whoosh(T.spin / 1000);
    await wait(T.spin); if (done) return;

    // 6. suspense: a costa pulsa com batidas
    if (T.hold) {
      stage.dataset.phase = 'hold';
      if (lvl >= 3) {
        // faixa de anúncio cruzando a tela, como vinheta de transmissão: avisa que vem coisa boa
        // sem dizer quem é. Nível 4–5: barras de cinema fecham a cena até a virada.
        const label = ['', '', '', 'Carta rara', 'Carta de elite', 'Puxada máxima'][lvl];
        stage.append(el('div', { class: 'pk-stinger', 'aria-hidden': 'true' },
          el('div', { class: 'pk-stinger-band' }, el('b', {}, label), el('small', {}, best.card.rarity?.name ?? ''))));
        if (lvl >= 4) stage.append(el('div', { class: 'pk-bars', 'aria-hidden': 'true' }, el('i'), el('i')));
      }
      fx.set({ glow: 0.25, rays: 0.1, speed: 0.03 });
      const beats = Math.max(1, Math.round(T.hold / 420));
      for (let b = 0; b < beats; b++) later(() => sfx.thump(0.6 + b * 0.2), b * 420);
      await wait(T.hold); if (done) return;
    }

    // 7. virada com impacto
    stage.dataset.phase = 'flip';
    await wait(T.flip * 0.5); if (done) return;
    stage.dataset.phase = 'impact';
    sfx.impact(lvl);
    const [cx, cy] = center(flip);
    fx.center = [cx / innerWidth, cy / innerHeight];
    fx.set({ color: rc, glow: 0.45 + lvl * 0.1, rays: 0.35 + lvl * 0.15, speed: 0.05 + lvl * 0.04, ambient: 6 + lvl * 6 });
    fx.flash(0.25 + lvl * 0.14);
    if (lvl >= 2) fx.burst(cx, cy, rc, [0, 0, 60, 120, 190, 260][lvl], 0.75 + lvl * 0.15);
    if (themed && mat === 'ember') {
      // erupção: colunas de lava saindo da base da carta, chão em brasa e tremor mais longo
      const base = flip.getBoundingClientRect().bottom;
      fx.erupt(cx, base, matCol, 40 + lvl * 18);
      later(() => fx.erupt(cx - 60, base, matCol, 20 + lvl * 8), 180);
      later(() => fx.erupt(cx + 60, base, matCol, 20 + lvl * 8), 320);
      fx.set({ floor: 0.55 + lvl * 0.06, ambient: 20 + lvl * 6 });
    }
    if (themed && mat === 'bolt') { fx.strike(cx, cy, matCol, 2 + lvl); later(() => fx.strike(cx, cy, '#ffffff', 2), 260); }
    if (lvl >= 3) fx.ring(cx, cy, rc, { speed: 1300, width: 30, life: 1.0 });
    if (lvl >= 4) { fx.ring(cx, cy, '#ffffff', { speed: 1700, width: 16, life: 1.1, delay: 0.12 }); later(() => fx.burst(cx, cy, '#ffffff', 70, 1.3), 140); }
    if (lvl >= 5) later(() => { fx.ring(cx, cy, rc, { speed: 900, width: 50, life: 1.3 }); fx.flash(0.4); }, 300);
    stage.querySelector('.pk-stinger')?.remove();
    stage.querySelector('.pk-bars')?.classList.add('open');
    later(() => stage.querySelector('.pk-bars')?.remove(), 900);
    if (lvl >= 3) {
      // o overall sobe rolando até o valor de verdade
      const ovrEl = title.querySelector('.pkt-ovr');
      const to = best.card.overall, from = Math.max(40, to - 25 - lvl * 4), t0 = performance.now(), dur = 520 + lvl * 120;
      const roll = (now) => {
        if (closed) return;
        const k = Math.min(1, (now - t0) / dur);
        ovrEl.textContent = String(Math.round(from + (to - from) * (1 - (1 - k) ** 3)));
        if (k < 1) requestAnimationFrame(roll);
      };
      requestAnimationFrame(roll);
    }
    if (lvl >= 4) stage.classList.add('pk-big');
    await wait(T.flip * 0.5 + 650); if (done) return;
    stage.dataset.phase = 'show';
    const hint2 = el('div', { class: 'pk-hint late' }, items.length > 1 ? 'Clique para ver as outras cartas' : 'Clique para continuar');
    stage.append(hint2);
    skipBtn.textContent = items.length > 1 ? 'Ver todas as cartas' : 'Continuar';
    await waitTap(); if (done) return;
    hint2.remove();

    // 8. apresentação individual das outras cartas (Prompt Master §11, passo 6): uma por vez,
    // da melhor para a menor; passa sozinha, o clique adianta, "Ver todas as cartas" vai à grade
    const rest = order.slice(1);
    if (rest.length) {
      reveal.remove();
      stage.classList.remove('pk-big');
      stage.dataset.phase = 'parade';
      const slot = el('div', { class: 'pk-parade', 'aria-live': 'polite' });
      const count = el('div', { class: 'pk-parade-count' });
      stage.append(slot, count);
      const csize = Math.min(300, Math.round(innerHeight * 0.38));
      for (const [k, it] of rest.entries()) {
        const p = profiles.for(it.card.rarity);
        const acc = p.accentColor ?? NEUTRAL;
        const card = renderCard(it.card, p, { size: csize, still: true });
        slot.replaceChildren(el('div', { class: `pk-parade-item lvl${it.lvl}` }, card,
          el('div', { class: 'pk-title' },
            el('span', { class: 'pkt-ovr' }, `${it.card.overall}`), el('span', { class: 'pkt-rarity' }, it.card.rarity?.name ?? ''),
            el('span', { class: 'pkt-name' }, it.card.player_name ?? it.card.player?.name ?? ''),
            it.duplicate ? el('span', { class: 'pkt-tag dup' }, 'Repetida') : el('span', { class: 'pkt-tag new' }, 'Nova'),
            it.wished ? el('span', { class: 'pkt-tag wish' }, '♥ Da sua lista de desejos') : null)));
        count.textContent = `Carta ${k + 2} de ${order.length}`;
        fx.center = [0.5, 0.42];
        fx.set({ color: it.lvl >= 2 ? acc : NEUTRAL, glow: 0.25 + it.lvl * 0.06, rays: 0.12 + it.lvl * 0.05, speed: 0.05 });
        sfx.tick(k);
        if (it.lvl >= 3) { const [cx, cy] = center(card); fx.burst(cx, cy, acc, 40 + it.lvl * 20, 0.7); sfx.thump(0.7); }
        await wait(it.lvl >= 3 ? 1500 : 900); if (done) return;
      }
    }
    toSummary();
  })();

  return close;
}
