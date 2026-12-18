// Amigos (Fase 9): salas com código para Draft e Fatal entre amigos, e trocas de cartas.
//
// Tudo é decidido no servidor (server/multi): esta tela só mostra o estado e envia as ações.
// O estado das salas chega pelo WebSocket (/ws); se a conexão cair, a tela reconecta sozinha
// e pede o estado mandando a última versão que viu — o servidor só responde se houver novidade.

import { renderCard } from './card.js';
import { loginPanel } from './packs.js';
import { chip, overlay, put, surname, draftView } from './squad.js';
import { collectionPicker } from './modes.js';
import { ask } from './ui-dialog.js';
import { championshipBox, rivalsBox, championshipView } from './championship.js';

const fmt = (n) => Number(n ?? 0).toLocaleString('pt-BR');
const MODE_NAME = { draft: 'Draft', fatal: 'Fatal' };
const STATUS_NAME = { lobby: 'Esperando jogadores', playing: 'Em jogo', finished: 'Encerrada', abandoned: 'Fechada' };
const TRADE_STATUS = { pending: 'Aguardando resposta', accepted: 'Aceita · falta confirmar', completed: 'Concluída', rejected: 'Recusada', cancelled: 'Cancelada', failed: 'Falhou' };
const slug = (sport) => (sport === 'basketball' ? 'basquete' : 'futebol');

