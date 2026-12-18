// Linha do tempo da quadra animada (Prompt Master, Entrega 3). Puro (sem DOM): transforma o lance
// a lance que o motor gravou (match.plays) em etapas com duração, relógio e placar. A tela só
// toca essas etapas: velocidade, "só destaques" e "simular até o fim" mudam o tempo de exibição,
// nunca o que aconteceu. Nada aqui é inventado: cada etapa vem de uma ação do motor.

export const QUARTER = 720, OT = 300;

/** Duração (ms, em 1x) de cada tipo de etapa. */
export const DUR = { poss: 900, foul: 260, to: 700, pass: 450, move: 380, shot: { three: 820, mid: 680, inside: 520 }, result: 320, ft: 600, reb: 420, period: 1500 };

/** Quarto (1–4; 5+ = prorrogação) e segundos restantes nele, a partir do relógio do jogo. */
export function clockAt(t) {
  if (t < 4 * QUARTER) {
    const q = Math.min(4, Math.floor(t / QUARTER) + 1);
    return { q, left: Math.max(0, q * QUARTER - t) };
  }
  const k = Math.floor((t - 4 * QUARTER) / OT);
  return { q: 5 + k, left: Math.max(0, 4 * QUARTER + (k + 1) * OT - t) };
}
/** Fim do período em que está o instante t (para saber quando um quarto acaba). */
const periodEnd = (t) => (t < 4 * QUARTER ? (Math.floor(t / QUARTER) + 1) * QUARTER : 4 * QUARTER + (Math.floor((t - 4 * QUARTER) / OT) + 1) * OT);

/** Posse que merece ser vista mesmo em "só destaques". */
export function isHighlight(p, scoreBefore, ctx = {}) {
  for (const x of p.a) {
    if (x.k === 'sh' && x.res === 'made' && (x.pts === 3 || x.dunk || x.and1)) return true;
    if (x.k === 'sh' && x.res === 'blk') return true;
    if (x.k === 'to' && x.by) return true;
  }
  const { q, left } = clockAt(Math.max(0, p.t - 1e-3));
  if (q >= 4 && left <= 120) return true; // fim de jogo
  const after = lastScore(p) ?? scoreBefore;
  const lead = (s) => Math.sign(s[0] - s[1]);
  if (lead(after) && lead(scoreBefore) && lead(after) !== lead(scoreBefore)) return true; // virada
  return !!ctx.always;
}
function lastScore(p) {
  let sc = null;
  for (const x of p.a) if (x.sc && (x.k === 'ft' ? x.got : x.res === 'made')) sc = x.sc;
  return sc;
}

/**
 * Etapas da partida. opts.highlights: posses comuns passam rápido (o placar continua certo).
 * Cada etapa: { kind, at (ms desde o início, em 1x), d (ms), t (relógio do jogo no fim), sc (placar depois), ... }.
 */
