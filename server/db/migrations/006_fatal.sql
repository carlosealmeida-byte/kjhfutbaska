-- Fase 8: partidas do Fatal (comparação de atributos contra a IA) em andamento.
-- O estado (mãos, rodadas, vez de quem escolhe) fica em state_json; a mão da IA nunca é
-- enviada ao cliente antes de cada carta ser jogada. Ao terminar, o resultado também vai para
-- matches (mode = 'fatal') para o histórico.
CREATE TABLE fatal_games (
  id          TEXT PRIMARY KEY,
  user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  sport       TEXT NOT NULL REFERENCES sports(id),
  seed        TEXT NOT NULL,
  difficulty  TEXT NOT NULL,
  state_json  TEXT NOT NULL CHECK (json_valid(state_json)),
  status      TEXT NOT NULL DEFAULT 'playing' CHECK (status IN ('playing','finished','abandoned')),
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  finished_at TEXT
);
CREATE INDEX ix_fatal_user ON fatal_games(user_id, sport, status);
