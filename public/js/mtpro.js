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

/** Escudo de cristal: coroa no alto, ponta embaixo. Pontos em unidades do viewBox, recuados `i`. */
export function shieldPts(i = 0) {
  const cx = VW / 2, c = 9;
  return [[i, i + c + 8], [i + c, i + 8], [cx - 18, i + 8], [cx - 10, i + 3.5], [cx - 5, i + 6], [cx, i], [cx + 5, i + 6], [cx + 10, i + 3.5], [cx + 18, i + 8],
    [VW - i - c, i + 8], [VW - i, i + c + 8], [VW - i, VH - 21], [cx, VH - i], [i, VH - 21]];
}
const ptsPath = (pts) => `M${pts.map(([x, y]) => `${x.toFixed(2)} ${y.toFixed(2)}`).join('L')}Z`;
/** Ponto na fração t (0–1) do perímetro de um polígono. */
function along(pts, t) {
  const segs = pts.map((p, k) => [p, pts[(k + 1) % pts.length]]);
  const lens = segs.map(([a, b]) => Math.hypot(b[0] - a[0], b[1] - a[1]));
  let d = (((t % 1) + 1) % 1) * lens.reduce((x, y) => x + y, 0);
  for (let k = 0; k < segs.length; k++) {
    if (d <= lens[k]) { const [a, b] = segs[k], u = d / lens[k]; return [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u]; }
    d -= lens[k];
  }
  return pts[0];
}
/**
 * Faixa de cristal lapidado (moldura "crystal"): triângulos entre o contorno externo e o interno,
 * cada um numa cor da moldura e num brilho diferente, mais um estilhaço de vidro na diagonal
 * e brilhos de lapidação. Desenho gerado por semente: o mesmo estilo sempre igual.
 */
