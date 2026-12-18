// Pré-jogo (Prompt Master, seção 14): apresentação antes da partida, com as cartas do próprio usuário.
// Escudo, nome e overall de cada time, comparação dos elencos, os titulares nas posições, o destaque
// de cada lado, as duplas (basquete) e a formação. "Iniciar partida" ou "Pular apresentação" seguem
// para a quadra/campo; "não mostrar mais" desliga nas preferências (dá para religar no Perfil).
// Só lê o que o servidor mandou na partida: nada aqui muda o resultado, que já está decidido.
import { renderCard } from './card.js';
import { setPrefs } from './prefs.js';
import { playSound } from './audio.js';

const COLORS = { football: { mine: '#20d695', other: '#ff7935' }, basketball: { mine: '#ff7935', other: '#20d695' } };
// ordem das linhas na apresentação (defesa → ataque); basquete na ordem do quinteto
const FB_LINE = { GOL: 0, LD: 1, ZAG: 1, LE: 1, VOL: 2, MC: 2, MD: 2, ME: 2, MEI: 3, PD: 4, PE: 4, SA: 4, ATA: 4 };
const BK_ORDER = { PG: 0, SG: 1, SF: 2, PF: 3, C: 4 };
const fmt1 = (n) => (Math.round(n * 10) / 10).toLocaleString('pt-BR');

