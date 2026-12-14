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

// ------------------------------------------------------------------ composições por tier/série (expansão do piloto)

const stopsOf = (cols) => cols.map((col, i, a) => `<stop offset="${(i / Math.max(1, a.length - 1)).toFixed(2)}" stop-color="${col}"/>`).join('');

/** Ouro: chapa de metal escovado com relevo em chevron e brilho central. */
function goldPlate(c, r, seed) {
  let chev = '';
  for (let y = -40; y < H + 40; y += 26) chev += `<path d="M-10 ${y + 40}L${W / 2} ${y}L${W + 10} ${y + 40}"/>`;
  return metal(c, r, seed)
    + `<g fill="none" stroke-width="3"><g stroke="#000" stroke-opacity=".16" transform="translate(0 1.6)">${chev}</g><g stroke="#fff" stroke-opacity=".14">${chev}</g></g>`
    + `<defs><radialGradient id="gp" cx=".5" cy=".38" r=".5"><stop offset="0" stop-color="${c[3]}" stop-opacity=".55"/><stop offset="1" stop-color="${c[3]}" stop-opacity="0"/></radialGradient></defs>`
    + full('fill="url(#gp)" style="mix-blend-mode:screen"') + full('fill="url(#vig)" opacity=".7"');
}

/** Esmeralda: lapidação em degraus (retângulos chanfrados concêntricos, cada degrau com 4 faces). */
function emeraldCut(c, r) {
  const cx = W / 2, cy = H * 0.42;
  let steps = '';
  const n = 9;
  for (let i = n; i >= 1; i--) {
    const w = W * 0.12 + i * W * 0.11, hh = H * 0.1 + i * H * 0.085, k = Math.min(w, hh) * 0.28;
    const w2 = W * 0.12 + (i - 1) * W * 0.11, h2 = H * 0.1 + (i - 1) * H * 0.085, k2 = Math.min(w2, h2) * 0.28;
    const o = [[cx - w + k, cy - hh], [cx + w - k, cy - hh], [cx + w, cy - hh + k], [cx + w, cy + hh - k], [cx + w - k, cy + hh], [cx - w + k, cy + hh], [cx - w, cy + hh - k], [cx - w, cy - hh + k]];
    const q = [[cx - w2 + k2, cy - h2], [cx + w2 - k2, cy - h2], [cx + w2, cy - h2 + k2], [cx + w2, cy + h2 - k2], [cx + w2 - k2, cy + h2], [cx - w2 + k2, cy + h2], [cx - w2, cy + h2 - k2], [cx - w2, cy - h2 + k2]];
    const light = [0.95, 0.75, 0.45, 0.3, 0.15, 0.25, 0.55, 0.8];
    for (let e = 0; e < 8; e++) {
      const a = o[e], b = o[(e + 1) % 8], d = q[(e + 1) % 8], f = q[e];
      const t = Math.max(0, Math.min(1, light[e] * (0.55 + (i % 2) * 0.25) + (r() - 0.5) * 0.12));
      steps += `<path d="M${f1(a[0])} ${f1(a[1])}L${f1(b[0])} ${f1(b[1])}L${f1(d[0])} ${f1(d[1])}L${f1(f[0])} ${f1(f[1])}Z" fill="${ramp(c, t)}"/>`;
    }
  }
  return full(`fill="${c[0]}"`) + `<g stroke="${c[3]}" stroke-opacity=".35" stroke-width=".7" stroke-linejoin="round">${steps}</g>` + full('fill="url(#sheen)"') + full('fill="url(#vig)" opacity=".6"');
}

/** Safira: água profunda com cáusticas de luz e feixes vindos do alto. */
function caustics(c, r, seed) {
  const [R, G, B] = rgb01(c[3]);
  let rays = '';
  for (let i = 0; i < 7; i++) { const x = r() * W; rays += `<path d="M${f1(x)} -10L${f1(x - 40 - r() * 50)} ${H}L${f1(x + 20 + r() * 40)} ${H}L${f1(x + 14)} -10Z" fill="url(#ray)" opacity="${(0.35 + r() * 0.5).toFixed(2)}"/>`; }
  return `<defs><linearGradient id="dp" x1="0" y1="0" x2="0" y2="1">${stopsOf([c[2], c[1], c[0]])}</linearGradient>`
    + `<linearGradient id="ray" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${c[3]}" stop-opacity=".35"/><stop offset="1" stop-color="${c[3]}" stop-opacity="0"/></linearGradient>`
    + `<filter id="cs" x="0" y="0" width="100%" height="100%"><feTurbulence type="turbulence" baseFrequency="0.022 0.034" numOctaves="2" seed="${seed}"/>`
    + `<feColorMatrix type="matrix" values="0 0 0 0 ${R} 0 0 0 0 ${G} 0 0 0 0 ${B} -7 0 0 0 1.25"/></filter>`
    + `<linearGradient id="cf" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff"/><stop offset=".75" stop-color="#fff" stop-opacity="0"/></linearGradient><mask id="cm">${full('fill="url(#cf)"')}</mask></defs>`
    + full('fill="url(#dp)"') + `<g style="mix-blend-mode:screen">${rays}<g mask="url(#cm)" opacity=".8">${full('filter="url(#cs)"')}</g></g>` + full('fill="url(#vig)"');
}

