// Acha os pares "nome do atributo → número" pela estrutura da página: o número que fica na mesma
// caixa que o nome é o dele, seja qual for a ordem do texto (no 2kdb o número pode vir antes do nome).
// Usado na aba do jogador (injetado) e na página baixada (offscreen.html, com DOMParser).
function statPairsFrom(root) {
  const doc = root.ownerDocument || root;
  const out = [];
  const isNum = (t) => /^\d{1,3}$/.test(t);
  const ownText = (el) => [...el.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join(' ').replace(/\s+/g, ' ').trim();
  const numsIn = (el, skip) => {
    const res = [];
    const w = doc.createTreeWalker(el, 4 /* só texto */);
    for (let n = w.nextNode(); n; n = w.nextNode()) {
      if (skip.contains(n)) continue;
      const p = n.parentElement;
      if (p && /^(SCRIPT|STYLE|NOSCRIPT)$/.test(p.tagName)) continue;
      const t = n.textContent.trim();
      if (isNum(t)) res.push(+t);
    }
    return res;
  };
  for (const el of root.querySelectorAll('*')) {
    if (/^(SCRIPT|STYLE|NOSCRIPT|SVG|PATH)$/i.test(el.tagName)) continue;
    const label = ownText(el);
    if (!label || label.length > 40 || !/[a-z]/i.test(label) || /\d{2}/.test(label)) continue;
    let anc = el;
    for (let up = 0; up < 4 && anc.parentElement; up++) {
      anc = anc.parentElement;
      const nums = numsIn(anc, el);
      if (nums.length === 1) { out.push([label, nums[0]]); break; }
      if (nums.length > 1) break; // a caixa já tem números de outros atributos: não dá para saber
    }
  }
  return out;
}
