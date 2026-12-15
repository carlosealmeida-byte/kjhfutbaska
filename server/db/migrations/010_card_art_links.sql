-- Etapa 4: ligação manual "arquivo → jogador" feita na tela Artes para arquivos sem jogador ou ambíguos.
-- Vale para as próximas importações também (a extensão exporta o mesmo nome de arquivo de novo).
ALTER TABLE card_art_imports ADD COLUMN source_path TEXT;
CREATE TABLE card_art_links (
  sport      TEXT NOT NULL REFERENCES sports(id),
  file_key   TEXT NOT NULL,              -- caminho do arquivo dentro do .zip/pasta, minúsculo, com "/"
  player_id  TEXT NOT NULL REFERENCES players(id),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  PRIMARY KEY (sport, file_key)
);
