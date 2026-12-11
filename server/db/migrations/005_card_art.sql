-- Artes de carta importadas pelo usuário a partir de uma pasta do próprio computador
-- (ex.: cartas salvas de um site de comunidade). USO LOCAL: os arquivos ficam em
-- <dados>/card-art e nunca vão para o repositório; a origem é a informada pelo usuário
-- e a arte NÃO é tratada como dado oficial (o overall da carta continua o da carta).
-- match_method: 'nome' (nome do arquivo/pasta bateu com o jogador) | 'mapa' (arquivo CSV do usuário).
-- ovr_hint: número de 2 dígitos achado no nome do arquivo (só para escolher a arte da versão certa).
CREATE TABLE card_art (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  sport          TEXT NOT NULL REFERENCES sports(id),
  player_id      TEXT NOT NULL REFERENCES players(id),
  local_path     TEXT NOT NULL,
  original_name  TEXT NOT NULL,
  sha256         TEXT NOT NULL,
  width          INTEGER,
  height         INTEGER,
  ovr_hint       INTEGER,
  label          TEXT,
  edition        TEXT,
  source_label   TEXT NOT NULL,
  match_method   TEXT NOT NULL CHECK (match_method IN ('nome', 'mapa')),
  imported_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE (sport, sha256)
);
CREATE INDEX ix_card_art_player ON card_art(player_id);
