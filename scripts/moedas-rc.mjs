// Propostas novas do símbolo do Rivals Credits (pendência da marca, 18/12/2026).
// O usuário não gostou do RC 1 e pediu ideias que combinem com o logo B: letras de cantos
// arredondados e o corte diagonal do D R. Gera os SVGs (uma cor, currentColor) e uma página de
// comparação com cada símbolo grande, num preço, num prêmio e nos tamanhos mínimos (16/20/24 px).
//   node scripts/moedas-rc.mjs   →  brand/propostas/rc2-*.svg  e  docs/rebranding/moedas/index.html
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const OUT_SVG = path.join(ROOT, 'brand/propostas');
const OUT_PAGE = path.join(ROOT, 'docs/rebranding/moedas');

// O R do logo B (x 56–95, y 20–80) e o corte da marca: a mesma diagonal, a mesma espessura.
const R_PATH = 'M56 20 H80 C89 20 94 26 94 35 V42 C94 49 90 53 85 55 L95 80 H80 L72 57 H70 V80 H56 Z M70 32 H78 C80 32 81 33 81 35 V43 C81 45 80 46 78 46 H70 Z';
const R_BOX = { cx: 75.5, cy: 50 };
const CUT = (w = 5) => `<path d="M60 4 L40 96" stroke="#000" stroke-width="${w}"/>`;
const R = (k, cx = 50, cy = 50, fill = '#fff') => `<path fill="${fill}" fill-rule="evenodd" transform="translate(${cx} ${cy}) scale(${k}) translate(${-R_BOX.cx} ${-R_BOX.cy})" d="${R_PATH}"/>`;
/** Forma cheia (branco na máscara) menos o que vai vazado (preto); tudo em currentColor. */
const masked = (id, shapes, holes) => `<defs><mask id="${id}" maskUnits="userSpaceOnUse" x="0" y="0" width="100" height="100"><rect width="100" height="100" fill="#000"/>${shapes}${holes}</mask></defs><rect width="100" height="100" fill="currentColor" mask="url(#${id})"/>`;

// Borda dentada de ficha: 12 entalhes no aro.
const notches = Array.from({ length: 12 }, (_, i) => `<rect x="46" y="0" width="8" height="9" rx="1.5" fill="#000" transform="rotate(${i * 30 + 15} 50 50)"/>`).join('');

const IDEAS = {
  1: { name: 'Ficha de aposta', idea: 'A ficha com o aro dentado (como as de mesa) e o R da marca vazado no meio, cortado pela diagonal do logo. É a mais "moeda" das seis e continua de uma cor só.',
    svg: masked('m1', `<circle cx="50" cy="50" r="47" fill="#fff"/>${notches}`, `${R(0.78, 51, 50, '#000')}${CUT(4.5)}`) },
  2: { name: 'Pilha de créditos', idea: 'Três fichas vistas de lado, empilhadas e inclinadas no ângulo do corte. Não tem letra: lê como "dinheiro do jogo" e cabe bem em 16 px.',
    svg: masked('m2', [24, 44, 64].map((y, i) => `<path fill="#fff" d="M${18 + i * 4} ${y} H${88 - i * 4} L${82 - i * 4} ${y + 14} H${12 + i * 4} Z"/>`).join(''), CUT(4)) },
  3: { name: 'R na ficha', idea: 'O R do logo B dentro de um aro fino, e a diagonal atravessando os dois. É a marca virando moeda: o mesmo R que está no topo do jogo.',
    svg: masked('m3', `<circle cx="50" cy="50" r="47" fill="#fff"/><circle cx="50" cy="50" r="39" fill="#000"/>${R(0.95, 51, 50)}`, CUT(5)) },
  4: { name: 'Ingresso', idea: 'Um ingresso com os recortes laterais e a perfuração em diagonal, no ângulo do corte da marca, com o R vazado. Lembra "entrada" no draft e no campeonato.',
    svg: masked('m4', '<rect x="4" y="20" width="92" height="60" rx="8" fill="#fff"/>', `<circle cx="4" cy="50" r="9" fill="#000"/><circle cx="96" cy="50" r="9" fill="#000"/>${[0, 1, 2, 3, 4, 5].map((i) => `<circle cx="${62 - i * 4.6}" cy="${24 + i * 10.4}" r="2.1" fill="#000"/>`).join('')}${R(0.62, 31, 50, '#000')}<path fill="#000" fill-rule="evenodd" d="M88 33 H74 C68 33 64 37 64 43 V57 C64 63 68 67 74 67 H88 V59 H75 C73.5 59 72.5 58 72.5 56.5 V43.5 C72.5 42 73.5 41 75 41 H88 Z"/>`) },
  5: { name: 'Losango de pick', idea: 'O losango do "pick" do draft, com o R vazado e a diagonal. Fica diferente de qualquer moeda de outro jogo e combina com os cortes em ângulo das telas.',
    svg: masked('m5', '<path fill="#fff" d="M50 3 L97 50 L50 97 L3 50 Z"/>', `${R(0.68, 51, 50, '#000')}${CUT(4)}`) },
  6: { name: 'C cortado', idea: 'Um C no desenho das letras do logo (cantos arredondados, traço grosso) atravessado pela diagonal, que passa do C como no ¢ e no €. Lê como símbolo de moeda, igual ao R 1, mas com C de Credits.',
    svg: masked('m6', '<path fill="#fff" fill-rule="evenodd" d="M86 18 H36 C22 18 14 27 14 40 V60 C14 73 22 82 36 82 H86 V67 H38 C32 67 30 64 30 58 V42 C30 36 32 33 38 33 H86 Z"/><path d="M63 4 L37 96" stroke="#fff" stroke-width="7"/>',
      '<path d="M63 4 L37 96" stroke="#000" stroke-width="2.5"/>') },
};
const RC1 = 'M26 10 H58 C74 10 84 20 84 35 C84 47 77 55 67 58 L86 90 H68 L51 61 H43 V90 H26 Z M43 25 H57 C63 25 67 29 67 35 C67 41 63 45 57 45 H43 Z M12 62 H50 V70 H12 Z M12 76 H50 V84 H12 Z';

