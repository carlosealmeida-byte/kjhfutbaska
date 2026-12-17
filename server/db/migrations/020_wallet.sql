-- Rebranding (17/12/2026): carteira única de Rivals Credits (RC) por perfil, para futebol e basquete,
-- com histórico de transações. Migração não destrutiva: o saldo novo é a soma dos dois saldos antigos,
-- que ficam guardados em user_progress.coins (o jogo deixa de usá-los).
CREATE TABLE wallets (
  user_id    TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  balance    INTEGER NOT NULL DEFAULT 0 CHECK (balance >= 0),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE TABLE wallet_tx (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id       TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  amount        INTEGER NOT NULL,               -- positivo: recebeu; negativo: gastou
  balance_after INTEGER NOT NULL CHECK (balance_after >= 0),
  sport         TEXT,                           -- de onde veio (football/basketball) ou NULL
  kind          TEXT NOT NULL,                  -- 'migracao', 'jogo', 'reset'…
  created_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX ix_wallet_tx_user ON wallet_tx(user_id, id);
INSERT INTO wallets (user_id, balance) SELECT user_id, SUM(coins) FROM user_progress GROUP BY user_id;
INSERT INTO wallet_tx (user_id, amount, balance_after, sport, kind)
  SELECT user_id, SUM(coins), SUM(coins), NULL, 'migracao: futebol + basquete' FROM user_progress GROUP BY user_id;