/** Rubi: colunas de cristal (prismas com 3 faces e ponta) subindo do fundo. */
function crystalColumns(c, r) {
  let cols = '';
  const n = 11;
  const order = Array.from({ length: n }, (_, i) => i).sort(() => r() - 0.5);
  for (const i of order) {
    const x = (i / (n - 1)) * W * 1.1 - W * 0.05, w = 18 + r() * 26, top = H * (0.18 + r() * 0.5), tip = 14 + r() * 26, lean = (r() - 0.5) * 24;
    const xl = x - w / 2, xr = x + w / 2, xm = x + w * 0.1;
    cols += `<path d="M${f1(xl)} ${H}L${f1(xl + lean)} ${f1(top)}L${f1(xm + lean)} ${f1(top - tip)}L${f1(xm)} ${H}Z" fill="${ramp(c, 0.75 + r() * 0.2)}"/>`
      + `<path d="M${f1(xm)} ${H}L${f1(xm + lean)} ${f1(top - tip)}L${f1(xr + lean)} ${f1(top)}L${f1(xr)} ${H}Z" fill="${ramp(c, 0.35 + r() * 0.2)}"/>`
      + `<path d="M${f1(xl + lean)} ${f1(top)}L${f1(xm + lean)} ${f1(top - tip)}" stroke="${c[3]}" stroke-width="1.2" opacity=".8"/>`;
  }
  return `<defs><radialGradient id="rb" cx=".5" cy=".3" r=".8">${stopsOf([c[1], c[0]])}</radialGradient><linearGradient id="rf" x1="0" y1="0" x2="0" y2="1"><stop offset=".55" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".55"/></linearGradient></defs>`
    + full('fill="url(#rb)"') + `<g opacity=".92">${cols}</g>` + full('fill="url(#rf)"') + full('fill="url(#sheen)"');
}

/** Ametista: corte de geodo — anéis irregulares concêntricos e cristais no centro. */
function geode(c, r) {
  const cx = W * 0.5, cy = H * 0.4;
  let rings = '';
  const n = 14;
  const wob = Array.from({ length: 24 }, () => r());
  for (let i = n; i >= 1; i--) {
    const R = 18 + i * 22;
    const pts = Array.from({ length: 24 }, (_, k) => { const a = (k / 24) * Math.PI * 2; const d = R * (0.86 + wob[k] * 0.22 + (r() - 0.5) * 0.05); return `${f1(cx + Math.cos(a) * d)},${f1(cy + Math.sin(a) * d * 1.12)}`; }).join(' ');
    const t = i > n - 2 ? 0.05 : (i % 3 === 0 ? 0.92 : 0.35 + (i / n) * 0.4);
    rings += `<polygon points="${pts}" fill="${ramp(c, t)}"/>`;
  }
  let xt = '';
  for (let i = 0; i < 40; i++) { const a = r() * Math.PI * 2, d = r() * 30, x = cx + Math.cos(a) * d, y = cy + Math.sin(a) * d, s = 4 + r() * 9; xt += `<path d="M${f1(x)} ${f1(y - s)}L${f1(x + s * 0.5)} ${f1(y)}L${f1(x)} ${f1(y + s * 0.4)}L${f1(x - s * 0.5)} ${f1(y)}Z" fill="${ramp(c, 0.6 + r() * 0.4)}"/>`; }
  return full(`fill="${c[0]}"`) + `<g stroke="${c[0]}" stroke-opacity=".5" stroke-width=".8" stroke-linejoin="round">${rings}</g>${xt}` + full('fill="url(#sheen)"') + full('fill="url(#vig)"');
}

/** Diamante: lapidação brilhante vista de cima (mesa, estrelas e pavilhão), com cintilação. */
function brilliant(c, r) {
  const cx = W * 0.5, cy = H * 0.4, R = 300, n = 16;
  const P = (a, d) => [cx + Math.cos(a) * d, cy + Math.sin(a) * d];
  const tri = (a, b, d, t) => `<path d="M${f1(a[0])} ${f1(a[1])}L${f1(b[0])} ${f1(b[1])}L${f1(d[0])} ${f1(d[1])}Z" fill="${ramp(c, t)}"/>`;
  let f = '';
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 - Math.PI / 2, b = ((i + 1) / n) * Math.PI * 2 - Math.PI / 2, m = (a + b) / 2;
    const lit = 0.5 + 0.45 * Math.cos(m + 2.2);
    f += tri(P(a, 70), P(b, 70), P(m, 120), Math.min(1, lit + 0.15 + r() * 0.1));
    f += tri(P(a, 70), P(m, 120), P(a, R), Math.max(0, lit - 0.2 + r() * 0.2));
    f += tri(P(b, 70), P(m, 120), P(b, R), Math.max(0, lit - 0.05 + r() * 0.2));
    f += tri(P(m, 120), P(a, R), P(b, R), Math.max(0, lit * 0.8 + r() * 0.15));
  }
  const tbl = Array.from({ length: 8 }, (_, k) => P((k / 8) * Math.PI * 2 + Math.PI / 8, 72).map(f1).join(',')).join(' ');
  let sp = '';
  for (let i = 0; i < 14; i++) { const x = r() * W, y = r() * H, s = 3 + r() * 8; sp += `<path d="M${f1(x)} ${f1(y - s)}L${f1(x + s * 0.18)} ${f1(y)}L${f1(x)} ${f1(y + s)}L${f1(x - s * 0.18)} ${f1(y)}ZM${f1(x - s)} ${f1(y)}L${f1(x)} ${f1(y + s * 0.18)}L${f1(x + s)} ${f1(y)}L${f1(x)} ${f1(y - s * 0.18)}Z" fill="#fff" opacity="${(0.5 + r() * 0.5).toFixed(2)}"/>`; }
  return full(`fill="${c[0]}"`) + `<g stroke="${c[3]}" stroke-opacity=".55" stroke-width=".6" stroke-linejoin="round">${f}<polygon points="${tbl}" fill="${ramp(c, 0.82)}"/></g>`
    + full('fill="url(#opal)" opacity=".12" style="mix-blend-mode:color"') + sp + full('fill="url(#vig)" opacity=".7"');
}

