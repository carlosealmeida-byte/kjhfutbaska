// Análise da partida para o pós-jogo (Prompt Master, Entrega 5). Módulo puro, sem DOM: lê o
// resultado gravado pelo motor (placar, lance a lance, box score, cartões) e devolve o que a tela
// mostra — tipo de resultado, momentos decisivos, comparação entre times, jogadores, destaques,
// linha do tempo e um resumo em texto. Nada aqui é inventado: cada número sai de um evento da
// simulação. O que o motor não calcula (posse, passes, xG, impedimentos) fica de fora.

const OTHER = { home: 'away', away: 'home' };
const S = { h: 'home', a: 'away' };
const pct = (m, a) => (a ? Math.round((m / a) * 1000) / 10 : null);
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const gap = (n) => plural(n, 'ponto', 'pontos');

/** Ponto de entrada: basquete quando há box score, futebol quando há lance a lance com escalação. */
export function analyzeMatch(match, userSide = 'home') {
  if (match.box) return basketball(match, userSide);
  return football(match, userSide);
}

/** O pós-jogo novo precisa do lance a lance (partidas antigas ou de salas sem ele usam a tela antiga). */
export function hasPostgame(match) {
  return !!(match?.plays?.length && (match.box || match.start));
}

// ---------------------------------------------------------------------------------- basquete
function basketball(match, user) {
  const cards = match.cards ?? {};
  const nm = (id) => cards[id]?.player_name ?? '—';
  const sideOf = {};
  for (const sd of ['home', 'away']) for (const id of Object.keys(match.box[sd])) sideOf[id] = sd;
  const T = () => ({ fga: 0, fgm: 0, tpa: 0, tpm: 0, fta: 0, ftm: 0, oreb: 0, dreb: 0, tov: 0, paint: 0, second: 0, fastbreak: 0 });
  const team = { home: T(), away: T() };
  const pl = {}; // por jogador: o que o box não tem (arremessos, perdas)
  const P = (id) => (pl[id] ??= { fga: 0, fgm: 0, tpa: 0, ftm: 0, fta: 0, tov: 0 });
  const scoring = []; // { t, side, pts, sc:[h,a], id }
  let prev = [0, 0];
  for (const p of match.plays) {
    const sd = S[p.s];
    let afterOreb = false;
    for (const a of p.a) {
      if (a.k === 'to') { team[sd].tov++; P(a.id).tov++; }
      else if (a.k === 'rb') { if (a.o) { team[sd].oreb++; afterOreb = true; } else team[OTHER[sd]].dreb++; }
      else if (a.k === 'ft') {
        team[sd].fta += a.n; team[sd].ftm += a.got; P(a.id).fta += a.n; P(a.id).ftm += a.got;
        if (a.got) { if (afterOreb) team[sd].second += a.got; scoring.push({ t: p.t, side: sd, pts: a.got, sc: a.sc, id: a.id, ft: true }); prev = a.sc; }
      } else if (a.k === 'sh') {
        if (a.res === 'foul') continue; // falta no arremesso: não conta como tentativa
        team[sd].fga++; P(a.id).fga++;
        if (a.kind === 'three') { team[sd].tpa++; P(a.id).tpa++; }
        if (a.res === 'made') {
          team[sd].fgm++; P(a.id).fgm++;
          if (a.kind === 'three') team[sd].tpm++;
          if (a.kind === 'inside') team[sd].paint += 2;
          const got = a.sc[sd === 'home' ? 0 : 1] - prev[sd === 'home' ? 0 : 1];
          if (afterOreb) team[sd].second += got;
          scoring.push({ t: p.t, side: sd, pts: got, sc: a.sc, id: a.id, kind: a.kind, dunk: !!a.dunk, ast: a.ast ?? null });
          prev = a.sc;
        }
      }
    }
  }
  // placar ao longo do jogo: maior vantagem, trocas de liderança, maior desvantagem do vencedor, quando o jogo se decidiu
  const flow = scoreFlow(scoring.map((x) => ({ t: x.t, sc: x.sc, side: x.side })));
  const duration = match.duration ?? 2880;
  const winner = match.winner;
  const lastLeadChange = flow.lastTakeover?.t ?? 0;
  const nPeriods = match.quarters.length;
  const periodLabel = (i) => (i < 4 ? `${i + 1}º Q` : `Prorr. ${i - 3}`);
  const outcome = outcomeOf({
    winner, user, score: match.score, overtime: match.overtime ?? 0, penalties: null,
    comeback: winner ? flow.maxDeficit[winner] : 0,
    clutch: winner && (duration - lastLeadChange) <= 24 && flow.lastTakeover?.side === winner ? Math.max(0, duration - lastLeadChange) : null,
    unit: 'pontos',
  });

  // jogadores
  const players = [];
  for (const sd of ['home', 'away']) for (const [id, b] of Object.entries(match.box[sd])) {
    if (!(b.min > 0)) continue;
    const x = P(id), c = cards[id] ?? {};
    const index = b.pts + 1.2 * b.reb + 1.5 * b.ast + 2 * (b.stl + b.blk) - x.tov - 0.5 * (x.fga - x.fgm);
    players.push({ id, side: sd, name: nm(id), pos: c.position ?? '', ovr: c.overall ?? null, min: b.min,
      stats: { pts: b.pts, reb: b.reb, ast: b.ast, stl: b.stl, blk: b.blk, tpm: b.tpm, fg: `${x.fgm}/${x.fga}`, ft: `${x.ftm}/${x.fta}`, tov: x.tov, pf: b.pf ?? 0 },
      index: Math.round(index * (sd === winner ? 1.1 : 1) * 10) / 10, tags: bkTags(b) });
  }
  const hl = highlights(players, user, winner, [
    ['scorer', 'Cestinha', (p) => p.stats.pts, (p) => `${p.stats.pts} pontos`],
    ['assist', 'Melhor assistente', (p) => p.stats.ast, (p) => plural(p.stats.ast, 'assistência', 'assistências')],
    ['defense', 'Defesa', (p) => p.stats.stl + p.stats.blk, (p) => `${plural(p.stats.stl, 'roubo', 'roubos')} e ${plural(p.stats.blk, 'toco', 'tocos')}`],
  ]);
  const line = (p) => [['PTS', p.stats.pts], ['REB', p.stats.reb], ['AST', p.stats.ast], ['MIN', p.min]];

  // comparação entre times
  const tot = (sd, k) => Object.values(match.box[sd]).reduce((a, b) => a + (b[k] ?? 0), 0);
  const H = team.home, A = team.away;
  const teamStats = [
    { key: 'pts', label: 'Pontos', h: match.score.home, a: match.score.away },
    { key: 'fg', label: 'Arremessos (%)', h: pct(H.fgm, H.fga), a: pct(A.fgm, A.fga), sub: [`${H.fgm}/${H.fga}`, `${A.fgm}/${A.fga}`], pct: true },
    { key: 'tp', label: 'Bolas de 3 (%)', h: pct(H.tpm, H.tpa), a: pct(A.tpm, A.tpa), sub: [`${H.tpm}/${H.tpa}`, `${A.tpm}/${A.tpa}`], pct: true },
    { key: 'ft', label: 'Lances livres (%)', h: pct(H.ftm, H.fta), a: pct(A.ftm, A.fta), sub: [`${H.ftm}/${H.fta}`, `${A.ftm}/${A.fta}`], pct: true },
    { key: 'reb', label: 'Rebotes', h: tot('home', 'reb'), a: tot('away', 'reb'), sub: [`${H.oreb} of.`, `${A.oreb} of.`] },
    { key: 'ast', label: 'Assistências', h: tot('home', 'ast'), a: tot('away', 'ast') },
    { key: 'stl', label: 'Roubos', h: tot('home', 'stl'), a: tot('away', 'stl') },
    { key: 'blk', label: 'Tocos', h: tot('home', 'blk'), a: tot('away', 'blk') },
    { key: 'tov', label: 'Perdas de bola', h: H.tov, a: A.tov, low: true },
    { key: 'pf', label: 'Faltas', h: tot('home', 'pf'), a: tot('away', 'pf'), low: true },
    { key: 'paint', label: 'Pontos no garrafão', h: H.paint, a: A.paint },
    { key: 'second', label: 'Pontos de 2ª chance', h: H.second, a: A.second },
    { key: 'lead', label: 'Maior vantagem', h: flow.maxLead.home, a: flow.maxLead.away },
  ];

  // momentos decisivos, em ordem de peso: decidido no fim, final apertado, quarto decisivo, reação/virada,
  // parcial do vencedor, prorrogação, parcial do perdedor; sem nada disso, quem controlou o jogo
  const q = match.quarters.map((x) => ({ h: x.home, a: x.away }));
  const moments = [];
  const runs = biggestRun(scoring);
  const runOf = { home: biggestRun(scoring, 'home'), away: biggestRun(scoring, 'away') };
  const half = q.slice(0, 2).reduce((s, x) => [s[0] + x.h, s[1] + x.a], [0, 0]);
  const second = q.slice(2).reduce((s, x) => [s[0] + x.h, s[1] + x.a], [0, 0]);
  if (outcome.variant === 'ultimo-segundo') {
    const s = flow.lastTakeover; const who = scoring.find((x) => x.t === s.t && x.side === winner);
    moments.push({ kind: 'clutch', title: 'Decidido no fim', score: s.sc, text: `${who ? nm(who.id) : match[winner].name} pôs ${match[winner].name} na frente a ${Math.max(0, Math.round(duration - s.t))} s do fim.`, player: who?.id });
  } else if (winner && Math.abs(match.score.home - match.score.away) <= 6) {
    const loser = OTHER[winner], wi = winner === 'home' ? 0 : 1;
    const close = [...scoring].reverse().find((x) => x.t >= duration - 180 && x.sc[wi] - x.sc[1 - wi] <= 2);
    if (close) {
      const end = [match.score.home, match.score.away];
      const left = Math.max(0, Math.round(duration - close.t));
      moments.push({ kind: 'close', title: 'Final apertado', score: close.sc,
        text: `${match[loser].name} ${close.sc[wi] === close.sc[1 - wi] ? 'empatou' : close.sc[wi] < close.sc[1 - wi] ? 'passou à frente' : 'encostou'} a ${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')} do fim; ${match[winner].name} fechou com ${end[wi] - close.sc[wi]}–${end[1 - wi] - close.sc[1 - wi]}.`,
        bars: [{ label: 'Daquele lance ao fim', h: end[0] - close.sc[0], a: end[1] - close.sc[1] }] });
    }
  }
  if (winner) {
    const diffs = q.map((x, i) => ({ i, d: winner === 'home' ? x.h - x.a : x.a - x.h }));
    const best = [...diffs].sort((a, b) => b.d - a.d)[0];
    if (best && best.d >= 6) moments.push({ kind: 'period', title: best.i < 4 ? `${best.i + 1}º quarto decisivo` : 'Prorrogação decisiva', score: [q[best.i].h, q[best.i].a],
      text: `${match[winner].name} venceu o período por ${gap(best.d)}.`, bars: [{ label: periodLabel(best.i), h: q[best.i].h, a: q[best.i].a }] });
  }
  const halfLead = half[0] - half[1];
  if (Math.abs(halfLead) >= 6) {
    const behind = halfLead > 0 ? 'away' : 'home', k = behind === 'home' ? 0 : 1;
    if (second[k] > second[1 - k]) {
      const fin = Math.abs(match.score.home - match.score.away);
      moments.push({ kind: 'reaction', title: winner === behind ? 'Virada no segundo tempo' : 'Reação no segundo tempo', score: second,
        text: winner === behind ? `${match[behind].name} saiu de ${gap(Math.abs(halfLead))} atrás no intervalo e venceu.` : `${match[behind].name} reagiu: a diferença caiu de ${Math.abs(halfLead)} para ${gap(fin)}.`,
        bars: [{ label: '1º tempo', h: half[0], a: half[1] }, { label: '2º tempo', h: second[0], a: second[1] }] });
    }
  }
  const runMoment = (r0, label) => ({ kind: 'run', title: `${label} de ${r0.pts}–0`, score: null, text: `${match[r0.side].name} marcou ${r0.pts} pontos seguidos no ${periodName(r0.t)}.`, run: r0 });
  if (winner && runOf[winner] && runOf[winner].pts >= 8) moments.push(runMoment(runOf[winner], 'Parcial'));
  if (match.overtime) moments.push({ kind: 'ot', title: 'Prorrogação', score: [q[4].h, q[4].a], text: `Empate no tempo normal; ${match[winner].name} venceu a prorrogação.` });
  if (winner && runOf[OTHER[winner]] && runOf[OTHER[winner]].pts >= 12) moments.push(runMoment(runOf[OTHER[winner]], 'Reação'));
  if (!moments.length && winner) moments.push({ kind: 'steady', title: 'Controle do jogo', score: null, text: `${match[winner].name} chegou a ${gap(flow.maxLead[winner])} de vantagem${flow.changes ? ` e a liderança trocou de mãos ${plural(flow.changes, 'vez', 'vezes')}` : ''}.` });

  // linha do tempo (o que já aparecia no resultado, agora com o placar)
  const timeline = (match.events ?? []).filter((e) => e.type === 'quarter' || e.hl || e.type === 'foulout')
    .map((e) => ({ when: e.type === 'quarter' ? '' : clockLabel(e.t), side: e.team ?? null, kind: e.type, text: e.type === 'quarter' ? `${e.text}: ${e.score.home} x ${e.score.away}` : e.text, sc: e.score ? [e.score.home, e.score.away] : null }));

  const periods = { labels: match.quarters.map((_, i) => (i < 4 ? `${i + 1}º` : `P${i - 3}`)), home: q.map((x) => x.h), away: q.map((x) => x.a) };
  const res = { sport: 'basketball', user, names: { home: match.home.name, away: match.away.name }, score: match.score, winner, outcome, periods,
    moments: moments.slice(0, 3), teamStats, players: players.sort((a, b) => b.index - a.index), highlights: hl, line, timeline, flow,
    notes: ['Índice do jogo = pontos + 1,2·rebotes + 1,5·assistências + 2·(roubos + tocos) − perdas − arremessos errados ÷ 2; +10% para o time vencedor.',
      'Lances livres do "cesta e falta" entram nos pontos, mas não no aproveitamento de lances livres (o motor só registra o convertido).'] };
  res.summary = bkSummary(res, match, half, runs);
  return res;
}