/** Iniciais do time para o escudo: "Meu time" → "MT", "Rivais" → "RI". */
export function crestInitials(name) {
  const words = String(name ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().match(/[A-Z0-9]+/g) ?? [];
  if (!words.length) return '?';
  return (words.length === 1 ? words[0].slice(0, 2) : words[0][0] + words[1][0]);
}

/** Números do elenco para a comparação (só titulares; química quando o motor mandou). */
export function squadNumbers(side, cards) {
  const list = (side.players ?? []).map((p) => cards[p.card_id]).filter(Boolean);
  const ovrs = list.map((c) => c.overall).sort((a, b) => b - a);
  const avg = ovrs.length ? ovrs.reduce((t, v) => t + v, 0) / ovrs.length : 0;
  const chem = (side.players ?? []).reduce((t, p) => t + (Number(p.chem) || 0), 0);
  return { rating: side.rating ?? Math.round(avg), avg, top3: ovrs.slice(0, 3).reduce((t, v) => t + v, 0) / Math.max(1, Math.min(3, ovrs.length)),
    chem, best: list.slice().sort((a, b) => b.overall - a.overall)[0] ?? null, bench: (side.bench ?? []).length };
}

export function pregame({ el, profiles, match, userSide = 'home', sport, onStart }) {
  const cards = match.cards ?? {};
  const col = COLORS[sport];
  const tc = (sd) => (sd === userSide ? col.mine : col.other);
  const num = { home: squadNumbers(match.home, cards), away: squadNumbers(match.away, cards) };
  const card = (id, size, still = true) => { const c = cards[id]; if (!c) return null; try { return renderCard(c, profiles.for(c.rarity), { size, still }); } catch { return null; } };
  const crest = (sd) => el('div', { class: `pre-crest ${sd}`, style: `--tc:${tc(sd)}`, 'aria-hidden': 'true' },
    el('span', {}, crestInitials(match[sd].name)));
  const ordered = (sd) => [...(match[sd].players ?? [])].sort((a, b) => sport === 'football'
    ? (FB_LINE[a.pos] ?? 9) - (FB_LINE[b.pos] ?? 9) : (BK_ORDER[a.pos] ?? 9) - (BK_ORDER[b.pos] ?? 9));

  const teamHead = (sd) => el('div', { class: `pre-team ${sd}${sd === userSide ? ' me' : ''}`, style: `--tc:${tc(sd)}` },
    crest(sd),
    el('div', { class: 'pre-tname' }, el('small', {}, sd === userSide ? 'Seu time' : 'Adversário'), el('b', {}, match[sd].name),
      el('span', {}, sport === 'football' && match[sd].formation ? `Formação ${match[sd].formation}` : 'Quinteto titular')),
    el('div', { class: 'pre-ovr' }, el('b', {}, num[sd].rating), el('small', {}, 'OVR')));

  // comparação dos elencos: barras com o lado mais forte aceso
  const row = (label, h, a, f = (v) => v) => {
    const tot = h + a || 1, lead = h === a ? null : h > a ? 'home' : 'away';
    return el('div', { class: 'pre-cmp-row' },
      el('span', { class: lead === 'home' ? 'up' : null }, f(h)), el('small', {}, label), el('span', { class: lead === 'away' ? 'up' : null }, f(a)),
      el('div', { class: 'pre-cmp-bar' },
        el('i', { class: `home${lead === 'home' ? ' up' : ''}`, style: `--tc:${tc('home')};--w:${(h / tot).toFixed(3)}` }),
        el('i', { class: `away${lead === 'away' ? ' up' : ''}`, style: `--tc:${tc('away')};--w:${(a / tot).toFixed(3)}` })));
  };
  const hasChem = num.home.chem + num.away.chem > 0;
  const compare = el('section', { class: 'pre-cmp', 'aria-label': 'Comparação dos elencos' }, el('h3', {}, 'Comparação dos elencos'),
    row('Overall do time', num.home.rating, num.away.rating),
    row('Média dos titulares', num.home.avg, num.away.avg, fmt1),
    row('Média dos 3 melhores', num.home.top3, num.away.top3, fmt1),
    hasChem ? row('Química', num.home.chem, num.away.chem) : null,
    row('Reservas', num.home.bench, num.away.bench));

  // destaque de cada lado: o maior overall entre os titulares
  const star = (sd) => {
    const c = num[sd].best;
    return c ? el('figure', { class: `pre-star ${sd}`, style: `--tc:${tc(sd)}` }, el('small', {}, sd === userSide ? 'Destaque do seu time' : 'Destaque do adversário'),
      card(c.id, 150, false), el('figcaption', {}, el('b', {}, c.player_name), ` · ${c.position} · OVR ${c.overall}`)) : null;
  };
  // titulares nas posições (o seu time maior; o adversário numa fileira menor)
  const lineup = (sd, size) => el('div', { class: `pre-lineup ${sd}` }, ordered(sd).map((p) =>
    el('div', { class: `pre-slot${(p.in_pos === false ? ' off' : '')}` },
      // fora de posição (a carta não joga ali): etiqueta em vermelho, com o aviso no título
      el('span', { class: 'pre-pos', style: `--tc:${tc(sd)}`, title: p.in_pos === false ? 'Fora de posição: rende menos' : null }, p.pos, p.in_pos === false ? ' !' : ''), card(p.card_id, size))));
  const duos = (match.duos?.[userSide] ?? []).filter((d) => d.a && d.b);
  const duoBox = sport === 'basketball' ? el('section', { class: 'pre-duos' }, el('h3', {}, 'Duplas'),
    duos.length ? duos.map((d) => el('p', {}, el('b', {}, `${d.a} e ${d.b}`), ` +${d.boost}${d.extras?.length ? ` (${d.extras.map((e) => e.label.toLowerCase()).join(', ')})` : ''} com os dois em quadra`))
      : el('p', { class: 'muted small' }, 'Nenhuma dupla no seu quinteto desta vez.')) : null;

  const never = el('input', { type: 'checkbox', 'aria-label': 'Não mostrar a apresentação de novo' });
  const go = () => {
    if (never.checked) setPrefs({ pregame: false });
    document.removeEventListener('keydown', onKey);
    root.remove();
    onStart?.();
  };
  const startBtn = el('button', { type: 'button', class: 'btn pre-start', onclick: go }, 'Iniciar partida');
  const root = el('section', { class: `pre ${sport === 'football' ? 'fb' : 'bk'}`, role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Apresentação da partida', tabindex: '-1' },
    el('header', { class: 'pre-top' }, el('span', { class: 'ar-brand' }, 'Draft Rivals'),
      el('span', { class: 'pre-round' }, match.round == null ? (sport === 'football' ? 'Partida' : 'Jogo') : typeof match.round === 'number' ? `Rodada ${match.round}` : String(match.round))),
    el('div', { class: 'pre-heads' }, teamHead('home'), el('div', { class: 'pre-vs' }, '×'), teamHead('away')),
    el('div', { class: 'pre-body' },
      el('div', { class: 'pre-col' }, el('h3', {}, `Titulares · ${match[userSide].name}`), lineup(userSide, sport === 'football' ? 92 : 132),
        el('h3', {}, `Titulares · ${match[userSide === 'home' ? 'away' : 'home'].name}`), lineup(userSide === 'home' ? 'away' : 'home', sport === 'football' ? 62 : 84)),
      el('div', { class: 'pre-side' }, compare, el('div', { class: 'pre-stars' }, star(userSide), star(userSide === 'home' ? 'away' : 'home')), duoBox)),
    el('footer', { class: 'pre-foot' },
      el('label', { class: 'pre-never' }, never, ' Não mostrar esta apresentação de novo'),
      el('button', { type: 'button', class: 'ar-btn', onclick: go }, 'Pular apresentação'), startBtn));
  const onKey = (e) => { if (e.key === 'Escape' || e.key === 'Enter') { e.preventDefault(); go(); } };
  document.addEventListener('keydown', onKey);
  document.body.append(root);
  playSound('abrir', 'ui');
  startBtn.focus();
  return go;
}
