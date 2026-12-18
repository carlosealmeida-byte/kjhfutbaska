// Embalagens (Prompt Master, Entrega 1): demonstração dos 6 modelos e lista de arquivos de arte.
// A arte vem de arquivos seus, na pasta local minhas-cartas/embalagens (fora do git): o jogo não
// gera essas artes. Sem o arquivo, a vaga mostra o nome esperado — nada de arte provisória
// apresentada como definitiva.
import { packEl } from './packfx.js';

const SPORT_NAME = { football: 'Futebol', basketball: 'Basquete' };

export async function packArtView({ el, api, frame, view, toast }) {
  frame(null, 'perfil');
  const d = await api('/api/pack-art');
  const byId = (sp) => new Map(d[sp].map((p) => [p.id, p]));
  const expected = (p) => p.names.map((n) => `${n}.webp`).join(' ou ');
  const tilt = (e) => {
    const pk = e.currentTarget.querySelector('.pk-pack.has-art');
    if (!pk) return;
    const r = pk.getBoundingClientRect();
    const x = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), y = Math.min(1, Math.max(0, (e.clientY - r.top) / r.height));
    pk.style.setProperty('--ry', `${((x - 0.5) * 6).toFixed(2)}deg`); pk.style.setProperty('--rx', `${((0.5 - y) * 6).toFixed(2)}deg`);
    pk.style.setProperty('--mx', `${Math.round(x * 100)}%`); pk.style.setProperty('--my', `${Math.round(y * 100)}%`);
  };
  const slot = (sp, p) => el('figure', { class: `pa-slot pk-hover${p.art_url ? ' ok' : ' missing'}`, tabindex: '0', onpointermove: tilt },
    p.art_url ? packEl(el, { ...p, cards: 0 }, sp, 'big')
      : el('div', { class: 'pa-empty' }, el('b', {}, 'Falta a arte'), el('span', {}, expected(p))),
    el('figcaption', {}, el('b', {}, p.name), el('small', { class: 'muted' }, p.art_url ? p.file : SPORT_NAME[sp])));
  const openBtn = (which, label) => (d.folders ? el('button', { class: 'btn ghost', onclick: async () => {
    try { const r = await api('/api/card-art/open-folder', { method: 'POST', body: { which } }); toast(`Pasta aberta: ${r.opened}`); } catch (e) { toast(e.message); }
  } }, label) : null);
  const table = (sp) => el('table', { class: 'pa-table' },
    el('thead', {}, el('tr', {}, el('th', { scope: 'col' }, 'Pacote'), el('th', { scope: 'col' }, 'Arquivo'))),
    el('tbody', {}, d[sp].map((p) => el('tr', { class: p.file ? 'ok' : null }, el('th', { scope: 'row' }, p.name),
      el('td', {}, p.file ? el('span', {}, '✓ ', p.file) : el('span', { class: 'muted' }, expected(p)))))));
  const found = ['football', 'basketball'].reduce((t, sp) => t + d[sp].filter((p) => p.file).length, 0);
  const total = d.football.length + d.basketball.length;
  view.replaceChildren(el('section', { class: 'pf-page pa-page' },
    el('a', { class: 'muted small', href: '#/artes' }, '‹ Artes de carta'),
    el('header', { class: 'pa-head' }, el('h1', {}, 'Embalagens'),
      el('p', { class: 'muted' }, `A arte de cada pacote vem de um arquivo seu. ${found} de ${total} pacotes já têm arte; os outros usam a embalagem desenhada do jogo.`)),
    el('section', { class: 'pf-settings' }, el('h3', {}, 'Demonstração'),
      el('p', { class: 'muted small' }, d.demo._note),
      el('div', { class: 'pa-demo' }, ['basketball', 'football'].flatMap((sp) => d.demo[sp].map((id) => byId(sp).get(id)).filter(Boolean).map((p) => slot(sp, p))))),
    el('section', { class: 'pf-settings' }, el('h3', {}, 'Como preparar os arquivos'),
      el('ul', { class: 'pa-spec' },
        el('li', {}, `Formato: ${d.spec.formats.join(' ou ')}, fundo ${d.spec.background}.`),
        el('li', {}, `Tamanho: ${d.spec.size}, proporção ${d.spec.ratio}.`),
        el('li', {}, d.spec.rules),
        el('li', {}, d.series_rule)),
      d.folders ? el('p', { class: 'small' }, 'Pastas: ', el('code', {}, d.folders.football), ' e ', el('code', {}, d.folders.basketball)) : el('p', { class: 'muted small' }, 'As pastas ficam no computador que hospeda o jogo.'),
      el('div', { class: 'row' }, openBtn('embalagens-futebol', 'Abrir pasta do futebol'), openBtn('embalagens-basquete', 'Abrir pasta do basquete'),
        el('button', { class: 'btn ghost', onclick: () => packArtView({ el, api, frame, view, toast }) }, 'Procurar de novo'))),
    el('div', { class: 'pa-tables' },
      el('section', { class: 'pf-settings' }, el('h3', {}, 'Futebol'), table('football')),
      el('section', { class: 'pf-settings' }, el('h3', {}, 'Basquete'), table('basketball')))));
}