/** Diamante rosa: vidro estilhaçado — raios e anéis de trinca a partir de um ponto de impacto. */
function shatter(c, r) {
  const cx = W * 0.62, cy = H * 0.3;
  const angs = []; let a = 0;
  while (a < Math.PI * 2) { angs.push(a); a += 0.22 + r() * 0.4; }
  const radii = [0, 14, 40, 80, 135, 205, 300, 430];
  const pt = (ai, ri) => { const an = angs[ai % angs.length] + (ri ? (r() - 0.5) * 0.05 : 0); const d = radii[ri] * (ri ? 0.9 + r() * 0.2 : 1); return [cx + Math.cos(an) * d, cy + Math.sin(an) * d]; };
  const grid = radii.map((_, ri) => angs.map((__, ai) => pt(ai, ri)));
  let cells = '';
  for (let ri = 0; ri < radii.length - 1; ri++) for (let ai = 0; ai < angs.length; ai++) {
    const p1 = grid[ri][ai], p2 = grid[ri][(ai + 1) % angs.length], p3 = grid[ri + 1][(ai + 1) % angs.length], p4 = grid[ri + 1][ai];
    cells += `<path d="M${f1(p1[0])} ${f1(p1[1])}L${f1(p2[0])} ${f1(p2[1])}L${f1(p3[0])} ${f1(p3[1])}L${f1(p4[0])} ${f1(p4[1])}Z" fill="${ramp(c, 0.25 + r() * 0.6 - ri * 0.03)}"/>`;
  }
  return full(`fill="${c[0]}"`) + `<g stroke="${c[3]}" stroke-opacity=".75" stroke-width=".9" stroke-linejoin="round">${cells}</g>`
    + `<circle cx="${cx}" cy="${cy}" r="26" fill="url(#star)"/>`
    + `<defs><radialGradient id="star"><stop offset="0" stop-color="#fff"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient></defs>`
    + full('fill="url(#sheen)"') + full('fill="url(#vig)" opacity=".7"');
}

/** Magma: lava rachada + brasas subindo + calor na base. */
function magmaPro(c, r, seed) {
  let em = '';
  for (let i = 0; i < 60; i++) { const y = H * (0.2 + r() * 0.8); em += `<circle cx="${f1(r() * W)}" cy="${f1(y)}" r="${(0.6 + r() * 1.8).toFixed(2)}" fill="${r() < 0.6 ? c[2] : c[3]}" opacity="${(0.4 + r() * 0.6).toFixed(2)}"/>`; }
  return magma(c, r, seed) + `<defs><filter id="eb" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="1.2"/></filter>`
    + `<linearGradient id="crust" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#000" stop-opacity=".75"/><stop offset=".3" stop-color="#000" stop-opacity="0"/></linearGradient></defs>`
    + full('fill="url(#crust)"') + `<g filter="url(#eb)" style="mix-blend-mode:screen">${em}</g>${em}`;
}

/**
 * Vulcão em erupção: céu de cinzas avermelhado, cone de basalto com rachaduras
 * acesas, cratera incandescente, rios de lava descendo as encostas e
 * lago de lava na base. Fica atrás do jogador; a camada viva (css) anima por cima.
 */
