// Linha do tempo do campo animado do futebol (Prompt Master, Entrega 4). Puro (sem DOM).
// Cada etapa vem do lance a lance do motor (server/squad/football.js): gols, cartões, substituições,
// lesões, pênaltis e a camada de chances (finalizações sem gol, defesas, escanteios). Velocidade e
// "só destaques" mudam só o tempo de exibição; o placar de cada etapa é o do motor.

/** Duração (ms, em 1x) de cada etapa. */
export const PDUR = { minute: 150, chance: 2300, goal: 3600, yel: 1300, red: 1700, sub: 1200, inj: 1200, half: 1600, pen: 1700 };
const HIGHLIGHT = new Set(['goal', 'red', 'pen', 'half']);

export function buildPitchTimeline(match, { highlights = false } = {}) {
  const steps = [];
  let at = 0, sc = [0, 0], pens = [0, 0];
  const push = (st) => { steps.push({ ...st, at, sc: st.sc ?? sc, pens: st.pens ?? pens }); at += st.d; };
  const byMin = new Map();
  for (const p of match.plays ?? []) if (p.k !== 'pen') { if (!byMin.has(p.m)) byMin.set(p.m, []); byMin.get(p.m).push(p); }
  const k = (kind) => (highlights && !HIGHLIGHT.has(kind) ? 0.1 : 1);
  for (let m = 1; m <= 90; m++) {
    push({ kind: 'minute', m, d: PDUR.minute * (highlights ? 0.15 : 1) });
    for (const p of byMin.get(m) ?? []) {
      if (p.k === 'goal') sc = p.sc;
      push({ kind: p.k, m, play: p, d: PDUR[p.k] * k(p.k), sc });
    }
    if (m === 45) push({ kind: 'half', m, d: PDUR.half });
  }
  const kicks = (match.plays ?? []).filter((p) => p.k === 'pen');
  if (kicks.length) {
    push({ kind: 'shootout', m: 90, d: PDUR.half });
    for (const p of kicks) {
      if (p.goal) pens = p.s === 'h' ? [pens[0] + 1, pens[1]] : [pens[0], pens[1] + 1];
      push({ kind: 'pen', m: 90, play: p, d: PDUR.pen, pens });
    }
  }
  push({ kind: 'end', m: 90, d: 0, sc: [match.score.home, match.score.away] });
  return { steps, total: at };
}

/** Etapa em andamento no instante ms. */
export function pitchStepAt(steps, ms) {
  let lo = 0, hi = steps.length - 1;
  while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (steps[mid].at <= ms) lo = mid; else hi = mid - 1; }
  return lo;
}

/** Números ao vivo até a etapa i: gols, finalizações, no alvo, defesas, escanteios e cartões por time. */
export function pitchStats(steps, i) {
  const st = { goals: [0, 0], shots: [0, 0], on_target: [0, 0], saves: [0, 0], corners: [0, 0], yellow: [0, 0], red: [0, 0] };
  const x = (s) => (s === 'h' ? 0 : 1);
  for (let k = 0; k <= i && k < steps.length; k++) {
    const p = steps[k].play;
    if (!p) continue;
    if (p.k === 'goal') { st.goals[x(p.s)]++; st.shots[x(p.s)]++; st.on_target[x(p.s)]++; }
    else if (p.k === 'chance') {
      st.shots[x(p.s)]++;
      if (p.res === 'defesa') { st.on_target[x(p.s)]++; st.saves[1 - x(p.s)]++; }
      if (p.corner) st.corners[x(p.s)]++;
    } else if (p.k === 'yel') st.yellow[x(p.s)]++;
    else if (p.k === 'red') st.red[x(p.s)]++;
  }
  return st;
}
