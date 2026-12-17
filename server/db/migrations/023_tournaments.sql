-- Fase 7 do rebranding: Rivals Championship (campeonato de mata-mata entre amigos).
-- Cada partida é uma sala de Fatal comum (rooms.settings_json.tournament = {id, match}).
-- state_json guarda a chave: { seed, order:[user_id...], rounds:[[{id,a,b,room_id,winner,score,decided_by}]] }.
CREATE TABLE tournaments (
  id               TEXT PRIMARY KEY,
  code             TEXT NOT NULL UNIQUE,
  sport            TEXT NOT NULL REFERENCES sports(id),
  name             TEXT NOT NULL,
  host_user_id     TEXT NOT NULL REFERENCES users(id),
  size             INTEGER NOT NULL CHECK (size IN (4, 8)),
  status           TEXT NOT NULL DEFAULT 'lobby' CHECK (status IN ('lobby','playing','finished','abandoned')),
  settings_json    TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(settings_json)),
  state_json       TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(state_json)),
  champion_user_id TEXT REFERENCES users(id),
  created_at       TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at       TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  finished_at      TEXT
);
CREATE TABLE tournament_players (
  tournament_id TEXT NOT NULL REFERENCES tournaments(id) ON DELETE CASCADE,
  user_id       TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  joined_at     TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  PRIMARY KEY (tournament_id, user_id)
);
CREATE INDEX ix_tournament_players_user ON tournament_players(user_id);