const svgFile = (inner) => `<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" width="200" height="200">${inner}</svg>\n`;
fs.mkdirSync(OUT_PAGE, { recursive: true });
for (const [k, v] of Object.entries(IDEAS)) fs.writeFileSync(path.join(OUT_SVG, `rc2-${k}.svg`), svgFile(v.svg));

// Na página, cada símbolo vira um <svg> inline (ids únicos por uso, por causa das máscaras).
let uses = 0;
const icon = (k, size, extra = '') => {
  const inner = k === 'rc1' ? `<path fill="currentColor" fill-rule="evenodd" d="${RC1}"/>` : IDEAS[k].svg.replaceAll(`id="m${k}"`, `id="m${k}u${++uses}"`).replaceAll(`url(#m${k})`, `url(#m${k}u${uses})`);
  return `<svg class="ic ${extra}" viewBox="0 0 100 100" width="${size}" height="${size}" aria-hidden="true">${inner}</svg>`;
};
const card = (k, title, idea) => `<figure class="prop">
  <div class="big">${icon(k, 150)}</div>
  <figcaption><b>${title}</b><span>${idea}</span></figcaption>
  <div class="uses">
    <div class="dark"><span class="price">${icon(k, 18)}1.200</span><span class="price court">${icon(k, 18)}300</span><span class="tiny">${icon(k, 16)}${icon(k, 20)}${icon(k, 24)}${icon(k, 32)}</span></div>
    <div class="light"><span class="price">${icon(k, 18)}1.200</span><span class="tiny">${icon(k, 16)}${icon(k, 24)}</span></div>
    <div class="dark wallet"><span class="w">${icon(k, 26)}</span><span><b>15.000</b><small>RIVALS CREDITS</small></span></div>
    <div class="dark btn"><span class="buy">Comprar · ${icon(k, 16)} 800</span></div>
  </div>
  ${k === 'rc1' ? '' : `<a href="../../../brand/propostas/rc2-${k}.svg">rc2-${k}.svg</a>`}
</figure>`;

