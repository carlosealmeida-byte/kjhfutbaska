// Progresso (Fase 10): nível e XP, missões diárias/semanais, conquistas, coleções de time,
// estatísticas e histórico de partidas. Tudo é calculado no servidor (server/game/progress.js);
// os botões de resgate só pedem, e o servidor confere se a recompensa é devida.

import { loginPanel } from './packs.js';
import { overlay, put } from './squad.js';

const fmt = (n) => Number(n ?? 0).toLocaleString('pt-BR');
const SECTIONS = [['', 'Nível e missões'], ['conquistas', 'Conquistas'], ['colecoes', 'Coleções'], ['historico', 'Histórico e estatísticas']];
const RESULT = { win: 'Vitória', draw: 'Empate', loss: 'Derrota', place: 'Colocação', left: 'Desistiu' };
const slug = (sport) => (sport === 'basketball' ? 'basquete' : 'futebol');

function until(iso) {
  const ms = new Date(iso) - Date.now();
  if (ms <= 0) return 'agora';
  const h = Math.floor(ms / 3600e3), m = Math.floor((ms % 3600e3) / 60e3);
  return h >= 24 ? `${Math.floor(h / 24)}d ${h % 24}h` : h ? `${h}h ${m}min` : `${m}min`;
}
const bar = (el, value, target, cls = '') => el('div', { class: `pg-bar ${cls}`, role: 'progressbar', 'aria-valuemin': 0, 'aria-valuemax': target, 'aria-valuenow': value },
  el('i', { style: `width:${target ? Math.min(100, (100 * value) / target) : 0}%` }));
const rewardText = (r) => [r.coins ? `${fmt(r.coins)} moedas` : null, r.xp ? `${fmt(r.xp)} XP` : null, r.pack ? `pacote ${r.pack}` : null].filter(Boolean).join(' + ');

export async function progressView(deps) {
  const { el, api, frame, view, sport, session } = deps;
  frame(sport, 'progresso');
  if (!session.user) {
    view.replaceChildren(await loginPanel({ el, api, session, onDone: () => progressView(deps) }));
    return;
  }
  const section = deps.sub?.[0] ?? '';
  const nav = el('nav', { class: 'pg-nav' }, SECTIONS.map(([k, name]) => el('a', { href: `#/${slug(sport)}/progresso${k ? `/${k}` : ''}`, class: k === section ? 'on' : null }, name)));
  const body = el('div', { class: 'pg-body' });
  put(view, el('section', { class: 'pg' }, nav, body));
  const ctx = { ...deps, body };
  if (section === 'conquistas') return achievementsSection(ctx);
  if (section === 'colecoes') return setsSection(ctx);
  if (section === 'historico') return historySection(ctx);
  return levelSection(ctx);
}

/** Resgate comum: avisa, atualiza as moedas/nível do topo e redesenha a seção. */
async function claim(ctx, url, done, again) {
  const { api, toast, session } = ctx;
  try {
    const r = await api(url, { method: 'POST', body: {} });
    await session.refresh();
    const ups = r.level_ups ?? [];
    toast([done(r), ...ups.map((u) => `Nível ${u.level}! +${fmt(u.coins)} moedas${u.pack ? ` e ${u.pack.pack_name} em Pacotes` : ''}`)].join(' · '));
  } catch (e) { toast(e.message); }
  again();
}

