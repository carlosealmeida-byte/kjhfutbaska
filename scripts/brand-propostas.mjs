// Propostas de identidade do Draft Rivals (rebranding, entrega 1). Gera SVGs editáveis e a página
// de comparação em brand/propostas/. Nada aqui é aplicado ao jogo: é material para aprovação.
//   node scripts/brand-propostas.mjs
// Os símbolos são desenhados à mão (caminhos próprios, viewBox 0 0 100 100, cor = currentColor).
// Os nomes por extenso usam Barlow Condensed (OFL, já no projeto); a versão final será convertida em contorno.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'brand', 'propostas');
fs.mkdirSync(OUT, { recursive: true });

// ------------------------------------------------------------------ letras próprias (B e E)
// "D" e "R" de traço reto e cantos firmes, cortados por uma diagonal (o "corte" do draft).
const LETTER_D = 'M8 20 H34 C46 20 52 28 52 40 V60 C52 72 46 80 34 80 H8 Z M22 33 H32 C36 33 38 35 38 40 V60 C38 65 36 67 32 67 H22 Z';
const LETTER_R = 'M56 20 H80 C89 20 94 26 94 35 V42 C94 49 90 53 85 55 L95 80 H80 L72 57 H70 V80 H56 Z M70 32 H78 C80 32 81 33 81 35 V43 C81 45 80 46 78 46 H70 Z';

