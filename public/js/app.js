// Draft Rivals — interface (Fase 4): escolha de esporte, cartas, galeria de raridades,
// detalhe da carta, importação/cadastro e revisão. Roteamento por hash, sem bundler.

import { ProfileBook } from './profiles.js';
import { renderCard, attachTilt, BK_GROUPS, ORIGIN_TAG, importedArtOn, setImportedArt, savedTemplate, setSavedTemplate } from './card.js';
import { ParticleField } from './fx.js';
import { apply as applyPrefs } from './prefs.js';
import { uiClick, playSound } from './audio.js';
import { startGamepad } from './gamepad.js';
import { packArtView } from './embalagens.js';
import { loadMarks, toggleMark, addToCompare, compareTray, removeFromCompare, clearCompare, clearMarksCache } from './marks.js';
import { packsView, collectionView } from './packs.js';
import { draftView, squadView } from './squad.js';
import { leagueView } from './league.js';
import { fatalView, challengesView } from './modes.js';
import { multiView } from './multi.js';
import { progressView } from './progress.js';
import { homeView, profileView, artsView } from './home.js';

const SPORTS = { futebol: 'football', basquete: 'basketball' };
const SLUG = { football: 'futebol', basketball: 'basquete' };
const SPORT_NAME = { football: 'Futebol', basketball: 'Basquete' };
const KIND_NAME = { base: 'Base', legend: 'Lenda', promotion: 'Promoção', evolution: 'Evolução', imported: 'Importada' };
const ORIGIN_NAME = { project: 'Estimada (modelo KJH)', official: 'Oficial', community: 'Comunidade', user: 'Digitada pelo usuário' };
const REASON_NAME = { not_found: 'Jogador não encontrado', only_name: 'Só o nome confere (sem data, time ou altura)', ambiguous: 'Mais de um jogador possível',
  birth_date_mismatch: 'Data de nascimento não confere', player_id_not_found: 'player_id inexistente', sem_nome: 'Linha sem nome' };

const $view = document.getElementById('view');
const fx = new ParticleField(document.getElementById('fx'));
let profiles;
const cache = { rarities: {}, attributes: {}, leagues: {} };
let cleanup = [];

// ---------------------------------------------------------------- utilidades
async function api(url, opts = {}) {
  const token = localStorage.getItem('kjh.session');
  const headers = { ...(opts.headers ?? {}), ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(opts.body ? { 'content-type': 'application/json' } : {}) };
  const res = await fetch(url, opts.body ? { method: 'POST', ...opts, headers, body: JSON.stringify(opts.body) } : { ...opts, headers });
  if (res.status === 401 && token && !url.startsWith('/api/login')) { localStorage.removeItem('kjh.session'); session.user = null; session.progress = null; }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.error ?? `Erro ${res.status}`), { status: res.status, data });
  return data;
}
function el(tag, attrs = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === 'class') e.className = v;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (k === 'html') e.innerHTML = v;
    // estilo pelo CSSOM (permitido pelo CSP sem 'unsafe-inline'); setAttribute('style') seria bloqueado
    else if (k === 'style') e.style.cssText = v;
    else e.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids.flat()) if (kid != null && kid !== false) e.append(kid instanceof Node ? kid : document.createTextNode(String(kid)));
  return e;
}
function toast(text) {
  const t = document.getElementById('toast');
  t.textContent = text;
  t.classList.add('on');
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => t.classList.remove('on'), 2600);
}
const errorBox = (e) => el('div', { class: 'msg err' }, e.status === 403 ? 'Esta ação só funciona no computador que hospeda o servidor.' : e.message,
  e.data?.stats?.errors?.length ? el('div', { class: 'result' }, e.data.stats.errors.slice(0, 30).map((x) => `linha ${x.row}: ${x.errors.join('; ')}`).join('\n')) : null);
async function rarities(sport) { return (cache.rarities[sport] ??= await api(`/api/${sport}/rarities`)); }
async function attributes(sport) { return (cache.attributes[sport] ??= await api(`/api/${sport}/attributes`)); }
async function leagues(sport) { return (cache.leagues[sport] ??= await api(`/api/${sport}/leagues`)); }
function attrNames(cat) {
  const out = {};
  for (const set of Object.values(cat.attribute_sets)) for (const a of set) out[a.key] = a.name;
  return out;
}

// ---------------------------------------------------------------- perfil do jogador (moedas, coleção)
const session = {
  user: null, progress: null,
  async refresh() {
    if (!localStorage.getItem('kjh.session')) { this.user = null; this.progress = null; return; }
    const before = this.user ? { id: this.user.id, progress: this.progress } : null;
    try { const r = await api('/api/me'); this.user = r.user; this.progress = r.progress; } catch { this.user = null; this.progress = null; }
    // Subiu de nível em alguma ação (o servidor já pagou as moedas do nível): avisa.
    const same = before && before.id === this.user?.id;
    if (!same) clearMarksCache();
    for (const [sp, p] of Object.entries(same ? this.progress ?? {} : {})) {
      const old = before.progress?.[sp]?.level;
      if (old && p.level > old) toast(`${SPORT_NAME[sp]}: nível ${p.level}! Prêmio do nível já está no seu saldo — veja em Progresso.`);
    }
    paintWallet();
  },
  async login(username, pin) {
    const r = await api('/api/login', { method: 'POST', body: { username, pin } });
    localStorage.setItem('kjh.session', r.token);
    await this.refresh();
  },
  async create(username, display_name, pin) {
    const r = await api('/api/profiles', { method: 'POST', body: { username, display_name, pin } });
    localStorage.setItem('kjh.session', r.token);
    await this.refresh();
  },
  async logout() {
    await api('/api/logout', { method: 'POST', body: {} }).catch(() => {});
    localStorage.removeItem('kjh.session');
    this.user = null; this.progress = null;
    clearMarksCache();
    paintWallet();
  },
  setCoins(sport, coins) {
    if (this.progress?.[sport]) this.progress[sport].coins = coins;
    paintWallet();
    // Toda ação que mexe em moedas pode ter dado XP: confere o nível logo depois.
    clearTimeout(this.lvTimer);
    this.lvTimer = setTimeout(() => this.refresh(), 400);
  },
};
let walletSport = null;
// O pedido vem do computador que hospeda? (true até a resposta, para não piscar no próprio PC)
let hostLocal = true;
fetch('/api/network').then((r) => r.json()).then((n) => { if (n.local === false) { hostLocal = false; route(); } }).catch(() => {});
const chevron = '<svg viewBox="0 0 12 12" aria-hidden="true"><path d="M2.5 4.5 6 8l3.5-3.5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>';
/** Fecha os menus (details) ao clicar fora ou escolher um item. */
document.addEventListener('click', (e) => {
  for (const d of document.querySelectorAll('details.more-menu[open]')) if (!d.contains(e.target) || e.target.closest('.menu-pop a, .menu-pop button')) d.open = false;
});
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') for (const d of document.querySelectorAll('details.more-menu[open]')) { d.open = false; d.querySelector('summary')?.focus(); } });
/** Esporte da vez fora das telas de um esporte (Início, Perfil): o último visitado. */
function lastSport() { try { return localStorage.getItem('kjh.sport') === 'basketball' ? 'basketball' : 'football'; } catch { return 'football'; } }
function rememberSport(sport) { try { localStorage.setItem('kjh.sport', sport); } catch { /* sem armazenamento */ } }
// símbolo do Rivals Credits: losango de pick (escolha do usuário, 18/12/2026; SVG em brand/final/rc.svg)
const coinSvg = () => `<svg class="coin-ico" viewBox="0 0 100 100" aria-hidden="true"><defs><mask id="rc-wallet" maskUnits="userSpaceOnUse" x="0" y="0" width="100" height="100"><rect width="100" height="100" fill="#000"/><path fill="#fff" d="M50 3 L97 50 L50 97 L3 50 Z"/><path fill="#000" fill-rule="evenodd" transform="translate(51 50) scale(0.68) translate(-75.5 -50)" d="M56 20 H80 C89 20 94 26 94 35 V42 C94 49 90 53 85 55 L95 80 H80 L72 57 H70 V80 H56 Z M70 32 H78 C80 32 81 33 81 35 V43 C81 45 80 46 78 46 H70 Z"/><path d="M60 4 L40 96" stroke="#000" stroke-width="4"/></mask></defs><rect width="100" height="100" fill="currentColor" mask="url(#rc-wallet)"/></svg>`;

const lastWallet = { who: null, balance: 0 };
/** Carteira única (Rivals Credits): um saldo para futebol e basquete; o histórico fica no Perfil. */
function paintWallet() {
  const box = document.getElementById('wallet');
  if (!box) return;
  if (!session.user) {
    box.replaceChildren(el('a', { class: 'btn ghost', href: '#/perfil' }, 'Entrar'));
    return;
  }
  const first = walletSport ?? lastSport();
  const balance = Number(session.progress?.[first]?.coins ?? session.progress?.football?.coins ?? 0);
  // saldo subiu (RC do dia, venda, prêmio) no mesmo perfil: som de moedas; trocar de perfil não toca
  const who = session.user.id;
  if (lastWallet.who === who && balance > lastWallet.balance) playSound('moedas', 'sfx');
  lastWallet.who = who; lastWallet.balance = balance;
  box.replaceChildren(
    el('a', { class: 'pk-coins', href: '#/perfil#carteira', title: `${session.user.display_name}: Rivals Credits, o mesmo saldo no futebol e no basquete. Ver histórico` },
      el('span', { html: coinSvg() }), el('b', {}, balance.toLocaleString('pt-BR')), el('small', {}, 'Rivals Credits')),
    noticesMenu(),
    el('details', { class: 'more-menu who-menu' },
      el('summary', { 'aria-label': `Perfil ${session.user.display_name}` }, el('span', { class: 'avatar', 'aria-hidden': 'true' }, session.user.display_name.slice(0, 1).toUpperCase()), el('span', { html: chevron })),
      el('div', { class: 'menu-pop right' },
        el('div', { class: 'hint' }, session.user.display_name, session.user.title_name ? ` · ${session.user.title_name}` : ''),
        el('a', { href: '#/perfil' }, 'Perfil'),
        el('a', { href: `#/${SLUG[first]}/progresso` }, 'Progresso e conquistas'),
        el('hr'),
        el('button', { onclick: async () => { await session.logout(); route(); } }, 'Sair'))));
}