function bkTags(b) {
  const tens = ['pts', 'reb', 'ast', 'stl', 'blk'].filter((k) => b[k] >= 10);
  const tags = [];
  if (tens.length >= 3) tags.push('Triple-double');
  else if (tens.length === 2) {
    tags.push('Double-double');
    const miss = ['pts', 'reb', 'ast'].filter((k) => !tens.includes(k)).map((k) => [k, 10 - b[k]]).filter(([, n]) => n > 0 && n <= 2)[0];
    if (miss) tags.push(`Faltou ${plural(miss[1], { pts: 'ponto', reb: 'rebote', ast: 'assistência' }[miss[0]], { pts: 'pontos', reb: 'rebotes', ast: 'assistências' }[miss[0]])} para o triple-double`);
  }
  if (b.pts >= 40) tags.push(`${b.pts} pontos`); else if (b.pts >= 30) tags.push('30+ pontos');
  if (b.tpm >= 5) tags.push(`${b.tpm} bolas de 3`);
  if (b.blk >= 4) tags.push(`${b.blk} tocos`);
  if (b.stl >= 4) tags.push(`${b.stl} roubos`);
  if ((b.pf ?? 0) >= 6) tags.push('Excluído por faltas');
  return tags;
}

const periodName = (t) => (t <= 720 ? '1º quarto' : t <= 1440 ? '2º quarto' : t <= 2160 ? '3º quarto' : t <= 2880 ? '4º quarto' : 'prorrogação');
function clockLabel(t) {
  if (t <= 2880) { const q = Math.min(3, Math.floor((t - 1e-3) / 720)); const left = (q + 1) * 720 - t; return `${q + 1}º Q ${String(Math.floor(left / 60)).padStart(2, '0')}:${String(Math.floor(left % 60)).padStart(2, '0')}`; }
  const n = Math.ceil((t - 2880) / 300); const left = 2880 + n * 300 - t;
  return `Prorr. ${n} ${String(Math.floor(left / 60)).padStart(2, '0')}:${String(Math.floor(left % 60)).padStart(2, '0')}`;
}

