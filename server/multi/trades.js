// Trocas entre amigos (Fase 9): oferta → aceite (ou recusa) → confirmação de quem ofereceu.
//
// - Na oferta, as cartas oferecidas ficam bloqueadas (não podem ser vendidas, entregues em
//   desafio nem oferecidas em outra troca). No aceite, as cartas pedidas também.
// - A confirmação troca tudo numa transação: confere de novo dono, bloqueio e moedas; se algo
//   não bate, nada muda e a troca vira "falhou" (com as cartas desbloqueadas).
// - Recusar/cancelar desbloqueia. Cada passo fica no histórico da troca.
// Cartas escaladas no Meu time, cartas não trocáveis e cartas de outro esporte são recusadas.
// Fase 13: proposta parada (sem resposta ou sem confirmação) expira em EXPIRE_HOURS e libera as
// cartas (status "cancelled" com "expire" no histórico). Quem recebe pode responder com uma
// contraproposta: a original é recusada e uma nova sai no sentido inverso, ligada a ela.

import { newId, nowIso } from '../lib/ids.js';
import { PackError } from '../packs/engine.js';

export const EXPIRE_HOURS = 48;
/** Prazos que quem propõe pode escolher (em horas). */
export const EXPIRE_CHOICES = [12, 24, 48, 72];

