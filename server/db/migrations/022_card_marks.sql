-- Fase 6 do rebranding (Coleção 2.0): favoritos e lista de desejos por carta.
-- fav  = carta que o jogador tem e quer achar rápido; wish = carta que ele quer conseguir.
-- Só preferência do jogador: não mexe em cartas, sorteio nem economia. "Zerar créditos e cartas" mantém.
CREATE TABLE user_card_marks (
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  card_id    TEXT NOT NULL REFERENCES cards(id),
  kind       TEXT NOT NULL CHECK (kind IN ('fav', 'wish')),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  PRIMARY KEY (user_id, card_id, kind)
);
CREATE INDEX ix_user_card_marks_kind ON user_card_marks(user_id, kind);
