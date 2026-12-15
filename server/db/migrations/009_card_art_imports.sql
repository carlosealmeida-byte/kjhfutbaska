-- Etapa 4: histórico das importações de artes de carta (extensão, pasta minhas-cartas, Downloads).
-- Guarda o resumo e só os arquivos que ficaram pendentes (sem jogador no jogo ou ambíguos),
-- para a tela "Artes" mostrar o que revisar. Uso local; nada disso vai para o repositório.
CREATE TABLE card_art_imports (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  sport        TEXT NOT NULL REFERENCES sports(id),
  item         TEXT NOT NULL,           -- nome do .zip / pasta importada
  source_label TEXT,
  importadas   INTEGER NOT NULL DEFAULT 0,
  repetidas    INTEGER NOT NULL DEFAULT 0,
  nao_ligadas  INTEGER NOT NULL DEFAULT 0,
  ambiguas     INTEGER NOT NULL DEFAULT 0,
  pending_json TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(pending_json)),
  imported_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX ix_card_art_imports_at ON card_art_imports(imported_at);