// ------------------------------------------------------------------ símbolos (conteúdo do <svg> 0 0 100 100)
// Cada símbolo tem: color (versão a cores, pode usar --fb/--bk) e mono (uma cor só, currentColor).
const P = {
  A: {
    name: 'Monograma DR',
    idea: 'O R nasce dentro do contraforma do D e a perna dele apoia na base do D: uma letra só, inclinada 8° como um número de camisa em movimento. Funciona em 16 px porque é uma silhueta fechada.',
    mono: `<g transform="translate(7 0) skewX(-8)" fill="currentColor" fill-rule="evenodd">
      <path d="M16 14 H52 C76 14 88 30 88 50 C88 70 76 86 52 86 H16 Z M30 28 H51 C66 28 74 37 74 50 C74 63 66 72 51 72 H30 Z"/>
      <path d="M38 34 H45 V72 H38 Z M45 34 H52 C59 34 63 38.5 63 44.5 C63 50.5 59 55 52 55 H45 V49 H51.5 C54.5 49 56 47.2 56 44.5 C56 41.8 54.5 40 51.5 40 H45 Z M50 55 H57.5 L66 72 H58.5 Z"/>
    </g>`,
    word: { text: 'DRAFT RIVALS', weight: 800, track: 0.04 },
    type: 'Títulos: Barlow Condensed 800. Texto: Barlow 400/600.',
  },
  B: {
    name: 'Wordmark',
    idea: 'A assinatura é o logo. "DRAFT" no peso máximo e "RIVALS" num tom mais baixo, sem contorno nem transparência. O símbolo reduzido é o par D R cortado por uma diagonal, como a escolha de draft que separa dois lados.',
    mono: `<defs><mask id="cutB"><rect width="100" height="100" fill="#fff"/><path d="M60 4 L40 96" stroke="#000" stroke-width="5"/></mask></defs>
      <g fill="currentColor" fill-rule="evenodd" mask="url(#cutB)"><path d="${LETTER_D}"/><path d="${LETTER_R}"/></g>`,
    word: { text: 'DRAFT', text2: 'RIVALS', weight: 900, track: 0.02 },
    type: 'Barlow Condensed 900 no nome, com RIVALS em tom secundário. Texto da interface em Barlow.',
  },
  C: {
    name: 'Rivalidade',
    approved: true,
    idea: 'Um círculo partido ao meio, com as duas metades deslizando em sentidos opostos, como dois lados num face-off. Sem bola, seta ou raio: só tensão. Cada metade pode levar a cor de uma modalidade.',
    mono: `<g fill="currentColor"><path transform="translate(0 6)" d="M47 10.11 A40 40 0 0 0 47 89.89 Z"/><path transform="translate(0 -6)" d="M53 10.11 A40 40 0 0 1 53 89.89 Z"/></g>`,
    color: `<path transform="translate(0 6)" fill="var(--fb)" d="M47 10.11 A40 40 0 0 0 47 89.89 Z"/><path transform="translate(0 -6)" fill="var(--bk)" d="M53 10.11 A40 40 0 0 1 53 89.89 Z"/>`,
    word: { text: 'DRAFT RIVALS', weight: 700, track: 0.12 },
    type: 'Títulos: Barlow Condensed 700, espaçado. Texto: Barlow.',
  },
  D: {
    name: 'Colecionismo',
    idea: 'A silhueta de uma carta protegida (slab), com a faixa de etiqueta no alto e uma gema de "pick" na janela. Lembra o objeto colecionável, não o esporte: serve para futebol e basquete.',
    mono: `<g fill="currentColor" fill-rule="evenodd">
      <path d="M22 4 H78 L86 12 V88 L78 96 H22 L14 88 V12 Z M24 30 H76 V86 H24 Z M30 14 H44 V20 H30 Z M48 14 H52 V20 H48 Z M56 14 H70 V20 H56 Z"/>
      <path d="M50 40 L66 58 L50 76 L34 58 Z M50 50 L58 58 L50 66 L42 58 Z"/></g>`,
    word: { text: 'Draft Rivals', weight: 600, track: 0.08, title: true },
    type: 'Títulos: Barlow Condensed 600 bem espaçado. Rótulos: Barlow 600 em caixa alta pequena.',
  },
  E: {
    name: 'Editorial esportivo',
    idea: 'O bloco inclinado das tarjas de transmissão, com D R vazado e a barra de placar embaixo. Pensado para títulos de tela, placares e capas: a marca vira um sistema gráfico, não só um selo.',
    mono: `<defs><mask id="cutE"><rect width="100" height="100" fill="#fff"/><g transform="translate(16 27) scale(0.66)" fill="#000" fill-rule="evenodd"><path d="${LETTER_D}"/><path d="${LETTER_R}"/></g></mask></defs>
      <path fill="currentColor" mask="url(#cutE)" d="M14 22 H96 L86 74 H4 Z"/><path fill="currentColor" d="M4 82 H62 V88 H4 Z"/>`,
    word: { text: 'DRAFT', text2: 'RIVALS', weight: 800, track: 0.01, stacked: true },
    type: 'Títulos: Barlow Condensed 800 empilhado. Números de placar: Barlow Condensed 700 tabular.',
  },
  F: {
    name: 'Evolução da atual',
    idea: 'As duas lâminas do logo atual, refeitas com o mesmo ângulo (60°) e cruzadas: em vez de se olharem de longe, elas se chocam, e o corte entre elas desenha um losango no meio.',
    mono: `<defs><mask id="gapF"><rect width="100" height="100" fill="#fff"/><path d="M92 20 H72 L52 52 L72 84 H92 L72 52 Z" fill="none" stroke="#000" stroke-width="7" stroke-linejoin="miter"/></mask></defs>
      <path fill="currentColor" mask="url(#gapF)" d="M8 16 H28 L50 48 L28 80 H8 L30 48 Z"/>
      <path fill="currentColor" d="M92 20 H72 L52 52 L72 84 H92 L72 52 Z"/>`,
    color: `<defs><mask id="gapFc"><rect width="100" height="100" fill="#fff"/><path d="M92 20 H72 L52 52 L72 84 H92 L72 52 Z" fill="none" stroke="#000" stroke-width="7" stroke-linejoin="miter"/></mask></defs>
      <path fill="var(--fb)" mask="url(#gapFc)" d="M8 16 H28 L50 48 L28 80 H8 L30 48 Z"/>
      <path fill="var(--bk)" d="M92 20 H72 L52 52 L72 84 H92 L72 52 Z"/>`,
    word: { text: 'DRAFT RIVALS', weight: 800, track: 0.03 },
    type: 'Títulos: Barlow Condensed 800. Texto: Barlow.',
  },
};