/**
 * Central de avisos (Etapa 6): sino com o número de coisas esperando (missões, conquistas,
 * coleções, pacotes guardados, convites, trocas, bônus diário), nos dois esportes. Cada aviso
 * leva à tela certa. Atualiza ao trocar de tela (no máximo a cada 3 s).
 */
let noticesCache = { at: 0, data: null, loading: null };
const bellSvg = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3a6 6 0 0 0-6 6v3.6L4.3 16h15.4L18 12.6V9a6 6 0 0 0-6-6Zm-2.2 15a2.3 2.3 0 0 0 4.4 0" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/></svg>';
function noticesMenu() {
  const badge = el('span', { class: 'bell-n', hidden: true });
  const list = el('div', { class: 'menu-pop right notices' }, el('div', { class: 'hint' }, 'Carregando…'));
  const box = el('details', { class: 'more-menu bell-menu' }, el('summary', { 'aria-label': 'Avisos' }, el('span', { class: 'bell', html: bellSvg }), badge), list);
  const paint = (d) => {
    const n = d?.total ?? 0;
    badge.hidden = !n;
    badge.textContent = n > 9 ? '9+' : String(n);
    box.querySelector('summary').setAttribute('aria-label', n ? `Avisos: ${n}` : 'Avisos: nada esperando');
    list.replaceChildren(el('div', { class: 'hint' }, 'Avisos'),
      ...(d?.notices?.length ? d.notices.map((x) => el('a', { href: x.href, 'data-kind': x.kind }, x.text)) : [el('div', { class: 'hint' }, 'Nada esperando por você agora.')]));
  };
  paint(noticesCache.data);
  if (Date.now() - noticesCache.at > 3000) {
    noticesCache.at = Date.now();
    noticesCache.loading = api('/api/notices').then((d) => { noticesCache.data = d; return d; }, () => noticesCache.data);
  }
  noticesCache.loading?.then(paint);
  return box;
}

// ---------------------------------------------------------------- moldura
// Barra principal (6 destinos) e, abaixo, a barra do esporte: abas de jogo no Futebol/Basquete,
// ou só a escolha do esporte na Coleção e no Social (que continuam separados por esporte).
const GAME_TABS = [['pacotes', 'Pacotes'], ['time', 'Meu time'], ['liga', 'Liga'], ['draft', 'Draft'], ['fatal', 'Fatal'], ['desafios', 'Desafios'], ['progresso', 'Progresso']];
const AREA_OF_TAB = { colecao: 'colecao', amigos: 'social' };
function frame(sport, tab) {
  const area = !sport ? (tab === 'perfil' ? 'perfil' : 'inicio') : AREA_OF_TAB[tab] ?? sport;
  if (sport) { document.body.dataset.sport = sport; rememberSport(sport); } else delete document.body.dataset.sport;
  document.body.dataset.area = area;
  walletSport = sport;
  const nav = lastSport();
  const items = [['inicio', 'Início', '#/'], ['football', 'Futebol', '#/futebol/pacotes'], ['basketball', 'Basquete', '#/basquete/pacotes'],
    ['colecao', 'Coleção', `#/${SLUG[sport ?? nav]}/colecao`], ['social', 'Social', `#/${SLUG[sport ?? nav]}/amigos`], ['perfil', 'Perfil', '#/perfil']];
  document.getElementById('mainnav').replaceChildren(...items.map(([id, name, href]) => el('a', { href, class: `${id === area ? 'on' : ''} ${id === 'football' ? 'fb' : id === 'basketball' ? 'bk' : ''}`.trim() || null, 'aria-current': id === area ? 'page' : null }, name)));
  paintWallet();
  const sub = document.getElementById('subbar');
  sub.hidden = !sport;
  if (!sport) return;
  const slug = SLUG[sport];
  const shared = area === 'colecao' || area === 'social';
  document.getElementById('sport-switch').replaceChildren(shared ? el('div', { class: 'seg', role: 'group', 'aria-label': 'Esporte' },
    ...Object.entries(SLUG).map(([s, sl]) => el('a', { href: `#/${sl}/${tab}`, class: s === sport ? 'on' : null, 'aria-current': s === sport ? 'true' : null }, SPORT_NAME[s]))) : '');
  const tabsBox = document.getElementById('tabs');
  if (shared) { tabsBox.replaceChildren(); return; }
  // Ferramentas (consulta e cadastro) ficam no menu Mais; as abas são só o jogo.
  // importar e revisar mudam o banco: só no computador que hospeda (o servidor recusa o resto)
  const tools = [['cartas', 'Todas as cartas'], ['raridades', 'Raridades'], ...(sport === 'basketball' ? [['piloto', 'Comparar visual']] : []),
    ...(hostLocal ? [['importar', 'Importar / cadastrar'], ['revisao', 'Revisão']] : [])];
  const count = el('span', { class: 'count', hidden: true });
  const artItem = el('label', { hidden: true });
  const more = el('details', { class: `more-menu ${tools.some(([t]) => t === tab) ? 'on' : ''}` },
    el('summary', {}, 'Mais', el('span', { html: chevron })),
    el('div', { class: 'menu-pop' },
      ...tools.map(([t, name]) => el('a', { href: `#/${slug}/${t}`, class: t === tab ? 'on' : null }, name, t === 'revisao' ? count : null)),
      artItem));
  tabsBox.replaceChildren(
    ...GAME_TABS.map(([t, name]) => el('a', { href: `#/${slug}/${t}`, class: t === tab ? 'on' : null, 'aria-current': t === tab ? 'page' : null }, name)),
    more);
  // Chave das artes importadas: só aparece se houver artes deste esporte na pasta de dados.
  document.getElementById('art-toggle')?.remove();
  api('/api/card-art').then((r) => {
    const n = r.counts?.[sport] ?? 0;
    if (!n) return;
    const box = el('input', { type: 'checkbox', id: 'art-toggle', checked: importedArtOn() ? true : null, onchange: () => { setImportedArt(box.checked); route(); } });
    artItem.title = `${n} artes de carta importadas da sua pasta (uso local).`;
    artItem.replaceChildren(box, `Usar minhas artes (${n})`);
    artItem.hidden = false;
    more.querySelector('.menu-pop').insertBefore(el('hr'), artItem);
  }).catch(() => {});
  api(`/api/admin/cards/reviews?sport=${sport}&limit=1000`).then((r) => { if (r.length) { count.textContent = r.length; count.hidden = false; } }).catch(() => {});
}

// ---------------------------------------------------------------- telas
async function cardsView(sport, params) {
  frame(sport, 'cartas');
  const [rars, cat, lgs] = await Promise.all([rarities(sport), attributes(sport), sport === 'football' ? leagues(sport) : []]);
  const state = Object.fromEntries(params);
  const opt = (v, t, cur) => el('option', { value: v, selected: String(cur ?? '') === String(v) ? true : null }, t);
  const f = {
    q: el('input', { type: 'search', placeholder: 'Nome do jogador', value: state.q ?? '' }),
    rarity: el('select', {}, opt('', 'Todas'), rars.map((r) => opt(r.id, r.name, state.rarity))),
    origin: el('select', {}, opt('', 'Todas'), Object.entries(ORIGIN_NAME).map(([k, v]) => opt(k, v, state.origin))),
    kind: el('select', {}, opt('', 'Todos'), Object.entries(KIND_NAME).map(([k, v]) => opt(k, v, state.kind))),
    position: el('select', {}, opt('', 'Todas'), cat.positions.map((p) => opt(p.code, `${p.code} — ${p.name}`, state.position))),
    league: sport === 'football' ? el('select', {}, opt('', 'Todas'), lgs.map((l) => opt(l.id, l.name, state.league))) : null,
    min: el('input', { type: 'number', min: 1, max: 99, value: state.min ?? '' }),
    max: el('input', { type: 'number', min: 1, max: 99, value: state.max ?? '' }),
    sort: el('select', {}, opt('overall', 'Overall', state.sort), opt('name', 'Nome', state.sort), opt('recent', 'Mais recentes', state.sort)),
    limit: el('select', {}, ['50', '100', '200'].map((n) => opt(n, `${n} por vez`, state.limit ?? '100'))),
  };
  const apply = (e) => {
    e?.preventDefault();
    const p = new URLSearchParams();
    for (const [k, inp] of Object.entries(f)) if (inp && inp.value) p.set(k, inp.value);
    location.hash = `#/${SLUG[sport]}/cartas?${p}`;
  };
  const form = el('form', { class: 'filters', onsubmit: apply },
    el('label', { class: 'f' }, 'Busca', f.q), el('label', { class: 'f' }, 'Raridade', f.rarity), el('label', { class: 'f' }, 'Origem', f.origin),
    el('label', { class: 'f' }, 'Tipo', f.kind), el('label', { class: 'f' }, 'Posição', f.position), f.league && el('label', { class: 'f' }, 'Liga', f.league),
    el('label', { class: 'f' }, 'OVR mín.', f.min), el('label', { class: 'f' }, 'OVR máx.', f.max), el('label', { class: 'f' }, 'Ordem', f.sort),
    el('label', { class: 'f' }, 'Mostrar', f.limit),
    el('button', { class: 'btn', type: 'submit' }, 'Filtrar'),
    el('button', { class: 'btn ghost', type: 'button', onclick: () => { location.hash = `#/${SLUG[sport]}/cartas`; } }, 'Limpar'));
  for (const s of [f.rarity, f.origin, f.kind, f.position, f.league, f.sort, f.limit]) s?.addEventListener('change', apply);
  const summary = el('div', { class: 'summary' });
  const grid = el('div', { class: 'card-grid', id: 'card-grid' });
  const more = el('div', { class: 'more' });
  $view.replaceChildren(form, summary, grid, more);
  cleanup.push(attachTilt(grid));

  const limit = Number(state.limit ?? 100);
  let offset = 0;
  const load = async () => {
    const q = new URLSearchParams({ ...state, limit: String(limit), offset: String(offset) });
    const data = await api(`/api/${sport}/cards?${q}`);
    if (offset === 0) {
      const byOrigin = {};
      for (const s of data.stats) byOrigin[s.origin] = (byOrigin[s.origin] ?? 0) + s.n;
      summary.replaceChildren(el('span', {}, `${data.total.toLocaleString('pt-BR')} cartas encontradas`),
        ...Object.entries(byOrigin).map(([o, n]) => el('span', {}, `${ORIGIN_NAME[o] ?? o}: ${n.toLocaleString('pt-BR')}`)));
      if (!data.total) grid.replaceChildren(el('div', { class: 'empty' }, 'Nenhuma carta com esses filtros.'));
    }
    const frag = document.createDocumentFragment();
    for (const c of data.cards) {
      const card = renderCard(c, profiles.for(c.rarity), { size: 180 });
      frag.append(el('a', { class: 'card-cell', href: `#/carta/${c.id}` }, card,
        el('span', { class: 'cap' }, `${c.player_name} · ${c.rarity?.name ?? ''}${c.version_label ? ` · ${c.version_label}` : ''}`)));
    }
    grid.append(frag);
    offset += data.cards.length;
    more.replaceChildren(offset < data.total ? el('button', { class: 'btn ghost', onclick: (e) => { e.target.disabled = true; load(); } }, `Carregar mais (${(data.total - offset).toLocaleString('pt-BR')} restantes)`) : '');
  };
  await load();
}