/** Maior sequência de pontos de um time sem resposta do outro. */
export function biggestRun(scoring, side = null) {
  let best = null, cur = null;
  for (const x of scoring) {
    if (cur && cur.side === x.side) { cur.pts += x.pts; cur.end = x.t; }
    else cur = { side: x.side, pts: x.pts, t: x.t, end: x.t };
    if ((!side || cur.side === side) && (!best || cur.pts > best.pts)) best = { ...cur };
  }
  return best;
}

/** Placar ao longo do jogo (lista de { t, sc:[casa, fora] } em ordem). */
export function scoreFlow(list) {
  const maxLead = { home: 0, away: 0 }, maxDeficit = { home: 0, away: 0 };
  let leader = null, lastLeader = null, changes = 0, lastTakeover = null;
  for (const x of list) {
    const d = x.sc[0] - x.sc[1];
    maxLead.home = Math.max(maxLead.home, d); maxLead.away = Math.max(maxLead.away, -d);
    maxDeficit.home = Math.max(maxDeficit.home, -d); maxDeficit.away = Math.max(maxDeficit.away, d);
    const now = d > 0 ? 'home' : d < 0 ? 'away' : null;
    // quem passa à frente (inclusive depois de um empate) "assume" o jogo; troca = líder diferente do anterior
    if (now && now !== leader) { if (lastLeader && lastLeader !== now) changes++; lastTakeover = { t: x.t, side: now, sc: x.sc }; lastLeader = now; }
    leader = now;
  }
  return { maxLead, maxDeficit, changes, lastTakeover };
}

