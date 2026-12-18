// Draft Rivals — Início e Perfil (Etapa 3, direção "Noite de jogo").
// Tudo o que aparece vem do servidor: melhor carta, últimas cartas, moedas e níveis reais.
// Sem perfil, o palco mostra a entrada; sem cartas, mostra o primeiro pacote (nada inventado).

import { renderCard, attachTilt, importedArtOn, setImportedArt } from './card.js';
import { loginPanel } from './packs.js';
import { ask } from './ui-dialog.js';
import { prefs, setPrefs } from './prefs.js';
import { testSound } from './audio.js';

const SPORTS = ['football', 'basketball'];
const fmt = (n) => Number(n ?? 0).toLocaleString('pt-BR');
// Linhas de campo e de quadra (desenho próprio) para as entradas dos esportes.
const PITCH = '<svg viewBox="0 0 200 170" aria-hidden="true" fill="none" stroke="#22c58b" stroke-width="2"><rect x="10" y="10" width="180" height="150"/><line x1="100" y1="10" x2="100" y2="160"/><circle cx="100" cy="85" r="26"/><rect x="10" y="50" width="30" height="70"/><rect x="160" y="50" width="30" height="70"/></svg>';
const COURT = '<svg viewBox="0 0 200 170" aria-hidden="true" fill="none" stroke="#ff7a2e" stroke-width="2"><rect x="10" y="10" width="180" height="150"/><line x1="100" y1="10" x2="100" y2="160"/><circle cx="100" cy="85" r="22"/><path d="M10 40h40a45 45 0 0 1 0 90H10"/><path d="M190 40h-40a45 45 0 0 0 0 90h40"/></svg>';

async function sportData(api, sport) {
  const [col, opens, league] = await Promise.all([
    api(`/api/${sport}/collection?limit=24`).catch(() => null),
    api(`/api/${sport}/openings?limit=4`).catch(() => []),
    api(`/api/${sport}/league`).catch(() => null),
  ]);
  // destaque com foto do usuário: cartas antigas sem foto (de antes do "só com foto") não aparecem aqui
  const cards = (col?.cards ?? []).map((x) => x.card).filter(Boolean);
  return { sport, best: cards.find((c) => c.art) ?? cards[0] ?? null, total: col?.total ?? 0, completion: col?.completion ?? null, opens, league };
}

/** Início: palco com a melhor carta + coluna com perfil, esportes, últimas cartas e atalhos. */
export async function homeView({ el, api, profiles, frame, view, cleanup, session, toast, route, SLUG, SPORT_NAME }) {
  frame(null);
  const health = await api('/api/health').catch(() => null);
  const card = (c, size) => renderCard(c, profiles.for(c.rarity), { size });
  const logged = !!session.user;
  const data = logged ? await Promise.all(SPORTS.map((s) => sportData(api, s))) : [];
  const by = Object.fromEntries(data.map((d) => [d.sport, d]));
  const prog = session.progress ?? {};

  if (logged) return homeLogged({ el, api, view, cleanup, session, toast, route, SLUG, SPORT_NAME, card, by, prog });

  // ---- sem perfil: palco com a entrada + os dois esportes
  const stage = el('div', { class: 'hm-stage' });
  stage.append(el('div', { class: 'hm-copy' }, el('span', { class: 'eyebrow' }, 'Pacotes, draft e duelos com amigos'),
    el('h1', { class: 'hm-title' }, 'Draft', el('br'), el('span', {}, 'Rivals'))),
  el('div', { class: 'hm-login' }, await loginPanel({ el, api, session, onDone: () => route() })));
  const side = el('aside', { class: 'hm-side' });
  const portal = (sport) => {
    const p = el('a', { class: `hm-portal ${sport === 'basketball' ? 'bk' : 'fb'}`, href: `#/${SLUG[sport]}/pacotes` },
      el('span', { class: 'tag' }, sport === 'basketball' ? 'Arena' : 'Estádio'), el('b', {}, SPORT_NAME[sport]),
      el('span', { class: 'st' }, el('span', {}, el('b', {}, fmt(health?.sports?.[sport]?.cards)), ' cartas no jogo')));
    p.insertAdjacentHTML('afterbegin', sport === 'basketball' ? COURT : PITCH);
    return p;
  };
  side.append(portal('football'), portal('basketball'));
  view.replaceChildren(el('section', { class: 'hm' }, stage, side));
  cleanup.push(attachTilt(stage));
}

