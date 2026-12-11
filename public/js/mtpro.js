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

/** Contorno da carta: chanfrado (padrão), em degraus (pixel), arredondado (retrô), art déco ou com entalhes. */
function outline(kind, inset = 0) {
  const i = inset, c = 9 - inset * 0.4;
  if (kind === 'stepped') {
    const s = 4;
    return `M${i + 2 * s} ${i}H${VW - i - 2 * s}V${i + s}H${VW - i - s}V${i + 2 * s}H${VW - i}V${VH - i - 2 * s}H${VW - i - s}V${VH - i - s}H${VW - i - 2 * s}V${VH - i}`
      + `H${i + 2 * s}V${VH - i - s}H${i + s}V${VH - i - 2 * s}H${i}V${i + 2 * s}H${i + s}V${i + s}H${i + 2 * s}Z`;
  }
  if (kind === 'round') {
    const r = 10 - inset * 0.5;
    return `M${i + r} ${i}H${VW - i - r}A${r} ${r} 0 0 1 ${VW - i} ${i + r}V${VH - i - r}A${r} ${r} 0 0 1 ${VW - i - r} ${VH - i}H${i + r}A${r} ${r} 0 0 1 ${i} ${VH - i - r}V${i + r}A${r} ${r} 0 0 1 ${i + r} ${i}Z`;
  }
  if (kind === 'deco') {
    const a = 6 - inset * 0.3, b = 12 - inset * 0.6;
    return `M${i + b} ${i}H${VW - i - b}V${i + a}H${VW - i - a}V${i + b}H${VW - i}V${VH - i - b}H${VW - i - a}V${VH - i - a}H${VW - i - b}V${VH - i}`
      + `H${i + b}V${VH - i - a}H${i + a}V${VH - i - b}H${i}V${i + b}H${i + a}V${i + a}H${i + b}Z`;
  }
  if (kind === 'notch') {
    const n = 5, m = VH * 0.42;
    return `M${i + c} ${i}H${VW - i - c}L${VW - i} ${i + c}V${m - n}L${VW - i - n} ${m}L${VW - i} ${m + n}V${VH - i - c}L${VW - i - c} ${VH - i}H${i + c}L${i} ${VH - i - c}`
      + `V${m + n}L${i + n} ${m}L${i} ${m - n}V${i + c}Z`;
  }
  return `M${i + c} ${i}H${VW - i - c}L${VW - i} ${i + c}V${VH - i - c}L${VW - i - c} ${VH - i}H${i + c}L${i} ${VH - i - c}V${i + c}Z`;
}

/** Selo do overall: hexágono (padrão), escudo, círculo ou losango, centrado em (cx, cy). */
function badgePath(shape, cx, cy, r) {
  if (shape === 'circle') return `M${cx - r} ${cy}A${r} ${r} 0 1 0 ${cx + r} ${cy}A${r} ${r} 0 1 0 ${cx - r} ${cy}Z`;
  if (shape === 'diamond') return `M${cx} ${cy - r * 1.12}L${cx + r} ${cy}L${cx} ${cy + r * 1.12}L${cx - r} ${cy}Z`;
  if (shape === 'shield') return `M${cx - r} ${cy - r * 0.95}H${cx + r}V${cy + r * 0.1}Q${cx + r} ${cy + r * 0.75} ${cx} ${cy + r * 1.15}Q${cx - r} ${cy + r * 0.75} ${cx - r} ${cy + r * 0.1}Z`;
  return hexPath(cx, cy, r);
}

/** Borda de cima da placa do nome. */
function plateEdgeOf(shape, pt) {
  if (shape === 'flat') return `M0 ${pt + 4}H${VW}`;
  if (shape === 'arc') return `M0 ${pt + 10}Q${VW / 2} ${pt - 8} ${VW} ${pt + 10}`;
  if (shape === 'wing') return `M0 ${pt}L${VW * 0.5} ${pt + 9}L${VW} ${pt}`;
  return `M0 ${pt + 8}L${VW * 0.34} ${pt + 8}L${VW * 0.38} ${pt}H${VW * 0.62}L${VW * 0.66} ${pt + 8}H${VW}`;
}

