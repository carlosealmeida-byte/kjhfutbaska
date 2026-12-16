-- Etapa 6, parte 28: coleções grandes pagam por etapas (ex.: 25%, 50%, 75%) antes da completa.
-- set_id é o mesmo id da lista de coleções (time puro, ou nation:/league:/rarity: na frente).
CREATE TABLE user_set_stages (
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  sport      TEXT NOT NULL REFERENCES sports(id),
  set_id     TEXT NOT NULL,
  pct        INTEGER NOT NULL CHECK (pct > 0 AND pct < 100),
  coins      INTEGER NOT NULL DEFAULT 0,
  claimed_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  PRIMARY KEY (user_id, sport, set_id, pct)
);