function volcano(c, r, seed) {
  const cx = 160, top = 168, lip = 30;                       // cratera
  const glowC = mix(c[1], c[2], 0.4);
  // contorno do cone (flancos levemente côncavos + irregulares)
  const flank = (dir) => {
    let d = '';
    const n = 9;
    for (let i = 1; i <= n; i++) {
      const t = i / n;
      const x = cx + dir * (lip + (210 - lip) * Math.pow(t, 1.35)) + (r() - 0.5) * 10 * t;
      const y = top + 6 + (H - top + 10) * t;
      d += ` L${f1(x)} ${f1(y)}`;
    }
    return d;
  };
  const rightSide = flank(1);
  const leftSide = flank(-1).split(' L').filter(Boolean).reverse().map((p) => ` L${p}`).join('');
  const cone = `M${cx - lip} ${top + 4} Q${cx - lip / 2} ${top - 6} ${cx} ${top - 2} Q${cx + lip / 2} ${top - 7} ${cx + lip} ${top + 3}${rightSide} L${W + 30} ${H + 20} L-30 ${H + 20}${leftSide} Z`;
  // rios de lava: partem da borda da cratera e serpenteiam encosta abaixo
  const streams = [];
  for (const [x0, dir, len] of [[cx - 18, -1, 0.95], [cx + 6, 0.35, 0.7], [cx + 20, 1, 1], [cx - 4, -0.45, 0.55]]) {
    let x = x0, y = top + 2, d = `M${f1(x)} ${f1(y)}`;
    const steps = 8;
    for (let i = 1; i <= steps; i++) {
      const ny = y + ((H - top) * len) / steps;
      const nx = x + dir * (6 + r() * 14) + (r() - 0.5) * 12;
      d += ` Q${f1(x + (r() - 0.5) * 22)} ${f1((y + ny) / 2)} ${f1(nx)} ${f1(ny)}`;
      x = nx; y = ny;
    }
    streams.push(d);
  }
  const lava = streams.map((d, i) => {
    const w = i === 3 ? 3 : 5;
    return `<path d="${d}" stroke="${c[1]}" stroke-width="${w * 3.2}" opacity=".55" filter="url(#vb)"/>`
      + `<path d="${d}" stroke="${c[1]}" stroke-width="${w * 1.4}"/>`
      + `<path d="${d}" stroke="${c[2]}" stroke-width="${w * 0.75}"/>`
      + `<path d="${d}" stroke="${c[3]}" stroke-width="${w * 0.25}" opacity=".9"/>`;
  }).join('');
  // bombas de lava arremessadas da cratera (arcos curtos)
  let bombs = '';
  for (let i = 0; i < 9; i++) {
    const a = -Math.PI / 2 + (r() - 0.5) * 1.6;
    const d = 30 + r() * 70;
    const x = cx + Math.cos(a) * d, y = top - 10 + Math.sin(a) * d;
    bombs += `<circle cx="${f1(x)}" cy="${f1(y)}" r="${(1.2 + r() * 2.2).toFixed(1)}" fill="${r() < 0.5 ? c[2] : c[3]}"/>`;
  }
  // pluma de cinzas: bolhas que crescem e se abrem para cima
  let puffs = '';
  for (let i = 0; i < 26; i++) {
    const t = i / 25;
    const y = top - 20 - t * (top + 10);
    const spread = 18 + t * 120;
    puffs += `<circle cx="${f1(cx + (r() - 0.5) * 2 * spread + t * 30)}" cy="${f1(y + (r() - 0.5) * 20)}" r="${f1(16 + t * 46 + r() * 14)}"/>`;
  }
  // montanhas ao fundo (silhueta escura)
  const ridge = `M0 ${H * 0.55} L40 ${H * 0.5} L78 ${H * 0.56} L110 ${H * 0.52} L130 ${H * 0.6} L190 ${H * 0.62} L228 ${H * 0.5} L262 ${H * 0.54} L300 ${H * 0.47} L${W} ${H * 0.52} L${W} ${H} L0 ${H} Z`;
  return `<defs>`
    + `<linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${c[0]}"/><stop offset=".45" stop-color="${mix(c[0], c[1], 0.28)}"/><stop offset=".62" stop-color="${mix(c[0], c[1], 0.5)}"/><stop offset="1" stop-color="${c[0]}"/></linearGradient>`
    + `<radialGradient id="crat" cx="${cx / W}" cy="${top / H}" r=".42"><stop offset="0" stop-color="${c[3]}"/><stop offset=".08" stop-color="${c[2]}"/><stop offset=".3" stop-color="${c[1]}" stop-opacity=".55"/><stop offset="1" stop-color="${c[1]}" stop-opacity="0"/></radialGradient>`
    + `<linearGradient id="rock" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#050101"/><stop offset=".45" stop-color="${mix(c[0], '#3a2a24', 0.5)}"/><stop offset=".6" stop-color="${mix(c[0], '#2a1d18', 0.6)}"/><stop offset="1" stop-color="#030000"/></linearGradient>`
    + `<linearGradient id="rockHeat" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${c[1]}" stop-opacity=".55"/><stop offset=".25" stop-color="${c[1]}" stop-opacity="0"/><stop offset=".8" stop-color="${c[1]}" stop-opacity="0"/><stop offset="1" stop-color="${c[1]}" stop-opacity=".6"/></linearGradient>`
    + `<linearGradient id="pool" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${c[1]}" stop-opacity="0"/><stop offset=".6" stop-color="${c[1]}" stop-opacity=".55"/><stop offset="1" stop-color="${c[2]}" stop-opacity=".85"/></linearGradient>`
    + `<clipPath id="cone"><path d="${cone}"/></clipPath>`
    + `<filter id="vb" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="4"/></filter>`
    + `<filter id="vb2" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="14"/></filter>`
    + `<filter id="ash" x="-30%" y="-30%" width="160%" height="160%" color-interpolation-filters="sRGB"><feTurbulence type="fractalNoise" baseFrequency="0.035" numOctaves="3" seed="${seed}" result="n"/>`
    + `<feDisplacementMap in="SourceGraphic" in2="n" scale="38" xChannelSelector="R" yChannelSelector="G"/><feGaussianBlur stdDeviation="1.5"/></filter>`
    + `<linearGradient id="plume" x1="0" y1="1" x2="0" y2="0"><stop offset="0" stop-color="${mix(c[1], '#2a1410', 0.35)}"/><stop offset=".25" stop-color="#2a1612"/><stop offset="1" stop-color="#120a09"/></linearGradient>`
    + noise('rk2', 0.09, 3, seed + 5, '0 0 0 0.55 0', '#000000')
    + `<filter id="seam" x="0" y="0" width="100%" height="100%" color-interpolation-filters="sRGB"><feTurbulence type="turbulence" baseFrequency="0.03 0.05" numOctaves="2" seed="${seed + 9}"/>`
    + `<feColorMatrix type="matrix" values="0 0 0 0 ${rgb01(c[1]).join(' 0 0 0 0 ')} -14 0 0 0 1.25"/></filter>`
    + `</defs>`
    + full('fill="url(#sky)"')
    // brilho da erupção iluminando o céu e a pluma de cinzas
    + `<ellipse cx="${cx}" cy="${top - 40}" rx="190" ry="150" fill="${c[1]}" opacity=".35" filter="url(#vb2)"/>`
    + `<g filter="url(#ash)" fill="url(#plume)">${puffs}</g>`
    + `<path d="${ridge}" fill="${mix(c[0], '#000000', 0.3)}" opacity=".9"/>`
    + full('fill="url(#crat)" style="mix-blend-mode:screen"')
    // cone
    + `<path d="${cone}" fill="url(#rock)"/>`
    + `<g clip-path="url(#cone)">${full('filter="url(#rk2)"')}<g style="mix-blend-mode:screen" opacity=".45">${full('filter="url(#seam)"')}</g>${full('fill="url(#rockHeat)" style="mix-blend-mode:screen"')}`
    + `<g fill="none" stroke-linecap="round" stroke-linejoin="round" style="mix-blend-mode:screen">${lava}</g></g>`
    // boca da cratera
    + `<ellipse cx="${cx}" cy="${top + 1}" rx="${lip + 6}" ry="7" fill="${c[1]}" filter="url(#vb)"/>`
    + `<ellipse cx="${cx}" cy="${top}" rx="${lip - 2}" ry="4.5" fill="${c[2]}"/><ellipse cx="${cx}" cy="${top - 1}" rx="${lip - 12}" ry="2.2" fill="${c[3]}"/>`
    // jato de lava subindo da cratera
    + `<path d="M${cx - 9} ${top} Q${cx - 4} ${top - 50} ${cx - 14} ${top - 95} Q${cx} ${top - 70} ${cx + 6} ${top - 110} Q${cx + 8} ${top - 55} ${cx + 10} ${top} Z" fill="${c[2]}" opacity=".85" filter="url(#vb)"/>`
    + `<path d="M${cx - 4} ${top} Q${cx - 2} ${top - 40} ${cx - 6} ${top - 70} Q${cx + 3} ${top - 45} ${cx + 5} ${top} Z" fill="${c[3]}" opacity=".9"/>`
    + `<g filter="url(#vb)" opacity=".8">${bombs}</g>${bombs}`
    // lago de lava e calor na base (atrás da placa do nome)
    + `<rect y="${H * 0.72}" width="${W}" height="${H * 0.28}" fill="url(#pool)" style="mix-blend-mode:screen"/>`
    + full('fill="url(#vig)" opacity=".55"');
}