// ---------------------------------------------------------------- galeria de estilos
const CAT_NAME = { base: 'Base', legend: 'Lendas', performance: 'Desempenho e recompensas', event: 'Eventos e promoções', tier: 'Tiers (do menor ao maior)', serie: 'Séries e estilos especiais', custom: 'Criadas por você' };
const KIND_LABEL = { raridade: 'Raridade', lenda: 'Lenda', promocao: 'Promoção', tier: 'Tier', estilo: 'Estilo especial', serie: 'Série', criada: 'Criada por você' };
const STATUS_LABEL = { jogavel: 'Jogável', so_galeria: 'Só galeria' };
const FX_NAME = { rare: 'filetes raros', shards: 'estilhaços', burst: 'explosão', ornate: 'ornamentos', laurel: 'louros', inlay: 'incrustação', rays: 'raios de luz',
  crown: 'coroa', corners: 'cantoneiras', stars: 'estrelas', split: 'dividida', vintage: 'retrô', numbers: 'número', tech: 'tecnológica', ribbons: 'fitas',
  waves: 'ondas', flames: 'chamas', bolts: 'raios elétricos', wings: 'asas', globe: 'globo', roots: 'raízes', none: 'sem acabamento' };
async function styleCatalog(sport) { return (cache.styles ??= {})[sport] ??= await api(`/api/${sport}/styles`); }

function styleProfile(st) {
  return profiles.for({ id: st.profile, visual: st.rarity?.visual });
}
/** Cartas reais com foto (de preferência recortada) usadas para mostrar cada estilo. */
async function photoCards(sport) {
  return ((cache.photoCards ??= {})[sport] ??= await api(`/api/${sport}/cards?photo=1&limit=120`)
    .then((r) => [...r.cards].sort((a, b) => Number(!!b.image?.cutout_url) - Number(!!a.image?.cutout_url)))
    .catch(() => []));
}
function hashIdx(str, n) { let x = 0; for (const ch of str) x = (x * 33 + ch.codePointAt(0)) >>> 0; return n ? x % n : 0; }
/**
 * Amostra do estilo. Com cartas reais com foto disponíveis, usa uma delas SEM alterar seus dados
 * (overall, posição e atributos são os da carta real); só o visual é o do estilo, e a carta leva a
 * etiqueta "Amostra de estilo". Sem fotos baixadas, cai na amostra sem jogador.
 */
function sampleOf(sport, st, pool = []) {
  const sc = cache.showcase?.[st.id];
  if (sc) return { ...sc, styleSample: true, rarity: { ...(st.rarity ?? {}), id: st.rarity?.id ?? st.id, name: st.name } };
  if (pool.length) {
    // Prefere cartas cujo overall cabe na faixa do tier/raridade (nada é alterado na carta).
    const r = st.rarity ?? {};
    const ref0 = r.ovr_reference ?? null;
    const lo = r.ovr_min ?? (ref0 != null ? ref0 - 2 : 0), hi = r.ovr_max ?? (ref0 != null ? ref0 + 3 : 100), ref = ref0 ?? (lo + hi) / 2;
    const fit = pool.filter((c) => c.overall >= lo && c.overall <= hi);
    const near = fit.length ? fit : [...pool].sort((x, y) => Math.abs(x.overall - ref) - Math.abs(y.overall - ref)).slice(0, 6);
    const real = near[hashIdx(st.id, near.length)];
    return { ...real, styleSample: true, rarity: { ...(st.rarity ?? {}), id: st.rarity?.id ?? st.id, name: st.name } };
  }
  return specimenOf(sport, st);
}
function specimenOf(sport, st) {
  const r = st.rarity ?? {};
  const base = r.ovr_reference ?? (r.ovr_min > 1 ? r.ovr_min : r.ovr_max) ?? (sport === 'football' ? 88 : 92);
  const ovr = Math.min(99, base);
  const c = (v) => Math.max(20, Math.min(99, v));
  const attributes = sport === 'football'
    ? { pace: c(ovr + 3), shooting: c(ovr - 2), passing: c(ovr - 5), dribbling: c(ovr + 1), defending: c(ovr - 32), physical: c(ovr - 8) }
    : Object.fromEntries(BK_GROUPS.flatMap(([, , ks], i) => ks.map((k, j) => [k, c(ovr - 4 + ((i * 3 + j) % 7) - 3)])));
  return { specimen: true, sport, rarity: { ...r, id: r.id ?? st.id, name: st.name }, overall: ovr, position: sport === 'football' ? 'ATA' : 'SF', alt_positions: sport === 'football' ? [] : ['PF'], attributes };
}
function effectText(st, prof) {
  const parts = [prof.background];
  if (prof.deco) parts.push(FX_NAME[prof.deco] ?? prof.deco);
  if (prof.series?.motif) parts.push(`série: ${prof.series.motif}`);
  return parts.join(' · ');
}

/**
 * Jogador de amostra de cada estilo (`pro.showcase` no perfil): a carta real dele, a de overall mais
 * próximo do tier quando há várias versões. Os dados da carta não mudam; só o visual é o do estilo.
 */
async function showcaseCards(sport, styles) {
  if (sport !== 'basketball') return {};
  cache.showcase ??= {};
  const want = styles.map((st) => [st, styleProfile(st).pro?.showcase]).filter(([st, pid]) => pid && !(st.id in cache.showcase));
  const byPlayer = new Map();
  await Promise.all([...new Set(want.map(([, pid]) => pid))].map(async (pid) => {
    byPlayer.set(pid, (await api(`/api/${sport}/cards?player=${encodeURIComponent(pid)}&limit=10`).catch(() => ({ cards: [] }))).cards);
  }));
  for (const [st, pid] of want) {
    const ref = st.rarity?.ovr_reference ?? st.rarity?.ovr_max ?? 90;
    const list = byPlayer.get(pid) ?? [];
    cache.showcase[st.id] = [...list].sort((x, y) => Math.abs(x.overall - ref) - Math.abs(y.overall - ref))[0] ?? null;
  }
  return cache.showcase;
}

/**
 * Comparação do visual do basquete: cada estilo com a versão anterior ao lado da composição em camadas,
 * usando a carta real do jogador de amostra (dados sem alteração) e a foto de jogo revisada.
 */
async function pilotView(sport) {
  frame(sport, 'piloto');
  const cat = await styleCatalog(sport);
  const styles = cat.styles.filter((st) => styleProfile(st).pro);
  const shown = await showcaseCards(sport, styles);
  const intro = el('p', { class: 'muted' },
    `Composição em camadas aplicada aos ${styles.length} estilos do basquete. Cada carta usa a carta real do jogador de amostra e uma foto de jogo `,
    'escolhida e revisada (Commons, licença livre, fundo removido). À esquerda a versão anterior; à direita a nova, que agora é o padrão.');
  const list = el('div', { class: 'pilot' });
  let missing = 0;
  for (const st of styles) {
    const prof = styleProfile(st);
    const sp = prof.pro;
    const card = shown[st.id];
    if (!card) { list.append(el('section', { class: 'pilot-row' }, el('h2', {}, st.name), el('p', { class: 'muted' }, `Carta do jogador de amostra não encontrada (${sp.showcase}).`))); continue; }
    const sample = { ...card, styleSample: true, rarity: { ...(st.rarity ?? {}), id: st.rarity?.id ?? st.id, name: st.name } };
    const old = cat.styles.find((x) => x.id === st.id)?.options?.find((o) => o !== 'myteam-pro') ?? 'myteam';
    const before = renderCard(sample, prof, { size: 220, still: true, template: old });
    const after = renderCard(sample, prof, { size: 300, template: 'myteam-pro' });
    after.classList.add('live');
    const img = card.image ?? {};
    if (img.reviewed !== 1) missing++;
    const info = el('dl', { class: 'kv' },
      el('dt', {}, 'Jogador'), el('dd', {}, `${card.player?.name ?? ''} · overall ${card.overall} (carta real, sem alteração)`),
      el('dt', {}, 'Foto'), el('dd', {}, img.reviewed === 1
        ? [img.description_url ? el('a', { href: img.description_url, target: '_blank', rel: 'noopener' }, 'página no Commons') : '—', ` · ${img.author ?? ''} · ${img.license ?? ''} · fundo removido`]
        : 'sem foto de jogo revisada (a carta mostra "imagem indisponível")'),
      el('dt', {}, 'Enquadramento'), el('dd', {}, img.reviewed === 1 ? `${(img.framing ?? '—').replace('_', ' ')} (estimado pelo recorte)` : '—'),
      el('dt', {}, 'Desenho'), el('dd', {}, `arte ${sp.art.kind} · contorno ${sp.frame ?? 'chamfer'} · selo ${sp.badge ?? 'hex'} · placa ${sp.plateShape ?? 'chevron'}${sp.ornament ? ` · ${sp.ornament}` : ''}`));
    list.append(el('section', { class: 'pilot-row' }, el('h2', {}, `${st.name}${st.kind === 'serie' ? ' (série)' : ''}`),
      el('div', { class: 'pilot-cards' }, el('figure', {}, before, el('figcaption', { class: 'muted small' }, 'Anterior')),
        el('figure', {}, after, el('figcaption', { class: 'muted small' }, 'Nova'))), info));
  }
  if (missing) intro.append(` ${missing} estilo(s) ainda sem foto de jogo revisada.`);
  $view.replaceChildren(el('div', {}, intro, list));
  cleanup.push(attachTilt(list));
}

