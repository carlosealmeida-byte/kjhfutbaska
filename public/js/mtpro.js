// Piloto da nova carta de basquete ("MyTEAM pro"), desenho próprio do KJH.
//
// Composição em camadas (de trás para frente):
//   1. arte de fundo da série (SVG gerado em art.js)
//   2. elementos gráficos da série (SVG: feixes, lascas, blocos...) — já na arte
//   3. luz ambiente na cor da série
//   4. moldura vetorial (SVG) — FICA ATRÁS do jogador no alto, para ele "sair" da moldura
//   5. jogador recortado (foto real, escolhida e revisada), com luz de contorno e tratamento da série
//   6. placa inferior (por cima do jogador), selo do overall, posição, nome, time e marca da série
//
// O enquadramento segue a foto: corpo inteiro fica inteiro acima da placa; meio corpo sangra por
// baixo da placa. Sem foto revisada, a carta mostra "imagem indisponível" (nada é inventado).

const NS = 'http://www.w3.org/2000/svg';
const VW = 160, VH = 224; // 1 unidade = 0,1em (a carta tem 16em × 22,4em)

function h(tag, cls, text) {
  const el = document.createElement(tag);
  if (cls) el.className = cls;
  if (text != null) el.textContent = text;
  return el;
}
const uid = (() => { let n = 0; return () => `p${(++n).toString(36)}`; })();

/** Contorno da carta: chanfrado (padrão) ou em degraus (pixel). */
function outline(kind, inset = 0) {
  const i = inset, c = 9 - inset * 0.4;
  if (kind === 'stepped') {
    const s = 4;
    return `M${i + 2 * s} ${i}H${VW - i - 2 * s}V${i + s}H${VW - i - s}V${i + 2 * s}H${VW - i}V${VH - i - 2 * s}H${VW - i - s}V${VH - i - s}H${VW - i - 2 * s}V${VH - i}`
      + `H${i + 2 * s}V${VH - i - s}H${i + s}V${VH - i - 2 * s}H${i}V${i + 2 * s}H${i + s}V${i + s}H${i + 2 * s}Z`;
  }
  return `M${i + c} ${i}H${VW - i - c}L${VW - i} ${i + c}V${VH - i - c}L${VW - i - c} ${VH - i}H${i + c}L${i} ${VH - i - c}V${i + c}Z`;
}

function hexPath(cx, cy, r) {
  return Array.from({ length: 6 }, (_, k) => { const a = Math.PI / 6 + k * Math.PI / 3; return `${k ? 'L' : 'M'}${(cx + Math.cos(a) * r).toFixed(2)} ${(cy + Math.sin(a) * r).toFixed(2)}`; }).join('') + 'Z';
}

/**
 * Moldura vetorial em duas camadas:
 *  - back: brilho, contorno, filete interno, cantoneiras e ornamento (atrás do jogador);
 *  - front: placa, selo hexagonal, caixa de posição, selo do time e o contorno da metade de baixo
 *    (na frente do jogador). Assim o jogador "sai" da moldura no alto e fica preso por baixo.
 */