// ------------------------------------------------------------------ conexão ao vivo
/** WebSocket com reconexão automática. Lembra as salas acompanhadas e a última versão de cada uma. */
function liveSocket({ onMessage, onStatus }) {
  const watching = new Map(); // room_id → última versão vista
  let ws = null, retry = null, ping = null, tries = 0, closed = false;
  const send = (m) => { if (ws?.readyState === 1) ws.send(JSON.stringify(m)); };
  function open() {
    const token = localStorage.getItem('kjh.session');
    if (!token || closed) return;
    onStatus('connecting');
    ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws?token=${encodeURIComponent(token)}`);
    ws.onopen = () => {
      tries = 0;
      onStatus('on');
      for (const [id, version] of watching) send({ type: 'watch', room_id: id, version });
      ping = setInterval(() => send({ type: 'ping' }), 15000);
    };
    ws.onmessage = (e) => {
      let m;
      try { m = JSON.parse(e.data); } catch { return; }
      if (m.type === 'room' && watching.has(m.room.id)) watching.set(m.room.id, m.room.version);
      onMessage(m);
    };
    ws.onclose = () => {
      clearInterval(ping);
      if (closed) return;
      onStatus('off');
      retry = setTimeout(open, Math.min(8000, 600 * 2 ** tries++));
    };
  }
  open();
  return {
    watch(id, version = null) { watching.set(id, version); send({ type: 'watch', room_id: id, version }); },
    seen(id, version) { if (watching.has(id)) watching.set(id, version); },
    close() { closed = true; clearTimeout(retry); clearInterval(ping); ws?.close(); },
  };
}

function statusDot(el) {
  const dot = el('span', { class: 'mp-conn', title: 'Conexão ao vivo' }, el('i'), el('span', {}, 'conectando…'));
  return {
    node: dot,
    set(s) {
      dot.dataset.s = s;
      dot.lastChild.textContent = s === 'on' ? 'ao vivo' : s === 'off' ? 'sem conexão · tentando de novo' : 'conectando…';
    },
  };
}

// ------------------------------------------------------------------ tela principal
export async function multiView(deps) {
  const { el, api, frame, view, sport, session, cleanup } = deps;
  frame(sport, 'amigos');
  if (!session.user) {
    view.replaceChildren(await loginPanel({ el, api, session, onDone: () => multiView(deps) }));
    return;
  }
  const conn = statusDot(el);
  const handlers = new Set();
  const live = liveSocket({ onStatus: conn.set, onMessage: (m) => { for (const h of handlers) h(m); } });
  cleanup.push(() => live.close());
  const ctx = { ...deps, live, handlers, conn };
  const [what, id] = deps.sub ?? [];
  if (what === 'sala' && id) return roomView(ctx, decodeURIComponent(id));
  if (what === 'campeonato' && id) return championshipView(ctx, decodeURIComponent(id));
  return homeView(ctx);
}

async function homeView(ctx) {
  const { el, api, view, sport, toast, handlers, conn } = ctx;
  const { config, rooms, invites = [] } = await api(`/api/${sport}/rooms`);
  const net = await api('/api/network').catch(() => ({ lan: [] }));
  const go = (room) => { location.hash = `#/${slug(sport)}/amigos/sala/${room.id}`; };

  const size = el('select', { 'aria-label': 'Jogadores no draft' },
    Array.from({ length: config.max_players.draft - 1 }, (_, i) => i + 2).map((n) => el('option', { value: n, selected: n === 4 ? true : null }, `até ${n} jogadores`)));
  const create = async (mode) => {
    try { go(await api(`/api/${sport}/rooms`, { method: 'POST', body: { mode, max_players: Number(size.value) } })); } catch (e) { toast(e.message); }
  };
  const code = el('input', { class: 'mp-code-in', maxlength: config.code_length, placeholder: 'CÓDIGO', autocapitalize: 'characters', 'aria-label': 'Código da sala' });
  const join = async (e) => {
    e.preventDefault();
    try { go(await api('/api/rooms/join', { method: 'POST', body: { code: code.value.trim() } })); } catch (err) { toast(err.message); }
  };
  const roomRow = (r) => {
    const me = r.members.find((m) => m.user_id === r.me);
    return el('a', { class: `mp-room ${r.status}`, href: `#/${slug(sport)}/amigos/sala/${r.id}` },
      el('b', { class: 'mp-code' }, r.code), el('span', {}, MODE_NAME[r.mode]),
      el('span', { class: 'muted small' }, `${r.members.length}/${r.max_players} · ${r.members.map((m) => m.username).join(', ')}`),
      el('span', { class: 'mp-tag' }, STATUS_NAME[r.status]),
      r.status === 'finished' && r.draft?.ranking ? el('small', {}, `${r.draft.ranking.find((x) => x.user_id === r.me)?.place ?? '–'}º lugar`) : null,
      r.status === 'finished' && r.fatal?.result ? el('small', {}, r.fatal.result.winner == null ? 'Empate' : r.fatal.result.winner === r.me ? 'Vitória' : 'Derrota') : null,
      me?.host && r.status === 'lobby' ? el('small', { class: 'muted' }, 'você é o dono') : null);
  };

  const tradesBox = el('div', { class: 'mp-trades' });
  const refreshTrades = () => tradesPanel(ctx, tradesBox);
  handlers.add((m) => { if (m.type === 'trades') refreshTrades(); });

  // Convites diretos: aparecem aqui e chegam ao vivo pelo WebSocket.
  const invitesBox = el('div', { class: 'mp-invites' });
  const drawInvites = (list) => put(invitesBox, list.length ? [el('h3', {}, 'Convites'), el('div', { class: 'mp-rooms' }, list.map((i) =>
    el('div', { class: 'mp-room lobby mp-invite' }, el('b', { class: 'mp-code' }, i.code), el('span', {}, MODE_NAME[i.mode]),
      el('span', { class: 'muted small' }, `${i.by ? `${i.by.username} chamou você` : 'Convite'} · ${i.players}/${i.max_players}`),
      el('button', { class: 'btn', onclick: async () => { try { go(await api('/api/rooms/join', { method: 'POST', body: { code: i.code } })); } catch (e) { toast(e.message); } } }, 'Entrar'))))] : null);
  drawInvites(invites);
  handlers.add((m) => { if (m.type === 'invites') api(`/api/${sport}/rooms`).then((r) => { drawInvites(r.invites ?? []); if (r.invites?.length) toast('Você recebeu um convite para uma sala'); }, () => {}); });

  put(view, el('section', { class: 'mp' },
    el('div', { class: 'mp-head' },
      el('div', {}, el('h2', {}, 'Jogar com amigos'),
        el('p', { class: 'lead' }, 'Crie uma sala e passe o código.'),
        net.hosting === false ? el('p', { class: 'small mp-warn' }, 'Aberto só neste computador. Para os amigos entrarem, ligue "Hospedar para amigos" no menu Jogo.') : null,
        net.lan.length && net.hosting !== false ? el('p', { class: 'small' }, 'Endereço para os amigos na mesma rede: ', net.lan.flatMap((u, i) => [i ? ' ou ' : '', el('code', {}, u)])) : null,
        el('details', { class: 'how' }, el('summary', {}, 'Jogar pela internet'), el('p', {}, 'Use Tailscale ou ZeroTier (veja o guia em docs/MULTIPLAYER.md). Cada amigo entra com o próprio perfil.'))),
      conn.node),
    el('div', { class: 'mp-cols' },
      el('div', { class: 'mp-box' },
        el('h3', {}, 'Nova sala'),
        el('div', { class: 'mp-new' },
          el('div', { class: 'mp-mode' }, el('b', {}, 'Draft'),
            el('small', { class: 'muted' }, 'Todos montam um time com as mesmas opções. Grátis.'),
            el('div', { class: 'row' }, size, el('button', { class: 'btn', onclick: () => create('draft') }, 'Criar sala de Draft'))),
          el('div', { class: 'mp-mode' }, el('b', {}, 'Fatal 1×1'),
            el('small', { class: 'muted' }, 'Você contra um amigo, com cartas da coleção.'),
            el('div', { class: 'row' }, el('button', { class: 'btn', onclick: () => create('fatal') }, 'Criar sala de Fatal')))),
        invitesBox,
        el('h3', {}, 'Entrar com código'),
        el('form', { class: 'row', onsubmit: join }, code, el('button', { class: 'btn', type: 'submit' }, 'Entrar'),
          el('button', { class: 'btn ghost', type: 'button', title: 'Assistir sem ocupar vaga', onclick: async () => {
            try { go(await api('/api/rooms/spectate', { method: 'POST', body: { code: code.value.trim() } })); } catch (err) { toast(err.message); }
          } }, 'Assistir')),
        el('details', { class: 'how' }, el('summary', {}, 'Prêmios'), el('p', {}, `Draft: ${config.draft_prizes_by_place.map((c, i) => `${i + 1}º lugar ${fmt(c)}`).join(', ')}, demais ${fmt(config.draft_participation)}. Fatal: vitória ${fmt(config.fatal.win)}, empate ${fmt(config.fatal.draw)}, derrota ${fmt(config.fatal.loss)}. Até ${config.rewarded_per_day} partidas premiadas por dia.`)),
        el('h3', {}, 'Suas salas'),
        rooms.length ? el('div', { class: 'mp-rooms' }, rooms.map(roomRow)) : el('p', { class: 'muted' }, 'Nenhuma sala ainda.')),
      el('div', { class: 'mp-box' }, el('h3', {}, 'Trocas'), tradesBox)),
    // Fase 7: campeonato entre amigos e retrospecto
    el('div', { class: 'mp-cols' }, await championshipBox(ctx), await rivalsBox(ctx))));
  await refreshTrades();
}

// ------------------------------------------------------------------ trocas
async function tradesPanel(ctx, box) {
  const { el, api, sport, toast, session, profiles } = ctx;
  const list = await api(`/api/${sport}/trades`).catch((e) => { toast(e.message); return []; });
  const cardsRow = (side, cards) => el('div', { class: 'mp-tside' },
    side.cards.map((x) => (cards[x.card_id] ? chip(el, profiles, cards[x.card_id]) : el('span', { class: 'muted small' }, 'carta indisponível'))),
    side.coins ? el('span', { class: 'pk-coins' }, el('i', { class: 'coin' }), el('b', {}, fmt(side.coins))) : null,
    !side.cards.length && !side.coins ? el('span', { class: 'muted small' }, 'nada') : null);
  const act = async (t, action, question = null) => {
    if (question && !await ask(question)) return;
    try {
      await api(`/api/trades/${t.id}/${action}`, { method: 'POST', body: {} });
      if (action === 'confirm') { await session.refresh(); toast('Troca concluída! As cartas já estão na coleção.'); }
    } catch (e) { toast(e.message); }
    tradesPanel(ctx, box);
  };
  const when = (s) => new Date(/Z$|[+-]\d\d:?\d\d$/.test(s) ? s : `${s.replace(' ', 'T')}Z`).toLocaleString('pt-BR');
  const row = (t) => {
    const other = t.direction === 'out' ? t.to : t.from;
    const mine = t.direction === 'out' ? t.offer : t.request;
    const theirs = t.direction === 'out' ? t.request : t.offer;
    const actions = [];
    if (t.direction === 'in' && t.status === 'pending') {
      actions.push(el('button', { class: 'btn', onclick: () => act(t, 'accept') }, 'Aceitar'),
        el('button', { class: 'btn ghost', onclick: () => newTrade(ctx, () => tradesPanel(ctx, box), {
          counterOf: t.id, to: other.username,
          give: t.request.cards.filter((x) => t.cards[x.card_id]).map((x) => [x.user_card_id, t.cards[x.card_id]]),
          want: t.offer.cards.filter((x) => t.cards[x.card_id]).map((x) => [x.user_card_id, t.cards[x.card_id]]),
          coinsGive: t.request.coins, coinsWant: t.offer.coins,
        }) }, 'Contraproposta'),
        el('button', { class: 'btn ghost', onclick: () => act(t, 'reject') }, 'Recusar'));
    } else if (t.direction === 'in' && t.status === 'accepted') {
      actions.push(el('span', { class: 'muted small' }, `Esperando ${other.username} confirmar.`), el('button', { class: 'btn ghost', onclick: () => act(t, 'reject', 'Desistir desta troca?') }, 'Desistir'));
    } else if (t.direction === 'out' && t.status === 'pending') {
      actions.push(el('span', { class: 'muted small' }, `Esperando ${other.username} responder.`), el('button', { class: 'btn ghost', onclick: () => act(t, 'cancel') }, 'Cancelar'));
    } else if (t.direction === 'out' && t.status === 'accepted') {
      actions.push(el('button', { class: 'btn', onclick: () => act(t, 'confirm', 'Confirmar a troca? As cartas e os RC mudam de dono na hora.') }, 'Confirmar troca'),
        el('button', { class: 'btn ghost', onclick: () => act(t, 'cancel') }, 'Cancelar'));
    }
    return el('div', { class: `mp-trade ${t.status}` },
      el('div', { class: 'row' }, el('b', {}, t.direction === 'out' ? `Para ${other.username}` : `De ${other.username}`),
        el('span', { class: 'mp-tag' }, t.expired ? 'Expirou sem resposta' : t.countered_by ? 'Respondida com contraproposta' : TRADE_STATUS[t.status]),
        t.counter_of ? el('span', { class: 'mp-tag' }, 'contraproposta') : null,
        el('span', { class: 'muted small' }, when(t.updated_at)),
        t.expires_at ? el('span', { class: 'muted small' }, `expira ${new Date(t.expires_at).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}`) : null),
      el('div', { class: 'mp-tgrid' }, el('small', {}, 'Você dá'), cardsRow(mine, t.cards), el('small', {}, 'Você recebe'), cardsRow(theirs, t.cards)),
      actions.length ? el('div', { class: 'row' }, actions) : null);
  };
  const open = list.filter((t) => ['pending', 'accepted'].includes(t.status));
  const done = list.filter((t) => !['pending', 'accepted'].includes(t.status));
  put(box,
    el('details', { class: 'how' }, el('summary', {}, 'Como funciona'), el('p', {}, 'Quem recebe aceita, recusa ou faz uma contraproposta; depois do aceite, quem propôs confirma. Cartas em troca ficam reservadas (não dá para vender). Cartas do time ativo não entram em troca. Troca parada por 48 horas expira e as cartas voltam a ficar livres.')),
    el('button', { class: 'btn', onclick: () => newTrade(ctx, () => tradesPanel(ctx, box)) }, 'Propor troca'),
    open.length ? open.map(row) : el('p', { class: 'muted' }, 'Nenhuma troca em aberto.'),
    done.length ? el('details', {}, el('summary', {}, `Histórico (${done.length})`), done.map(row)) : null);
}

/** Lista simples para escolher cartas de outra pessoa (as que ela pode trocar). */
function pickFrom(ctx, { title, rows, chosen, max, onDone }) {
  const { el, profiles } = ctx;
  const { box, close } = overlay(el, { onClose: onDone });
  const grid = el('div', { class: 'sq-opts list' });
  const count = el('b');
  const render = () => {
    count.textContent = `${chosen.size}/${max}`;
    put(grid, rows.length ? rows.map((r) => {
      const on = chosen.has(r.user_card_id);
      return el('button', { class: `sq-opt${on ? ' on' : ''}`, 'aria-pressed': on ? 'true' : 'false', onclick: () => {
        if (on) chosen.delete(r.user_card_id); else if (chosen.size < max) chosen.set(r.user_card_id, r.card);
        render();
      } }, chip(el, profiles, r.card));
    }) : el('p', { class: 'muted' }, 'Essa pessoa não tem cartas disponíveis para troca neste esporte.'));
  };
  put(box, el('div', { class: 'row' }, el('h3', {}, title), count, el('span', { style: 'flex:1' }), el('button', { class: 'btn', onclick: close }, 'Pronto')), grid);
  render();
}

/** Nova proposta. Com preset.counterOf, é uma contraproposta: a pessoa vem fixa e as cartas já vêm invertidas. */
async function newTrade(ctx, done, preset = null) {
  const { el, api, sport, toast, session, profiles } = ctx;
  const people = (await api('/api/profiles')).filter((p) => p.id !== session.user.id);
  const { box, close } = overlay(el, {});
  if (!people.length) {
    put(box, el('h3', {}, 'Propor troca'), el('p', { class: 'muted' }, 'Ainda não há outros perfis neste servidor. Peça para seu amigo criar um perfil entrando pelo endereço do seu computador.'),
      el('button', { class: 'btn', onclick: close }, 'Fechar'));
    return;
  }
  const give = new Map(preset?.give ?? []), want = new Map(preset?.want ?? []);
  let theirRows = [];
  const who = el('select', { 'aria-label': 'Com quem trocar' }, el('option', { value: '' }, 'Escolha um amigo'),
    people.map((p) => el('option', { value: p.username }, p.display_name && p.display_name !== p.username ? `${p.display_name} (${p.username})` : p.username)));
  const coinsGive = el('input', { type: 'number', min: 0, step: 50, value: preset?.coinsGive ?? 0, 'aria-label': 'RC que você dá' });
  const coinsWant = el('input', { type: 'number', min: 0, step: 50, value: preset?.coinsWant ?? 0, 'aria-label': 'RC que você pede' });
  // prazo para responder (o servidor aceita 12, 24, 48 ou 72 h); a contraproposta herda o da original
  const hours = el('select', { 'aria-label': 'Prazo para responder', class: 'mp-hours' }, [12, 24, 48, 72].map((h) => el('option', { value: h, selected: h === 48 }, `${h} h`)));
  const giveBox = el('div', { class: 'mp-tside' }), wantBox = el('div', { class: 'mp-tside' });
  const draw = () => {
    put(giveBox, give.size ? [...give.values()].map((c) => chip(el, profiles, c)) : el('span', { class: 'muted small' }, 'nenhuma carta'));
    put(wantBox, want.size ? [...want.values()].map((c) => chip(el, profiles, c)) : el('span', { class: 'muted small' }, 'nenhuma carta'));
  };
  const wantBtn = el('button', { class: 'btn ghost', disabled: true, onclick: () => pickFrom(ctx, { title: `Cartas de ${who.value}`, rows: theirRows, chosen: want, max: 20, onDone: draw }) }, 'Escolher cartas do amigo');
  who.onchange = async () => {
    want.clear();
    wantBtn.disabled = true;
    theirRows = who.value ? await api(`/api/${sport}/tradeable/${encodeURIComponent(who.value)}`).catch((e) => { toast(e.message); return []; }) : [];
    wantBtn.disabled = !who.value;
    draw();
  };
  const send = async () => {
    if (!who.value) return toast('Escolha com quem trocar.');
    try {
      const offer = { user_card_ids: [...give.keys()], coins: Number(coinsGive.value) || 0 };
      const request = { user_card_ids: [...want.keys()], coins: Number(coinsWant.value) || 0 };
      if (preset?.counterOf) await api(`/api/trades/${preset.counterOf}/counter`, { method: 'POST', body: { offer, request } });
      else await api(`/api/${sport}/trades`, { method: 'POST', body: { to: who.value, offer, request, hours: Number(hours.value) } });
      toast(preset?.counterOf ? 'Contraproposta enviada. A proposta original foi recusada.' : 'Proposta enviada.');
      close();
      done();
    } catch (e) { toast(e.message); }
  };
  put(box, el('div', { class: 'mp-newtrade' },
    el('h3', {}, preset?.counterOf ? 'Contraproposta' : 'Propor troca'),
    preset?.counterOf ? el('p', { class: 'muted small' }, 'Ajuste as cartas e os RC. Ao enviar, a proposta original é recusada e esta vai para a outra pessoa.') : null,
    el('label', {}, 'Com ', who),
    el('div', { class: 'mp-tgrid' },
      el('small', {}, 'Você dá'), el('div', {}, giveBox, el('div', { class: 'row' },
        el('button', { class: 'btn ghost', onclick: () => collectionPicker(ctx, { title: 'Suas cartas para a troca', max: 20, chosen: give, onChange: (_, fin) => { if (fin) draw(); } }) }, 'Escolher minhas cartas'),
        el('label', { class: 'small' }, 'RC ', coinsGive))),
      el('small', {}, 'Você pede'), el('div', {}, wantBox, el('div', { class: 'row' }, wantBtn, el('label', { class: 'small' }, 'RC ', coinsWant)))),
    preset?.counterOf ? null : el('label', { class: 'small', title: 'Sem resposta (ou sem confirmação) nesse prazo, a proposta expira e as cartas voltam a ficar livres' }, 'Prazo para responder ', hours),
    el('div', { class: 'row' }, el('button', { class: 'btn', onclick: send }, preset?.counterOf ? 'Enviar contraproposta' : 'Enviar proposta'), el('button', { class: 'btn ghost', onclick: close }, 'Fechar'))));
  draw();
  if (preset?.to) {
    who.value = preset.to;
    who.disabled = true;
    const kept = new Map(want);
    await who.onchange();
    for (const [k, v] of kept) want.set(k, v); // mantém as cartas da proposta original
    draw();
  }
}

// ------------------------------------------------------------------ sala
async function roomView(ctx, roomId) {
  const { el, api, view, sport, toast, session, live, handlers, conn } = ctx;
  let room = await api(`/api/rooms/${roomId}`);
  let phase = null; // o que está montado no corpo; só remonta quando muda
  const head = el('div', { class: 'mp-roomhead' });
  const membersEl = el('div', { class: 'mp-members' });
  const body = el('div', { class: 'mp-body' });
  const chatLog = el('ol', { class: 'mp-chatlog', 'aria-live': 'polite' });
  const chatIn = el('input', { type: 'text', maxlength: 200, placeholder: 'Mensagem para a sala', 'aria-label': 'Mensagem para a sala', autocomplete: 'off' });
  const sendChat = async (e) => {
    e?.preventDefault();
    const text = chatIn.value.trim();
    if (!text) return;
    if (await post('chat', { text })) chatIn.value = '';
  };
  const mutedEl = el('div', { class: 'row mp-muted' });
  const chatBox = el('details', { class: 'mp-chat', open: true }, el('summary', {}, 'Chat da sala'), chatLog, mutedEl,
    el('form', { class: 'row', onsubmit: sendChat }, chatIn, el('button', { class: 'btn ghost', type: 'submit' }, 'Enviar')));
  put(view, el('section', { class: 'mp' },
    el('div', { class: 'row' }, el('a', { href: `#/${slug(sport)}/amigos`, class: 'btn ghost' }, '← Salas e trocas'), el('span', { style: 'flex:1' }), conn.node),
    // partida de campeonato: de onde ela vem e o caminho de volta para a chave
    room.tournament ? el('p', { class: 'ch-call' }, `Partida do campeonato ${room.tournament.name ?? ''}: com os dois prontos, começa sozinha. `,
      el('a', { href: `#/${slug(sport)}/amigos/campeonato/${room.tournament.id}` }, 'Ver a chave'),
      // regras do campeonato: o baralho é conferido no "pronto"; categoria proibida já some da partida
      room.rules ? el('small', { class: 'ch-rules-line' }, ' Regras: ', [room.rules.deck_avg_max ? `overall médio do baralho até ${room.rules.deck_avg_max}` : null,
        room.rules.rarity_id ? 'só cartas da raridade do campeonato' : null, room.rules.banned_categories?.length ? `${room.rules.banned_categories.length} categoria(s) proibida(s)` : null].filter(Boolean).join(' · ')) : null) : null,
    head, membersEl, body, chatBox));
  let chatSeen = null;
  function drawChat() {
    const msgs = room.chat ?? [];
    const muted = room.muted ?? [];
    const key = `${msgs.length}:${msgs.at(-1)?.id ?? ''}:${muted.map((m) => m.user_id).join(',')}`;
    if (key === chatSeen) return;
    chatSeen = key;
    const host = room.host_user_id === room.me;
    // texto puro (textContent pelo el()): nada do que alguém digita vira HTML
    put(chatLog, msgs.length ? msgs.map((m) => {
      const mine = m.user_id === room.me;
      const acts = el('span', { class: 'mp-chatacts' },
        mine || host ? el('button', { type: 'button', class: 'linkish', title: 'Apagar mensagem', 'aria-label': 'Apagar mensagem', onclick: () => post('chat-delete', { id: m.id }) }, 'apagar') : null,
        !mine ? el('button', { type: 'button', class: 'linkish', title: `Silenciar ${name(m.user_id)}: as mensagens dessa pessoa somem para você, em todas as salas`, onclick: () => post('mute', { user_id: m.user_id }) }, 'silenciar') : null);
      return el('li', { class: mine ? 'me' : null },
        el('b', {}, mine ? 'você' : name(m.user_id)), ' ', el('span', {}, m.text),
        el('small', { class: 'muted' }, new Date(m.at).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })), acts);
    }) : el('li', { class: 'muted small' }, muted.length ? 'Nenhuma mensagem para mostrar (há pessoas silenciadas).' : 'Nenhuma mensagem ainda.'));
    put(mutedEl, muted.length ? [el('small', { class: 'muted' }, 'Silenciados:'), ...muted.map((m) =>
      el('button', { type: 'button', class: 'btn ghost mp-unmute', title: 'Voltar a mostrar as mensagens', onclick: () => post('mute', { user_id: m.user_id, muted: false }) }, `${m.username} ✕`))] : []);
    chatLog.scrollTop = chatLog.scrollHeight;
  }
  /** Revanche: abre (ou entra na) sala nova com o mesmo modo; os outros veem o botão aqui. */
  const rematchBtn = () => {
    const by = room.rematch?.by;
    const label = !room.rematch ? 'Revanche' : by === room.me ? 'Ir para a revanche' : `Entrar na revanche de ${name(by)}`;
    return el('button', { class: 'btn', onclick: async () => {
      try {
        const next = await api(`/api/rooms/${room.id}/rematch`, { method: 'POST', body: {} });
        location.hash = `#/${slug(sport)}/amigos/sala/${next.id}`;
      } catch (e) { toast(e.message); }
    } }, label);
  };

  const post = async (path, b = {}) => {
    try { apply(await api(`/api/rooms/${room.id}/${path}`, { method: 'POST', body: b })); return true; } catch (e) { toast(e.message); return false; }
  };
  const name = (uid) => room.members.find((m) => m.user_id === uid)?.username ?? room.spectators?.find((m) => m.user_id === uid)?.username ?? 'saiu';
  const entryText = (e) => (!e ? '' : e.status === 'building' ? 'montando o time…' : e.status === 'finished' ? `time enviado · ${e.points} pts` : e.status === 'abandoned' ? 'desistiu' : '');

  function drawHead() {
    const copy = el('button', { class: 'btn ghost', onclick: () => navigator.clipboard?.writeText(room.code).then(() => toast('Código copiado.'), () => {}) }, 'Copiar');
    put(head, el('small', { class: 'muted' }, `${MODE_NAME[room.mode]} · ${sport === 'basketball' ? 'Basquete' : 'Futebol'} · código da sala`),
      el('div', { class: 'row' }, el('b', { class: 'mp-code big' }, room.code), copy, el('span', { class: 'mp-tag' }, STATUS_NAME[room.status])));
    put(membersEl, room.members.map((m) => el('div', { class: `mp-member${m.connected ? ' on' : ''}${m.ready ? ' ready' : ''}` },
      el('i', { class: 'mp-dot', title: m.connected ? 'conectado' : 'desconectado' }),
      el('b', {}, m.username), m.title ? el('small', { class: 'muted mp-title' }, m.title) : null, m.host ? el('small', { class: 'mp-tag' }, 'dono') : null,
      room.status === 'lobby' ? el('small', {}, m.ready ? 'pronto' : 'esperando') : null,
      room.mode === 'draft' && room.draft ? el('small', { class: 'muted' }, entryText(room.draft.entries.find((x) => x.user_id === m.user_id))) : null)),
    room.status === 'lobby' ? Array.from({ length: Math.max(0, room.max_players - room.members.length) }, () => el('div', { class: 'mp-member empty' }, el('i', { class: 'mp-dot' }), el('span', { class: 'muted' }, 'vaga livre'))) : null,
    room.spectators?.length ? el('p', { class: 'muted small mp-specs' }, `Assistindo (${room.spectators.length}): ${room.spectators.map((x) => x.user_id === room.me ? 'você' : x.username).join(', ')}`) : null);
  }
  /** Quem assiste: aviso e saída, no lugar das ações de jogador. */
  const spectatorBar = () => el('div', { class: 'row mp-actions mp-spectator' },
    el('span', { class: 'mp-tag' }, 'Você está assistindo'),
    el('span', { class: 'muted small' }, room.mode === 'fatal' ? 'Só aparecem as cartas já reveladas.' : 'Você vê o andamento e o ranking.'),
    el('span', { style: 'flex:1' }),
    room.status === 'lobby' && room.members.length < room.max_players
      ? el('button', { class: 'btn', onclick: async () => { try { apply(await api('/api/rooms/join', { method: 'POST', body: { code: room.code } }), true); } catch (e) { toast(e.message); } } }, 'Entrar como jogador') : null,
    el('button', { class: 'btn ghost', onclick: async () => { if (await post('leave')) location.hash = `#/${slug(sport)}/amigos`; } }, 'Parar de assistir'));

  // ---------------------------------------------------------------- lobby
  async function lobby() {
    const me = room.members.find((x) => x.user_id === room.me);
    if (!me && room.spectating) return put(body, el('p', { class: 'muted' }, 'A partida ainda não começou. Ela aparece aqui sozinha quando o dono começar.'), spectatorBar());
    if (!me) return put(body, el('p', { class: 'muted' }, 'Você saiu desta sala.'), el('a', { class: 'btn', href: `#/${slug(sport)}/amigos` }, 'Voltar às salas'));
    const everyone = room.members.every((x) => x.ready);
    const enough = room.mode === 'fatal' ? room.members.length === 2 : room.members.length >= 2;
    const parts = [];
    if (room.mode === 'fatal') {
      const info = await api(`/api/${sport}/fatal`);
      const cfg = info.config;
      const deck = new Map();
      const coll = await api(`/api/${sport}/collection?limit=500`);
      // revanche: o baralho usado na sala anterior; senão o último contra a IA (ou o sugerido)
      const fromRematch = !!room.my_last_deck?.length;
      for (const uc of fromRematch ? room.my_last_deck : info.suggested) { const r = coll.cards.find((x) => x.user_card_ids.includes(uc)); if (r?.card) deck.set(uc, r.card); }
      const deckBox = el('div', { class: 'ft-deck' });
      const drawDeck = () => put(deckBox, deck.size ? [...deck.values()].map((c) => chip(el, ctx.profiles, c)) : el('p', { class: 'muted' }, 'Você ainda não tem cartas suficientes. Abra pacotes na aba Pacotes.'),
        me.ready ? null : el('button', { class: 'btn ghost', onclick: () => collectionPicker(ctx, { title: 'Seu baralho', max: cfg.deck_size, chosen: deck, exclude: (c) => cfg.excluded_positions.includes(c.position),
          onChange: (_, fin) => { if (fin) drawDeck(); } }) }, 'Trocar cartas'));
      drawDeck();
      parts.push(el('h3', {}, `Seu baralho (${cfg.deck_size} cartas)`,
        fromRematch ? el('small', { class: 'muted ft-deck-src' }, ' o mesmo da partida anterior') : info.suggested_from === 'last' ? el('small', { class: 'muted ft-deck-src' }, ' o mesmo da última partida') : null), deckBox,
        el('div', { class: 'row' }, el('button', { class: 'btn', onclick: () => post('ready', me.ready ? { ready: false } : { ready: true, user_card_ids: [...deck.keys()] }) }, me.ready ? 'Não estou pronto' : 'Pronto com este baralho')));
    } else {
      parts.push(el('p', { class: 'muted' }, `Quando todos estiverem prontos, o dono começa. Cada um monta o próprio time ao mesmo tempo, com as mesmas opções sorteadas; quem fizer mais pontos vence (${sport === 'basketball' ? 'overall do time' : 'overall + química'}).`),
        el('div', { class: 'row' }, el('button', { class: 'btn', onclick: () => post('ready', { ready: !me.ready }) }, me.ready ? 'Não estou pronto' : 'Estou pronto')));
    }
    if (room.members.length < room.max_players) {
      const who = el('input', { placeholder: 'nome de usuário', maxlength: 40, 'aria-label': 'Nome de usuário do amigo', list: 'mp-users' });
      const users = el('datalist', { id: 'mp-users' });
      api('/api/profiles').then((ps) => put(users, ps.filter((p) => !room.members.some((m) => m.user_id === p.id)).map((p) => el('option', { value: p.username })))).catch(() => {});
      const invite = async (e) => {
        e.preventDefault();
        try {
          const out = await api(`/api/rooms/${room.id}/invite`, { method: 'POST', body: { username: who.value.trim() } });
          toast(`Convite enviado para ${out.invited.username}`); who.value = '';
        } catch (err) { toast(err.message); }
      };
      parts.push(el('h3', {}, 'Convidar amigo'),
        el('form', { class: 'row mp-invite-form', onsubmit: invite }, who, users, el('button', { class: 'btn ghost', type: 'submit' }, 'Convidar')),
        el('p', { class: 'muted small' }, 'O amigo recebe o convite na tela "Jogar com amigos" e entra com um clique. O código também funciona.'));
    }
    const start = me.host ? el('button', { class: 'btn', disabled: everyone && enough ? null : true, onclick: () => post('start') }, 'Começar') : null;
    put(body, parts, el('div', { class: 'row mp-actions' }, start,
      me.host && !(everyone && enough) ? el('span', { class: 'muted small' }, !enough ? (room.mode === 'fatal' ? 'Falta um jogador: mande o código.' : 'Precisa de pelo menos 2 jogadores.') : 'Esperando todos ficarem prontos.') : null,
      !me.host ? el('span', { class: 'muted small' }, `Esperando ${name(room.host_user_id)} começar.`) : null,
      el('span', { style: 'flex:1' }),
      el('button', { class: 'btn danger', onclick: async () => { if (await ask('Sair da sala?', { title: 'Sair da sala', ok: 'Sair', danger: true }) && await post('leave')) location.hash = `#/${slug(sport)}/amigos`; } }, 'Sair da sala')));
  }

  // ---------------------------------------------------------------- draft
  function draftBody() {
    const mine = room.draft.entries.find((x) => x.user_id === room.me);
    if (room.status === 'playing' && mine?.status === 'building') {
      const mount = el('div');
      put(body, mount);
      draftView(ctx, { draftId: room.draft.my_draft_id, mount, onDone: () => api(`/api/rooms/${room.id}`).then((r) => { phase = null; apply(r, true); }, () => {}) });
      return;
    }
    if (room.status === 'playing') {
      put(body, el('div', { class: 'mp-wait' }, el('h3', {}, room.spectating ? 'Os jogadores estão montando os times' : mine?.status === 'abandoned' ? 'Você desistiu deste draft' : 'Time enviado!'),
        el('p', { class: 'muted' }, room.spectating ? 'O ranking aparece aqui sozinho quando todos terminarem.' : 'Esperando os outros terminarem. O ranking aparece aqui sozinho.'),
        el('ul', {}, room.draft.entries.map((e) => el('li', {}, el('b', {}, name(e.user_id)), ' · ', entryText(e) || 'saiu'))),
        deadlineBox(mine)), room.spectating ? spectatorBar() : null);
      return;
    }
    const rk = room.draft.ranking ?? [];
    session.refresh();
    put(body, el('div', { class: 'mp-rank' }, el('h3', {}, 'Ranking do draft'),
      el('table', {}, el('thead', {}, el('tr', {}, ['', 'Jogador', 'Pontos', 'Overall', ...(sport === 'basketball' ? [] : ['Química']), 'Prêmio'].map((h) => el('th', {}, h)))),
        el('tbody', {}, rk.map((r) => el('tr', { class: r.user_id === room.me ? 'me' : null },
          el('td', {}, r.points == null ? '–' : `${r.place}º`), el('td', {}, name(r.user_id)), el('td', {}, r.points ?? 'desistiu'),
          el('td', {}, r.rating), sport === 'basketball' ? null : el('td', {}, r.chemistry), el('td', {}, r.coins ? `+${fmt(r.coins)}` : '–'))))),
      room.draft.closed_by ? el('p', { class: 'muted small' }, `${room.draft.closed_by.user_id ? `${name(room.draft.closed_by.user_id)} encerrou a sala` : 'A sala foi encerrada sozinha'} ${room.draft.closed_by.reason === 'prazo' ? 'depois do prazo' : 'porque quem faltava tinha saído'}; quem não terminou ficou sem colocação.`) : null,
      room.draft.seed ? el('p', { class: 'muted small' }, `Semente do sorteio: ${room.draft.seed}`) : null,
      el('div', { class: 'row' }, room.spectating ? null : rematchBtn(), el('a', { class: 'btn ghost', href: `#/${slug(sport)}/amigos` }, 'Voltar às salas'))));
  }

  /** Prazo do draft: depois dele (ou se quem falta saiu), quem terminou pode encerrar a sala. */
  function deadlineBox(mine) {
    const at = room.draft.deadline_at ? new Date(room.draft.deadline_at) : null;
    if (!at || mine?.status !== 'finished') return null;
    const hhmm = at.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
    const late = Date.now() >= at.getTime();
    return el('div', { class: 'mp-deadline' },
      el('p', { class: 'small' }, late ? `O prazo acabou às ${hhmm}.` : `Prazo para todos terminarem: ${hhmm}.`,
        ' No prazo a sala encerra sozinha com quem já terminou. Se quem falta tiver saído do jogo, você pode encerrar antes.'),
      el('button', { class: 'btn ghost', onclick: async () => { if (await ask('Encerrar a sala agora? Quem não terminou fica sem colocação.')) await post('close'); } }, 'Encerrar com quem terminou'));
  }

  // ---------------------------------------------------------------- fatal
  let selected = null;
  let busy = false;
  function fatalBody() {
    const f = room.fatal;
    const cards = room.cards ?? {};
    const spect = f.my_seat < 0;
    const me = spect ? 0 : f.my_seat;
    const op = me === 0 ? 1 : 0;
    const opName = name(f.seats[op]);
    const meName = spect ? name(f.seats[0]) : 'Você';
    const catName = (k) => f.categories.find((c) => c.key === k)?.name ?? k;
    const score = el('div', { class: 'ft-score' }, el('span', {}, meName), el('b', {}, f.score[me]), el('i', {}, '×'), el('b', {}, f.score[op]), el('span', {}, opName),
      el('small', { class: 'muted' }, room.status === 'playing' ? `Rodada ${f.rounds.length + 1} de ${f.deck_size}` : `${f.draws} empate(s)`));
    const last = f.rounds.at(-1);
    const duel = (r) => {
      const side = (seat, label) => {
        const id = r.cards[seat];
        return el('div', { class: `ft-rev ${r.winner === seat ? 'won' : r.winner == null ? 'tie' : 'lost'}` }, el('small', {}, label),
          cards[id] ? renderCard(cards[id], ctx.profiles.for(cards[id].rarity), { size: 150, still: true }) : null, el('b', { class: 'ft-big' }, r.values[seat]));
      };
      return el('div', { class: 'ft-duel' }, side(me, meName),
        el('div', { class: 'ft-vs' }, el('small', {}, `${r.n}. ${catName(r.category)}`), el('b', {}, r.winner == null ? 'Empate' : r.winner === me ? (spect ? `Rodada de ${meName}` : 'Rodada sua') : `Rodada de ${opName}`),
          r.tiebreak ? el('small', { class: 'ft-tb' }, r.winner == null ? 'Empate também no overall: a rodada não conta' : 'Empate na categoria: vence o maior overall') : null),
        side(op, opName));
    };
    const log = el('ol', { class: 'ft-log' }, f.rounds.map((r) => el('li', { class: r.winner === me ? 'player' : r.winner == null ? 'draw' : 'ai' },
      el('span', {}, `${r.n}. ${catName(r.category)}${r.chooser === op ? ` (${opName})` : ''}`),
      el('span', {}, `${surname(cards[r.cards[me]]?.player_name)} ${r.values[me]}`), el('span', {}, `${r.values[op]} ${surname(cards[r.cards[op]]?.player_name)}`))));

    if (spect) {
      const w = f.result ? f.result.winner : undefined;
      const turn = f.pending ? `${name(f.pending.by)} escolheu ${catName(f.pending.category)}; vez de ${name(f.seats.find((u) => u !== f.pending.by))} responder…`
        : `Vez de ${name(f.seats[f.chooser])} escolher a carta e a categoria…`;
      put(body, el('section', { class: 'ft playing' }, el('div', { class: 'row' }, score),
        room.status === 'playing' ? el('p', { class: 'ft-prompt' }, turn) : el('div', { class: 'ft-end draw' }, el('h2', {}, w === undefined ? 'Fim' : w == null ? 'Empate' : `Vitória de ${name(w)}`)),
        room.status === 'playing' ? moveClock(f, false, name(f.pending ? f.seats.find((u) => u !== f.pending.by) : f.seats[f.chooser])) : null,
        last ? duel(last) : null,
        el('details', { class: 'ft-logbox', open: true }, el('summary', {}, 'Rodadas'), log)), spectatorBar());
      return;
    }
    if (room.status !== 'playing') {
      const won = f.result?.winner === room.me, draw = f.result?.winner == null;
      session.refresh();
      put(body, el('section', { class: 'ft playing' }, el('div', { class: 'row' }, score),
        el('div', { class: `ft-end ${draw ? 'draw' : won ? 'win' : 'loss'}` },
          el('h2', {}, draw ? 'Empate' : won ? 'Vitória' : 'Derrota'),
          f.ended_by === 'desistencia' ? el('p', {}, won ? `${opName} desistiu.` : 'Você desistiu.') : f.ended_by === 'wo' ? el('p', {}, won ? `Vitória por W.O.: ${opName} ficou desconectado.` : 'Derrota por W.O.') : null,
          el('p', {}, f.prizes?.[room.me] ? `+${fmt(f.prizes[room.me])} RC` : 'Sem RC.'),
          el('div', { class: 'row' }, rematchBtn(), el('a', { class: 'btn ghost', href: `#/${slug(sport)}/amigos` }, 'Voltar às salas'))),
        last ? duel(last) : null,
        el('details', { class: 'ft-logbox', open: true }, el('summary', {}, 'Rodadas'), log)));
      return;
    }
    const myTurnChoose = !f.pending && f.seats[f.chooser] === room.me;
    const myTurnAnswer = !!f.pending && f.pending.by !== room.me;
    const prompt = f.pending
      ? (myTurnAnswer ? el('span', {}, `${opName} escolheu `, el('b', {}, catName(f.pending.category)), '. Responda com uma carta — a carta escolhida só aparece depois da sua jogada.')
        : el('span', {}, 'Você escolheu ', el('b', {}, catName(f.pending.category)), `. Esperando ${opName} responder…`))
      : myTurnChoose ? (selected ? 'Agora escolha a categoria.' : 'Sua vez: escolha uma carta.') : `Vez de ${opName} escolher a carta e a categoria…`;
    const hand = el('div', { class: 'ft-hand' }, f.hand.map((id) => {
      const c = cards[id];
      const isPending = f.pending?.my_card === id;
      return el('button', { class: `ft-card${selected === id || isPending ? ' sel' : ''}`, 'data-card': id, disabled: !(myTurnChoose || myTurnAnswer) || busy ? true : null, onclick: () => {
        if (myTurnAnswer) return play(id, null);
        selected = id;
        fatalBody();
      } }, renderCard(c, ctx.profiles.for(c.rarity), { size: 128, still: true }),
      myTurnAnswer ? el('span', { class: 'ft-val' }, f.values[id][f.pending.category]) : null);
    }));
    const cats = myTurnChoose && selected ? el('div', { class: 'ft-cats' }, f.categories.map((c) => el('button', { class: 'ft-cat', 'data-cat': c.key, onclick: () => play(selected, c.key) },
      el('small', {}, c.short), el('b', {}, f.values[selected][c.key]), el('span', {}, c.name)))) : null;
    const opp = room.members.find((m) => m.user_id === f.seats[op]);
    const quit = el('button', { class: 'btn danger', onclick: async () => { if (await ask('Desistir? Conta como derrota e não dá RC.', { title: 'Desistir', ok: 'Desistir', danger: true })) post('forfeit'); } }, 'Desistir');
    const wo = opp && !opp.connected ? el('button', { class: 'btn ghost', onclick: () => post('walkover') }, 'Pedir W.O.') : null;
    put(body, el('section', { class: 'ft playing' },
      el('div', { class: 'row' }, score, el('span', { style: 'flex:1' }), wo, quit),
      opp && !opp.connected ? el('p', { class: 'msg' }, `${opName} caiu. Se não voltar em 1 minuto, você pode pedir vitória por W.O.`) : null,
      el('div', { class: 'ft-table' }, el('div', { class: 'ft-ai' }, Array.from({ length: f.opponent_left ?? 0 }, () => el('i', { class: 'ft-back' }))),
        el('div', { class: 'ft-stage' }, last && !f.pending ? duel(last) : null, el('p', { class: 'ft-prompt' }, prompt), moveClock(f, myTurnChoose || myTurnAnswer, opName))),
      cats, hand,
      el('details', { class: 'ft-logbox' }, el('summary', {}, 'Rodadas'), log)));
  }
  // Tempo por jogada: contagem regressiva; esgotado, o servidor joga a melhor carta pelo atrasado
  let clockTimer = null;
  function moveClock(f, mine, opName) {
    clearInterval(clockTimer);
    if (!f.move_deadline) return null;
    const node = el('p', { class: `ft-clock${mine ? ' mine' : ''}`, role: 'timer', 'aria-live': 'off' });
    const tick = () => {
      if (!node.isConnected && clockTimer) { clearInterval(clockTimer); return; }
      const left = Math.max(0, Math.ceil((Date.parse(f.move_deadline) - Date.now()) / 1000));
      node.textContent = mine ? `Você tem ${left}s para jogar` : `${opName} tem ${left}s para jogar`;
      node.classList.toggle('low', left <= 10);
    };
    tick();
    clockTimer = setInterval(tick, 1000);
    const autos = (f.auto_moves ?? []).filter((x) => x.user_id === room.me).length;
    return autos ? [node, el('small', { class: 'muted' }, `O tempo acabou ${autos}× e o jogo jogou por você.`)] : node;
  }
  async function play(cardId, category) {
    if (busy) return;
    busy = true;
    selected = null;
    await post('play', { card_id: cardId, category });
    busy = false;
    fatalBody(); // redesenha já liberado (a resposta chegou enquanto as cartas estavam travadas)
  }

  // ---------------------------------------------------------------- atualização
  function apply(next, force = false) {
    if (!next?.members || next.id !== room.id) return;
    if (!force && next.version < room.version) return;
    room = next;
    live.seen(room.id, room.version);
    drawHead();
    drawChat();
    const mine = room.draft?.entries.find((x) => x.user_id === room.me);
    // o lobby e o draft em andamento não remontam por mensagem de chat (perderiam o que está na tela)
    const key = room.status === 'lobby' ? `lobby:${room.members.map((m) => `${m.user_id}${m.ready}`).join()}:${room.host_user_id}`
      : room.mode === 'draft' ? `draft:${room.status}:${mine?.status}${mine?.status === 'building' ? '' : `:${room.version}`}`
        : `fatal:${room.version}`;
    if (key === phase) return;
    phase = key;
    if (room.status === 'lobby') return lobby();
    if (room.status === 'abandoned') return put(body, el('p', { class: 'muted' }, 'Esta sala foi fechada.'), el('a', { class: 'btn', href: `#/${slug(sport)}/amigos` }, 'Voltar'));
    if (room.mode === 'draft') return draftBody();
    return fatalBody();
  }
  handlers.add((m) => {
    if (m.type === 'room') apply(m.room);
    else if (m.type === 'error') toast(m.message);
  });
  apply(room);
  live.watch(room.id, room.version);
}