// ------------------------------------------------------------------ Rivals Credits (RC)
const RC = {
  1: { name: 'R cortado', idea: 'Como € e ¥: a letra da marca com duas barras horizontais. Lê como moeda sem precisar de círculo dourado.',
    svg: `<g fill="currentColor" fill-rule="evenodd"><path d="M26 10 H58 C74 10 84 20 84 35 C84 47 77 55 67 58 L86 90 H68 L51 61 H43 V90 H26 Z M43 25 H57 C63 25 67 29 67 35 C67 41 63 45 57 45 H43 Z"/><path d="M12 62 H50 V70 H12 Z M12 76 H50 V84 H12 Z"/></g>` },
  2: { name: 'Ficha hexagonal', idea: 'Uma ficha de seis lados com o corte da marca no meio: parece objeto de jogo (token), empilha bem e não se confunde com ouro.',
    svg: `<g fill="currentColor" fill-rule="evenodd"><path d="M50 4 L90 27 V73 L50 96 L10 73 V27 Z M50 16 L80 33 V67 L50 84 L20 67 V33 Z"/><path d="M38 34 L58 50 L38 66 H50 L70 50 L50 34 Z"/></g>` },
  3: { name: 'Emblema serrilhado', idea: 'A borda serrilhada de uma moeda cunhada, em aço (uma cor só), com RC gravado. Metal sem brilho dourado.',
    svg: `<g fill="currentColor" fill-rule="evenodd"><path d="${Array.from({ length: 24 }, (_, i) => { const a = (i / 24) * Math.PI * 2, b = ((i + 0.5) / 24) * Math.PI * 2; const p = (r, t) => `${(50 + r * Math.cos(t)).toFixed(2)} ${(50 + r * Math.sin(t)).toFixed(2)}`; return `${i ? 'L' : 'M'}${p(46, a)} L${p(41, b)}`; }).join(' ')} Z M50 14 A36 36 0 1 0 50.01 14 Z"/>
      <path d="M24 34 H40 C47 34 51 38 51 44 C51 49 48 52 44 53 L52 66 H45 L38 54 H31 V66 H24 Z M31 40 H39 C42 40 44 42 44 44 C44 47 42 48 39 48 H31 Z M76 40 C74 37 70 34 65 34 C58 34 54 40 54 50 C54 60 58 66 65 66 C70 66 74 63 76 60 L71 56 C69 59 67 60 65 60 C62 60 61 56 61 50 C61 44 62 40 65 40 C67 40 69 41 71 44 Z"/></g>` },
  4: { name: 'RC ligado', idea: 'O C abraça o R e a perna do R sai pela abertura do C: uma ligadura tipográfica própria, que vira a abreviação em preços (RC 1.200).',
    svg: `<g fill="currentColor" fill-rule="evenodd"><path d="M84 30 C78 18 66 10 50 10 C27 10 10 28 10 50 C10 72 27 90 50 90 C66 90 78 82 84 70 L71 64 C67 72 59 77 50 77 C35 77 24 65 24 50 C24 35 35 23 50 23 C59 23 67 28 71 36 Z"/>
      <path d="M36 32 H54 C62 32 67 37 67 44 C67 50 63 54 58 55 L70 72 H61 L50 56 H44 V72 H36 Z M44 39 H53 C56 39 58 41 58 44 C58 47 56 49 53 49 H44 Z"/></g>` },
};

