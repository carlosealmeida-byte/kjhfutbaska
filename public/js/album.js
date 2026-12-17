// Álbum (Coleção 2.0, Fase 6, parte 2): as coleções de time, nação, liga e raridade como páginas
// de álbum. Cada jogador é uma vaga numerada (número fixo: overall, depois nome). Vaga preenchida
// mostra a melhor carta que você descobriu; vaga vazia mostra o jogador que falta e o coração da
// lista de desejos. O prêmio e as etapas são os mesmos das coleções do Progresso (mesma rota de resgate).
import { renderCard } from './card.js';
import { toggleMark, loadMarks } from './marks.js';

const fmt = (n) => Number(n ?? 0).toLocaleString('pt-BR');
const PER_PAGE = 40;
const KINDS = (sport) => [['team', sport === 'basketball' ? 'Times' : 'Clubes'], ['nation', 'Nações'], ...(sport === 'basketball' ? [] : [['league', 'Ligas']]), ['rarity', 'Raridades']];

/**
 * Monta o álbum dentro de `mount`. deps = { el, api, profiles, sport, toast, session, cleanup }.
 * Setas ← → trocam de página (fora de campos de texto).
 */
export async function renderAlbum({ el, api, profiles, sport, toast, session, cleanup }, mount) {
  const st = { kind: 'team', q: '', list: [], idx: 0, offset: 0 };
  const tabs = el('div', { class: 'al-kinds', role: 'tablist', 'aria-label': 'Tipo de álbum' });
  const search = el('input', { type: 'search', placeholder: 'Buscar página', 'aria-label': 'Buscar página do álbum' });
  const index = el('nav', { class: 'al-index', 'aria-label': 'Páginas do álbum' });
  const page = el('section', { class: 'al-page', 'aria-live': 'polite' });
  mount.replaceChildren(el('div', { class: 'al' }, el('div', { class: 'al-bar' }, tabs, search), el('div', { class: 'al-body' }, index, page)));
  let marks = await loadMarks(api, sport);

  const paintTabs = () => tabs.replaceChildren(...KINDS(sport).map(([k, label]) => el('button', {
    type: 'button', role: 'tab', class: `al-kind${st.kind === k ? ' on' : ''}`, 'aria-selected': String(st.kind === k),
    onclick: () => { st.kind = k; st.idx = 0; st.offset = 0; loadList(); } }, label)));

  async function loadList() {
    paintTabs();
    const d = await api(`/api/${sport}/sets?kind=${st.kind}&limit=300&q=${encodeURIComponent(st.q)}`);
    st.list = d.sets;
    st.idx = Math.min(st.idx, Math.max(0, st.list.length - 1));
    index.replaceChildren(
      el('p', { class: 'al-index-head' }, `${fmt(d.completed)} de ${fmt(d.total)} completas`),
      st.list.length ? el('ol', {}, st.list.map((s, i) => el('li', {}, el('button', {
        type: 'button', class: `al-tab ${s.status}${i === st.idx ? ' on' : ''}`, 'aria-current': i === st.idx ? 'page' : null,
        onclick: () => { st.idx = i; st.offset = 0; loadPage(); } },
      el('span', {}, s.name), el('small', {}, `${s.got}/${s.total}`), el('i', { style: `--p:${Math.round((100 * s.got) / Math.max(1, s.total))}%` })))))
        : el('p', { class: 'muted' }, 'Nenhuma página com esse nome.'));
    await loadPage();
  }

  async function loadPage() {
    for (const b of index.querySelectorAll('.al-tab')) b.classList.toggle('on', b === index.querySelectorAll('.al-tab')[st.idx]);
    const s = st.list[st.idx];
    if (!s) { page.replaceChildren(); return; }
    const d = await api(`/api/${sport}/sets/${encodeURIComponent(s.team_id)}?views=1&offset=${st.offset}&limit=${PER_PAGE}`);
    const pct = Math.round((100 * d.got) / Math.max(1, d.total));
    const go = (di) => { const n = st.idx + di; if (n < 0 || n >= st.list.length) return; st.idx = n; st.offset = 0; loadPage(); };
    const more = d.players_total > PER_PAGE;
    const claim = d.status === 'claimable' ? el('button', { class: 'btn', onclick: async () => {
      try {
        const r = await api(`/api/${sport}/sets/${encodeURIComponent(s.team_id)}/claim`, { method: 'POST', body: {} });
        toast(r.stage ? `${r.name}: etapa de ${r.stage}% (+${fmt(r.coins)} RC)` : `${r.name} completa: +${fmt(r.coins)} RC`);
        await session.refresh(); await loadList();
      } catch (e) { toast(e.message); }
    } }, d.complete ? 'Resgatar prêmio' : 'Resgatar etapa') : null;
    const reward = d.status === 'claimed' ? 'Prêmio resgatado' : `Prêmio: ${fmt(d.reward)} RC${d.stages?.length ? ` em ${d.stages.length + 1} etapas` : ''}`;

    const slot = (p) => {
      const num = el('span', { class: 'al-num' }, String(p.number).padStart(2, '0'));
      if (p.got && p.card) {
        return el('a', { class: 'al-slot got', href: `#/carta/${p.card_id}`, title: `${p.number}. ${p.name}` },
          num, renderCard(p.card, profiles.for(p.card.rarity), { size: 128, still: true }), el('span', { class: 'al-cap' }, p.name));
      }
      const wished = p.card_id && marks.wish.has(p.card_id);
      const heart = p.card_id ? el('button', { type: 'button', class: `al-wish${wished ? ' on' : ''}`, 'aria-pressed': String(!!wished),
        'aria-label': `Lista de desejos: ${p.name}`, title: wished ? 'Tirar da lista de desejos' : 'Pôr na lista de desejos',
        onclick: async () => {
          try { const on = await toggleMark(api, sport, p.card_id, 'wish'); heart.classList.toggle('on', on); heart.setAttribute('aria-pressed', String(on)); toast(on ? `${p.name} na lista de desejos` : `${p.name} saiu da lista de desejos`); }
          catch (e) { toast(e.message); }
        } }, '♥') : null;
      return el('div', { class: 'al-slot empty' },
        el('a', { class: 'al-hole', href: p.card_id ? `#/carta/${p.card_id}` : null, title: `${p.number}. ${p.name}: falta` },
          num, el('i', { class: 'al-sil', 'aria-hidden': 'true' }), el('b', {}, p.overall), el('span', {}, p.name)), heart);
    };

    page.replaceChildren(
      el('header', { class: 'al-head' },
        el('div', {}, el('small', { class: 'muted' }, `Página ${st.idx + 1} de ${st.list.length}`), el('h2', {}, d.name),
          el('p', { class: 'muted' }, `${fmt(d.got)} de ${fmt(d.total)} jogadores (${pct}%). ${reward}.`)),
        el('div', { class: 'al-head-act' }, claim,
          el('button', { class: 'btn ghost', disabled: st.idx === 0 ? true : null, 'aria-label': 'Página anterior', onclick: () => go(-1) }, '‹'),
          el('button', { class: 'btn ghost', disabled: st.idx >= st.list.length - 1 ? true : null, 'aria-label': 'Próxima página', onclick: () => go(1) }, '›'))),
      el('div', { class: 'al-meter', role: 'progressbar', 'aria-valuemin': '0', 'aria-valuemax': String(d.total), 'aria-valuenow': String(d.got), 'aria-label': 'Jogadores descobertos' },
        el('i', { style: `--p:${pct}%` })),
      el('div', { class: 'al-grid' }, d.players.map(slot)),
      more ? el('div', { class: 'al-more' },
        el('button', { class: 'btn ghost', disabled: st.offset === 0 ? true : null, onclick: () => { st.offset = Math.max(0, st.offset - PER_PAGE); loadPage(); } }, 'Vagas anteriores'),
        el('span', { class: 'muted' }, `Vagas ${fmt(st.offset + 1)}–${fmt(Math.min(d.players_total, st.offset + PER_PAGE))} de ${fmt(d.players_total)}`),
        el('button', { class: 'btn ghost', disabled: st.offset + PER_PAGE >= d.players_total ? true : null, onclick: () => { st.offset += PER_PAGE; loadPage(); } }, 'Próximas vagas')) : null);
  }

  let t = null;
  search.oninput = () => { clearTimeout(t); t = setTimeout(() => { st.q = search.value.trim(); st.idx = 0; st.offset = 0; loadList(); }, 250); };
  const onKey = (e) => {
    if (!mount.isConnected || e.target.closest?.('input, select, textarea') || e.altKey || e.ctrlKey || e.metaKey) return;
    if (e.key === 'ArrowRight' && st.idx < st.list.length - 1) { st.idx++; st.offset = 0; loadPage(); }
    if (e.key === 'ArrowLeft' && st.idx > 0) { st.idx--; st.offset = 0; loadPage(); }
  };
  document.addEventListener('keydown', onKey);
  cleanup?.push(() => document.removeEventListener('keydown', onKey));
  await loadList();
  return () => document.removeEventListener('keydown', onKey);
}
