-- Etapa 4B: Liga (franquia). Uma temporada por linha: o time da coleção do usuário contra 7 clubes
-- da IA (nomes inventados, elencos com cartas reais), turno único, playoffs dos 4 primeiros,
-- acesso e rebaixamento entre 4 divisões. O estado completo (tabela, rodadas, elencos) fica em state_json.
CREATE TABLE franchise_seasons (
  id          TEXT PRIMARY KEY,
  user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  sport       TEXT NOT NULL REFERENCES sports(id),
  season      INTEGER NOT NULL,
  division    INTEGER NOT NULL,
  seed        TEXT NOT NULL,
  status      TEXT NOT NULL CHECK (status IN ('playing','finished','abandoned')),
  state_json  TEXT NOT NULL CHECK (json_valid(state_json)),
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  finished_at TEXT
);
CREATE INDEX ix_franchise_seasons_user ON franchise_seasons(user_id, sport, status);