function outcomeOf({ winner, user, score, overtime, penalties, comeback, clutch, unit }) {
  if (!winner) return { kind: 'draw', variant: null, label: 'Empate', title: 'EMPATE' };
  const mine = winner === user;
  const kind = mine ? 'win' : 'loss';
  let variant = null, label = mine ? 'Vitória' : 'Derrota';
  if (penalties) { variant = 'penaltis'; label = mine ? 'Vitória nos pênaltis' : 'Derrota nos pênaltis'; }
  else if (clutch != null) { variant = 'ultimo-segundo'; label = mine ? (clutch <= 5 ? 'Vitória no último segundo' : 'Vitória nos segundos finais') : (clutch <= 5 ? 'Derrota no último segundo' : 'Derrota nos segundos finais'); }
  else if (overtime) { variant = 'prorrogacao'; label = mine ? 'Vitória na prorrogação' : 'Derrota na prorrogação'; }
  else if (comeback >= (unit === 'gols' ? 1 : 10)) { variant = 'virada'; label = mine ? 'Vitória de virada' : 'Derrota de virada'; }
  else if (Math.abs(score.home - score.away) >= (unit === 'gols' ? 3 : 20)) { variant = 'folga'; label = mine ? 'Vitória com folga' : 'Derrota pesada'; }
  return { kind, variant, label, title: mine ? 'VITÓRIA' : 'DERROTA', comeback };
}

