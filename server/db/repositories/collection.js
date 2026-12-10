// Coleção do usuário (Collection): cópias possuídas, descobertas e conclusão.
import { newId, parseJsonColumns } from '../../lib/ids.js';

export function collectionRepository(db) {
  return {
    /** Adiciona uma cópia de uma carta à coleção. */
    grant(userId, cardId, { via, ref = null, tradeable = true } = {}) {
      if (!via) throw new Error('via (origem) é obrigatória');
      const card = db.get('SELECT id, is_obtainable FROM cards WHERE id = ?', [cardId]);
      if (!card) throw new Error(`Carta não encontrada: ${cardId}`);
      const id = newId('uc');
      db.run(
        'INSERT INTO user_cards (id, user_id, card_id, acquired_via, via_ref, tradeable) VALUES (?, ?, ?, ?, ?, ?)',
        [id, userId, cardId, via, ref, tradeable],
      );
      return this.getOwned(id);
    },

    getOwned(userCardId) {
      const row = db.get(
        `SELECT uc.*, c.sport, c.player_id, c.rarity_id, c.overall, c.position
         FROM user_cards uc JOIN cards c ON c.id = uc.card_id WHERE uc.id = ?`,
        [userCardId],
      );
      return parseJsonColumns(row);
    },

    /** Cartas possuídas, com dados da carta. */
    list(userId, sport, { limit = 200, offset = 0, onlyNew = false } = {}) {
      return db
        .all(
          `SELECT uc.id AS user_card_id, uc.acquired_at, uc.acquired_via, uc.tradeable, uc.locked, uc.is_new, c.*
           FROM user_cards uc JOIN cards c ON c.id = uc.card_id
           WHERE uc.user_id = :userId AND c.sport = :sport ${onlyNew ? 'AND uc.is_new = 1' : ''}
           ORDER BY c.overall DESC, uc.acquired_at DESC LIMIT :limit OFFSET :offset`,
          { userId, sport, limit, offset },
        )
        .map(parseJsonColumns);
    },

    /** Quantas cópias de cada carta o usuário tem (para duplicadas). */
    copies(userId, sport) {
      return db.all(
        `SELECT uc.card_id, COUNT(*) AS copies FROM user_cards uc JOIN cards c ON c.id = uc.card_id
         WHERE uc.user_id = ? AND c.sport = ? GROUP BY uc.card_id HAVING COUNT(*) > 0 ORDER BY copies DESC`,
        [userId, sport],
      );
    },

    ownsCard(userId, cardId) {
      return !!db.get('SELECT 1 AS x FROM user_cards WHERE user_id = ? AND card_id = ? LIMIT 1', [userId, cardId]);
    },

    markSeen(userId, sport) {
      return db.run(
        `UPDATE user_cards SET is_new = 0 WHERE user_id = ? AND is_new = 1
           AND card_id IN (SELECT id FROM cards WHERE sport = ?)`,
        [userId, sport],
      ).changes;
    },

    /**
     * Progresso da coleção: cartas obtíveis distintas já descobertas pelo
     * usuário (mesmo que depois tenham sido trocadas) sobre o total.
     */
    completion(userId, sport, { rarityId = null } = {}) {
      const filter = rarityId ? 'AND c.rarity_id = :rarityId' : '';
      const total = db.get(
        `SELECT COUNT(*) AS n FROM cards c WHERE c.sport = :sport AND c.is_obtainable = 1 ${filter}`,
        { sport, rarityId },
      ).n;
      const discovered = db.get(
        `SELECT COUNT(*) AS n FROM user_card_discoveries d JOIN cards c ON c.id = d.card_id
         WHERE d.user_id = :userId AND c.sport = :sport AND c.is_obtainable = 1 ${filter}`,
        { userId, sport, rarityId },
      ).n;
      const owned = db.get(
        `SELECT COUNT(DISTINCT uc.card_id) AS n FROM user_cards uc JOIN cards c ON c.id = uc.card_id
         WHERE uc.user_id = :userId AND c.sport = :sport AND c.is_obtainable = 1 ${filter}`,
        { userId, sport, rarityId },
      ).n;
      return { total, discovered, owned, missing: total - discovered, percent: total ? Math.round((discovered / total) * 1000) / 10 : 0 };
    },
  };
}
