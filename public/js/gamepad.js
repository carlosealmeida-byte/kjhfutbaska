// Controle (gamepad) — Fase 8. Navegação básica pela Gamepad API, sem biblioteca:
//   direcional / analógico esquerdo → setas (a tela trata, ex.: menu do Início, álbum) ou move o foco
//   A → confirma (clique no que está em foco) · B → Esc (fecha janela) ou volta
//   LB / RB → Q / E (troca futebol e basquete no Início)
// O laço só roda enquanto há controle conectado. padActions() é pura (testada no Node).

const DEADZONE = 0.55;
const REPEAT_MS = 220; // segurar o direcional repete o movimento
const BUTTON = { A: 0, B: 1, LB: 4, RB: 5, UP: 12, DOWN: 13, LEFT: 14, RIGHT: 15 };

/** Estado lógico do controle: quais ações estão pressionadas agora. */
export function padState(pad) {
  const b = (i) => !!pad?.buttons?.[i]?.pressed;
  const ax = pad?.axes ?? [];
  return {
    up: b(BUTTON.UP) || (ax[1] ?? 0) < -DEADZONE, down: b(BUTTON.DOWN) || (ax[1] ?? 0) > DEADZONE,
    left: b(BUTTON.LEFT) || (ax[0] ?? 0) < -DEADZONE, right: b(BUTTON.RIGHT) || (ax[0] ?? 0) > DEADZONE,
    a: b(BUTTON.A), b: b(BUTTON.B), lb: b(BUTTON.LB), rb: b(BUTTON.RB),
  };
}

/**
 * Ações a disparar neste quadro: o que acabou de ser apertado, e direção segurada repete a cada REPEAT_MS.
 * `held` guarda desde quando cada direção está apertada (mutável, por controle).
 */
export function padActions(prev, now, held = {}, t = 0) {
  const out = [];
  for (const k of ['up', 'down', 'left', 'right']) {
    if (now[k] && !prev[k]) { out.push(k); held[k] = t; }
    else if (now[k] && t - (held[k] ?? t) >= REPEAT_MS) { out.push(k); held[k] = t; }
    else if (!now[k]) delete held[k];
  }
  for (const k of ['a', 'b', 'lb', 'rb']) if (now[k] && !prev[k]) out.push(k);
  return out;
}

const KEY = { up: 'ArrowUp', down: 'ArrowDown', left: 'ArrowLeft', right: 'ArrowRight', b: 'Escape', lb: 'q', rb: 'e' };
const FOCUSABLE = 'a[href], button:not([disabled]), select:not([disabled]), input:not([disabled]), summary, [tabindex]:not([tabindex="-1"])';

/** Dispara a tecla no elemento em foco; devolve true se alguma tela tratou (preventDefault). */
function key(k) {
  const target = document.activeElement && document.activeElement !== document.body ? document.activeElement : document;
  const ev = new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true });
  target.dispatchEvent(ev);
  return ev.defaultPrevented;
}
/** Move o foco para o próximo/anterior elemento visível (ordem do Tab). */
function moveFocus(dir) {
  const list = [...document.querySelectorAll(FOCUSABLE)].filter((n) => n.offsetParent !== null || n.getClientRects().length);
  if (!list.length) return;
  const i = list.indexOf(document.activeElement);
  const next = list[(i < 0 ? (dir > 0 ? 0 : list.length - 1) : (i + dir + list.length) % list.length)];
  next.focus();
  next.scrollIntoView?.({ block: 'nearest' });
}

function act(a) {
  document.documentElement.classList.add('pad'); // mostra o contorno de foco (some ao usar o mouse)
  if (a === 'a') { const n = document.activeElement; if (n && n !== document.body) n.click(); return; }
  if (a === 'b') { if (!key('Escape') && !document.querySelector('.ui-ask-back, .sq-modal, .pk-stage')) history.back(); return; }
  if (a === 'lb' || a === 'rb') { key(KEY[a]); return; }
  if (!key(KEY[a])) moveFocus(a === 'down' || a === 'right' ? 1 : -1);
}

/** Liga o suporte a controle. Devolve a função que desliga. */
export function startGamepad() {
  if (!('getGamepads' in navigator)) return () => {};
  const prev = new Map(), held = new Map();
  let raf = 0;
  const loop = (t) => {
    const pads = [...navigator.getGamepads()].filter(Boolean);
    if (!pads.length) { raf = 0; return; }
    for (const pad of pads) {
      const now = padState(pad);
      if (!held.has(pad.index)) held.set(pad.index, {});
      for (const a of padActions(prev.get(pad.index) ?? {}, now, held.get(pad.index), t)) act(a);
      prev.set(pad.index, now);
    }
    raf = requestAnimationFrame(loop);
  };
  const on = () => { if (!raf) raf = requestAnimationFrame(loop); };
  const mouse = () => document.documentElement.classList.remove('pad');
  addEventListener('gamepadconnected', on);
  addEventListener('mousemove', mouse, { passive: true });
  if ([...navigator.getGamepads()].some(Boolean)) on();
  return () => { cancelAnimationFrame(raf); removeEventListener('gamepadconnected', on); removeEventListener('mousemove', mouse); };
}
