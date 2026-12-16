-- Etapa 6: coleções por raridade. O CHECK da 014 só aceitava nation/league; o SQLite não altera
-- CHECK, então a tabela é refeita com os dados de antes.
CREATE TABLE user_theme_sets_new (
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  sport      TEXT NOT NULL REFERENCES sports(id),
  kind       TEXT NOT NULL CHECK (kind IN ('nation','league','rarity')),
  ref_id     TEXT NOT NULL,
  players    INTEGER NOT NULL,
  coins      INTEGER NOT NULL DEFAULT 0,
  claimed_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  PRIMARY KEY (user_id, sport, kind, ref_id)
);
INSERT INTO user_theme_sets_new SELECT user_id, sport, kind, ref_id, players, coins, claimed_at FROM user_theme_sets;
DROP TABLE user_theme_sets;
ALTER TABLE user_theme_sets_new RENAME TO user_theme_sets;
