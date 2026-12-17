// Liga (franquia) — Etapa 4B. O time salvo em "Meu time" joga uma temporada contra 7 clubes da IA
// (nomes inventados, cartas reais): turno único, playoffs dos 4 primeiros, 2 sobem e 2 caem.
// Toda a regra e o sorteio ficam no servidor (server/squad/service.js → league).
import { playMatch, put } from './squad.js';
import { loginPanel } from './packs.js';
import { ask } from './ui-dialog.js';

const fmt = (n) => Number(n ?? 0).toLocaleString('pt-BR');

export async function leagueView(deps) {
  const { el, api, profiles, frame, view, sport, session, toast } = deps;
  frame(sport, 'liga');
  if (!session.user) {
    view.replaceChildren(await loginPanel({ el, api, session, onDone: () => leagueView(deps) }));
    return;
  }
  const slug = sport === 'basketball' ? 'basquete' : 'futebol';
  const root = el('section', { class: 'sq-wrap lg-wrap' });
  view.replaceChildren(root);
  // #/<esporte>/liga/draft = a Draft League em andamento; sem isso, a liga da franquia
  const draftMode = deps.sub?.[0] === 'draft';
  let { config, current, current_draft: currentDraft } = await api(`/api/${sport}/league`);
  let lg = draftMode ? currentDraft : current;
  if (draftMode && !lg) { location.hash = `#/${sport === 'basketball' ? 'basquete' : 'futebol'}/draft`; return; }

  const table = (l) => el('table', { class: 'sq-rewards lg-table' },
    el('thead', {}, el('tr', {}, ['#', 'Clube', 'J', 'V', sport === 'basketball' ? null : 'E', 'D', 'Saldo', 'Pts'].filter(Boolean).map((h) => el('th', {}, h)))),
    el('tbody', {}, l.table.map((t) => el('tr', { class: [t.you ? 'you' : '', t.pos <= config.playoff_teams ? 'po' : '', l.kind !== 'draft' && t.pos <= config.promote ? 'up' : '', l.kind !== 'draft' && t.pos > l.table.length - config.relegate ? 'down' : ''].join(' ') },
      el('td', {}, t.pos), el('td', {}, t.name), el('td', {}, t.p), el('td', {}, t.w), sport === 'basketball' ? null : el('td', {}, t.d), el('td', {}, t.l),
      el('td', {}, (t.gf - t.ga > 0 ? '+' : '') + (t.gf - t.ga)), el('td', {}, el('b', {}, t.pts))))));

  async function intro() {
    const hist = await api(`/api/${sport}/league/history`).catch(() => []);
    const div = config.divisions[config.division];
    const start = el('button', { class: 'btn', onclick: async () => {
      start.disabled = true;
      try { lg = await api(`/api/${sport}/league`, { method: 'POST', body: {} }); render(); }
      catch (e) { toast(e.message); start.disabled = false; }
    } }, 'Começar temporada');
    put(root, el('div', { class: 'sq-intro' },
      el('div', {},
        el('h2', {}, 'Liga'),
        el('p', { class: 'lead' }, `Seu time de "Meu time" joga a ${div.name.toLowerCase()} contra 7 clubes da IA. Turno único, playoffs dos ${config.playoff_teams} primeiros, ${config.promote} sobem e ${config.relegate} caem.`),
        el('div', { class: 'row' }, start, el('a', { class: 'btn ghost', href: `#/${slug}/time` }, 'Ajustar meu time')),
        currentDraft ? el('p', {}, el('a', { href: `#/${slug}/liga/draft` }, `Draft League em andamento (${currentDraft.phase === 'regular' ? `rodada ${currentDraft.round + 1}` : currentDraft.phase}) →`)) : null,
        el('p', { class: 'muted small' }, 'Os clubes e os nomes são inventados; os elencos usam cartas reais do jogo perto do nível da divisão. As cartas que você tirar nos pacotes entram no seu time a cada rodada.')),
      el('table', { class: 'sq-rewards' },
        el('thead', {}, el('tr', {}, el('th', {}, 'Divisão'), el('th', {}, 'Nível da IA'), el('th', {}, 'Campeão ganha'))),
        el('tbody', {}, config.divisions.map((d, i) => el('tr', { class: i === config.division ? 'you' : null },
          el('td', {}, d.name), el('td', {}, `~${d.target}`), el('td', {}, el('i', { class: 'coin' }), fmt(Math.round(config.season_coins[0] * d.mult)), d.pack_name ? ` + ${d.pack_name}` : '')))))),
    el('p', { class: 'muted small' }, `Por jogo: vitória ${fmt(config.match_coins.win)}, empate ${fmt(config.match_coins.draw)}, derrota ${fmt(config.match_coins.loss)} moedas, multiplicado pela divisão.`),
    hist.length ? el('div', { class: 'sq-hist' }, el('h3', {}, 'Temporadas anteriores'), el('ul', {}, hist.map((h) => el('li', {},
      el('b', {}, `Temporada ${h.season} · ${h.division_name}`), ' · ',
      h.status === 'abandoned' ? 'abandonada' : `${h.rewards.position}º lugar${h.rewards.position === 1 ? ' — campeão' : ''}${h.rewards.move > 0 ? ' · subiu' : h.rewards.move < 0 ? ' · caiu' : ''}`,
      el('span', { class: 'muted' }, ` · +${fmt(h.coins_earned + (h.rewards?.coins ?? 0))} moedas`))))) : null);
  }

  const newBtn = () => (lg.kind === 'draft'
    ? el('a', { class: 'btn', href: `#/${slug}/draft` }, 'Novo draft')
    : el('button', { class: 'btn', onclick: () => { lg = null; render(); } }, 'Nova temporada'));

  function season() {
    const phaseName = lg.phase === 'regular' ? `Rodada ${lg.round + 1} de ${lg.rounds}` : lg.phase === 'semi' ? 'Semifinal' : lg.phase === 'final' ? 'Final' : 'Fim da temporada';
    const play = el('button', { class: 'btn', onclick: async () => {
      play.disabled = true;
      try {
        const r = await api(`/api/seasons/${lg.id}/play`, { method: 'POST', body: {} });
        session.setCoins(sport, r.coins);
        lg = r.league;
        if (r.match) playMatch({ el, profiles, match: r.match, reward: r.match.reward?.coins ?? null, onDone: render });
        else render();
      } catch (e) { toast(e.message); play.disabled = false; }
    } }, lg.phase === 'regular' ? 'Jogar rodada' : `Jogar ${phaseName.toLowerCase()}`);
    const abandon = el('button', { class: 'btn ghost', onclick: async () => {
      if (!await ask('Abandonar a temporada? Você fica com as moedas dos jogos, mas sem prêmio final e sem subir de divisão.')) return;
      try { lg = await api(`/api/seasons/${lg.id}/abandon`, { method: 'POST', body: {} }); render(); } catch (e) { toast(e.message); }
    } }, 'Abandonar');
    const res = lg.rewards;
    const names = Object.fromEntries(lg.clubs.map((c) => [c.team, c.name]));
    const last = lg.results.slice(-4).map((r) => el('li', { class: r.a === 0 || r.b === 0 ? 'you' : null },
      el('small', { class: 'muted' }, r.label), ` ${names[r.a]} `, el('b', {}, `${r.score[0]} × ${r.score[1]}`), ` ${names[r.b]}`));
    put(root,
      el('div', { class: 'sq-top' }, el('div', {}, el('h2', {}, lg.kind === 'draft' ? `Draft League ${lg.season} · ${lg.division_name}` : `Temporada ${lg.season} · ${lg.division_name}`),
        el('p', { class: 'muted' }, phaseName, lg.next ? ` · ${lg.next.join(' × ')}` : '', ` · +${fmt(lg.coins_earned)} moedas nesta temporada`)),
        lg.status === 'playing' ? el('div', { class: 'row' }, play, abandon) : null),
      res ? el('div', { class: `sq-final ${res.position === 1 ? 'champ' : ''}` },
        el('h2', {}, res.position === 1 ? 'Campeão da liga!' : `${res.position}º lugar`),
        el('p', {}, el('span', { class: 'pk-coins' }, el('i', { class: 'coin' }), el('b', {}, `+${fmt(res.coins)}`)), ' de prêmio',
          res.pack ? [' e o pacote ', el('b', {}, res.pack.pack_name), ' — está em ', el('a', { href: `#/${slug}/pacotes` }, 'Pacotes › Seus pacotes')] : null, '.'),
        lg.kind === 'draft' ? null : el('p', {}, res.move > 0 ? `Subiu! Próxima temporada: ${res.next_division}.` : res.move < 0 ? `Caiu. Próxima temporada: ${res.next_division}.` : `Fica na ${res.next_division.toLowerCase()}.`),
        el('div', { class: 'row' }, newBtn())) : null,
      lg.status === 'abandoned' ? el('div', { class: 'row' }, newBtn()) : null,
      el('div', { class: 'lg-grid' }, table(lg),
        el('div', {}, el('h3', {}, 'Últimos jogos'), el('ul', { class: 'lg-results' }, last),
          lg.playoffs?.semi ? el('div', {}, el('h3', {}, 'Playoffs'), el('ul', { class: 'lg-results' },
            lg.playoffs.semi.map(([a, b]) => el('li', {}, el('small', { class: 'muted' }, 'Semifinal'), ` ${names[a]} × ${names[b]}`)),
            lg.playoffs.final ? el('li', {}, el('small', { class: 'muted' }, 'Final'), ` ${names[lg.playoffs.final[0][0]]} × ${names[lg.playoffs.final[0][1]]}`) : null,
            lg.playoffs.champion != null ? el('li', {}, el('small', { class: 'muted' }, 'Campeão'), ' ', el('b', {}, names[lg.playoffs.champion])) : null)) : null)));
  }

  async function render() {
    if (!lg) { ({ config } = await api(`/api/${sport}/league`)); return intro(); }
    return season();
  }
  await render();
}