// ------------------------------------------------------------------ nível e missões
async function levelSection(ctx) {
  const { el, api, sport, body } = ctx;
  const o = await api(`/api/${sport}/progress`);
  const statName = Object.fromEntries(o.stats.counters.map((c) => [c.key, c.name]));
  const swap = async (m) => {
    try {
      const r = await ctx.api(`/api/${sport}/missions/${encodeURIComponent(m.id)}/swap`, { method: 'POST', body: {} });
      ctx.toast(`Missão trocada: ${r.to.name}`);
    } catch (e) { ctx.toast(e.message); }
    levelSection(ctx);
  };
  const mission = (m, period) => el('div', { class: `pg-item ${m.status}` },
    el('div', { class: 'row' }, el('b', {}, m.name), el('span', { style: 'flex:1' }), el('small', { class: 'muted' }, `${Math.min(m.progress, m.count)}/${m.count}`)),
    bar(el, m.progress, m.count),
    el('div', { class: 'row' }, el('small', { class: 'pg-reward' }, rewardText(m.rewards)), el('span', { style: 'flex:1' }),
      m.status === 'claimable' ? el('button', { class: 'btn', onclick: () => claim(ctx, `/api/${sport}/missions/${m.id}/claim`, () => `Missão concluída: ${rewardText(m.rewards)}`, () => levelSection(ctx)) }, 'Resgatar')
        : m.status === 'claimed' ? el('small', { class: 'pg-ok' }, 'Resgatada')
          : o.missions[period].can_swap && m.status === 'open' ? el('button', { class: 'btn ghost pg-swap', title: `Troca esta missão por outra (uma vez por ${period === 'daily' ? 'dia' : 'semana'})`, onclick: () => swap(m) }, 'Trocar') : null));
  put(body,
    el('div', { class: 'pg-level' },
      el('div', { class: 'pg-lv' }, el('small', {}, 'Nível'), el('b', {}, o.level)),
      el('div', { class: 'pg-lvinfo' },
        o.next ? [el('div', { class: 'row' }, el('span', {}, `${fmt(o.into)} / ${fmt(o.next)} XP para o nível ${o.level + 1}`), el('span', { style: 'flex:1' }),
          el('small', { class: 'muted' }, `XP total ${fmt(o.xp)}`)), bar(el, o.into, o.next, 'big')] : el('p', {}, `Nível máximo (${o.max_level}).`),
        o.next_reward ? el('p', { class: 'muted small' }, `Próximo nível: ${fmt(o.next_reward.coins)} moedas${o.next_reward.pack ? ` + pacote ${o.next_reward.pack}` : ''}`) : null,
        el('p', { class: 'muted small', title: 'O limite renova à meia-noite; missões não entram no limite. Cada esporte tem o seu nível.' }, `XP de partidas hoje: ${fmt(o.xp_today)} de ${fmt(o.xp_cap)}`))),
    el('div', { class: 'pg-cols' },
      el('div', { class: 'pg-box' }, el('div', { class: 'row' }, el('h3', {}, 'Missões do dia'), el('span', { style: 'flex:1' }), el('small', { class: 'muted' }, `renovam em ${until(o.missions.daily.resets_at)}`)),
        o.missions.daily.list.map((m) => mission(m, 'daily')),
        o.missions.daily.can_swap ? null : el('small', { class: 'muted' }, 'Você já trocou uma missão hoje.')),
      el('div', { class: 'pg-box' }, el('div', { class: 'row' }, el('h3', {}, 'Missões da semana'), el('span', { style: 'flex:1' }), el('small', { class: 'muted' }, `renovam em ${until(o.missions.weekly.resets_at)}`)),
        o.missions.weekly.list.map((m) => mission(m, 'weekly')),
        o.missions.weekly.can_swap ? null : el('small', { class: 'muted' }, 'Você já trocou uma missão nesta semana.'))),
    el('details', { class: 'pg-box' }, el('summary', {}, 'Como ganhar XP'),
      el('table', { class: 'pg-table' }, el('tbody', {}, Object.entries(o.xp_table).map(([k, v]) => el('tr', {}, el('td', {}, statName[k] ?? k), el('td', {}, `${v} XP`)))))));
}

// ------------------------------------------------------------------ conquistas
async function achievementsSection(ctx) {
  const { el, api, sport, body } = ctx;
  const list = (await api(`/api/${sport}/progress`)).achievements;
  const groups = [...new Set(list.map((a) => a.group))];
  const done = list.filter((a) => a.status === 'claimed').length;
  put(body, el('p', { class: 'muted' }, `${done} de ${list.length} conquistas resgatadas neste esporte.`),
    groups.map((g) => el('div', { class: 'pg-group' }, el('h3', {}, g), el('div', { class: 'pg-grid' }, list.filter((a) => a.group === g).map((a) => el('div', { class: `pg-item ach ${a.status}` },
      el('b', {}, a.name), el('small', { class: 'muted' }, a.description),
      bar(el, a.value, a.target), el('small', { class: 'muted' }, `${fmt(a.value)} / ${fmt(a.target)}`),
      el('div', { class: 'row' }, el('small', { class: 'pg-reward' }, rewardText(a.rewards)), el('span', { style: 'flex:1' }),
        a.status === 'claimable' ? el('button', { class: 'btn', onclick: () => claim(ctx, `/api/${sport}/achievements/${a.id}/claim`, () => `Conquista: ${a.name}!`, () => achievementsSection(ctx)) }, 'Resgatar')
          : a.status === 'claimed' ? el('small', { class: 'pg-ok' }, 'Conquistada') : null)))))));
}

