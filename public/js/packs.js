// Loja de pacotes, coleção e perfis (Fase 5).
//
// O sorteio é feito no servidor (moedas, cartas e histórico numa transação) e só depois a
// animação roda (packfx.js). Chances públicas, histórico com "rever", pacote de escolha
// e venda rápida das repetidas. Moedas são do jogo: não há compra com dinheiro real.

import { renderCard, ORIGIN_TAG } from './card.js';
import { playOpening, packEl, cardBack, effectLevel, timingFor, Sfx } from './packfx.js';
import { ask } from './ui-dialog.js';
import { loadMarks, toggleMark, addToCompare } from './marks.js';
import { renderAlbum } from './album.js';

export { effectLevel, timingFor };

const fmt = (n) => Number(n ?? 0).toLocaleString('pt-BR');
const coinIcon = (el) => el('i', { class: 'coin', 'aria-hidden': 'true' });

// ------------------------------------------------------------------ perfil (entrar / criar)
/** Tela para entrar com um perfil local (nome + PIN) ou criar um novo. */
export async function loginPanel({ el, api, session, onDone }) {
  const list = await api('/api/profiles').catch(() => []);
  const msg = el('div', { class: 'msg err', hidden: true, role: 'alert' });
  const fail = (e) => { msg.hidden = false; msg.textContent = e.message; };
  const field = (label, input, hint) => el('label', { class: 'pf-field' }, label, input, hint ? el('small', {}, hint) : null);
  const user = el('input', { name: 'username', autocomplete: 'username', required: true, autocapitalize: 'none', spellcheck: 'false' });
  const pin = el('input', { name: 'pin', type: 'password', inputmode: 'numeric', autocomplete: 'current-password', required: true });
  const login = el('form', { class: 'pf-form', onsubmit: async (e) => {
    e.preventDefault();
    try { await session.login(user.value.trim(), pin.value); onDone(); } catch (err) { fail(err); }
  } },
    list.length ? el('div', { class: 'pf-list' }, list.map((p) => el('button', { type: 'button', class: 'pf-chip', onclick: () => { user.value = p.username; pin.focus(); } },
      el('span', { class: 'avatar', 'aria-hidden': 'true' }, p.display_name.slice(0, 1).toUpperCase()), p.display_name))) : null,
    field('Usuário', user), field('PIN', pin), el('button', { class: 'btn' }, 'Entrar'));
  const nu = el('input', { name: 'new-username', required: true, autocapitalize: 'none', spellcheck: 'false' });
  const nd = el('input', { name: 'new-display' });
  const np = el('input', { name: 'new-pin', type: 'password', inputmode: 'numeric', autocomplete: 'new-password', required: true });
  const create = el('form', { class: 'pf-form', hidden: true, onsubmit: async (e) => {
    e.preventDefault();
    try { await session.create(nu.value.trim(), nd.value.trim(), np.value); onDone(); } catch (err) { fail(err); }
  } }, field('Usuário', nu, '3 a 24 letras ou números'), field('Nome que os amigos veem', nd, 'Opcional'), field('PIN', np, 'Pelo menos 4 dígitos'),
    el('button', { class: 'btn' }, 'Criar e começar'));
  const tab = (name, form) => el('button', { type: 'button', role: 'tab', 'aria-selected': form === login ? 'true' : 'false', onclick: (e) => {
    for (const b of e.currentTarget.parentNode.children) b.setAttribute('aria-selected', String(b === e.currentTarget));
    login.hidden = form !== login; create.hidden = form !== create; msg.hidden = true;
    form.querySelector('input:not([type=hidden])')?.focus();
  } }, name);
  // sem nenhum perfil ainda: começa em "Criar perfil"
  const tabs = el('div', { class: 'pf-tabs', role: 'tablist' }, tab('Entrar', login), tab('Criar perfil', create));
  if (!list.length) queueMicrotask(() => tabs.children[1].click());
  return el('section', { class: 'pf-box' }, el('h2', {}, list.length ? 'Quem vai jogar?' : 'Crie seu perfil'), tabs, login, create, msg);
}

