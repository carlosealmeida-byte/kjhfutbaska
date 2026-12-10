// Arte de fundo das cartas de basquete, gerada aqui mesmo em SVG (nenhuma imagem de terceiros).
//
// Cada tier tem uma "matéria" própria, como no gênero MyTEAM: gema facetada, metal escovado,
// nebulosa, matéria escura iridescente, lava, pérola, cerâmica com fios de ouro...
// O desenho é determinístico (mesma semente → mesmo fundo) e é gerado UMA vez por
// combinação; as 200 cartas da grade reaproveitam o mesmo URL.

const W = 320, H = 448;
const cache = new Map();

function rng(seedStr) {
  let a = 0;
  for (const ch of String(seedStr)) a = (a * 31 + ch.codePointAt(0)) >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const hex = (c) => { const n = parseInt(c.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
const toHex = (r, g, b) => `#${[r, g, b].map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('')}`;
function mix(a, b, t) { const x = hex(a), y = hex(b); return toHex(x[0] + (y[0] - x[0]) * t, x[1] + (y[1] - x[1]) * t, x[2] + (y[2] - x[2]) * t); }
function ramp(cols, t) {
  t = Math.max(0, Math.min(0.9999, t));
  const i = Math.floor(t * (cols.length - 1));
  return mix(cols[i], cols[i + 1], t * (cols.length - 1) - i);
}
const f1 = (n) => n.toFixed(1);
const rgb01 = (color) => hex(color).map((v) => (v / 255).toFixed(3));
/** Filtro de ruído colorido: a cor vem de `color`; o alfa sai do canal vermelho do ruído (`alpha` = linha da matriz). */
const noise = (id, freq, oct, seed, alpha, color = '#ffffff', type = 'fractalNoise') => {
  const [r, g, b] = rgb01(color);
  return `<filter id="${id}" x="0" y="0" width="100%" height="100%"><feTurbulence type="${type}" baseFrequency="${freq}" numOctaves="${oct}" seed="${seed}"/>`
    + `<feColorMatrix type="matrix" values="0 0 0 0 ${r} 0 0 0 0 ${g} 0 0 0 0 ${b} ${alpha}"/></filter>`;
};
const full = (extra = '') => `<rect width="${W}" height="${H}" ${extra}/>`;

// ------------------------------------------------------------------ matérias

/** Gema facetada (low-poly): luz do alto à esquerda, arestas claras. */
function facets(c, r, _s, { cols = 6, rows = 9, contrast = 1, edge = 0.28 } = {}) {
  const pts = [];
  const cw = W / cols, ch = H / rows;
  for (let y = 0; y <= rows; y++) {
    pts.push([]);
    for (let x = 0; x <= cols; x++) {
      const jx = x === 0 || x === cols ? 0 : (r() - 0.5) * cw * 0.85;
      const jy = y === 0 || y === rows ? 0 : (r() - 0.5) * ch * 0.85;
      pts[y].push([x * cw + jx, y * ch + jy]);
    }
  }
  let polys = '';
  const tri = (a, b, d) => {
    const cx = (a[0] + b[0] + d[0]) / 3, cy = (a[1] + b[1] + d[1]) / 3;
    const light = 1 - (cx / W * 0.45 + cy / H * 0.75) / 1.2;
    const t = Math.max(0, Math.min(1, 0.5 + (light - 0.5) * contrast + (r() - 0.5) * 0.55));
    polys += `<path d="M${f1(a[0])} ${f1(a[1])}L${f1(b[0])} ${f1(b[1])}L${f1(d[0])} ${f1(d[1])}Z" fill="${ramp(c, t)}"/>`;
  };
  for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
    const p = pts[y][x], q = pts[y][x + 1], s = pts[y + 1][x], u = pts[y + 1][x + 1];
    if (r() < 0.5) { tri(p, q, u); tri(p, u, s); } else { tri(p, q, s); tri(q, u, s); }
  }
  return `<g stroke="${c[c.length - 1]}" stroke-opacity="${edge}" stroke-width=".7" stroke-linejoin="round">${polys}</g>${full('fill="url(#sheen)"')}`;
}

function metal(c, r, seed) {
  let bands = '';
  for (let i = 0; i < 5; i++) {
    const x = r() * W * 1.4 - W * 0.2, w = 18 + r() * 70;
    bands += `<path d="M${f1(x)} -10l${f1(w)} 0l-140 ${H + 20}l${f1(-w)} 0z" fill="#fff" opacity="${(0.04 + r() * 0.1).toFixed(2)}"/>`;
  }
  return `<defs>${noise('br', '0.004 0.9', 2, seed, '0 0 0 0.55 0')}<linearGradient id="mt" x1="0" y1="0" x2="1" y2="1">`
    + c.map((col, i) => `<stop offset="${(i / (c.length - 1)).toFixed(2)}" stop-color="${col}"/>`).join('') + `</linearGradient></defs>`
    + full('fill="url(#mt)"') + full('filter="url(#br)" style="mix-blend-mode:overlay"') + bands
    + `<path d="M0 ${H * 0.58}L${W} ${H * 0.36}L${W} ${H * 0.44}L0 ${H * 0.66}Z" fill="#fff" opacity=".10"/>` + full('fill="url(#sheen)"');
}

function nebula(c, r, seed) {
  let stars = '';
  for (let i = 0; i < 140; i++) stars += `<circle cx="${f1(r() * W)}" cy="${f1(r() * H)}" r="${(r() * r() * 1.4 + 0.25).toFixed(2)}" fill="#fff" opacity="${(0.3 + r() * 0.7).toFixed(2)}"/>`;
  for (let i = 0; i < 6; i++) stars += `<circle cx="${f1(r() * W)}" cy="${f1(r() * H * 0.8)}" r="${f1(4 + r() * 5)}" fill="url(#star)"/>`;
  return `<defs>${noise('n1', 0.0065, 5, seed, '2.2 0 0 0 -0.95', c[1])}${noise('n2', 0.011, 4, seed + 7, '2.4 0 0 0 -1.15', c[2])}`
    + noise('n3', 0.02, 3, seed + 13, '2.6 0 0 0 -1.45', c[3])
    + `<radialGradient id="star"><stop offset="0" stop-color="#fff"/><stop offset=".25" stop-color="#fff" stop-opacity=".7"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient></defs>`
    + full(`fill="${c[0]}"`) + full('filter="url(#n1)"') + full('filter="url(#n2)" style="mix-blend-mode:screen"') + full('filter="url(#n3)" style="mix-blend-mode:screen"')
    + stars + full('fill="url(#opal)" opacity=".5" style="mix-blend-mode:soft-light"');
}

function darkMatter(c, r, seed) {
  let rings = '';
  for (let i = 0; i < 7; i++) {
    const cx = W * (0.2 + r() * 0.6), cy = H * (0.15 + r() * 0.7), rx = 60 + r() * 160, ry = 30 + r() * 90, rot = r() * 180;
    rings += `<ellipse cx="${f1(cx)}" cy="${f1(cy)}" rx="${f1(rx)}" ry="${f1(ry)}" transform="rotate(${f1(rot)} ${f1(cx)} ${f1(cy)})" fill="none" stroke="url(#iri)" stroke-width="${f1(6 + r() * 16)}" opacity="${(0.25 + r() * 0.45).toFixed(2)}"/>`;
  }
  return `<defs><linearGradient id="iri" x1="0" x2="1" y1="0" y2=".4">${c.slice(1).map((col, i, a) => `<stop offset="${(i / (a.length - 1)).toFixed(2)}" stop-color="${col}"/>`).join('')}</linearGradient>`
    + `<filter id="sw" x="-20%" y="-20%" width="140%" height="140%"><feTurbulence type="fractalNoise" baseFrequency="0.012" numOctaves="2" seed="${seed}"/><feDisplacementMap in="SourceGraphic" scale="70"/><feGaussianBlur stdDeviation="2.2"/></filter>`
    + `${noise('gr', 0.8, 1, seed, '0 0 0 0.10 0')}</defs>`
    + full(`fill="${c[0]}"`) + `<g filter="url(#sw)" style="mix-blend-mode:screen">${rings}</g>` + full('filter="url(#gr)"') + full('fill="url(#vig)"');
}

function pixels(c, r) {
  const s = 16;
  let q = '';
  for (let y = 0; y < H; y += s) for (let x = 0; x < W; x += s) q += `<rect x="${x}" y="${y}" width="${s - 1}" height="${s - 1}" fill="${ramp(c, (1 - y / H) * 0.6 + r() * 0.5)}"/>`;
  return full(`fill="${c[0]}"`) + q + full('fill="url(#sheen)"');
}

function magma(c, r, seed) {
  const [R, G, B] = rgb01(c[2]);
  return `<defs><filter id="cr" x="0" y="0" width="100%" height="100%"><feTurbulence type="turbulence" baseFrequency="0.018" numOctaves="3" seed="${seed}"/>`
    + `<feColorMatrix type="matrix" values="0 0 0 0 ${R} 0 0 0 0 ${G} 0 0 0 0 ${B} -9 0 0 0 1.35"/></filter>`
    + `<filter id="gl" x="-10%" y="-10%" width="120%" height="120%"><feGaussianBlur stdDeviation="5"/></filter>${noise('rk', 0.05, 3, seed + 3, '0 0 0 0.35 0', '#000000')}</defs>`
    + full(`fill="${c[0]}"`) + full('filter="url(#rk)"')
    + `<g style="mix-blend-mode:screen">${full('filter="url(#cr)" opacity=".9"')}<g filter="url(#gl)">${full('filter="url(#cr)"')}</g></g>`
    + `<defs><linearGradient id="hot" x1="0" y1="0" x2="0" y2="1"><stop offset=".35" stop-color="${c[1]}" stop-opacity="0"/><stop offset="1" stop-color="${c[1]}" stop-opacity=".45"/></linearGradient></defs>`
    + full('fill="url(#hot)" style="mix-blend-mode:screen"');
}

function pearl(c, r) {
  let waves = '';
  for (let i = 0; i < 9; i++) {
    const y = -40 + i * 60 + r() * 20;
    waves += `<path d="M-20 ${f1(y)} C ${f1(W * 0.3)} ${f1(y - 50 - r() * 40)}, ${f1(W * 0.6)} ${f1(y + 60 + r() * 30)}, ${W + 20} ${f1(y - 10)} L ${W + 20} ${f1(y + 40)} C ${f1(W * 0.6)} ${f1(y + 100)}, ${f1(W * 0.3)} ${f1(y - 10)}, -20 ${f1(y + 40)} Z" fill="${c[1 + (i % (c.length - 1))]}" opacity=".55"/>`;
  }
  return `<defs><filter id="bl" x="-10%" y="-10%" width="120%" height="120%"><feGaussianBlur stdDeviation="9"/></filter>${noise('gr', 0.9, 1, 3, '0 0 0 0.06 0', '#000000')}</defs>`
    + full(`fill="${c[0]}"`) + `<g filter="url(#bl)">${waves}</g>` + full('filter="url(#gr)"') + full('fill="url(#sheen)"');
}

function gamma(c, r) {
  let rays = '';
  for (let i = 0; i < 26; i++) {
    const a = (i / 26) * Math.PI * 2 + r() * 0.1, a2 = a + 0.06 + r() * 0.05, R = 700;
    rays += `<path d="M${W / 2} ${H * 0.36}L${f1(W / 2 + Math.cos(a) * R)} ${f1(H * 0.36 + Math.sin(a) * R)}L${f1(W / 2 + Math.cos(a2) * R)} ${f1(H * 0.36 + Math.sin(a2) * R)}Z" fill="${c[2]}" opacity="${(0.05 + r() * 0.12).toFixed(2)}"/>`;
  }
  let hexes = '';
  const s = 22;
  for (let y = 0, row = 0; y < H + s; y += s * 0.87, row++) for (let x = (row % 2) * s / 2; x < W + s; x += s) {
    hexes += `<path d="M${f1(x)} ${f1(y - s / 2)}l${f1(s * 0.433)} ${f1(s / 4)}v${f1(s / 2)}l${f1(-s * 0.433)} ${f1(s / 4)}l${f1(-s * 0.433)} ${f1(-s / 4)}v${f1(-s / 2)}z"/>`;
  }
  return `<defs><radialGradient id="core" cx=".5" cy=".36" r=".6"><stop offset="0" stop-color="${c[3]}" stop-opacity=".85"/><stop offset=".35" stop-color="${c[2]}" stop-opacity=".35"/><stop offset="1" stop-color="${c[0]}" stop-opacity="0"/></radialGradient></defs>`
    + full(`fill="${c[0]}"`) + rays + `<g fill="none" stroke="${c[2]}" stroke-opacity=".16" stroke-width=".8">${hexes}</g>` + full('fill="url(#core)"');
}

function kintsugi(c, r, seed) {
  let cracks = '';
  for (let i = 0; i < 7; i++) {
    let x = r() * W, y = r() < 0.5 ? 0 : r() * H;
    let d = `M${f1(x)} ${f1(y)}`;
    let ang = Math.PI / 2 + (r() - 0.5) * 1.6;
    for (let k = 0; k < 16; k++) {
      ang += (r() - 0.5) * 1.1;
      x += Math.cos(ang) * (14 + r() * 18); y += Math.sin(ang) * (14 + r() * 18);
      d += `L${f1(x)} ${f1(y)}`;
      if (r() < 0.15) cracks += `<path d="M${f1(x)} ${f1(y)}l${f1((r() - 0.5) * 50)} ${f1(r() * 40)}" stroke-width="1"/>`;
    }
    cracks += `<path d="${d}" stroke-width="${f1(1.4 + r() * 1.8)}"/>`;
  }
  return `<defs>${noise('cm', 0.012, 4, seed, '0 0 0 0.45 0', '#000000')}<linearGradient id="au" x1="0" x2="1"><stop offset="0" stop-color="${c[2]}"/><stop offset=".5" stop-color="${c[3]}"/><stop offset="1" stop-color="${c[2]}"/></linearGradient>`
    + `<filter id="glo" x="-10%" y="-10%" width="120%" height="120%"><feGaussianBlur stdDeviation="2.5"/></filter></defs>`
    + full(`fill="${c[0]}"`) + full(`fill="${c[1]}" filter="url(#cm)"`)
    + `<g fill="none" stroke="url(#au)" stroke-linecap="round" stroke-linejoin="round"><g filter="url(#glo)" opacity=".7">${cracks}</g>${cracks}</g>` + full('fill="url(#sheen)"');
}

function burst(c) {
  let lines = '';
  for (let i = 0; i < 48; i++) {
    const a = (i / 48) * Math.PI * 2, R = 600;
    lines += `<path d="M${W / 2} ${H * 0.4}L${f1(W / 2 + Math.cos(a) * R)} ${f1(H * 0.4 + Math.sin(a) * R)}" stroke-width="${i % 2 ? 0.6 : 1.6}"/>`;
  }
  let lattice = '';
  for (let i = -12; i < 10; i++) lattice += `<path d="M${i * 40} 0l${H} ${H}M${i * 40 + H} 0l${-H} ${H}"/>`;
  return `<defs><radialGradient id="g0" cx=".5" cy=".4" r=".75"><stop offset="0" stop-color="${c[1]}"/><stop offset="1" stop-color="${c[0]}"/></radialGradient></defs>`
    + full('fill="url(#g0)"') + `<g stroke="${c[2]}" stroke-opacity=".22">${lines}</g>`
    + `<g stroke="${c[3]}" stroke-opacity=".10" stroke-width=".8">${lattice}</g>` + full('fill="url(#vig)"');
}

function paper(c, r, seed) {
  let dots = '';
  for (let y = 6; y < H; y += 9) for (let x = 6; x < W; x += 9) {
    const t = Math.max(0, 1 - (x / W * 0.5 + (H - y) / H * 0.9));
    if (t > 0.05) dots += `<circle cx="${x + ((y / 9) % 2) * 4.5}" cy="${y}" r="${(t * 3.6).toFixed(2)}"/>`;
  }
  return `<defs>${noise('pp', 0.7, 2, seed, '0 0 0 0.12 0', '#5a4320')}</defs>`
    + full(`fill="${c[0]}"`) + `<g fill="${c[2]}" opacity=".55">${dots}</g>` + full('filter="url(#pp)"');
}

function split(c) {
  return `<defs><linearGradient id="cone" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".35"/><stop offset=".8" stop-color="#fff" stop-opacity="0"/></linearGradient></defs>`
    + full(`fill="${c[0]}"`)
    + `<path d="M0 0H${W * 0.62}L${W * 0.30} ${H}H0Z" fill="${c[1]}"/>`
    + `<path d="M${W * 0.62} 0H${W * 0.70}L${W * 0.38} ${H}H${W * 0.30}Z" fill="${c[2]}"/>`
    + `<path d="M${W * 0.5} -20L${W * 0.05} ${H}H${W * 0.95}Z" fill="url(#cone)" style="mix-blend-mode:screen"/>` + full('fill="url(#vig)"');
}

// ------------------------------------------------------------------ piloto (composições por série)

/** Pixel: céu em degradê com pontilhado (dithering) de 2 tons, "skyline" de blocos e grade de pixels. */
function pixelPro(c, r) {
  const s = 8;
  let q = '';
  const bayer = [[0, 8, 2, 10], [12, 4, 14, 6], [3, 11, 1, 9], [15, 7, 13, 5]];
  const bands = [c[0], c[1], c[2], c[3]];
  for (let y = 0; y < H; y += s) for (let x = 0; x < W; x += s) {
    const t = Math.pow(y / H, 0.9) * (bands.length - 1);
    const i = Math.floor(t), f = t - i;
    const th = (bayer[(y / s) % 4][(x / s) % 4] + 0.5) / 16;
    const col = f > th ? bands[Math.min(i + 1, bands.length - 1)] : bands[i];
    q += `<rect x="${x}" y="${y}" width="${s}" height="${s}" fill="${col}"/>`;
  }
  let blocks = '';
  let x = 0;
  while (x < W) {
    const w = (2 + Math.floor(r() * 4)) * s, hgt = (6 + Math.floor(r() * 14)) * s;
    blocks += `<rect x="${x}" y="${H * 0.78 - hgt}" width="${w}" height="${hgt + H}" fill="${c[0]}" opacity=".55"/>`;
    for (let wy = H * 0.78 - hgt + s; wy < H * 0.78; wy += 2 * s) for (let wx = x + s / 2; wx < x + w - s; wx += 2 * s) {
      if (r() < 0.45) blocks += `<rect x="${wx}" y="${wy}" width="${s / 2}" height="${s / 2}" fill="${c[3]}" opacity=".8"/>`;
    }
    x += w + s;
  }
  let stars = '';
  for (let i = 0; i < 30; i++) stars += `<rect x="${Math.floor(r() * W / s) * s}" y="${Math.floor(r() * H * 0.45 / s) * s}" width="${s / 2}" height="${s / 2}" fill="#fff" opacity="${(0.4 + r() * 0.6).toFixed(2)}"/>`;
  return q + stars + blocks
    + `<g fill="none" stroke="#000" stroke-opacity=".12" stroke-width=".6">${Array.from({ length: W / s }, (_, i) => `<path d="M${i * s} 0V${H}"/>`).join('')}${Array.from({ length: H / s }, (_, i) => `<path d="M0 ${i * s}H${W}"/>`).join('')}</g>`;
}

/** Matéria escura: espiral de anéis iridescentes que some no centro (o "vazio"), com poeira de luz. */
function voidSpiral(c, r, seed) {
  let rings = '';
  const cx = W * 0.55, cy = H * 0.38;
  for (let i = 0; i < 26; i++) {
    const R = 12 + i * 13, rot = i * 11;
    rings += `<ellipse cx="${cx}" cy="${cy}" rx="${f1(R * 1.05)}" ry="${f1(R * 0.82)}" transform="rotate(${rot} ${cx} ${cy})" fill="none" stroke="${i % 2 ? 'url(#iri)' : c[1]}" stroke-width="${f1(1.2 + i * 0.35)}" opacity="${(0.12 + (i / 26) * 0.5).toFixed(2)}"/>`;
  }
  let dust = '';
  for (let i = 0; i < 90; i++) { const a = r() * Math.PI * 2, d = 40 + r() * 260; dust += `<circle cx="${f1(cx + Math.cos(a) * d)}" cy="${f1(cy + Math.sin(a) * d * 0.8)}" r="${(0.3 + r() * 1.1).toFixed(2)}" fill="#fff" opacity="${(0.25 + r() * 0.6).toFixed(2)}"/>`; }
  return `<defs><linearGradient id="iri" x1="0" x2="1" y1="0" y2="1">${c.slice(1).map((col, i, a) => `<stop offset="${(i / (a.length - 1)).toFixed(2)}" stop-color="${col}"/>`).join('')}</linearGradient>`
    + `<radialGradient id="hole" cx="${cx / W}" cy="${cy / H}" r=".22"><stop offset="0" stop-color="#000"/><stop offset=".7" stop-color="#000" stop-opacity=".85"/><stop offset="1" stop-color="#000" stop-opacity="0"/></radialGradient>`
    + `<filter id="sw" x="-20%" y="-20%" width="140%" height="140%"><feTurbulence type="fractalNoise" baseFrequency="0.01" numOctaves="2" seed="${seed}"/><feDisplacementMap in="SourceGraphic" scale="22"/></filter></defs>`
    + full(`fill="${c[0]}"`) + `<g filter="url(#sw)" style="mix-blend-mode:screen">${rings}</g>` + full('fill="url(#hole)"') + dust + full('fill="url(#vig)"');
}

/** Opala galáctica: nebulosa + lascas de opala (polígonos iridescentes) + estrelas de 4 pontas. */
function opal(c, r, seed) {
  let flakes = '';
  const pal = ['#ff7ad9', '#7afcff', '#fff59a', '#b07aff', '#7affb4'];
  for (let i = 0; i < 70; i++) {
    const x = r() * W, y = r() * H, s = 2 + r() * 7, a = r() * Math.PI;
    const pts = Array.from({ length: 4 }, (_, k) => { const t = a + k * Math.PI / 2 + (r() - 0.5) * 0.6; const d = s * (0.6 + r() * 0.6); return `${f1(x + Math.cos(t) * d)},${f1(y + Math.sin(t) * d)}`; }).join(' ');
    flakes += `<polygon points="${pts}" fill="${pal[Math.floor(r() * pal.length)]}" opacity="${(0.35 + r() * 0.5).toFixed(2)}"/>`;
  }
  let sparks = '';
  for (let i = 0; i < 9; i++) {
    const x = r() * W, y = r() * H * 0.7, s = 5 + r() * 9;
    sparks += `<path d="M${f1(x)} ${f1(y - s)}Q${f1(x)} ${f1(y)} ${f1(x + s)} ${f1(y)}Q${f1(x)} ${f1(y)} ${f1(x)} ${f1(y + s)}Q${f1(x)} ${f1(y)} ${f1(x - s)} ${f1(y)}Q${f1(x)} ${f1(y)} ${f1(x)} ${f1(y - s)}Z" fill="#fff" opacity=".9"/>`;
  }
  return nebula(c, r, seed) + `<g style="mix-blend-mode:screen">${flakes}</g>${sparks}`;
}

/** Arena (série de momentos): luzes de ginásio desfocadas, feixes e retícula na base. */
function arena(c, r) {
  let bokeh = '';
  for (let i = 0; i < 40; i++) { const y = H * (0.05 + r() * 0.45); bokeh += `<circle cx="${f1(r() * W)}" cy="${f1(y)}" r="${f1(4 + r() * 16)}" fill="${r() < 0.7 ? c[3] : c[2]}" opacity="${(0.08 + r() * 0.3).toFixed(2)}"/>`; }
  let beams = '';
  for (let i = 0; i < 5; i++) { const x = W * (0.1 + i * 0.2); beams += `<path d="M${f1(x)} -10L${f1(x - 60)} ${H}L${f1(x + 10)} ${H}Z" fill="url(#beam)"/>`; }
  let dots = '';
  for (let y = H * 0.62; y < H; y += 7) for (let x = 3; x < W; x += 7) dots += `<circle cx="${x + ((y / 7) % 2) * 3.5}" cy="${f1(y)}" r="${f1(((y - H * 0.62) / (H * 0.38)) * 2.6)}"/>`;
  return `<defs><linearGradient id="bg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${c[1]}"/><stop offset=".65" stop-color="${c[0]}"/></linearGradient>`
    + `<linearGradient id="beam" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".22"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient><filter id="bk" x="-10%" y="-10%" width="120%" height="120%"><feGaussianBlur stdDeviation="3"/></filter></defs>`
    + full('fill="url(#bg)"') + `<g filter="url(#bk)">${bokeh}</g><g style="mix-blend-mode:screen">${beams}</g><g fill="${c[2]}" opacity=".35">${dots}</g>` + full('fill="url(#vig)"');
}

/** GOAT: preto profundo, explosão de raios dourados e folha de ouro irregular nas bordas. */
function goldBurst(c, r, seed) {
  let rays = '';
  for (let i = 0; i < 64; i++) {
    const a = (i / 64) * Math.PI * 2, a2 = a + 0.025 + (i % 3 === 0 ? 0.03 : 0), R = 700, ox = W * 0.5, oy = H * 0.34;
    rays += `<path d="M${ox} ${oy}L${f1(ox + Math.cos(a) * R)} ${f1(oy + Math.sin(a) * R)}L${f1(ox + Math.cos(a2) * R)} ${f1(oy + Math.sin(a2) * R)}Z" opacity="${(0.05 + (i % 4 === 0 ? 0.16 : 0.04)).toFixed(2)}"/>`;
  }
  const [R1, G1, B1] = rgb01(c[2]);
  return `<defs><radialGradient id="core" cx=".5" cy=".34" r=".55"><stop offset="0" stop-color="${c[3]}" stop-opacity=".55"/><stop offset=".4" stop-color="${c[2]}" stop-opacity=".18"/><stop offset="1" stop-color="#000" stop-opacity="0"/></radialGradient>`
    + `<filter id="leaf" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency="0.035" numOctaves="3" seed="${seed}"/>`
    + `<feColorMatrix type="matrix" values="0 0 0 0 ${R1} 0 0 0 0 ${G1} 0 0 0 0 ${B1} 0 0 0 -7 3.1"/></filter>`
    + `<radialGradient id="edgeMask" cx=".5" cy=".45" r=".7"><stop offset=".55" stop-color="#000"/><stop offset="1" stop-color="#fff"/></radialGradient><mask id="edges">${full('fill="url(#edgeMask)"')}</mask></defs>`
    + full(`fill="${c[0]}"`) + `<g fill="${c[2]}">${rays}</g>` + full('fill="url(#core)"')
    + `<g mask="url(#edges)">${full('filter="url(#leaf)"')}</g>` + full('fill="url(#vig)" opacity=".6"');
}

const KINDS = {
  pixelPro, voidSpiral, opal, arena, goldBurst,
  facets, metal, nebula, darkMatter, pixels, magma, pearl, gamma, kintsugi, burst, paper, split,
  shards: (c, r, s) => facets(c, r, s, { cols: 4, rows: 6, contrast: 1.9, edge: 0.6 }),
};
export const ART_KINDS = Object.keys(KINDS);

/** SVG completo. `art` = {kind, colors:[escuro…claro] (3+), seed?}. */
export function artSvg(art) {
  const kind = KINDS[art?.kind] ? art.kind : 'facets';
  const base = art?.colors?.length >= 3 ? art.colors : ['#20242e', '#4a5163', '#aab3c5'];
  const c = base.length >= 4 ? base : [...base, '#ffffff'];
  const r = rng(`${kind}:${art?.seed ?? c.join('')}`);
  const seed = Math.floor(r() * 1000);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid slice" width="${W}" height="${H}">`
    + `<defs><linearGradient id="sheen" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".30"/><stop offset=".35" stop-color="#fff" stop-opacity="0"/><stop offset=".7" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".35"/></linearGradient>`
    + `<radialGradient id="vig" cx=".5" cy=".42" r=".75"><stop offset=".55" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".6"/></radialGradient>`
    + `<linearGradient id="opal" x1="0" y1="0" x2="1" y2=".6"><stop offset="0" stop-color="#ff7ad9"/><stop offset=".33" stop-color="#7afcff"/><stop offset=".66" stop-color="#fff59a"/><stop offset="1" stop-color="#b07aff"/></linearGradient></defs>`
    + KINDS[kind](c, r, seed) + '</svg>';
}

/** Valor CSS `url("data:…")` do fundo, com cache por combinação. */
export function artUrl(art) {
  const key = JSON.stringify(art ?? {});
  if (!cache.has(key)) cache.set(key, `url("data:image/svg+xml;charset=utf-8,${encodeURIComponent(artSvg(art))}")`);
  return cache.get(key);
}
