-- Fase 3: origem e evidência das cartas, versões e fila de revisão da importação.
--
-- origin: de onde vêm overall/atributos/badges da carta.
--   project   = estimado pelo modelo KJH (nunca apresentado como rating oficial)
--   official  = comprovado por fonte oficial (ex.: página da 2K) — exige evidência oficial
--   community = base de fãs (ex.: 2kdb), importado pelo usuário
--   user      = digitado pelo próprio usuário, sem evidência oficial
-- requested_origin: o que a importação declarou; difere de origin quando a
--   classificação foi rebaixada por falta de evidência (motivo em evidence_json).
-- kind: base | legend | promotion | evolution | imported
-- superseded_by: versão mais nova da mesma carta (a antiga continua existindo).
ALTER TABLE cards ADD COLUMN origin TEXT NOT NULL DEFAULT 'project'
  CHECK (origin IN ('project','official','community','user'));
ALTER TABLE cards ADD COLUMN requested_origin TEXT
  CHECK (requested_origin IN ('project','official','community','user') OR requested_origin IS NULL);
ALTER TABLE cards ADD COLUMN kind TEXT NOT NULL DEFAULT 'base'
  CHECK (kind IN ('base','legend','promotion','evolution','imported'));
ALTER TABLE cards ADD COLUMN source_id TEXT REFERENCES data_sources(id);
ALTER TABLE cards ADD COLUMN source_record_id TEXT;
ALTER TABLE cards ADD COLUMN source_updated_at TEXT;
ALTER TABLE cards ADD COLUMN game_version TEXT;
ALTER TABLE cards ADD COLUMN imported_at TEXT;
ALTER TABLE cards ADD COLUMN card_series TEXT;
ALTER TABLE cards ADD COLUMN attributes_complete INTEGER NOT NULL DEFAULT 1 CHECK (attributes_complete IN (0,1));
ALTER TABLE cards ADD COLUMN extra_attributes_json TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(extra_attributes_json));
ALTER TABLE cards ADD COLUMN physical_json TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(physical_json));
ALTER TABLE cards ADD COLUMN evidence_json TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(evidence_json));
ALTER TABLE cards ADD COLUMN rating_inputs_json TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(rating_inputs_json));
ALTER TABLE cards ADD COLUMN superseded_by TEXT REFERENCES cards(id);

CREATE INDEX ix_cards_player_season_kind ON cards(player_id, season_id, kind);
CREATE INDEX ix_cards_source_record ON cards(source_id, source_record_id);
CREATE INDEX ix_cards_promotion ON cards(promotion_id);

-- A imutabilidade passa a cobrir também a origem e os dados que vieram da fonte.
DROP TRIGGER trg_cards_immutable;
CREATE TRIGGER trg_cards_immutable BEFORE UPDATE ON cards
WHEN OLD.overall <> NEW.overall
  OR OLD.attributes_json <> NEW.attributes_json
  OR OLD.badges_json <> NEW.badges_json
  OR OLD.position <> NEW.position
  OR OLD.player_id <> NEW.player_id
  OR OLD.rarity_id <> NEW.rarity_id
  OR OLD.season_id <> NEW.season_id
  OR OLD.sport <> NEW.sport
  OR OLD.origin <> NEW.origin
  OR OLD.kind <> NEW.kind
  OR OLD.evidence_json <> NEW.evidence_json
  OR OLD.extra_attributes_json <> NEW.extra_attributes_json
  OR COALESCE(OLD.source_id, '') <> COALESCE(NEW.source_id, '')
  OR COALESCE(OLD.source_record_id, '') <> COALESCE(NEW.source_record_id, '')
  OR COALESCE(OLD.game_version, '') <> COALESCE(NEW.game_version, '')
BEGIN
  SELECT RAISE(ABORT, 'cards are immutable; create a new card version instead');
END;

-- Linhas importadas que não puderam ser ligadas com segurança a um jogador
-- (nome ambíguo, jogador não encontrado, só o nome sem outro dado que confirme).
-- Nada é ligado "no chute": a carta só é criada depois da revisão.
CREATE TABLE card_import_reviews (
  id               TEXT PRIMARY KEY,
  sport            TEXT NOT NULL REFERENCES sports(id),
  source_id        TEXT NOT NULL REFERENCES data_sources(id),
  source_record_id TEXT,
  row_json         TEXT NOT NULL CHECK (json_valid(row_json)),
  options_json     TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(options_json)),
  reason           TEXT NOT NULL,
  candidates_json  TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(candidates_json)),
  status           TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','linked','ignored')),
  player_id        TEXT REFERENCES players(id),
  card_id          TEXT REFERENCES cards(id),
  created_at       TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  resolved_at      TEXT
);
CREATE INDEX ix_card_import_reviews_status ON card_import_reviews(sport, status);
