// Draft de futebol, time da coleção (Squad Builder) e partidas simuladas (Fase 6).
//
// Tudo que é sorteio ou resultado vem do servidor (opções do draft, time da IA, partida).
// Esta tela só mostra: campo com as posições, escolhas, química/overall e o "replay" da
// partida (90 minutos em ~30 s, com "Pular").

import { renderCard } from './card.js';
import { loginPanel } from './packs.js';

const fmt = (n) => Number(n ?? 0).toLocaleString('pt-BR');
const POS_NAME = { GOL: 'Goleiro', ZAG: 'Zagueiro', LD: 'Lateral-direito', LE: 'Lateral-esquerdo', VOL: 'Volante', MC: 'Meio-campista', MEI: 'Meia ofensivo',
  MD: 'Meia-direita', ME: 'Meia-esquerda', PD: 'Ponta-direita', PE: 'Ponta-esquerda', SA: 'Segundo atacante', ATA: 'Centroavante' };
/** replaceChildren sem nulos (el() já ignora nulos nos filhos, replaceChildren não). */
const put = (node, ...kids) => node.replaceChildren(...kids.flat().filter((k) => k != null && k !== false));
const surname = (n = '') => { const p = n.trim().split(/\s+/); return p.length > 1 && p.at(-1).length > 2 ? p.at(-1) : n; };

// ------------------------------------------------------------------ peças visuais
/** Carta compacta para o campo: cores da raridade, foto, overall, posição, nome e química. */
function chip(el, profiles, card, { chem = null, inPos = true, captain = false, pos = null } = {}) {
  const prof = profiles.for(card.rarity);
  const img = card.image?.cutout_url ?? card.image?.url ?? null;
  const box = el('div', { class: `sq-chip${inPos ? '' : ' off'}`, title: `${card.player_name} · ${card.overall} ${card.position}${card.rarity?.name ? ` · ${card.rarity.name}` : ''}${inPos ? '' : ' · fora de posição'}` },
    el('span', { class: 'sq-ovr' }, card.overall),
    el('span', { class: 'sq-pos' }, card.position),
    img ? el('img', { class: 'sq-ph', src: img, alt: '', loading: 'lazy', draggable: 'false' }) : el('span', { class: 'sq-ph none', 'aria-hidden': 'true' }),
    el('span', { class: 'sq-nm' }, surname(card.player_name)),
    chem != null ? el('span', { class: `sq-chem c${chem}`, 'aria-label': `química ${chem} de 3` }, el('i'), el('i'), el('i')) : null,
    captain ? el('span', { class: 'sq-cap', title: 'Capitão' }, 'C') : null,
    !inPos && pos ? el('span', { class: 'sq-warn' }, pos) : null);
  box.style.setProperty('--c1', prof.primaryColor);
  box.style.setProperty('--c2', prof.secondaryColor);
  box.style.setProperty('--c3', prof.accentColor);
  box.style.setProperty('--ink', prof.textColor);
  return box;
}

/** Campo com as 11 posições. slots[i] = id da carta (ou null). */
function pitch(el, profiles, { formation, slots, cards, chemPer = [], inPos = [], captain = null, selected = null, onSlot }) {
  const field = el('div', { class: 'sq-pitch' }, el('div', { class: 'sq-lines', 'aria-hidden': 'true' }, el('i', { class: 'mid' }), el('i', { class: 'circle' }), el('i', { class: 'box top' }), el('i', { class: 'box bot' })));
  formation.slots.forEach((s, i) => {
    const id = slots[i];
    const card = id ? cards[id] : null;
    const key = `s${i}`;
    const b = el('button', { class: `sq-slot${selected === key ? ' sel' : ''}${card ? '' : ' empty'}`, style: `left:${s.x}%;top:${s.y}%`,
      'aria-label': card ? `${s.pos}: ${card.player_name}` : `${POS_NAME[s.pos] ?? s.pos}: vazio`, onclick: () => onSlot?.(key) },
    card ? chip(el, profiles, card, { chem: chemPer[i] ?? null, inPos: inPos[i] ?? true, captain: captain === id, pos: s.pos })
      : el('span', { class: 'sq-plus' }, el('b', {}, '+'), el('small', {}, s.pos)));
    field.append(b);
  });
  return field;
}

