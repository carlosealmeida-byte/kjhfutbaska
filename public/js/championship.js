// Rivals Championship e retrospecto (Fase 7) na aba Amigos.
// O servidor decide tudo (server/multi/tournaments.js); a página do campeonato se atualiza
// sozinha enquanto está aberta. As partidas são salas de Fatal comuns (ao vivo pelo WebSocket).
import { put } from './squad.js';
import { ask } from './ui-dialog.js';

const fmt = (n) => Number(n ?? 0).toLocaleString('pt-BR');
const slug = (sport) => (sport === 'basketball' ? 'basquete' : 'futebol');
const STATUS = { lobby: 'Inscrições abertas', playing: 'Em andamento', finished: 'Encerrado', abandoned: 'Cancelado' };

/** Caixa da tela Amigos: criar, entrar pelo código e a lista dos seus campeonatos. */
export async function championshipBox(ctx) {
  const { el, api, sport, toast } = ctx;
  const box = el('div', { class: 'mp-box ch-box' });
  const go = (t) => { location.hash = `#/${slug(sport)}/amigos/campeonato/${t.id}`; };
  const draw = async () => {
    const { list, config, invites = [] } = await api(`/api/${sport}/championships`);
    const name = el('input', { maxlength: config.name_max, placeholder: 'Nome do campeonato', 'aria-label': 'Nome do campeonato' });
    const size = el('select', { 'aria-label': 'Vagas' }, config.sizes.map((n) => el('option', { value: n }, `${n} vagas`)));
    const secs = el('select', { 'aria-label': 'Tempo por jogada' }, config.move_seconds_options.map((n) => el('option', { value: n, selected: n === 45 ? true : null }, `${n} s por jogada`)));
    const format = el('select', { 'aria-label': 'Formato' }, (config.formats ?? [['mata-mata', 'Mata-mata']]).map(([v, t]) => el('option', { value: v }, t)));
    // o tempo por jogada só vale para o Fatal
    const gameSel = el('select', { 'aria-label': 'Partida', onchange: () => { secs.hidden = gameSel.value !== 'fatal'; } },
      (config.games ?? [['fatal', 'Fatal 1×1']]).map(([v, t]) => el('option', { value: v }, t)));
    // regras personalizadas (só no Fatal): overall médio máximo, raridade única e categorias proibidas
    const rars = await api(`/api/${sport}/rarities`).catch(() => []);
    const avgMax = el('select', { 'aria-label': 'Overall médio máximo do baralho' }, el('option', { value: '' }, 'Sem teto de overall'),
      [75, 78, 80, 82, 84, 86, 88].map((n) => el('option', { value: n }, `Overall médio até ${n}`)));
    const onlyRar = el('select', { 'aria-label': 'Raridade única' }, el('option', { value: '' }, 'Todas as raridades'),
      rars.filter((r) => r.enabled !== 0).map((r) => el('option', { value: r.id }, `Só ${r.name}`)));
    const bans = (config.categories ?? []).map((c) => el('label', { class: 'ch-ban' }, el('input', { type: 'checkbox', value: c.key }), ` ${c.name}`));
    const rulesBox = el('details', { class: 'ch-rules' }, el('summary', {}, 'Regras do Fatal (opcional)'),
      el('div', { class: 'ch-rules-in' }, avgMax, onlyRar),
      bans.length ? el('fieldset', { class: 'ch-bans' }, el('legend', {}, 'Categorias proibidas'), bans) : null,
      el('p', { class: 'muted small' }, 'O baralho é conferido quando cada um marca "pronto". Categoria proibida não aparece na partida.'));
    gameSel.addEventListener('change', () => { rulesBox.hidden = gameSel.value !== 'fatal'; });
    const rulesOf = () => (gameSel.value !== 'fatal' ? null : {
      ...(avgMax.value ? { deck_avg_max: Number(avgMax.value) } : {}), ...(onlyRar.value ? { rarity_id: onlyRar.value } : {}),
      ...(bans.some((b) => b.firstChild.checked) ? { banned_categories: bans.filter((b) => b.firstChild.checked).map((b) => b.firstChild.value) } : {}) });
    const code = el('input', { class: 'mp-code-in', maxlength: 5, placeholder: 'CÓDIGO', autocapitalize: 'characters', 'aria-label': 'Código do campeonato' });
    const row = (t) => el('a', { class: `ch-row ${t.status}`, href: `#/${slug(sport)}/amigos/campeonato/${t.id}` },
      el('b', {}, t.name), el('span', { class: 'mp-tag' }, STATUS[t.status]),
      el('small', { class: 'muted' }, t.champion ? `Campeão: ${t.champion.name}` : `${t.players.length}/${t.size} inscritos`));
    const champs = list.filter((t) => t.champion);
    put(box, el('h3', {}, 'Rivals Championship'),
      el('p', { class: 'muted small' }, 'Campeonato entre amigos: mata-mata direto ou fase de grupos (todos contra todos, com tabela) e depois mata-mata. Cada partida é um Fatal 1×1 com o baralho de cada um ou um Draft 1×1, em que o time com mais pontos vence. Quem vence a final é campeão.'),
      el('form', { class: 'ch-new', onsubmit: async (e) => {
        e.preventDefault();
        try { go(await api(`/api/${sport}/championships`, { method: 'POST', body: { name: name.value, size: Number(size.value), move_seconds: Number(secs.value), format: format.value, game: gameSel.value, rules: rulesOf() } })); } catch (err) { toast(err.message); }
      } }, name, size, format, gameSel, secs, rulesBox, el('button', { class: 'btn', type: 'submit' }, 'Criar campeonato')),
      invites.length ? el('div', { class: 'ch-invites' }, el('h4', {}, 'Convites'), invites.map((i) => el('div', { class: 'ch-row lobby' },
        el('b', {}, i.name), el('small', { class: 'muted' }, `${i.by ? `${i.by} chamou você` : 'Convite'} · ${i.players}/${i.size}`),
        el('button', { class: 'btn', onclick: async () => { try { go(await api('/api/championships/join', { method: 'POST', body: { code: i.code } })); } catch (err) { toast(err.message); } } }, 'Entrar')))) : null,
      el('form', { class: 'row', onsubmit: async (e) => {
        e.preventDefault();
        try { go(await api('/api/championships/join', { method: 'POST', body: { code: code.value.trim() } })); } catch (err) { toast(err.message); }
      } }, code, el('button', { class: 'btn ghost', type: 'submit' }, 'Entrar no campeonato')),
      el('details', { class: 'how' }, el('summary', {}, 'Prêmios'),
        el('p', {}, `Cada partida paga como a partida entre amigos do mesmo modo (Fatal ou Draft de sala). No fim: ${Object.entries(config.prizes).map(([n, p]) => `${n} vagas, campeão ${fmt(p.champion)} e vice ${fmt(p.runner_up)} RC`).join('; ')}.`)),
      list.length ? el('div', { class: 'ch-list' }, list.map(row)) : el('p', { class: 'muted' }, 'Você ainda não participou de nenhum campeonato.'),
      champs.length ? el('p', { class: 'small ch-champs' }, `Campeões: ${champs.slice(0, 6).map((t) => `${t.champion.name} (${t.name})`).join(', ')}`) : null);
  };
  await draw();
  return box;
}

