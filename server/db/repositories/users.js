// Usuários locais (User), sessões e progressão por esporte.
import { newId, nowIso, parseJsonColumns } from '../../lib/ids.js';
import { hashPin, verifyPin, newSessionToken, hashToken } from '../../lib/pin.js';

const SPORTS = ['football', 'basketball'];
const SESSION_DAYS = 30;

function publicUser(row) {
  if (!row) return null;
  const { pin_hash, ...rest } = parseJsonColumns(row);
  return rest;
}

export function usersRepository(db) {
  // Quem quer saber de cada estatística somada (Fase 10: XP e missões). Roda dentro da mesma
  // transação de quem somou, então um erro aqui desfaz a ação inteira.
  const statListeners = new Set();
  return {
    onStat(fn) { statListeners.add(fn); return () => statListeners.delete(fn); },
    /** Cria usuário + progressão independente para cada esporte. */
    create({ username, displayName, pin, startingCoins = 0, avatar = {} }) {
      const name = String(username ?? '').trim();
      if (!/^[\p{L}\p{N}_.-]{3,24}$/u.test(name)) throw new Error('Nome de usuário deve ter 3 a 24 letras/números');
      const id = newId('usr');
      db.transaction(() => {
        db.run(
          'INSERT INTO users (id, username, display_name, pin_hash, avatar_json) VALUES (?, ?, ?, ?, ?)',
          [id, name, String(displayName || name).trim().slice(0, 32), hashPin(String(pin)), avatar],
        );
        for (const sport of SPORTS) db.run('INSERT INTO user_progress (user_id, sport, coins) VALUES (?, ?, 0)', [id, sport]);
        // carteira única (Rivals Credits): um saldo por perfil, para os dois esportes
        db.run('INSERT INTO wallets (user_id, balance) VALUES (?, ?)', [id, startingCoins]);
        if (startingCoins) db.run("INSERT INTO wallet_tx (user_id, amount, balance_after, sport, kind) VALUES (?, ?, ?, NULL, 'inicio')", [id, startingCoins, startingCoins]);
      });
      return this.get(id);
    },

    get(id) {
      return publicUser(db.get('SELECT * FROM users WHERE id = ?', [id]));
    },

    /** Junta campos no avatar_json (título de perfil etc.). `null` apaga o campo. */
    setAvatar(id, patch) {
      const cur = JSON.parse(db.get('SELECT avatar_json FROM users WHERE id = ?', [id])?.avatar_json ?? '{}');
      for (const [k, v] of Object.entries(patch)) { if (v == null) delete cur[k]; else cur[k] = v; }
      db.run('UPDATE users SET avatar_json = ? WHERE id = ?', [JSON.stringify(cur), id]);
      return cur;
    },

    getByUsername(username) {
      return publicUser(db.get('SELECT * FROM users WHERE username = ?', [username]));
    },

    list() {
      return db.all('SELECT * FROM users ORDER BY display_name').map(publicUser);
    },

    /** Login por usuário + PIN. Retorna { user, token } ou lança erro. */
    login(username, pin) {
      const row = db.get('SELECT * FROM users WHERE username = ?', [username]);
      if (!row || !verifyPin(pin, row.pin_hash)) throw new Error('Usuário ou PIN incorretos');
      const { token, tokenHash } = newSessionToken();
      const expires = new Date(Date.now() + SESSION_DAYS * 86400e3).toISOString();
      db.run('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)', [tokenHash, row.id, expires]);
      db.run('UPDATE users SET last_seen_at = ? WHERE id = ?', [nowIso(), row.id]);
      return { user: publicUser(row), token };
    },

    /** Usuário de um token de sessão válido, ou null. */
    userBySession(token) {
      if (!token) return null;
      const row = db.get(
        `SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id
         WHERE s.token_hash = ? AND s.expires_at > ?`,
        [hashToken(token), nowIso()],
      );
      return publicUser(row);
    },

    logout(token) {
      return db.run('DELETE FROM sessions WHERE token_hash = ?', [hashToken(token)]).changes > 0;
    },

    /** Nível e XP do esporte; coins = saldo da carteira única (o mesmo nos dois esportes). */
    progress(userId, sport) {
      return db.get(`SELECT p.user_id, p.sport, p.xp, p.level, p.updated_at, COALESCE(w.balance, 0) AS coins
                     FROM user_progress p LEFT JOIN wallets w ON w.user_id = p.user_id WHERE p.user_id = ? AND p.sport = ?`, [userId, sport]);
    },

    /** Saldo e últimas transações da carteira. */
    wallet(userId, { limit = 30 } = {}) {
      return { balance: db.get('SELECT balance FROM wallets WHERE user_id = ?', [userId])?.balance ?? 0,
        history: db.all('SELECT amount, balance_after, sport, kind, created_at FROM wallet_tx WHERE user_id = ? ORDER BY id DESC LIMIT ?', [userId, limit]) };
    },

    /**
     * Soma (ou subtrai) moedas. Saldo negativo é impedido pelo banco (CHECK),
     * então gastar mais do que tem lança erro e nada é alterado.
     */
    addCoins(userId, sport, delta, kind = 'jogo') {
      if (!Number.isInteger(delta)) throw new Error('delta deve ser inteiro');
      const p = this.progress(userId, sport);
      if (!p) throw new Error('Progressão não encontrada');
      if (p.coins + delta < 0) throw new Error('Moedas insuficientes');
      if (!delta) return p;
      db.transaction(() => {
        db.run('INSERT INTO wallets (user_id, balance) VALUES (?, 0) ON CONFLICT(user_id) DO NOTHING', [userId]);
        db.run('UPDATE wallets SET balance = balance + ?, updated_at = ? WHERE user_id = ?', [delta, nowIso(), userId]);
        db.run('INSERT INTO wallet_tx (user_id, amount, balance_after, sport, kind) VALUES (?, ?, (SELECT balance FROM wallets WHERE user_id = ?), ?, ?)', [userId, delta, userId, sport, kind]);
      });
      return this.progress(userId, sport);
    },

    incrementStat(userId, sport, key, by = 1) {
      db.run(
        `INSERT INTO user_statistics (user_id, sport, key, value) VALUES (?, ?, ?, ?)
         ON CONFLICT(user_id, sport, key) DO UPDATE SET value = value + excluded.value`,
        [userId, sport, key, by],
      );
      for (const fn of statListeners) fn(userId, sport, key, by);
    },

    stats(userId, sport) {
      return Object.fromEntries(
        db.all('SELECT key, value FROM user_statistics WHERE user_id = ? AND sport = ?', [userId, sport]).map((r) => [r.key, r.value]),
      );
    },
  };
}
