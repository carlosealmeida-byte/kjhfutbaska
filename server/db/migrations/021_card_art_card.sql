-- Fase 2a do rebranding: a arte importada com overall (cartas.csv) vira uma versão de carta própria.
-- card_id liga a arte à carta criada a partir dela; NULL = arte que só "veste" a carta estimada (como antes).
ALTER TABLE card_art ADD COLUMN card_id TEXT REFERENCES cards(id);
CREATE INDEX ix_card_art_card ON card_art(card_id);