// ------------------------------------------------------------------ loja
/** deps = { el, api, profiles, frame, view, cleanup, sport, session, toast } */
export async function packsView(deps) {
  const { el, api, profiles, frame, view, cleanup, sport, session, toast } = deps;
  frame(sport, 'pacotes');
  if (!session.user) {
    view.replaceChildren(await loginPanel({ el, api, session, onDone: () => packsView(deps) }));
    return;
  }
  const shop = await api(`/api/${sport}/packs`);
  const sfx = new Sfx();
  let fast = localStorage.getItem('kjh.packFast') === '1';
  const coins = () => session.progress?.[sport]?.coins ?? 0;

  const fastBox = el('input', { type: 'checkbox', checked: fast ? true : null, onchange: () => { fast = fastBox.checked; localStorage.setItem('kjh.packFast', fast ? '1' : '0'); } });
  const soundBox = el('input', { type: 'checkbox', checked: sfx.on ? true : null, onchange: () => sfx.toggle() });
    const dailyBtn = el('button', { class: 'btn warn', onclick: async () => {
    try { const r = await api(`/api/${sport}/daily`, { method: 'POST', body: {} }); toast(`+${fmt(r.coins_earned)} RC`); await session.refresh(); render(); } catch (e) { toast(e.message); }
  } }, 'Pegar RC do dia');
  const grid = el('div', { class: 'pk-list' });
  const mineBox = el('section', { class: 'pk-mine' });
  const historyBox = el('section', { class: 'pk-history' });

  function oddsTable(p) {
    return el('details', { class: 'pk-odds' }, el('summary', {}, 'Chances'),
      p.slots.map((s) => el('div', { class: 'pk-slot' },
        el('div', { class: 'pk-slot-h' }, `${s.count} ${s.count === 1 ? 'carta' : 'cartas'}`, s.guarantee ? el('span', { class: 'pk-guar' }, `garantia: ${s.guarantee}`) : null),
        el('table', {}, el('tbody', {}, s.options.map((o) => el('tr', {}, el('td', {}, o.label), el('td', { class: 'num' }, `${String(o.percent).replace('.', ',')}%`), el('td', { class: 'muted small' }, `${o.cards} cartas no grupo`))))))),
      el('p', { class: 'muted small' }, p.duplicate_rule === 'allow' ? 'Pode repetir carta no mesmo pacote.' : 'Não repete carta no mesmo pacote. Pode vir carta que você já tem (marcada como repetida).'));
  }

  async function loadMine() {
    const mine = await api(`/api/${sport}/user-packs`).catch(() => []);
    mineBox.hidden = !mine.length;
    mineBox.replaceChildren(el('h3', {}, 'Seus pacotes', el('span', { class: 'pk-n' }, mine.length)),
      el('div', { class: 'pk-list' }, mine.map((m) => el('article', { class: 'pk-item' },
        packEl(el, m, sport, 'small'),
        el('div', { class: 'pk-info' }, el('h3', {}, m.name),
          el('p', { class: 'muted small' }, m.pick ? `${m.cards} opções, escolha ${m.pick}` : `${m.cards} ${m.cards === 1 ? 'carta' : 'cartas'}`)),
        el('div', { class: 'pk-buy' }, el('span', { class: 'pk-price free' }, 'Grátis'),
          el('button', { class: 'btn warn', 'data-user-pack': m.id, onclick: (e) => openMine(m, e.currentTarget) }, 'Abrir'))))));
  }
  async function openMine(m, btn) {
    if (busy) return;
    const from = packRect(btn);
    busy = true;
    btn.disabled = true;
    try {
      const res = await api(`/api/user-packs/${m.id}/open`, { method: 'POST', body: {} });
      show({ id: m.pack_id, name: m.name, cards: m.cards, hue: m.hue, motif: m.motif, pick: m.pick, art_url: m.art_url ?? null }, res, false, from);
    } catch (e) { toast(e.message); } finally { busy = false; render(); }
  }

  function render() {
    dailyBtn.hidden = !session.progress?.[sport]?.daily_available;
    grid.replaceChildren(...shop.map((p) => el('article', { class: `pk-item pk-hover${p.locked ? ' locked' : ''}`, onpointermove: tiltPack, onpointerleave: untiltPack, 'aria-label': `${p.name}: ${p.pick ? `${p.cards} opções, escolha ${p.pick}` : `${p.cards} ${p.cards === 1 ? 'carta' : 'cartas'}`}` },
      packEl(el, p, sport, 'small'),
      el('div', { class: 'pk-info' },
        p.pick ? el('p', { class: 'small' }, `Veja ${p.cards} e fique com ${p.pick}`) : null,
        p.series ? el('p', { class: 'pk-series small', title: 'Pacote montado a partir das cartas que você importou desta categoria' },
          `Só cartas desta série: ${p.series_players} jogadores, média ${p.avg_overall}`) : null,
        p.min_level ? el('p', { class: `pk-level small${p.locked ? ' locked' : ''}`, title: 'Pacote liberado por nível: o nível sobe jogando (Progresso)' },
          p.locked ? `🔒 Liberado no nível ${p.min_level}` : `Exclusivo do nível ${p.min_level}+`) : null,
      ),
      el('div', { class: 'pk-buy' },
        p.price ? el('span', { class: 'pk-price' }, coinIcon(el), fmt(p.price))
          : el('span', { class: 'pk-price free', title: 'Abra quantas vezes quiser. Cartas exclusivas de outros pacotes não saem nele. Repetidas daqui vendem por 10% do valor: os RC vêm da Liga, da Draft League e do Draft rápido.' }, 'Grátis'),
        el('button', { class: `btn${p.locked || coins() < p.price ? ' ghost short' : ''}`, 'data-pack': p.id, disabled: p.locked || coins() < p.price ? true : null,
          title: p.locked ? `Chegue ao nível ${p.min_level} para comprar` : null, onclick: (e) => open(p, e.currentTarget) },
          p.locked ? `Nível ${p.min_level}` : coins() < p.price ? `Faltam ${fmt(p.price - coins())}` : 'Abrir')),
      oddsTable(p))));
    loadHistory();
    loadMine();
  }

  async function loadHistory() {
    const hist = await api(`/api/${sport}/openings?limit=12`).catch(() => []);
    historyBox.replaceChildren(el('h3', {}, 'Últimos pacotes'), hist.length ? el('div', { class: 'pk-hist' }, hist.map((o) => {
      const top = [...o.items].sort((a, b) => (b.card?.overall ?? 0) - (a.card?.overall ?? 0))[0];
      return el('div', { class: 'pk-hrow' },
        el('span', { class: 'muted small' }, new Date(o.opened_at).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })),
        el('b', {}, o.pack_name),
        el('span', {}, top?.card ? `${top.card.player_name} · ${top.card.overall}` : ''),
        o.pick && !o.picked ? el('span', { class: 'pk-guar' }, 'escolha pendente') : el('span', {}),
        el('button', { class: 'btn ghost', onclick: () => replay(o) }, o.pick && !o.picked ? 'Escolher' : 'Rever'));
    })) : el('p', { class: 'muted' }, 'Nenhum pacote aberto ainda.'));
  }

  view.replaceChildren(el('section', { class: 'pk-shop' },
    el('div', { class: 'page-head' }, el('h2', {}, 'Pacotes'),
      el('div', { class: 'pk-wallet' }, el('div', { class: 'pk-opts' }, el('label', {}, fastBox, 'Abertura rápida'), el('label', {}, soundBox, 'Som')), dailyBtn)),
    mineBox,
    grid,
    historyBox));
  render();

  let busy = false;
  // retângulo da embalagem clicada (antes de redesenhar a grade): a abertura parte dali
  const packRect = (btn) => {
    for (let n = btn?.parentElement; n && n !== document.body; n = n.parentElement) {
      const pk = n.querySelector('.pk-pack');
      if (pk) return pk.getBoundingClientRect();
    }
    return null;
  };
  async function open(p, btn) {
    if (busy) return;
    const from = packRect(btn);
    busy = true;
    if (btn) btn.disabled = true;
    try {
      const res = await api(`/api/${sport}/packs/${p.id}/open`, { method: 'POST', body: {} });
      session.setCoins(sport, res.coins);
      show(p, res, false, from);
    } catch (e) { toast(e.message); } finally { busy = false; render(); }
  }
  function replay(o) {
    const p = shop.find((x) => x.id === o.pack_id) ?? { name: o.pack_name, cards: o.items.length, hue: 'gold', pick: o.pick };
    show(p, o, true);
  }

  function show(p, res, isReplay, from = null) {
    const close = playOpening({ el, profiles, pack: p, sport, items: res.items, sfx, fast: fast && !isReplay, from,
      summary: (stage, ctx) => summaryGrid(stage, ctx, p, res, isReplay),
      onClose: () => { session.refresh().then(render).catch(() => {}); } });
    cleanup.push(close);
  }

  /** Grade final: todas as cartas virando; repetidas com venda rápida; pacote de escolha. */
  function summaryGrid(stage, { order, close, fx, sfx: s, levelOf, later }, p, res, isReplay) {
    const n = order.length;
    const picking = res.pick && !res.picked;
    // melhor carta em destaque (a 1ª da ordem: maior nível, depois maior overall); no pacote de
    // escolha todas ficam do mesmo tamanho, porque são opções equivalentes
    const featured = !picking && !res.pick && n > 1;
    const rest = featured ? n - 1 : n;
    const heroSize = Math.min(330, Math.round(innerHeight * 0.48));
    const size = featured ? (rest <= 4 ? 168 : rest <= 9 ? 136 : 90) : (n <= 3 ? 230 : n <= 5 ? 196 : n <= 10 ? 156 : 128);
    const sizeOf = (k) => (featured && k === 0 ? heroSize : size);
    const sold = new Set();
    const accent = (it) => profiles.for(it.card.rarity).accentColor ?? '#fff';
    const cells = order.map((it, k) => {
      const prof = profiles.for(it.card.rarity);
      const sellBtn = it.duplicate && it.user_card_id && !picking
        ? el('button', { class: 'pk-mini', onclick: async (e) => { e.preventDefault(); await sell([it]); } }, `Vender +${fmt(it.sell_value)}`) : null;
      const hero = featured && k === 0;
      const cell = el('a', { class: `pk-cell${hero ? ' hero' : ''}${res.picked && res.picked === it.card_id ? ' chosen' : ''}${res.picked && res.picked !== it.card_id ? ' faded' : ''}`,
        href: picking ? null : `#/carta/${it.card_id}`,
        style: `--i:${k};--rc:${accent(it)};--size:${sizeOf(k)}px`, 'data-lvl': levelOf(it.card), 'data-card': it.card_id,
        onclick: picking ? (e) => { e.preventDefault(); choose(it, cell); } : null },
        hero ? el('span', { class: 'pk-best' }, 'Melhor carta') : null,
        el('div', { class: 'pk-deal' }, el('div', { class: 'pk-face back' }, cardBack(el, prof)), el('div', { class: 'pk-face front' }, renderCard(it.card, prof, { size: sizeOf(k), still: true }))),
        hero ? el('span', { class: 'pk-best-meta' }, el('b', {}, `${it.card.overall}`), el('span', {}, it.card.rarity?.name ?? '')) : null,
        el('span', { class: 'cap' }, el('b', {}, it.card.player_name ?? ''), hero ? null : ` · ${it.card.overall}`),
        picking ? el('span', { class: 'pkt-tag pick' }, 'Escolher') : it.duplicate ? el('span', { class: 'pkt-tag dup' }, 'Repetida') : el('span', { class: 'pkt-tag new' }, 'Nova'),
        it.wished ? el('span', { class: 'pkt-tag wish', title: 'Estava na sua lista de desejos' }, '♥ Desejada') : null,
        sellBtn);
      it.cellEl = cell;
      return cell;
    });
    const dups = order.filter((it) => it.duplicate && it.user_card_id && !picking);
    const sellAll = dups.length > 1 ? el('button', { class: 'btn warn', onclick: () => sell(dups) }, `Vender ${dups.length} repetidas (+${fmt(dups.reduce((a, it) => a + it.sell_value, 0))})`) : null;
    const note = picking ? el('p', { class: 'pk-pickmsg' }, 'Escolha 1 carta para ficar. As outras não entram na coleção.')
      : el('p', { class: 'small muted' }, isReplay ? 'Revendo um pacote já aberto: as cartas já estão na sua coleção.' : 'As cartas já estão na sua coleção.');
    const news = order.filter((it) => !it.duplicate).length;
    const stats = picking ? null : el('p', { class: 'pk-stats' },
      el('span', {}, `${n} ${n === 1 ? 'carta' : 'cartas'}`),
      news ? el('span', { class: 'new' }, `${news} ${news === 1 ? 'nova' : 'novas'}`) : null,
      n - news ? el('span', { class: 'dup' }, `${n - news} ${n - news === 1 ? 'repetida' : 'repetidas'}`) : null);
    stage.append(el('div', { class: `pk-sum${featured ? ' featured' : ''}` },
      el('h2', {}, p.name), stats, note,
      featured ? el('div', { class: 'pk-sum-main' }, cells[0], el('div', { class: 'pk-grid' }, cells.slice(1))) : el('div', { class: 'pk-grid' }, cells),
      el('div', { class: 'row' }, sellAll,
        !isReplay && coins() >= (p.price ?? Infinity) ? el('button', { class: 'btn', onclick: () => { close(); open(p, null); } }, p.price ? `Abrir outro (${fmt(p.price)})` : 'Abrir outro (grátis)') : null,
        el('button', { class: 'btn ghost', onclick: close }, 'Voltar à loja'))));
    // cada carta vira com um "tique"; as de nível alto ganham um pulso de luz
    order.forEach((it, k) => later(() => {
      s.tick(k);
      if (it.lvl >= 3) {
        const r = it.cellEl.getBoundingClientRect();
        fx.ring(r.left + r.width / 2, r.top + r.height / 2, accent(it), { speed: 420, width: 8, life: 0.6 });
        fx.burst(r.left + r.width / 2, r.top + r.height / 2, accent(it), 14 + it.lvl * 6, 0.45);
      }
    }, 420 + k * 110));

    async function sell(list) {
      const ids = list.filter((it) => !sold.has(it.user_card_id)).map((it) => it.user_card_id);
      if (!ids.length) return;
      try {
        const r = await api('/api/collection/sell', { method: 'POST', body: { user_card_ids: ids } });
        ids.forEach((id) => sold.add(id));
        session.setCoins(sport, r.coins);
        for (const it of list) { it.cellEl.classList.add('sold'); it.cellEl.querySelector('.pk-mini')?.remove(); }
        sellAll?.remove();
        toast(`Vendidas: +${fmt(r.coins_earned)} RC`);
      } catch (e) { toast(e.message); }
    }
    async function choose(it, cell) {
      if (!await ask(`Ficar com ${it.card.player_name} (${it.card.overall})? As outras opções não entram na coleção.`, { title: 'Escolher carta', ok: 'Ficar com ela', cancel: 'Ver de novo' })) return;
      try {
        await api(`/api/openings/${res.id}/pick`, { method: 'POST', body: { card_id: it.card_id } });
        res.picked = it.card_id;
        for (const o of order) {
          o.cellEl.classList.toggle('chosen', o === it); o.cellEl.classList.toggle('faded', o !== it); o.cellEl.onclick = null; o.cellEl.href = `#/carta/${o.card_id}`;
          const tag = o.cellEl.querySelector('.pkt-tag');
          if (o === it) { tag.className = 'pkt-tag new'; tag.textContent = 'Sua'; } else tag.remove();
        }
        stage.querySelector('.pk-pickmsg').textContent = `${it.card.player_name} entrou na sua coleção.`;
        const r = cell.getBoundingClientRect();
        fx.ring(r.left + r.width / 2, r.top + r.height / 2, accent(it), { speed: 700, width: 18, life: 0.8 });
        fx.flash(0.3); s.impact(3);
      } catch (e) { toast(e.message); }
    }
  }
}