async function raritiesView(sport, params = new URLSearchParams()) {
  frame(sport, 'raridades');
  const cat = await styleCatalog(sport);
  const pool = await photoCards(sport);
  await showcaseCards(sport, cat.styles);
  const ed = Object.fromEntries(cat.editions.map((e) => [e.id, e]));
  const f = { cat: params.get('cat') ?? '', tier: params.get('tier') ?? '', serie: params.get('serie') ?? '', ed: params.get('ed') ?? '', tipo: params.get('tipo') ?? '' };
  const setF = (k, v) => { f[k] = v; const q = new URLSearchParams(Object.entries(f).filter(([, x]) => x)); history.replaceState(null, '', `#/${SLUG[sport]}/raridades${q.size ? `?${q}` : ''}`); draw(); };
  const opts = (list) => list.map(([v, t]) => el('option', { value: v }, t));
  const sel = (key, label, list) => {
    const s = el('select', { name: key, onchange: (e) => setF(key, e.target.value) }, el('option', { value: '' }, `${label}: todas`), ...opts(list));
    s.value = f[key];
    return el('label', {}, s);
  };
  const cats = [...new Set(cat.styles.map((s) => s.category))];
  const tiers = sport === 'basketball'
    ? [...new Map(cat.styles.filter((s) => s.tier != null).sort((a, b) => a.tier - b.tier).map((s) => [String(s.tier), s.rarity?.name ?? s.name])).entries()]
    : [...new Map(cat.styles.filter((s) => s.rarity).map((s) => [s.rarity.id, s.rarity.name])).entries()];
  const series = cat.styles.filter((s) => ['promocao', 'serie', 'estilo'].includes(s.kind)).map((s) => [s.id, s.name]);
  const filters = el('div', { class: 'filters' },
    sel('cat', 'Categoria', cats.map((c) => [c, CAT_NAME[c] ?? c])),
    sel('tier', sport === 'basketball' ? 'Tier' : 'Raridade', tiers),
    sel('serie', 'Série/promoção', series),
    sel('ed', 'Edição', cat.editions.map((e) => [e.id, e.game])),
    sel('tipo', 'Tipo', [...Object.entries(KIND_LABEL), ...Object.entries(STATUS_LABEL)]));
  const count = el('p', { class: 'muted' });
  const body = el('div');
  $view.replaceChildren(el('div', {}, el('p', { class: 'muted' },
    sport === 'football'
      ? 'Biblioteca de cartas do futebol: linguagem de carta de futebol colecionável, desenho próprio do Draft Rivals. Cada modelo indica o conceito de referência e a fonte.'
      : 'Biblioteca de cartas do basquete: tier (gema) separado de série e template. Desenho próprio do Draft Rivals; cada modelo indica a referência e a fonte.'),
  filters, count, body));

  function draw() {
    for (const c of cleanup.splice(0)) c();
    const list = cat.styles.filter((s) => (!f.cat || s.category === f.cat)
      && (!f.tier || (sport === 'basketball' ? String(s.tier) === f.tier : s.rarity?.id === f.tier))
      && (!f.serie || s.id === f.serie) && (!f.ed || s.editions.includes(f.ed))
      && (!f.tipo || s.kind === f.tipo || s.status === f.tipo));
    count.textContent = `${list.length} de ${cat.styles.length} modelos. ${pool.length ? 'As amostras usam cartas reais com foto livre (Commons), só com o visual do estilo trocado.' : 'As cartas são amostras do visual (sem jogador real).'} Clique para ampliar.`;
    const groups = cats.map((c) => [c, list.filter((s) => s.category === c)]).filter(([, l]) => l.length);
    body.replaceChildren(...groups.map(([c, l]) => {
      const grid = el('div', { class: 'card-grid', style: '--cw:170px' });
      for (const st of l) {
        const prof = styleProfile(st);
        const card = renderCard(sampleOf(sport, st, pool), prof, { size: 170 });
        const eds = st.editions.map((e) => ed[e]?.game.replace(/^EA SPORTS /, '') ?? e).join(', ');
        grid.append(el('button', { class: 'rarity-cell', 'data-rarity': st.id, 'data-style': st.id, onclick: () => showcase(sport, st, cat, draw) }, card,
          el('span', { class: 'cap small muted' }, el('b', {}, st.name),
            `${KIND_LABEL[st.kind] ?? st.kind}${st.reference?.concept ? ` · ref. ${st.reference.concept}` : ''}`,
            el('span', { class: 'cap-line' }, eds || 'edição não registrada'),
            el('span', { class: 'cap-line' }, `${effectText(st, prof)} · `, el('i', { class: `tag ${st.status}` }, STATUS_LABEL[st.status])))));
      }
      cleanup.push(attachTilt(grid));
      return el('section', { class: 'gallery-group' }, el('h2', {}, CAT_NAME[c] ?? c), grid);
    }));
  }
  draw();
}

function showcase(sport, st, cat, onClose = null) {
  const prof = styleProfile(st);
  const sample = sampleOf(sport, st, cache.photoCards?.[sport] ?? []);
  const ed = Object.fromEntries(cat.editions.map((e) => [e.id, e]));
  const tplName = Object.fromEntries(cat.templates.map((t) => [t.id, t.name]));
  const original = prof.template ?? st.template ?? st.options[0];
  const opened = savedTemplate(prof.id);
  let tpl = (st.options.includes(opened) && opened) || original;
  let still = false;
  let other = null;
  const stage = el('div', { class: 'stage' });
  const cards = el('div', { class: 'stage-cards' });
  const draw = () => {
    const main = renderCard(sample, prof, { size: 300, enter: !still, template: tpl, still });
    main.classList.add('live');
    const list = [main];
    if (other) {
      const op = styleProfile(other);
      const c2 = renderCard(sampleOf(sport, other, cache.photoCards?.[sport] ?? []), op, { size: 300, still });
      c2.classList.add('live');
      list.push(c2);
    }
    cards.replaceChildren(...list.map((c, i) => el('figure', {}, c, el('figcaption', { class: 'small muted' }, i ? other.name : `${st.name} · ${tplName[tpl] ?? tpl}`))));
    return main;
  };
  const close = () => { fx.stop(); ov.remove(); document.removeEventListener('keydown', onKey); if (savedTemplate(prof.id) !== opened) onClose?.(); };
  const reveal = () => {
    still = false; stillBtn.textContent = 'Ver estática';
    const card = draw();
    requestAnimationFrame(() => {
      const b = card.getBoundingClientRect();
      fx.burst(prof.particles, { x: b.left, y: b.top, w: b.width, h: b.height });
      fx.emit({ ...prof.particles, count: Math.round((prof.particles?.count ?? 0) / 3) }, { x: b.left, y: b.top, w: b.width, h: b.height });
    });
  };
  const onKey = (e) => { if (e.key === 'Escape') close(); if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); reveal(); } };
  const stillBtn = el('button', { class: 'btn ghost', onclick: () => { still = !still; stillBtn.textContent = still ? 'Ver animada' : 'Ver estática'; if (still) fx.stop(); draw(); } }, 'Ver estática');
  const optBtns = el('div', { class: 'row opts' }, ...st.options.map((t) => el('button', {
    class: `btn ghost${t === tpl ? ' on' : ''}`, 'data-tpl': t,
    onclick: (e) => { tpl = t; for (const b of optBtns.children) b.classList.toggle('on', b === e.currentTarget); draw(); drawDefault(); },
  }, tplName[t] ?? t)));
  // "Definir como padrão": as cartas desta raridade passam a usar o desenho escolhido em todo o jogo (neste aparelho)
  const defRow = el('div', { class: 'row tpl-default' });
  const tplCell = el('td', {});
  const drawDefault = () => {
    const saved = savedTemplate(prof.id);
    const cur = saved ?? original;
    tplCell.textContent = tplName[tpl] ?? tpl;
    defRow.replaceChildren(...[
      cur === tpl ? el('small', { class: 'muted' }, saved ? `Padrão escolhido por você: ${tplName[tpl] ?? tpl}` : 'Este é o desenho padrão.')
        : el('button', { class: 'btn ghost', title: 'As cartas desta raridade passam a usar este desenho na coleção, nos pacotes e nos times (neste aparelho)',
          onclick: () => { setSavedTemplate(prof.id, tpl === original ? null : tpl); drawDefault(); toast('Desenho padrão salvo.'); } }, 'Definir como padrão'),
      saved && saved !== original ? el('button', { class: 'btn ghost', onclick: () => { setSavedTemplate(prof.id, null); drawDefault(); } }, 'Voltar ao original') : null].filter(Boolean));
  };
  drawDefault();
  const cmp = el('select', { onchange: (e) => { other = cat.styles.find((x) => x.id === e.target.value) ?? null; draw(); } },
    el('option', { value: '' }, 'Comparar com…'), ...cat.styles.filter((x) => x.id !== st.id).map((x) => el('option', { value: x.id }, x.name)));
  const r = st.reference;
  const info = el('div', { class: 'info panel' },
    el('h2', {}, st.name),
    el('p', { class: 'muted' }, [SPORT_NAME[sport], CAT_NAME[st.category] ?? st.category, KIND_LABEL[st.kind] ?? st.kind, STATUS_LABEL[st.status]].join(' · ')),
    el('table', { class: 'kv small' },
      st.tier != null ? el('tr', {}, el('th', {}, 'Tier'), el('td', {}, `${st.tier}${st.rarity ? ` — ${st.rarity.name}` : ''}`)) : null,
      st.rarity_id ? el('tr', {}, el('th', {}, 'Raridade jogável'), el('td', {}, st.rarity?.name ?? st.rarity_id)) : el('tr', {}, el('th', {}, 'Raridade jogável'), el('td', {}, 'não (só galeria)')),
      el('tr', {}, el('th', {}, 'Edições'), el('td', {}, st.editions.map((e) => `${ed[e]?.game ?? e} (${ed[e]?.season ?? '?'})`).join(', ') || 'não registrada')),
      el('tr', {}, el('th', {}, 'Template'), tplCell),
      el('tr', {}, el('th', {}, 'Efeitos'), el('td', {}, `${effectText(st, prof)} · entrada ${prof.enterAnimation} · partículas ${prof.particles?.shape ?? '—'} · intensidade ${prof.intensity}/5`))),
    r ? el('div', { class: 'small' }, el('p', {}, el('b', {}, 'Referência: '), `${r.concept} (${r.game}). `, r.evidence),
      r.note ? el('p', { class: 'muted' }, r.note) : null,
      r.sources.length ? el('ul', { class: 'src' }, r.sources.map((s) => el('li', {}, s.url ? el('a', { href: s.url, target: '_blank', rel: 'noopener noreferrer' }, s.title) : s.title, ` — ${s.type}`))) : null,
      el('p', { class: 'muted' }, 'Desenho próprio do Draft Rivals: nenhuma arte, logotipo ou imagem da referência é usada.')) : el('p', { class: 'small muted' }, 'Raridade criada por você, sem referência externa.'),
    el('p', { class: 'small' }, el('b', {}, 'Opções de desenho')), optBtns, defRow,
    el('div', { class: 'row' }, el('button', { class: 'btn', onclick: reveal }, 'Testar revelação'), stillBtn, cmp),
    el('div', { class: 'row' },
      st.rarity_id ? el('a', { class: 'btn ghost', href: `#/${SLUG[sport]}/cartas?rarity=${encodeURIComponent(st.rarity_id)}`, onclick: close }, 'Ver cartas desta raridade') : null,
      el('button', { class: 'btn ghost', onclick: close }, 'Fechar')));
  stage.append(cards, info);
  const ov = el('div', { class: 'showcase', role: 'dialog', 'aria-label': `Vitrine ${st.name}`, onclick: (e) => { if (e.target === ov) close(); } }, stage);
  document.body.append(ov);
  document.addEventListener('keydown', onKey);
  cleanup.push(attachTilt(stage));
  reveal();
  cleanup.push(close);
}

