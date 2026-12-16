-- Etapa 6, parte 29: escolha manual da arte importada de uma carta (quando o jogador tem várias).
-- Vale por cima da escolha automática (overall do nome do arquivo). Apagar a arte apaga a escolha.
CREATE TABLE card_art_choice (
  card_id    TEXT PRIMARY KEY REFERENCES cards(id) ON DELETE CASCADE,
  art_id     INTEGER NOT NULL REFERENCES card_art(id) ON DELETE CASCADE,
  chosen_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