const PALETTES = [
  { name: 'Sugerida no briefing', c: { carbon: '#101114', graphite: '#1D2025', ice: '#F2F1EB', fb: '#B8EF39', bk: '#FF672D' } },
  { name: 'Alternativa 1: gramado e couro', c: { carbon: '#0E1110', graphite: '#1B201E', ice: '#F4F1E8', fb: '#7BD88F', bk: '#E8743B' }, note: 'Verde menos ácido e laranja de couro de bola: menos "neon", mais esportivo.' },
  { name: 'Alternativa 2: placar noturno', c: { carbon: '#0B0D12', graphite: '#191C24', ice: '#EEF0F4', fb: '#C6F432', bk: '#FF5A1F' }, note: 'Fundo levemente azulado, como transmissão noturna. Cores das modalidades mais vivas para telas de partida.' },
];

// ------------------------------------------------------------------ SVGs avulsos (editáveis)
const FONT = (w) => `<style>@font-face{font-family:'Barlow Condensed';font-weight:${w};src:url('../../public/fonts/barlow-condensed-latin-${w}-normal.woff2') format('woff2')}@font-face{font-family:'Barlow Condensed';font-weight:500;src:url('../../public/fonts/barlow-condensed-latin-500-normal.woff2') format('woff2')}@font-face{font-family:'Barlow Condensed';font-weight:600;src:url('../../public/fonts/barlow-condensed-latin-600-normal.woff2') format('woff2')}text{font-family:'Barlow Condensed',sans-serif}</style>`;
const sym = (k, kind = 'mono') => (kind === 'color' && P[k].color ? P[k].color : P[k].mono);
const svgFile = (w, h, body, extra = '') => `<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w * 2}" height="${h * 2}" style="--fb:#22c58b;--bk:#ff7a2e;color:#0a0d12">${extra}${body}</svg>\n`;
function wordSvg(k, x, y, size, anchor = 'start') {
  const w = P[k].word;
  const t = (txt, dy = 0) => `<text x="${x}" y="${y + dy}" font-size="${size}" font-weight="${w.weight}" letter-spacing="${w.track}em" text-anchor="${anchor}" fill="currentColor">${txt}</text>`;
  if (w.stacked) return t(w.text) + t(w.text2, size * 0.92);
  if (w.text2) return `<text x="${x}" y="${y}" font-size="${size}" font-weight="${w.weight}" letter-spacing="${w.track}em" text-anchor="${anchor}" fill="currentColor">${w.text}<tspan fill="#6b7484" dx="8">${w.text2}</tspan></text>`;
  return t(w.text);
}
for (const k of Object.keys(P)) {
  const id = k.toLowerCase();
  const wt = P[k].word.weight;
  fs.writeFileSync(path.join(OUT, `${id}-simbolo.svg`), svgFile(100, 100, sym(k)));
  if (P[k].color) fs.writeFileSync(path.join(OUT, `${id}-simbolo-cores.svg`), svgFile(100, 100, sym(k, 'color')));
  fs.writeFileSync(path.join(OUT, `${id}-horizontal.svg`), svgFile(420, 100, `<svg x="0" y="10" width="80" height="80" viewBox="0 0 100 100">${sym(k)}</svg>${wordSvg(k, 98, P[k].word.stacked ? 46 : 66, P[k].word.stacked ? 40 : 46)}`, FONT(wt)));
  fs.writeFileSync(path.join(OUT, `${id}-empilhado.svg`), svgFile(240, 220, `<svg x="70" y="8" width="100" height="100" viewBox="0 0 100 100">${sym(k)}</svg>${wordSvg(k, 120, P[k].word.stacked ? 150 : 162, 40, 'middle')}`, FONT(wt)));
  fs.writeFileSync(path.join(OUT, `${id}-nome.svg`), svgFile(340, 100, wordSvg(k, 4, P[k].word.stacked ? 46 : 66, P[k].word.stacked ? 40 : 46), FONT(wt)));
  fs.writeFileSync(path.join(OUT, `${id}-icone-app.svg`), svgFile(100, 100, `<rect width="100" height="100" rx="22" fill="#101114"/><svg x="18" y="18" width="64" height="64" viewBox="0 0 100 100" style="color:#F2F1EB">${sym(k, 'color')}</svg>`));
}
for (const k of Object.keys(RC)) fs.writeFileSync(path.join(OUT, `rc-${k}.svg`), svgFile(100, 100, RC[k].svg));