/** Ornamento no alto da moldura. */
function ornamentOf(kind, g) {
  const cx = VW / 2;
  switch (kind) {
    case 'goat': return `<path d="M${cx - 22} 3.6H${cx + 22}M${cx - 12} 6.6H${cx + 12}" stroke="${g}" stroke-width=".8"/><path d="M${cx - 7} 0L${cx} 6L${cx + 7} 0Z" fill="${g}"/>`;
    case 'gem': return `<path d="M${cx - 6} 2.5L${cx} 9L${cx + 6} 2.5L${cx + 3} 0H${cx - 3}Z" fill="${g}"/><path d="M${cx - 30} 3H${cx - 10}M${cx + 10} 3H${cx + 30}" stroke="${g}" stroke-width=".7"/>`;
    case 'laurel': {
      let l = '';
      for (let k = 0; k < 5; k++) { const x = 9 + k * 5.5, y = 3 + k * 1.2; l += `<ellipse cx="${cx - x}" cy="${y}" rx="2.6" ry="1.1" transform="rotate(${-20 - k * 6} ${cx - x} ${y})"/><ellipse cx="${cx + x}" cy="${y}" rx="2.6" ry="1.1" transform="rotate(${20 + k * 6} ${cx + x} ${y})"/>`; }
      return `<g fill="${g}">${l}<circle cx="${cx}" cy="3.5" r="2.2"/></g>`;
    }
    case 'rune': return `<g fill="none" stroke="${g}" stroke-width=".7"><circle cx="${cx}" cy="5" r="4.5"/><path d="M${cx} 1.5V8.5M${cx - 3} 3.5L${cx + 3} 6.5M${cx - 18} 4H${cx - 7}M${cx + 7} 4H${cx + 18}"/></g>`;
    case 'deco': return `<g fill="none" stroke="${g}" stroke-width=".7">${[3, 6, 9].map((r) => `<path d="M${cx - r} 0A${r} ${r} 0 0 0 ${cx + r} 0"/>`).join('')}<path d="M${cx - 34} 2.5H${cx - 12}M${cx + 12} 2.5H${cx + 34}"/></g>`;
    case 'star': return `<path d="M${cx} 0.5L${cx + 1.8} 4.2L${cx + 5.6} 4.6L${cx + 2.7} 7.1L${cx + 3.6} 10.8L${cx} 8.8L${cx - 3.6} 10.8L${cx - 2.7} 7.1L${cx - 5.6} 4.6L${cx - 1.8} 4.2Z" fill="${g}"/>`;
    default: return '';
  }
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
const frameCache = new Map();
const toUrl = (svg) => `url("data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}")`;

/** Moldura como imagens (data URL) com cache por especificação: a grade de 200 cartas reaproveita as mesmas. */
export function frameUrls(spec) {
  const key = JSON.stringify([spec.frame, spec.frameColors, spec.plate, spec.plateShape, spec.badge, spec.ornament]);
  if (!frameCache.has(key)) { const f = frameSvg(spec); frameCache.set(key, { back: toUrl(f.back), front: toUrl(f.front) }); }
  return frameCache.get(key);
}

export function frameSvg(spec) {
  const id = uid();
  const stops = (spec.frameColors ?? ['#ffffff', '#999999']).map((col, i, a) => `<stop offset="${(i / Math.max(1, a.length - 1)).toFixed(2)}" stop-color="${col}"/>`).join('');
  const kind = spec.frame ?? 'chamfer';
  const grad = `<linearGradient id="g${id}" x1="0" y1="0" x2="1" y2="1">${stops}</linearGradient>`;
  const corner = (x, y, sx, sy) => `<path d="M${x} ${y + sy * 16}V${y}H${x + sx * 16}"/><path d="M${x + sx * 3} ${y + sy * 3}l${sx * 3} ${sy * 3}"/>`;
  const pt = 172;
  const plateEdge = plateEdgeOf(spec.plateShape, pt);
  const ornament = ornamentOf(spec.ornament, `url(#g${id})`);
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
    + `<path d="${badgePath(spec.badge, 21, 22, 15.5)}" fill="#07070c" fill-opacity=".75" stroke="url(#g${id2})" stroke-width="1.6"/>`
    + `<path d="${badgePath(spec.badge, 21, 22, 12.6)}" fill="none" stroke="url(#g${id2})" stroke-width=".4" opacity=".7"/>`
    + `<rect x="9" y="${VH - 33}" width="19" height="21" rx="1.5" fill="#07070c" fill-opacity=".85" stroke="url(#g${id2})" stroke-width=".8"/>`
    + `<circle cx="${VW - 19}" cy="${VH - 22.5}" r="10" fill="#07070c" fill-opacity=".85" stroke="url(#g${id2})" stroke-width=".8"/></svg>`;
  return { back, front };
}

/**
 * Monta a face da carta do piloto.
 * @param face elemento .k-face
 * @param card carta (server/cards/view.js)
 * @param spec especificação do estilo (campo `pro` do perfil em config/reveal-profiles.json)
 */
export function buildPro(face, card, { playerName, ovrText, spec, splitName, seasonLabel }) {
  const [first, last] = splitName(playerName);
  const framing = card.image?.framing ?? 'meio_corpo';
  const ok = !!card.image?.cutout_url && card.image?.reviewed === 1;

  const frame = frameUrls(spec);
  const layer = (cls, url) => { const d = h('div', `pro-frame ${cls}`); d.setAttribute('aria-hidden', 'true'); d.style.backgroundImage = url; return d; };
  // Tratamento da foto pelo estilo (luz de contorno, brilho, camada de cor) — ver css/myteam.css.
  const ph = spec.photo ?? {};
  if (ph.rim) face.style.setProperty('--rim', ph.rim);
  if (ph.glow) face.style.setProperty('--glow', ph.glow);
  if (ph.filter) face.style.setProperty('--pf', ph.filter);
  if (ph.tint) face.style.setProperty('--tint', ph.tint);
  if (ph.blend) face.style.setProperty('--blend', ph.blend);
  face.append(layer('back', frame.back));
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
  face.append(layer('front', frame.front));
  face.append(ovr, pos, mark, name, team);
}