/** MVP geral, melhor de cada time e líderes por categoria (sem repetir o mesmo papel). */
function highlights(players, user, winner, roles) {
  if (!players.length) return [];
  const by = (list) => [...list].sort((a, b) => b.index - a.index || (b.ovr ?? 0) - (a.ovr ?? 0))[0];
  const mvp = by(players);
  const out = [{ role: 'mvp', label: 'MVP da partida', id: mvp.id, side: mvp.side }];
  const mineBest = by(players.filter((p) => p.side === user));
  const theirBest = by(players.filter((p) => p.side !== user));
  if (mineBest && mineBest.id !== mvp.id) out.push({ role: 'mine', label: 'Destaque do seu time', id: mineBest.id, side: mineBest.side });
  if (theirBest && theirBest.id !== mvp.id) out.push({ role: 'theirs', label: 'Destaque do rival', id: theirBest.id, side: theirBest.side });
  for (const [role, label, val, txt] of roles) {
    const top = [...players].sort((a, b) => val(b) - val(a) || b.index - a.index)[0];
    if (top && val(top) > 0) out.push({ role, label, id: top.id, side: top.side, value: txt(top) });
  }
  return out;
}

function bkSummary(r, match, half, run) {
  const { winner, user, names } = r;
  const me = names[user], them = names[OTHER[user]];
  const s = match.score, mine = winner === user;
  const fin = `${s[user]}–${s[OTHER[user]]}`;
  const out = [];
  const q = r.periods;
  const q1 = Math.abs(q.home[0] - q.away[0]) <= 4 ? 'Depois de um primeiro quarto equilibrado' : `Com ${(q.home[0] > q.away[0] ? names.home : names.away)} melhor no primeiro quarto`;
  const hl = half[user === 'home' ? 0 : 1] - half[user === 'home' ? 1 : 0];
  const halfTxt = hl === 0 ? 'o intervalo chegou empatado' : hl > 0 ? `seu time foi para o intervalo ${gap(hl)} à frente` : `seu time foi para o intervalo com ${gap(-hl)} de desvantagem`;
  let p1 = `${q1}, ${halfTxt}.`;
  const reaction = r.moments.find((m) => m.kind === 'reaction');
  if (r.outcome.variant === 'virada') p1 += mine ? ` A virada veio depois: o time chegou a estar ${gap(r.outcome.comeback)} atrás e venceu por ${fin}.` : ` ${them} buscou a virada, depois de estar ${gap(r.outcome.comeback)} atrás, e fechou em ${s[OTHER[user]]}–${s[user]}.`;
  else if (r.outcome.variant === 'ultimo-segundo') p1 += ` O jogo só se decidiu nos segundos finais: ${mine ? 'vitória' : 'derrota'} por ${fin}.`;
  else if (r.outcome.variant === 'prorrogacao') p1 += ` O tempo normal terminou empatado, e a prorrogação ${mine ? 'deu a vitória ao seu time' : 'foi do rival'}: ${fin}.`;
  else if (reaction && reaction.title.startsWith('Reação')) p1 += ` ${mine ? 'O rival reagiu no segundo tempo, mas' : 'Seu time reagiu no segundo tempo, mas'} a reação não foi suficiente: ${mine ? 'vitória' : 'derrota'} por ${fin}.`;
  else p1 += ` ${mine ? `${me} venceu por ${fin}` : `${them} venceu por ${s[OTHER[user]]}–${s[user]}`}.`;
  if (run && run.pts >= 10) p1 += ` A maior sequência foi de ${run.pts}–0 para ${names[run.side] === me ? 'seu time' : them}, no ${periodName(run.t)}.`;
  out.push(p1);
  const best = r.players.find((p) => p.side === user);
  const mvp = r.players[0];
  if (best) out.push(`${best.name} ${mvp.id === best.id ? 'foi o MVP' : 'foi o destaque do seu time'}, com ${best.stats.pts} pontos, ${plural(best.stats.reb, 'rebote', 'rebotes')} e ${plural(best.stats.ast, 'assistência', 'assistências')}${best.tags.find((t) => /double/.test(t)) ? ` (${best.tags.find((t) => /double/.test(t)).toLowerCase()})` : ''}.${mvp.id !== best.id ? ` Pelo rival, ${mvp.name} foi o MVP: ${mvp.stats.pts} pontos.` : ''}`);
  const why = reasons(r.teamStats, winner, [
    ['fg', (d) => d >= 5, (w, l) => `acertou mais arremessos (${w.toLocaleString('pt-BR')}% contra ${l.toLocaleString('pt-BR')}%)`],
    ['reb', (d) => d >= 6, (w, l) => `pegou mais rebotes (${w} a ${l})`],
    ['tp', (d) => d >= 8, (w, l) => `foi melhor de três (${w.toLocaleString('pt-BR')}% contra ${l.toLocaleString('pt-BR')}%)`],
    ['tov', (d) => d <= -4, (w, l) => `perdeu menos bolas (${w} contra ${l})`],
    ['paint', (d) => d >= 10, (w, l) => `dominou o garrafão (${w} a ${l} pontos)`],
  ]);
  if (why.length) out.push(`${winner === user ? 'Seu time' : them} ${joinPt(why)}.`);
  return out;
}