function benchRow(el, profiles, { bench, cards, selected = null, onSlot, label = 'Reservas' }) {
  return el('div', { class: 'sq-bench' }, el('span', { class: 'sq-bench-h' }, label),
    el('div', { class: 'sq-bench-list' }, bench.map((id, i) => {
      const key = `b${i}`;
      const card = id ? cards[id] : null;
      return el('button', { class: `sq-slot bench${selected === key ? ' sel' : ''}${card ? '' : ' empty'}`, onclick: () => onSlot?.(key), 'aria-label': card ? `Reserva: ${card.player_name}` : 'Reserva vazia' },
        card ? chip(el, profiles, card) : el('span', { class: 'sq-plus' }, el('b', {}, '+'), el('small', {}, 'RES')));
    })));
}

function statBar(el, s, extra = []) {
  const chemCls = s.chemistry >= 28 ? 'hi' : s.chemistry >= 18 ? 'mid' : 'lo';
  return el('div', { class: 'sq-stats' },
    el('div', { class: 'sq-stat' }, el('small', {}, 'Overall'), el('b', {}, s.rating || '—')),
    el('div', { class: `sq-stat chem ${chemCls}` }, el('small', {}, 'Química'), el('b', {}, `${s.chemistry}`, el('span', {}, '/33')),
      el('div', { class: 'sq-meter' }, el('i', { style: `width:${Math.round((s.chemistry / 33) * 100)}%` }))),
    ...extra);
}

function miniFormation(el, f) {
  return el('div', { class: 'sq-mini' }, f.slots.map((s) => el('i', { style: `left:${s.x}%;top:${s.y}%` })));
}

/** Liga, clube e nação de uma carta (texto). */
const origins = (c) => [c.league?.name, c.team?.name, c.nation?.name].filter(Boolean).join(' · ') || (c.kind === 'legend' ? 'Lenda' : '');

/** Janela por cima da tela. Retorna { box, close }. */
function overlay(el, { tint = null, onClose } = {}) {
  const box = el('div', { class: 'sq-modal-body' });
  const back = el('div', { class: 'sq-modal', role: 'dialog', 'aria-modal': 'true' }, box);
  if (tint) back.style.setProperty('--tint', tint);
  const close = () => { back.remove(); document.removeEventListener('keydown', key); onClose?.(); };
  const key = (e) => { if (e.key === 'Escape') close(); };
  back.addEventListener('click', (e) => { if (e.target === back) close(); });
  document.addEventListener('keydown', key);
  document.body.append(back);
  return { box, close };
}

// ------------------------------------------------------------------ partida
/**
 * Mostra a partida simulada pelo servidor: placar, relógio, linha do tempo, gols e pênaltis.
 * 90 minutos em ~30 s; "Pular" vai direto ao fim. onDone() quando a pessoa fecha.
 */