/**
 * Menu principal com perfil (Fase 2 do rebranding, skills frontend-design e ui-ux-pro-max): tela de jogo, não painel.
 * Escolha da modalidade em destaque (Q/E troca, fica salva), palco com a melhor carta e a ação principal, e o menu
 * de modos com o estado de cada um (setas navegam, Enter abre). A modalidade escolhida pinta o acento da tela.
 */
function homeLogged({ el, api, view, cleanup, session, toast, route, SLUG, SPORT_NAME, card, by, prog }) {
  let sp;
  try { sp = localStorage.getItem('kjh.sport') === 'basketball' ? 'basketball' : 'football'; } catch { sp = 'football'; }
  const root = el('section', { class: 'hm2' });
  const fase = (x) => (x.phase === 'regular' ? `rodada ${x.round + 1} de ${x.rounds}` : x.phase === 'semi' ? 'semifinal' : 'final');
  const setSport = (s) => { sp = s; try { localStorage.setItem('kjh.sport', s); } catch { /* sem armazenamento */ } paint(); };
  const claimDaily = async (e) => {
    const b = e.currentTarget;
    b.disabled = true;
    try {
      const r = await api(`/api/${sp}/daily`, { method: 'POST', body: {} });
      toast(`RC do dia: +${fmt(r.coins_earned ?? 0)}`);
      await session.refresh(); route();
    } catch (err) { toast(err.message); b.disabled = false; }
  };
  function paint() {
    const d = by[sp] ?? {}, slug = SLUG[sp], best = d.best;
    document.body.dataset.sport = sp; // acento da modalidade escolhida
    const lg = d.league;
    const leagueState = !lg ? 'Temporadas contra a IA' : lg.current ? `${lg.current.division_name}, temporada ${lg.current.season}, ${fase(lg.current)}`
      : `${lg.config.divisions[lg.config.division].name}: começar temporada`;
    const modes = [
      { name: 'Draft', href: `#/${slug}/draft`, state: sp === 'basketball' ? 'Quinteto, banco e playoffs contra a IA' : 'Capitão, formação e quatro rodadas' },
      { name: 'Liga', href: `#/${slug}/liga`, state: leagueState },
      { name: 'Fatal', href: `#/${slug}/fatal`, state: 'Um contra um com sete cartas' },
      { name: 'Desafios', href: `#/${slug}/desafios`, state: sp === 'basketball' ? 'Monte quintetos com regras e ganhe prêmios' : 'Monte elencos com regras e ganhe prêmios' },
      { name: 'Jogar com amigos', href: `#/${slug}/amigos`, state: 'Salas, convites e trocas' },
      { name: 'Coleção', href: `#/${slug}/colecao`, state: `${fmt(d.total)} ${d.total === 1 ? 'carta' : 'cartas'}` },
      { name: 'Progresso', href: `#/${slug}/progresso`, state: `Nível ${prog[sp]?.level ?? 1}, missões e conquistas` },
    ];
    const opened = (d.opens ?? []).flatMap((o) => o.items.filter((i) => i.card));
    const withArt = opened.filter((i) => i.card.art);
    const recent = (withArt.length ? withArt : opened).sort((a, b) => b.card.overall - a.card.overall).slice(0, 6);
    root.replaceChildren(
      el('div', { class: 'hm2-sports', role: 'tablist', 'aria-label': 'Modalidade' },
        ...['football', 'basketball'].map((s) => el('button', { class: `hm2-sport${s === sp ? ' on' : ''}`, role: 'tab', 'aria-selected': String(s === sp), onclick: () => setSport(s) }, SPORT_NAME[s])),
        el('span', { class: 'hm2-keys' }, 'Q e E trocam a modalidade')),
      el('div', { class: 'hm2-row' },
        el('div', { class: 'hm2-stage' },
          el('div', { class: 'hm2-copy' },
            best ? el('p', { class: 'hm2-kicker' }, 'Sua melhor carta') : null,
            el('h1', { class: 'hm2-title' }, best ? best.player_name : `Olá, ${session.user.display_name}`),
            el('p', { class: 'muted' }, best ? `${best.overall} de overall${best.rarity?.name ? `, ${best.rarity.name}` : ''}${best.team?.name ? `, ${best.team.name}` : ''}`
              : `Abra um pacote de ${SPORT_NAME[sp].toLowerCase()} para a sua melhor carta aparecer aqui.`),
            el('div', { class: 'hm2-cta' }, el('a', { class: 'btn hm2-go', href: `#/${slug}/pacotes` }, 'Abrir pacote'),
              prog[sp]?.daily_available ? el('button', { class: 'btn ghost', onclick: claimDaily }, 'Pegar RC do dia') : null)),
          best ? el('a', { class: 'hm-hero', href: `#/carta/${encodeURIComponent(best.id)}`, 'aria-label': `Ver ${best.player_name}` }, card(best, 300)) : null),
        el('nav', { class: 'hm2-modes', 'aria-label': 'Modos de jogo' }, modes.map((m) => el('a', { class: 'hm2-mode', href: m.href }, el('b', {}, m.name), el('span', {}, m.state))))),
      recent.length ? el('section', { class: 'hm2-recent' }, el('h2', {}, 'Últimas cartas', el('a', { href: `#/${slug}/colecao` }, 'Ver coleção')),
        el('div', { class: 'hm-recent' }, recent.map((i) => el('a', { href: `#/carta/${encodeURIComponent(i.card.id)}`, title: `${i.card.player_name}, ${i.card.overall}` }, card(i.card, 74), el('span', {}, i.card.overall))))) : null);
  }
  const onKey = (e) => {
    if (e.target.closest?.('input, textarea, select, [contenteditable]') || e.ctrlKey || e.metaKey || e.altKey) return;
    const k = e.key.toLowerCase();
    if (k === 'q' || k === 'e') { setSport(sp === 'football' ? 'basketball' : 'football'); root.querySelector('.hm2-sport.on')?.focus(); return; }
    const items = [...root.querySelectorAll('.hm2-mode')];
    const i = items.indexOf(document.activeElement);
    if (k === 'arrowdown' || k === 'arrowup') {
      e.preventDefault();
      const n = i < 0 ? 0 : (i + (k === 'arrowdown' ? 1 : -1) + items.length) % items.length;
      items[n]?.focus();
    }
  };
  document.addEventListener('keydown', onKey);
  cleanup.push(() => document.removeEventListener('keydown', onKey));
  paint();
  view.replaceChildren(root);
}