// ------------------------------------------------------------------ coleções de time
const SET_KINDS = (sport) => [['team', sport === 'basketball' ? 'Times' : 'Clubes'], ['nation', 'Nações'], ...(sport === 'basketball' ? [] : [['league', 'Ligas']]), ['rarity', 'Raridades']];
async function setsSection(ctx, q = '', kind = 'team') {
  const { el, api, sport, body } = ctx;
  const data = await api(`/api/${sport}/sets?limit=120&kind=${kind}&q=${encodeURIComponent(q)}`);
  const ph = { team: sport === 'basketball' ? 'Buscar franquia' : 'Buscar clube ou seleção', nation: 'Buscar nação', league: 'Buscar liga', rarity: 'Buscar raridade' }[kind];
  const search = el('input', { type: 'search', value: q, placeholder: ph, 'aria-label': 'Buscar coleção' });
  const kinds = el('div', { class: 'arts-tabs pg-kinds', role: 'tablist' }, SET_KINDS(sport).map(([k, label]) =>
    el('button', { class: `btn ${k === kind ? '' : 'ghost'}`, role: 'tab', 'aria-selected': k === kind ? 'true' : 'false', 'data-kind': k, onclick: () => setsSection(ctx, '', k) }, label)));
  let t = null;
  search.oninput = () => { clearTimeout(t); t = setTimeout(() => setsSection(ctx, search.value, kind).then(() => { const s = body.querySelector('input[type=search]'); s?.focus(); s?.setSelectionRange(s.value.length, s.value.length); }), 300); };
  const row = (s) => el('button', { class: `pg-set ${s.status}`, onclick: () => setDetail(ctx, s.team_id, () => setsSection(ctx, search.value, kind)) },
    el('b', {}, s.name), el('small', { class: 'muted' }, `${s.got}/${s.total} jogadores`), bar(el, s.got, s.total),
    el('small', { class: s.status === 'claimed' ? 'pg-ok' : 'pg-reward' }, s.status === 'claimed' ? 'Resgatada' : s.status === 'claimable' ? (s.complete ? 'Completa! Resgatar' : 'Etapa alcançada! Resgatar') : s.stages.length ? `${fmt(s.reward)} moedas em ${s.stages.length + 1} etapas` : `${fmt(s.reward)} moedas`));
  put(body,
    el('p', { class: 'muted' }, `Descubra uma carta de cada jogador que já teve carta ${{ team: sport === 'basketball' ? 'pelo time' : 'pelo clube', nation: 'dessa nacionalidade', league: 'nessa liga', rarity: 'dessa raridade' }[kind]} (qualquer versão vale) para completar a coleção. ${data.completed} de ${data.total} completas${data.claimable ? `, ${data.claimable} esperando resgate` : ''}.`),
    el('div', { class: 'filters' }, kinds, search),
    data.sets.length ? el('div', { class: 'pg-sets' }, data.sets.map(row)) : el('p', { class: 'muted' }, 'Nenhuma coleção com esse nome.'));
}

