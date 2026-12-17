// Direção de arte das embalagens (Fase 2, parte 5 do rebranding). Gera artes SVG próprias e a página de
// comparação em brand/embalagens/. NADA é aplicado ao jogo antes da aprovação.
//   node scripts/pack-art.mjs
// Skills: frontend-design e ui-ux-pro-max (canvas-design e impeccable não estão instaladas nesta sessão).
// Tudo é desenho próprio: silhueta de embalagem selada, materiais por geometria gerada com semente fixa
// (facetas, estilhaços, fragmentos) e por filtros SVG (escovado, nuvem, perolado). Sem imagens de terceiros.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'brand', 'embalagens');
fs.mkdirSync(path.join(OUT, 'svg'), { recursive: true });

// ------------------------------------------------------------------ utilidades
const W = 300, H = 480;
function rng(seed) { let a = 0; for (const ch of String(seed)) a = (a * 31 + ch.charCodeAt(0)) >>> 0; return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const mix = (a, b, t) => { const A = hex(a), B = hex(b); return `rgb(${A.map((v, i) => Math.round(v + (B[i] - v) * t)).join(',')})`; };
const pts = (p) => p.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
// silhueta: embalagem selada com dentes em cima e embaixo e laterais levemente côncavas
const TEETH = 22;
function silhouette() {
  const t = 9, step = W / TEETH;
  let d = `M0 ${t}`;
  for (let i = 0; i < TEETH; i++) d += ` L${(i + 0.5) * step} 0 L${(i + 1) * step} ${t}`;
  d += ` C${W - 4} ${H * 0.3} ${W - 4} ${H * 0.7} ${W} ${H - t}`;
  for (let i = TEETH; i > 0; i--) d += ` L${(i - 0.5) * step} ${H} L${(i - 1) * step} ${H - t}`;
  d += ` C4 ${H * 0.7} 4 ${H * 0.3} 0 ${t} Z`;
  return d;
}
const SIL = silhouette();

// ------------------------------------------------------------------ materiais (por categoria)
// cada um devolve conteúdo SVG que preenche 0..W x 0..H (é recortado pela silhueta)
function facets(r, ramp, { cols = 6, rows = 9, jitter = 0.42, light = [-0.6, -0.8] } = {}) {
  const cw = W / cols, ch = H / rows, g = [];
  for (let y = 0; y <= rows; y++) { g.push([]); for (let x = 0; x <= cols; x++) {
    const edge = x === 0 || y === 0 || x === cols || y === rows;
    g[y].push([x * cw + (edge ? 0 : (r() - 0.5) * cw * jitter * 2), y * ch + (edge ? 0 : (r() - 0.5) * ch * jitter * 2)]); } }
  let out = '';
  for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
    const a = g[y][x], b = g[y][x + 1], c = g[y + 1][x + 1], d = g[y + 1][x];
    for (const tri of (r() > 0.5 ? [[a, b, c], [a, c, d]] : [[a, b, d], [b, c, d]])) {
      const cx = (tri[0][0] + tri[1][0] + tri[2][0]) / 3, cy = (tri[0][1] + tri[1][1] + tri[2][1]) / 3;
      // luz: mais clara para o canto da fonte de luz, com variação por faceta (cristal lapidado)
      const l = Math.max(0, Math.min(1, 0.5 + light[0] * (cx / W - 0.5) + light[1] * (cy / H - 0.5) + (r() - 0.5) * 0.55));
      const i = Math.min(ramp.length - 2, Math.floor(l * (ramp.length - 1)));
      out += `<polygon points="${pts(tri)}" fill="${mix(ramp[i], ramp[i + 1], l * (ramp.length - 1) - i)}" stroke="${mix(ramp[i], '#ffffff', 0.12)}" stroke-width=".4"/>`;
    }
  }
  return out;
}
function shards(r, ramp, { n = 34, ox = W * 1.15, oy = -60, sharp = 0.09, a0 = Math.PI * 0.5, span = Math.PI * 0.62 } = {}) {
  let out = `<rect width="${W}" height="${H}" fill="${ramp[0]}"/>`;
  for (let i = 0; i < n; i++) {
    const ang = a0 + (i / n) * span + (r() - 0.5) * 0.08, len = 420 + r() * 260, wd = sharp * (0.4 + r());
    const p1 = [ox + Math.cos(ang - wd) * 30, oy + Math.sin(ang - wd) * 30], p2 = [ox + Math.cos(ang) * len, oy + Math.sin(ang) * len], p3 = [ox + Math.cos(ang + wd) * 60, oy + Math.sin(ang + wd) * 60];
    const l = r(), j = Math.min(ramp.length - 2, Math.floor(l * (ramp.length - 1)));
    out += `<polygon points="${pts([p1, p2, p3])}" fill="${mix(ramp[j], ramp[j + 1], r())}" opacity="${(0.55 + r() * 0.45).toFixed(2)}"/>`;
  }
  return out;
}
function fragments(r, base, edge, { cols = 5, rows = 8, glow = false } = {}) {
  const cw = W / cols, ch = H / rows;
  let out = `<rect width="${W}" height="${H}" fill="${base[0]}"/>`;
  for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
    const j = () => (r() - 0.5) * 0.5;
    const poly = [[x + j() * 0.6, y + j() * 0.6], [x + 1 + j() * 0.6, y + j() * 0.6], [x + 1 + j() * 0.6, y + 1 + j() * 0.6], [x + j() * 0.6, y + 1 + j() * 0.6]]
      .map(([a, b]) => [a * cw, b * ch]);
    const inset = 3.2;
    const cx = poly.reduce((s, p) => s + p[0], 0) / 4, cy = poly.reduce((s, p) => s + p[1], 0) / 4;
    const shrunk = poly.map(([a, b]) => [a + (cx - a) * (inset / cw), b + (cy - b) * (inset / ch)]);
    out += `<polygon points="${pts(shrunk)}" fill="${mix(base[1], base[2], r())}"/>`;
  }
  // fendas entre os fragmentos: a cor de "borda" (lava no magma, metal na antimatéria) aparece pelas frestas
  return glow ? `<rect width="${W}" height="${H}" fill="${edge}" filter="url(#glow)"/>${out.replace(`fill="${base[0]}"`, 'fill="none"')}` : out.replace(`fill="${base[0]}"`, `fill="${edge}"`);
}
const turb = (id, freq, oct, seed, table, extra = '') => `<filter id="${id}" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency="${freq}" numOctaves="${oct}" seed="${seed}"/>
  <feColorMatrix type="saturate" values="0"/><feComponentTransfer>${table}</feComponentTransfer>${extra}</filter>`;