/** Perfil: quem está jogando, nível e moedas por esporte, ajustes e sair. */
export async function profileView({ el, api, frame, view, session, route, toast, SLUG, SPORT_NAME }) {
  frame(null, 'perfil');
  if (!session.user) {
    view.replaceChildren(el('section', { class: 'pf-page' }, await loginPanel({ el, api, session, onDone: () => route() })));
    return;
  }
  const data = await Promise.all(SPORTS.map((s) => sportData(api, s)));
  const prog = session.progress ?? {};
  const arts = await api('/api/card-art').catch(() => null);
  const nArts = SPORTS.reduce((n, s) => n + (arts?.counts?.[s] ?? 0), 0);
  const block = (d) => {
    const p = prog[d.sport] ?? {};
    const c = d.completion;
    const pct = c?.percent ?? (c?.total ? Math.round(((c.owned ?? c.discovered ?? 0) / c.total) * 1000) / 10 : null);
    // regra "só cartas com foto": uma frase curta, que leva à tela Artes
    const a = arts?.art_only?.[d.sport];
    const photos = !a ? null
      : a.closed ? `Fechado: faltam fotos de ${fmt(a.min - a.players_with_art)} jogadores`
      : a.active ? `Só cartas com foto: ${fmt(a.players_with_art)} jogadores`
      : `Fotos de ${fmt(a.players_with_art)} de ${a.min} jogadores para usar só cartas com foto`;
    return el('section', { class: `pf-sport ${d.sport === 'basketball' ? 'bk' : 'fb'}` },
      el('h3', {}, SPORT_NAME[d.sport]),
      el('dl', {},
        el('div', {}, el('dt', {}, 'Nível'), el('dd', {}, fmt(p.level ?? 1))),
        el('div', {}, el('dt', {}, 'Cartas'), el('dd', {}, fmt(d.total))),
        Number.isFinite(pct) ? el('div', {}, el('dt', {}, 'Coleção'), el('dd', {}, `${String(pct).replace('.', ',')}%`)) : null),
      photos ? el('a', { class: `pf-photos${a.closed ? ' closed' : ''}`, href: '#/artes' }, photos) : null,
      el('div', { class: 'pf-links' }, el('a', { href: `#/${SLUG[d.sport]}/progresso` }, 'Progresso e conquistas'), el('a', { href: `#/${SLUG[d.sport]}/colecao` }, 'Coleção')));
  };
  const coins = prog.football?.coins ?? prog.basketball?.coins;
  const artBox = nArts ? el('label', { class: 'pf-opt' }, el('input', { type: 'checkbox', checked: importedArtOn() ? true : null, onchange: (e) => { setImportedArt(e.target.checked); } }),
    el('span', {}, el('b', {}, `Usar minhas artes de carta (${fmt(nArts)})`), el('small', {}, 'Imagens baixadas pela extensão ou colocadas em minhas-cartas. Ficam só neste computador.'))) : null;
  view.replaceChildren(el('section', { class: 'pf-page' },
    el('header', { class: 'pf-head' }, el('span', { class: 'avatar big', 'aria-hidden': 'true' }, session.user.display_name.slice(0, 1).toUpperCase()),
      el('div', { class: 'pf-who' }, el('h1', {}, session.user.display_name), el('p', { class: 'muted' }, `@${session.user.username}`, session.user.title_name ? el('b', { class: 'pf-title' }, session.user.title_name) : null)),
      Number.isFinite(coins) ? el('a', { class: 'pf-head-balance', href: '#/perfil#carteira', title: 'Ver o histórico da carteira' },
        el('i', { class: 'coin', 'aria-hidden': 'true' }), el('b', {}, fmt(coins)), el('small', {}, 'Rivals Credits')) : null),
    el('div', { class: 'pf-sports' }, data.map(block)),
    await titleBox({ el, api, session, route }),
    await walletBox({ el, api }),
    prefsBox({ el }),
    el('section', { class: 'pf-settings' }, el('h3', {}, 'Ajustes'), artBox ?? el('p', { class: 'muted' }, 'Nenhuma foto de carta importada ainda. Veja em Artes onde colocar as fotos.'),
      el('div', { class: 'pf-actions' },
        el('a', { class: 'btn ghost', href: '#/artes' }, 'Artes e importações'),
        el('button', { class: 'btn ghost', onclick: async () => { await session.logout(); route(); } }, 'Sair deste perfil'))),
    await resetBox({ el, api, session, route, toast })));
}