/**
 * Escolha da arte importada (Etapa 6, parte 29): quando o jogador tem várias artes, mostra todas e
 * deixa escolher qual vale para esta carta. Só no computador que hospeda (vale para todos os perfis).
 */
function artPicker(c) {
  const box = el('div', { class: 'panel art-pick' }, el('h3', {}, `Escolher a arte (${c.art.options})`), el('p', { class: 'small muted' }, 'Carregando…'));
  const paint = (d) => {
    const cur = d.chosen_id ?? d.auto_id;
    const pick = async (artId) => {
      try { await api('/api/card-art/choose', { body: { card_id: c.id, art_id: artId } }); route(); } catch (e) { box.querySelector('.msg')?.remove(); box.append(el('p', { class: 'msg' }, e.message)); }
    };
    box.replaceChildren(...[el('h3', {}, `Escolher a arte (${d.arts.length})`),
      el('p', { class: 'small muted' }, d.chosen_id ? 'Escolhida por você. Vale para esta carta em todos os perfis deste computador.'
        : 'Escolha automática: a arte com o overall do nome do arquivo mais perto do overall da carta.'),
      el('div', { class: 'art-pick-grid' }, d.arts.map((a) => el('button', {
        class: `art-pick-item${a.id === cur ? ' on' : ''}`, disabled: !hostLocal || a.id === cur || null, 'aria-pressed': a.id === cur ? 'true' : 'false',
        title: a.original_name, onclick: () => pick(a.id),
      }, el('img', { src: a.url, alt: `Arte ${a.original_name}`, loading: 'lazy' }),
      el('small', {}, [a.ovr_hint, a.label ?? a.edition].filter(Boolean).join(' · ') || a.original_name)))),
      d.chosen_id && hostLocal ? el('button', { class: 'btn ghost', onclick: () => pick(null) }, 'Voltar à escolha automática') : null,
      hostLocal ? null : el('p', { class: 'small muted' }, 'Pela rede só dá para ver: a escolha é feita no computador onde o jogo está rodando.')].filter(Boolean));
  };
  api(`/api/card-art/choices?card=${encodeURIComponent(c.id)}`).then(paint, (e) => box.append(el('p', { class: 'msg' }, e.message)));
  return box;
}

// ---------------------------------------------------------------- comparador (Coleção 2.0, Fase 6)
/** Bandeja fixa com as cartas escolhidas para comparar (some na própria tela de comparação). */
function paintCompareTray() {
  document.querySelector('.cmp-tray')?.remove();
  const t = compareTray();
  if (!t.length || location.hash.startsWith('#/comparar')) return;
  document.body.append(el('aside', { class: 'cmp-tray', 'aria-label': 'Comparação' },
    el('span', {}, t.length === 2 ? `${t[0].name} × ${t[1].name}` : `${t[0].name}: escolha mais uma carta`),
    t.length === 2 ? el('a', { class: 'btn', href: '#/comparar' }, 'Comparar') : null,
    el('button', { class: 'btn ghost', 'aria-label': 'Limpar comparação', onclick: () => { clearCompare(); paintCompareTray(); } }, 'Limpar')));
}
window.addEventListener('kjh-compare', () => paintCompareTray());

async function compareView() {
  const t = compareTray();
  const cards = (await Promise.all(t.map((x) => api(`/api/cards/${encodeURIComponent(x.id)}`).catch(() => null)))).filter(Boolean);
  const sport = cards[0]?.sport ?? lastSport();
  frame(sport, 'colecao');
  if (cards.length < 2) {
    $view.replaceChildren(el('section', { class: 'cmp-page' }, el('h1', {}, 'Comparar cartas'),
      el('p', { class: 'muted' }, cards.length ? `${cards[0].player_name} está esperando outra carta. ` : 'Escolha duas cartas do mesmo esporte. ',
        'Na Coleção, selecione uma carta e toque em "Comparar"; na página de uma carta também tem o botão.'),
      el('a', { class: 'btn', href: `#/${SLUG[sport]}/colecao` }, 'Ir para a Coleção')));
    return;
  }
  const [a, b] = cards;
  const cat = await attributes(sport);
  const names = attrNames(cat);
  // linhas: no basquete os grupos 2K; no futebol, os atributos de linha ou de goleiro (os dois se misturar)
  const groups = sport === 'basketball'
    ? BK_GROUPS.map(([abbr, label, keys]) => [`${label} (${abbr})`, keys])
    : [a, b].every((x) => x.position === 'GOL') ? [['Goleiro', cat.attribute_sets.goalkeeper.map((x) => x.key)]]
    : [a, b].some((x) => x.position === 'GOL') ? [['Linha', cat.attribute_sets.outfield.map((x) => x.key)], ['Goleiro', cat.attribute_sets.goalkeeper.map((x) => x.key)]]
    : [['Atributos', cat.attribute_sets.outfield.map((x) => x.key)]];
  let wins = [0, 0];
  const cell = (v, o) => el('td', { class: v != null && o != null && v > o ? 'win' : null }, v ?? '—');
  const row = (label, va, vb) => {
    if (va != null && vb != null && va !== vb) wins[va > vb ? 0 : 1]++;
    const d = va != null && vb != null ? va - vb : null;
    return el('tr', {}, el('th', { scope: 'row' }, label), cell(va, vb), el('td', { class: 'cmp-diff' }, d ? (d > 0 ? `◀ +${d}` : `+${-d} ▶`) : d === 0 ? '=' : ''), cell(vb, va));
  };
  const body = [row('Overall', a.overall, b.overall)];
  wins = [0, 0]; // o overall não entra na contagem de atributos
  for (const [label, keys] of groups) {
    body.push(el('tr', { class: 'cmp-group' }, el('th', { colspan: 4, scope: 'rowgroup' }, label)));
    for (const k of keys) body.push(row(names[k] ?? k, a.attributes?.[k], b.attributes?.[k]));
  }
  const head = (x) => el('div', { class: 'cmp-card' }, renderCard(x, profiles.for(x.rarity), { size: 220, still: true }),
    el('h2', {}, x.player?.name ?? x.player_name), el('p', { class: 'muted small' }, [x.rarity?.name, x.position, x.team?.name].filter(Boolean).join(', ')),
    el('div', { class: 'row' }, el('a', { class: 'btn ghost', href: `#/carta/${x.id}` }, 'Ver carta'),
      el('button', { class: 'btn ghost', onclick: () => { removeFromCompare(x.id); route(); } }, 'Trocar')));
  $view.replaceChildren(el('section', { class: 'cmp-page' },
    el('h1', {}, 'Comparar cartas'),
    el('p', { class: 'muted' }, sport === 'football' && (a.position === 'GOL') !== (b.position === 'GOL')
      ? 'Goleiro e jogador de linha têm atributos diferentes: dá para comparar o overall e ver as notas de cada um.'
      : `${a.player_name} tem a maior nota em ${wins[0]} ${wins[0] === 1 ? 'atributo' : 'atributos'}; ${b.player_name}, em ${wins[1]}. A maior nota de cada linha fica destacada.`),
    el('div', { class: 'cmp-grid' }, head(a),
      el('table', { class: 'cmp-table' }, el('thead', {}, el('tr', {}, el('th', {}), el('th', { scope: 'col' }, a.player_name), el('th', {}), el('th', { scope: 'col' }, b.player_name))), el('tbody', {}, body)),
      head(b))));
}