function crystalBand(id, colors, seedKey) {
  const r = seeded(`crystal:${seedKey}`);
  const outer = shieldPts(0.6), inner = shieldPts(7.5);
  const n = 64;
  let tris = '';
  const pick = () => colors[Math.floor(r() * colors.length)];
  for (let k = 0; k < n; k++) {
    const t0 = k / n, t1 = (k + 1) / n, jt = (r() - 0.5) * 0.4 / n;
    const o0 = along(outer, t0), o1 = along(outer, t1), i0 = along(inner, t0 + jt), i1 = along(inner, t1 + jt);
    const m = along(r() < 0.5 ? outer : inner, (t0 + t1) / 2);
    tris += `<path d="M${o0.map((v) => v.toFixed(2)).join(' ')}L${o1.map((v) => v.toFixed(2)).join(' ')}L${i0.map((v) => v.toFixed(2)).join(' ')}Z" fill="${pick()}" opacity="${(0.45 + r() * 0.55).toFixed(2)}"/>`
      + `<path d="M${i0.map((v) => v.toFixed(2)).join(' ')}L${i1.map((v) => v.toFixed(2)).join(' ')}L${o1.map((v) => v.toFixed(2)).join(' ')}Z" fill="${pick()}" opacity="${(0.3 + r() * 0.5).toFixed(2)}"/>`;
    if (r() < 0.18) tris += `<path d="M${o1.map((v) => v.toFixed(2)).join(' ')}L${m.map((v) => v.toFixed(2)).join(' ')}" stroke="#fff" stroke-width=".35" opacity=".8"/>`;
  }
  // estilhaço de vidro atravessando o canto de cima à direita
  const sx = VW * (0.66 + r() * 0.08);
  const shard = `<path d="M${sx} 8L${VW - 0.6} 8V${VH * 0.42}L${VW - 7} ${VH * 0.47}Z" fill="url(#gl${id})" opacity=".55"/>`
    + `<path d="M${sx + 9} 5L${VW - 0.6} ${VH * 0.3}" stroke="#fff" stroke-width=".4" opacity=".6"/>`;
  let glints = '';
  for (let k = 0; k < 5; k++) {
    const [x, y] = along(outer, r());
    const L = 2.5 + r() * 3;
    glints += `<path d="M${(x - L).toFixed(1)} ${y.toFixed(1)}H${(x + L).toFixed(1)}M${x.toFixed(1)} ${(y - L).toFixed(1)}V${(y + L).toFixed(1)}" stroke="#fff" stroke-width=".5" stroke-linecap="round"/>`;
  }
  const band = `${ptsPath(outer)}${ptsPath(inner)}`;
  return {
    defs: `<clipPath id="cb${id}"><path d="${band}" clip-rule="evenodd"/></clipPath>`
      + `<linearGradient id="gl${id}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".0"/><stop offset=".5" stop-color="#fff" stop-opacity=".55"/><stop offset="1" stop-color="${colors[0]}" stop-opacity=".2"/></linearGradient>`,
    body: `<g clip-path="url(#cb${id})"><path d="${band}" fill="${colors[colors.length - 1]}" fill-rule="evenodd"/>${tris}</g>`
      + `<path d="${ptsPath(outer)}" fill="none" stroke="url(#g${id})" stroke-width="1.1"/><path d="${ptsPath(inner)}" fill="none" stroke="url(#g${id})" stroke-width=".7"/>`,
    extra: `${shard}<g opacity=".9">${glints}</g>`,
  };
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
  if (kind === 'crystal') return crystalFrame(spec, id, grad, pt, plateEdge, ornament);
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

/** Moldura de cristal: a faixa lapidada fica atrás do jogador no alto e na frente dele embaixo. */
function crystalFrame(spec, id, grad, pt, plateEdge, ornament) {
  const colors = spec.frameColors ?? ['#ffffff', '#999999'];
  const key = JSON.stringify([colors, spec.mark]);
  const b1 = crystalBand(id, colors, key);
  const back = `<svg class="pro-frame back" xmlns="${NS}" viewBox="0 0 ${VW} ${VH}" preserveAspectRatio="none" aria-hidden="true">`
    + `<defs>${grad}${b1.defs}<filter id="f${id}" x="-10%" y="-10%" width="120%" height="120%"><feGaussianBlur stdDeviation="2.4"/></filter></defs>`
    + `<path d="${ptsPath(shieldPts(4))}" fill="none" stroke="${colors[Math.min(2, colors.length - 1)]}" stroke-width="7" filter="url(#f${id})" opacity=".7"/>`
    + b1.body + b1.extra + ornament + '</svg>';
  const id2 = uid();
  const b2 = crystalBand(id2, colors, key); // mesma semente: desenho idêntico ao de trás
  const plate = spec.plate ?? '#0b0b12';
  const front = `<svg class="pro-frame front" xmlns="${NS}" viewBox="0 0 ${VW} ${VH}" preserveAspectRatio="none" aria-hidden="true">`
    + `<defs>${grad.replace(`g${id}`, `g${id2}`)}${b2.defs}`
    + `<linearGradient id="p${id2}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${plate}" stop-opacity=".82"/><stop offset=".35" stop-color="${plate}" stop-opacity=".97"/><stop offset="1" stop-color="#000"/></linearGradient>`
    + `<linearGradient id="m${id2}" x1="0" y1="0" x2="0" y2="1"><stop offset=".5" stop-color="#000"/><stop offset=".62" stop-color="#fff"/></linearGradient><mask id="k${id2}"><rect width="${VW}" height="${VH}" fill="url(#m${id2})"/></mask></defs>`
    + `<path d="${plateEdge}V${VH}H0Z" fill="url(#p${id2})"/>`
    + `<path d="${plateEdge}" fill="none" stroke="url(#g${id2})" stroke-width="1.1"/>`
    + `<g mask="url(#k${id2})">${b2.body}</g>`
    + `<path d="${badgePath(spec.badge, 21, 24, 15)}" fill="#07070c" fill-opacity=".8" stroke="url(#g${id2})" stroke-width="1.6"/>`
    + `<path d="${badgePath(spec.badge, 21, 24, 12.2)}" fill="none" stroke="url(#g${id2})" stroke-width=".4" opacity=".7"/>`
    + `<rect x="12" y="${VH - 38}" width="19" height="21" rx="1.5" fill="#07070c" fill-opacity=".85" stroke="url(#g${id2})" stroke-width=".8"/>`
    + `<circle cx="${VW - 22}" cy="${VH - 27.5}" r="10" fill="#07070c" fill-opacity=".85" stroke="url(#g${id2})" stroke-width=".8"/></svg>`;
  return { back, front };
}

/**
 * Monta a face da carta do piloto.
 * @param face elemento .k-face
 * @param card carta (server/cards/view.js)
 * @param spec especificação do estilo (campo `pro` do perfil em config/reveal-profiles.json)
 */
/**
 * Matéria viva: camada animada entre a arte e o jogador, escolhida pelo material.
 * Só transform/opacity (barato para a GPU); parada com prefers-reduced-motion e em cartas .still.
 * As posições vêm de um gerador com semente (mesma carta, mesmo desenho).
 */
function seeded(str) {
  let a = 2166136261;
  for (const ch of String(str)) a = Math.imul(a ^ ch.codePointAt(0), 16777619) >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = Math.imul(a ^ (a >>> 15), a | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const LIVE = {
  magma(fx, card) {
    const r = seeded(card.id ?? 'magma');
    fx.append(h('i', 'lv-sky'), h('i', 'lv-crater'), h('i', 'lv-jet'), h('i', 'lv-pool'));
    for (let i = 0; i < 16; i++) {
      const e = h('i', 'lv-ember');
      // metade sai da cratera (erupção), metade sobe do lago de lava
      const fromCrater = i % 2 === 0;
      e.style.cssText = `--x:${fromCrater ? 44 + r() * 12 : 6 + r() * 88}%;--y:${fromCrater ? 38 : 70 + r() * 22}%;`
        + `--dx:${((r() - 0.5) * (fromCrater ? 90 : 30)).toFixed(0)}px;--rise:${(fromCrater ? -70 - r() * 60 : -90 - r() * 120).toFixed(0)}px;`
        + `--s:${(0.6 + r() * 0.9).toFixed(2)};--t:${(2.2 + r() * 2.6).toFixed(2)}s;--d:${(-r() * 5).toFixed(2)}s`;
      fx.append(e);
    }
  },
  // brilhos de lapidação que acendem e somem em pontos diferentes da gema
  glint(fx, card) { scatter(fx, card, 'lv-glint', 7, (r) => `--x:${8 + r() * 84}%;--y:${6 + r() * 66}%;--s:${(0.6 + r() * 0.8).toFixed(2)};--t:${(2.4 + r() * 2.4).toFixed(2)}s;--d:${(-r() * 4).toFixed(2)}s`); },
  // estrelas que piscam em ritmos diferentes + nuvem de gás girando devagar
  stars(fx, card) { fx.append(h('i', 'lv-swirl')); scatter(fx, card, 'lv-star', 18, (r) => `--x:${r() * 100}%;--y:${r() * 78}%;--s:${(0.4 + r() * 0.9).toFixed(2)};--t:${(1.6 + r() * 2.8).toFixed(2)}s;--d:${(-r() * 4).toFixed(2)}s`); },
  // bolhas de nácar subindo e balançando
  bubbles(fx, card) { scatter(fx, card, 'lv-bubble', 12, (r) => `--x:${4 + r() * 92}%;--y:${78 + r() * 18}%;--dx:${((r() - 0.5) * 24).toFixed(0)}px;--rise:${(-160 - r() * 160).toFixed(0)}px;--s:${(0.5 + r() * 1.1).toFixed(2)};--t:${(4 + r() * 4).toFixed(2)}s;--d:${(-r() * 8).toFixed(2)}s`); },
  // descargas de energia: clarões curtos e um anel que pulsa
  surge(fx) { fx.append(h('i', 'lv-ring'), h('i', 'lv-flash')); },
  // faixa de luz que corre pela superfície (ouro, armadura)
  shimmer(fx) { fx.append(h('i', 'lv-sweep')); },
  // espiral do vazio girando
  void(fx) { fx.append(h('i', 'lv-vortex')); },
};
function scatter(fx, card, cls, n, style) {
  const r = seeded(`${card.id ?? cls}:${cls}`);
  for (let i = 0; i < n; i++) { const e = h('i', cls); e.style.cssText = style(r); fx.append(e); }
}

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
    na.append(h('b', null, 'Foto indisponível'), h('span', null, 'sem foto de jogo revisada'));
    photo.append(na);
  }
  const fx = h('div', 'pro-fx');
  fx.setAttribute('aria-hidden', 'true');
  if (LIVE[spec.live]) { face.dataset.live = spec.live; LIVE[spec.live](fx, card); }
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