/** Carteira única (Rivals Credits): saldo e o que entrou e saiu, do mais novo para o mais velho. */
const TX_NAME = { inicio: 'Saldo inicial', reset: 'Créditos zerados: saldo inicial de novo', 'migracao: futebol + basquete': 'Saldos do futebol e do basquete juntos na carteira única' };
async function walletBox({ el, api }) {
  const w = await api('/api/wallet').catch(() => null);
  if (!w) return null;
  const SP = { football: 'futebol', basketball: 'basquete' };
  const what = (t) => TX_NAME[t.kind] ?? `${t.amount > 0 ? 'Recebido' : 'Gasto'}${t.sport ? ` no ${SP[t.sport]}` : ''}`;
  return el('section', { class: 'pf-settings pf-wallet', id: 'carteira' },
    el('h3', {}, 'Carteira'),
    el('p', { class: 'muted small' }, 'Um saldo só para o futebol e o basquete. O que entrou e saiu, do mais novo para o mais velho:'),
    w.history.length ? el('ol', { class: 'pf-tx' }, w.history.map((t) => el('li', {},
      el('span', {}, what(t)), el('time', { class: 'muted', datetime: t.created_at }, new Date(t.created_at).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })),
      el('b', { class: t.amount < 0 ? 'neg' : 'pos' }, `${t.amount > 0 ? '+' : ''}${fmt(t.amount)}`))))
      : el('p', { class: 'muted' }, 'Nada entrou nem saiu ainda.'));
}

/**
 * Som e imagem (Fase 3): volumes por canal, mudo, movimento, animações decorativas e qualidade gráfica.
 * Mudam na hora e ficam salvos neste computador (prefs.js), para todos os perfis.
 */
