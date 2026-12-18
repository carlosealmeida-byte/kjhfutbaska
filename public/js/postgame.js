// Pós-jogo (Prompt Master, Entrega 5): sequência curta de momentos — apito/buzina, resultado,
// momento decisivo, números que explicam o jogo, destaque individual com a carta — e depois o
// resumo interativo em abas (Resumo, Estatísticas, Jogadores, Momentos, Duplas, Progresso).
// O placar fica no alto o tempo todo. Tudo vem de analyzeMatch (postgame-model.js), que só lê o
// que a simulação gravou.
import { renderCard } from './card.js';
import { analyzeMatch } from './postgame-model.js';
import { prefs, reducedMotion } from './prefs.js';
import { mixer, playSound } from './audio.js';

const COLORS = { football: { mine: '#20d695', other: '#ff7935' }, basketball: { mine: '#ff7935', other: '#20d695' } };
const PACE = { normal: 1, rapido: 0.5 };
const SLUG = { football: 'futebol', basketball: 'basquete' };
const fmtN = (v) => (v == null ? '–' : typeof v === 'number' ? v.toLocaleString('pt-BR') : v);

/**
 * extras.duos: () => Node | null (painel das duplas do basquete, montado por squad.js).
 * onDone(): chamado por "Continuar".
 */