/** Pérola: nácar iridescente em camadas + pérolas com reflexo. */
function nacre(c, r) {
  let orbs = '';
  for (let i = 0; i < 9; i++) { const x = r() * W, y = r() * H, s = 6 + r() * 16; orbs += `<circle cx="${f1(x)}" cy="${f1(y)}" r="${f1(s)}" fill="url(#orb)" opacity="${(0.5 + r() * 0.4).toFixed(2)}"/>`; }
  let lines = '';
  for (let i = 0; i < 18; i++) { const y = i * 28 - 20; lines += `<path d="M-10 ${y}C${W * 0.3} ${y - 30} ${W * 0.7} ${y + 40} ${W + 10} ${y}" />`; }
  return pearl(c, r) + `<defs><radialGradient id="orb" cx=".35" cy=".3" r=".7"><stop offset="0" stop-color="#fff"/><stop offset=".45" stop-color="${c[0]}"/><stop offset=".85" stop-color="${c[1]}"/><stop offset="1" stop-color="#8a7f8f" stop-opacity=".6"/></radialGradient></defs>`
    + `<g fill="none" stroke="url(#opal)" stroke-opacity=".35" stroke-width="1.2">${lines}</g>${orbs}`;
}

/** Gama: núcleo radioativo, colmeia e arcos elétricos. */
function gammaPro(c, r, seed) {
  let arcs = '';
  for (let i = 0; i < 6; i++) {
    let x = W / 2, y = H * 0.36; const ang = r() * Math.PI * 2; let d = `M${x} ${y}`;
    for (let k = 0; k < 9; k++) { x += Math.cos(ang) * 22 + (r() - 0.5) * 26; y += Math.sin(ang) * 22 + (r() - 0.5) * 26; d += `L${f1(x)} ${f1(y)}`; }
    arcs += `<path d="${d}"/>`;
  }
  return gamma(c, r, seed) + `<defs><filter id="ga" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="2.4"/></filter></defs>`
    + `<g fill="none" stroke="${c[3]}" stroke-linejoin="round"><g filter="url(#ga)" stroke-width="4" opacity=".7">${arcs}</g><g stroke-width="1.1">${arcs}</g></g>`;
}

/** Kintsugi: cerâmica esmaltada com ondas (seigaiha) e fios de ouro. */
function kintsugiPro(c, r, seed) {
  let wav = '';
  const s = 26;
  for (let y = 0, row = 0; y < H + s; y += s / 2, row++) for (let x = (row % 2) * s / 2; x < W + s; x += s) {
    for (let k = 3; k >= 1; k--) wav += `<path d="M${f1(x - s * k / 6)} ${f1(y)}A${f1(s * k / 6)} ${f1(s * k / 6)} 0 0 1 ${f1(x + s * k / 6)} ${f1(y)}"/>`;
  }
  return full(`fill="${c[0]}"`) + `<g fill="none" stroke="${c[1]}" stroke-width="1.1" opacity=".55">${wav}</g>` + kintsugi([c[0], c[1], c[2], c[3]], r, seed).replace(full(`fill="${c[0]}"`), '');
}

/** Invicto: armadura de placas biseladas em escamas, com rebites. */
function armor(c, r) {
  let pl = '';
  const w = 64, hh = 46;
  for (let row = -1; row < H / hh + 1; row++) for (let col = -1; col < W / w + 1; col++) {
    const x = col * w + (row % 2) * w / 2, y = row * hh;
    const d = `M${x} ${y}L${x + w / 2} ${y - 10}L${x + w} ${y}L${x + w} ${y + hh * 0.7}L${x + w / 2} ${y + hh + 8}L${x} ${y + hh * 0.7}Z`;
    pl += `<path d="${d}" fill="url(#ar)"/><path d="M${x + 4} ${y + 2}L${x + w / 2} ${y - 6}L${x + w - 4} ${y + 2}" fill="none" stroke="${c[3]}" stroke-opacity=".55" stroke-width="1.1"/>`
      + `<circle cx="${x + w / 2}" cy="${y + 6}" r="1.8" fill="${c[3]}" opacity=".8"/>`;
  }
  return `<defs><linearGradient id="ar" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${c[2]}"/><stop offset=".45" stop-color="${c[1]}"/><stop offset="1" stop-color="${c[0]}"/></linearGradient></defs>`
    + full(`fill="${c[0]}"`) + `<g stroke="${c[0]}" stroke-width="1.4">${pl}</g>` + full('fill="url(#sheen)"') + full('fill="url(#vig)"');
}