const tableOf = (colors) => ['R', 'G', 'B'].map((c, k) => `<feFunc${c} type="table" tableValues="${colors.map((h) => (hex(h)[k] / 255).toFixed(3)).join(' ')}"/>`).join('') + '<feFuncA type="table" tableValues="1 1"/>';

const CATS = {
  basico: { name: 'Básico', note: 'Ouro escovado: fibras horizontais finas, como metal lixado, sem reflexo de vidro.', pal: ['#3a2b10', '#9c7a2c', '#e3c36b', '#fff1c4'],
    art: () => `<rect width="${W}" height="${H}" fill="#9c7222"/><rect width="${W}" height="${H}" filter="url(#brushed)" opacity=".5"/><rect width="${W}" height="${H * 0.45}" fill="#fff4cf" opacity=".12"/>`, defs: turb('brushed', '0.002 0.42', 2, 7, tableOf(['#3f2b08', '#6b4c12', '#9a6e1f', '#c79438', '#e2b75a', '#9a6e1f', '#5a3f0e'])) },
  esmeralda: { name: 'Esmeralda', note: 'Geometria mineral: facetas lapidadas em verdes profundos, com luz vindo do alto à esquerda.', pal: ['#031c12', '#0b6b44', '#22c58b', '#c9f7e2'],
    art: (r) => facets(r, ['#021a10', '#07422b', '#0e7d50', '#2bd394', '#bff5df'], { cols: 5, rows: 8 }) },
  safira: { name: 'Safira', note: 'Estrutura cristalina: estilhaços longos saindo de um ponto fora da embalagem.', pal: ['#040f2e', '#1746a8', '#4f8cff', '#dbe8ff'],
    art: (r) => shards(r, ['#04102c', '#0d2e7a', '#1e5be0', '#6fa4ff', '#e2edff'], { n: 40 }) },
  rubi: { name: 'Rubi', note: 'Carmesim angular: lâminas agressivas cruzando a frente em diagonal baixa.', pal: ['#1c0207', '#7a0a22', '#e2254f', '#ffd0db'],
    art: (r) => shards(r, ['#16020a', '#5d0618', '#b5133a', '#ff4f74', '#ffd6df'], { n: 30, ox: -40, oy: H + 30, sharp: 0.07, a0: -Math.PI * 0.5, span: Math.PI * 0.5 }) },
  ametista: { name: 'Ametista', note: 'Superfícies violetas facetadas, maiores e mais calmas que a Esmeralda.', pal: ['#140733', '#4b1fa8', '#9b6bff', '#eadcff'],
    art: (r) => facets(r, ['#12062e', '#341287', '#6a3de0', '#b48cff', '#f0e6ff'], { cols: 4, rows: 6, jitter: 0.32 }) },
  diamante: { name: 'Diamante', note: 'Prata e azul glacial: facetas pequenas e muito contrastadas, como gelo.', pal: ['#0b2530', '#5aa9c4', '#c8f2ff', '#ffffff'],
    art: (r) => facets(r, ['#0a2430', '#2d6f86', '#8fd6ec', '#e3fbff', '#ffffff'], { cols: 7, rows: 11, jitter: 0.46 }) },
  diamante_rosa: { name: 'Diamante Rosa', note: 'Cristal rosado com uma faixa de cromo atravessando: contraste de pedra e metal.', pal: ['#3a0822', '#c2407e', '#ffb6d9', '#f4f4f8'],
    art: (r) => facets(r, ['#33061e', '#8a1c52', '#e0589a', '#ffb8da', '#fff0f7'], { cols: 6, rows: 9 }) + `<rect x="-40" y="${H * 0.56}" width="${W + 80}" height="46" transform="rotate(-11 ${W / 2} ${H / 2})" filter="url(#chrome)"/>`,
    defs: turb('chrome', '0.02 0.3', 2, 3, tableOf(['#5f6470', '#f4f6fa', '#8b919e', '#ffffff', '#6a707c'])) },
  nebulosa: { name: 'Nebulosa', note: 'Composição cósmica: nuvem de gás em camadas e poucas estrelas com tamanhos diferentes, nunca uma grade de estrelas.', pal: ['#07031a', '#3a1d8c', '#c04fd6', '#ffd0fa'],
    art: (r) => `<rect width="${W}" height="${H}" fill="#06031a"/><rect width="${W}" height="${H}" filter="url(#nebula)" opacity=".95"/>`
      + Array.from({ length: 26 }, () => `<circle cx="${(r() * W).toFixed(0)}" cy="${(r() * H).toFixed(0)}" r="${(r() ** 3 * 1.8 + 0.3).toFixed(2)}" fill="#fff" opacity="${(0.4 + r() * 0.6).toFixed(2)}"/>`).join(''),
    defs: turb('nebula', '0.006', 5, 11, tableOf(['#05021a', '#05021a', '#05021a', '#24106a', '#7a2fc0', '#e061c9', '#ffd8f6'])) },
  antimateria: { name: 'Antimatéria', note: 'Obsidiana quebrada: placas pretas separadas por frestas de metal frio.', pal: ['#030405', '#14181d', '#2c333c', '#6ee7d8'],
    art: (r) => fragments(r, ['#030405', '#0c0f13', '#232a33'], '#3fd1c0', { cols: 4, rows: 7 }) },
  magma: { name: 'Magma', note: 'Rocha vulcânica: placas escuras com lava acesa nas frestas.', pal: ['#120804', '#2a1a12', '#ff6a1a', '#ffd38a'],
    art: (r) => fragments(r, ['#120804', '#1d130e', '#3a2a20'], '#ff6a1a', { cols: 4, rows: 7, glow: true }),
    defs: '<filter id="glow" x="-10%" y="-10%" width="120%" height="120%"><feTurbulence type="fractalNoise" baseFrequency="0.02" numOctaves="2" seed="5"/><feColorMatrix type="matrix" values="0 0 0 0 1  0 0 0 0 .35  0 0 0 0 .05  0 0 0 1.4 -.2"/></filter>' },
  pixel: { name: 'Pixel', note: 'Linguagem digital: grade de pixels com um degradê quantizado e alguns pixels fora do lugar.', pal: ['#0b0f2a', '#2f6bff', '#00e0c7', '#ff3df0'],
    art: (r) => { const s = 20; let o = `<rect width="${W}" height="${H}" fill="#0b0f2a"/>`; const ramp = ['#0b0f2a', '#1d2a7a', '#2f6bff', '#00e0c7', '#ff3df0'];
      for (let y = 0; y < H; y += s) for (let x = 0; x < W; x += s) { const v = Math.max(0, Math.min(0.999, (x / W) * 0.45 + (1 - y / H) * 0.55 + (r() - 0.5) * 0.25)); o += `<rect x="${x}" y="${y}" width="${s - 2}" height="${s - 2}" fill="${ramp[Math.floor(v * ramp.length)]}"/>`; } return o; } },
  perola: { name: 'Pérola', note: 'Superfície perolada: brilho suave que muda de tom (creme, rosa, azul claro) sem pontos de luz duros.', pal: ['#efe9e1', '#f6d9e4', '#d8e8f5', '#ffffff'],
    art: () => `<rect width="${W}" height="${H}" filter="url(#pearl)"/>`, defs: turb('pearl', '0.006 0.02', 3, 9, tableOf(['#cfc2b2', '#efbfd6', '#fff6ea', '#b3d0ec', '#e6d6c2', '#f7e6f0'])) },
  gama: { name: 'Gama', note: 'Geometria abstrata: arcos e triângulos de proporções simples, como um cartaz suíço esportivo.', pal: ['#0d0d10', '#f2f0ea', '#ff4b2b', '#1f6bff'],
    art: () => `<rect width="${W}" height="${H}" fill="#f2f0ea"/><circle cx="${W}" cy="${H * 0.3}" r="170" fill="#ff4b2b"/><polygon points="0,${H} ${W * 0.75},${H} 0,${H * 0.42}" fill="#0d0d10"/>
      <circle cx="${W * 0.32}" cy="${H * 0.58}" r="54" fill="#1f6bff"/><rect x="${W * 0.55}" y="${H * 0.6}" width="16" height="${H * 0.4}" fill="#0d0d10"/>` },
  kintsugi: { name: 'Kintsugi', note: 'Cerâmica escura consertada com ouro: as linhas douradas seguem as rachaduras.', pal: ['#1b1d22', '#3a3d44', '#c9a24a', '#f7e3a3'],
    art: (r) => { let o = `<rect width="${W}" height="${H}" filter="url(#ceramic)"/>`; for (let k = 0; k < 4; k++) { let x = r() * W, y = 0; let d = `M${x.toFixed(1)} 0`; while (y < H) { y += 30 + r() * 50; x += (r() - 0.5) * 90; d += ` L${x.toFixed(1)} ${y.toFixed(1)}`; } o += `<path d="${d}" fill="none" stroke="#d9b45a" stroke-width="${(1.6 + r() * 2).toFixed(1)}" stroke-linejoin="round"/>`; } return o; },
    defs: turb('ceramic', '0.03', 3, 4, tableOf(['#0b0c0f', '#15171b', '#24272d', '#111316'])) },
  invicto: { name: 'Invicto', note: 'Monumental: pedra clara, a palavra em escala de estádio e uma linha de metal.', pal: ['#d9d6cf', '#9c988f', '#2a2a2a', '#b08d3c'],
    art: () => `<rect width="${W}" height="${H}" filter="url(#stone)"/><text x="${W / 2}" y="${H * 0.66}" text-anchor="middle" font-family="Barlow Condensed" font-weight="900" font-size="190" fill="#2a2a2a" opacity=".12" letter-spacing="-6">INV</text>`,
    defs: turb('stone', '0.05', 4, 2, tableOf(['#c9c5bc', '#dcd8d0', '#bdb8ae', '#d3cfc6'])) },
  goat: { name: 'GOAT', note: 'Editorial clássico: papel creme, régua fina e tipo grande como capa de revista esportiva.', pal: ['#f3ecdd', '#1a1a1a', '#8c1d18', '#c8b48a'],
    art: () => `<rect width="${W}" height="${H}" fill="#f3ecdd"/><rect width="${W}" height="${H}" filter="url(#paper)" opacity=".35"/><rect x="18" y="${H * 0.18}" width="${W - 36}" height="2" fill="#1a1a1a"/><rect x="18" y="${H * 0.82}" width="${W - 36}" height="2" fill="#1a1a1a"/>
      <text x="${W / 2}" y="${H * 0.56}" text-anchor="middle" font-family="Barlow Condensed" font-weight="900" font-size="132" fill="#1a1a1a" letter-spacing="-3">GOAT</text>
      <text x="${W / 2}" y="${H * 0.64}" text-anchor="middle" font-family="Barlow" font-weight="600" font-size="11" fill="#8c1d18" letter-spacing="5">EDIÇÃO DE COLECIONADOR</text>`,
    defs: turb('paper', '0.8', 2, 6, tableOf(['#000000', '#3a3a3a'])) },
};