function reasons(stats, winner, rules) {
  if (!winner) return [];
  const out = [];
  for (const [key, ok, txt] of rules) {
    const s = stats.find((x) => x.key === key);
    if (!s || s.h == null || s.a == null) continue;
    const w = winner === 'home' ? s.h : s.a, l = winner === 'home' ? s.a : s.h;
    if (ok(w - l)) out.push(txt(w, l));
  }
  return out.slice(0, 2);
}
const joinPt = (list) => (list.length <= 1 ? list.join('') : `${list.slice(0, -1).join(', ')} e ${list.at(-1)}`);

// ---------------------------------------------------------------------------------- futebol
function football(match, user) {
  const cards = match.cards ?? {};
  const nm = (id) => cards[id]?.player_name ?? '—';
  // o motor do futebol devolve 'draw' no empate da liga: aqui o empate é null (sem time vencedor)
  const winner = ['home', 'away'].includes(match.winner) ? match.winner : (match.score.home > match.score.away ? 'home' : match.score.away > match.score.home ? 'away' : null);
  const pen = match.penalties ? { home: match.penalties.home, away: match.penalties.away } : null;
  const T = () => ({ goals: 0, shots: 0, on: 0, saves: 0, blocked: 0, corners: 0, yel: 0, red: 0 });
  const team = { home: T(), away: T() };
  const P = {};
  const seen = (id, sd, pos, from) => (P[id] ??= { id, side: sd, pos, from, to: 90, goals: 0, ast: 0, shots: 0, on: 0, saves: 0, yel: 0, red: 0, conceded: 0 });
  for (const sd of ['h', 'a']) for (const [id, pos] of match.start?.[sd] ?? []) seen(id, S[sd], pos, 0);
  const goals = [];
  const plays = (match.plays ?? []).filter((p) => p.k !== 'pen');
  for (const p of plays) {
    const sd = S[p.s], opp = OTHER[sd];
    if (p.k === 'goal') {
      team[sd].goals++; team[sd].shots++; team[sd].on++;
      const x = P[p.id] ?? seen(p.id, sd, cards[p.id]?.position ?? '', 0); x.goals++; x.shots++; x.on++;
      if (p.ast) (P[p.ast] ?? seen(p.ast, sd, cards[p.ast]?.position ?? '', 0)).ast++;
      goals.push({ m: p.m, side: sd, id: p.id, ast: p.ast ?? null, sc: p.sc });
    } else if (p.k === 'chance') {
      team[sd].shots++; if (P[p.id]) P[p.id].shots++;
      if (p.res === 'defesa') { team[sd].on++; team[opp].saves++; if (P[p.id]) P[p.id].on++; if (p.gk && P[p.gk]) P[p.gk].saves++; }
      if (p.res === 'bloqueio') team[sd].blocked++;
      if (p.corner) team[sd].corners++;
    } else if (p.k === 'yel') { team[sd].yel++; if (P[p.id]) P[p.id].yel++; }
    else if (p.k === 'red') { team[sd].red++; if (P[p.id]) { P[p.id].red++; P[p.id].to = p.m; } }
    else if (p.k === 'sub') { if (P[p.out]) P[p.out].to = p.m; seen(p.id, sd, P[p.out]?.pos ?? cards[p.id]?.position ?? '', p.m); }
  }
  // gols sofridos com o goleiro em campo
  for (const g of goals) for (const x of Object.values(P)) if (x.side === OTHER[g.side] && x.pos === 'GOL' && x.from <= g.m && x.to >= g.m) x.conceded++;
  const flow = scoreFlow(goals.map((g) => ({ t: g.m, sc: g.sc })));
  const lastTake = flow.lastTakeover;
  const late = winner && !pen && lastTake?.side === winner && lastTake.t >= 85 ? 90 - lastTake.t : null;
  const outcome = outcomeOf({ winner, user, score: match.score, overtime: 0, penalties: pen, comeback: winner ? flow.maxDeficit[winner] : 0, clutch: late, unit: 'gols' });
  if (outcome.variant === 'ultimo-segundo') outcome.label = outcome.kind === 'win' ? 'Vitória no fim' : 'Derrota no fim';

  const players = Object.values(P).map((x) => {
    const c = cards[x.id] ?? {};
    const min = Math.max(0, x.to - x.from);
    const clean = x.pos === 'GOL' && x.conceded === 0 && min >= 60;
    const index = 3 * x.goals + 2 * x.ast + 0.8 * x.saves + 0.3 * x.on + (clean ? 2 : 0) - 0.5 * x.yel - 3 * x.red;
    const tags = [];
    if (x.goals >= 3) tags.push(x.goals === 3 ? 'Hat-trick' : `${x.goals} gols`); else if (x.goals === 2) tags.push('Dois gols');
    if (x.goals && x.ast) tags.push('Gol e assistência'); else if (x.ast >= 2) tags.push(`${x.ast} assistências`);
    if (clean) tags.push('Sem sofrer gols');
    if (x.saves >= 4) tags.push(`${x.saves} defesas`);
    if (x.red) tags.push('Expulso');
    return { id: x.id, side: x.side, name: nm(x.id), pos: x.pos, ovr: c.overall ?? null, min,
      stats: { goals: x.goals, ast: x.ast, shots: x.shots, on: x.on, saves: x.saves, yel: x.yel, red: x.red },
      index: Math.round((index + (x.side === winner ? 0.5 : 0) + (c.overall ?? 60) / 1000) * 10) / 10, tags };
  }).filter((p) => p.min > 0 || p.stats.goals || p.stats.red);
  const hl = highlights(players, user, winner, [
    ['scorer', 'Artilheiro', (p) => p.stats.goals, (p) => plural(p.stats.goals, 'gol', 'gols')],
    ['assist', 'Garçom', (p) => p.stats.ast, (p) => plural(p.stats.ast, 'assistência', 'assistências')],
    ['defense', 'Goleiro', (p) => (p.pos === 'GOL' ? p.stats.saves + 0.01 : 0), (p) => plural(p.stats.saves, 'defesa', 'defesas')],
  ]);
  const line = (p) => (p.pos === 'GOL' ? [['DEF', p.stats.saves], ['GS', P[p.id]?.conceded ?? 0], ['MIN', p.min]] : [['GOL', p.stats.goals], ['AST', p.stats.ast], ['FIN', p.stats.shots], ['MIN', p.min]]);

  const H = team.home, A = team.away;
  const teamStats = [
    { key: 'goals', label: 'Gols', h: match.score.home, a: match.score.away },
    { key: 'shots', label: 'Finalizações', h: H.shots, a: A.shots, est: true },
    { key: 'on', label: 'No alvo', h: H.on, a: A.on, est: true },
    { key: 'saves', label: 'Defesas', h: H.saves, a: A.saves, est: true },
    { key: 'blocked', label: 'Chutes bloqueados', h: H.blocked, a: A.blocked, est: true },
    { key: 'corners', label: 'Escanteios', h: H.corners, a: A.corners, est: true },
    { key: 'yel', label: 'Cartões amarelos', h: H.yel, a: A.yel, low: true },
    { key: 'red', label: 'Cartões vermelhos', h: H.red, a: A.red, low: true },
  ];
  if (pen) teamStats.splice(1, 0, { key: 'pen', label: 'Pênaltis', h: pen.home, a: pen.away });

  const half1 = goals.filter((g) => g.m <= 45);
  const hs = [half1.filter((g) => g.side === 'home').length, half1.filter((g) => g.side === 'away').length];
  const periods = { labels: ['1º T', '2º T', ...(pen ? ['Pên.'] : [])], home: [hs[0], match.score.home - hs[0], ...(pen ? [pen.home] : [])], away: [hs[1], match.score.away - hs[1], ...(pen ? [pen.away] : [])] };

  const moments = [];
  if (winner && !pen && goals.length) {
    // gol da vitória: o que pôs o vencedor na frente pela última vez
    const g = goals.filter((x) => x.side === winner).find((x) => x.sc[winner === 'home' ? 0 : 1] === match.score[OTHER[winner]] + 1);
    if (g) moments.push({ kind: 'winner', title: `Gol da vitória — ${g.m}'`, score: g.sc, text: `Gol de ${nm(g.id)}${g.ast ? `, com assistência de ${nm(g.ast)}` : ''}, que deixou ${match[winner].name} na frente de vez.`, player: g.id });
  }
  if (outcome.variant === 'virada') moments.push({ kind: 'comeback', title: 'Virada', score: null, text: `${match[winner].name} esteve ${plural(outcome.comeback, 'gol', 'gols')} atrás e virou.` });
  const reds = plays.filter((p) => p.k === 'red');
  for (const r of reds.slice(0, 1)) {
    const sd = S[r.s], after = goals.filter((g) => g.m >= r.m);
    const gFor = after.filter((g) => g.side === OTHER[sd]).length;
    moments.push({ kind: 'red', title: `Expulsão aos ${r.m}'`, score: null, text: `${nm(r.id)} recebeu o vermelho; ${match[sd].name} jogou com um a menos${gFor ? ` e sofreu ${plural(gFor, 'gol', 'gols')} depois disso` : ''}.` });
  }
  if (pen) {
    const kicks = (match.plays ?? []).filter((p) => p.k === 'pen');
    const lastMiss = [...kicks].reverse().find((p) => !p.goal);
    moments.push({ kind: 'pens', title: 'Disputa de pênaltis', score: [pen.home, pen.away], text: `${match.score.home}–${match.score.away} no tempo normal.${lastMiss ? ` ${nm(lastMiss.id)} perdeu a cobrança decisiva.` : ''}`,
      bars: [{ label: 'Convertidos', h: pen.home, a: pen.away }] });
  }
  const shotEdge = winner && teamStats.find((x) => x.key === 'shots');
  if (!moments.length && winner && shotEdge) moments.push({ kind: 'steady', title: 'Mais perigoso', score: null, text: `${match[winner].name} finalizou ${winner === 'home' ? H.shots : A.shots} vezes contra ${winner === 'home' ? A.shots : H.shots}.`, bars: [{ label: 'Finalizações', h: H.shots, a: A.shots }] });
  if (!winner) moments.push({ kind: 'draw', title: 'Tudo igual', score: [match.score.home, match.score.away], text: goals.length ? `Os dois times marcaram ${plural(match.score.home, 'vez', 'vezes')}.` : 'Nenhum time conseguiu marcar.', bars: [{ label: 'Finalizações', h: H.shots, a: A.shots }] });

  const timeline = [...(match.plays ?? [])].filter((p) => ['goal', 'yel', 'red', 'sub', 'inj', 'pen'].includes(p.k) || (p.k === 'chance' && p.res === 'defesa'))
    .map((p) => ({ when: p.k === 'pen' ? 'Pên.' : `${p.m}'`, side: S[p.s], kind: p.k === 'chance' ? 'save' : p.k, sc: p.sc ?? null,
      text: p.k === 'goal' ? `Gol de ${nm(p.id)}${p.ast ? ` (assist. ${nm(p.ast)})` : ''}` : p.k === 'yel' ? `Amarelo para ${nm(p.id)}` : p.k === 'red' ? `Vermelho para ${nm(p.id)}`
        : p.k === 'sub' ? `Entra ${nm(p.id)}, sai ${nm(p.out)}` : p.k === 'inj' ? `${nm(p.id)} se lesiona` : p.k === 'pen' ? `${nm(p.id)} ${p.goal ? 'converte' : 'perde'} o pênalti` : `Defesa de ${p.gk ? nm(p.gk) : 'goleiro'} em chute de ${nm(p.id)}` }));

  const res = { sport: 'football', user, names: { home: match.home.name, away: match.away.name }, score: match.score, penalties: pen, winner, outcome, periods,
    moments: moments.slice(0, 3), teamStats, players: players.sort((a, b) => b.index - a.index), highlights: hl, line, timeline, flow,
    notes: ['Finalizações, defesas, bloqueios e escanteios vêm da camada de chances do motor: estimativa do modelo, não dado oficial.',
      'Posse de bola, passes, gols esperados, faltas e impedimentos não são calculados pelo motor e por isso não aparecem.',
      'Índice do jogo = 3·gols + 2·assistências + 0,8·defesas + 0,3·chutes no alvo + 2 se o goleiro não sofreu gol − cartões.'] };
  res.summary = fbSummary(res, match, goals, nm);
  return res;
}

