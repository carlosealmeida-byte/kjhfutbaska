-- Posição de cada jogador tirada das cartas que o usuário baixou com a extensão "Baixar Cartas"
-- (cartas.json em Downloads/2kdb-cartas/<jogo>: 2kdb para o NBA, fut.gg para o FC). USO LOCAL.
-- Fica separada de players porque a atualização automática (Wikidata/Wikipédia) reescreve a
-- posição de players: estas linhas são reaplicadas por cima antes de gerar as cartas base.
CREATE TABLE player_card_positions (
  player_id         TEXT PRIMARY KEY REFERENCES players(id) ON DELETE CASCADE,
  sport             TEXT NOT NULL REFERENCES sports(id),
  primary_position  TEXT NOT NULL,
  positions_json    TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(positions_json)),
  edition           TEXT,            -- jogo de onde veio (ex.: "NBA 2K27")
  cards_count       INTEGER NOT NULL DEFAULT 0,
  source_label      TEXT NOT NULL,
  updated_at        TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX ix_player_card_positions_sport ON player_card_positions(sport);