// ------------------------------------------------------------------ marca: o par D R cortado (logo B)
const D = 'M8 20 H34 C46 20 52 28 52 40 V60 C52 72 46 80 34 80 H8 Z M22 33 H32 C36 33 38 35 38 40 V60 C38 65 36 67 32 67 H22 Z';
const R = 'M56 20 H80 C89 20 94 26 94 35 V42 C94 49 90 53 85 55 L95 80 H80 L72 57 H70 V80 H56 Z M70 32 H78 C80 32 81 33 81 35 V43 C81 45 80 46 78 46 H70 Z';
const mark = (id, x, y, s, color) => `<g transform="translate(${x} ${y}) scale(${s})"><mask id="m${id}"><rect x="0" y="0" width="100" height="100" fill="#fff"/><path d="M60 4 L40 96" stroke="#000" stroke-width="5"/></mask><g fill="${color}" fill-rule="evenodd" mask="url(#m${id})"><path d="${D}"/><path d="${R}"/></g></g>`;
// marca da modalidade: futebol = hexágono da bola; basquete = arco do garrafão
const sportMark = (sport, x, y, c) => sport === 'basketball'
  ? `<g transform="translate(${x} ${y})" fill="none" stroke="${c}" stroke-width="1.6"><path d="M0 12 A12 12 0 0 1 24 12"/><line x1="12" y1="0" x2="12" y2="12"/></g>`
  : `<g transform="translate(${x} ${y})" fill="none" stroke="${c}" stroke-width="1.6"><polygon points="12,0 23,6 23,18 12,24 1,18 1,6"/></g>`;