async function cardDetailView(id) {
  const c = await api(`/api/cards/${encodeURIComponent(id)}`);
  const sport = c.sport;
  frame(sport, 'cartas');
  const [cat] = await Promise.all([attributes(sport)]);
  const names = attrNames(cat);
  const prof = profiles.for(c.rarity);
  const card = renderCard(c, prof, { size: 340, enter: true });
  card.classList.add('live');
  const stage = el('div', { class: 'stage' }, card,
    el('div', { class: 'row' }, el('button', { class: 'btn ghost', onclick: () => { card.classList.remove(`enter-${prof.enterAnimation}`); void card.offsetWidth; card.classList.add(`enter-${prof.enterAnimation}`); burst(); } }, 'Rever entrada'),
      el('a', { class: 'btn ghost', href: `#/${SLUG[sport]}/cartas` }, 'Voltar às cartas')),
    el('div', { class: 'row' },
      session.user ? await (async () => {
        const m = await loadMarks(api, sport);
        const b = el('button', { class: 'btn ghost', 'aria-pressed': String(m.wish.has(c.id)), onclick: async () => {
          try {
            const on = await toggleMark(api, sport, c.id, 'wish');
            b.setAttribute('aria-pressed', String(on)); b.textContent = on ? '♥ Na lista de desejos' : '♡ Quero esta carta';
            toast(on ? 'Na lista de desejos: a abertura de pacote avisa quando ela sair' : 'Saiu da lista de desejos');
          } catch (e) { toast(e.message); }
        } }, m.wish.has(c.id) ? '♥ Na lista de desejos' : '♡ Quero esta carta');
        return b;
      })() : null,
      el('button', { class: 'btn ghost', onclick: () => { const t = addToCompare(c); paintCompareTray(); toast(t.length === 2 ? `Comparando ${t[0].name} e ${t[1].name}` : 'Na comparação: escolha mais uma carta'); } }, 'Comparar')));
  cleanup.push(attachTilt(stage));
  const burst = () => { const b = card.getBoundingClientRect(); fx.burst(prof.particles, { x: b.left, y: b.top, w: b.width, h: b.height }); };

  const info = el('div', {});
  const o = c.origin_info ?? {};
  const artNote = c.art ? el('div', { class: 'panel' }, el('h3', {}, 'Arte importada (uso local)'),
    el('p', { class: 'small' }, `Origem informada por você: ${c.art.source_label}${c.art.edition ? ` · ${c.art.edition}` : ''}${c.art.label ? ` · ${c.art.label}` : ''}. Arquivo: ${c.art.original_name}.`),
    el('p', { class: 'small muted' }, 'A imagem não é dado oficial do Draft Rivals e não muda a carta: overall, atributos e raridade continuam os desta página'
      + (c.art.ovr_hint != null && c.art.ovr_hint !== c.overall ? ` (a imagem mostra ${c.art.ovr_hint}, a carta é ${c.overall}).` : '.')
      + (importedArtOn() ? '' : ' As artes importadas estão desligadas no topo da tela.'))) : null;
  info.append(el('h1', {}, c.player?.name ?? c.player_name),
    el('p', { class: 'muted' }, [c.rarity?.name, KIND_NAME[c.kind] ?? c.kind, c.version_label].filter(Boolean).join(' · ')),
    el('div', { class: 'panel origin-box', 'data-o': c.origin },
      el('b', {}, o.label ?? ORIGIN_NAME[c.origin]), o.note ? el('p', { class: 'small' }, o.note) : null,
      el('p', { class: 'small muted' }, [o.source && `Fonte: ${o.source}`, c.game_version && `Versão do jogo: ${c.game_version}`, c.source_updated_at && `Atualizado na fonte: ${c.source_updated_at}`, c.imported_at && `Importado em: ${c.imported_at.slice(0, 10)}`].filter(Boolean).join(' · ')),
      c.evidence?.url ? el('p', { class: 'small' }, 'Evidência: ', el('a', { href: c.evidence.url, target: '_blank', rel: 'noopener noreferrer' }, c.evidence.url)) : null,
      c.evidence?.note ? el('p', { class: 'small' }, `Nota: ${c.evidence.note}`) : null,
      !c.is_obtainable ? el('p', { class: 'small' }, c.superseded_by ? 'Versão substituída: fica na coleção de quem já tem, mas não sai mais em pacotes.' : 'Fora dos pacotes.') : null));
  if (artNote) info.append(artNote);
  if (c.art?.options > 1) info.append(artPicker(c));

  const facts = [c.position && `Posição: ${[c.position, ...(c.alt_positions ?? [])].join(' / ')}`, c.team && `Time: ${c.team.name}`, c.league && `Liga: ${c.league.name}`,
    c.nation && `Nação: ${c.nation.name}`, c.player?.birth_date && `Nascimento: ${c.player.birth_date}`, c.player?.height_cm && `Altura: ${c.player.height_cm} cm`,
    c.player?.weight_kg && `Peso: ${c.player.weight_kg} kg`].filter(Boolean);
  info.append(el('div', { class: 'panel' }, el('h3', {}, 'Jogador'), el('p', {}, facts.join(' · ') || 'Sem dados adicionais na fonte.')));

  const table = el('table', { class: 'attrs' });
  const row = (label, v) => table.append(el('tr', {}, el('td', {}, label), el('td', { style: 'width:40%' }, el('div', { class: 'bar' }, el('i', { style: `transform:scaleX(${(v ?? 0) / 99})` }))), el('td', {}, v ?? '—')));
  if (sport === 'basketball') {
    for (const [abbr, label, keys] of BK_GROUPS) {
      table.append(el('tr', { class: 'group' }, el('td', { colspan: 3 }, el('b', {}, `${label} (${abbr})`))));
      for (const k of keys) row(names[k] ?? k, c.attributes?.[k]);
    }
  } else {
    const set = c.position === 'GOL' ? cat.attribute_sets.goalkeeper : cat.attribute_sets.outfield;
    for (const a of set) row(a.name, c.attributes?.[a.key]);
  }
  const extra = Object.entries(c.extra_attributes ?? {}).filter(([k]) => k !== 'source_tier' && k !== 'source_player_id');
  info.append(el('div', { class: 'panel' }, el('h3', {}, 'Atributos'), !c.attributes_complete ? el('p', { class: 'small muted' }, 'Carta importada com atributos parciais: o que a fonte não trouxe aparece como —.') : null, table,
    extra.length ? el('details', {}, el('summary', {}, `Outros atributos da fonte (${extra.length})`), el('p', { class: 'small' }, extra.map(([k, v]) => `${k}: ${v}`).join(' · '))) : null,
    c.extra_attributes?.source_tier ? el('p', { class: 'small muted' }, `Tier na fonte: ${c.extra_attributes.source_tier} (sem correspondência documentada; a raridade veio do overall).`) : null));
  if (c.badges?.length) {
    info.append(el('div', { class: 'panel' }, el('h3', {}, `Badges (${c.badges.length})`),
      el('div', { class: 'badge-list' }, c.badges.map((b) => el('span', {}, `${b.name} — ${b.level_name ?? b.level}`)))));
  }
  if (c.image) {
    info.append(el('div', { class: 'panel' }, el('h3', {}, 'Crédito da foto'),
      el('p', { class: 'small' }, `Autor: ${c.image.author ?? 'desconhecido'} · Licença: `, c.image.license_url ? el('a', { href: c.image.license_url, target: '_blank', rel: 'noopener noreferrer' }, c.image.license) : c.image.license,
        c.image.description_url ? [' · ', el('a', { href: c.image.description_url, target: '_blank', rel: 'noopener noreferrer' }, 'Página no Wikimedia Commons')] : null)));
  } else info.append(el('p', { class: 'small muted' }, 'Sem foto com licença livre baixada para este jogador: a carta usa a silhueta.'));
  if (c.origin === 'project' && c.rating_inputs) {
    const ri = c.rating_inputs;
    info.append(el('details', { class: 'panel' }, el('summary', {}, 'Como esta carta foi estimada (modelo KJH)'),
      el('p', { class: 'small' }, Object.entries(ri).map(([k, v]) => `${k}: ${v}`).join(' · ')),
      el('p', { class: 'small muted' }, 'Fórmula em docs/RATING_MODEL.md. Não é rating oficial.')));
  }
  const versions = [...(c.previous_versions ?? []).map((v) => ['Anterior', v]), ...(c.derived_cards ?? []).map((v) => ['Derivada', v])];
  if (c.superseded_by) versions.unshift(['Versão atual', { id: c.superseded_by }]);
  if (versions.length) {
    info.append(el('div', { class: 'panel versions' }, el('h3', {}, 'Versões'),
      versions.map(([t, v]) => el('a', { href: `#/carta/${v.id}` }, `${t}: ${v.overall != null ? `${v.overall} · ` : ''}${v.version_label ?? v.id}${v.kind ? ` · ${KIND_NAME[v.kind] ?? v.kind}` : ''}`))));
  }
  const others = el('div', { class: 'mini-row' });
  info.append(el('div', { class: 'panel' }, el('h3', {}, 'Todas as cartas deste jogador'), others));
  $view.replaceChildren(el('div', { class: 'detail' }, stage, info));
  requestAnimationFrame(() => { burst(); });
  api(`/api/players/${encodeURIComponent(c.player_id)}`).then((p) => {
    for (const x of p.cards) others.append(el('a', { class: 'card-cell', href: `#/carta/${x.id}` }, renderCard(x, profiles.for(x.rarity), { size: 120 }), el('span', { class: 'cap' }, `${x.overall} · ${x.rarity?.name ?? ''}`)));
    cleanup.push(attachTilt(others));
  }).catch(() => {});
}