export function postgame({ el, profiles, match, userSide = 'home', reward = null, onDone, extras = {} }) {
  const r = analyzeMatch(match, userSide);
  const sport = r.sport;
  const cards = match.cards ?? {};
  const col = COLORS[sport];
  const tc = (sd) => (sd === userSide ? col.mine : col.other);
  const pace = reducedMotion() || prefs().postgame === 'direto' ? 0 : PACE[prefs().postgame] ?? 1;
  const timers = new Set();
  const later = (ms, fn) => { const id = setTimeout(() => { timers.delete(id); fn(); }, ms); timers.add(id); };
  const clearTimers = () => { for (const id of timers) clearTimeout(id); timers.clear(); };
  const card = (id, size) => { const c = cards[id]; if (!c) return null; try { return renderCard(c, profiles.for(c.rarity), { size, still: size < 120 }); } catch { return null; } };

  // ---------------------------------------------------------------- placar (fica o tempo todo)
  const team = (sd) => el('div', { class: `ar-team ${sd === 'home' ? 'h' : 'a'}${sd === r.winner ? ' won' : ''}`, style: `--tc:${tc(sd)}` }, el('span', { class: 'ar-name' }, r.names[sd]));
  const sc = { home: el('b', { class: 'ar-sc pgm-sc' }, String(r.score.home)), away: el('b', { class: 'ar-sc pgm-sc' }, String(r.score.away)) };
  const midSub = r.penalties ? `Pên. ${r.penalties.home}–${r.penalties.away}` : match.overtime ? `Prorr.${match.overtime > 1 ? ` ×${match.overtime}` : ''}` : '';
  const board = el('div', { class: 'ar-board pgm-board', role: 'group', 'aria-label': 'Placar final' }, team('home'), sc.home,
    el('div', { class: 'ar-mid' }, el('span', { class: 'ar-per' }, 'Final'), midSub ? el('span', { class: 'pgm-midsub' }, midSub) : null), sc.away, team('away'));
  const stage = el('div', { class: 'pgm-stage' });
  const nextBtn = el('button', { type: 'button', class: 'ar-btn', onclick: () => next() }, 'Próximo');
  const allBtn = el('button', { type: 'button', class: 'ar-btn wide', onclick: () => summary() }, 'Ver resumo');
  const ctrl = el('div', { class: 'ar-ctrl pgm-ctrl' }, nextBtn, allBtn);
  const dots = el('ol', { class: 'pgm-dots', 'aria-hidden': 'true' });
  const root = el('section', { class: `ar pgm ${sport === 'football' ? 'fb' : 'bk'} ${r.outcome.kind}`, role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Fim de jogo', tabindex: '-1' },
    el('header', { class: 'ar-top' }, el('span', { class: 'ar-brand' }, 'Draft Rivals'), el('span', { class: 'ar-live final' }, el('i'), 'Fim de jogo')),
    el('div', { class: 'ar-boardwrap' }, board), stage, el('div', { class: 'pgm-bottom' }, dots, ctrl));
  document.body.append(root);
  root.focus();

  // ---------------------------------------------------------------- peças
  /** Número que sobe até o valor (ou aparece direto, sem movimento). */
  const counter = (v, cls = '') => {
    const b = el('b', { class: `pgm-num ${cls}` }, fmtN(v));
    if (pace && typeof v === 'number' && v !== 0) {
      b.textContent = '0';
      const t0 = performance.now(), dur = 700 * pace + 200, dec = !Number.isInteger(v);
      const step = (now) => { const k = Math.min(1, (now - t0) / dur), e = 1 - (1 - k) ** 3; b.textContent = fmtN(dec ? Math.round(v * e * 10) / 10 : Math.round(v * e)); if (k < 1 && b.isConnected) requestAnimationFrame(step); else b.textContent = fmtN(v); };
      requestAnimationFrame(step);
    }
    return b;
  };
  /** Barra comparativa: casa à esquerda, fora à direita, cada uma do tamanho da sua parte. */
  const bar = (s) => {
    const h = Number(s.h ?? 0), a = Number(s.a ?? 0), tot = h + a || 1;
    const lead = s.h == null || s.a == null || h === a ? null : (s.low ? h < a : h > a) ? 'home' : 'away';
    const fill = (sd, v) => el('i', { class: `pgm-fill ${sd}${lead === sd ? ' ahead' : ''}`, style: `--tc:${tc(sd)};--w:${(v / tot).toFixed(3)}` });
    return el('div', { class: 'pgm-bar' },
      el('div', { class: 'pgm-bar-top' }, el('span', { class: lead === 'home' ? 'ahead' : null }, counter(s.h), s.pct && s.h != null ? '%' : '', s.sub ? el('small', {}, ` ${s.sub[0]}`) : null),
        el('span', { class: 'pgm-bar-label' }, s.label, s.est ? el('sup', { title: 'Estimativa do modelo' }, '*') : null),
        el('span', { class: lead === 'away' ? 'ahead' : null }, s.sub ? el('small', {}, `${s.sub[1]} `) : null, counter(s.a), s.pct && s.a != null ? '%' : '')),
      el('div', { class: 'pgm-bar-track' }, fill('home', h), fill('away', a)));
  };
  const periodsTable = (progressive = false) => el('table', { class: 'pgm-periods' },
    el('tr', {}, el('th', {}), ...r.periods.labels.map((l) => el('th', {}, l)), el('th', {}, 'Total')),
    ...['home', 'away'].map((sd) => el('tr', { class: sd === userSide ? 'me' : null }, el('td', { class: 'pgm-tn', style: `--tc:${tc(sd)}` }, r.names[sd]),
      ...r.periods[sd].map((v, i) => el('td', { class: progressive && pace ? 'pgm-cell' : null, style: progressive && pace ? `--d:${(i * 140 * pace + 300).toFixed(0)}ms` : null }, v)),
      el('td', {}, el('b', {}, r.score[sd])))));
  const statLine = (p) => el('div', { class: 'pgm-line' }, r.line(p).map(([k, v]) => el('div', {}, counter(v), el('small', {}, k))));

  // ---------------------------------------------------------------- cenas
  const top = r.highlights.find((h) => h.role === 'mvp');
  const mvp = top && r.players.find((p) => p.id === top.id);
  const keyStats = (sport === 'basketball' ? ['fg', 'tp', 'reb', 'ast', 'tov'] : ['shots', 'on', 'saves', 'corners', 'yel'])
    .map((k) => r.teamStats.find((s) => s.key === k)).filter(Boolean);
  const scenes = [
    { id: 'final', ms: 1100, make: () => el('div', { class: 'pgm-scene pgm-whistle' }, el('div', { class: 'pgm-stripe' }, sport === 'football' ? 'Apito final' : 'Fim de jogo')) },
    { id: 'result', ms: 2600, make: () => el('div', { class: 'pgm-scene pgm-result' },
      el('small', { class: 'pgm-kicker' }, 'Fim de jogo'),
      el('h2', { class: 'pgm-score' }, el('span', {}, r.names.home), counter(r.score.home, 'big'), el('i', {}, '×'), counter(r.score.away, 'big'), el('span', {}, r.names.away)),
      outcomeEl(), periodsTable(true)) },
    ...r.moments.slice(0, sport === 'basketball' ? 2 : 1).map((m, i) => ({ id: `moment${i}`, ms: 2400, make: () => momentScene(m) })),
    { id: 'stats', ms: 2300, make: () => el('div', { class: 'pgm-scene pgm-keystats' }, el('small', { class: 'pgm-kicker' }, 'Os números do jogo'), el('div', { class: 'pgm-bars' }, keyStats.map(bar)),
      keyStats.some((s) => s.est) ? el('p', { class: 'muted small' }, '* estimativa do modelo, não dado oficial') : null) },
    ...(mvp ? [{ id: 'star', ms: 2600, make: () => el('div', { class: 'pgm-scene pgm-star' },
      el('div', { class: 'pgm-star-card' }, card(mvp.id, 230)),
      el('div', { class: 'pgm-star-txt' }, el('small', { class: 'pgm-kicker' }, mvp.side === userSide ? 'MVP da partida · seu time' : 'MVP da partida · rival'),
        el('h2', {}, mvp.name), statLine(mvp),
        mvp.tags.length ? el('ul', { class: 'pgm-tags' }, mvp.tags.map((t) => el('li', {}, t))) : null)) }] : []),
  ];
  function outcomeEl() {
    return el('p', { class: `pgm-outcome ${r.outcome.kind} ${r.outcome.variant ?? ''}` }, el('b', {}, r.outcome.title),
      r.outcome.label.toUpperCase() !== r.outcome.title ? el('span', {}, r.outcome.label) : null);
  }
  function momentScene(m) {
    return el('div', { class: `pgm-scene pgm-moment ${m.kind}` }, el('small', { class: 'pgm-kicker' }, 'Momento decisivo'),
      el('h2', { class: 'pgm-mtitle' }, m.title),
      m.score ? el('p', { class: 'pgm-mscore' }, el('span', {}, r.names.home), counter(m.score[0], 'big'), el('i', {}, '×'), counter(m.score[1], 'big'), el('span', {}, r.names.away)) : null,
      el('p', { class: 'pgm-mtext' }, m.text),
      m.bars?.length ? el('div', { class: 'pgm-bars' }, m.bars.map((b) => bar({ label: b.label, h: b.h, a: b.a }))) : null,
      m.player ? el('div', { class: 'pgm-mcard' }, card(m.player, 110)) : null);
  }
  for (const s of scenes) dots.append(el('li', { 'data-id': s.id }));

  let at = -1, done = false;
  function show(i) {
    clearTimers();
    at = i;
    const s = scenes[i];
    stage.replaceChildren(s.make());
    dots.querySelectorAll('li').forEach((d, k) => d.classList.toggle('on', k <= i));
    if (s.id === 'final') endSound();
    if (s.id === 'result') playSound('revelacao', 'sfx');
    if (s.id === 'star') playSound('confirmar', 'sfx');
    later(s.ms * pace, () => next());
  }
  function next() { if (done) return; if (at + 1 < scenes.length) show(at + 1); else summary(); }
  function endSound() {
    if (sport === 'football') mixer.play('apito', 'sfx', (a, out) => { const t = a.currentTime; for (const [k, len] of [[0, 0.18], [0.28, 0.18], [0.56, 0.6]]) { const o = a.createOscillator(), g = a.createGain(); o.frequency.value = 2650; g.gain.setValueAtTime(0.0001, t + k); g.gain.exponentialRampToValueAtTime(0.05, t + k + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + k + len); o.connect(g).connect(out); o.start(t + k); o.stop(t + k + len + 0.02); } }, 900);
    else mixer.play('buzina', 'sfx', (a, out) => { const t = a.currentTime, o = a.createOscillator(), g = a.createGain(); o.type = 'sawtooth'; o.frequency.value = 220; g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.06, t + 0.03); g.gain.setValueAtTime(0.06, t + 0.8); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.95); o.connect(g).connect(out); o.start(t); o.stop(t + 1); }, 900);
  }

  // ---------------------------------------------------------------- resumo interativo
  let openTab = null;
  function summary() {
    if (done) return;
    done = true; clearTimers();
    dots.remove();
    const tabs = [
      ['resumo', 'Resumo', resumoTab],
      ['stats', 'Estatísticas', statsTab],
      ['players', 'Jogadores', playersTab],
      ['moments', 'Momentos', momentsTab],
      ...(extras.duos && match.duos && Object.values(match.duos).some((l) => l?.some((d) => d.players?.length)) ? [['duos', 'Duplas', () => extras.duos()]] : []),
      ['progress', 'Progresso', progressTab],
    ];
    const panel = el('div', { class: 'pgm-panel', role: 'tabpanel' });
    const tabBar = el('div', { class: 'pgm-tabs', role: 'tablist' }, tabs.map(([id, label]) => el('button', { type: 'button', role: 'tab', class: 'pgm-tab', 'data-tab': id, onclick: () => openTab(id) }, label)));
    openTab = (id) => {
      for (const b of tabBar.children) { const on = b.dataset.tab === id; b.classList.toggle('on', on); b.setAttribute('aria-selected', String(on)); }
      panel.replaceChildren(tabs.find((t) => t[0] === id)[2]());
      panel.scrollTop = 0;
    };
    stage.replaceChildren(el('div', { class: 'pgm-summary' }, tabBar, panel));
    ctrl.replaceChildren(
      reward != null ? el('span', { class: 'pk-coins' }, el('i', { class: 'coin' }), el('b', {}, `+${fmtN(reward)}`)) : null,
      el('button', { type: 'button', class: 'btn', onclick: () => close(true) }, 'Continuar'));
    ctrl.classList.add('pgm-foot');
    openTab('resumo');
    ctrl.querySelector('.btn').focus();
  }
  function resumoTab() {
    return el('div', { class: 'pgm-resumo' },
      el('div', { class: 'pgm-res-head' }, outcomeEl(), periodsTable()),
      el('div', { class: 'pgm-text' }, r.summary.map((t) => el('p', {}, t))),
      el('div', { class: 'pgm-hl' }, r.highlights.map((h) => {
        const p = r.players.find((x) => x.id === h.id);
        return el('button', { type: 'button', class: `pgm-hl-item${h.side === userSide ? ' me' : ''}`, style: `--tc:${tc(h.side)}`, onclick: () => { openTab('players'); stage.querySelector(`.pgm-ptable tr[data-id="${h.id}"]`)?.click(); } },
          el('small', {}, h.label), card(h.id, 84), el('b', {}, p?.name ?? '—'), el('span', {}, h.value ?? (p ? r.line(p).slice(0, 3).map(([k, v]) => `${v} ${k}`).join(' · ') : '')));
      })));
  }
  function statsTab() {
    const est = r.teamStats.some((s) => s.est);
    return el('div', { class: 'pgm-statsfull' },
      el('div', { class: 'pgm-legend' }, ['home', 'away'].map((sd) => el('span', { style: `--tc:${tc(sd)}` }, el('i'), r.names[sd]))),
      el('div', { class: 'pgm-bars' }, r.teamStats.map(bar)),
      el('div', { class: 'pgm-notes muted small' }, est ? el('p', {}, '* estimativa do modelo, não dado oficial.') : null, r.notes.map((n) => el('p', {}, n))));
  }
  function playersTab() {
    const cols = sport === 'basketball'
      ? [['min', 'MIN'], ['pts', 'PTS'], ['reb', 'REB'], ['ast', 'AST'], ['stl', 'ROU'], ['blk', 'TOC'], ['fg', 'ARR'], ['tpm', '3PT'], ['ft', 'LL'], ['tov', 'PER'], ['pf', 'FAL'], ['index', 'ÍND']]
      : [['min', 'MIN'], ['goals', 'GOL'], ['ast', 'AST'], ['shots', 'FIN'], ['on', 'ALVO'], ['saves', 'DEF'], ['yel', 'AM'], ['red', 'VER'], ['index', 'ÍND']];
    const val = (p, k) => (k === 'min' ? p.min : k === 'index' ? p.index : k === 'ovr' ? p.ovr ?? 0 : p.stats[k]);
    const num = (v) => (typeof v === 'string' ? Number(v.split('/')[0]) : Number(v ?? 0));
    let sortKey = 'index', dir = -1, filter = 'all', selected = null;
    const side = el('aside', { class: 'pgm-side', hidden: true });
    const table = el('table', { class: 'pgm-ptable' });
    const filters = el('div', { class: 'pgm-filter', role: 'group', 'aria-label': 'Filtrar por time' },
      [['all', 'Todos'], [userSide, 'Seu time'], [userSide === 'home' ? 'away' : 'home', 'Rival']].map(([v, t]) => el('button', { type: 'button', class: `ar-btn${v === filter ? ' on' : ''}`, 'data-f': v, onclick: (e) => { filter = v; for (const b of filters.children) b.classList.toggle('on', b === e.currentTarget); paint(); } }, t)));
    function paint() {
      const list = r.players.filter((p) => filter === 'all' || p.side === filter).sort((a, b) => dir * (num(val(a, sortKey)) - num(val(b, sortKey))) || (b.index - a.index));
      const th = (k, t) => el('th', { scope: 'col', class: k === sortKey ? `sorted ${dir < 0 ? 'desc' : 'asc'}` : null, 'aria-sort': k === sortKey ? (dir < 0 ? 'descending' : 'ascending') : null },
        el('button', { type: 'button', onclick: () => { if (sortKey === k) dir = -dir; else { sortKey = k; dir = -1; } paint(); } }, t));
      table.replaceChildren(el('tr', {}, el('th', { scope: 'col' }, 'Jogador'), th('ovr', 'OVR'), cols.map(([k, t]) => th(k, t)), el('th', { scope: 'col' }, 'Destaques')),
        ...list.map((p) => el('tr', { 'data-id': p.id, class: `${p.side === userSide ? 'me' : ''}${p.id === selected ? ' sel' : ''}`, tabindex: '0', onclick: () => pick(p.id), onkeydown: (e) => { if (e.key === 'Enter') pick(p.id); } },
          el('td', { class: 'pgm-pname', style: `--tc:${tc(p.side)}` }, el('span', { class: 'pgm-thumb' }, card(p.id, 34)), el('span', {}, el('b', {}, p.name), el('small', {}, p.pos))),
          el('td', {}, p.ovr ?? '–'), cols.map(([k]) => el('td', { class: k === sortKey ? 'sorted' : null }, fmtN(val(p, k)))),
          el('td', { class: 'pgm-ptags' }, p.tags.slice(0, 2).join(' · ')))));
    }
    function pick(id) {
      selected = id; paint();
      const p = r.players.find((x) => x.id === id);
      side.hidden = false;
      side.replaceChildren(el('button', { type: 'button', class: 'ar-btn pgm-side-x', 'aria-label': 'Fechar painel', onclick: () => { side.hidden = true; selected = null; paint(); } }, '×'),
        card(id, 170), el('h3', {}, p.name), el('p', { class: 'muted small' }, `${r.names[p.side]} · ${p.pos} · OVR ${p.ovr ?? '–'} · ${p.min} min`),
        statLine(p),
        el('dl', { class: 'pgm-dl' }, cols.filter(([k]) => k !== 'min').flatMap(([k, t]) => [el('dt', {}, t), el('dd', {}, fmtN(val(p, k)))])),
        p.tags.length ? el('ul', { class: 'pgm-tags' }, p.tags.map((t) => el('li', {}, t))) : null);
    }
    paint();
    return el('div', { class: 'pgm-players' }, el('div', { class: 'pgm-pmain' }, filters, el('div', { class: 'pgm-tablewrap' }, table)), side);
  }
  function momentsTab() {
    return el('div', { class: 'pgm-moments' },
      el('div', { class: 'pgm-mlist' }, r.moments.map((m) => el('article', { class: `pgm-mcard2 ${m.kind}` }, el('b', {}, m.title), m.score ? el('span', { class: 'pgm-msc' }, `${m.score[0]} × ${m.score[1]}`) : null, el('p', {}, m.text)))),
      el('ol', { class: 'pgm-timeline' }, r.timeline.map((e) => el('li', { class: `${e.kind}${e.side ? ` ${e.side === userSide ? 'me' : 'op'}` : ''}` },
        el('small', {}, e.when || '—'), el('span', {}, e.text), e.sc ? el('b', {}, `${e.sc[0]}–${e.sc[1]}`) : null))));
  }
  function progressTab() {
    return el('div', { class: 'pgm-progress' },
      reward != null ? el('p', { class: 'pgm-reward' }, el('span', { class: 'pk-coins' }, el('i', { class: 'coin' }), el('b', {}, `+${fmtN(reward)}`)), ' créditos por esta partida.') : el('p', { class: 'muted' }, 'Esta partida não dá créditos.'),
      el('p', { class: 'muted' }, 'Missões, conquistas e nível contam esta partida automaticamente.'),
      el('a', { class: 'btn ghost', href: `#/${SLUG[sport]}/progresso`, onclick: () => close(false) }, 'Ver missões e conquistas'));
  }

  // ---------------------------------------------------------------- teclado e saída
  const onKey = (e) => {
    if (e.key === 'Escape') { e.preventDefault(); if (!done) summary(); }
    else if ((e.key === 'Enter' || e.key === 'ArrowRight' || e.key === ' ') && !done) { e.preventDefault(); next(); }
  };
  document.addEventListener('keydown', onKey);
  function close(callDone) {
    clearTimers(); document.removeEventListener('keydown', onKey); root.remove();
    if (callDone) onDone?.();
  }
  if (pace) show(0); else summary();
  return () => close(false);
}