// ------------------------------------------------------------------ direções (composição da frente)
const FONT = "font-family='Barlow Condensed, Arial Narrow, sans-serif'";
const DIRS = {
  signature: { name: 'Rivals Signature', idea: 'Grafite e prata. O corte diagonal do logo vira a peça central: uma lâmina de prata atravessa a embalagem e separa a moldura grafite do material da categoria. Tipografia própria grande, alinhada à esquerda.',
    front: (k, c, sport, uid) => `<rect width="${W}" height="${H}" fill="#16181c"/>
      <clipPath id="win${uid}"><polygon points="0,${H * 0.2} ${W},${H * 0.04} ${W},${H * 0.66} 0,${H * 0.82}"/></clipPath>
      <g clip-path="url(#win${uid})">${c.html}</g>
      <polygon points="0,${H * 0.82} ${W},${H * 0.66} ${W},${H * 0.68} 0,${H * 0.84}" fill="#d4d8de"/>
      <polygon points="0,${H * 0.2} ${W},${H * 0.04} ${W},${H * 0.055} 0,${H * 0.215}" fill="#d4d8de"/>
      ${mark(uid, 22, 18, 0.42, '#e8eaee')}${sportMark(sport, W - 46, 26, '#e8eaee')}
      <text x="22" y="${H * 0.905}" ${FONT} font-weight="800" font-size="38" fill="#f2f3f5" letter-spacing=".5">${c.name.toUpperCase()}</text>
      <text x="22" y="${H * 0.95}" font-family="Barlow, sans-serif" font-size="11" fill="#9aa0aa" letter-spacing="1.5">${sport === 'basketball' ? 'BASQUETE' : 'FUTEBOL'} · DRAFT RIVALS</text>` },
  material: { name: 'Rivals Material Series', idea: 'O material é a embalagem inteira. A marca fica numa plaqueta de grafite no alto, como um selo de lote; o nome vai pequeno e espaçado embaixo, para o material falar.',
    front: (k, c, sport, uid) => `${c.html}
      <rect x="${W / 2 - 52}" y="26" width="104" height="44" rx="3" fill="#121418" opacity=".92"/>${mark(uid, W / 2 - 40, 27, 0.42, '#eef0f3')}${sportMark(sport, W / 2 + 14, 36, '#eef0f3')}
      <rect x="0" y="${H - 64}" width="${W}" height="64" fill="#0f1013" opacity=".78"/>
      <text x="${W / 2}" y="${H - 28}" text-anchor="middle" ${FONT} font-weight="700" font-size="22" fill="#f4f5f7" letter-spacing="5">${c.name.toUpperCase()}</text>` },
  street: { name: 'Rivals Street', idea: 'Cultura de quadra e arquibancada: composição assimétrica, o nome enorme na vertical sangrando a borda, etiqueta de modalidade como adesivo e retícula de impressão barata.',
    front: (k, c, sport, uid) => `${c.html}
      <pattern id="dots${uid}" width="7" height="7" patternUnits="userSpaceOnUse"><circle cx="2" cy="2" r="1.3" fill="#000" opacity=".35"/></pattern>
      <rect x="0" y="${H * 0.55}" width="${W}" height="${H * 0.45}" fill="url(#dots${uid})"/>
      <text transform="translate(${W - 18} ${H - 20}) rotate(-90)" ${FONT} font-weight="900" font-size="92" fill="#ffffff" letter-spacing="-2">${c.name.toUpperCase()}</text>
      <g transform="translate(20 ${H * 0.78}) rotate(-6)"><rect width="122" height="34" fill="#f2f0ea"/><text x="10" y="24" ${FONT} font-weight="800" font-size="19" fill="#111">${sport === 'basketball' ? 'BASQUETE' : 'FUTEBOL'}</text></g>
      ${mark(uid, 18, 22, 0.5, '#ffffff')}` },
  elite: { name: 'Rivals Elite', idea: 'Minimalismo metálico: fundo grafite quase liso, uma janela estreita mostra o material e um emblema circular com o D R. Fio de metal na moldura, nome pequeno e muito espaçado.',
    front: (k, c, sport, uid) => `<rect width="${W}" height="${H}" fill="#101114"/>
      <clipPath id="ew${uid}"><rect x="${W / 2 - 46}" y="70" width="92" height="${H - 200}" rx="46"/></clipPath><g clip-path="url(#ew${uid})">${c.html}</g>
      <rect x="14" y="20" width="${W - 28}" height="${H - 40}" fill="none" stroke="#b9bec7" stroke-width=".8"/>
      <circle cx="${W / 2}" cy="${H - 96}" r="30" fill="#101114" stroke="#cfd3da" stroke-width="1.2"/>${mark(uid, W / 2 - 21, H - 117, 0.42, '#e9ecf0')}
      <text x="${W / 2}" y="${H - 38}" text-anchor="middle" font-family="Barlow, sans-serif" font-weight="600" font-size="12" fill="#d7dbe2" letter-spacing="6">${c.name.toUpperCase()}</text>
      ${sportMark(sport, W / 2 - 12, 34, '#9aa0aa')}` },
};