/** Retrospecto contra cada amigo (o que o jogo gravou nas partidas entre amigos). */
export async function rivalsBox(ctx) {
  const { el, api, sport } = ctx;
  const list = await api(`/api/${sport}/rivals`).catch(() => []);
  const vde = (f) => `${f.win}V ${f.draw}E ${f.loss}D`;
  return el('div', { class: 'mp-box' }, el('h3', {}, 'Retrospecto'),
    list.length ? el('table', { class: 'ch-rivals' },
      el('thead', {}, el('tr', {}, el('th', { scope: 'col' }, 'Amigo'), el('th', { scope: 'col' }, 'Fatal'), el('th', { scope: 'col' }, 'Drafts de sala'))),
      el('tbody', {}, list.map((r) => el('tr', {},
        el('th', { scope: 'row' }, r.name),
        el('td', { class: r.fatal.win > r.fatal.loss ? 'up' : r.fatal.win < r.fatal.loss ? 'down' : null }, r.fatal.win + r.fatal.draw + r.fatal.loss ? vde(r.fatal) : '–'),
        el('td', {}, r.draft.ahead + r.draft.behind + r.draft.tied ? `${r.draft.ahead} à frente, ${r.draft.behind} atrás` : '–')))))
      : el('p', { class: 'muted' }, 'Jogue um Fatal ou um Draft de sala com amigos e o retrospecto aparece aqui.'));
}