/** Reescrito (retrô): papel envelhecido, raios de sol impressos, retícula e duas faixas. */
function retroPrint(c, r, seed) {
  let rays = '';
  for (let i = 0; i < 24; i++) { const a = (i / 24) * Math.PI * 2, a2 = a + Math.PI / 24, R = 600, ox = W / 2, oy = H * 0.42; rays += `<path d="M${ox} ${oy}L${f1(ox + Math.cos(a) * R)} ${f1(oy + Math.sin(a) * R)}L${f1(ox + Math.cos(a2) * R)} ${f1(oy + Math.sin(a2) * R)}Z"/>`; }
  return full(`fill="${c[0]}"`) + `<g fill="${c[1]}">${rays}</g>`
    + `<circle cx="${W / 2}" cy="${H * 0.42}" r="${W * 0.36}" fill="${c[2]}" opacity=".9"/><circle cx="${W / 2}" cy="${H * 0.42}" r="${W * 0.36 - 6}" fill="none" stroke="${c[0]}" stroke-width="2.5"/>`
    + `<path d="M0 ${H * 0.66}H${W}V${H * 0.7}H0ZM0 ${H * 0.72}H${W}V${H * 0.735}H0Z" fill="${c[3]}"/>`
    + paper([c[0], c[1], c[3]], r, seed).replace(full(`fill="${c[0]}"`), '');
}

/** Espetáculo: palco escuro, três holofotes cruzados, fumaça e estrelas. */
function spotlight(c, r, seed) {
  const beam = (x, ang, col) => `<path d="M${x} -10L${f1(x + Math.tan(ang - 0.18) * H)} ${H + 10}L${f1(x + Math.tan(ang + 0.18) * H)} ${H + 10}Z" fill="url(#sb${col})"/>`;
  let st = '';
  for (let i = 0; i < 50; i++) st += `<circle cx="${f1(r() * W)}" cy="${f1(r() * H * 0.5)}" r="${(0.3 + r() * 1).toFixed(2)}" fill="#fff" opacity="${(0.3 + r() * 0.6).toFixed(2)}"/>`;
  return `<defs>${[2, 3].map((k) => `<linearGradient id="sb${k}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${c[k]}" stop-opacity=".75"/><stop offset="1" stop-color="${c[k]}" stop-opacity="0"/></linearGradient>`).join('')}`
    + `${noise('smk', 0.012, 4, seed, '0 0 0 0.5 -0.05', c[3])}<radialGradient id="fl" cx=".5" cy="1" r=".6"><stop offset="0" stop-color="${c[2]}" stop-opacity=".6"/><stop offset="1" stop-color="${c[2]}" stop-opacity="0"/></radialGradient></defs>`
    + full(`fill="${c[0]}"`) + st + `<g style="mix-blend-mode:screen">${beam(W * 0.15, 0.35, 2)}${beam(W * 0.85, -0.35, 2)}${beam(W * 0.5, 0, 3)}</g>`
    + full('filter="url(#smk)" opacity=".35"') + full('fill="url(#fl)"') + full('fill="url(#vig)"');
}

/** Mítico: geometria sagrada — círculos concêntricos, estrelas de 7 pontas e marcas rúnicas. */
function mythic(c) {
  const cx = W / 2, cy = H * 0.4;
  const star = (R, k, n = 7) => Array.from({ length: n }, (_, i) => { const a = (i * k / n) * Math.PI * 2 - Math.PI / 2; return `${i ? 'L' : 'M'}${f1(cx + Math.cos(a) * R)} ${f1(cy + Math.sin(a) * R)}`; }).join('') + 'Z';
  let ticks = '';
  for (let i = 0; i < 56; i++) { const a = (i / 56) * Math.PI * 2, R1 = 128, R2 = i % 4 ? 134 : 142; ticks += `<path d="M${f1(cx + Math.cos(a) * R1)} ${f1(cy + Math.sin(a) * R1)}L${f1(cx + Math.cos(a) * R2)} ${f1(cy + Math.sin(a) * R2)}"/>`; }
  return `<defs><radialGradient id="my" cx=".5" cy=".4" r=".7">${stopsOf([c[1], c[0]])}</radialGradient><filter id="mg" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="3"/></filter></defs>`
    + full('fill="url(#my)"')
    + `<g fill="none" stroke="${c[3]}"><g filter="url(#mg)" opacity=".6" stroke-width="3"><circle cx="${cx}" cy="${cy}" r="120"/><path d="${star(120, 3)}"/></g>`
    + `<g stroke-width="1.1" opacity=".85"><circle cx="${cx}" cy="${cy}" r="120"/><circle cx="${cx}" cy="${cy}" r="146"/><circle cx="${cx}" cy="${cy}" r="66"/><path d="${star(120, 3)}"/><path d="${star(120, 2)}" opacity=".6"/><path d="${star(66, 3, 5)}" opacity=".7"/></g>`
    + `<g stroke-width="1" opacity=".7">${ticks}</g></g><circle cx="${cx}" cy="${cy}" r="210" fill="none" stroke="${c[2]}" stroke-opacity=".25" stroke-width="18"/>` + full('fill="url(#vig)"');
}