const html = `<!DOCTYPE html>
<html lang="pt-BR"><head><meta charset="utf-8"><title>Rivals Credits — propostas novas do símbolo</title>
<meta name="viewport" content="width=device-width, initial-scale=1">
<style>
  @font-face { font-family: "Barlow Condensed"; font-weight: 800; src: url("../../../public/fonts/barlow-condensed-latin-800-normal.woff2") format("woff2"); }
  @font-face { font-family: "Barlow Condensed"; font-weight: 900; font-style: normal; src: url("../../../public/fonts/barlow-condensed-latin-900-normal.woff2") format("woff2"); }
  @font-face { font-family: "Barlow Condensed"; font-weight: 700; src: url("../../../public/fonts/barlow-condensed-latin-700-normal.woff2") format("woff2"); }
  :root { --bg: #0a0d12; --bg2: #12161c; --text: #eef1f5; --muted: #8b95a5; --pitch: #22c58b; --court: #ff7a2e; }
  * { box-sizing: border-box; }
  body { margin: 0; padding: 2.5rem clamp(1rem, 4vw, 3rem); background: var(--bg); color: var(--text); font: 15px/1.5 "Barlow", system-ui, sans-serif; }
  h1 { margin: 0 0 .3rem; font: italic 900 2.4rem/1 "Barlow Condensed", "Arial Narrow", sans-serif; text-transform: uppercase; }
  .lead { max-width: 60rem; color: var(--muted); }
  .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(330px, 1fr)); gap: 1.2rem; margin-top: 1.6rem; }
  .prop { margin: 0; display: grid; gap: .8rem; padding: 1.2rem; border: 1px solid rgba(255,255,255,.08); border-radius: 12px; background: var(--bg2); }
  .prop.now { border-style: dashed; }
  .big { display: grid; place-items: center; padding: 1rem; border-radius: 8px; background: radial-gradient(circle at 50% 40%, #1b2129, #0d1015); color: var(--text); }
  figcaption { display: grid; gap: .25rem; }
  figcaption b { font: italic 900 1.4rem/1 "Barlow Condensed", "Arial Narrow", sans-serif; text-transform: uppercase; }
  figcaption span { color: var(--muted); font-size: .9rem; }
  .uses { display: grid; gap: .45rem; }
  .uses > div { display: flex; flex-wrap: wrap; gap: 1rem; align-items: center; padding: .55rem .8rem; border-radius: 6px; }
  .dark { background: #0d1015; color: var(--text); }
  .light { background: #f2f4f7; color: #0b0d10; }
  .price { display: inline-flex; gap: .25rem; align-items: center; font: 700 1.15rem/1 "Barlow Condensed", "Arial Narrow", sans-serif; font-variant-numeric: tabular-nums; }
  .price.court { color: var(--court); }
  .tiny { display: inline-flex; gap: .6rem; align-items: center; margin-left: auto; }
  .wallet { gap: .6rem !important; }
  .wallet b { display: block; font: 800 1.15rem/1 "Barlow Condensed", "Arial Narrow", sans-serif; }
  .wallet small { color: var(--muted); font: 700 .62rem/1 "Barlow Condensed", sans-serif; letter-spacing: .12em; }
  .buy { display: inline-flex; gap: .3rem; align-items: center; padding: .5rem .9rem; border-radius: 6px; background: var(--pitch); color: #03140d; font: 800 .95rem/1 "Barlow Condensed", "Arial Narrow", sans-serif; }
  a { color: var(--muted); font-size: .85rem; }
  .ic { flex: none; }
</style></head><body>
<h1>Rivals Credits · ideias novas</h1>
<p class="lead">Seis símbolos novos para a moeda, no desenho do logo B: letras de cantos arredondados, traço grosso e a mesma diagonal que corta o D R. Todos são de uma cor só e seguem a cor do número ao lado, sem dourado e sem brilho. Cada um aparece grande, num preço no escuro e no claro, num prêmio laranja, nos tamanhos mínimos (16, 20, 24 e 32 px), na carteira do topo e num botão de compra. O RC 1, que está no jogo hoje, aparece por último para comparar.</p>
<div class="grid">
${Object.entries(IDEAS).map(([k, v]) => card(k, `${k} · ${v.name}`, v.idea)).join('\n')}
${card('rc1', 'Hoje no jogo · RC 1', 'O R com duas barras, como o € e o ¥. Fica no jogo até você escolher.').replace('class="prop"', 'class="prop now"')}
</div>
</body></html>
`;
fs.writeFileSync(path.join(OUT_PAGE, 'index.html'), html);
console.log(`${Object.keys(IDEAS).length} símbolos em brand/propostas/rc2-*.svg e a página docs/rebranding/moedas/index.html`);
