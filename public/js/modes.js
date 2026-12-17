// Fatal e Desafios (Fase 8).
//
// Fatal: 7 cartas suas contra 7 da IA, comparando um atributo por rodada. Quem escolhe a
// categoria alterna; o outro responde sabendo a categoria. Tudo (mão da IA, jogadas, prêmio)
// é decidido no servidor — esta tela só mostra e envia a carta/categoria escolhida.
// Desafios: entregar cartas da coleção que cumprem requisitos, em troca de moedas/pacotes.

import { renderCard } from './card.js';
import { loginPanel } from './packs.js';
import { chip, overlay, put, surname } from './squad.js';
import { ask } from './ui-dialog.js';

const fmt = (n) => Number(n ?? 0).toLocaleString('pt-BR');
const RESULT = { win: 'Vitória', draw: 'Empate', loss: 'Derrota' };

async function needLogin(deps, title, again) {
  const { el, api, session, view } = deps;
  if (session.user) return false;
  view.replaceChildren(await loginPanel({ el, api, session, onDone: again }));
  return true;
}

/** Grade de cartas da coleção para escolher (uma cópia por carta). */
export async function collectionPicker(deps, { title, max, chosen, exclude = () => false, note = null, onChange }) {
  const { el, api, sport, profiles } = deps;
  const data = await api(`/api/${sport}/collection?limit=500`);
  const state = { q: '', dup: false };
  const { box, close } = overlay(el, { onClose: () => onChange(chosen, true) });
  const grid = el('div', { class: 'sq-opts list' });
  const count = el('b');
  const render = () => {
    count.textContent = `${chosen.size}/${max}`;
    const rows = data.cards.filter((r) => r.card && !exclude(r.card)
      && (!state.q || r.card.player_name.toLowerCase().includes(state.q))
      && (!state.dup || r.copies > 1));
    put(grid, rows.length ? rows.map((r) => {
      const uc = r.user_card_ids[0];
      const on = chosen.has(uc);
      return el('button', { class: `sq-opt${on ? ' on' : ''}`, 'aria-pressed': on ? 'true' : 'false', onclick: () => {
        if (on) chosen.delete(uc);
        else if (chosen.size < max) chosen.set(uc, r.card);
        render();
        onChange(chosen, false);
      } }, chip(el, profiles, r.card), r.copies > 1 ? el('small', { class: 'muted' }, `${r.copies} cópias`) : null);
    }) : el('p', { class: 'muted' }, 'Nenhuma carta com esses filtros.'));
  };
  put(box, el('div', { class: 'row' }, el('h3', {}, title), count, el('span', { style: 'flex:1' }), el('button', { class: 'btn', onclick: close }, 'Pronto')),
    note ? el('p', { class: 'muted small' }, note) : null,
    el('div', { class: 'filters' },
      el('input', { type: 'search', placeholder: 'Buscar jogador', oninput: (e) => { state.q = e.target.value.trim().toLowerCase(); render(); } }),
      el('label', {}, el('input', { type: 'checkbox', onchange: (e) => { state.dup = e.target.checked; render(); } }), ' Só repetidas')),
    grid);
  render();
}

