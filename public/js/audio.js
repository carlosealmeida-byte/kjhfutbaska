// Mixer de áudio (Fase 3): um AudioContext só, com canais geral → efeitos e interface.
// Volumes e mudo vêm de prefs.js e mudam na hora. No máximo 3 sons ao mesmo tempo.
// Sons em arquivo são opcionais: public/audio/sons.json lista os que existem (licença CC0/CC-BY,
// com crédito). Sem arquivo, toca o som sintetizado de reserva, então nada quebra.
import { prefs, onPrefs } from './prefs.js';

const MAX_VOICES = 3;

class Mixer {
  constructor() {
    this.ctx = null;
    this.bus = {};
    this.voices = [];
    this.buffers = new Map();
    this.manifest = null;
    onPrefs(() => this.volumes());
  }
  /** Contexto criado só no primeiro som (o navegador exige um gesto do usuário). */
  get context() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {}); return this.ctx; }
    try {
      const a = new AudioContext();
      const master = a.createGain();
      const limiter = a.createDynamicsCompressor(); // segura picos quando vários sons somam
      master.connect(limiter).connect(a.destination);
      this.bus.master = master;
      for (const ch of ['sfx', 'ui']) { this.bus[ch] = a.createGain(); this.bus[ch].connect(master); }
      this.ctx = a;
      this.volumes();
      this.loadManifest();
      return a;
    } catch { return null; }
  }
  volumes() {
    if (!this.ctx) return;
    const p = prefs(), t = this.ctx.currentTime;
    this.bus.master.gain.setTargetAtTime(p.muted ? 0 : p.master, t, 0.02);
    this.bus.sfx.gain.setTargetAtTime(p.sfx, t, 0.02);
    this.bus.ui.gain.setTargetAtTime(p.ui, t, 0.02);
  }
  /** O canal está audível? (mudo ou volume 0 não gasta processamento) */
  audible(ch) { const p = prefs(); return !p.muted && p.master > 0 && p[ch] > 0; }
  /** Reserva uma das 3 vozes por `ms`; sem vaga, o som novo não toca. */
  claim(ms = 500) {
    const now = performance.now();
    this.voices = this.voices.filter((end) => end > now);
    if (this.voices.length >= MAX_VOICES) return false;
    this.voices.push(now + ms);
    return true;
  }
  async loadManifest() {
    if (this.manifest) return;
    this.manifest = {};
    try {
      const r = await fetch('/audio/sons.json');
      if (r.ok) this.manifest = (await r.json())?.sons ?? {};
    } catch { /* sem lista: só sons sintetizados */ }
    for (const [name, file] of Object.entries(this.manifest)) {
      fetch(`/audio/${file}`).then((r) => (r.ok ? r.arrayBuffer() : null))
        .then((b) => (b ? this.ctx.decodeAudioData(b) : null))
        .then((buf) => { if (buf) this.buffers.set(name, buf); }).catch(() => {});
    }
  }
  /**
   * Toca `name` no canal `ch`: o arquivo, se existir na lista; se não, `synth(ctx, saida)`.
   * Retorna false quando não tocou (mudo, sem vaga ou sem áudio no navegador).
   */
  play(name, ch, synth, ms = 500) {
    if (!this.audible(ch)) return false;
    const a = this.context;
    if (!a || !this.claim(ms)) return false;
    const buf = this.buffers.get(name);
    if (buf) { const s = a.createBufferSource(); s.buffer = buf; s.connect(this.bus[ch]); s.start(); return true; }
    synth?.(a, this.bus[ch]);
    return true;
  }
}

export const mixer = new Mixer();

/** Som só de arquivo (public/audio/sons.json); sem o arquivo, fica em silêncio. */
export function playSound(name, ch = 'ui') {
  // o AudioContext nasce no primeiro clique (uiClick); antes disso, ou sem o arquivo carregado, não toca
  if (!mixer.ctx || !mixer.buffers.has(name)) return false;
  return mixer.play(name, ch, null, 400);
}

/** Clique da interface: curto, grave e baixo (nada estridente). */
export function uiClick() {
  mixer.play('clique', 'ui', (a, out) => {
    const t = a.currentTime, o = a.createOscillator(), g = a.createGain(), f = a.createBiquadFilter();
    o.type = 'triangle'; o.frequency.setValueAtTime(540, t); o.frequency.exponentialRampToValueAtTime(380, t + 0.05);
    f.type = 'lowpass'; f.frequency.value = 2200;
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.09, t + 0.004); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.07);
    o.connect(f).connect(g).connect(out); o.start(t); o.stop(t + 0.09);
  }, 90);
}

/** Som de teste dos ajustes: um acorde curto e suave no canal escolhido. */
export function testSound(ch = 'sfx') {
  return mixer.play(`teste-${ch}`, ch, (a, out) => {
    const t = a.currentTime;
    [392, 493.88, 587.33].forEach((fr, i) => {
      const o = a.createOscillator(), g = a.createGain();
      o.type = 'sine'; o.frequency.value = fr;
      g.gain.setValueAtTime(0.0001, t + i * 0.05); g.gain.exponentialRampToValueAtTime(0.12, t + i * 0.05 + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + i * 0.05 + 0.5);
      o.connect(g).connect(out); o.start(t + i * 0.05); o.stop(t + i * 0.05 + 0.55);
    });
  }, 600);
}