// ------------------------------------------------------------------ coleção
/** Embalagem com arte: inclina até 3° e o reflexo segue o cursor (Prompt Master §10). */
function tiltPack(e) {
  const pk = e.currentTarget.querySelector('.pk-pack.has-art');
  if (!pk) return;
  const r = pk.getBoundingClientRect();
  const x = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), y = Math.min(1, Math.max(0, (e.clientY - r.top) / r.height));
  pk.style.setProperty('--ry', `${((x - 0.5) * 6).toFixed(2)}deg`);
  pk.style.setProperty('--rx', `${((0.5 - y) * 6).toFixed(2)}deg`);
  pk.style.setProperty('--mx', `${Math.round(x * 100)}%`);
  pk.style.setProperty('--my', `${Math.round(y * 100)}%`);
}
function untiltPack(e) { const pk = e.currentTarget.querySelector('.pk-pack.has-art'); if (pk) for (const k of ['--rx', '--ry']) pk.style.setProperty(k, '0deg'); }

export async function collectionView(deps) {
  const { el, api, profiles, frame, view, sport, session, toast } = deps;
  frame(sport, 'colecao');
  if (!session.user) {
    view.replaceChildren(await loginPanel({ el, api, session, onDone: () => collectionView(deps) }));
    return;
  }
  const state = { rarity: '', q: '', mode: 'owned', sel: null };
  const body = el('div', {});
  const rarSel = el('select', { onchange: () => { state.rarity = rarSel.value; load(); } }, el('option', { value: '' }, 'Todas as raridades'));
  const qIn = el('input', { type: 'search', placeholder: 'Buscar jogador', oninput: () => { clearTimeout(qIn.t); qIn.t = setTimeout(() => { state.q = qIn.value.trim(); load(); }, 250); } });
  const modeSel = el('select', { onchange: () => { state.mode = modeSel.value; load(); } },
    el('option', { value: 'owned' }, 'Minhas cartas'), el('option', { value: 'fav' }, 'Favoritas'), el('option', { value: 'dup' }, 'Só repetidas'),
    el('option', { value: 'missing' }, 'Faltando'), el('option', { value: 'wish' }, 'Lista de desejos'), el('option', { value: 'album' }, 'Álbum'));
  const bars = el('div', { class: 'col-bars' });
  const head = el('div', { class: 'col-head' });
  const side = el('aside', { class: 'col-side', 'aria-label': 'Carta selecionada' });
  const sellSlot = el('div', { class: 'col-sell' });
  const layout = el('div', { class: 'col-layout' }, body, side);
  view.replaceChildren(el('section', { class: 'col-page' }, head, bars, el('div', { class: 'filters col-tools' }, modeSel, rarSel, qIn, sellSlot),
    layout));

  let first = true;
  let marks = { fav: new Set(), wish: new Set() };
  // botão de lista de desejos (coração) sobre uma carta que falta
  const wishBtn = (card) => {
    const b = el('button', { type: 'button', class: `col-wish${marks.wish.has(card.id) ? ' on' : ''}`, 'aria-pressed': String(marks.wish.has(card.id)),
      title: marks.wish.has(card.id) ? 'Tirar da lista de desejos' : 'Pôr na lista de desejos', 'aria-label': `Lista de desejos: ${card.player_name}`,
      onclick: async () => {
        try {
          const on = await toggleMark(api, sport, card.id, 'wish');
          b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); b.title = on ? 'Tirar da lista de desejos' : 'Pôr na lista de desejos';
          toast(on ? `${card.player_name} entrou na lista de desejos` : `${card.player_name} saiu da lista de desejos`);
          if (!on && state.mode === 'wish') load();
        } catch (e) { toast(e.message); }
      } }, '♥');
    return b;
  };
  const missingCell = (card, extra = null) => el('div', { class: 'col-cell' },
    el('a', { class: 'card-cell missing', href: `#/carta/${card.id}`, style: '--cw:150px' },
      renderCard(card, profiles.for(card.rarity), { size: 150, still: true }), el('span', { class: 'cap' }, card.player_name), extra), wishBtn(card));
  let albumOff = null;
  async function load() {
    albumOff?.(); albumOff = null;
    // álbum: tela própria (páginas por clube, nação, liga ou raridade), com filtros próprios
    rarSel.hidden = qIn.hidden = side.hidden = state.mode === 'album';
    layout.classList.toggle('album', state.mode === 'album');
    if (state.mode === 'album' && !first) {
      sellSlot.replaceChildren(); side.replaceChildren();
      albumOff = await renderAlbum({ el, api, profiles, sport, toast, session, cleanup: deps.cleanup }, body);
      return;
    }
    marks = await loadMarks(api, sport, { fresh: first });
    const qs = new URLSearchParams({ limit: state.mode === 'fav' ? '500' : '200' });
    if (state.rarity) qs.set('rarity', state.rarity);
    if (state.q && state.mode !== 'missing') qs.set('q', state.q);
    if (state.mode === 'dup') qs.set('dup', '1');
    const data = await api(`/api/${sport}/collection?${qs}`);
    if (first) {
      first = false;
      for (const r of data.by_rarity) rarSel.append(el('option', { value: r.id }, r.name));
      api(`/api/${sport}/collection/seen`, { method: 'POST', body: {} }).catch(() => {});
    }
    const c = data.completion;
    head.replaceChildren(el('div', {}, el('h2', {}, 'Coleção'), el('p', { class: 'muted' }, `${fmt(c.discovered)} de ${fmt(c.total)} cartas descobertas (${String(c.percent).replace('.', ',')}%), ${fmt(c.owned)} com você agora`)));
    bars.replaceChildren(...data.by_rarity.map((r) => el('button', { class: `col-bar${state.rarity === r.id ? ' on' : ''}`, style: `flex-grow:${Math.max(1, Math.log10(r.total + 1)).toFixed(2)}`,
      'aria-pressed': String(state.rarity === r.id), title: `${r.name}: ${r.discovered} de ${r.total}. Clique para filtrar`, onclick: () => { state.rarity = state.rarity === r.id ? '' : r.id; rarSel.value = state.rarity; load(); } },
      el('span', {}, r.name), el('i', { style: `--p:${r.percent}%;--rc:${profiles.for({ id: r.id }).accentColor ?? 'var(--teal)'}` }), el('small', {}, `${r.discovered}/${r.total}`))));

    if (state.mode === 'missing') {
      sellSlot.replaceChildren();
      side.replaceChildren();
      const m = await api(`/api/${sport}/collection/missing?limit=120${state.rarity ? `&rarity=${state.rarity}` : ''}`);
      body.replaceChildren(m.cards.length ? el('div', { class: 'grid col-grid' }, m.cards.map((card) => missingCell(card)))
        : el('p', { class: 'muted' }, 'Nada faltando aqui.'));
      return;
    }
    // lista de desejos: as cartas que você quer, com aviso quando já tem; o pacote avisa quando uma sair
    if (state.mode === 'wish') {
      sellSlot.replaceChildren();
      side.replaceChildren();
      const w = await api(`/api/${sport}/marks?views=1`);
      const owned = new Set(w.owned);
      const list = w.wish.map((id) => w.cards[id]).filter(Boolean)
        .filter((c) => (!state.rarity || c.rarity?.id === state.rarity || c.rarity_id === state.rarity) && (!state.q || c.player_name.toLowerCase().includes(state.q.toLowerCase())));
      body.replaceChildren(list.length ? el('div', { class: 'grid col-grid' }, list.map((card) => missingCell(card, owned.has(card.id) ? el('span', { class: 'col-got' }, 'Você já tem') : null)))
        : el('div', { class: 'msg' }, w.wish.length ? 'Nenhuma carta da lista com esse filtro.' : 'Sua lista de desejos está vazia. Em "Faltando", toque no coração de uma carta para guardar aqui. Quando ela sair num pacote, a abertura avisa.'));
      return;
    }
    if (state.mode === 'fav') data.cards = data.cards.filter((x) => marks.fav.has(x.card_id));
    const dups = data.cards.filter((x) => x.copies > 1);
    const extra = dups.reduce((a, x) => a + (x.dup_sell_total ?? (x.copies - 1) * x.sell_value), 0);
    sellSlot.replaceChildren(...[
      dups.length ? el('button', { class: 'btn ghost', onclick: async () => {
        if (!await ask(`Vender as cópias repetidas de ${dups.length} cartas por ${fmt(extra)} RC? Fica 1 de cada.`, { title: 'Vender repetidas', ok: `Vender por ${fmt(extra)} RC` })) return;
        try {
          const r = await api('/api/collection/sell', { method: 'POST', body: { user_card_ids: dups.flatMap((x) => x.user_card_ids.slice(1)) } });
          session.setCoins(sport, r.coins); toast(`Repetidas vendidas: +${fmt(r.coins_earned)} RC`); load();
        } catch (e) { toast(e.message); }
      } }, `Vender repetidas (+${fmt(extra)} RC)`) : null].filter(Boolean));
    body.replaceChildren(...[
      data.cards.length ? el('div', { class: 'grid col-grid' }, data.cards.map((x) => el('a', { class: `card-cell${state.sel === x.card_id ? ' sel' : ''}`, href: `#/carta/${x.card_id}`, style: '--cw:170px',
        // clique seleciona e mostra o painel ao lado (Ctrl/clique do meio ainda abre a página da carta)
        onclick: (e) => { if (e.ctrlKey || e.metaKey || e.shiftKey || e.button) return; e.preventDefault(); select(x, e.currentTarget); } },
        el('div', { class: 'col-card' }, renderCard(x.card, profiles.for(x.card.rarity), { size: 170, still: true }),
          x.copies > 1 ? el('span', { class: 'col-copies' }, `×${x.copies}`) : null, x.is_new ? el('span', { class: 'col-new' }, 'NOVA') : null,
          marks.fav.has(x.card_id) ? el('span', { class: 'col-fav', title: 'Favorita', 'aria-label': 'Favorita' }, '★') : null),
        el('span', { class: 'cap' }, x.card.player_name))))
        : state.mode === 'fav' ? el('div', { class: 'msg' }, 'Nenhuma favorita ainda. Selecione uma carta sua e toque em "Favoritar" para achar rápido aqui.')
        : el('div', { class: 'msg' }, 'Nenhuma carta aqui ainda. ', el('a', { href: `#/${sport === 'football' ? 'futebol' : 'basquete'}/pacotes` }, 'Abra um pacote')),
    ].filter(Boolean));
    const keep = data.cards.find((x) => x.card_id === state.sel);
    if (keep) select(keep); else if (data.cards[0] && innerWidth > 1000) select(data.cards[0]); else side.replaceChildren();
  }

  /** Painel de detalhe: carta grande, dados e ações (vender repetidas, usar no time, página da carta). */
  function select(x, cellEl) {
    state.sel = x.card_id;
    for (const c of body.querySelectorAll('.card-cell.sel')) c.classList.remove('sel');
    (cellEl ?? body.querySelector(`.card-cell[href="#/carta/${x.card_id}"]`))?.classList.add('sel');
    const c = x.card;
    const slug = sport === 'football' ? 'futebol' : 'basquete';
    const row = (k, v) => (v ? el('div', {}, el('dt', {}, k), el('dd', {}, v)) : null);
    const extra = x.copies - 1;
    side.replaceChildren(el('div', { class: 'col-side-in' },
      renderCard(c, profiles.for(c.rarity), { size: 250 }),
      el('h3', {}, c.player_name),
      el('p', { class: 'muted small' }, `${c.rarity?.name ?? ''} · ${c.overall}`),
      el('dl', {},
        row('Posição', [c.position, ...(c.alt_positions ?? [])].filter(Boolean).join(' / ')),
        row(sport === 'football' ? 'Clube' : 'Time', c.team?.name),
        row('Nação', c.nation?.name),
        row('Rating', ORIGIN_TAG[c.origin] ?? c.origin),
        row('Cópias', String(x.copies)),
        row('Venda', extra ? `${fmt(x.dup_sell_total ?? extra * x.sell_value)} pelas ${extra === 1 ? 'repetida' : `${extra} repetidas`}` : 'só quando repetir')),
      el('div', { class: 'col-side-act' },
        el('a', { class: 'btn', href: `#/${slug}/time` }, 'Usar no time'),
        (() => {
          const isFav = marks.fav.has(x.card_id);
          return el('button', { class: 'btn ghost', 'aria-pressed': String(isFav), onclick: async () => {
            try { const on = await toggleMark(api, sport, x.card_id, 'fav'); toast(on ? 'Favoritada' : 'Tirada das favoritas'); await load(); } catch (e) { toast(e.message); }
          } }, isFav ? '★ Tirar das favoritas' : '☆ Favoritar');
        })(),
        el('button', { class: 'btn ghost', onclick: () => {
          const t = addToCompare(c);
          toast(t.length === 2 ? `Comparando ${t[0].name} e ${t[1].name}` : `${c.player_name} na comparação: escolha mais uma carta`);
          window.dispatchEvent(new Event('kjh-compare'));
        } }, 'Comparar'),
        extra ? el('button', { class: 'btn warn', onclick: async () => {
          if (!await ask(`Vender ${extra} ${extra === 1 ? 'cópia repetida' : 'cópias repetidas'} de ${c.player_name} por ${fmt(x.dup_sell_total ?? extra * x.sell_value)} RC? Fica 1.`)) return;
          try {
            const r = await api('/api/collection/sell', { method: 'POST', body: { user_card_ids: x.user_card_ids.slice(1) } });
            session.setCoins(sport, r.coins); toast(`Repetidas vendidas: +${fmt(r.coins_earned)} RC`); load();
          } catch (e) { toast(e.message); }
        } }, `Vender ${extra} ${extra === 1 ? 'repetida' : 'repetidas'}`) : null,
        el('a', { class: 'btn ghost', href: `#/carta/${c.id}` }, 'Ver página da carta'))));
  }
  await load();
}