export function buildTimeline(match, { highlights = false } = {}) {
  const steps = [];
  let at = 0;
  let sc = [0, 0];
  let nextPeriodEnd = QUARTER;
  const push = (st) => { steps.push({ ...st, at, sc: st.sc ?? sc }); at += st.d; };
  for (const p of match.plays ?? []) {
    // fim de quarto antes desta posse
    while (p.t0 >= nextPeriodEnd - 1e-6) {
      const { q } = clockAt(nextPeriodEnd - 1);
      push({ kind: 'period', q, d: DUR.period, t: nextPeriodEnd });
      nextPeriodEnd = periodEnd(nextPeriodEnd + 1e-6);
    }
    const hl = isHighlight(p, sc);
    const k = highlights && !hl ? 0.08 : 1; // posse comum em "só destaques": quase instantânea
    const mine = [];
    mine.push({ kind: 'poss', side: p.s, on: p.on ?? null, hl, d: DUR.poss * k });
    for (const x of p.a) {
      if (x.k === 'pf') mine.push({ kind: 'foul', id: x.id, d: DUR.foul * k });
      else if (x.k === 'to') mine.push({ kind: 'to', id: x.id, by: x.by, d: DUR.to * k });
      else if (x.k === 'sh') {
        if (x.ast) mine.push({ kind: 'pass', from: x.ast, to: x.id, d: DUR.pass * k });
        mine.push({ kind: 'move', id: x.id, loc: x.loc, d: DUR.move * k });
        mine.push({ kind: 'shot', id: x.id, shot: x, d: (DUR.shot[x.kind] + DUR.result) * k, sc: x.res === 'made' ? x.sc : undefined });
      } else if (x.k === 'ft') mine.push({ kind: 'ft', id: x.id, n: x.n, got: x.got, d: DUR.ft * x.n * k, sc: x.got ? x.sc : undefined });
      else if (x.k === 'rb') mine.push({ kind: 'reb', id: x.id, o: !!x.o, d: DUR.reb * k });
    }
    // relógio: a posse vai de t0 a t, dividida pelas etapas
    const total = mine.reduce((a, s) => a + s.d, 0) || 1;
    let acc = 0;
    for (const st of mine) {
      acc += st.d;
      if (st.sc) sc = st.sc;
      push({ ...st, t: p.t0 + (p.t - p.t0) * (acc / total), sc });
    }
  }
  const end = match.duration ?? (steps.at(-1)?.t ?? 0);
  while (end >= nextPeriodEnd - 1e-6 && steps.length) {
    const { q } = clockAt(nextPeriodEnd - 1);
    push({ kind: 'period', q, d: DUR.period, t: nextPeriodEnd });
    nextPeriodEnd = periodEnd(nextPeriodEnd + 1e-6);
  }
  push({ kind: 'end', d: 0, t: end, sc: [match.score.home, match.score.away] });
  return { steps, total: at };
}

/** Índice da etapa em andamento no instante (ms) da linha do tempo. */
export function stepAt(steps, ms) {
  let lo = 0, hi = steps.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (steps[mid].at <= ms) lo = mid; else hi = mid - 1;
  }
  return lo;
}

/** Estatística ao vivo (até a etapa i, inclusive): pts, reb, ast, stl, blk, tpm por jogador. */
export function liveBox(steps, i) {
  const box = {};
  const b = (id) => (box[id] ??= { pts: 0, reb: 0, ast: 0, stl: 0, blk: 0, tpm: 0 });
  for (let k = 0; k <= i && k < steps.length; k++) {
    const s = steps[k];
    if (s.kind === 'shot') {
      const x = s.shot;
      if (x.res === 'made') { b(x.id).pts += x.pts + (x.and1 ? 1 : 0); if (x.pts === 3) b(x.id).tpm++; if (x.ast) b(x.ast).ast++; }
      if (x.res === 'blk') b(x.by).blk++;
    } else if (s.kind === 'ft') b(s.id).pts += s.got;
    else if (s.kind === 'reb') b(s.id).reb++;
    else if (s.kind === 'to' && s.by) b(s.by).stl++;
  }
  return box;
}

/** Sequência de pontos de um time só até a etapa i (ex.: parcial de 8–0): { side: 0|1, pts, against }. */
export function currentRun(steps, i) {
  let side = null, pts = 0, against = 0, prev = null;
  for (let k = 0; k <= i && k < steps.length; k++) {
    const s = steps[k];
    if (!prev) { prev = s.sc; continue; }
    const dh = s.sc[0] - prev[0], da = s.sc[1] - prev[1];
    prev = s.sc;
    if (!dh && !da) continue;
    const who = dh ? 0 : 1, got = dh || da;
    if (side === who) pts += got;
    else if (side !== null && got <= 2 && pts >= 6 && against + got <= 2) against += got; // 12–2 ainda é parcial
    else { side = who; pts = got; against = 0; }
  }
  return side === null ? null : { side, pts, against };
}
