// Coleção 2.0 (Fase 6): favoritos, lista de desejos e a bandeja do comparador.
// Favoritos e desejos ficam no servidor (por perfil). A bandeja do comparador fica neste
// computador (localStorage), com no máximo 2 cartas do mesmo esporte.

const cache = new Map(); // sport -> { fav:Set, wish:Set }

/** Marcas do perfil neste esporte (com cache; `fresh` busca de novo). */
export async function loadMarks(api, sport, { fresh = false } = {}) {
  if (!fresh && cache.has(sport)) return cache.get(sport);
  const m = await api(`/api/${sport}/marks`).catch(() => ({ fav: [], wish: [] }));
  const out = { fav: new Set(m.fav), wish: new Set(m.wish) };
  cache.set(sport, out);
  return out;
}

/** Liga/desliga uma marca e atualiza o cache. Devolve o novo estado (true = marcada). */
export async function toggleMark(api, sport, cardId, kind) {
  const m = await loadMarks(api, sport);
  const on = !m[kind].has(cardId);
  await api(`/api/${sport}/marks`, { body: { card_id: cardId, kind, on } });
  if (on) m[kind].add(cardId); else m[kind].delete(cardId);
  return on;
}

export function clearMarksCache() { cache.clear(); }

// ---------------------------------------------------------------- comparador
const KEY = 'kjh.compare';
export function compareTray() {
  try { const v = JSON.parse(localStorage.getItem(KEY) ?? '[]'); return Array.isArray(v) ? v.filter((x) => x?.id && x?.sport).slice(0, 2) : []; } catch { return []; }
}
function saveTray(list) { try { localStorage.setItem(KEY, JSON.stringify(list)); } catch { /* sem armazenamento */ } }
/**
 * Põe uma carta na comparação. Carta de outro esporte recomeça a bandeja; com 2, a mais antiga sai.
 * Devolve a bandeja nova.
 */
export function addToCompare(card) {
  let list = compareTray().filter((x) => x.id !== card.id);
  if (list.length && list[0].sport !== card.sport) list = [];
  list.push({ id: card.id, sport: card.sport, name: card.player_name ?? card.player?.name ?? card.id });
  list = list.slice(-2);
  saveTray(list);
  return list;
}
export function removeFromCompare(id) { const list = compareTray().filter((x) => x.id !== id); saveTray(list); return list; }
export function clearCompare() { saveTray([]); }