// ================================================================== FATAL
export async function fatalView(deps) {
  const { el, api, profiles, frame, view, sport, session, toast } = deps;
  frame(sport, 'fatal');
  if (await needLogin(deps, 'Fatal', () => fatalView(deps))) return;
  const info = await api(`/api/${sport}/fatal`);
  const cfg = info.config;
  if (info.current) return game(info.current);

  // ---------------------------------------------------------------- preparação
  const deck = new Map(); // user_card_id → carta
  const coll = info.suggested.length ? await api(`/api/${sport}/collection?limit=500`) : { cards: [] };
  for (const uc of info.suggested) {
    const r = coll.cards.find((x) => x.user_card_ids.includes(uc));
    if (r?.card) deck.set(uc, r.card);
  }
  const deckBox = el('div', { class: 'ft-deck' });
  const startBtns = el('div', { class: 'ft-diffs' });
  const drawDeck = () => {
    put(deckBox, deck.size ? [...deck.values()].map((c) => chip(el, profiles, c)) : el('p', { class: 'muted' }, 'Você ainda não tem cartas suficientes. Abra pacotes na aba Pacotes.'),
      el('button', { class: 'btn ghost', onclick: () => collectionPicker(deps, { title: 'Seu baralho', max: cfg.deck_size, chosen: deck,
        exclude: (c) => cfg.excluded_positions.includes(c.position), note: cfg.excluded_positions.length ? 'Goleiros ficam de fora: os atributos deles são outros.' : null,
        onChange: (_, done) => { if (done) drawDeck(); } }) }, 'Trocar cartas'));
    put(startBtns, cfg.difficulties.map((d) => el('button', { class: 'ft-diff', disabled: deck.size !== cfg.deck_size ? true : null, onclick: () => start(d.id) },
      el('b', {}, d.name),
      el('small', {}, d.delta ? `IA com média ${d.delta > 0 ? '+' : ''}${d.delta} da sua` : 'IA com a mesma média que você'),
      el('span', { class: 'ft-prize' }, `Vitória ${fmt(d.win)} · empate ${fmt(d.draw)}`))));
  };
  async function start(difficulty) {
    try {
      game(await api(`/api/${sport}/fatal`, { method: 'POST', body: { difficulty, user_card_ids: [...deck.keys()] } }));
    } catch (e) { toast(e.message); }
  }
  const hist = await api(`/api/${sport}/fatal/history?limit=6`).catch(() => []);
  drawDeck();
  put(view, el('section', { class: 'ft' },
    el('div', { class: 'ft-head' },
      el('div', {}, el('h2', {}, 'Fatal'),
        el('p', { class: 'lead' }, `${cfg.deck_size} cartas suas contra ${cfg.deck_size} da IA. Maior atributo ganha a rodada.`),
        el('details', { class: 'how' }, el('summary', {}, 'Como funciona'), el('p', {}, `Em cada rodada um lado escolhe a carta e a categoria; o outro responde já sabendo a categoria. Quem escolhe alterna. Vencer as ${cfg.deck_size} rodadas dá mais ${fmt(cfg.perfect_bonus)} moedas. `,
          sport === 'basketball' ? 'Pontos, Rebotes, Assistências, Roubos e Tocos são médias de atributos da carta (0–99), não estatísticas de jogo.' : 'Os valores são os atributos da carta (0–99).'))),
      el('div', { class: 'ft-left' }, el('b', {}, info.rewarded_left), el('small', {}, 'partidas com prêmio hoje'))),
    el('h3', {}, 'Seu baralho', info.suggested_from === 'last' ? el('small', { class: 'muted ft-deck-src' }, ' o mesmo da última partida') : null), deckBox,
    el('h3', {}, 'Dificuldade'), startBtns,
    hist.length ? el('div', { class: 'ft-hist' }, el('h3', {}, 'Últimas partidas'), hist.map((h) => el('div', { class: `ft-hrow ${h.result}` },
      el('b', {}, h.status === 'abandoned' ? 'Desistência' : RESULT[h.result]), el('span', {}, `${h.score.player} × ${h.score.ai}`),
      el('span', { class: 'muted small' }, h.difficulty_name), el('span', { class: 'muted small' }, h.reward?.coins ? `+${fmt(h.reward.coins)}` : '')))) : null));

  // ---------------------------------------------------------------- partida
  function game(g) {
    let selected = null;
    let busy = false;
    const catName = (k) => g.categories.find((c) => c.key === k)?.name ?? k;
    const scoreEl = el('div', { class: 'ft-score' });
    const stage = el('div', { class: 'ft-stage' });
    const aiEl = el('div', { class: 'ft-ai' });
    const handEl = el('div', { class: 'ft-hand' });
    const catsEl = el('div', { class: 'ft-cats' });
    const logEl = el('ol', { class: 'ft-log' });
    const quitBtn = el('button', { class: 'btn danger', onclick: async () => {
      if (g.status !== 'playing' || !await ask('Desistir? Conta como derrota e não dá moedas.', { title: 'Desistir', ok: 'Desistir', danger: true })) return;
      try { g = await api(`/api/fatal/${g.id}/abandon`, { method: 'POST', body: {} }); draw(); } catch (e) { toast(e.message); }
    } }, 'Desistir');
    const drawScore = () => {
      quitBtn.hidden = g.status !== 'playing';
      put(scoreEl, el('span', {}, 'Você'), el('b', {}, g.score.player), el('i', {}, '×'), el('b', {}, g.score.ai), el('span', {}, `IA · ${g.difficulty_name}`),
        el('small', { class: 'muted' }, g.status === 'playing' ? `Rodada ${g.rounds.length + 1} de ${g.deck_size}` : `${g.score.draw} empate(s)`));
    };
    const draw = () => {
      drawScore();
      put(aiEl, Array.from({ length: g.ai_left ?? 0 }, () => el('i', { class: 'ft-back' })));
      put(logEl, g.rounds.map((r) => el('li', { class: r.winner },
        el('span', {}, `${r.n}. ${catName(r.category)}${r.chooser === 'ai' ? ' (IA)' : ''}`), el('span', {}, `${surname(g.cards[r.player_card]?.player_name)} ${r.player_value}`),
        el('span', {}, `${r.ai_value} ${surname(g.cards[r.ai_card]?.player_name)}`))));
      if (g.status !== 'playing') return end();
      const aiTurn = g.turn === 'ai';
      put(stage, el('p', { class: 'ft-prompt' }, aiTurn
        ? el('span', {}, 'A IA escolheu ', el('b', {}, catName(g.pending.category)), '. Responda com uma carta.')
        : selected ? 'Agora escolha a categoria.' : 'Sua vez: escolha uma carta.'));
      put(handEl, g.hand.map((id) => {
        const c = g.cards[id];
        return el('button', { class: `ft-card${selected === id ? ' sel' : ''}`, disabled: busy ? true : null, 'data-card': id, onclick: () => {
          if (aiTurn) play(id, null);
          else { selected = id; draw(); }
        } }, renderCard(c, profiles.for(c.rarity), { size: 128, still: true }),
        aiTurn ? el('span', { class: 'ft-val' }, g.values[id][g.pending.category]) : null);
      }));
      put(catsEl, !aiTurn && selected ? g.categories.map((c) => el('button', { class: 'ft-cat', disabled: busy ? true : null, 'data-cat': c.key, onclick: () => play(selected, c.key) },
        el('small', {}, c.short), el('b', {}, g.values[selected][c.key]), el('span', {}, c.name))) : null);
    };
    async function play(cardId, category) {
      if (busy) return;
      busy = true;
      try {
        const res = await api(`/api/fatal/${g.id}/play`, { method: 'POST', body: { card_id: cardId, category } });
        session.setCoins(sport, res.coins);
        g = res.game;
        selected = null;
        await reveal(g.rounds.at(-1));
      } catch (e) { toast(e.message); }
      busy = false;
      draw();
    }
    function reveal(r) {
      return new Promise((done) => {
        const side = (id, v, who, label) => el('div', { class: `ft-rev ${r.winner === who ? 'won' : r.winner === 'draw' ? 'tie' : 'lost'}` },
          el('small', {}, label), renderCard(g.cards[id], profiles.for(g.cards[id].rarity), { size: 170, still: true }), el('b', { class: 'ft-big' }, v));
        put(stage, el('div', { class: 'ft-duel' }, side(r.player_card, r.player_value, 'player', 'Você'),
          el('div', { class: 'ft-vs' }, el('small', {}, catName(r.category)), el('b', {}, r.winner === 'player' ? 'Rodada sua' : r.winner === 'ai' ? 'Rodada da IA' : 'Empate'),
            r.tiebreak ? el('small', { class: 'ft-tb' }, r.winner === 'draw' ? 'Empate também no overall: a rodada não conta' : 'Empate na categoria: vence o maior overall') : null),
          side(r.ai_card, r.ai_value, 'ai', 'IA')));
        put(handEl); put(catsEl);
        drawScore();
        put(aiEl, Array.from({ length: g.ai_left ?? 0 }, () => el('i', { class: 'ft-back' })));
        const t = setTimeout(finish, 1800);
        function finish() { clearTimeout(t); stage.onclick = null; done(); }
        stage.onclick = finish;
      });
    }
    function end() {
      const rw = g.reward ?? {};
      put(stage, el('div', { class: `ft-end ${g.result}` },
        el('h2', {}, g.status === 'abandoned' ? 'Você desistiu' : RESULT[g.result]),
        el('p', {}, `${g.score.player} × ${g.score.ai}${g.score.draw ? ` (${g.score.draw} empate${g.score.draw > 1 ? 's' : ''})` : ''}`),
        rw.perfect ? el('p', { class: 'ft-perfect' }, 'Fatal perfeito: venceu todas as rodadas!') : null,
        el('p', {}, rw.coins ? `+${fmt(rw.coins)} moedas` : rw.rewarded === false && g.status !== 'abandoned' ? 'Sem prêmio: limite de partidas premiadas de hoje atingido.' : 'Sem moedas.'),
        el('button', { class: 'btn', onclick: () => fatalView(deps) }, 'Jogar de novo')));
      put(handEl); put(catsEl);
    }
    put(view, el('section', { class: 'ft playing' },
      el('div', { class: 'row' }, scoreEl, el('span', { style: 'flex:1' }), quitBtn),
      el('div', { class: 'ft-table' }, aiEl, stage),
      catsEl, handEl,
      el('details', { class: 'ft-logbox', open: true }, el('summary', {}, 'Rodadas'), logEl)));
    draw();
  }
}