function prefsBox({ el }) {
  const p = prefs();
  const pct = (v) => `${Math.round(v * 100)}%`;
  const slider = (key, label, ch) => {
    const out = el('output', {}, pct(p[key]));
    return el('label', { class: 'pf-range' }, el('span', {}, label),
      el('input', { type: 'range', min: 0, max: 100, step: 5, value: Math.round(p[key] * 100), 'data-pref': key,
        oninput: (e) => { out.textContent = pct(setPrefs({ [key]: e.target.value / 100 })[key]); },
        onchange: () => testSound(ch) }), out);
  };
  const choice = (key, label, opts, hint) => el('label', { class: 'pf-choice' }, el('span', {}, label),
    el('select', { 'data-pref': key, onchange: (e) => setPrefs({ [key]: e.target.value }) },
      opts.map(([v, name]) => el('option', { value: v, selected: p[key] === v ? true : null }, name))),
    hint ? el('small', {}, hint) : null);
  const check = (key, label, hint) => el('label', { class: 'pf-opt' },
    el('input', { type: 'checkbox', 'data-pref': key, checked: p[key] ? true : null, onchange: (e) => setPrefs({ [key]: e.target.checked }) }),
    el('span', {}, el('b', {}, label), hint ? el('small', {}, hint) : null));
  return el('section', { class: 'pf-settings pf-prefs', id: 'som-e-imagem' }, el('h3', {}, 'Som e imagem'),
    el('p', { class: 'muted small' }, 'Vale para todos os perfis deste computador.'),
    el('div', { class: 'pf-prefs-grid' },
      el('div', { class: 'pf-prefs-col' },
        check('muted', 'Sem som', 'Silencia tudo, inclusive a abertura de pacotes.'),
        slider('master', 'Volume geral', 'sfx'),
        slider('sfx', 'Efeitos', 'sfx'),
        slider('ui', 'Interface', 'ui'),
        el('button', { type: 'button', class: 'btn ghost', onclick: () => testSound('sfx') }, 'Tocar som de teste')),
      el('div', { class: 'pf-prefs-col' },
        choice('motion', 'Movimento', [['sistema', 'Seguir o sistema'], ['reduzido', 'Reduzido']], 'Reduzido tira as animações e mostra a carta direto, sem a sequência de abertura.'),
        check('decor', 'Animações decorativas', 'Brilho em repetição nas cartas e nos pacotes da loja.'),
        choice('quality', 'Qualidade gráfica', [['alta', 'Alta'], ['media', 'Média'], ['baixa', 'Baixa']], 'Média e baixa usam menos partículas e uma luz mais leve. Bom para computador mais fraco.'),
        check('pregame', 'Apresentação antes da partida', 'Escudos, comparação dos elencos e os titulares antes de a bola rolar.'),
        choice('postgame', 'Fim de partida', [['normal', 'Sequência completa (~10 s)'], ['rapido', 'Sequência rápida (~5 s)'], ['direto', 'Direto ao resumo']], 'A sequência de resultado, momento decisivo, números e destaque antes do resumo. Dá para pular a qualquer momento.'))));
}

/** Zerar créditos e cartas de todos os perfis (os perfis ficam). Só no computador que hospeda. */
async function resetBox({ el, api, session, route, toast }) {
  const local = (await api('/api/network').catch(() => ({ local: true }))).local !== false;
  if (!local) return null;
  const go = async () => {
    if (!await ask('Todos os perfis deste computador voltam a 15.000 RC e perdem as cartas, os pacotes guardados, as trocas e as coleções resgatadas. Perfis, nível e histórico de partidas ficam. Antes de zerar, o jogo guarda uma cópia do banco na pasta backups.',
      { title: 'Zerar créditos e cartas?', ok: 'Zerar créditos e cartas', cancel: 'Manter tudo', danger: true })) return;
    try {
      const r = await api('/api/economy/reset', { body: { confirm: 'ZERAR' } });
      await session.refresh();
      await route();
      toast?.(`Créditos e cartas zerados em ${r.profiles} perfil(s). Cópia do banco: ${r.backup ?? 'nenhuma (banco só na memória)'}`);
    } catch (e) { alertBox(e.message); }
  };
  const alertBox = (m) => box.append(el('p', { class: 'msg err' }, m));
  const box = el('section', { class: 'pf-settings pf-danger' }, el('h3', {}, 'Recomeçar do zero'),
    el('p', {}, 'Zera os Rivals Credits e as cartas de todos os perfis deste computador. Os perfis continuam.'),
    el('button', { class: 'btn danger', onclick: go }, 'Zerar créditos e cartas'));
  return box;
}

