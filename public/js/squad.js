// Draft de futebol, time da coleção (Squad Builder) e partidas simuladas (Fase 6).
//
// Tudo que é sorteio ou resultado vem do servidor (opções do draft, time da IA, partida).
// Esta tela só mostra: campo com as posições, escolhas, química/overall e o "replay" da
// partida (90 minutos em ~30 s, com "Pular").

import { renderCard, importedArtOn } from './card.js';
import { loginPanel } from './packs.js';
import { ask } from './ui-dialog.js';
import { reducedMotion, prefs } from './prefs.js';
import { pregame } from './pregame.js';
import { liveArena } from './arena.js';
import { livePitch } from './pitch.js';
import { postgame } from './postgame.js';
import { hasPostgame } from './postgame-model.js';

const fmt = (n) => Number(n ?? 0).toLocaleString('pt-BR');
const POS_NAME = { GOL: 'Goleiro', ZAG: 'Zagueiro', LD: 'Lateral-direito', LE: 'Lateral-esquerdo', VOL: 'Volante', MC: 'Meio-campista', MEI: 'Meia ofensivo',
  MD: 'Meia-direita', ME: 'Meia-esquerda', PD: 'Ponta-direita', PE: 'Ponta-esquerda', SA: 'Segundo atacante', ATA: 'Centroavante',
  PG: 'Armador', SG: 'Ala-armador', SF: 'Ala', PF: 'Ala-pivô', C: 'Pivô' };
/** replaceChildren sem nulos (el() já ignora nulos nos filhos, replaceChildren não). */
export const put = (node, ...kids) => node.replaceChildren(...kids.flat().filter((k) => k != null && k !== false));
const SUFFIX = /^(jr\.?|sr\.?|ii|iii|iv|v)$/i;
export const surname = (n = '') => {
  const p = n.trim().split(/\s+/);
  while (p.length > 1 && SUFFIX.test(p.at(-1))) p.pop(); // "Gary Trent Jr." → "Trent"
  return p.length > 1 && p.at(-1).length > 2 ? p.at(-1) : p.join(' ');
};