/** Página do campeonato: chave, sua partida e as ações de quem organiza. */
export async function championshipView(ctx, id) {
  const { el, api, view, sport, toast, cleanup } = ctx;
  let timer = null;
  // convite por nome: fora do redesenho de 4 em 4 s, para não apagar o que está sendo digitado
  const who = el('input', { placeholder: 'nome de usuário', maxlength: 40, 'aria-label': 'Nome de usuário do amigo', list: 'ch-users' });
  const users = el('datalist', { id: 'ch-users' });
  api('/api/profiles').then((ps) => put(users, ps.map((p) => el('option', { value: p.username })))).catch(() => {});
  const inviteForm = el('form', { class: 'row ch-invite', onsubmit: async (e) => {
    e.preventDefault();
    try { const out = await api(`/api/championships/${id}/invite`, { method: 'POST', body: { username: who.value.trim() } }); toast(`Convite enviado para ${out.invited.username}`); who.value = ''; await draw(); }
    catch (err) { toast(err.message); }
  } }, who, users, el('button', { class: 'btn ghost', type: 'submit' }, 'Convidar'));
  const act = async (path, body = {}, question = null) => {
    if (question && !await ask(question)) return;
    try { await api(`/api/championships/${id}/${path}`, { method: 'POST', body }); await draw(); } catch (e) { toast(e.message); }
  };
  async function draw() {
    let t;
    try { t = await api(`/api/championships/${id}`); } catch (e) { put(view, el('section', { class: 'mp' }, el('p', {}, e.message), el('a', { href: `#/${slug(sport)}/amigos` }, 'Voltar'))); return; }
    const host = t.host_user_id === t.me;
    const pName = (m, side) => m[side] ? m[`${side}_name`] : m.decided_by === 'folga' && m.winner ? 'folga' : 'a definir';
    const matchBox = (m) => {
      const done = !!(m.winner || m.done);
      const side = (s) => el('div', { class: `ch-side${done && m.winner === m[s] ? ' won' : ''}${m[s] === t.me ? ' me' : ''}` },
        el('span', {}, pName(m, s)), m.score ? el('b', {}, m.score[s === 'a' ? 0 : 1]) : null);
      const canWo = host && !done && m.walkover_at && Date.now() >= Date.parse(m.walkover_at);
      return el('div', { class: `ch-match${done ? ' done' : ''}${m.mine ? ' mine' : ''}` }, side('a'), side('b'),
        el('small', { class: 'muted' }, done ? (m.draw ? 'empate' : { partida: 'decidida na partida', folga: 'avançou direto (folga)' }[m.decided_by] ?? m.decided_by)
          : m.room ? (m.room.status === 'playing' ? 'em jogo' : m.ready ? `prontos: ${[m.ready.a && m.a_name, m.ready.b && m.b_name].filter(Boolean).join(', ') || 'ninguém'}` : 'sala aberta') : 'esperando'),
        m.mine && !done && m.room ? el('a', { class: 'btn', href: `#/${slug(sport)}/amigos/sala/${m.room.id}` }, m.room.status === 'playing' ? 'Voltar à partida' : 'Jogar minha partida') : null,
        canWo ? el('button', { class: 'btn ghost', onclick: () => act('walkover', { match_id: m.id }, `Dar a vitória por W.O. para quem está pronto em ${m.a_name} × ${m.b_name}?`) }, 'Decidir por W.O.') : null);
    };
    /** Grupo: tabela (P, J, V, E, D, pró, contra, saldo) e os jogos, por rodada. */
    const groupBox = (g) => el('section', { class: 'mp-box tn-group' }, el('h3', {}, `Grupo ${g.name}`),
      el('table', { class: 'ch-table' },
        el('thead', {}, el('tr', {}, ['#', 'Jogador', 'P', 'J', 'V', 'E', 'D', 'Pró', 'Contra', 'Saldo'].map((h, k) => el('th', { scope: 'col', title: { 2: 'Pontos (3 por vitória, 1 por empate)', 7: t.game === 'draft' ? 'Pontos do time nos drafts' : 'Rodadas vencidas no Fatal', 8: t.game === 'draft' ? 'Pontos do time adversário' : 'Rodadas perdidas' }[k] ?? null }, h)))),
        el('tbody', {}, g.table.map((r) => el('tr', { class: `${r.user_id === t.me ? 'me' : ''}${r.qualified ? ' up' : ''}` },
          el('td', {}, r.place), el('th', { scope: 'row' }, r.name), el('td', {}, el('b', {}, r.pts)), el('td', {}, r.played), el('td', {}, r.win), el('td', {}, r.draw), el('td', {}, r.loss),
          el('td', {}, fmt(r.pf)), el('td', {}, fmt(r.pa)), el('td', {}, r.diff > 0 ? `+${fmt(r.diff)}` : fmt(r.diff)))))),
      el('p', { class: 'muted small' }, 'Os dois primeiros vão ao mata-mata. Desempate: saldo, pró, confronto direto e ordem do sorteio.'),
      el('div', { class: 'ch-gmatches' }, g.matches.map(matchBox)));
    put(view, el('section', { class: 'mp ch-page' },
      el('a', { class: 'muted small', href: `#/${slug(sport)}/amigos` }, '‹ Amigos'),
      el('header', { class: 'ch-head' },
        el('div', {}, el('small', { class: 'muted' }, `Rivals Championship · ${t.size} vagas · ${t.format === 'grupos' ? 'grupos + mata-mata' : 'mata-mata'} · ${t.game === 'draft' ? 'Draft 1×1' : `Fatal, ${t.settings.move_seconds ?? 45} s por jogada`}`), el('h1', {}, t.name),
          el('p', {}, el('span', { class: 'mp-tag' }, STATUS[t.status]), t.status === 'lobby' && t.code ? [' Código para os amigos: ', el('b', { class: 'mp-code' }, t.code)] : null)),
        el('div', { class: 'row' },
          host && t.status === 'lobby' ? el('button', { class: 'btn', disabled: t.players.length < t.min_players ? true : null, onclick: () => act('start', {}, `Começar com ${t.players.length} jogadores? A chave é sorteada agora e ninguém mais entra.`) },
            t.players.length < t.min_players ? `${t.min_players - t.players.length === 1 ? 'Falta 1' : `Faltam ${t.min_players - t.players.length}`} para começar` : 'Começar campeonato') : null,
          t.status === 'lobby' ? el('button', { class: 'btn ghost', onclick: () => act('leave', {}, 'Sair do campeonato?').then(() => { location.hash = `#/${slug(sport)}/amigos`; }) }, 'Sair') : null)),
      t.champion ? el('div', { class: 'ch-champion' }, el('small', {}, 'Campeão'), el('b', {}, t.champion.name),
        t.prizes ? el('span', { class: 'muted' }, Object.entries(t.prizes).map(([uid, c]) => `${t.players.find((p) => p.user_id === uid)?.name}: +${fmt(c)} RC`).join(' · ')) : null) : null,
      t.rules ? el('p', { class: 'ch-rules-line' }, el('b', {}, 'Regras: '), [
        t.rules.deck_avg_max ? `overall médio do baralho até ${t.rules.deck_avg_max}` : null,
        t.rules.rarity_name ? `só cartas ${t.rules.rarity_name}` : null,
        t.rules.banned_names?.length ? `sem ${t.rules.banned_names.join(', ')}` : null].filter(Boolean).join(' · ')) : null,
      t.my_match ? el('p', { class: 'ch-call' }, `Sua partida está aberta (contra ${t.my_match.a === t.me ? t.my_match.b_name : t.my_match.a_name}): `, el('a', { class: 'btn', href: `#/${slug(sport)}/amigos/sala/${t.my_match.room.id}` }, t.my_match.room.status === 'playing' ? 'Voltar à partida' : 'Jogar minha partida')) : null,
      t.groups?.length ? el('div', { class: 'tn-groups' }, t.groups.map((g) => groupBox(g))) : null,
      t.format === 'grupos' && t.rounds.length ? el('h2', { class: 'ch-ko' }, 'Mata-mata', el('small', { class: 'muted' }, t.rounds[0].matches.some((m) => m.a || m.b) ? '' : ' (depois dos grupos)')) : null,
      t.rounds.length ? el('div', { class: 'ch-bracket' }, t.rounds.map((r) => el('div', { class: 'ch-round' }, el('h3', {}, r.name), el('div', { class: 'ch-round-in' }, r.matches.map(matchBox)))))
        : el('div', { class: 'mp-box' }, el('h3', {}, `Inscritos (${t.players.length}/${t.size})`),
          el('ul', { class: 'ch-players' }, t.players.map((p) => el('li', {}, p.name, p.user_id === t.host_user_id ? el('small', { class: 'muted' }, ' organiza') : null))),
          el('p', { class: 'muted small' }, `A partir de ${t.min_players} inscritos dá para começar. Vagas que sobrarem viram folga: o adversário avança direto.`),
          t.status === 'lobby' && t.players.length < t.size ? [el('h4', {}, 'Convidar pelo nome'), inviteForm,
            t.invited?.length ? el('p', { class: 'muted small' }, `Convidados: ${t.invited.join(', ')}`) : null] : null)));
  }
  await draw();
  // atualiza sozinho enquanto a página está aberta (as partidas mudam em outras salas)
  timer = setInterval(() => { if (document.visibilityState === 'visible') draw().catch(() => {}); }, 4000);
  cleanup.push(() => clearInterval(timer));
}