async function setDetail(ctx, teamId, again) {
  const { el, api, sport } = ctx;
  const d = await api(`/api/${sport}/sets/${encodeURIComponent(teamId)}`);
  const { box, close } = overlay(el, {});
  put(box, el('div', { class: 'pg-modal' },
    el('div', { class: 'row' }, el('h3', {}, d.name), el('span', { style: 'flex:1' }), el('button', { class: 'btn ghost', onclick: close }, 'Fechar')),
    el('p', {}, `${d.got} de ${d.total} jogadores · prêmio ${fmt(d.reward)} moedas${d.paid ? ` (${fmt(d.paid)} já recebidas nas etapas)` : ''}`), bar(el, d.got, d.total),
    d.stages.length ? el('ol', { class: 'pg-stages' }, [...d.stages.map((x) => el('li', { class: x.status },
      el('b', {}, `${x.pct}%`), el('span', {}, `${x.need} jogadores`), el('small', {}, x.status === 'claimed' ? `+${fmt(x.coins)} recebidas` : x.status === 'skipped' ? 'pulada (coleção completa)' : `${fmt(x.coins)} moedas`))),
      el('li', { class: d.status === 'claimed' ? 'claimed' : d.complete ? 'claimable' : 'open' }, el('b', {}, '100%'), el('span', {}, `${d.total} jogadores`), el('small', {}, `${fmt(d.reward - d.stages.reduce((t, x) => t + x.coins, 0))} moedas${d.stages.some((x) => x.status !== 'claimed') ? ' + etapas não resgatadas' : ''}`))]) : null,
    d.status === 'claimable' ? el('button', { class: 'btn', onclick: () => { close(); claim(ctx, `/api/${sport}/sets/${encodeURIComponent(teamId)}/claim`, (r) => r.stage ? `Coleção ${r.name}: etapa de ${r.stage}% +${fmt(r.coins)} moedas` : `Coleção ${r.name} completa: +${fmt(r.coins)} moedas`, again); } }, d.complete ? 'Resgatar prêmio' : 'Resgatar etapa') : null,
    el('ul', { class: 'pg-players' }, d.players.map((p) => el('li', { class: p.got ? 'got' : null }, el('span', {}, p.got ? '✓' : '·'), el('span', {}, p.name), el('small', { class: 'muted' }, `até ${p.overall}`))))));
}

// ------------------------------------------------------------------ histórico e estatísticas
async function historySection(ctx) {
  const { el, api, sport, body } = ctx;
  const [hist, o] = await Promise.all([api(`/api/${sport}/history?limit=50`), api(`/api/${sport}/progress`)]);
  const c = o.stats.collection;
  const date = (s) => new Date(s).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
  put(body,
    el('div', { class: 'pg-cols' },
      el('div', { class: 'pg-box' }, el('h3', {}, 'Coleção'),
        el('table', { class: 'pg-table' }, el('tbody', {},
          el('tr', {}, el('td', {}, 'Cartas descobertas'), el('td', {}, `${fmt(c.discovered)} de ${fmt(c.total_cards)} (${c.total_cards ? ((100 * c.discovered) / c.total_cards).toFixed(1) : 0}%)`)),
          el('tr', {}, el('td', {}, 'Cópias na coleção'), el('td', {}, fmt(c.copies))),
          el('tr', {}, el('td', {}, 'Coleções de time completas'), el('td', {}, fmt(c.sets_completed))),
          el('tr', {}, el('td', {}, 'Nível'), el('td', {}, `${o.level} (${fmt(o.xp)} XP)`))))),
      el('div', { class: 'pg-box' }, el('h3', {}, 'Contadores'),
        el('table', { class: 'pg-table' }, el('tbody', {}, o.stats.counters.filter((x) => x.value).map((x) => el('tr', {}, el('td', {}, x.name), el('td', {}, fmt(x.value)))))),
        o.stats.counters.some((x) => x.value) ? null : el('p', { class: 'muted' }, 'Nada ainda: abra pacotes e jogue para começar.'))),
    el('h3', {}, 'Últimas partidas'),
    hist.length ? el('table', { class: 'pg-table pg-hist' },
      el('thead', {}, el('tr', {}, ['Quando', 'Modo', 'Resultado', 'Placar', 'Adversário', 'Moedas'].map((h) => el('th', {}, h)))),
      el('tbody', {}, hist.map((m) => el('tr', { class: m.result ?? '' },
        el('td', {}, date(m.created_at)), el('td', {}, m.title), el('td', {}, el('span', { class: `pg-res ${m.result}` }, RESULT[m.result] ?? '—')),
        el('td', {}, m.score), el('td', {}, m.opponent), el('td', {}, m.coins ? `+${fmt(m.coins)}` : '–')))))
      : el('p', { class: 'muted' }, 'Nenhuma partida ainda. Draft, amistosos, Fatal e salas com amigos aparecem aqui.'));
}