/** Título de perfil (Etapa 6): liberado pelo nível; aparece ao lado do nome no Perfil, no menu e nas salas. */
async function titleBox({ el, api, session, route }) {
  const d = await api('/api/titles').catch(() => null);
  if (!d?.titles?.length) return null;
  const SP = { football: 'futebol', basketball: 'basquete' };
  const pick = async (id) => { await api('/api/titles', { method: 'POST', body: { title: id } }); await session.refresh(); route(); };
  const btn = (t) => el('button', { class: `btn ${t.selected ? '' : 'ghost'}`, disabled: t.unlocked ? null : true, 'data-title': t.id,
    title: t.unlocked ? `Nível ${t.level} no ${SP[t.sport]}` : `Libera no nível ${t.level} do ${SP[t.sport]}`, onclick: () => pick(t.id) },
  t.name, el('small', {}, t.unlocked ? ` ${SP[t.sport]}` : ` nível ${t.level}`));
  const open = d.titles.filter((t) => t.unlocked);
  const locked = d.titles.filter((t) => !t.unlocked);
  return el('section', { class: 'pf-titles' }, el('h3', {}, 'Título'),
    el('p', { class: 'muted small' }, 'O escolhido aparece ao lado do seu nome nas salas. Suba de nível em cada esporte para liberar mais.'),
    el('div', { class: 'pf-title-list' },
      el('button', { class: `btn ${d.current ? 'ghost' : ''}`, onclick: () => pick(null) }, 'Sem título'),
      open.map(btn)),
    // os bloqueados ficam guardados: abrem ao clicar, um esporte por linha
    locked.length ? el('details', { class: 'pf-locked' }, el('summary', {}, `Próximos títulos (${locked.length})`),
      ['football', 'basketball'].map((sp) => {
        const ts = locked.filter((t) => t.sport === sp);
        return ts.length ? el('div', { class: 'pf-title-list' }, el('span', { class: 'pf-locked-sport' }, sp === 'football' ? 'Futebol' : 'Basquete'), ts.map(btn)) : null;
      })) : null);
}

/**
 * Tela "Artes" (#/artes, aberta pelo Perfil): estado da regra "só com sua arte", artes importadas
 * (busca, prévia e exclusão — só no computador do jogo) e histórico das importações com os
 * arquivos que não acharam jogador ou ficaram ambíguos, para o usuário revisar o nome.
 */