/** Série GOAT: mármore negro com veios de ouro. */
function marble(c, r, seed) {
  const [R, G, B] = rgb01(c[2]);
  return `<defs><filter id="vn" x="0" y="0" width="100%" height="100%"><feTurbulence type="turbulence" baseFrequency="0.006 0.014" numOctaves="5" seed="${seed}"/>`
    + `<feColorMatrix type="matrix" values="0 0 0 0 ${R} 0 0 0 0 ${G} 0 0 0 0 ${B} -12 0 0 0 1.15"/></filter>`
    + `<filter id="vw" x="0" y="0" width="100%" height="100%"><feTurbulence type="turbulence" baseFrequency="0.01 0.02" numOctaves="4" seed="${seed + 5}"/>`
    + `<feColorMatrix type="matrix" values="0 0 0 0 1 0 0 0 0 1 0 0 0 0 1 -10 0 0 0 0.9"/></filter>${noise('mc', 0.02, 4, seed + 9, '0 0 0 0.35 0', c[1])}</defs>`
    + full(`fill="${c[0]}"`) + full('filter="url(#mc)"') + full('filter="url(#vw)" opacity=".18"') + full('filter="url(#vn)"') + full('fill="url(#sheen)"') + full('fill="url(#vig)"');
}

/** Concentrado: anéis de alvo e linhas de velocidade convergindo para o jogador. */
function focusRings(c, r) {
  const cx = W / 2, cy = H * 0.38;
  let sl = '';
  for (let i = 0; i < 90; i++) { const a = r() * Math.PI * 2, d1 = 70 + r() * 60, d2 = d1 + 80 + r() * 260; sl += `<path d="M${f1(cx + Math.cos(a) * d1)} ${f1(cy + Math.sin(a) * d1)}L${f1(cx + Math.cos(a) * d2)} ${f1(cy + Math.sin(a) * d2)}" stroke-width="${(0.4 + r() * 1.6).toFixed(2)}" opacity="${(0.15 + r() * 0.5).toFixed(2)}"/>`; }
  let rings = '';
  for (let i = 1; i <= 7; i++) rings += `<circle cx="${cx}" cy="${cy}" r="${i * 34}" stroke-width="${i % 2 ? 1.6 : 0.6}" stroke-dasharray="${i % 3 === 0 ? '4 6' : 'none'}"/>`;
  return `<defs><radialGradient id="fc" cx=".5" cy=".38" r=".7">${stopsOf([c[1], c[0], c[0]])}</radialGradient></defs>`
    + full('fill="url(#fc)"') + `<g stroke="${c[3]}">${sl}</g><g fill="none" stroke="${c[2]}" opacity=".6">${rings}</g>` + full('fill="url(#vig)"');
}

/** Joias escondidas: caverna escura, gemas brilhando nos cantos e feixes de luz. */
function hiddenGem(c, r, seed) {
  const cluster = (x, y, n) => {
    let g = '';
    for (let i = 0; i < n; i++) {
      const gx = x + (r() - 0.5) * 70, gy = y + (r() - 0.5) * 50, s = 8 + r() * 18, a = (r() - 0.5) * 0.8;
      const P = (dx, dy) => `${f1(gx + dx * Math.cos(a) - dy * Math.sin(a))},${f1(gy + dx * Math.sin(a) + dy * Math.cos(a))}`;
      g += `<polygon points="${P(0, -s)} ${P(s * 0.4, 0)} ${P(0, s * 0.3)}" fill="${c[3]}"/><polygon points="${P(0, -s)} ${P(-s * 0.4, 0)} ${P(0, s * 0.3)}" fill="${c[2]}"/>`;
    }
    return g;
  };
  return `<defs>${noise('rock', 0.03, 4, seed, '0 0 0 0.6 0', c[1])}<filter id="hg" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="6"/></filter>`
    + `<linearGradient id="sh" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${c[3]}" stop-opacity=".3"/><stop offset="1" stop-color="${c[3]}" stop-opacity="0"/></linearGradient></defs>`
    + full(`fill="${c[0]}"`) + full('filter="url(#rock)"')
    + `<path d="M${W * 0.4} -10L${W * 0.1} ${H}H${W * 0.35}L${W * 0.55} -10Z" fill="url(#sh)" style="mix-blend-mode:screen"/>`
    + `<g filter="url(#hg)" opacity=".8">${cluster(30, H * 0.9, 5)}${cluster(W - 30, H * 0.15, 4)}</g>${cluster(30, H * 0.9, 7)}${cluster(W - 30, H * 0.15, 6)}${cluster(W - 20, H * 0.75, 3)}` + full('fill="url(#vig)"');
}

/** Joias selvagens: gema facetada rasgada por marcas de garra luminosas. */
function clawGem(c, r, seed) {
  let cl = '';
  for (let i = 0; i < 3; i++) { const x = W * 0.25 + i * 42; cl += `<path d="M${x} ${H * 0.05}C${x + 30} ${H * 0.3} ${x + 40} ${H * 0.5} ${x + 20} ${H * 0.78}C${x + 34} ${H * 0.5} ${x + 22} ${H * 0.3} ${x} ${H * 0.05}Z"/>`; }
  return facets(c, r, seed, { cols: 5, rows: 8, contrast: 1.6, edge: 0.4 })
    + `<defs><filter id="cg" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="4"/></filter></defs>`
    + `<g fill="${c[3]}"><g filter="url(#cg)" opacity=".9">${cl}</g><g opacity=".95">${cl}</g></g>` + full('fill="url(#vig)"');
}