// ------------------------------------------------------------------ página de comparação (refeita com as skills
// frontend-design e ui-ux-pro-max:brand): prancha de marca por proposta, aplicações reais do jogo, variantes
// pedidas pelas regras de logo (horizontal, empilhado, ícone, só nome; cores, invertido, mono escuro e claro),
// área livre e tamanhos mínimos. Sem rótulos em caixa alta, sem cartões iguais, sem contorno nem sombra no logo.
let uid = 0;
const inline = (body, cls = '', style = '') => {
  const n = ++uid;
  const b = body.replace(/id="(\w+)"/g, `id="$1_${n}"`).replace(/url\(#(\w+)\)/g, `url(#$1_${n})`);
  return `<svg class="${cls}" viewBox="0 0 100 100" style="${style}" aria-hidden="true">${b}</svg>`;
};
const wordHtml = (k, extra = '') => {
  const w = P[k].word;
  const base = `font-weight:${w.weight};letter-spacing:${w.track}em`;
  if (w.stacked) return `<span class="wm stacked ${extra}" style="${base}"><span>${w.text}</span><span>${w.text2}</span></span>`;
  if (w.text2) return `<span class="wm ${extra}" style="${base}">${w.text}<span class="soft">${w.text2}</span></span>`;
  return `<span class="wm ${w.title ? 'title' : ''} ${extra}" style="${base}">${w.text}</span>`;
};
const RC1 = RC[1].svg;
const board = (k) => {
  const p = P[k], col = () => sym(k, 'color'), mono = () => sym(k), id = k.toLowerCase();
  return `<section class="board" id="p${k}" aria-labelledby="h${k}">
  <div class="intro">
    <p class="tag">${p.approved ? '<strong>Aprovada em 17/12/2026.</strong> Já está no jogo.' : `Proposta ${k}`}</p>
    <h2 id="h${k}">${p.name}</h2>
    <p>${p.idea}</p>
    <p class="small">${p.type}</p>
    <p class="small files">SVG: <a href="${id}-simbolo.svg">símbolo</a>, <a href="${id}-horizontal.svg">horizontal</a>, <a href="${id}-empilhado.svg">empilhado</a>, <a href="${id}-nome.svg">só o nome</a>, <a href="${id}-icone-app.svg">ícone</a></p>
  </div>
  <div class="mosaic">
    <figure class="t hero ink"><div class="lock">${inline(col(), 'sym', 'color:var(--paper)')}${wordHtml(k)}</div><figcaption>Horizontal, a cores, em fundo escuro</figcaption></figure>
    <figure class="t paper"><div class="lock sm">${inline(col(), 'sym', 'color:var(--ink)')}${wordHtml(k)}</div><figcaption>A cores, em fundo claro</figcaption></figure>
    <figure class="t ink"><div class="stack">${inline(col(), 'sym', 'color:var(--paper)')}${wordHtml(k)}</div><figcaption>Empilhado</figcaption></figure>
    <figure class="t paper"><div class="solo">${inline(mono(), 'sym', 'color:var(--ink)')}</div><figcaption>Monocromático escuro</figcaption></figure>
    <figure class="t sport"><div class="solo">${inline(mono(), 'sym', 'color:var(--ink)')}</div><figcaption>Monocromático sobre a cor do futebol</figcaption></figure>
    <figure class="t ink"><div class="sizes">${[32, 24, 16].map((s) => `<span>${inline(mono(), '', `width:${s}px;height:${s}px;color:var(--paper)`)}<small>${s}</small></span>`).join('')}</div><figcaption>Tamanhos mínimos</figcaption></figure>
    <figure class="t ink wide"><div class="topbar"><span class="brandx">${inline(col(), 'm', 'color:var(--paper)')}${wordHtml(k, 'bar')}</span><nav><a class="on">Futebol</a><a>Basquete</a><a>Coleção</a><a>Social</a></nav><span class="bal">${inline(RC1, 'rc', 'color:var(--paper)')}<b>15.000</b></span></div><figcaption>No topo do jogo</figcaption></figure>
    <figure class="t panel"><div class="desk"><span class="task">${inline(col(), '', 'color:var(--paper)')}</span><span class="tab">${inline(col(), '', 'color:var(--paper)')}<i>Draft Rivals</i></span></div><figcaption>Ícone na barra de tarefas e aba</figcaption></figure>
    <figure class="t panel"><div class="packs"><div class="pk fb">${inline(mono(), '', 'color:var(--ink)')}<b>Ouro</b><span>5 cartas</span></div><div class="pk bk">${inline(mono(), '', 'color:var(--paper)')}<b>Nebulosa</b><span>1 carta</span></div></div><figcaption>Selo nas embalagens</figcaption></figure>
    <figure class="t paper"><div class="clear"><div class="zone">${inline(mono(), 'sym', 'color:var(--ink)')}</div></div><figcaption>Área livre: a altura do símbolo dividida por quatro, em volta</figcaption></figure>
    <figure class="t court"><div class="solo">${inline(mono(), 'sym', 'color:var(--paper)')}</div><figcaption>Monocromático claro sobre a cor do basquete</figcaption></figure>
  </div>
</section>`;
};
const strip = Object.keys(P).map((k) => `<a href="#p${k}" class="${P[k].approved ? 'ok' : ''}">${inline(sym(k, 'color'), '', 'color:var(--paper)')}<span>${k} ${P[k].name}${P[k].approved ? ' (aprovada)' : ''}</span></a>`).join('');
const rcHtml = Object.entries(RC).map(([k, r]) => `<figure class="coin ${k === '1' ? 'ok' : ''}">
  <div class="cv">${inline(r.svg, 'big', 'color:var(--paper)')}<span class="lt">${inline(r.svg, '', 'color:var(--ink)')}</span>
  <span class="price">${inline(r.svg, '', 'color:var(--paper)')}1.200</span><span class="price s">${inline(r.svg, '', 'color:var(--pitch)')}+350</span></div>
  <figcaption><b>${k === '1' ? 'RC 1, aprovado em 17/12/2026. ' : `RC ${k}. `}${r.name}.</b> ${r.idea} <a href="rc-${k}.svg">rc-${k}.svg</a></figcaption></figure>`).join('');
const fontFaces = [500, 600, 700, 800, 900].map((w) => `@font-face{font-family:'Barlow Condensed';font-weight:${w};src:url('../../public/fonts/barlow-condensed-latin-${w}-normal.woff2') format('woff2')}`).join('')
  + [400, 600].map((w) => `@font-face{font-family:'Barlow';font-weight:${w};src:url('../../public/fonts/barlow-latin-${w}-normal.woff2') format('woff2')}`).join('');

const html = `<!DOCTYPE html>
<html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Draft Rivals: seis caminhos de marca</title>
<style>
${fontFaces}
:root{--ink:#0a0d12;--panel:#11151c;--line:#232a35;--paper:#eef1f6;--muted:#8a94a6;--pitch:#22c58b;--court:#ff7a2e;--fb:var(--pitch);--bk:var(--court)}
*{box-sizing:border-box}html{scroll-behavior:smooth}@media (prefers-reduced-motion:reduce){html{scroll-behavior:auto}}
body{margin:0;background:var(--ink);color:var(--paper);font:16px/1.55 Barlow,system-ui,sans-serif}
a{color:inherit}a:focus-visible{outline:2px solid var(--pitch);outline-offset:3px}
main{max-width:1280px;margin:0 auto;padding:56px 32px 96px}
h1,h2{font-family:'Barlow Condensed',sans-serif;margin:0;line-height:.92}
h1{font-size:clamp(48px,7vw,92px);font-weight:800;max-width:14ch}
.lead{max-width:62ch;color:#c3cad6;margin:20px 0 36px}
.strip{display:grid;grid-template-columns:repeat(6,1fr);gap:2px;background:var(--line);border:2px solid var(--line);margin-bottom:72px}
.strip a{background:var(--panel);display:flex;flex-direction:column;gap:14px;padding:22px 18px 16px;text-decoration:none}
.strip a svg{width:64px;height:64px}.strip a span{font-size:14px;color:var(--muted)}.strip a.ok{background:#14251e}.strip a.ok span{color:var(--paper)}
.strip a:hover span{color:var(--paper)}
.board{display:grid;grid-template-columns:minmax(220px,300px) 1fr;gap:36px;padding:64px 0;border-top:2px solid var(--line)}
.intro h2{font-size:52px;font-weight:800;margin:6px 0 16px}.intro p{margin:0 0 12px;color:#c3cad6;max-width:46ch}
.intro .tag{color:var(--muted)}.intro .tag strong{color:var(--pitch);font-weight:600}.small{font-size:14px}.files a{color:var(--paper)}
.mosaic{display:grid;grid-template-columns:repeat(4,1fr);gap:2px;background:var(--line);border:2px solid var(--line);align-self:start}
.t{margin:0;min-height:170px;padding:20px;display:flex;flex-direction:column;justify-content:space-between}
.t.hero{grid-column:span 3;min-height:230px}.t.wide{grid-column:span 4}
.ink{background:var(--ink)}.court{background:#c4561c;color:var(--paper)}.court figcaption{color:#ffe3d2}.t.wide{min-height:0}.panel{background:var(--panel)}.paper{background:var(--paper);color:var(--ink)}.sport{background:var(--pitch);color:var(--ink)}
figcaption{font-size:13px;color:var(--muted);margin-top:14px}.paper figcaption,.sport figcaption{color:#3c4452}
.lock{display:flex;align-items:center;gap:20px;flex:1}.lock .sym{width:96px;height:96px;flex:none}.lock.sm .sym{width:44px;height:44px}.lock.sm .wm{font-size:22px}.lock.sm{gap:12px}
.wm{font-family:'Barlow Condensed',sans-serif;font-size:56px;line-height:.9;text-transform:uppercase;display:inline-flex;gap:.22em;align-items:baseline;white-space:nowrap}
.wm.title{text-transform:none}.wm .soft{color:var(--muted)}.paper .wm .soft{color:#6b7484}
.wm.stacked{flex-direction:column;gap:0}
.stack{flex:1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:10px}.stack .sym{width:56px;height:56px}.stack .wm{font-size:22px;align-items:center}
.solo{flex:1;display:grid;place-items:center}.solo .sym{width:84px;height:84px}
.sizes{flex:1;display:flex;align-items:flex-end;gap:22px}.sizes span{display:flex;flex-direction:column;align-items:center;gap:6px}.sizes small{font-size:12px;color:var(--muted)}
.topbar{display:flex;align-items:center;gap:26px;padding:12px 16px;background:#0d1117;border-bottom:1px solid var(--line)}
.brandx{display:flex;align-items:center;gap:10px}.brandx .m{width:30px;height:30px}.wm.bar{font-size:22px}
.topbar nav{display:flex;gap:20px;font:700 14px 'Barlow Condensed';letter-spacing:.06em;text-transform:uppercase;color:var(--muted)}.topbar nav a.on{color:var(--paper);box-shadow:0 2px 0 var(--pitch)}
.bal{margin-left:auto;display:flex;align-items:center;gap:6px;font:800 18px 'Barlow Condensed'}.bal .rc{width:18px;height:18px}
.desk{flex:1;display:flex;align-items:center;gap:18px}.task{width:48px;height:48px;display:grid;place-items:center;background:#1b212b;border-radius:10px;box-shadow:inset 0 -3px 0 var(--pitch)}.task svg{width:30px;height:30px}
.tab{display:flex;align-items:center;gap:8px;background:#1b212b;padding:8px 14px;border-radius:8px 8px 0 0;font-size:13px}.tab svg{width:16px;height:16px}.tab i{font-style:normal;white-space:nowrap}
.packs{flex:1;display:flex;gap:10px}.pk{flex:1;aspect-ratio:5/8;display:flex;flex-direction:column;padding:10px;font-family:'Barlow Condensed'}
.pk svg{width:24px;height:24px}.pk b{margin-top:auto;font-size:18px;font-weight:800;line-height:1;overflow-wrap:anywhere}.pk{min-width:0;overflow:hidden}.pk span{font-size:12px;opacity:.85}
.pk.fb{background:var(--pitch);color:var(--ink)}.pk.bk{background:#3a2418;color:var(--paper);box-shadow:inset 0 0 0 2px var(--court)}
.clear{flex:1;display:grid;place-items:center}.zone{padding:14px;background:repeating-linear-gradient(45deg,#dfe4ec 0 4px,transparent 4px 9px);outline:1px dashed #9aa3b2}.zone .sym{width:56px;height:56px;display:block;background:var(--paper)}
.sec{padding:64px 0;border-top:2px solid var(--line)}.sec h2{font-size:52px;font-weight:800;margin-bottom:14px}.sec>p{color:#c3cad6;max-width:62ch}
.coins{display:grid;grid-template-columns:repeat(2,1fr);gap:2px;background:var(--line);border:2px solid var(--line);margin-top:24px}
.coin{margin:0;background:var(--panel);padding:22px}.coin.ok{background:#14251e}.cv{display:flex;align-items:center;gap:20px;flex-wrap:wrap}
.coin .big{width:72px;height:72px}.coin .lt{background:var(--paper);padding:8px;display:grid}.coin .lt svg{width:40px;height:40px}
.price{display:inline-flex;align-items:center;gap:6px;font:800 26px 'Barlow Condensed';font-variant-numeric:tabular-nums}.price svg{width:20px;height:20px}.price.s{font-size:18px;color:var(--pitch)}.price.s svg{width:14px;height:14px}
.coin figcaption{color:#c3cad6;font-size:14px;margin-top:16px}.coin figcaption b{color:var(--paper);font-weight:600}
@media (max-width:980px){.board{grid-template-columns:1fr}.strip{grid-template-columns:repeat(3,1fr)}.mosaic{grid-template-columns:repeat(2,1fr)}.t.hero,.t.wide{grid-column:span 2}.coins{grid-template-columns:1fr}}
</style></head><body><main>
<h1>Draft Rivals: seis caminhos de marca</h1>
<p class="lead">Refeitas com as skills de design (frontend-design e ui-ux-pro-max:brand). Cada prancha mostra a marca onde ela vai viver: topo do jogo, barra de tarefas, embalagem, preço, tamanhos mínimos e as variantes que as regras de logo pedem. A paleta é a atual do jogo. A proposta C e a moeda RC 1 foram aprovadas em 17/12/2026 e já estão no jogo.</p>
<nav class="strip" aria-label="Propostas">${strip}</nav>
${Object.keys(P).map(board).join('\n')}
<section class="sec" id="rc"><h2>Rivals Credits</h2><p>Uma moeda para os dois esportes. Cada símbolo aparece grande, em fundo claro, num preço e num prêmio. Sem dourado e sem brilho: a moeda segue a cor do número.</p><div class="coins">${rcHtml}</div></section>
</main></body></html>`;
fs.writeFileSync(path.join(OUT, 'index.html'), html);
console.log(`propostas geradas em ${path.relative(ROOT, OUT)}: ${fs.readdirSync(OUT).length} arquivos`);
