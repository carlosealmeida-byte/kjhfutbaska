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
    idea: 'A assinatura é o logo. "DRAFT" pesado, "RIVALS" em contorno, e uma diagonal corta as letras como uma escolha de draft que separa dois lados. O símbolo reduzido é o par D R com o mesmo corte.',
    mono: `<defs><mask id="cutB"><rect width="100" height="100" fill="#fff"/><path d="M60 4 L40 96" stroke="#000" stroke-width="5"/></mask></defs>
      <g fill="currentColor" fill-rule="evenodd" mask="url(#cutB)"><path d="${LETTER_D}"/><path d="${LETTER_R}"/></g>`,
    word: { text: 'DRAFT', text2: 'RIVALS', weight: 900, track: 0.02, outline2: true },
    type: 'Títulos: Barlow Condensed 900 + 500 em contorno. Texto: Barlow.',
  },
  C: {
    name: 'Rivalidade',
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
    word: { text: 'DRAFT RIVALS', weight: 600, track: 0.22, small: 'TRADING CARD CLUB' },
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
const svgFile = (w, h, body, extra = '') => `<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w * 2}" height="${h * 2}" style="--fb:#B8EF39;--bk:#FF672D;color:#101114">${extra}${body}</svg>\n`;
function wordSvg(k, x, y, size, anchor = 'start') {
  const w = P[k].word;
  const t = (txt, dy = 0) => `<text x="${x}" y="${y + dy}" font-size="${size}" font-weight="${w.weight}" letter-spacing="${w.track}em" text-anchor="${anchor}" fill="currentColor">${txt}</text>`;
  if (w.stacked) return t(w.text) + t(w.text2, size * 0.92);
  if (w.text2) return `<text x="${x}" y="${y}" font-size="${size}" font-weight="${w.weight}" letter-spacing="${w.track}em" text-anchor="${anchor}" fill="currentColor">${w.text}<tspan font-weight="500" fill="none" stroke="currentColor" stroke-width="1.2" dx="6">${w.text2}</tspan></text>`;
  return t(w.text) + (w.small ? `<text x="${x}" y="${y + size * 0.5}" font-size="${size * 0.28}" font-weight="600" letter-spacing="0.4em" text-anchor="${anchor}" fill="currentColor">${w.small}</text>` : '');
}
for (const k of Object.keys(P)) {
  const id = k.toLowerCase();
  const wt = P[k].word.weight;
  fs.writeFileSync(path.join(OUT, `${id}-simbolo.svg`), svgFile(100, 100, sym(k)));
  if (P[k].color) fs.writeFileSync(path.join(OUT, `${id}-simbolo-cores.svg`), svgFile(100, 100, sym(k, 'color')));
  fs.writeFileSync(path.join(OUT, `${id}-horizontal.svg`), svgFile(420, 100, `<svg x="0" y="10" width="80" height="80" viewBox="0 0 100 100">${sym(k)}</svg>${wordSvg(k, 98, P[k].word.stacked ? 46 : 66, P[k].word.stacked ? 40 : 46)}`, FONT(wt)));
  fs.writeFileSync(path.join(OUT, `${id}-vertical.svg`), svgFile(240, 220, `<svg x="70" y="8" width="100" height="100" viewBox="0 0 100 100">${sym(k)}</svg>${wordSvg(k, 120, P[k].word.stacked ? 150 : 162, 40, 'middle')}`, FONT(wt)));
  fs.writeFileSync(path.join(OUT, `${id}-icone-app.svg`), svgFile(100, 100, `<rect width="100" height="100" rx="22" fill="#101114"/><svg x="18" y="18" width="64" height="64" viewBox="0 0 100 100" style="color:#F2F1EB">${sym(k, 'color')}</svg>`));
}
for (const k of Object.keys(RC)) fs.writeFileSync(path.join(OUT, `rc-${k}.svg`), svgFile(100, 100, RC[k].svg));

// ------------------------------------------------------------------ página de comparação
// ids de <mask> repetidos na mesma página quebram o desenho: cada cópia recebe ids próprios
let uid = 0;
const inline = (body, cls = '', style = '') => {
  const n = ++uid;
  const b = body.replace(/id="(\w+)"/g, `id="$1_${n}"`).replace(/url\(#(\w+)\)/g, `url(#$1_${n})`);
  return `<svg class="${cls}" viewBox="0 0 100 100" style="${style}" aria-hidden="true">${b}</svg>`;
};
const wordHtml = (k) => {
  const w = P[k].word;
  const base = `font-weight:${w.weight};letter-spacing:${w.track}em`;
  if (w.stacked) return `<span class="wm stacked" style="${base}"><b>${w.text}</b><b>${w.text2}</b></span>`;
  if (w.text2) return `<span class="wm row" style="${base}">${w.text}<i class="outline">${w.text2}</i></span>`;
  return `<span class="wm" style="${base}">${w.text}${w.small ? `<small>${w.small}</small>` : ''}</span>`;
};
const card = (k) => {
  const p = P[k];
  const col = () => sym(k, 'color');
  const mono = () => sym(k);
  return `<section class="prop" id="p${k}">
  <header><h2><span>Proposta ${k}</span>${p.name}</h2><p>${p.idea}</p></header>
  <div class="grid">
    <figure class="cell dark big"><div class="lock">${inline(col(), 'sym', 'color:var(--ice)')}${wordHtml(k)}</div><figcaption>Principal · fundo escuro</figcaption></figure>
    <figure class="cell light big"><div class="lock">${inline(col(), 'sym', 'color:var(--carbon)')}${wordHtml(k)}</div><figcaption>Principal · fundo claro</figcaption></figure>
    <figure class="cell dark"><div class="vert">${inline(col(), 'sym', 'color:var(--ice)')}${wordHtml(k)}</div><figcaption>Vertical</figcaption></figure>
    <figure class="cell light"><div class="solo">${inline(mono(), 'sym', 'color:var(--carbon)')}</div><figcaption>Símbolo · monocromático</figcaption></figure>
    <figure class="cell dark"><div class="sizes">${[48, 32, 24, 16].map((s) => inline(mono(), '', `width:${s}px;height:${s}px;color:var(--ice)`)).join('')}</div><figcaption>Reduzida · 48 / 32 / 24 / 16 px</figcaption></figure>
    <figure class="cell mid"><div class="icon">${inline(col(), '', 'color:var(--ice)')}</div><figcaption>Ícone do aplicativo</figcaption></figure>
    <figure class="cell wide dark"><div class="menu"><div class="bar">${inline(mono(), 'mini', 'color:var(--ice)')}<b>DRAFT RIVALS</b><nav><a class="on fb">Futebol</a><a>Basquete</a><a>Coleção</a><a>Draft</a><a>Fatal</a><a>Multiplayer</a></nav><span class="rc">${inline(mono(), 'mk')}<b>12.480</b></span></div>
      <div class="hero"><small>FUTEBOL · TEMPORADA 27</small><strong>Monte seu time.<br>Desafie os amigos.</strong><span class="cta">Jogar draft</span></div></div><figcaption>Aplicação no menu principal (rascunho de composição)</figcaption></figure>
    <figure class="cell packs"><div class="pack fb">${inline(mono(), 'pk', 'color:var(--carbon)')}<b>FUTEBOL</b><em>SÉRIE OURO</em><span>5 CARTAS</span></div><div class="pack bk">${inline(mono(), 'pk', 'color:var(--ice)')}<b>BASQUETE</b><em>NEBULOSA</em><span>1 CARTA</span></div><figcaption>Aplicação em embalagens</figcaption></figure>
    <figure class="cell dark"><div class="coin">${inline(mono(), 'mk')}<b>RC 2.500</b></div><figcaption>Na moeda (derivada do símbolo)</figcaption></figure>
  </div>
  <p class="type">${p.type} Arquivos: <a href="${k.toLowerCase()}-simbolo.svg">símbolo</a> · <a href="${k.toLowerCase()}-horizontal.svg">horizontal</a> · <a href="${k.toLowerCase()}-vertical.svg">vertical</a> · <a href="${k.toLowerCase()}-icone-app.svg">ícone</a></p>
</section>`;
};
const rcHtml = Object.entries(RC).map(([k, r]) => `<figure class="rcp"><div class="rcrow">
  ${inline(r.svg, 'rcbig', 'color:var(--ice)')}<span class="rclight">${inline(r.svg, '', 'color:var(--carbon)')}</span>
  <span class="price">${inline(r.svg, '', 'color:var(--ice)')} 1.200</span><span class="price small">${inline(r.svg, '', 'color:var(--ice)')} +350</span><span class="price small">${inline(r.svg, '', 'color:var(--ice);width:12px;height:12px')} 16 px</span></div>
  <figcaption><b>RC ${k} · ${r.name}</b> ${r.idea} <a href="rc-${k}.svg">rc-${k}.svg</a></figcaption></figure>`).join('');
const palHtml = PALETTES.map((p) => `<div class="pal"><h4>${p.name}</h4><div class="sw">${Object.entries(p.c).map(([n, v]) => `<span style="background:${v};color:${['ice', 'fb'].includes(n) ? '#101114' : '#F2F1EB'}"><b>${n}</b>${v}</span>`).join('')}</div>${p.note ? `<p>${p.note}</p>` : ''}</div>`).join('');
const fontFaces = [[500], [600], [700], [800], [900]].map(([w]) => `@font-face{font-family:'Barlow Condensed';font-weight:${w};src:url('../../public/fonts/barlow-condensed-latin-${w}-normal.woff2') format('woff2')}`).join('')
  + [400, 600].map((w) => `@font-face{font-family:'Barlow';font-weight:${w};src:url('../../public/fonts/barlow-latin-${w}-normal.woff2') format('woff2')}`).join('');

const html = `<!DOCTYPE html>
<html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Draft Rivals — propostas de identidade (entrega 1)</title>
<style>
${fontFaces}
:root{--carbon:#101114;--graphite:#1D2025;--ice:#F2F1EB;--fb:#B8EF39;--bk:#FF672D}
*{box-sizing:border-box}body{margin:0;background:var(--carbon);color:var(--ice);font:15px/1.5 Barlow,system-ui,sans-serif}
main{max-width:1240px;margin:0 auto;padding:40px 28px 80px}
h1,h2,h3,h4{font-family:'Barlow Condensed',sans-serif;margin:0;text-transform:uppercase}
h1{font-size:56px;font-weight:900;letter-spacing:.01em;line-height:.95}h1 small{display:block;font-size:16px;font-weight:600;letter-spacing:.3em;color:#9aa0a8;margin-bottom:10px}
.lead{max-width:760px;color:#c4c6c9}.toc{display:flex;flex-wrap:wrap;gap:8px;margin:22px 0 40px}.toc a{color:var(--ice);text-decoration:none;border-bottom:2px solid #3a3f47;padding:2px 0;margin-right:14px;font-weight:600}
.prop{border-top:1px solid #2a2e35;padding:44px 0}.prop header{display:grid;grid-template-columns:320px 1fr;gap:28px;align-items:end;margin-bottom:22px}
.prop h2{font-size:40px;font-weight:800;line-height:1}.prop h2 span{display:block;font-size:14px;letter-spacing:.3em;color:#9aa0a8;font-weight:600;margin-bottom:6px}
.prop header p{margin:0;color:#c4c6c9;max-width:640px}
.grid{display:grid;grid-template-columns:repeat(4,1fr);gap:12px}
.cell{margin:0;border-radius:6px;min-height:170px;display:flex;flex-direction:column;justify-content:space-between;padding:18px;overflow:hidden}
.cell.big{grid-column:span 2;min-height:200px}.cell.wide{grid-column:span 2}.cell.packs{background:#17191d}
.dark{background:var(--graphite)}.light{background:var(--ice);color:var(--carbon)}.mid{background:#2a2e35}
figcaption{font-size:12px;letter-spacing:.06em;color:#8d939b;text-transform:uppercase;margin-top:12px}.light figcaption{color:#6b6f75}
.lock{display:flex;align-items:center;gap:18px;flex:1}.lock .sym{width:84px;height:84px;flex:none}
.wm{font-family:'Barlow Condensed',sans-serif;font-size:46px;line-height:.9;text-transform:uppercase;display:inline-flex;flex-direction:column}
.wm small{font-size:12px;letter-spacing:.42em;font-weight:600;margin-top:8px;opacity:.75}.wm .outline{font-style:normal;font-weight:500;color:transparent;-webkit-text-stroke:1.3px var(--ink)}.dark .wm,.mid .wm{--ink:var(--ice)}.light .wm{--ink:var(--carbon)}.wm.row{flex-direction:row;gap:.22em;align-items:baseline}
.wm.stacked b{display:block}
.vert{display:flex;flex-direction:column;align-items:center;gap:10px;flex:1;justify-content:center}.vert .sym{width:70px;height:70px}.vert .wm{font-size:28px;align-items:center;text-align:center}
.solo{flex:1;display:grid;place-items:center}.solo .sym{width:96px;height:96px}
.sizes{display:flex;align-items:flex-end;gap:16px;flex:1}
.icon{flex:1;display:grid;place-items:center}.icon svg{width:96px;height:96px;padding:18px;background:var(--carbon);border-radius:22px;box-shadow:0 0 0 1px #3a3f47}
.menu{flex:1;border-radius:4px;overflow:hidden;background:#0c0d10}.bar{display:flex;align-items:center;gap:12px;padding:10px 14px;border-bottom:1px solid #22252b}
.bar .mini{width:26px;height:26px}.bar>b{font-family:'Barlow Condensed';font-weight:800;letter-spacing:.06em;white-space:nowrap}.bar nav{display:flex;gap:14px;margin-left:16px;font:600 13px Barlow;color:#8d939b}.bar nav a.on{color:var(--ice);box-shadow:0 2px 0 var(--fb)}
.rc{margin-left:auto;display:flex;align-items:center;gap:6px;font-family:'Barlow Condensed';font-size:18px}.rc .mk{width:18px;height:18px;color:var(--ice)}
.hero{padding:26px 18px 30px;background:linear-gradient(90deg,#0c0d10 55%,transparent),repeating-linear-gradient(90deg,#14261a 0 38px,#16301e 38px 76px)}
.hero small{letter-spacing:.28em;color:var(--fb);font-weight:600;font-size:11px}.hero strong{display:block;font-family:'Barlow Condensed';font-size:34px;line-height:.95;text-transform:uppercase;margin:8px 0 14px;font-weight:800}
.cta{display:inline-block;background:var(--fb);color:var(--carbon);font:700 13px Barlow;padding:8px 14px;letter-spacing:.06em;text-transform:uppercase}
.packs{display:flex;flex-direction:row;flex-wrap:wrap;gap:10px;align-items:flex-start}.packs figcaption{width:100%}
.pack{width:calc(50% - 5px);aspect-ratio:5/8;display:flex;flex-direction:column;padding:12px 10px;font-family:'Barlow Condensed';text-transform:uppercase}
.pack.fb{background:var(--fb);color:var(--carbon)}.pack.bk{background:#20232a;color:var(--ice);box-shadow:inset 0 0 0 2px var(--bk)}
.pack .pk{width:30px;height:30px}.pack b{margin-top:auto;font-size:12px;letter-spacing:.2em}.pack em{font-style:normal;font-weight:800;font-size:22px;line-height:1}.pack span{font-size:11px;letter-spacing:.14em;opacity:.8;margin-top:6px}
.coin{flex:1;display:flex;align-items:center;gap:10px;font-family:'Barlow Condensed';font-size:30px;font-weight:700}.coin .mk{width:30px;height:30px;color:var(--ice)}
.type{color:#9aa0a8;font-size:13px;margin:14px 0 0}.type a,.rcp a{color:var(--ice)}
.sec{border-top:1px solid #2a2e35;padding:44px 0}.sec h2{font-size:40px;font-weight:800;margin-bottom:16px}
.rcs{display:grid;grid-template-columns:repeat(2,1fr);gap:12px}.rcp{margin:0;background:var(--graphite);border-radius:6px;padding:18px}
.rcrow{display:flex;align-items:center;gap:18px;flex-wrap:wrap}.rcbig{width:76px;height:76px}.rclight{background:var(--ice);border-radius:6px;padding:8px;display:grid}.rclight svg{width:44px;height:44px}
.price{display:inline-flex;align-items:center;gap:6px;font:700 24px 'Barlow Condensed'}.price svg{width:20px;height:20px}.price.small{font-size:16px;color:#c9ccd0}.price.small svg{width:14px;height:14px}
.rcp figcaption{text-transform:none;letter-spacing:0;font-size:13px;color:#c4c6c9;margin-top:14px}.rcp figcaption b{color:var(--ice);display:block;margin-bottom:2px}
.pals{display:grid;gap:18px}.pal h4{font-size:18px;margin-bottom:8px}.sw{display:flex}.sw span{flex:1;padding:22px 12px 10px;font:600 12px Barlow;letter-spacing:.04em}.sw span b{display:block;text-transform:uppercase;font-size:11px;opacity:.8}.pal p{color:#9aa0a8;font-size:13px;margin:8px 0 0}
.typo .t1{font:900 64px/0.9 'Barlow Condensed';text-transform:uppercase}.typo .t2{font:700 28px 'Barlow Condensed';text-transform:uppercase;letter-spacing:.04em;color:#c4c6c9}.typo .t3{font:400 16px Barlow;max-width:620px;color:#c4c6c9}.typo .t4{font:700 40px 'Barlow Condensed';font-variant-numeric:tabular-nums}
.note{color:#9aa0a8;font-size:13px}
@media (max-width:900px){.grid{grid-template-columns:repeat(2,1fr)}.cell.wide{grid-column:span 2}.prop header{grid-template-columns:1fr}.rcs{grid-template-columns:1fr}}
</style></head><body><main>
<h1><small>Rebranding · entrega 1 · para aprovação</small>Draft Rivals<br>seis caminhos de identidade</h1>
<p class="lead">Nada desta página está aplicado no jogo. Cada proposta mostra a marca nas situações em que ela vai viver: menu, embalagem, ícone, tamanhos pequenos e moeda. Os símbolos são desenhos próprios; os nomes por extenso usam Barlow Condensed (licença OFL, já no projeto) e serão convertidos em contorno na versão aprovada. Paleta desta página: a sugerida no briefing.</p>
<nav class="toc">${Object.keys(P).map((k) => `<a href="#p${k}">${k} · ${P[k].name}</a>`).join('')}<a href="#rc">Rivals Credits</a><a href="#paleta">Paletas</a><a href="#tipo">Tipografia</a></nav>
${Object.keys(P).map(card).join('\n')}
<section class="sec" id="rc"><h2>Rivals Credits · quatro símbolos</h2><p class="note">Uma moeda só para futebol e basquete. Cada símbolo aparece grande, em fundo claro e aplicado em preço, recompensa e 16 px. Nenhum é uma bolinha dourada.</p><div class="rcs">${rcHtml}</div></section>
<section class="sec" id="paleta"><h2>Paletas</h2><div class="pals">${palHtml}</div><p class="note">O verde marca o futebol e o laranja o basquete; a marca principal fica em carbon/ice e funciona em preto e branco. As duas cores juntas só aparecem onde a rivalidade entre modalidades é o assunto (ex.: tela inicial).</p></section>
<section class="sec typo" id="tipo"><h2>Hierarquia tipográfica</h2><div class="t1">Final de temporada</div><div class="t2">Draft de futebol · rodada 3 de 5</div><p class="t3">Texto de interface em Barlow 400/600: atributos, descrições, mensagens. A condensada fica nos títulos, números de placar e rótulos curtos; nunca em parágrafos.</p><div class="t4">87 · PG · 2.450</div><p class="note">Barlow e Barlow Condensed: SIL Open Font License, uso e distribuição livres no jogo. Rajdhani, Teko, Oswald, Saira Condensed, Archivo, Inter e Space Grotesk também são OFL. Recomendação: ficar com a família Barlow (já embutida no jogo, sem download).</p></section>
</main></body></html>`;
fs.writeFileSync(path.join(OUT, 'index.html'), html);
console.log(`propostas geradas em ${path.relative(ROOT, OUT)}: ${fs.readdirSync(OUT).length} arquivos`);