export async function artsView({ el, api, frame, view, toast, SPORT_NAME }) {
  frame(null, 'perfil');
  const st = { sport: 'basketball', q: '', offset: 0 };
  // apagar e ligar mexem em arquivos do computador do jogo: pela rede, a tela só mostra
  const local = (await api('/api/network').catch(() => ({ local: true }))).local !== false;
  const root = el('section', { class: 'pf-page arts-page' });
  view.replaceChildren(root);
  const load = async () => {
    const d = await api(`/api/card-art/manage?sport=${st.sport}&q=${encodeURIComponent(st.q)}&offset=${st.offset}&limit=60`);
    const a = d.status;
    const tabs = el('div', { class: 'arts-tabs', role: 'tablist' }, SPORTS.map((s) => el('button', {
      class: `btn ${s === st.sport ? '' : 'ghost'}`, role: 'tab', 'aria-selected': String(s === st.sport),
      onclick: () => { st.sport = s; st.offset = 0; st.q = ''; load(); } }, SPORT_NAME[s])));
    const search = el('input', { type: 'search', placeholder: 'Buscar jogador ou arquivo', value: st.q, 'aria-label': 'Buscar arte' });
    search.addEventListener('change', () => { st.q = search.value.trim(); st.offset = 0; load(); });
    const del = async (x, row) => {
      if (!await ask(`Apagar a arte de ${x.player_name}? O arquivo sai do computador.`, { title: 'Apagar arte', ok: 'Apagar', danger: true })) return;
      try { await api(`/api/card-art/${x.id}`, { method: 'DELETE' }); row.remove(); toast?.('Arte apagada'); }
      catch (e) { toast?.(e.message); }
    };
    const list = d.arts.length ? el('ul', { class: 'arts-list' }, d.arts.map((x) => {
      const row = el('li', {},
        el('img', { src: `/api/card-art/${x.id}`, alt: `Arte de ${x.player_name}`, loading: 'lazy', width: 56, height: 78 }),
        el('div', {}, el('b', {}, x.player_name), el('small', { class: 'muted' },
          [x.ovr_hint ? `${x.ovr_hint} OVR` : null, x.edition, x.original_name].filter(Boolean).join(' · '))),
        local ? el('button', { class: 'btn ghost', onclick: () => del(x, row) }, 'Apagar') : null);
      return row;
    })) : el('p', { class: 'muted' }, st.q ? 'Nenhuma arte com esse nome.' : 'Nenhuma arte importada para este esporte.');
    const pager = d.total > 60 ? el('div', { class: 'arts-pager' },
      el('button', { class: 'btn ghost', disabled: st.offset ? null : true, onclick: () => { st.offset = Math.max(0, st.offset - 60); load(); } }, 'Anteriores'),
      el('span', { class: 'muted' }, `${fmt(st.offset + 1)}–${fmt(Math.min(d.total, st.offset + 60))} de ${fmt(d.total)}`),
      el('button', { class: 'btn ghost', disabled: st.offset + 60 < d.total ? null : true, onclick: () => { st.offset += 60; load(); } }, 'Próximas')) : null;
    const hist = d.history.length ? el('ol', { class: 'arts-hist' }, d.history.map((h) => el('li', {},
      el('div', {}, el('b', {}, h.item), el('small', { class: 'muted' }, ` ${new Date(h.imported_at).toLocaleString('pt-BR')}`)),
      el('small', {}, `${fmt(h.importadas)} importadas · ${fmt(h.repetidas)} repetidas · ${fmt(h.nao_ligadas)} sem jogador · ${fmt(h.ambiguas)} ambíguas`),
      h.pending.length ? el('details', {}, el('summary', {}, `Revisar ${fmt(h.pending.length)} arquivo(s)`),
        el('ul', {}, h.pending.map((p) => pendingRow(h, p)))) : null)))
      : el('p', { class: 'muted' }, 'Nenhuma importação registrada ainda.');
    // arquivo pendente: buscar o jogador certo e ligar (fica salvo para as próximas importações)
    function pendingRow(h, p) {
      if (!local) return el('li', {}, el('code', {}, p.arquivo), ' — ', p.status === 'ambiguo' ? `ambíguo: ${(p.candidatos ?? []).join(', ')}` : 'nenhum jogador do jogo com esse nome');
      const found = el('div', { class: 'arts-found' });
      const q = el('input', { type: 'search', placeholder: 'Ligar a qual jogador?', 'aria-label': `Jogador para ${p.arquivo}` });
      q.addEventListener('change', async () => {
        const r = await api(`/api/card-art/players?sport=${st.sport}&q=${encodeURIComponent(q.value.trim())}`).catch(() => ({ players: [] }));
        found.replaceChildren(...(r.players.length ? r.players.map((pl) => el('button', { class: 'btn ghost', onclick: async () => {
          try {
            const out = await api('/api/card-art/link', { body: { import_id: h.id, arquivo: p.arquivo, player_id: pl.id } });
            toast?.(out.imported ? `Arte ligada a ${out.player}` : `Ligação salva: entra na próxima importação (${out.player})`);
            load();
          } catch (e) { toast?.(e.message); }
        } }, pl.display_name)) : [el('small', { class: 'muted' }, 'Nenhum jogador com esse nome no jogo.')]));
      });
      return el('li', {}, el('code', {}, p.arquivo), ' — ',
        p.status === 'ambiguo' ? `ambíguo: ${(p.candidatos ?? []).join(', ')}` : 'nenhum jogador do jogo com esse nome', q, found);
    }
    // Onde colocar as fotos (Etapa 6, parte 34): caminho exato de cada pasta, abrir e procurar agora.
    async function whereSection() {
      const info = await api('/api/card-art').catch(() => ({}));
      const f = info.folders;
      const open = (which) => api('/api/card-art/open-folder', { body: { which } }).then(() => toast?.('Pasta aberta no Explorador de Arquivos'), (e) => toast?.(e.message));
      const row = (which, label, hint) => el('li', {},
        el('div', {}, el('b', {}, label), el('small', { class: 'muted' }, hint), f?.[which] ? el('code', { class: 'arts-path' }, f[which]) : null),
        local && f?.[which] ? el('button', { class: 'btn ghost', onclick: () => open(which) }, 'Abrir pasta') : null);
      const scan = el('button', { class: 'btn', onclick: async () => {
        scan.disabled = true; scan.textContent = 'Procurando…';
        try {
          const r = await api('/api/card-art/rescan', { body: {} });
          toast?.(r.items ? `${fmt(r.imported)} foto(s) nova(s)${r.positions ? ` e ${fmt(r.positions)} posição(ões) atualizada(s)` : ''}` : 'Nada novo nas pastas');
          load();
        } catch (e) { toast?.(e.message); scan.disabled = false; scan.textContent = 'Procurar fotos agora'; }
      } }, 'Procurar fotos agora');
      return el('section', { class: 'pf-settings arts-where' },
        el('h3', {}, 'Onde colocar as fotos'),
        el('p', { class: 'muted' }, 'Não é na pasta do programa. Use uma destas: o jogo lê sozinho ao abrir e a cada 2 minutos. As imagens têm de estar dentro de uma subpasta ou de um .zip (ex.: futebol\\FC 27\\…).'),
        el('ul', { class: 'arts-folders' },
          row('extensao', 'Pasta da extensão (mais fácil)', 'A extensão Baixar Cartas já salva aqui. Não precisa mover nada.'),
          row('futebol', 'Futebol', 'Fotos que você salvou de outro jeito.'),
          row('basquete', 'Basquete', 'Fotos que você salvou de outro jeito.')),
        local ? scan : el('p', { class: 'muted' }, 'Pela rede não dá para ver nem abrir as pastas: use o computador onde o jogo está rodando.'));
    }
    // Regra "só cartas com foto": ligada (padrão) ou automática (o modo antigo)
    function ruleSection(a) {
      const on = a.mode === 'sempre';
      const toggle = local ? el('button', { class: 'btn ghost', onclick: async () => {
        try { await api('/api/card-art/mode', { body: { mode: on ? 'auto' : 'sempre' } }); toast?.(on ? 'Agora aparecem também as cartas sem foto (até 30 jogadores com foto)' : 'Só cartas com foto'); load(); }
        catch (e) { toast?.(e.message); }
      } }, on ? 'Mostrar também as cartas sem foto' : 'Mostrar só cartas com foto') : null;
      const state = a.closed ? `o ${SPORT_NAME[st.sport].toLowerCase()} está fechado: tem foto de ${fmt(a.players_with_art)} jogadores e abre com ${fmt(a.min)}.`
        : a.active ? `ligado: ${fmt(a.players_with_art)} jogadores com foto. Pacotes, Draft, IA, Fatal, coleção e lista de cartas mostram só eles.`
          : `desligado: aparecem todas as cartas (${fmt(a.players_with_art)} de ${fmt(a.min)} jogadores com foto).`;
      return el('section', { class: 'pf-settings' }, el('h3', {}, 'Só cartas com foto'),
        el('p', {}, state), el('p', { class: 'muted small' }, 'Nada é apagado: a carta sem foto fica escondida e volta quando você colocar a foto dela.'), toggle);
    }
    // importação rodando (ao abrir o jogo ou quando a extensão baixa cartas): mostra e atualiza sozinho
    const imp = d.importing;
    clearTimeout(st.poll);
    if (imp?.running) st.poll = setTimeout(() => { if (root.isConnected) load(); }, 2500);
    const running = imp?.running ? el('p', { class: 'arts-running', role: 'status' },
      el('b', {}, 'Importando agora: '), `${imp.item} (${imp.index} de ${imp.total}). A lista atualiza sozinha.`) : null;
    const remote = local ? null : el('p', { class: 'msg' }, 'Você está vendo pela rede: apagar artes e ligar arquivos só funciona no computador onde o jogo está rodando.');
    root.replaceChildren(...[remote, running].filter(Boolean),
      el('header', { class: 'pf-head' }, el('div', {}, el('h1', {}, 'Artes de carta'), el('a', { class: 'btn ghost', href: '#/embalagens' }, 'Embalagens dos pacotes'),
        el('p', { class: 'muted' }, 'Imagens que você baixou com a extensão ou colocou em minhas-cartas. Ficam só neste computador.'))),
      await whereSection(),
      tabs,
      ruleSection(a),
      el('section', { class: 'pf-settings' }, el('h3', {}, `Artes (${fmt(d.total)})`), search, list, pager),
      el('section', { class: 'pf-settings' }, el('h3', {}, 'Importações'),
        el('p', { class: 'muted' }, 'Arquivo sem jogador: em "Revisar", busque o jogador certo e ligue. A ligação vale para as próximas exportações também.'), hist),
      el('a', { href: '#/perfil' }, 'Voltar ao perfil'));
  };
  try { await load(); } catch (e) { root.replaceChildren(el('p', { class: 'muted' }, `Não deu para carregar as artes: ${e.message}`)); }
}