export function tradeService(db, repos, { squads, clock = () => new Date(), expireHours = EXPIRE_HOURS }) {
  const load = squads.load;
  const listeners = new Set(); // (userIds[]) => void — o hub avisa as duas pessoas
  const now = () => clock().toISOString();
  const notify = (ids) => { for (const fn of listeners) fn(ids); };

  function getTrade(id) {
    const t = db.get('SELECT * FROM trades WHERE id = ?', [id]);
    if (!t) throw new PackError(404, 'Troca não encontrada');
    return { ...t, offer: JSON.parse(t.offer_json), request: JSON.parse(t.request_json), history: JSON.parse(t.history_json) };
  }
  const saveTrade = (t) => db.run('UPDATE trades SET status = ?, history_json = ?, updated_at = ? WHERE id = ?', [t.status, t.history, now(), t.id]);
  const log = (t, by, action, note = null) => t.history.push({ at: now(), by, action, ...(note ? { note } : {}) });

  function inSquad(userId, sport) {
    const sq = squads.activeSquad(userId, sport);
    return new Set(sq ? [...JSON.parse(sq.slots_json), ...JSON.parse(sq.bench_json)].filter(Boolean) : []);
  }

  /** Confere cartas de um lado da troca. lockedOk: aceitar cartas já bloqueadas (por esta troca). */
  function checkCards(ownerId, sport, ids, { lockedOk = false } = {}) {
    if (!Array.isArray(ids)) throw new PackError(400, 'Lista de cartas inválida');
    if (new Set(ids).size !== ids.length) throw new PackError(400, 'A mesma carta aparece duas vezes');
    if (ids.length > 20) throw new PackError(400, 'No máximo 20 cartas de cada lado');
    const squad = inSquad(ownerId, sport);
    return ids.map((u) => {
      const r = db.get('SELECT id, card_id, locked, tradeable FROM user_cards WHERE id = ? AND user_id = ?', [String(u), ownerId]);
      const c = r && load(r.card_id);
      if (!c || c.sport !== sport) throw new PackError(409, 'Uma das cartas não está mais na coleção de quem deveria entregá-la');
      if (!r.tradeable) throw new PackError(409, `${c.player_name}: carta não trocável`);
      if (r.locked && !lockedOk) throw new PackError(409, `${c.player_name}: carta bloqueada (já está em outra troca)`);
      if (!r.locked && lockedOk) throw new PackError(409, `${c.player_name}: carta não está reservada para esta troca`);
      if (squad.has(r.id)) throw new PackError(409, `${c.player_name} está escalado no Meu time`);
      return r;
    });
  }
  const lock = (ids, on) => { for (const id of ids) db.run('UPDATE user_cards SET locked = ? WHERE id = ?', [on ? 1 : 0, id]); };
  function coinsOk(userId, sport, n) {
    if (!Number.isInteger(n) || n < 0) throw new PackError(400, 'Valor de RC inválido');
    if (n > repos.users.progress(userId, sport).coins) throw new PackError(402, 'RC insuficientes para esta troca');
  }
  const side = (o) => {
    const list = o?.user_card_ids ?? [];
    if (!Array.isArray(list)) throw new PackError(400, 'Lista de cartas inválida');
    return { user_card_ids: list.map(String), coins: Number(o?.coins ?? 0) };
  };

  /** Prazo desta troca: o escolhido na proposta (guardado no histórico) ou o padrão. */
  const hoursOf = (t) => t.history.find((h) => h.action === 'offer')?.hours ?? expireHours;

  function tradeOut(t, viewerId) {
    const u = (id) => { const x = repos.users.get(id); return { id, username: x?.username, display_name: x?.display_name }; };
    // A carta de cada cópia, guardada na oferta (a cópia pode ter sido vendida depois).
    const snap = t.history.find((h) => h.action === 'offer')?.cards ?? {};
    const fill = (list) => list.map((uc) => ({ user_card_id: uc, card_id: snap[uc] ?? db.get('SELECT card_id FROM user_cards WHERE id = ?', [uc])?.card_id ?? null }));
    const offer = fill(t.offer.user_card_ids), request = fill(t.request.user_card_ids);
    return {
      id: t.id, sport: t.sport, status: t.status, created_at: t.created_at, updated_at: t.updated_at,
      from: u(t.from_user_id), to: u(t.to_user_id), direction: t.from_user_id === viewerId ? 'out' : 'in',
      offer: { cards: offer, coins: t.offer.coins }, request: { cards: request, coins: t.request.coins },
      history: t.history.map(({ cards, ...h }) => h),
      expired: t.history.some((h) => h.action === 'expire'),
      counter_of: t.history.find((h) => h.action === 'offer')?.counter_of ?? null,
      countered_by: t.history.find((h) => h.action === 'counter')?.note ?? null,
      expire_hours: hoursOf(t),
      expires_at: ['pending', 'accepted'].includes(t.status) ? new Date(Date.parse(t.updated_at) + hoursOf(t) * 3600e3).toISOString() : null,
      card_ids: [...new Set([...offer, ...request].map((x) => x.card_id).filter(Boolean))],
    };
  }
  /** Expira as trocas paradas há mais que o prazo de cada uma (desde a última ação). Devolve quantas. */
  function sweep() {
    const t0 = clock().getTime();
    const cutoff = new Date(t0 - Math.min(...EXPIRE_CHOICES, expireHours) * 3600e3).toISOString();
    const old = db.all("SELECT id FROM trades WHERE status IN ('pending','accepted') AND updated_at < ?", [cutoff])
      .filter(({ id }) => { const t = getTrade(id); return Date.parse(t.updated_at) + hoursOf(t) * 3600e3 < t0; });
    const users = new Set();
    for (const { id } of old) {
      db.transaction(() => {
        const t = getTrade(id);
        if (!['pending', 'accepted'].includes(t.status)) return;
        release(t);
        t.status = 'cancelled';
        log(t, null, 'expire', `sem resposta em ${hoursOf(t)} h`);
        saveTrade(t);
        users.add(t.from_user_id); users.add(t.to_user_id);
      });
    }
    if (users.size) notify([...users]);
    return old.length;
  }
  const mustBe = (t, userId) => { if (t.from_user_id !== userId && t.to_user_id !== userId) throw new PackError(404, 'Troca não encontrada'); };

  function release(t) {
    lock(t.offer.user_card_ids.filter((id) => db.get('SELECT 1 AS x FROM user_cards WHERE id = ? AND user_id = ?', [id, t.from_user_id])), false);
    if (t.status === 'accepted') lock(t.request.user_card_ids.filter((id) => db.get('SELECT 1 AS x FROM user_cards WHERE id = ? AND user_id = ?', [id, t.to_user_id])), false);
  }

  return {
    onChange(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    sweep,
    expireHours,
    expireChoices: EXPIRE_CHOICES,

    list(userId, sport) {
      sweep();
      return db.all(`SELECT id FROM trades WHERE sport = ? AND (from_user_id = ? OR to_user_id = ?)
                     ORDER BY CASE WHEN status IN ('pending','accepted') THEN 0 ELSE 1 END, updated_at DESC LIMIT 40`, [sport, userId, userId])
        .map((r) => tradeOut(getTrade(r.id), userId));
    },
    get(userId, id) { const t = getTrade(id); mustBe(t, userId); return tradeOut(t, userId); },

    /** Cartas que uma pessoa pode trocar (para montar a proposta). */
    tradeable(ownerId, sport) {
      sweep();
      const squad = inSquad(ownerId, sport);
      return db.all(`SELECT uc.id, uc.card_id FROM user_cards uc JOIN cards c ON c.id = uc.card_id
                     WHERE uc.user_id = ? AND c.sport = ? AND uc.tradeable = 1 AND uc.locked = 0 ORDER BY c.overall DESC, c.id LIMIT 500`, [ownerId, sport])
        .filter((r) => !squad.has(r.id)).map((r) => ({ user_card_id: r.id, card_id: r.card_id }));
    },

    offer(fromId, { sport, to, offer, request, counterOf = null, hours = null }) {
      if (hours != null && !EXPIRE_CHOICES.includes(Number(hours))) throw new PackError(400, `Prazo inválido (escolha ${EXPIRE_CHOICES.join(', ')} horas)`);
      const target = repos.users.getByUsername(String(to ?? ''));
      if (!target) throw new PackError(404, 'Jogador não encontrado');
      if (target.id === fromId) throw new PackError(400, 'Não dá para trocar com você mesmo');
      const o = side(offer), q = side(request);
      if (!o.user_card_ids.length && !q.user_card_ids.length) throw new PackError(400, 'A troca precisa ter pelo menos uma carta');
      const id = newId('tr');
      db.transaction(() => {
        const mine = checkCards(fromId, sport, o.user_card_ids);
        checkCards(target.id, sport, q.user_card_ids);
        coinsOk(fromId, sport, o.coins);
        if (!Number.isInteger(q.coins) || q.coins < 0) throw new PackError(400, 'Valor de RC inválido');
        lock(o.user_card_ids, true);
        const t = { id, history: [] };
        log(t, fromId, 'offer');
        if (counterOf) t.history[0].counter_of = counterOf;
        if (hours != null) t.history[0].hours = Number(hours);
        // guarda quais cartas eram (para o histórico continuar legível depois da troca)
        t.history[0].cards = Object.fromEntries([...mine, ...q.user_card_ids.map((u) => db.get('SELECT id, card_id FROM user_cards WHERE id = ?', [u]))].map((r) => [r.id, r.card_id]));
        db.run('INSERT INTO trades (id, sport, from_user_id, to_user_id, offer_json, request_json, history_json, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
          [id, sport, fromId, target.id, o, q, t.history, now(), now()]);
      });
      notify([fromId, target.id]);
      return this.get(fromId, id);
    },

    /**
     * Contraproposta de quem recebeu: a original vira "recusada" (cartas liberadas) e sai uma proposta
     * nova para quem ofereceu, com as cartas/moedas que esta pessoa quer dar e pedir. Tudo ou nada.
     */
    counter(userId, id, { offer, request }) {
      let t, nt;
      db.transaction(() => {
        t = getTrade(id);
        mustBe(t, userId);
        if (t.to_user_id !== userId) throw new PackError(403, 'Só quem recebeu a proposta pode fazer contraproposta');
        if (t.status !== 'pending') throw new PackError(409, 'Essa troca não está mais aberta');
        release(t);
        t.status = 'rejected';
        saveTrade(t);
        const from = repos.users.get(t.from_user_id);
        nt = this.offer(userId, { sport: t.sport, to: from.username, offer, request, counterOf: t.id, hours: t.history.find((h) => h.action === 'offer')?.hours ?? null });
        log(t, userId, 'counter', nt.id);
        saveTrade(t);
      });
      notify([t.from_user_id, t.to_user_id]);
      return nt;
    },

    accept(userId, id) {
      sweep();
      let t;
      db.transaction(() => {
        t = getTrade(id);
        mustBe(t, userId);
        if (t.to_user_id !== userId) throw new PackError(403, 'Só quem recebeu a proposta pode aceitar');
        if (t.status !== 'pending') throw new PackError(409, 'Essa troca não está mais aberta');
        checkCards(t.to_user_id, t.sport, t.request.user_card_ids);
        coinsOk(t.to_user_id, t.sport, t.request.coins);
        lock(t.request.user_card_ids, true);
        t.status = 'accepted';
        log(t, userId, 'accept');
        saveTrade(t);
      });
      notify([t.from_user_id, t.to_user_id]);
      return this.get(userId, id);
    },

    reject(userId, id) { return this.close(userId, id, 'rejected'); },
    cancel(userId, id) { return this.close(userId, id, 'cancelled'); },
    close(userId, id, status) {
      let t;
      db.transaction(() => {
        t = getTrade(id);
        mustBe(t, userId);
        if (!['pending', 'accepted'].includes(t.status)) throw new PackError(409, 'Essa troca já terminou');
        if (status === 'rejected' && t.to_user_id !== userId) throw new PackError(403, 'Só quem recebeu a proposta pode recusar');
        if (status === 'cancelled' && t.from_user_id !== userId) throw new PackError(403, 'Só quem fez a proposta pode cancelar');
        release(t);
        t.status = status;
        log(t, userId, status === 'rejected' ? 'reject' : 'cancel');
        saveTrade(t);
      });
      notify([t.from_user_id, t.to_user_id]);
      return this.get(userId, id);
    },

    /** Confirmação final de quem ofereceu: troca tudo de uma vez ou nada. */
    confirm(userId, id) {
      sweep();
      let t = getTrade(id);
      mustBe(t, userId);
      if (t.from_user_id !== userId) throw new PackError(403, 'Só quem fez a proposta confirma');
      if (t.status !== 'accepted') throw new PackError(409, t.status === 'pending' ? 'Espere a outra pessoa aceitar' : 'Essa troca já terminou');
      try {
        db.transaction(() => {
          t = getTrade(id);
          if (t.status !== 'accepted') throw new PackError(409, 'Essa troca já terminou');
          checkCards(t.from_user_id, t.sport, t.offer.user_card_ids, { lockedOk: true });
          checkCards(t.to_user_id, t.sport, t.request.user_card_ids, { lockedOk: true });
          coinsOk(t.from_user_id, t.sport, t.offer.coins);
          coinsOk(t.to_user_id, t.sport, t.request.coins);
          const move = (ids, from, to) => {
            for (const uc of ids) {
              const ch = db.run(`UPDATE user_cards SET user_id = ?, acquired_via = 'trade', via_ref = ?, locked = 0, is_new = 1, acquired_at = ?
                                 WHERE id = ? AND user_id = ? AND locked = 1`, [to, t.id, nowIso(), uc, from]).changes;
              if (ch !== 1) throw new PackError(409, 'Uma das cartas mudou durante a troca');
              db.run('INSERT OR IGNORE INTO user_card_discoveries (user_id, card_id) SELECT ?, card_id FROM user_cards WHERE id = ?', [to, uc]);
            }
          };
          move(t.offer.user_card_ids, t.from_user_id, t.to_user_id);
          move(t.request.user_card_ids, t.to_user_id, t.from_user_id);
          const net = t.request.coins - t.offer.coins; // positivo: quem ofereceu recebe
          if (net) { repos.users.addCoins(t.from_user_id, t.sport, net); repos.users.addCoins(t.to_user_id, t.sport, -net); }
          t.status = 'completed';
          log(t, userId, 'confirm');
          saveTrade(t);
          for (const u of [t.from_user_id, t.to_user_id]) repos.users.incrementStat(u, t.sport, 'trades_completed');
        });
      } catch (e) {
        if (!(e instanceof PackError)) throw e;
        // Falhou a conferência: registra a falha e devolve as cartas ao normal, sem trocar nada.
        db.transaction(() => {
          const f = getTrade(id);
          if (f.status !== 'accepted') return;
          release(f);
          f.status = 'failed';
          log(f, userId, 'fail', e.message);
          saveTrade(f);
        });
        notify([t.from_user_id, t.to_user_id]);
        throw e;
      }
      notify([t.from_user_id, t.to_user_id]);
      return this.get(userId, id);
    },
  };
}
