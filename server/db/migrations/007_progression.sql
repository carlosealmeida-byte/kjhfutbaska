-- Fase 10: coleções temáticas (um time/franquia inteiro descoberto). XP, nível, missões e
-- conquistas usam as tabelas que já existem desde a 001 (user_progress, missions,
-- user_missions, achievements, user_achievements). Aqui fica só o resgate de cada coleção,
-- uma vez por time.
CREATE TABLE user_collection_sets (
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  sport      TEXT NOT NULL REFERENCES sports(id),
  team_id    TEXT NOT NULL REFERENCES teams(id),
  players    INTEGER NOT NULL,          -- quantos jogadores a coleção tinha ao ser resgatada
  coins      INTEGER NOT NULL DEFAULT 0,
  claimed_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  PRIMARY KEY (user_id, team_id)
);
CREATE INDEX ix_matches_created ON matches(sport, created_at);
