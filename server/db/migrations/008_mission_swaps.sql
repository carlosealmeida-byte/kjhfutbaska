-- Fase 13: troca de uma missão do dia. A lista do período continua sorteada pela data
-- (a mesma para todos); aqui fica só a troca que cada jogador fez (uma por dia e esporte).
CREATE TABLE user_mission_swaps (
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  sport      TEXT NOT NULL REFERENCES sports(id),
  period_key TEXT NOT NULL,
  old_id     TEXT NOT NULL,
  new_id     TEXT NOT NULL,
  swapped_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  PRIMARY KEY (user_id, sport, period_key)
);
