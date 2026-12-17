// Janela de confirmação do jogo (Etapa 6, parte 34), no lugar do confirm() do navegador, que no
// app aparecia como caixinha do Windows ("parece programa antigo"). Devolve uma Promise<boolean>.
// Enter confirma, Esc ou clicar fora cancela; o foco volta para onde estava.

/**
 * @param {string} message texto da pergunta
 * @param {{title?: string, ok?: string, cancel?: string, danger?: boolean}} [o]
 * @returns {Promise<boolean>}
 */
import { playSound } from './audio.js';

export function ask(message, { title = 'Confirmar', ok = 'Confirmar', cancel = 'Cancelar', danger = false } = {}) {
  return new Promise((resolve) => {
    const before = document.activeElement;
    const mk = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
    const back = mk('div', 'ui-ask-back');
    const box = mk('div', `ui-ask${danger ? ' danger' : ''}`);
    box.setAttribute('role', 'alertdialog');
    box.setAttribute('aria-modal', 'true');
    const h = mk('h3', 'ui-ask-title', title);
    h.id = `ui-ask-t${Date.now()}`;
    const p = mk('p', 'ui-ask-msg', message);
    p.id = `${h.id}m`;
    box.setAttribute('aria-labelledby', h.id);
    box.setAttribute('aria-describedby', p.id);
    const no = mk('button', 'btn ghost', cancel);
    const yes = mk('button', `btn${danger ? ' danger' : ''}`, ok);
    no.type = yes.type = 'button';
    const row = mk('div', 'ui-ask-row');
    row.append(no, yes);
    box.append(h, p, row);
    back.append(box);
    let done = false;
    const end = (v) => {
      if (done) return;
      done = true;
      playSound(v ? 'confirmar' : 'fechar');
      document.removeEventListener('keydown', onKey, true);
      back.classList.add('out');
      setTimeout(() => back.remove(), 140);
      try { before?.focus?.(); } catch {}
      resolve(v);
    };
    const onKey = (e) => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); end(false); }
      else if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); end(document.activeElement !== no); }
      else if (e.key === 'Tab') { e.preventDefault(); (document.activeElement === yes ? no : yes).focus(); }
    };
    yes.onclick = () => end(true);
    no.onclick = () => end(false);
    back.addEventListener('click', (e) => { if (e.target === back) end(false); });
    document.addEventListener('keydown', onKey, true);
    document.body.append(back);
    playSound('abrir');
    yes.focus();
  });
}