function playerPicker(sport, onPick) {
  const input = el('input', { type: 'search', placeholder: 'Buscar jogador pelo nome' });
  const list = el('div', { class: 'pick-list' });
  let timer;
  input.addEventListener('input', () => {
    clearTimeout(timer);
    timer = setTimeout(async () => {
      if (input.value.trim().length < 2) { list.replaceChildren(); return; }
      const r = await api(`/api/${sport}/players?q=${encodeURIComponent(input.value.trim())}&limit=8&active=all`);
      list.replaceChildren(...r.players.map((p) => el('button', { type: 'button', onclick: () => { onPick(p); list.replaceChildren(); input.value = p.display_name; } },
        `${p.display_name}${p.birth_date ? ` · ${p.birth_date}` : ''}${p.height_cm ? ` · ${p.height_cm} cm` : ''}${p.is_legend ? ' · lenda' : ''}${p.is_active ? '' : ' · inativo'}`)));
      if (!r.players.length) list.replaceChildren(el('span', { class: 'muted small' }, 'Nenhum jogador encontrado.'));
    }, 220);
  });
  return el('div', {}, input, list);
}

async function importView(sport) {
  frame(sport, 'importar');
  const [rars, cat] = await Promise.all([rarities(sport), attributes(sport)]);
  // ---- importação de arquivo
  const file = el('input', { type: 'file', accept: '.csv,.json,text/csv,application/json', required: true });
  const inp = (name, attrs = {}) => el('input', { name, ...attrs });
  const fields = {
    source_id: inp('source_id', { placeholder: 'user_minhas_cartas', required: true, pattern: 'user_[a-z0-9_]{2,60}' }),
    source_name: inp('source_name', { placeholder: 'Minhas cartas', required: true }),
    license: inp('license', { placeholder: 'Ex.: digitado por mim / termos da fonte', required: true }),
    url: inp('url', { type: 'url', placeholder: 'https://… (opcional)' }),
    kind: el('select', {}, el('option', { value: 'user' }, 'Digitado por mim'), el('option', { value: 'community' }, 'Base comunitária'), el('option', { value: 'official' }, 'Oficial (exige URL oficial)')),
    preset: el('select', {}, el('option', { value: 'generic' }, 'Genérico (CSV/JSON)'), el('option', { value: '2kcn' }, '2kcn (JSON)'), el('option', { value: '2kratings_csv' }, '2kratings / Kaggle (CSV)')),
    game_version: inp('game_version', { placeholder: 'Ex.: NBA 2K27' }),
    evidence_url: inp('evidence_url', { type: 'url', placeholder: 'URL da evidência' }),
    evidence_note: inp('evidence_note', { placeholder: 'Nota da evidência' }),
    columns: inp('columns', { placeholder: 'Nome Completo=name,OVR=overall' }),
    allow_partial: el('input', { type: 'checkbox' }),
  };
  const out1 = el('div');
  const submit1 = async (e) => {
    e.preventDefault();
    const f = file.files[0];
    if (!f) return;
    out1.replaceChildren(el('p', { class: 'muted' }, 'Importando…'));
    try {
      const content = await f.text();
      const r = await api('/api/admin/cards/import', { body: {
        sport, content, format: f.name.toLowerCase().endsWith('.json') ? 'json' : 'csv', preset: fields.preset.value,
        source: { id: fields.source_id.value.trim(), name: fields.source_name.value.trim(), license: fields.license.value.trim(), kind: fields.kind.value, url: fields.url.value || null },
        game_version: fields.game_version.value || null, allow_partial: fields.allow_partial.checked, columns: fields.columns.value || null,
        evidence: fields.evidence_url.value || fields.evidence_note.value ? { url: fields.evidence_url.value || null, note: fields.evidence_note.value || null } : null,
      } });
      const s = r.stats;
      out1.replaceChildren(el('div', { class: 'msg ok' }, `${s.rows} linhas: ${s.created} criadas, ${s.versioned} novas versões, ${s.unchanged} sem mudança, ${s.review} para revisão${s.downgraded ? `, ${s.downgraded} rebaixadas para "usuário" (sem evidência oficial)` : ''}.`),
        s.review ? el('a', { href: `#/${SLUG[sport]}/revisao` }, 'Abrir a fila de revisão') : null,
        el('details', {}, el('summary', {}, 'Detalhes'), el('div', { class: 'result' }, JSON.stringify(s, null, 2))));
      cache.rarities = {};
    } catch (err) { out1.replaceChildren(errorBox(err)); }
  };
  const form1 = el('form', { class: 'panel', onsubmit: submit1 },
    el('h2', {}, 'Importar cartas (CSV ou JSON)'),
    el('p', { class: 'small muted' }, 'Os valores do arquivo são gravados como vieram. "Oficial" só vale com URL de evidência de um domínio oficial; sem ela a carta fica como "digitada pelo usuário". Linhas que não podem ser ligadas com segurança a um jogador vão para a revisão.'),
    el('div', { class: 'form-grid' },
      el('label', { class: 'f' }, 'Arquivo', file), el('label', { class: 'f' }, 'Formato', fields.preset),
      el('label', { class: 'f' }, 'Id da fonte (user_…)', fields.source_id), el('label', { class: 'f' }, 'Nome da fonte', fields.source_name),
      el('label', { class: 'f' }, 'Licença / permissão', fields.license), el('label', { class: 'f' }, 'Classe', fields.kind),
      el('label', { class: 'f' }, 'Site da fonte', fields.url), el('label', { class: 'f' }, 'Versão do jogo', fields.game_version),
      el('label', { class: 'f' }, 'URL de evidência', fields.evidence_url), el('label', { class: 'f' }, 'Nota da evidência', fields.evidence_note),
      el('label', { class: 'f' }, 'Mapa de colunas (opcional)', fields.columns),
      el('label', { class: 'f' }, 'Gravar linhas válidas mesmo com erros', fields.allow_partial)),
    el('div', { class: 'row', style: 'margin-top:.8rem' }, el('button', { class: 'btn', type: 'submit' }, 'Importar')), out1);

  // ---- cadastro manual
  let picked = null;
  const pickedLabel = el('span', { class: 'muted small' }, 'Nenhum jogador escolhido');
  const m = {
    overall: el('input', { type: 'number', min: 1, max: 100, required: true }),
    position: el('select', {}, cat.positions.map((p) => el('option', { value: p.code }, `${p.code} — ${p.name}`))),
    rarity: el('select', {}, el('option', { value: '' }, 'Pelo overall'), rars.map((r) => el('option', { value: r.id }, r.name))),
    series: el('input', { placeholder: 'Série / promoção (opcional)' }),
    kind: el('select', {}, el('option', { value: 'user' }, 'Digitado por mim'), el('option', { value: 'community' }, 'Base comunitária'), el('option', { value: 'official' }, 'Oficial (exige URL oficial)')),
    game_version: el('input', { placeholder: 'Ex.: NBA 2K27' }),
    evidence_url: el('input', { type: 'url', placeholder: 'URL da evidência' }),
    evidence_note: el('input', { placeholder: 'Nota' }),
  };
  const attrSet = sport === 'football' ? null : cat.attribute_sets.all;
  const attrInputs = {};
  const attrGrid = el('div', { class: 'attr-grid' });
  const drawAttrs = () => {
    const set = attrSet ?? (m.position.value === 'GOL' ? cat.attribute_sets.goalkeeper : cat.attribute_sets.outfield);
    attrGrid.replaceChildren(...set.map((a) => el('label', { class: 'f' }, a.name, (attrInputs[a.key] = el('input', { type: 'number', min: 1, max: 100 })))));
  };
  m.position.addEventListener('change', () => { if (!attrSet) drawAttrs(); });
  drawAttrs();
  const out2 = el('div');
  const submit2 = async (e) => {
    e.preventDefault();
    if (!picked) { out2.replaceChildren(el('div', { class: 'msg err' }, 'Escolha o jogador.')); return; }
    const attrs = {};
    for (const [k, i] of Object.entries(attrInputs)) if (i.value) attrs[k] = Number(i.value);
    try {
      const r = await api('/api/admin/cards/manual', { body: {
        sport, player_id: picked.id, overall: Number(m.overall.value), position: m.position.value, rarity: m.rarity.value || null, series: m.series.value || null,
        kind: m.kind.value, game_version: m.game_version.value || null, attributes: attrs,
        evidence: m.evidence_url.value || m.evidence_note.value ? { url: m.evidence_url.value || null, note: m.evidence_note.value || null } : null,
      } });
      out2.replaceChildren(el('div', { class: 'msg ok' }, `Carta gravada como "${ORIGIN_NAME[r.card?.origin] ?? r.card?.origin}".${r.card?.evidence?.downgrade_reason ? ` ${r.card.evidence.downgrade_reason}` : ''} `,
        r.card ? el('a', { href: `#/carta/${r.card.id}` }, 'Ver carta') : null));
    } catch (err) { out2.replaceChildren(errorBox(err)); }
  };
  const form2 = el('form', { class: 'panel', onsubmit: submit2 },
    el('h2', {}, 'Cadastrar uma carta'),
    el('p', { class: 'small muted' }, 'Para quem quer digitar uma carta específica. Os atributos são opcionais; o que ficar em branco aparece como "—".'),
    el('label', { class: 'f' }, 'Jogador', playerPicker(sport, (p) => { picked = p; pickedLabel.textContent = `Escolhido: ${p.display_name} (${p.id})`; })), pickedLabel,
    el('div', { class: 'form-grid', style: 'margin-top:.6rem' },
      el('label', { class: 'f' }, 'Overall', m.overall), el('label', { class: 'f' }, 'Posição', m.position), el('label', { class: 'f' }, 'Raridade', m.rarity),
      el('label', { class: 'f' }, 'Série', m.series), el('label', { class: 'f' }, 'Classe', m.kind), el('label', { class: 'f' }, 'Versão do jogo', m.game_version),
      el('label', { class: 'f' }, 'URL de evidência', m.evidence_url), el('label', { class: 'f' }, 'Nota', m.evidence_note)),
    el('details', { style: 'margin-top:.6rem' }, el('summary', {}, 'Atributos (opcional)'), attrGrid),
    el('div', { class: 'row', style: 'margin-top:.8rem' }, el('button', { class: 'btn', type: 'submit' }, 'Cadastrar')), out2);

  // ---- gerar cartas do modelo
  const out3 = el('div');
  const gen = el('div', { class: 'panel' }, el('h2', {}, 'Cartas estimadas (modelo KJH)'),
    el('p', { class: 'small muted' }, 'Recalcula as cartas base da temporada atual. Mudança relevante cria uma nova versão; nada é sobrescrito.'),
    el('button', { class: 'btn ghost', onclick: async (e) => {
      e.target.disabled = true;
      out3.replaceChildren(el('p', { class: 'muted' }, 'Gerando…'));
      try { const r = await api('/api/admin/cards/generate', { body: { sport } }); const s = r.stats; out3.replaceChildren(el('div', { class: 'msg ok' }, `${s.created} novas, ${s.revised} novas versões, ${s.unchanged} sem mudança, ${s.retired} retiradas dos pacotes, ${s.skipped} sem posição na fonte.`)); }
      catch (err) { out3.replaceChildren(errorBox(err)); }
      e.target.disabled = false;
    } }, 'Gerar / atualizar agora'), out3);
  $view.replaceChildren(el('div', { class: 'grid2' }, form1, el('div', {}, form2, gen)));
}