let uidN = 0;
function packSvg(dirKey, catKey, sport = 'basketball', { standalone = true } = {}) {
  const c = CATS[catKey], r = rng(`${catKey}`), uid = `${dirKey}${catKey}${++uidN}`;
  const html = c.art(r).replace(/url\(#(brushed|nebula|chrome|glow|pearl|ceramic|stone|paper)\)/g, (m, id) => `url(#${id}${uid})`);
  const defs = (c.defs ?? '').replace(/id="(brushed|nebula|chrome|glow|pearl|ceramic|stone|paper)"/g, (m, id) => `id="${id}${uid}"`);
  const name = sport === 'football' && catKey === 'basico' ? 'Ouro' : c.name; // no futebol o pacote de entrada é o Ouro
  const inner = DIRS[dirKey].front(catKey, { ...c, name, html }, sport, uid);
  const body = `<defs>${defs}<clipPath id="sil${uid}"><path d="${SIL}"/></clipPath></defs>
  <g clip-path="url(#sil${uid})">${inner}</g>
  <path d="${SIL}" fill="none" stroke="rgba(0,0,0,.35)" stroke-width="1.2"/>`;
  return standalone ? `<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}"><style>@font-face{font-family:'Barlow Condensed';font-weight:900;src:url('../../../public/fonts/barlow-condensed-latin-900-normal.woff2')}@font-face{font-family:'Barlow Condensed';font-weight:800;src:url('../../../public/fonts/barlow-condensed-latin-800-normal.woff2')}@font-face{font-family:'Barlow Condensed';font-weight:700;src:url('../../../public/fonts/barlow-condensed-latin-700-normal.woff2')}</style>${body}</svg>\n`
    : `<svg viewBox="0 0 ${W} ${H}" class="pack" role="img" aria-label="${c.name}, ${DIRS[dirKey].name}">${body}</svg>`;
}

// arquivos: cada direção × cada categoria (16 × 4 = 64 SVGs)
for (const d of Object.keys(DIRS)) for (const k of Object.keys(CATS)) fs.writeFileSync(path.join(OUT, 'svg', `${d}-${k}.svg`), packSvg(d, k));

// ------------------------------------------------------------------ página de comparação
const show = ['basico', 'rubi', 'nebulosa', 'magma'];
const fonts = [500, 600, 700, 800, 900].map((w) => `@font-face{font-family:'Barlow Condensed';font-weight:${w};src:url('../../public/fonts/barlow-condensed-latin-${w}-normal.woff2') format('woff2')}`).join('')
  + [400, 600].map((w) => `@font-face{font-family:'Barlow';font-weight:${w};src:url('../../public/fonts/barlow-latin-${w}-normal.woff2') format('woff2')}`).join('');
const html = `<!DOCTYPE html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Draft Rivals: direção de arte das embalagens</title><style>${fonts}
:root{--ink:#0a0d12;--panel:#11151c;--line:#232a35;--paper:#eef1f6;--muted:#8a94a6}
*{box-sizing:border-box}body{margin:0;background:var(--ink);color:var(--paper);font:16px/1.55 Barlow,system-ui,sans-serif}
main{max-width:1320px;margin:0 auto;padding:56px 32px 96px}h1,h2,h3{font-family:'Barlow Condensed',sans-serif;margin:0;line-height:.95}
h1{font-size:clamp(44px,6vw,84px);font-weight:800;max-width:16ch}.lead{max-width:70ch;color:#c3cad6;margin:18px 0 0}
section{padding:56px 0;border-top:2px solid var(--line)}h2{font-size:46px;font-weight:800;margin-bottom:12px}p.d{max-width:70ch;color:#c3cad6}
.row{display:flex;gap:22px;flex-wrap:wrap;margin-top:26px}.row figure{margin:0;width:200px}.pack{width:200px;height:320px;display:block;filter:drop-shadow(0 18px 24px rgba(0,0,0,.5))}
figcaption{font-size:13px;color:var(--muted);margin-top:10px}figcaption b{color:var(--paper);font-weight:600}
.cats{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:26px 18px;margin-top:26px}.cats .pack{width:150px;height:240px}
.sw{display:flex;gap:4px;margin-top:6px}.sw i{width:22px;height:12px;border-radius:2px}
.cmp{display:grid;grid-template-columns:1fr 1fr;gap:24px;margin-top:20px}.cmp img{width:100%;border:2px solid var(--line)}
.shop{display:grid;grid-template-columns:repeat(4,1fr);gap:2px;background:var(--line);border:2px solid var(--line);margin-top:24px}
.shop div{background:#0d1117;padding:20px;display:flex;flex-direction:column;align-items:center;gap:14px}.shop .pack{width:150px;height:240px}
.shop .buy{width:100%;display:flex;justify-content:space-between;align-items:center;font:700 22px 'Barlow Condensed'}.shop .buy span{background:#22c58b;color:#03140d;font:700 15px 'Barlow Condensed';padding:9px 16px;letter-spacing:.06em}
table{border-collapse:collapse;margin-top:18px;font-size:14px}td,th{border-bottom:1px solid var(--line);padding:8px 14px;text-align:left;vertical-align:top}th{color:var(--muted);font-weight:600}
code{font-size:13px;color:#d7dbe2}
</style></head><body><main>
<h1>Draft Rivals: quatro direções para as embalagens</h1>
<p class="lead">Artes vetoriais próprias (SVG), geradas por <code>scripts/pack-art.mjs</code>: silhueta de embalagem selada, materiais por geometria e por filtros, a marca D R e a marca da modalidade (hexágono no futebol, arco do garrafão no basquete). Nada está aplicado no jogo. Raridades, regras e probabilidades não mudam.</p>

<section><h2>Comparação com a embalagem atual</h2><p class="d">À esquerda, a loja do jogo hoje (embalagem em CSS: retângulo, faixa de baixo e padrão repetido). À direita, as mesmas quatro categorias em Rivals Material Series.</p>
<div class="cmp"><img src="atual-loja.png" alt="Loja atual"><div class="row" style="margin:0">${show.map((k) => `<figure>${packSvg('material', k, 'basketball', { standalone: false })}<figcaption><b>${CATS[k].name}</b></figcaption></figure>`).join('')}</div></div></section>

${Object.entries(DIRS).map(([d, x]) => `<section id="${d}"><h2>${x.name}</h2><p class="d">${x.idea}</p>
<div class="row">${show.map((k) => `<figure>${packSvg(d, k, 'basketball', { standalone: false })}<figcaption><b>${CATS[k].name}</b>, basquete</figcaption></figure>`).join('')}
<figure>${packSvg(d, 'basico', 'football', { standalone: false })}<figcaption><b>Ouro</b>, futebol (hexágono no lugar do arco)</figcaption></figure></div></section>`).join('\n')}

<section><h2>As 16 categorias (estudos de material)</h2><p class="d">Mostradas na direção Material Series, que deixa o material mais visível. Cada uma com a ideia e a paleta.</p>
<div class="cats">${Object.entries(CATS).map(([k, c]) => `<figure style="margin:0">${packSvg('material', k, 'basketball', { standalone: false })}<figcaption><b>${c.name}.</b> ${c.note}</figcaption><div class="sw">${c.pal.map((h) => `<i style="background:${h}"></i>`).join('')}</div></figure>`).join('')}</div></section>

<section><h2>Na loja</h2><p class="d">Aplicação conceitual: a embalagem é a imagem; embaixo só preço em RC e a ação. Sem caixa colorida em volta.</p>
<div class="shop">${['esmeralda', 'safira', 'diamante', 'nebulosa'].map((k, i) => `<div>${packSvg('signature', k, 'basketball', { standalone: false })}<div class="buy"><b>RC ${['2.000', '4.500', '22.000', '45.000'][i]}</b><span>ABRIR</span></div></div>`).join('')}</div></section>

<section><h2>Tipografia, materiais e arquivos</h2>
<table><tr><th>Tipografia</th><td>Barlow Condensed 700 a 900 no nome do pacote (OFL, já no jogo) e Barlow 600 nos rótulos. Proposta para a versão final: desenhar as letras do nome em contorno, a partir da Barlow Condensed 800, com o corte diagonal do logo nos cantos.</td></tr>
<tr><th>Materiais</th><td>Facetas e estilhaços: geometria gerada com semente fixa (cada categoria sempre igual). Escovado, nebulosa, perolado, cerâmica, pedra e papel: filtros SVG (ruído com mapa de cores). Magma: placas com lava na fresta.</td></tr>
<tr><th>Arquivos</th><td><code>brand/embalagens/svg/&lt;direção&gt;-&lt;categoria&gt;.svg</code>: 4 × 16 = 64 SVGs editáveis, 300 × 480. No jogo, a escolhida vira um arquivo por categoria, carregado como imagem; o CSS só posiciona.</td></tr>
<tr><th>Limitação</th><td>Sem gerador de imagem nem banco de texturas aqui: os acabamentos fotográficos (ouro escovado real, pérola, lava) são aproximações vetoriais. Para o nível de acabamento do MyTEAM, o ideal é somar texturas licenciadas por categoria (ex.: Texturelabs, verificando a licença de cada uma), em PNG ou WebP de 1200 × 1920, como camada por baixo da composição vetorial.</td></tr></table></section>
</main></body></html>`;
fs.writeFileSync(path.join(OUT, 'index.html'), html);
console.log(`embalagens: ${fs.readdirSync(path.join(OUT, 'svg')).length} SVGs + index.html em ${path.relative(ROOT, OUT)}`);