function fbSummary(r, match, goals, nm) {
  const { winner, user, names } = r;
  const them = names[OTHER[user]];
  const s = match.score, mine = winner === user;
  const out = [];
  const list = (sd) => goals.filter((g) => g.side === sd).map((g) => `${nm(g.id)} (${g.m}')`);
  let p1;
  if (r.penalties) p1 = `Empate em ${s.home}–${s.away} no tempo normal e decisão nos pênaltis: ${mine ? 'seu time venceu' : `${them} venceu`} por ${r.penalties[user === 'home' ? 'home' : 'away']}–${r.penalties[OTHER[user]]}${mine ? '' : ' contra seu time'}.`;
  else if (!winner) p1 = goals.length ? `Empate em ${s.home}–${s.away}.` : 'Empate sem gols.';
  else if (r.outcome.variant === 'virada') p1 = `${mine ? 'Seu time' : them} saiu atrás e virou: ${s[winner]}–${s[OTHER[winner]]}.`;
  else if (r.outcome.variant === 'ultimo-segundo') p1 = `O gol da vitória ${mine ? 'do seu time' : `de ${them}`} saiu no fim: ${s[winner]}–${s[OTHER[winner]]}.`;
  else p1 = `${mine ? 'Vitória do seu time' : `Derrota para ${them}`} por ${s[user]}–${s[OTHER[user]]}.`;
  const gm = list(user), gt = list(OTHER[user]);
  if (gm.length) p1 += ` Gols do seu time: ${joinPt(gm)}.`;
  if (gt.length) p1 += ` Do rival: ${joinPt(gt)}.`;
  out.push(p1);
  const best = r.players.find((p) => p.side === user);
  const mvp = r.players[0];
  if (best) {
    const bits = [best.stats.goals ? plural(best.stats.goals, 'gol', 'gols') : null, best.stats.ast ? plural(best.stats.ast, 'assistência', 'assistências') : null, best.pos === 'GOL' ? plural(best.stats.saves, 'defesa', 'defesas') : null].filter(Boolean);
    out.push(`${best.name} ${mvp.id === best.id ? 'foi o MVP' : 'foi o destaque do seu time'}${bits.length ? `, com ${joinPt(bits)}` : ''}.${mvp.id !== best.id ? ` O MVP foi ${mvp.name}, do rival.` : ''}`);
  }
  const why = reasons(r.teamStats, winner, [
    ['shots', (d) => d >= 5, (w, l) => `finalizou mais (${w} a ${l})`],
    ['on', (d) => d >= 3, (w, l) => `acertou mais o alvo (${w} a ${l})`],
  ]);
  if (why.length && !r.penalties) out.push(`${winner === user ? 'Seu time' : them} ${joinPt(why)} (estimativa do modelo).`);
  return out;
}