export function frameSvg(spec) {
  const id = uid();
  const stops = (spec.frameColors ?? ['#ffffff', '#999999']).map((col, i, a) => `<stop offset="${(i / Math.max(1, a.length - 1)).toFixed(2)}" stop-color="${col}"/>`).join('');
  const kind = spec.frame ?? 'chamfer';
  const grad = `<linearGradient id="g${id}" x1="0" y1="0" x2="1" y2="1">${stops}</linearGradient>`;
  const corner = (x, y, sx, sy) => `<path d="M${x} ${y + sy * 16}V${y}H${x + sx * 16}"/><path d="M${x + sx * 3} ${y + sy * 3}l${sx * 3} ${sy * 3}"/>`;
  const pt = 172;
  const plateEdge = `M0 ${pt + 8}L${VW * 0.34} ${pt + 8}L${VW * 0.38} ${pt}H${VW * 0.62}L${VW * 0.66} ${pt + 8}H${VW}`;
  const ornament = spec.ornament === 'goat'
    ? `<path d="M${VW / 2 - 22} 3.6H${VW / 2 + 22}M${VW / 2 - 12} 6.6H${VW / 2 + 12}" stroke="url(#g${id})" stroke-width=".8"/><path d="M${VW / 2 - 7} 0L${VW / 2} 6L${VW / 2 + 7} 0Z" fill="url(#g${id})"/>`
    : '';
  const back = `<svg class="pro-frame back" xmlns="${NS}" viewBox="0 0 ${VW} ${VH}" preserveAspectRatio="none" aria-hidden="true">`
    + `<defs>${grad}<filter id="f${id}" x="-10%" y="-10%" width="120%" height="120%"><feGaussianBlur stdDeviation="1.8"/></filter></defs>`
    + `<path d="${outline(kind, 1.2)}" fill="none" stroke="url(#g${id})" stroke-width="3.4" filter="url(#f${id})" opacity=".85"/>`
    + `<path d="${outline(kind, 1.2)}" fill="none" stroke="url(#g${id})" stroke-width="1.7"/>`
    + `<path d="${outline(kind, 5)}" fill="none" stroke="url(#g${id})" stroke-width=".45" opacity=".75"/>`
    + `<g fill="none" stroke="url(#g${id})" stroke-width="1.1" stroke-linecap="square">${corner(7, 7, 1, 1)}${corner(VW - 7, 7, -1, 1)}</g>${ornament}</svg>`;
  const id2 = uid();
  const front = `<svg class="pro-frame front" xmlns="${NS}" viewBox="0 0 ${VW} ${VH}" preserveAspectRatio="none" aria-hidden="true">`
    + `<defs>${grad.replace(`g${id}`, `g${id2}`)}`
    + `<linearGradient id="p${id2}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${spec.plate ?? '#0b0b12'}" stop-opacity=".8"/><stop offset=".35" stop-color="${spec.plate ?? '#0b0b12'}" stop-opacity=".97"/><stop offset="1" stop-color="#000"/></linearGradient>`
    + `<linearGradient id="m${id2}" x1="0" y1="0" x2="0" y2="1"><stop offset=".42" stop-color="#000"/><stop offset=".55" stop-color="#fff"/></linearGradient><mask id="k${id2}"><rect width="${VW}" height="${VH}" fill="url(#m${id2})"/></mask></defs>`
    + `<path d="${plateEdge}V${VH}H0Z" fill="url(#p${id2})"/>`
    + `<path d="${plateEdge}" fill="none" stroke="url(#g${id2})" stroke-width="1.1"/>`
    + `<g mask="url(#k${id2})" fill="none" stroke="url(#g${id2})"><path d="${outline(kind, 1.2)}" stroke-width="1.7"/><path d="${outline(kind, 5)}" stroke-width=".45" opacity=".75"/>`
    + `<g stroke-width="1.1" stroke-linecap="square">${corner(7, VH - 7, 1, -1)}${corner(VW - 7, VH - 7, -1, -1)}</g></g>`
    + `<path d="${hexPath(21, 22, 15.5)}" fill="#07070c" fill-opacity=".75" stroke="url(#g${id2})" stroke-width="1.6"/>`
    + `<path d="${hexPath(21, 22, 12.6)}" fill="none" stroke="url(#g${id2})" stroke-width=".4" opacity=".7"/>`
    + `<rect x="9" y="${VH - 33}" width="19" height="21" rx="1.5" fill="#07070c" fill-opacity=".85" stroke="url(#g${id2})" stroke-width=".8"/>`
    + `<circle cx="${VW - 19}" cy="${VH - 22.5}" r="10" fill="#07070c" fill-opacity=".85" stroke="url(#g${id2})" stroke-width=".8"/></svg>`;
  return { back, front };
}

/**
 * Monta a face da carta do piloto.
 * @param face elemento .k-face
 * @param card carta (server/cards/view.js)
 * @param spec especificação do estilo (config/pilot-basketball.json)
 */
export function buildPro(face, card, { playerName, ovrText, spec, splitName, seasonLabel }) {
  const [first, last] = splitName(playerName);
  const framing = card.image?.framing ?? 'meio_corpo';
  const ok = !!card.image?.cutout_url && card.image?.reviewed === 1;

  const frame = frameSvg(spec);
  face.insertAdjacentHTML('beforeend', frame.back);
  const photo = h('div', 'pro-photo');
  photo.dataset.framing = ok ? framing : 'none';
  if (ok) {
    const img = new Image();
    img.decoding = 'async';
    img.alt = '';
    img.src = card.image.cutout_url;
    photo.style.setProperty('--pimg', `url("${card.image.cutout_url}")`);
    photo.append(img);
  } else {
    const na = h('div', 'pro-na');
    na.append(h('b', null, 'Imagem indisponível'), h('span', null, 'sem foto de jogo revisada'));
    photo.append(na);
  }
  const fx = h('div', 'pro-fx');
  const ovr = h('div', 'pro-ovr', ovrText);
  const pos = h('div', 'pro-pos');
  for (const p of [card.position, ...(card.alt_positions ?? [])].filter(Boolean).slice(0, 2)) pos.append(h('span', null, p));
  const mark = h('div', 'pro-mark');
  mark.append(h('b', null, spec.mark ?? ''), h('span', null, seasonLabel(card.season_id)));
  const name = h('div', 'pro-name');
  name.append(h('span', 'pro-first', first), h('span', `pro-last${last.length > 10 ? ' long' : ''}`, last));
  const team = h('div', 'pro-team', card.team?.abbr ?? card.nation?.iso3 ?? '');
  if (card.team?.name) team.title = card.team.name;
  face.append(fx, photo);
  face.insertAdjacentHTML('beforeend', frame.front);
  face.append(ovr, pos, mark, name, team);
}