// ------------------------------------------------------------------ peças visuais
/** Carta compacta para o campo: cores da raridade, foto, overall, posição, nome e química. */
export function chip(el, profiles, card, { chem = null, inPos = true, captain = false, pos = null } = {}) {
  const prof = profiles.for(card.rarity);
  // Com arte importada (extensão/minhas-cartas) ligada, o campo mostra a própria carta, como no resto do jogo.
  if (card.art?.url && importedArtOn()) {
    return el('div', { class: `sq-chip art${inPos ? '' : ' off'}`, title: `${card.player_name} · ${card.overall} ${card.position}${inPos ? '' : ' · fora de posição'}` },
      el('img', { class: 'sq-art', src: card.art.url, alt: '', loading: 'lazy', draggable: 'false' }),
      chem != null ? el('span', { class: `sq-chem c${chem}`, 'aria-label': `química ${chem} de 3` }, el('i'), el('i'), el('i')) : null,
      captain ? el('span', { class: 'sq-cap', title: 'Capitão' }, 'C') : null,
      !inPos && pos ? el('span', { class: 'sq-warn' }, pos) : null);
  }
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

/** Campo (futebol, 11 posições) ou meia quadra (basquete, quinteto). slots[i] = id da carta (ou null). */
/** A carta joga nesta vaga? (posições aceitas pela vaga contra a principal e as secundárias da carta) */
export const fitsPos = (card, slot) => !!card && !!slot && (slot.ok ?? [slot.pos]).some((p) => p === card.position || (card.alt_positions ?? []).includes(p));
const cardPositions = (c) => [c.position, ...(c.alt_positions ?? [])].filter(Boolean).join('/');
/**
 * Aviso antes de uma troca que deixa alguém fora de posição (cardAt(key) → carta da vaga).
 * Devolve o texto do aviso ou null quando os dois jogam onde vão ficar.
 */
export function swapWarning(formation, cardAt, a, b) {
  const out = [];
  for (const [from, to] of [[a, b], [b, a]]) {
    if (to[0] !== 's') continue;
    const card = cardAt(from), slot = formation.slots[Number(to.slice(1))];
    if (card && !fitsPos(card, slot)) out.push(`${card.player_name} não joga de ${slot.pos} (a carta é ${cardPositions(card)})`);
  }
  return out.length ? `${out.join('; ')}. Vai jogar fora de posição, rendendo menos. Trocar mesmo assim?` : null;
}
let attrNames = {};
/** Estatísticas da carta (toque longo ou botão direito): a carta grande, posições e todos os atributos. */
export async function showCardStats(el, profiles, card) {
  if (!card) return;
  const sport = card.sport ?? (card.attributes?.pace != null || card.attributes?.diving != null ? 'football' : 'basketball');
  attrNames[sport] ??= await fetch(`/api/${sport}/attributes`).then((r) => r.json()).then((cat) =>
    Object.fromEntries(Object.values(cat.attribute_sets ?? {}).flat().map((a) => [a.key, a.name]))).catch(() => ({}));
  const names = attrNames[sport] ?? {};
  const m = overlay(el, { tint: profiles.for(card.rarity).primaryColor });
  const attrs = Object.entries(card.attributes ?? {}).sort((x, y) => y[1] - x[1]);
  m.box.append(el('div', { class: 'sq-stats-card' },
    el('div', {}, renderCard(card, profiles.for(card.rarity), { size: 230 })),
    el('div', { class: 'sq-stats-list' },
      el('h2', {}, card.player_name),
      el('p', { class: 'muted' }, `OVR ${card.overall} · joga de ${cardPositions(card)}${card.position_from_art ? ' (posição da carta)' : ''}${card.rarity?.name ? ` · ${card.rarity.name}` : ''}`),
      attrs.length ? el('table', { class: 'sq-attr-table' }, attrs.map(([k, v]) => el('tr', {}, el('th', { scope: 'row' }, names[k] ?? k),
        el('td', {}, el('i', { class: 'sq-attr-bar', style: `--v:${Math.max(0, Math.min(99, v))}` })), el('td', {}, el('b', {}, v))))) : el('p', { class: 'muted' }, 'Sem atributos detalhados.'),
      el('button', { class: 'btn', onclick: m.close }, 'Fechar'))));
}
/** Toque longo (meio segundo) ou botão direito abre as estatísticas; o toque curto segue normal. */
function longPress(btn, getCard, el, profiles) {
  let timer = 0, fired = false;
  const start = () => { fired = false; clearTimeout(timer); timer = setTimeout(() => { fired = true; showCardStats(el, profiles, getCard()); }, 550); };
  const stop = () => clearTimeout(timer);
  btn.addEventListener('pointerdown', start); btn.addEventListener('pointerup', stop); btn.addEventListener('pointerleave', stop); btn.addEventListener('pointercancel', stop);
  btn.addEventListener('click', (e) => { if (fired) { e.stopImmediatePropagation(); e.preventDefault(); fired = false; } }, true);
  btn.addEventListener('contextmenu', (e) => { e.preventDefault(); stop(); showCardStats(el, profiles, getCard()); });
  return btn;
}

function pitch(el, profiles, { formation, slots, cards, chemPer = [], inPos = [], captain = null, selected = null, selCard = null, onSlot }) {
  const court = formation.slots.length === 5;
  const field = court
    ? el('div', { class: 'sq-pitch sq-court' }, el('div', { class: 'sq-lines', 'aria-hidden': 'true' }, el('i', { class: 'paint' }), el('i', { class: 'ft' }), el('i', { class: 'arc' }), el('i', { class: 'rim' }), el('i', { class: 'half' })))
    : el('div', { class: 'sq-pitch' }, el('div', { class: 'sq-lines', 'aria-hidden': 'true' }, el('i', { class: 'mid' }), el('i', { class: 'circle' }), el('i', { class: 'box top' }), el('i', { class: 'box bot' })));
  formation.slots.forEach((s, i) => {
    const id = slots[i];
    const card = id ? cards[id] : null;
    const key = `s${i}`;
    // com uma carta selecionada: as vagas onde ela joga acendem e as outras apagam
    const hint = selCard && selected !== key ? (fitsPos(selCard, s) ? ' fit' : ' nofit') : '';
    const b = el('button', { class: `sq-slot${selected === key ? ' sel' : ''}${card ? '' : ' empty'}${hint}`, style: `left:${s.x}%;top:${s.y}%`,
      'aria-label': card ? `${s.pos}: ${card.player_name}` : `${POS_NAME[s.pos] ?? s.pos}: vazio`, onclick: () => onSlot?.(key) },
    card ? chip(el, profiles, card, { chem: court ? null : (chemPer[i] ?? null), inPos: inPos[i] ?? true, captain: captain === id, pos: s.pos })
      : el('span', { class: 'sq-plus' }, el('b', {}, '+'), el('small', {}, s.pos)));
    if (card) longPress(b, () => card, el, profiles);
    field.append(b);
  });
  return field;
}

function benchRow(el, profiles, { bench, cards, selected = null, onSlot, label = 'Reservas' }) {
  return el('div', { class: 'sq-bench' }, el('span', { class: 'sq-bench-h' }, label),
    el('div', { class: 'sq-bench-list' }, bench.map((id, i) => {
      const key = `b${i}`;
      const card = id ? cards[id] : null;
      const b = el('button', { class: `sq-slot bench${selected === key ? ' sel' : ''}${card ? '' : ' empty'}`, onclick: () => onSlot?.(key), 'aria-label': card ? `Reserva: ${card.player_name}` : 'Reserva vazia' },
        card ? chip(el, profiles, card) : el('span', { class: 'sq-plus' }, el('b', {}, '+'), el('small', {}, 'RES')));
      return card ? longPress(b, () => card, el, profiles) : b;
    })));
}

function statBar(el, s, extra = []) {
  // Basquete não tem química (chemistry null): só o overall.
  if (s.chemistry == null) return el('div', { class: 'sq-stats' }, el('div', { class: 'sq-stat' }, el('small', {}, 'Overall'), el('b', {}, s.rating || '—')), ...extra);
  const max = s.chem_max ?? 33;
  const chemCls = s.chemistry >= max * 0.85 ? 'hi' : s.chemistry >= max * 0.55 ? 'mid' : 'lo';
  return el('div', { class: 'sq-stats' },
    el('div', { class: 'sq-stat' }, el('small', {}, 'Overall'), el('b', {}, s.rating || '—')),
    el('div', { class: `sq-stat chem ${chemCls}` }, el('small', {}, 'Química'), el('b', {}, `${s.chemistry}`, el('span', {}, `/${max}`)),
      el('div', { class: 'sq-meter' }, el('i', { style: `width:${Math.round((s.chemistry / max) * 100)}%` }))),
    ...extra);
}

/** Equilíbrio do quinteto (basquete): perímetro, garrafão e defesa. */
function balanceBars(el, b) {
  if (!b) return null;
  return el('div', { class: 'sq-bal' }, [['perimeter', 'Perímetro'], ['paint', 'Garrafão'], ['defense', 'Defesa']].map(([k, name]) =>
    el('div', { class: 'sq-bal-row' }, el('small', {}, name), el('div', { class: 'sq-meter' }, el('i', { style: `width:${b[k]}%` })), el('b', {}, b[k] || '—'))));
}

// Dynamic Duos do quinteto (basquete): a dupla e o que ela ganha quando os dois estão em quadra
const DUO_KEY = { three: 'arremesso de 3', mid: 'meia distância', inside: 'garrafão', ft: 'lance livre', pass: 'passe', handle: 'drible',
  perD: 'defesa de perímetro', intD: 'defesa interior', stl: 'roubo', blk: 'toco', oreb: 'rebote ofensivo', dreb: 'rebote defensivo', dunk: 'enterrada' };
function duoChips(el, duos) {
  if (!duos?.length) return null;
  return el('div', { class: 'sq-duos', title: 'Dupla do Draft Rivals (não é a dupla oficial da carta). Vale enquanto os dois estão em quadra; o overall não muda.' },
    duos.map((d) => el('p', { class: 'sq-duo' }, el('b', {}, `${d.a} e ${d.b}`),
      el('span', {}, ` jogam juntos: +${d.boost} em ${d.keys.map((k) => DUO_KEY[k] ?? k).join(', ')}`),
      d.extras?.length ? el('small', { class: 'sq-duo-extra' }, ` (${d.extras.map((e) => `${e.label}: +${e.boost}`).join(' · ')})`) : null)));
}

function miniFormation(el, f) {
  return el('div', { class: 'sq-mini' }, f.slots.map((s) => el('i', { style: `left:${s.x}%;top:${s.y}%` })));
}

/** Liga, clube e nação de uma carta (texto). */
const origins = (c) => [c.league?.name, c.team?.name, c.nation?.name].filter(Boolean).join(' · ') || (c.kind === 'legend' ? 'Lenda' : '');

/** Janela por cima da tela. Retorna { box, close }. */
export function overlay(el, { tint = null, onClose } = {}) {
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
 * Placar no estilo de transmissão de TV (os dois esportes): faixa com os times, o placar em blocos
 * e, no meio, período + relógio. O seu time leva a cor do esporte; o adversário, cinza.
 */
function scoreBug(el, match, userSide, sport) {
  const sh = el('b', { class: 'tv-sc' }, '0'), sa = el('b', { class: 'tv-sc' }, '0');
  const per = el('span', { class: 'tv-per' }, sport === 'basketball' ? '1º Q' : '1º T');
  const clk = el('span', { class: 'tv-clk' }, sport === 'basketball' ? '12:00' : "0'");
  const live = el('span', { class: 'tv-live' }, el('i'), 'Ao vivo');
  const tm = (side) => el('div', { class: `tv-tm ${side} ${userSide === side ? 'me' : ''}` },
    el('span', { class: 'tv-nm' }, match[side].name), el('small', {}, `OVR ${match[side].rating}`));
  const node = el('div', { class: `tv-bug ${sport === 'basketball' ? 'bk' : 'fb'}`, role: 'group', 'aria-label': 'Placar' },
    el('div', { class: 'tv-row' }, tm('home'), sh, el('div', { class: 'tv-mid' }, per, clk), sa, tm('away')),
    el('div', { class: 'tv-sub' }, el('span', {}, match.round ?? (sport === 'basketball' ? 'Jogo' : 'Partida')), live));
  const bump = (n) => { n.classList.remove('bump'); void n.offsetWidth; n.classList.add('bump'); };
  return {
    node,
    score(h, a) { if (sh.textContent !== String(h)) { sh.textContent = h; bump(sh); } if (sa.textContent !== String(a)) { sa.textContent = a; bump(sa); } },
    clock(period, time) { per.textContent = period; clk.textContent = time; },
    final(label = 'Final') { per.textContent = label; clk.textContent = ''; live.replaceChildren('Encerrado'); node.classList.add('done'); },
  };
}

/**
 * Mostra a partida simulada pelo servidor: placar, relógio, linha do tempo, gols e pênaltis.
 * 90 minutos em ~30 s; "Pular" vai direto ao fim. onDone() quando a pessoa fecha.
 */
export function playMatch({ el, profiles, match, userSide = 'home', reward = null, onDone, instant = false }) {
  // com lance a lance (Prompt Master, Entregas 3 a 5): quadra ou campo animado e, no fim, o pós-jogo.
  // Com movimento reduzido, vai direto ao resumo do pós-jogo.
  if (!instant && hasPostgame(match)) {
    const result = () => postgame({ el, profiles, match, userSide, reward, onDone, extras: { duos: () => duoPanel(el, match, userSide) } });
    if (reducedMotion()) return result();
    const live = () => (match.box ? liveArena({ el, profiles, match, userSide, finish: result }) : livePitch({ el, profiles, match, userSide, finish: result }));
    // pré-jogo (Prompt Master, seção 14): escudos, elencos e titulares; dá para pular ou desligar no Perfil
    if (prefs().pregame && match.home?.players?.length) return pregame({ el, profiles, match, userSide, sport: match.box ? 'basketball' : 'football', onStart: live });
    return live();
  }
  // partidas sem lance a lance (gravadas antes): telas de resultado antigas
  if (match.box) return playGame({ el, profiles, match, userSide, reward, onDone, instant });
  const cards = match.cards ?? {};
  const name = (id) => cards[id]?.player_name ?? '—';
  const score = { home: 0, away: 0 };
  const bug = scoreBug(el, match, userSide, 'football');
  const bar = el('div', { class: 'mt-bar' }, el('i', { class: 'mt-fill' }));
  const list = el('ol', { class: 'mt-events' });
  const flash = el('div', { class: 'mt-flash', hidden: true });
  const foot = el('div', { class: 'mt-foot' });
  const skip = el('button', { class: 'btn ghost' }, 'Pular');
  foot.append(skip);
  const stage = el('div', { class: 'mt-stage' },
    bug.node, el('p', { class: 'mt-forms muted small' }, `${match.home.formation} x ${match.away.formation} · partida simulada`), bar, flash, list, foot);
  const back = el('div', { class: 'sq-modal match', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Partida' }, stage);
  document.body.append(back);
  const fill = bar.querySelector('.mt-fill');

  const icon = { goal: '⚽', sub: '⇄', half: '⏸', end: '⏹', pens: '◎', injury: '✚', yellow: el('i', { class: 'mt-card y', 'aria-label': 'cartão amarelo' }), red: el('i', { class: 'mt-card r', 'aria-label': 'cartão vermelho' }) };
  const addEvent = (e) => {
    const side = e.team ?? null;
    if (e.type === 'goal') {
      score[side] = e.score[side];
      bug.score(score.home, score.away);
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
    if (e.type === 'red') bar.append(el('i', { class: `mt-mark red t-${side}`, style: `left:${(e.minute / 90) * 100}%`, title: `${e.minute}' ${e.text}` }));
    const ic = icon[e.type];
    list.prepend(el('li', { class: `ev ${e.type}${side ? ` t-${side}` : ''}` }, el('span', { class: 'm' }, `${e.minute}'`), el('span', { class: 'i' }, ic instanceof Node ? ic.cloneNode() : ic ?? '•'),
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
    bug.final(match.penalties ? 'Pênaltis' : 'Final');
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
    bug.clock(minute < 45 ? '1º T' : '2º T', `${Math.floor(minute)}'`);
    fill.style.transform = `scaleX(${minute / 90})`;
    while (i < events.length && events[i].minute <= minute) addEvent(events[i++]);
    if (minute >= 90) finish(); else raf = requestAnimationFrame(tick);
  };
  const onKey = (e) => { if (e.key === 'Escape' || e.key === ' ') { e.preventDefault(); if (!done) finish(); } };
  document.addEventListener('keydown', onKey);
  skip.onclick = finish;
  if (instant || reducedMotion()) finish(); else raf = requestAnimationFrame(tick);
}

/** Período e tempo restante a partir dos segundos de jogo (4 × 12 min, prorrogações de 5 min). */
function gameClock(t) {
  if (t <= 2880) {
    const q = Math.min(4, Math.floor(t / 720) + 1);
    const left = q * 720 - t;
    return { label: `${q}º Q`, left };
  }
  const n = Math.floor((t - 2880 - 1e-9) / 300) + 1;
  return { label: `Prorr. ${n}`, left: 2880 + n * 300 - t };
}
const mmss = (sec) => `${String(Math.floor(Math.max(0, sec) / 60)).padStart(2, '0')}:${String(Math.floor(Math.max(0, sec) % 60)).padStart(2, '0')}`;

/** Painel das Dynamic Duos que jogaram juntas (resultado antigo e aba Duplas do pós-jogo). */
function duoPanel(el, match, userSide) {
  const sides = ['home', 'away'].filter((side) => match.duos?.[side]?.some((d) => d.players?.length));
  if (!sides.length) return null;
  return el('section', { class: 'mt-duos', 'aria-label': 'Duplas em quadra' }, el('h4', {}, 'Duplas em quadra'),
    el('p', { class: 'muted small' }, 'Duplas do Draft Rivals: o bônus vale só com os dois em quadra. O overall e a carta não mudam.'),
    sides.flatMap((side) => match.duos[side].filter((d) => d.players?.length).map((d) => el('div', { class: `mt-duo${side === userSide ? ' me' : ''}` },
      el('b', {}, `${d.a} e ${d.b}`), el('small', {}, `${match[side].name}, +${d.boost}${d.extras?.length ? ` (${d.extras.map((e) => e.label.toLowerCase()).join(' e ')})` : ''}`),
      d.players.map((p) => el('p', {}, el('span', { class: 'mt-duo-name' }, p.name),
        Object.entries(p.values).map(([k, [from, to]]) => el('span', { class: 'mt-duo-val' }, `${DUO_KEY[k] ?? k} `, el('s', {}, from), ' → ', el('b', {}, to)))))))));
}

/** Jogo de basquete simulado pelo servidor: placar, relógio por quarto, parciais, lances e box score. */
function playGame({ el, profiles, match, userSide = 'home', reward = null, onDone, instant = false }) {
  const cards = match.cards ?? {};
  const name = (id) => cards[id]?.player_name ?? '—';
  const bug = scoreBug(el, match, userSide, 'basketball');
  const bar = el('div', { class: 'mt-bar' }, el('i', { class: 'mt-fill' }));
  const total = Math.max(1, match.duration ?? 2880);
  for (let q = 1; q < 4 + (match.overtime ?? 0); q++) {
    const at = q <= 4 ? q * 720 : 2880 + (q - 4) * 300;
    bar.append(el('i', { class: 'mt-q', style: `left:${(at / total) * 100}%` }));
  }
  const qt = el('table', { class: 'mt-quarters' });
  const list = el('ol', { class: 'mt-events' });
  const flash = el('div', { class: 'mt-flash', hidden: true });
  const foot = el('div', { class: 'mt-foot' });
  const skip = el('button', { class: 'btn ghost' }, 'Pular');
  foot.append(skip);
  const stage = el('div', { class: 'mt-stage bk' }, bug.node, bar, qt, flash, list, foot);
  const back = el('div', { class: 'sq-modal match bk', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Jogo' }, stage);
  document.body.append(back);
  const fill = bar.querySelector('.mt-fill');

  const qLabel = (i) => (i < 4 ? `${i + 1}º` : `P${i - 3}`);
  const drawQuarters = (upto) => put(qt,
    el('tr', {}, el('th', {}), ...match.quarters.map((_, i) => el('th', {}, qLabel(i))), el('th', {}, 'Total')),
    ...['home', 'away'].map((side) => el('tr', { class: userSide === side ? 'me' : null }, el('td', {}, match[side].name),
      ...match.quarters.map((q, i) => el('td', {}, i < upto ? q[side] : '')), el('td', {}, el('b')))));
  const paintTotals = (score) => qt.querySelectorAll('tr').forEach((tr, i) => { if (i) tr.lastChild.textContent = score[i === 1 ? 'home' : 'away']; });
  drawQuarters(0);
  paintTotals({ home: 0, away: 0 });

  let quartersDone = 0;
  const show = (e) => {
    if (e.score) { bug.score(e.score.home, e.score.away); paintTotals(e.score); }
    if (e.type === 'quarter') {
      quartersDone++;
      drawQuarters(quartersDone);
      paintTotals(e.score);
    }
    if (e.type === 'end' || (!e.hl && e.type !== 'quarter')) return;
    const side = e.team ?? null;
    if (e.type === 'score' && e.hl) {
      const c = cards[e.card_id];
      flash.hidden = false;
      flash.className = `mt-flash on ${side === userSide ? 'mine' : 'theirs'}`;
      put(flash, el('b', {}, e.pts >= 3 ? `+${e.pts}` : /enterrada/.test(e.text) ? 'ENTERRADA' : `+${e.pts}`), c ? chip(el, profiles, c) : null, el('span', {}, name(e.card_id)));
      clearTimeout(show.t);
      show.t = setTimeout(() => { flash.hidden = true; }, 900);
    }
    const ck = gameClock(e.t);
    list.prepend(el('li', { class: `ev ${e.type === 'score' ? 'goal' : e.type}${side ? ` t-${side}` : ''}` },
      el('span', { class: 'm' }, e.type === 'quarter' ? '—' : `${ck.label} ${mmss(ck.left)}`),
      el('span', { class: 'i' }, { score: '🏀', block: '✋', steal: '⚡', quarter: '⏸', foulout: '⛔' }[e.type] ?? '•'),
      el('span', {}, e.type === 'quarter' ? `${e.text}: ${e.score.home} x ${e.score.away}` : e.text)));
  };

  // Dynamic Duos que jogaram juntas: selo no placar e notas original → com bônus
  const duoOf = (side, id) => (match.duos?.[side] ?? []).find((d) => d.players?.some((p) => p.card_id === id));
  const duoTag = (side, id) => {
    const d = duoOf(side, id);
    return d ? el('span', { class: 'mt-duo-tag', title: `Dupla em quadra: ${d.a} e ${d.b} (+${d.boost})` }, 'Dupla') : null;
  };
  const boxTable = (side) => {
    const rows = Object.entries(match.box[side]).filter(([, b]) => b.min > 0).sort((a, b) => b[1].pts - a[1].pts || b[1].min - a[1].min);
    return el('div', { class: 'mt-box' }, el('h4', {}, match[side].name),
      el('table', {}, el('tr', {}, ...['Jogador', 'MIN', 'PTS', 'REB', 'AST', 'ROU', 'TOC', '3PT', 'FAL'].map((h) => el('th', {}, h))),
        ...rows.map(([id, b]) => el('tr', {}, el('td', {}, el('span', { class: 'mt-pl' }, name(id)), duoTag(side, id)), el('td', {}, b.min), el('td', {}, el('b', {}, b.pts)), el('td', {}, b.reb), el('td', {}, b.ast), el('td', {}, b.stl), el('td', {}, b.blk), el('td', {}, b.tpm), el('td', { class: b.pf >= 6 ? 'foulout' : null, title: b.pf >= 6 ? 'excluído' : null }, b.pf ?? '–')))));
  };

  const events = match.events;
  let i = 0, raf = 0, done = false;
  const start = performance.now();
  const DURATION = 30000;
  const finish = () => {
    if (done) return;
    done = true;
    cancelAnimationFrame(raf);
    while (i < events.length) show(events[i++]);
    bug.final(match.overtime ? 'Final · prorr.' : 'Final');
    fill.style.transform = 'scaleX(1)';
    flash.hidden = true;
    const res = match.winner === userSide ? 'win' : 'loss';
    list.replaceWith(el('div', { class: 'mt-boxes' }, boxTable('home'), boxTable('away')), ...[duoPanel(el, match, userSide)].filter(Boolean));
    put(foot, el('div', { class: `mt-result ${res}` }, el('b', {}, res === 'win' ? 'VITÓRIA' : 'DERROTA'),
      match.overtime ? el('span', {}, ` na prorrogação${match.overtime > 1 ? ` (${match.overtime}×)` : ''}`) : null),
    reward != null ? el('span', { class: 'pk-coins' }, el('i', { class: 'coin' }), el('b', {}, `+${fmt(reward)}`)) : null,
    el('button', { class: 'btn', onclick: () => { back.remove(); document.removeEventListener('keydown', onKey); onDone?.(); } }, 'Continuar'));
    foot.querySelector('.btn')?.focus();
  };
  const tick = (now) => {
    const t = Math.min(total, ((now - start) / DURATION) * total);
    const ck = gameClock(t);
    bug.clock(ck.label, mmss(ck.left));
    fill.style.transform = `scaleX(${t / total})`;
    while (i < events.length && events[i].t <= t) show(events[i++]);
    if (t >= total) finish(); else raf = requestAnimationFrame(tick);
  };
  const onKey = (e) => { if (e.key === 'Escape' || e.key === ' ') { e.preventDefault(); if (!done) finish(); } };
  document.addEventListener('keydown', onKey);
  skip.onclick = finish;
  if (instant || reducedMotion()) finish(); else raf = requestAnimationFrame(tick);
}

// ------------------------------------------------------------------ DRAFT
/** deps = { el, api, profiles, frame, view, cleanup, sport, session, toast } */
/**
 * Draft. Sozinho (aba Draft) ou dentro de uma sala de amigos (Fase 9): com `room`, monta o
 * draft `room.draftId` dentro de `room.mount` e, ao terminar, avisa `room.onDone(draft)` —
 * no draft de sala não há partidas contra a IA, o ranking é feito pela sala.
 */
export async function draftView(deps, room = null) {
  const { el, api, profiles, frame, view, sport, session, toast } = deps;
  if (!room) frame(sport, 'draft');
  if (!session.user) {
    view.replaceChildren(await loginPanel({ el, api, session, onDone: () => draftView(deps) }));
    return;
  }
  const { config, current } = await api(`/api/${sport}/draft`);
  let d = room ? await api(`/api/drafts/${room.draftId}`) : current;
  let selected = null;
  let asking = false; // aviso de fora de posição aberto
  const root = el('section', { class: 'sq-wrap' });
  (room?.mount ?? view).replaceChildren(root);
  const call = async (path, body = {}) => {
    try {
      d = await api(`/api/drafts/${d.id}/${path}`, { method: 'POST', body });
      if (room && d.status !== 'building') { room.onDone?.(d); return d; }
      render();
      return d;
    } catch (e) { toast(e.message); return null; }
  };

  async function intro() {
    const hist = await api(`/api/${sport}/drafts?limit=8`).catch(() => []);
    const coins = session.progress?.[sport]?.coins ?? 0;
    const start = el('button', { class: 'btn', disabled: coins < config.entry_cost ? true : null, onclick: async () => {
      start.disabled = true;
      try { d = await api(`/api/${sport}/draft`, { method: 'POST', body: {} }); session.setCoins(sport, d.coins); render(); } catch (e) { toast(e.message); start.disabled = false; }
    } }, 'Começar draft', el('span', { class: 'btn-price' }, el('i', { class: 'coin' }), fmt(config.entry_cost)));
    // Draft rápido: monta o time, joga uma partida e acaba (entrada grátis, moedas pelo resultado)
    const qk = config.quick;
    const quickBtn = qk ? el('button', { class: 'btn ghost', 'data-quick': '1', onclick: async () => {
      quickBtn.disabled = true;
      try { d = await api(`/api/${sport}/draft`, { method: 'POST', body: { quick: true } }); session.setCoins(sport, d.coins); render(); } catch (e) { toast(e.message); quickBtn.disabled = false; }
    } }, 'Draft rápido', el('span', { class: 'btn-price' }, qk.entry_cost ? [el('i', { class: 'coin' }), fmt(qk.entry_cost)] : 'grátis')) : null;
    const dl = config.draft_league;
    const leagueBtn = el('button', { class: 'btn ghost', 'data-kind': 'liga', disabled: coins < dl.entry_cost ? true : null, onclick: async () => {
      leagueBtn.disabled = true;
      try { d = await api(`/api/${sport}/draft`, { method: 'POST', body: { kind: 'liga' } }); session.setCoins(sport, d.coins); render(); } catch (e) { toast(e.message); leagueBtn.disabled = false; }
    } }, 'Draft League', el('span', { class: 'btn-price' }, dl.entry_cost ? [el('i', { class: 'coin' }), fmt(dl.entry_cost)] : 'grátis'));
    put(root, el('div', { class: 'sq-intro' },
      el('div', {},
        el('h2', {}, 'Draft'),
        el('p', { class: 'lead' }, sport === 'basketball' ? 'Monte um quinteto com cartas sorteadas e encare os playoffs contra a IA.' : 'Monte um time com cartas sorteadas e encare o mata-mata contra a IA.'),
        el('div', { class: 'row' }, start, quickBtn, leagueBtn, coins < config.entry_cost ? el('span', { class: 'muted small' }, 'Faltam RC: jogue o Draft rápido (grátis) ou venda repetidas.') : null),
        el('p', { class: 'muted small' }, `Draft League: monte o time e jogue uma liga inteira com ele na ${dl.division.toLowerCase()} (7 rodadas e playoffs), com RC por jogo e prêmio no fim.`),
        qk ? el('p', { class: 'muted small' }, `Draft rápido: uma partida contra a IA (overall ${qk.round.target}). Vitória +${fmt(qk.rewards.win)}, derrota +${fmt(qk.rewards.loss)} RC, até ${qk.rewarded_per_day} por dia.`) : null,
        el('details', { class: 'how' }, el('summary', {}, 'Como funciona'), el('p', {}, sport === 'basketball'
          ? 'Escolha o capitão e, em cada posição, 1 entre 5 jogadores, mais 5 reservas para o rodízio. Química (franquia, conferência e nação), overall e equilíbrio (perímetro, garrafão, defesa) contam em quadra. As cartas do draft não entram na sua coleção; o prêmio, sim.'
          : 'Escolha a formação, o capitão e, em cada posição, 1 entre 5 jogadores. Química (clube, liga e nação) e overall contam em campo. As cartas do draft não entram na sua coleção; o prêmio, sim.'))),
      el('table', { class: 'sq-rewards' }, el('thead', {}, el('tr', {}, el('th', {}, 'Vitórias'), el('th', {}, 'Prêmio'))),
        el('tbody', {}, config.rewards_by_wins.map((c, w) => el('tr', {}, el('td', {}, w === config.rounds.length ? `${w} · campeão` : `${w}${w ? ` (até ${config.rounds[w - 1].name.toLowerCase()})` : ''}`),
          el('td', {}, el('i', { class: 'coin' }), fmt(c), w === config.rounds.length && config.champion_pack_name ? ` + pacote ${config.champion_pack_name}` : '')))))),
    hist.length ? el('div', { class: 'sq-hist' }, el('h3', {}, 'Seus últimos drafts'), el('ul', {}, hist.map((h) => el('li', {},
      el('b', {}, h.status === 'abandoned' ? 'Abandonado' : h.rewards?.league ? 'Draft League' : h.rewards?.quick ? `Rápido · ${h.rewards.wins ? 'vitória' : 'derrota'}` : h.rewards?.champion ? 'Campeão' : `${h.rewards?.wins ?? 0} vitória(s)`),
      ` · overall ${h.summary.rating}${h.summary.chemistry != null ? ` · química ${h.summary.chemistry}` : ''} · ${h.formation?.id ?? ''}`,
      h.rewards?.coins ? el('span', { class: 'muted' }, ` · +${fmt(h.rewards.coins)} RC`) : null)))) : null);
  }

  function header(extra = []) {
    const s = d.summary;
    return el('div', { class: 'sq-top' }, statBar(el, s, [
      el('div', { class: 'sq-stat' }, el('small', {}, sport === 'basketball' ? 'Conferências' : 'Ligas'), el('b', {}, s.leagues)),
      el('div', { class: 'sq-stat' }, el('small', {}, 'Nações'), el('b', {}, s.nations)),
      el('div', { class: 'sq-stat' }, el('small', {}, 'Pontos'), el('b', {}, s.points)),
      balanceBars(el, s.balance), duoChips(el, s.duos),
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
    put(root, el('div', { class: 'sq-pick-h' }, el('h2', {}, 'Escolha o capitão'), el('span', { class: 'muted' }, sport === 'basketball' ? 'Quinteto titular' : `Formação ${d.formation.id}`)),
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
      const cardAt = (k) => d.cards[(k[0] === 's' ? d.slots : d.bench)[Number(k.slice(1))]];
      const warn = swapWarning(d.formation, cardAt, a, key);
      selected = null; // antes do aviso: outro toque durante a pergunta não troca sem perguntar
      if (warn) { if (asking) return; asking = true; const yes = await ask(warn, { title: 'Fora de posição', ok: 'Trocar mesmo assim' }); asking = false; if (!yes) { render(); return; } }
      await call('swap', { a, b: key });
      return;
    }
    if (filled) { selected = key; render(); return; }
    openSlot(key);
  }

  function building() {
    const s = d.summary;
    const play = el('button', { class: 'btn', disabled: s.filled < s.size ? true : null, onclick: () => call('finish') }, room ? 'Time pronto · enviar para o ranking' : 'Time pronto · jogar');
    const quit = el('button', { class: 'btn danger', onclick: async () => {
      if (!await ask(room ? 'Desistir deste draft? Você fica fora do ranking da sala.' : 'Abandonar este draft? A entrada não é devolvida.')) return;
      call('abandon').then(() => { if (!room) { d = null; render(); } });
    } }, room ? 'Desistir' : 'Abandonar');
    put(root, header([play, quit]),
      el('p', { class: 'muted small sq-hint' }, selected ? 'As vagas acesas são as posições que ele joga. Toque em outra posição para trocar os dois de lugar (ou na mesma para cancelar). Segure uma carta para ver as estatísticas.'
        : s.filled < s.size ? `Toque numa posição vazia para ver ${config.pick_choices} opções. Toque em um jogador para trocá-lo de lugar.`
          : d.bench.some((x) => !x) ? sport === 'basketball' ? 'Quinteto completo. Reservas são opcionais, mas entram no rodízio de cada quarto.' : 'Titulares completos. Reservas são opcionais, mas entram no 2º tempo se forem melhores.' : 'Time completo!'),
      el('div', { class: 'sq-field' },
        pitch(el, profiles, { formation: d.formation, slots: d.slots, cards: d.cards, chemPer: s.chem_per, inPos: s.in_position, captain: d.captain, selected, onSlot,
          selCard: selected ? d.cards[(selected[0] === 's' ? d.slots : d.bench)[Number(selected.slice(1))]] : null }),
        benchRow(el, profiles, { bench: d.bench, cards: d.cards, selected, onSlot })));
  }

  function playing() {
    // Draft League: o time pronto vira uma liga inteira (aba Liga)
    if (d.kind === 'liga' && d.status === 'playing') {
      const go = el('button', { class: 'btn', onclick: async () => {
        go.disabled = true;
        try { await api(`/api/${sport}/league`, { method: 'POST', body: { draft_id: d.id } }); location.hash = `#/${sport === 'basketball' ? 'basquete' : 'futebol'}/liga/draft`; }
        catch (e) { toast(e.message); go.disabled = false; }
      } }, 'Começar a Draft League');
      return put(root, header([go]), el('p', { class: 'muted' }, 'Seu time do draft joga uma liga inteira contra 7 clubes da IA: turno único e playoffs dos 4 primeiros, com RC por jogo e prêmio no fim.'),
        el('div', { class: 'sq-field' }, pitch(el, profiles, { formation: d.formation, slots: d.slots, cards: d.cards, chemPer: d.summary.chem_per, inPos: d.summary.in_position, captain: d.captain, selected: null, onSlot: () => {} }),
          benchRow(el, profiles, { bench: d.bench, cards: d.cards, selected: null, onSlot: () => {} })));
    }
    const rounds = config.rounds.map((r, i) => {
      const done = d.rounds[i];
      return el('li', { class: `sq-round ${done ? (done.won ? 'won' : 'lost') : i === d.rounds.length ? 'next' : ''}` },
        el('b', {}, r.name), el('small', {}, done ? `${done.score.home} x ${done.score.away}${done.penalties ? ` (pên. ${done.penalties.home}-${done.penalties.away})` : ''}${done.overtime ? ' (prorr.)' : ''} · IA ${done.opponent.rating}` : `IA ~${r.target}`));
    });
    const next = d.next_round;
    const btn = next && el('button', { class: 'btn', onclick: async () => {
      btn.disabled = true;
      try {
        const r = await api(`/api/drafts/${d.id}/play`, { method: 'POST', body: {} });
        d = r.draft;
        session.setCoins(sport, r.coins);
        playMatch({ el, profiles, match: r.match, reward: d.status === 'finished' ? d.rewards?.coins ?? 0 : null, onDone: render });
      } catch (e) { toast(e.message); btn.disabled = false; }
    } }, `Jogar ${next.name.toLowerCase()}`);
    const res = d.rewards;
    put(root, header(btn ? [btn] : []),
      el('ol', { class: 'sq-rounds' }, rounds),
      res ? el('div', { class: `sq-final ${res.champion ? 'champ' : ''}` },
        el('h2', {}, res.quick ? (res.wins ? 'Vitória no draft rápido!' : 'Fim do draft rápido') : res.champion ? 'Campeão do draft!' : `Fim do draft: ${res.wins} vitória(s)`),
        res.limit_reached ? el('p', { class: 'muted small' }, 'Limite de partidas premiadas de hoje atingido: amanhã volta a valer RC.') : null,
        el('p', {}, el('span', { class: 'pk-coins' }, el('i', { class: 'coin' }), el('b', {}, `+${fmt(res.coins)}`)),
          res.pack ? [' e o pacote ', el('b', {}, res.pack.pack_name), res.pack.user_pack_id
            ? [' — está em ', el('a', { href: `#/${d.sport === 'basketball' ? 'basquete' : 'futebol'}/pacotes` }, 'Pacotes › Seus pacotes'), ', é só abrir.']
            : ' (as cartas já estão na sua coleção).'] : null),
        el('div', { class: 'row' }, el('button', { class: 'btn', onclick: () => { d = null; render(); } }, 'Novo draft'))) : null,
      el('div', { class: 'sq-field' },
        pitch(el, profiles, { formation: d.formation, slots: d.slots, cards: d.cards, chemPer: d.summary.chem_per, inPos: d.summary.in_position, captain: d.captain }),
        benchRow(el, profiles, { bench: d.bench, cards: d.cards })));
  }

  function render() {
    if (room && d.status !== 'building') return room.onDone?.(d);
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
  if (!session.user) {
    view.replaceChildren(await loginPanel({ el, api, session, onDone: () => squadView(deps) }));
    return;
  }
  let sq = await api(`/api/${sport}/squad`);
  let selected = null;
  let asking = false; // aviso de fora de posição aberto
  let owned = null; // coleção (carregada quando precisa)
  const root = el('section', { class: 'sq-wrap' });
  view.replaceChildren(root);

  const cardOf = (uc) => (uc ? sq.cards[sq.card_of[uc]] : null);
  const save = async (patch = {}) => {
    try {
      sq = await api(`/api/${sport}/squad`, { method: 'POST', body: { formation: sq.formation.id, slots: sq.slots, bench: sq.bench, name: sq.name, ...patch } });
    } catch (e) { toast(e.message); sq = await api(`/api/${sport}/squad`); }
    render();
  };
  const loadOwned = async () => {
    if (owned) return owned;
    const r = await api(`/api/${sport}/collection?limit=500`);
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
      const cardAt = (k) => { const u = (k[0] === 's' ? sq.slots : sq.bench)[Number(k.slice(1))]; return u ? sq.cards[sq.card_of[u]] : null; };
      const warn = swapWarning(sq.formation, cardAt, selected, key);
      const from = selected;
      selected = null; // antes do aviso: outro toque durante a pergunta não troca sem perguntar
      if (warn) { if (asking) return; asking = true; const yes = await ask(warn, { title: 'Fora de posição', ok: 'Trocar mesmo assim' }); asking = false; if (!yes) { render(); return; } }
      const la = from[0] === 's' ? sq.slots : sq.bench;
      const ia = Number(from.slice(1));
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
    const play = fr.difficulties.map((df) => el('button', { class: 'btn ghost', disabled: s.filled < s.size ? true : null, onclick: async (e) => {
      e.target.disabled = true;
      try {
        const r = await api(`/api/${sport}/squad/match`, { method: 'POST', body: { difficulty: df.id } });
        session.setCoins(sport, r.coins);
        playMatch({ el, profiles, match: r.match, reward: r.match.reward?.coins ?? 0, onDone: async () => { sq = await api(`/api/${sport}/squad`); render(); } });
      } catch (err) { toast(err.message); e.target.disabled = false; }
    } }, `Amistoso ${df.name}`, el('small', {}, ` (IA ~${df.target})`)));
    put(root, 
      el('div', { class: 'sq-top' }, statBar(el, s, [el('div', { class: 'sq-stat' }, el('small', {}, 'Titulares'), el('b', {}, `${s.filled}/${s.size}`)), balanceBars(el, s.balance), duoChips(el, s.duos)]),
        el('div', { class: 'row' }, nameIn, sq.formations.length > 1 ? el('label', { class: 'small' }, 'Formação ', formSel) : null,
          el('button', { class: 'btn', onclick: async () => { try { sq = await api(`/api/${sport}/squad/auto`, { method: 'POST', body: { formation: sq.formation.id } }); owned = null; render(); } catch (e) { toast(e.message); } } }, 'Preencher com as melhores'))),
      el('div', { class: 'sq-friendly' }, el('span', { class: 'muted small' }, s.filled < s.size ? `Escale os ${s.size} titulares para jogar amistosos.`
        : `Amistosos contra a IA: vitória dá ${fr.difficulties.map((x) => `${fmt(x.win)}`).join(' / ')} RC (fácil / médio / difícil). Partidas com prêmio hoje: ${fr.rewarded_left}.`), ...play),
      el('p', { class: 'muted small sq-hint' }, selected ? 'As vagas acesas são as posições que ele joga. Toque em outra posição para trocar, ou de novo no mesmo jogador para substituí-lo. Segure uma carta para ver as estatísticas.' : 'Toque numa posição para escolher uma carta da sua coleção. Salvo automaticamente.'),
      el('div', { class: 'sq-field' },
        pitch(el, profiles, { formation: sq.formation, slots: sq.slots.map((u) => (u ? sq.card_of[u] : null)), cards: sq.cards, chemPer: s.chem_per, inPos: s.in_position, selected, onSlot,
          selCard: selected ? (() => { const u = (selected[0] === 's' ? sq.slots : sq.bench)[Number(selected.slice(1))]; return u ? sq.cards[sq.card_of[u]] : null; })() : null }),
        benchRow(el, profiles, { bench: sq.bench.map((u) => (u ? sq.card_of[u] : null)), cards: sq.cards, selected, onSlot })),
      sq.bench_missing?.length ? el('p', { class: 'small sq-bench-warn', role: 'note' }, `Banco sem reserva para: ${sq.bench_missing.join(', ')}. `
        + (sport === 'basketball' ? 'No rodízio e nas exclusões por falta, quem entrar ali joga fora de posição.' : 'Se alguém se lesionar ou cansar ali, entra um reserva fora de posição.')) : null);
  }
  render();
}
