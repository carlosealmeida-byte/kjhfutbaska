// Zerar moedas e cartas de todos os perfis (pedido do usuário em 17/12/2026: "reseta o dinheiro e as
// cartas ganhadas, menos o usuário"). Só no computador que hospeda, com confirmação na tela.
// Antes de mexer, grava uma cópia do banco em <dados>/backups/. Mantém perfis, PIN, nível/XP,
// estatísticas, missões, conquistas, títulos e o histórico de partidas.
import fs from 'node:fs';
import path from 'node:path';

/** Tabelas esvaziadas (na ordem: o que aponta para user_cards primeiro). */
const CLEARED = ['trades', 'user_set_stages', 'user_theme_sets', 'user_collection_sets', 'user_packs', 'user_card_discoveries', 'user_cards'];

/**
 * @param {import('../db/adapter.js').Database} db
 * @param {{startingCoins: number, now?: Date}} o
 * @returns {{backup: string|null, profiles: number, removed: Record<string, number>, balance: number}}
 */
export function resetEconomy(db, { startingCoins, now = new Date() }) {
  if (!Number.isInteger(startingCoins) || startingCoins < 0) throw new Error('Saldo inicial inválido');
  // 1) cópia de segurança do arquivo do banco (se o banco estiver em disco)
  let backup = null;
  if (db.file) {
    db.flush();
    const dir = path.join(path.dirname(db.file), 'backups');
    fs.mkdirSync(dir, { recursive: true });
    backup = path.join(dir, `kjh-antes-de-zerar-${now.toISOString().replace(/[:.]/g, '-')}.sqlite`);
    fs.copyFileSync(db.file, backup);
  }
  const removed = {};
  let profiles = 0;
  db.transaction(() => {
    for (const t of CLEARED) {
      removed[t] = db.get(`SELECT COUNT(*) AS n FROM ${t}`).n;
      db.run(`DELETE FROM ${t}`);
    }
    // escalações apontavam para cópias que não existem mais: ficam vazias
    db.run("UPDATE squads SET slots_json = '[]', bench_json = '[]'");
    // salas abertas tinham baralhos e cartas das cópias antigas
    db.run("UPDATE rooms SET status = 'abandoned' WHERE status IN ('lobby', 'playing')");
    // campeonatos abertos dependiam dessas salas: ficam cancelados (os encerrados e seus campeões continuam)
    db.run("UPDATE tournaments SET status = 'abandoned' WHERE status IN ('lobby', 'playing')");
    // carteira: todos voltam ao saldo inicial, com o registro no histórico
    const users = db.all('SELECT id FROM users');
    profiles = users.length;
    for (const { id } of users) {
      db.run(`INSERT INTO wallets (user_id, balance) VALUES (?, ?)
              ON CONFLICT(user_id) DO UPDATE SET balance = excluded.balance, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')`, [id, startingCoins]);
      db.run("INSERT INTO wallet_tx (user_id, amount, balance_after, sport, kind) VALUES (?, ?, ?, NULL, 'reset')", [id, startingCoins, startingCoins]);
    }
  });
  db.flush();
  return { backup, profiles, removed, balance: startingCoins };
}
