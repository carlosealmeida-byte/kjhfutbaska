-- Etapa 6: coleções por nação e por liga (antes só havia por time). Resgate uma vez por coleção.
CREATE TABLE user_theme_sets (
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  sport      TEXT NOT NULL REFERENCES sports(id),
  kind       TEXT NOT NULL CHECK (kind IN ('nation','league')),
  ref_id     TEXT NOT NULL,             -- nations.id ou leagues.id
  players    INTEGER NOT NULL,
  coins      INTEGER NOT NULL DEFAULT 0,
  claimed_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  PRIMARY KEY (user_id, sport, kind, ref_id)
);
