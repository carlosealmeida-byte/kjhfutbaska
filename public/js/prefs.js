// Preferências deste computador (Fase 3): som e movimento. Ficam no localStorage, valem para
// todos os perfis deste computador e são aplicadas como atributos no <html>, para o CSS:
//   data-motion="reduced"  → animações e transições quase instantâneas
//   data-decor="off"       → sem animações decorativas em repetição (brilho das cartas, matéria viva)
//   data-quality="media|baixa" → menos partículas e luz em resolução menor
// Sem DOM no módulo (só em apply), para os testes em Node importarem.

const KEY = 'kjh.prefs';
export const DEFAULTS = Object.freeze({
  muted: false,
  master: 0.8,  // volume geral
  sfx: 0.8,     // efeitos (abertura de pacotes, revelação)
  ui: 0.5,      // interface (cliques)
  motion: 'sistema', // 'sistema' segue o sistema operacional; 'reduzido' força
  decor: true,
  quality: 'alta',   // 'alta' | 'media' | 'baixa'
  postgame: 'normal', // pós-jogo: 'normal' (~10 s) | 'rapido' (~5 s) | 'direto' (vai ao resumo)
  pregame: true,      // apresentação antes da partida (escudos, elencos, titulares)
});
const MOTION = ['sistema', 'reduzido'];
const QUALITY = ['alta', 'media', 'baixa'];
const POSTGAME = ['normal', 'rapido', 'direto'];
const vol = (v, d) => (v !== null && v !== '' && Number.isFinite(Number(v)) ? Math.max(0, Math.min(1, Math.round(Number(v) * 100) / 100)) : d);

/** Limpa um objeto vindo do localStorage (valores fora do lugar voltam ao padrão). */
export function normalize(raw = {}) {
  const r = raw && typeof raw === 'object' ? raw : {};
  return {
    muted: r.muted === true,
    master: vol(r.master, DEFAULTS.master),
    sfx: vol(r.sfx, DEFAULTS.sfx),
    ui: vol(r.ui, DEFAULTS.ui),
    motion: MOTION.includes(r.motion) ? r.motion : DEFAULTS.motion,
    decor: r.decor !== false,
    quality: QUALITY.includes(r.quality) ? r.quality : DEFAULTS.quality,
    postgame: POSTGAME.includes(r.postgame) ? r.postgame : DEFAULTS.postgame,
    pregame: r.pregame !== false,
  };
}

/** Lê as preferências; na primeira vez, herda o antigo "Som: desligado" da tela de pacotes. */
export function load(store = globalThis.localStorage) {
  let raw = null;
  try { raw = JSON.parse(store?.getItem(KEY) ?? 'null'); } catch { raw = null; }
  if (!raw) raw = { muted: store?.getItem('kjh.packSound') === 'off' };
  return normalize(raw);
}

let current = null;
const listeners = new Set();
export const prefs = () => (current ??= load());

/** Muda uma ou mais preferências, salva, aplica no <html> e avisa quem escuta (o mixer de áudio). */
export function setPrefs(patch, store = globalThis.localStorage) {
  current = normalize({ ...prefs(), ...patch });
  try { store?.setItem(KEY, JSON.stringify(current)); } catch { /* sem espaço: vale só nesta sessão */ }
  apply();
  for (const fn of listeners) fn(current);
  return current;
}
export function onPrefs(fn) { listeners.add(fn); return () => listeners.delete(fn); }

/** Movimento reduzido: o do sistema operacional ou o escolhido no jogo. */
export function reducedMotion() {
  if (prefs().motion === 'reduzido') return true;
  try { return globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true; } catch { return false; }
}
/** Fator de partículas e resolução da luz: 1 (alta), 0,6 (média), 0,3 (baixa). */
export function qualityFactor() { return { alta: 1, media: 0.6, baixa: 0.3 }[prefs().quality]; }

export function apply(doc = globalThis.document) {
  const root = doc?.documentElement;
  if (!root) return;
  const p = prefs();
  root.dataset.motion = p.motion === 'reduzido' ? 'reduced' : 'system';
  root.dataset.decor = p.decor ? 'on' : 'off';
  root.dataset.quality = p.quality;
}