// ================================================================== DESAFIOS
export async function challengesView(deps) {
  const { el, api, profiles, frame, view, sport, session, toast } = deps;
  frame(sport, 'desafios');
  if (await needLogin(deps, 'Desafios', () => challengesView(deps))) return;
  const [list, packs, groups] = await Promise.all([api(`/api/${sport}/challenges`), api(`/api/${sport}/user-packs`).catch(() => []),
    api(`/api/${sport}/challenges/groups`).catch(() => [])]);
  const daysLeft = (iso) => Math.max(1, Math.ceil((new Date(iso) - Date.now()) / 86400e3));
  const reward = (r) => [r.coins ? `${fmt(r.coins)} moedas` : null, r.pack_name ? `pacote ${r.pack_name}` : null].filter(Boolean).join(' + ');
  // os da semana (com prazo) vêm primeiro
  const cats = [...new Set([...list.filter((c) => c.weekly), ...list.filter((c) => !c.weekly)].map((c) => c.category))];
  put(view, el('section', { class: 'ch' },
    el('div', { class: 'ft-head' },
      el('div', {}, el('h2', {}, 'Desafios'),
        el('p', { class: 'lead' }, 'Entregue cartas que cumprem os requisitos e ganhe moedas ou pacotes.'),
        el('details', { class: 'how' }, el('summary', {}, 'Como funciona'), el('p', {}, 'As cartas entregues saem da coleção, mas continuam contando como descobertas. Cartas escaladas no Meu time não podem ser entregues.'))),
      packs.length ? el('a', { class: 'btn warn', href: `#/${location.hash.split('/')[1]}/pacotes` }, `${packs.length} pacote(s) para abrir`) : null),
    groups.length ? el('div', { class: 'ch-groups' }, groups.map((g) => el('div', { class: `ch-gr${g.claimed ? ' done' : ''}` },
      el('b', {}, g.name), el('small', { class: 'muted' }, ` ${g.done}/${g.total} desafios`),
      el('div', { class: 'ch-bar', role: 'progressbar', 'aria-valuemin': 0, 'aria-valuemax': g.total, 'aria-valuenow': g.done }, el('i', { style: `width:${(g.done / g.total) * 100}%` })),
      el('small', {}, g.claimed ? 'Prêmio do grupo recebido' : `Prêmio do grupo: ${reward(g.rewards)}`)))) : null,
    cats.map((cat) => el('div', { class: 'ch-group' }, el('h3', {}, cat), el('div', { class: 'ch-list' },
      list.filter((c) => c.category === cat).map((c) => el('article', { class: `ch-item${c.available ? '' : ' done'}`, 'data-ch': c.id },
        el('div', { class: 'row' }, el('b', {}, c.name), c.weekly ? el('span', { class: 'pk-guar' }, `semanal · ${daysLeft(c.expires_at)} dia(s)`) : c.repeatable ? el('span', { class: 'pk-guar' }, 'repetível') : null,
          c.group ? el('span', { class: 'muted small' }, c.group) : null),
        el('p', { class: 'muted small' }, c.description),
        el('ul', { class: 'ch-req' }, c.checks.map((x) => el('li', {}, x.label))),
        el('p', { class: 'ch-reward' }, reward(c.rewards)),
        c.available ? el('button', { class: 'btn', onclick: () => build(c) }, c.completed ? `Fazer de novo (${c.completed}×)` : 'Montar')
          : c.unavailable ? el('span', { class: 'muted small' }, c.unavailable)
          : el('span', { class: 'ch-ok' }, c.weekly ? `Feito nesta semana · volta em ${daysLeft(c.expires_at)} dia(s)` : 'Concluído'))))))));

  function build(c) {
    const chosen = new Map();
    let timer = null;
    const { box, close } = overlay(el);
    box.classList.add('ch-build');
    const reqEl = el('ul', { class: 'ch-req live' });
    const sel = el('div', { class: 'ft-deck' });
    const send = el('button', { class: 'btn', disabled: true }, 'Entregar');
    const drawReq = (checks) => put(reqEl, checks.map((x) => el('li', { class: x.ok ? 'ok' : 'no' }, el('span', {}, x.label), el('b', {}, `${x.current}/${x.target}`))));
    const pick = () => collectionPicker(deps, { title: c.name, max: c.requirements.cards ?? 11, chosen, onChange: (_, done) => { if (done) refresh(); } });
    function refresh() {
      put(sel, [...chosen.entries()].map(([uc, card]) => el('button', { class: 'sq-opt', title: 'Tirar', onclick: () => { chosen.delete(uc); refresh(); } }, chip(el, profiles, card))),
        el('button', { class: 'btn ghost', onclick: pick }, chosen.size ? 'Trocar cartas' : '+ Escolher cartas'));
      clearTimeout(timer);
      timer = setTimeout(async () => {
        try {
          const r = await api(`/api/${sport}/challenges/${c.id}/check`, { method: 'POST', body: { user_card_ids: [...chosen.keys()] } });
          drawReq(r.checks);
          send.disabled = !r.ok;
        } catch (e) { toast(e.message); send.disabled = true; }
      }, 150);
    }
    send.onclick = async () => {
      if (!await ask(`Entregar ${chosen.size} carta(s)? Elas saem da sua coleção.`)) return;
      try {
        const r = await api(`/api/${sport}/challenges/${c.id}/submit`, { method: 'POST', body: { user_card_ids: [...chosen.keys()] } });
        session.setCoins(sport, r.coins);
        toast(`Desafio concluído: ${reward(r.rewards)}${r.user_pack ? ' (o pacote está na aba Pacotes)' : ''}`);
        for (const g of r.groups_completed ?? []) toast(`Grupo "${g.name}" completo: ${reward(g.rewards)}`);
        close();
        challengesView(deps);
      } catch (e) { toast(e.message); }
    };
    put(box, el('div', { class: 'row' }, el('h3', {}, c.name), el('span', { style: 'flex:1' }), el('button', { class: 'btn ghost', onclick: close }, 'Fechar')),
      el('p', { class: 'muted' }, c.description, ' Recompensa: ', el('b', {}, reward(c.rewards))),
      reqEl, sel, el('div', { class: 'row' }, send));
    refresh();
  }
}
