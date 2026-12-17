// Partículas da vitrine/revelação: um único <canvas>, pool de objetos fixo,
// formas desenhadas em código (sem sprites de terceiros). Respeita prefers-reduced-motion.

import { prefs, reducedMotion, qualityFactor } from './prefs.js';

// movimento reduzido do sistema ou do jogo (prefs.js)
const reduced = () => reducedMotion();

const SHAPES = {
  dot(ctx, p) { ctx.beginPath(); ctx.arc(0, 0, p.size, 0, Math.PI * 2); ctx.fill(); },
  dust(ctx, p) { ctx.globalAlpha *= 0.8; ctx.beginPath(); ctx.arc(0, 0, p.size * 0.7, 0, Math.PI * 2); ctx.fill(); },
  ember(ctx, p) { ctx.beginPath(); ctx.ellipse(0, 0, p.size * 0.6, p.size * 1.4, 0, 0, Math.PI * 2); ctx.fill(); },
  bubble(ctx, p) { ctx.lineWidth = 1; ctx.beginPath(); ctx.arc(0, 0, p.size * 1.3, 0, Math.PI * 2); ctx.stroke(); },
  pixel(ctx, p) { const s = p.size * 1.6; ctx.fillRect(-s / 2, -s / 2, s, s); },
  confetti(ctx, p) { ctx.fillRect(-p.size, -p.size * 0.45, p.size * 2, p.size * 0.9); },
  spark(ctx, p) { ctx.lineWidth = Math.max(1, p.size * 0.45); ctx.beginPath(); ctx.moveTo(-p.size * 2, 0); ctx.lineTo(p.size * 2, 0); ctx.stroke(); },
  burst(ctx, p) { ctx.lineWidth = Math.max(1.2, p.size * 0.6); ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(p.size * 3.2, 0); ctx.stroke(); },
  flake(ctx, p) {
    ctx.lineWidth = 1;
    for (let i = 0; i < 3; i++) { ctx.rotate(Math.PI / 3); ctx.beginPath(); ctx.moveTo(-p.size * 1.4, 0); ctx.lineTo(p.size * 1.4, 0); ctx.stroke(); }
  },
  star(ctx, p) {
    const s = p.size * 1.5;
    ctx.beginPath();
    for (let i = 0; i < 8; i++) { const r = i % 2 ? s * 0.35 : s; const a = (i * Math.PI) / 4; ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r); }
    ctx.closePath(); ctx.fill();
  },
  bolt(ctx, p) {
    const s = p.size * 2.4;
    ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(0, -s); ctx.lineTo(s * 0.3, -s * 0.1); ctx.lineTo(-s * 0.2, s * 0.1); ctx.lineTo(s * 0.1, s); ctx.stroke();
  },
};

export class ParticleField {
  constructor(canvas, { max = 400 } = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.pool = Array.from({ length: max }, () => ({ alive: false }));
    this.emitters = [];
    this.raf = 0;
    this.last = 0;
    this.resize = this.resize.bind(this);
    this.tick = this.tick.bind(this);
    this.resize();
    window.addEventListener('resize', this.resize);
  }

  resize() {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const r = this.canvas.getBoundingClientRect();
    this.canvas.width = Math.max(1, Math.round(r.width * dpr));
    this.canvas.height = Math.max(1, Math.round(r.height * dpr));
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.w = r.width;
    this.h = r.height;
  }

  spawn(cfg, x, y, spread) {
    const p = this.pool.find((q) => !q.alive);
    if (!p) return;
    const speed = (cfg.speed ?? 1) * (0.4 + Math.random() * 1.1) * 60;
    const shape = cfg.shape in SHAPES ? cfg.shape : 'dot';
    const radial = shape === 'burst' || shape === 'spark';
    const a = radial ? Math.random() * Math.PI * 2 : -Math.PI / 2 + (Math.random() - 0.5) * 1.6;
    Object.assign(p, {
      alive: true, shape, color: cfg.color ?? '#fff',
      x: x + (Math.random() - 0.5) * spread.w, y: y + (Math.random() - 0.5) * spread.h,
      vx: Math.cos(a) * speed * (shape === 'flake' || shape === 'confetti' ? 0.3 : 1),
      vy: shape === 'flake' || shape === 'confetti' ? Math.abs(Math.sin(a)) * speed * 0.5 : Math.sin(a) * speed,
      g: (cfg.gravity ?? 0) * 900 + (shape === 'flake' || shape === 'confetti' ? 40 : 0),
      size: 1.2 + Math.random() * 2.6, life: 0, ttl: 1.2 + Math.random() * 1.6,
      rot: radial ? a : Math.random() * Math.PI, vr: (Math.random() - 0.5) * (radial ? 0 : 4),
    });
    if (shape === 'flake' || shape === 'confetti') p.y = y - spread.h / 2 - 10;
  }

  /** Emissão contínua ao redor de um retângulo (a carta em destaque). */
  emit(cfg, rect) {
    // emissão contínua é decoração: some com "animações decorativas" desligadas
    if (reduced() || !prefs().decor || !cfg?.count) return;
    this.emitters = [{ cfg: { ...cfg, count: Math.max(1, Math.round(cfg.count * qualityFactor())) }, rect, carry: 0 }];
    this.start();
  }

  /** Explosão única (entrada da carta). */
  burst(cfg, rect, n = null) {
    if (reduced() || !cfg) return;
    const count = Math.round((n ?? Math.min(160, Math.round((cfg.count ?? 30) * 1.2))) * qualityFactor());
    for (let i = 0; i < count; i++) this.spawn({ ...cfg, speed: (cfg.speed ?? 1) * 2 }, rect.x + rect.w / 2, rect.y + rect.h / 2, { w: rect.w * 0.4, h: rect.h * 0.4 });
    this.start();
  }

  start() { if (!this.raf) { this.last = performance.now(); this.raf = requestAnimationFrame(this.tick); } }

  stop() {
    this.emitters = [];
    for (const p of this.pool) p.alive = false;
    cancelAnimationFrame(this.raf);
    this.raf = 0;
    this.ctx.clearRect(0, 0, this.w, this.h);
  }

  destroy() { this.stop(); window.removeEventListener('resize', this.resize); }

  tick(now) {
    const dt = Math.min(0.05, (now - this.last) / 1000);
    this.last = now;
    for (const e of this.emitters) {
      e.carry += (e.cfg.count / 2) * dt; // count = partículas por ~2 s
      while (e.carry >= 1) { e.carry--; this.spawn(e.cfg, e.rect.x + e.rect.w / 2, e.rect.y + e.rect.h / 2, { w: e.rect.w * 1.2, h: e.rect.h }); }
    }
    const { ctx } = this;
    ctx.clearRect(0, 0, this.w, this.h);
    let alive = 0;
    for (const p of this.pool) {
      if (!p.alive) continue;
      p.life += dt;
      if (p.life >= p.ttl || p.y > this.h + 20 || p.y < -40) { p.alive = false; continue; }
      alive++;
      p.vy += p.g * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.rot += p.vr * dt;
      const t = p.life / p.ttl;
      ctx.save();
      ctx.globalAlpha = t < 0.15 ? t / 0.15 : 1 - (t - 0.15) / 0.85;
      ctx.fillStyle = p.color;
      ctx.strokeStyle = p.color;
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      SHAPES[p.shape](ctx, p);
      ctx.restore();
    }
    if (alive || this.emitters.length) this.raf = requestAnimationFrame(this.tick);
    else this.raf = 0;
  }
}