/** Joias do jogo: gema facetada com as linhas da quadra (garrafão, círculo e arco de 3). */
function courtGem(c, r, seed) {
  const cx = W / 2, by = H * 0.98;
  return facets(c, r, seed, { cols: 6, rows: 9, contrast: 1.2, edge: 0.3 })
    + `<g fill="none" stroke="${c[3]}" stroke-opacity=".5" stroke-width="2.2">`
    + `<path d="M${cx - 52} ${by}V${by - 170}H${cx + 52}V${by}"/><circle cx="${cx}" cy="${by - 170}" r="52"/>`
    + `<path d="M${cx - 150} ${by}V${by - 90}A150 150 0 0 1 ${cx + 150} ${by - 90}V${by}"/><circle cx="${cx}" cy="${by - 14}" r="9"/><path d="M${cx - 26} ${by - 4}H${cx + 26}"/></g>`
    + full('fill="url(#vig)"');
}

/** Grandeza: art déco — leques concêntricos, linhas verticais douradas e degraus. */
function artDeco(c) {
  let fan = '';
  for (let i = 1; i <= 9; i++) fan += `<path d="M${W / 2 - i * 22} ${H}A${i * 22} ${i * 22} 0 0 1 ${W / 2 + i * 22} ${H}"/>`;
  let rays = '';
  for (let i = 0; i < 13; i++) { const a = Math.PI + (i / 12) * Math.PI; rays += `<path d="M${W / 2} ${H}L${f1(W / 2 + Math.cos(a) * 220)} ${f1(H + Math.sin(a) * 220)}"/>`; }
  let lines = '';
  for (let i = 0; i < 9; i++) { const x = 18 + i * 8; lines += `<path d="M${x} 0V${H * 0.55}M${W - x} 0V${H * 0.55}"/>`; }
  const zig = `M0 ${H * 0.2}H40V${H * 0.12}H70V${H * 0.05}H${W - 70}V${H * 0.12}H${W - 40}V${H * 0.2}H${W}`;
  return `<defs><linearGradient id="dc" x1="0" y1="0" x2="0" y2="1">${stopsOf([c[0], c[1]])}</linearGradient></defs>`
    + full('fill="url(#dc)"') + `<g fill="none" stroke="${c[2]}" stroke-width="1.4" opacity=".8">${fan}${rays}</g>`
    + `<g stroke="${c[2]}" stroke-width=".8" opacity=".55">${lines}</g><path d="${zig}" fill="none" stroke="${c[3]}" stroke-width="1.6"/>` + full('fill="url(#vig)" opacity=".8"');
}

/** Agente livre: mapa topográfico (curvas de nível) e rota tracejada. */
function topo(c, r) {
  let lines = '';
  for (const [cx, cy] of [[W * 0.25, H * 0.25], [W * 0.8, H * 0.6], [W * 0.3, H * 0.85]]) {
    const wob = Array.from({ length: 20 }, () => r());
    for (let i = 1; i <= 11; i++) {
      const R = i * 15;
      const pts = Array.from({ length: 20 }, (_, k) => { const a = (k / 20) * Math.PI * 2; const d = R * (0.8 + wob[k] * 0.4); return [cx + Math.cos(a) * d, cy + Math.sin(a) * d]; });
      lines += `<path d="M${pts.map((p) => p.map(f1).join(' ')).join('L')}Z" stroke-width="${i % 5 === 0 ? 1.4 : 0.6}"/>`;
    }
  }
  return full(`fill="${c[0]}"`) + `<g fill="none" stroke="${c[2]}" stroke-opacity=".55" stroke-linejoin="round">${lines}</g>`
    + `<path d="M${W * 0.1} ${H * 0.95}C${W * 0.4} ${H * 0.7} ${W * 0.2} ${H * 0.4} ${W * 0.6} ${H * 0.3}S${W * 0.9} ${H * 0.08} ${W * 0.95} ${H * 0.04}" fill="none" stroke="${c[3]}" stroke-width="2" stroke-dasharray="6 5"/>`
    + full('fill="url(#vig)"');
}

/** Recompensa: confete, fitas e brilho de troféu. */
function confettiReward(c, r) {
  let cf = '';
  const pal = [c[2], c[3], '#ffffff', '#ffd76a'];
  for (let i = 0; i < 80; i++) { const x = r() * W, y = r() * H, w = 3 + r() * 6, hh = 6 + r() * 9; cf += `<rect x="${f1(x)}" y="${f1(y)}" width="${f1(w)}" height="${f1(hh)}" fill="${pal[i % 4]}" opacity="${(0.5 + r() * 0.5).toFixed(2)}" transform="rotate(${f1(r() * 180)} ${f1(x)} ${f1(y)})"/>`; }
  let rib = '';
  for (let i = 0; i < 4; i++) { const y = r() * H; rib += `<path d="M-10 ${f1(y)}C${W * 0.3} ${f1(y - 60)} ${W * 0.6} ${f1(y + 80)} ${W + 10} ${f1(y + 10)}" stroke="${pal[i % 2]}" stroke-width="${f1(3 + r() * 4)}" opacity=".45"/>`; }
  return `<defs><radialGradient id="tr" cx=".5" cy=".38" r=".7">${stopsOf([c[2], c[1], c[0]])}</radialGradient></defs>`
    + full('fill="url(#tr)"') + `<g fill="none">${rib}</g>${cf}` + full('fill="url(#vig)"');
}

const KINDS = {
  pixelPro, voidSpiral, opal, arena, goldBurst,
  goldPlate, emeraldCut, caustics, crystalColumns, geode, brilliant, shatter, magmaPro, volcano, nacre, gammaPro, kintsugiPro, armor,
  retroPrint, spotlight, mythic, marble, focusRings, hiddenGem, clawGem, courtGem, artDeco, topo, confettiReward,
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