async function reviewView(sport, params) {
  frame(sport, 'revisao');
  const status = params.get('status') ?? 'pending';
  const statusSel = el('select', { onchange: (e) => { location.hash = `#/${SLUG[sport]}/revisao?status=${e.target.value}`; } },
    [['pending', 'Pendentes'], ['linked', 'Ligadas'], ['ignored', 'Ignoradas']].map(([v, t]) => el('option', { value: v, selected: v === status ? true : null }, t)));
  const list = el('div');
  $view.replaceChildren(el('div', { class: 'filters' }, el('label', { class: 'f' }, 'Situação', statusSel),
    el('span', { class: 'muted small' }, 'Cartas importadas que não puderam ser ligadas com segurança a um jogador. Nenhuma carta é ligada só pelo nome.')), list);
  let items;
  try { items = await api(`/api/admin/cards/reviews?sport=${sport}&status=${status}&limit=200`); } catch (err) { list.replaceChildren(errorBox(err)); return; }
  if (!items.length) { list.replaceChildren(el('div', { class: 'empty' }, 'Nada aqui.')); return; }
  const act = async (id, body, box) => {
    try { await api(`/api/admin/cards/reviews/${id}`, { body }); toast(body.action === 'link' ? 'Carta ligada e criada.' : 'Ignorada.'); box.remove(); }
    catch (err) { box.append(errorBox(err)); }
  };
  for (const r of items) {
    const row = r.row ?? {};
    const box = el('div', { class: 'review' });
    box.append(el('b', {}, `${row.name ?? '(sem nome)'} · ${row.overall ?? '?'} · ${row.position ?? ''}`),
      el('div', { class: 'small muted' }, [REASON_NAME[r.reason] ?? r.reason, row.team && `time na fonte: ${row.team}`, row.birth_date && `nascimento: ${row.birth_date}`,
        row.physical?.height_cm && `altura: ${row.physical.height_cm} cm`, row.series && `série: ${row.series}`, `fonte: ${r.source_id}`].filter(Boolean).join(' · ')));
    if (status === 'pending') {
      if (r.candidates?.length) {
        box.append(el('div', { class: 'cands' }, el('span', { class: 'small' }, 'Candidatos:'),
          r.candidates.map((c) => el('div', { class: 'row' }, el('span', {}, `${c.name}${c.birth_date ? ` · ${c.birth_date}` : ''}${c.height_cm ? ` · ${c.height_cm} cm` : ''}${c.team ? ` · ${c.team}` : ''}`),
            el('button', { class: 'btn', onclick: () => act(r.id, { action: 'link', player_id: c.id }, box) }, 'Ligar a este')))));
      }
      box.append(el('details', {}, el('summary', {}, 'Procurar outro jogador'), playerPicker(sport, (p) => act(r.id, { action: 'link', player_id: p.id }, box))),
        el('div', { class: 'row', style: 'margin-top:.5rem' }, el('button', { class: 'btn danger', onclick: () => act(r.id, { action: 'ignore' }, box) }, 'Ignorar')));
    } else if (r.card_id) box.append(el('a', { href: `#/carta/${r.card_id}` }, 'Ver carta criada'));
    list.append(box);
  }
}

// ---------------------------------------------------------------- roteador
async function route() {
  for (const fn of cleanup.splice(0)) { try { fn(); } catch { /* já removido */ } }
  fx.stop();
  document.querySelectorAll('.showcase').forEach((n) => n.remove());
  // âncora dentro da tela (ex.: #/perfil#carteira): rola até ela depois de montar a tela
  const [route0, anchor] = location.hash.replace(/^#/, '').split('#');
  const [path, query = ''] = route0.split('?');
  const parts = path.split('/').filter(Boolean);
  const params = new URLSearchParams(query);
  try {
    const shell = { el, api, profiles, frame, view: $view, cleanup, session, toast, route, SLUG, SPORT_NAME };
    if (!parts.length) await homeView(shell);
    else if (parts[0] === 'perfil') { await profileView(shell); if (anchor) document.getElementById(anchor)?.scrollIntoView({ block: 'start' }); }
    else if (parts[0] === 'artes') await artsView(shell);
    else if (parts[0] === 'comparar') await compareView();
    else if (parts[0] === 'embalagens') await packArtView(shell);
    else if (parts[0] === 'carta' && parts[1]) await cardDetailView(decodeURIComponent(parts[1]));
    else if (SPORTS[parts[0]]) {
      const sport = SPORTS[parts[0]];
      const tab = parts[1] ?? 'cartas';
      const deps = { el, api, profiles, fx, frame, view: $view, cleanup, sport, session, toast, sub: parts.slice(2) };
      // "Só cartas com foto": esporte sem fotos suficientes fica fechado, com o caminho para resolver
      const closed = ['pacotes', 'colecao', 'draft', 'liga', 'time', 'fatal', 'desafios', 'amigos', 'cartas'].includes(tab)
        ? (await api('/api/card-art').catch(() => null))?.art_only?.[sport] : null;
      if (closed?.closed) {
        frame(sport, tab);
        $view.replaceChildren(el('section', { class: 'sport-closed' },
          el('h1', {}, `${SPORT_NAME[sport]}: faltam fotos`),
          el('p', {}, `O jogo usa só cartas com foto. Você tem foto de ${closed.players_with_art} jogador(es) do ${SPORT_NAME[sport].toLowerCase()}; ele abre com ${closed.min}.`),
          el('p', { class: 'muted' }, 'Baixe as cartas com a extensão (elas entram sozinhas) ou coloque as imagens na pasta do esporte. A tela Artes mostra o caminho exato e abre a pasta para você.'),
          el('div', { class: 'sport-closed-actions' },
            el('a', { class: 'btn', href: '#/artes' }, 'Ver onde colocar as fotos'),
            // num computador sem as fotos (ex.: para testar), libera todas as cartas; dá para voltar em Perfil > Artes
            el('button', { type: 'button', class: 'btn ghost', onclick: async (e) => {
              e.currentTarget.disabled = true;
              try { await api('/api/card-art/mode', { body: { mode: 'auto' } }); toast('Liberado: aparecem também as cartas sem foto. Para voltar, Artes > "Mostrar só cartas com foto".'); route(); }
              catch (err) { toast(err.message); e.currentTarget.disabled = false; }
            } }, 'Jogar com todas as cartas (sem foto)'))));
        document.body.dataset.ready = '1';
        return;
      }
      if (tab === 'pacotes') await packsView(deps);
      else if (tab === 'colecao') await collectionView(deps);
      else if (tab === 'draft') await draftView(deps);
      else if (tab === 'liga') await leagueView(deps);
      else if (tab === 'time') await squadView(deps);
      else if (tab === 'fatal') await fatalView(deps);
      else if (tab === 'desafios') await challengesView(deps);
      else if (tab === 'amigos') await multiView(deps);
      else if (tab === 'progresso') await progressView(deps);
      else if (tab === 'raridades') await raritiesView(sport, params);
      else if (tab === 'piloto') await pilotView(sport);
      else if ((tab === 'importar' || tab === 'revisao') && !hostLocal) { frame(sport, tab); $view.replaceChildren(el('section', { class: 'empty' }, el('h2', {}, 'Só no computador que hospeda'), el('p', { class: 'muted' }, 'Importar cartas e revisar dados mexe no banco do jogo, então só funciona no computador onde o Draft Rivals está rodando.'))); }
      else if (tab === 'importar') await importView(sport);
      else if (tab === 'revisao') await reviewView(sport, params);
      else await cardsView(sport, params);
    } else { location.hash = '#/'; return; }
    document.body.dataset.ready = '1';
  } catch (err) {
    $view.replaceChildren(errorBox(err), el('a', { href: '#/' }, 'Voltar ao início'));
  }
  paintCompareTray();
  // entrada de tela (200 ms, só opacidade) quando muda de tela; recarregar a mesma tela não pisca
  if (path !== lastPath) { lastPath = path; $view.classList.remove('enter'); void $view.offsetWidth; $view.classList.add('enter'); }
}
let lastPath = null;

(async () => {
  applyPrefs(); // som e movimento deste computador (Perfil → Som e imagem)
  startGamepad(); // controle: direcional, A, B, LB/RB (Fase 8)
  // clique da interface: só botões, abas e o menu (canal "interface", baixo e curto)
  document.addEventListener('click', (e) => { if (e.isTrusted && !e.target.closest?.('.ui-ask-back') && e.target.closest?.('button:not([disabled]), .btn, #mainnav a, .seg a, summary')) uiClick(); });
  profiles = await ProfileBook.load();
  await session.refresh();
  window.addEventListener('hashchange', () => { document.body.dataset.ready = '0'; route(); });
  route();
})();