export function playMatch({ el, profiles, match, userSide = 'home', reward = null, onDone }) {
  const cards = match.cards ?? {};
  const name = (id) => cards[id]?.player_name ?? '—';
  const score = { home: 0, away: 0 };
  const sh = el('b', { class: 'mt-score' }, '0'), sa = el('b', { class: 'mt-score' }, '0');
  const clock = el('span', { class: 'mt-clock' }, "0'");
  const bar = el('div', { class: 'mt-bar' }, el('i', { class: 'mt-fill' }));
  const list = el('ol', { class: 'mt-events' });
  const flash = el('div', { class: 'mt-flash', hidden: true });
  const foot = el('div', { class: 'mt-foot' });
  const skip = el('button', { class: 'btn ghost' }, 'Pular');
  foot.append(skip);
  const head = el('div', { class: 'mt-head' },
    el('div', { class: `mt-team ${userSide === 'home' ? 'me' : ''}` }, el('span', {}, match.home.name), el('small', {}, `Overall ${match.home.rating} · ${match.home.formation}`)),
    el('div', { class: 'mt-board' }, sh, el('span', { class: 'mt-x' }, 'x'), sa),
    el('div', { class: `mt-team away ${userSide === 'away' ? 'me' : ''}` }, el('span', {}, match.away.name), el('small', {}, `Overall ${match.away.rating} · ${match.away.formation}`)));
  const stage = el('div', { class: 'mt-stage' },
    el('div', { class: 'mt-top' }, el('span', { class: 'muted small' }, match.round ?? 'Partida'), clock, el('span', { class: 'muted small' }, 'Partida simulada')),
    head, bar, flash, list, foot);
  const back = el('div', { class: 'sq-modal match', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Partida' }, stage);
  document.body.append(back);
  const fill = bar.querySelector('.mt-fill');

  const icon = { goal: '⚽', sub: '⇄', half: '⏸', end: '⏹', pens: '◎' };
  const addEvent = (e) => {
    const side = e.team ?? null;
    if (e.type === 'goal') {
      score[side] = e.score[side];
      (side === 'home' ? sh : sa).textContent = score[side];
      const c = cards[e.card_id];
      flash.hidden = false;
      flash.className = `mt-flash on ${side === userSide ? 'mine' : 'theirs'}`;
      put(flash, el('b', {}, 'GOL!'), c ? chip(el, profiles, c) : null, el('span', {}, `${name(e.card_id)}${e.assist_id ? ` · assist. ${name(e.assist_id)}` : ''}`));
      clearTimeout(addEvent.t);
      addEvent.t = setTimeout(() => { flash.hidden = true; }, 1400);
      const mark = el('i', { class: `mt-mark t-${side}`, style: `left:${(e.minute / 90) * 100}%`, title: `${e.minute}' ${name(e.card_id)}` });
      bar.append(mark);
    }
    if (e.type === 'end') return;
    list.prepend(el('li', { class: `ev ${e.type}${side ? ` t-${side}` : ''}` }, el('span', { class: 'm' }, `${e.minute}'`), el('span', { class: 'i' }, icon[e.type] ?? '•'),
      el('span', {}, e.type === 'goal' ? `Gol: ${e.text}` : e.text)));
  };

  const events = match.events.filter((e) => e.type !== 'pens');
  let i = 0, start = performance.now(), raf = 0, done = false;
  const DURATION = 30000;
  const finish = () => {
    if (done) return;
    done = true;
    cancelAnimationFrame(raf);
    while (i < events.length) addEvent(events[i++]);
    clock.textContent = "90'";
    fill.style.transform = 'scaleX(1)';
    flash.hidden = true;
    if (match.penalties) {
      list.prepend(el('li', { class: 'ev pens' }, el('span', { class: 'm' }, 'Pên.'), el('span', { class: 'i' }, '◎'),
        el('span', {}, `Pênaltis ${match.penalties.home} x ${match.penalties.away}: `,
          ...match.penalties.kicks.map((k) => el('i', { class: `pk t-${k.team} ${k.goal ? 'in' : 'out'}`, title: `${k.name}: ${k.goal ? 'gol' : 'perdeu'}` })))));
    }
    const res = match.winner === 'draw' ? 'draw' : match.winner === userSide ? 'win' : 'loss';
    const label = { win: 'VITÓRIA', loss: 'DERROTA', draw: 'EMPATE' }[res];
    put(foot, el('div', { class: `mt-result ${res}` }, el('b', {}, label),
      match.penalties ? el('span', {}, ` nos pênaltis (${match.penalties.home} x ${match.penalties.away})`) : null),
    reward != null ? el('span', { class: 'pk-coins' }, el('i', { class: 'coin' }), el('b', {}, `+${fmt(reward)}`)) : null,
    el('button', { class: 'btn', onclick: () => { back.remove(); document.removeEventListener('keydown', onKey); onDone?.(); } }, 'Continuar'));
    foot.querySelector('.btn')?.focus();
  };
  const tick = (t) => {
    const minute = Math.min(90, ((t - start) / DURATION) * 90);
    clock.textContent = `${Math.floor(minute)}'`;
    fill.style.transform = `scaleX(${minute / 90})`;
    while (i < events.length && events[i].minute <= minute) addEvent(events[i++]);
    if (minute >= 90) finish(); else raf = requestAnimationFrame(tick);
  };
  const onKey = (e) => { if (e.key === 'Escape' || e.key === ' ') { e.preventDefault(); if (!done) finish(); } };
  document.addEventListener('keydown', onKey);
  skip.onclick = finish;
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) finish(); else raf = requestAnimationFrame(tick);
}

// ------------------------------------------------------------------ DRAFT
/** deps = { el, api, profiles, frame, view, cleanup, sport, session, toast } */
export async function draftView(deps) {
  const { el, api, profiles, frame, view, sport, session, toast } = deps;
  frame(sport, 'draft');
  if (sport !== 'football') { view.replaceChildren(el('div', { class: 'empty' }, 'O Draft do basquete chega na Fase 7.')); return; }
  if (!session.user) {
    view.replaceChildren(el('div', { class: 'pk-shop' }, el('h2', {}, 'Draft'), await loginPanel({ el, api, session, onDone: () => draftView(deps) })));
    return;
  }
  const { config, current } = await api('/api/football/draft');
  let d = current;
  let selected = null;
  const root = el('section', { class: 'sq-wrap' });
  view.replaceChildren(root);
  const call = async (path, body = {}) => {
    try { d = await api(`/api/drafts/${d.id}/${path}`, { method: 'POST', body }); render(); return d; } catch (e) { toast(e.message); return null; }
  };

  async function intro() {
    const hist = await api('/api/football/drafts?limit=8').catch(() => []);
    const coins = session.progress?.football?.coins ?? 0;
    const start = el('button', { class: 'btn', disabled: coins < config.entry_cost ? true : null, onclick: async () => {
      start.disabled = true;
      try { d = await api('/api/football/draft', { method: 'POST', body: {} }); session.setCoins('football', d.coins); render(); } catch (e) { toast(e.message); start.disabled = false; }
    } }, `Começar draft · ${fmt(config.entry_cost)} moedas`);
    put(root, el('div', { class: 'sq-intro' },
      el('div', {},
        el('h2', {}, 'Draft'),
        el('p', { class: 'muted' }, 'Monte um time com cartas sorteadas na hora: escolha a formação, o capitão e, em cada posição, 1 entre 5 jogadores. Química (clube, liga e nação) e overall contam em campo. Depois, mata-mata contra a IA. As cartas do draft não entram na sua coleção; o prêmio, sim.'),
        el('div', { class: 'row' }, start, coins < config.entry_cost ? el('span', { class: 'muted small' }, 'Moedas insuficientes. Pegue as moedas do dia em Pacotes ou venda repetidas.') : null)),
      el('table', { class: 'sq-rewards' }, el('thead', {}, el('tr', {}, el('th', {}, 'Vitórias'), el('th', {}, 'Prêmio'))),
        el('tbody', {}, config.rewards_by_wins.map((c, w) => el('tr', {}, el('td', {}, w === config.rounds.length ? `${w} · campeão` : `${w}${w ? ` (até ${config.rounds[w - 1].name.toLowerCase()})` : ''}`),
          el('td', {}, el('i', { class: 'coin' }), fmt(c), w === config.rounds.length && config.champion_pack ? ' + pacote Ouro Premium' : '')))))),
    hist.length ? el('div', { class: 'sq-hist' }, el('h3', {}, 'Seus últimos drafts'), el('ul', {}, hist.map((h) => el('li', {},
      el('b', {}, h.status === 'abandoned' ? 'Abandonado' : h.rewards?.champion ? 'Campeão' : `${h.rewards?.wins ?? 0} vitória(s)`),
      ` · overall ${h.summary.rating} · química ${h.summary.chemistry} · ${h.formation?.id ?? ''}`,
      h.rewards?.coins ? el('span', { class: 'muted' }, ` · +${fmt(h.rewards.coins)} moedas`) : null)))) : null);
  }

  function header(extra = []) {
    const s = d.summary;
    return el('div', { class: 'sq-top' }, statBar(el, s, [
      el('div', { class: 'sq-stat' }, el('small', {}, 'Ligas'), el('b', {}, s.leagues)),
      el('div', { class: 'sq-stat' }, el('small', {}, 'Nações'), el('b', {}, s.nations)),
      el('div', { class: 'sq-stat' }, el('small', {}, 'Pontos'), el('b', {}, s.points)),
    ]), el('div', { class: 'row' }, ...extra));
  }

  function chooseFormation() {
    put(root, el('h2', {}, 'Escolha a formação'),
      el('div', { class: 'sq-forms' }, d.formation_options.map((f) => el('button', { class: 'sq-form', onclick: () => call('formation', { formation: f.id }) }, miniFormation(el, f), el('b', {}, f.id)))));
  }

  function optionCard(id, onPick) {
    const c = d.cards[id];
    const card = renderCard(c, profiles.for(c.rarity), { size: 168 });
    return el('button', { class: 'sq-opt', onclick: onPick }, card,
      el('span', { class: 'sq-opt-info' }, el('b', {}, c.player_name), el('small', { class: 'muted' }, origins(c))));
  }

  function chooseCaptain() {
    const best = d.captain_options.map((id) => d.cards[id]).sort((a, b) => b.overall - a.overall)[0];
    put(root, el('div', { class: 'sq-pick-h' }, el('h2', {}, 'Escolha o capitão'), el('span', { class: 'muted' }, `Formação ${d.formation.id}`)),
      el('div', { class: 'sq-opts tinted', style: `--tint:${profiles.for(best.rarity).primaryColor}` }, d.captain_options.map((id) => optionCard(id, () => call('captain', { card_id: id })))));
  }

  async function openSlot(key) {
    if (!d.options[key] && !(await call('options', { slot: key }))) return;
    const ids = d.options[key];
    const best = ids.map((id) => d.cards[id]).sort((a, b) => b.overall - a.overall)[0];
    const pos = key[0] === 's' ? d.formation.slots[Number(key.slice(1))].pos : 'Reserva';
    const m = overlay(el, { tint: profiles.for(best.rarity).primaryColor });
    m.box.append(el('div', { class: 'sq-pick-h' }, el('h2', {}, key[0] === 's' ? `${pos} · ${POS_NAME[pos] ?? ''}` : 'Reserva'),
      el('button', { class: 'btn ghost', onclick: m.close }, 'Voltar ao campo')),
    el('div', { class: 'sq-opts' }, ids.map((id) => optionCard(id, async () => { m.close(); selected = null; await call('pick', { slot: key, card_id: id }); }))));
  }

  async function onSlot(key) {
    const list = key[0] === 's' ? d.slots : d.bench;
    const filled = !!list[Number(key.slice(1))];
    if (selected) {
      if (selected === key) { selected = null; render(); return; }
      const a = selected;
      selected = null;
      await call('swap', { a, b: key });
      return;
    }
    if (filled) { selected = key; render(); return; }
    openSlot(key);
  }

  function building() {
    const s = d.summary;
    const play = el('button', { class: 'btn', disabled: s.filled < 11 ? true : null, onclick: () => call('finish') }, 'Time pronto · jogar');
    const quit = el('button', { class: 'btn danger', onclick: () => { if (confirm('Abandonar este draft? A entrada não é devolvida.')) call('abandon').then(() => { d = null; render(); }); } }, 'Abandonar');
    put(root, header([play, quit]),
      el('p', { class: 'muted small sq-hint' }, selected ? 'Toque em outra posição para trocar os dois de lugar (ou na mesma para cancelar).'
        : s.filled < 11 ? `Toque numa posição vazia para ver ${config.pick_choices} opções. Toque em um jogador para trocá-lo de lugar.`
          : d.bench.some((x) => !x) ? 'Titulares completos. Reservas são opcionais, mas entram no 2º tempo se forem melhores.' : 'Time completo!'),
      el('div', { class: 'sq-field' },
        pitch(el, profiles, { formation: d.formation, slots: d.slots, cards: d.cards, chemPer: s.chem_per, inPos: s.in_position, captain: d.captain, selected, onSlot }),
        benchRow(el, profiles, { bench: d.bench, cards: d.cards, selected, onSlot })));
  }

  function playing() {
    const rounds = config.rounds.map((r, i) => {
      const done = d.rounds[i];
      return el('li', { class: `sq-round ${done ? (done.won ? 'won' : 'lost') : i === d.rounds.length ? 'next' : ''}` },
        el('b', {}, r.name), el('small', {}, done ? `${done.score.home} x ${done.score.away}${done.penalties ? ` (pên. ${done.penalties.home}-${done.penalties.away})` : ''} · IA ${done.opponent.rating}` : `IA ~${r.target}`));
    });
    const next = d.next_round;
    const btn = next && el('button', { class: 'btn', onclick: async () => {
      btn.disabled = true;
      try {
        const r = await api(`/api/drafts/${d.id}/play`, { method: 'POST', body: {} });
        d = r.draft;
        session.setCoins('football', r.coins);
        playMatch({ el, profiles, match: r.match, reward: d.status === 'finished' ? d.rewards?.coins ?? 0 : null, onDone: render });
      } catch (e) { toast(e.message); btn.disabled = false; }
    } }, `Jogar ${next.name.toLowerCase()}`);
    const res = d.rewards;
    put(root, header(btn ? [btn] : []),
      el('ol', { class: 'sq-rounds' }, rounds),
      res ? el('div', { class: `sq-final ${res.champion ? 'champ' : ''}` },
        el('h2', {}, res.champion ? 'Campeão do draft!' : `Fim do draft: ${res.wins} vitória(s)`),
        el('p', {}, el('span', { class: 'pk-coins' }, el('i', { class: 'coin' }), el('b', {}, `+${fmt(res.coins)}`)),
          res.pack ? [' e ', el('b', {}, res.pack.pack_name), ' (as cartas já estão na sua coleção; veja em ', el('a', { href: '#/futebol/pacotes' }, 'Pacotes › histórico'), ')'] : null),
        el('div', { class: 'row' }, el('button', { class: 'btn', onclick: () => { d = null; render(); } }, 'Novo draft'))) : null,
      el('div', { class: 'sq-field' },
        pitch(el, profiles, { formation: d.formation, slots: d.slots, cards: d.cards, chemPer: d.summary.chem_per, inPos: d.summary.in_position, captain: d.captain }),
        benchRow(el, profiles, { bench: d.bench, cards: d.cards })));
  }

  function render() {
    if (!d) return intro();
    if (d.status === 'building' && d.step === 'formation') return chooseFormation();
    if (d.status === 'building' && d.step === 'captain') return chooseCaptain();
    if (d.status === 'building') return building();
    return playing();
  }
  render();
}

// ------------------------------------------------------------------ TIME (Squad Builder)
export async function squadView(deps) {
  const { el, api, profiles, frame, view, sport, session, toast } = deps;
  frame(sport, 'time');
  if (sport !== 'football') { view.replaceChildren(el('div', { class: 'empty' }, 'O time do basquete chega na Fase 7.')); return; }
  if (!session.user) {
    view.replaceChildren(el('div', { class: 'pk-shop' }, el('h2', {}, 'Meu time'), await loginPanel({ el, api, session, onDone: () => squadView(deps) })));
    return;
  }
  let sq = await api('/api/football/squad');
  let selected = null;
  let owned = null; // coleção (carregada quando precisa)
  const root = el('section', { class: 'sq-wrap' });
  view.replaceChildren(root);

  const cardOf = (uc) => (uc ? sq.cards[sq.card_of[uc]] : null);
  const save = async (patch = {}) => {
    try {
      sq = await api('/api/football/squad', { method: 'POST', body: { formation: sq.formation.id, slots: sq.slots, bench: sq.bench, name: sq.name, ...patch } });
    } catch (e) { toast(e.message); sq = await api('/api/football/squad'); }
    render();
  };
  const loadOwned = async () => {
    if (owned) return owned;
    const r = await api('/api/football/collection?limit=500');
    owned = r.cards.filter((x) => x.card).map((x) => ({ uc: x.user_card_ids[0], card: x.card }));
    return owned;
  };

  async function picker(key) {
    const list = await loadOwned();
    const isStarter = key[0] === 's';
    const idx = Number(key.slice(1));
    const pos = isStarter ? sq.formation.slots[idx].pos : null;
    const current = (isStarter ? sq.slots : sq.bench)[idx];
    const inTeam = new Set([...sq.slots, ...sq.bench].filter((u) => u && u !== current).map((u) => cardOf(u)?.player_id));
    let onlyFit = isStarter;
    const q = el('input', { type: 'search', placeholder: 'Buscar jogador' });
    const fitBox = el('input', { type: 'checkbox', checked: onlyFit ? true : null });
    const grid = el('div', { class: 'sq-opts list' });
    const m = overlay(el);
    const draw = () => {
      const term = q.value.trim().toLowerCase();
      const ok = sq.positions_ok[pos] ?? [pos];
      const fits = (c) => !pos || ok.includes(c.position) || (c.alt_positions ?? []).some((p) => ok.includes(p));
      const shown = list.filter(({ card }) => !inTeam.has(card.player_id) && (!onlyFit || fits(card)) && (!term || card.player_name.toLowerCase().includes(term))).slice(0, 60);
      put(grid, ...(shown.length ? shown.map(({ uc, card }) => el('button', { class: 'sq-opt small', onclick: async () => {
        m.close();
        (isStarter ? sq.slots : sq.bench)[idx] = uc;
        sq.cards[card.id] = card;
        sq.card_of[uc] = card.id;
        selected = null;
        await save();
      } }, renderCard(card, profiles.for(card.rarity), { size: 120 }), el('span', { class: 'sq-opt-info' }, el('b', {}, card.player_name), el('small', { class: 'muted' }, `${card.position} · ${origins(card)}`))))
        : [el('div', { class: 'empty' }, list.length ? 'Nenhuma carta da sua coleção serve aqui. Desmarque "só da posição" ou abra pacotes.' : 'Sua coleção de futebol está vazia. Abra pacotes primeiro.')]));
    };
    q.oninput = draw;
    fitBox.onchange = () => { onlyFit = fitBox.checked; draw(); };
    m.box.append(el('div', { class: 'sq-pick-h' }, el('h2', {}, pos ? `${pos} · ${POS_NAME[pos] ?? ''}` : 'Reserva'), el('button', { class: 'btn ghost', onclick: m.close }, 'Fechar')),
      el('div', { class: 'filters' }, q, pos ? el('label', { class: 'small' }, fitBox, ' só da posição') : null,
        current ? el('button', { class: 'btn danger', onclick: async () => { m.close(); (isStarter ? sq.slots : sq.bench)[idx] = null; selected = null; await save(); } }, 'Tirar do time') : null),
      grid);
    draw();
    q.focus();
  }

  async function onSlot(key) {
    const list = key[0] === 's' ? sq.slots : sq.bench;
    const i = Number(key.slice(1));
    if (selected) {
      if (selected === key) { selected = null; picker(key); return; }
      const la = selected[0] === 's' ? sq.slots : sq.bench;
      const ia = Number(selected.slice(1));
      [la[ia], list[i]] = [list[i], la[ia]];
      selected = null;
      await save();
      return;
    }
    if (list[i]) { selected = key; render(); return; }
    picker(key);
  }

  function render() {
    const s = sq.summary;
    const formSel = el('select', { onchange: () => save({ formation: formSel.value }) }, sq.formations.map((f) => el('option', { value: f.id, selected: f.id === sq.formation.id ? true : null }, f.id)));
    const nameIn = el('input', { value: sq.name, maxlength: 40, 'aria-label': 'Nome do time', onchange: () => save({ name: nameIn.value }) });
    const fr = sq.friendly;
    const play = fr.difficulties.map((df) => el('button', { class: 'btn ghost', disabled: s.filled < 11 ? true : null, onclick: async (e) => {
      e.target.disabled = true;
      try {
        const r = await api('/api/football/squad/match', { method: 'POST', body: { difficulty: df.id } });
        session.setCoins('football', r.coins);
        playMatch({ el, profiles, match: r.match, reward: r.match.reward?.coins ?? 0, onDone: async () => { sq = await api('/api/football/squad'); render(); } });
      } catch (err) { toast(err.message); e.target.disabled = false; }
    } }, `Amistoso ${df.name}`, el('small', {}, ` (IA ~${df.target})`)));
    put(root, 
      el('div', { class: 'sq-top' }, statBar(el, s, [el('div', { class: 'sq-stat' }, el('small', {}, 'Titulares'), el('b', {}, `${s.filled}/11`))]),
        el('div', { class: 'row' }, nameIn, el('label', { class: 'small' }, 'Formação ', formSel),
          el('button', { class: 'btn', onclick: async () => { try { sq = await api('/api/football/squad/auto', { method: 'POST', body: { formation: sq.formation.id } }); owned = null; render(); } catch (e) { toast(e.message); } } }, 'Preencher com as melhores'))),
      el('div', { class: 'sq-friendly' }, el('span', { class: 'muted small' }, s.filled < 11 ? 'Escale os 11 titulares para jogar amistosos.'
        : `Amistosos contra a IA: vitória dá ${fr.difficulties.map((x) => `${fmt(x.win)}`).join(' / ')} moedas (fácil / médio / difícil). Partidas com prêmio hoje: ${fr.rewarded_left}.`), ...play),
      el('p', { class: 'muted small sq-hint' }, selected ? 'Toque em outra posição para trocar, ou de novo no mesmo jogador para substituí-lo.' : 'Toque numa posição para escolher uma carta da sua coleção. Salvo automaticamente.'),
      el('div', { class: 'sq-field' },
        pitch(el, profiles, { formation: sq.formation, slots: sq.slots.map((u) => (u ? sq.card_of[u] : null)), cards: sq.cards, chemPer: s.chem_per, inPos: s.in_position, selected, onSlot }),
        benchRow(el, profiles, { bench: sq.bench.map((u) => (u ? sq.card_of[u] : null)), cards: sq.cards, selected, onSlot })));
  }
  render();
}
