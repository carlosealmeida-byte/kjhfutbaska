-- KJH FUT BASKA — schema inicial (Fase 1)
-- Convenções:
--   * Datas: TEXT em ISO-8601 UTC (ex.: 2026-12-10T17:00:00.000Z)
--   * Campos *_json: TEXT contendo JSON válido (checado com json_valid)
--   * sport: 'football' | 'basketball'
--   * Toda informação importada guarda source_id (origem) e updated_at.

CREATE TABLE sports (
  id   TEXT PRIMARY KEY CHECK (id IN ('football','basketball')),
  name TEXT NOT NULL
);
INSERT INTO sports (id, name) VALUES ('football','Futebol'), ('basketball','Basquete');

-- Origem de cada dado (Wikidata, CSV manual, API-Football...). Seção 6.
CREATE TABLE data_sources (
  id         TEXT PRIMARY KEY,
  name       TEXT NOT NULL,
  url        TEXT,
  license    TEXT NOT NULL,
  notes      TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE seasons (
  id          TEXT PRIMARY KEY,
  sport       TEXT NOT NULL REFERENCES sports(id),
  label       TEXT NOT NULL,
  starts_on   TEXT,
  ends_on     TEXT,
  is_current  INTEGER NOT NULL DEFAULT 0 CHECK (is_current IN (0,1)),
  config_json TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(config_json)),
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
-- Só uma temporada atual por esporte.
CREATE UNIQUE INDEX ux_seasons_current ON seasons(sport) WHERE is_current = 1;

CREATE TABLE nations (
  id         TEXT PRIMARY KEY,           -- código estável (ex.: wikidata Q155)
  name       TEXT NOT NULL,
  iso2       TEXT,
  iso3       TEXT,
  source_id  TEXT REFERENCES data_sources(id),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

-- Ligas (futebol) e a NBA (basquete). Conferências/divisões ficam em teams.
CREATE TABLE leagues (
  id          TEXT PRIMARY KEY,
  sport       TEXT NOT NULL REFERENCES sports(id),
  name        TEXT NOT NULL,
  short_name  TEXT,
  nation_id   TEXT REFERENCES nations(id),
  source_id   TEXT REFERENCES data_sources(id),
  external_id TEXT,
  updated_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE teams (
  id          TEXT PRIMARY KEY,
  sport       TEXT NOT NULL REFERENCES sports(id),
  league_id   TEXT REFERENCES leagues(id),
  name        TEXT NOT NULL,
  short_name  TEXT,
  is_national INTEGER NOT NULL DEFAULT 0 CHECK (is_national IN (0,1)),
  conference  TEXT,
  division    TEXT,
  colors_json TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(colors_json)),
  source_id   TEXT REFERENCES data_sources(id),
  external_id TEXT,
  updated_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX ix_teams_league ON teams(league_id);

-- Jogador real (FootballPlayer / BasketballPlayer). Um jogador tem N cartas.
CREATE TABLE players (
  id                TEXT PRIMARY KEY,
  sport             TEXT NOT NULL REFERENCES sports(id),
  full_name         TEXT NOT NULL,
  display_name      TEXT NOT NULL,
  birth_date        TEXT,
  nation_id         TEXT REFERENCES nations(id),
  height_cm         REAL,
  weight_kg         REAL,
  primary_position  TEXT,
  positions_json    TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(positions_json)),
  team_id           TEXT REFERENCES teams(id),
  is_active         INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0,1)),
  is_legend         INTEGER NOT NULL DEFAULT 0 CHECK (is_legend IN (0,1)),
  is_demo           INTEGER NOT NULL DEFAULT 0 CHECK (is_demo IN (0,1)), -- dado de demonstração, nunca real
  source_id         TEXT NOT NULL REFERENCES data_sources(id),
  external_id       TEXT NOT NULL,
  extra_json        TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(extra_json)),
  created_at        TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at        TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE (source_id, external_id)
);
CREATE INDEX ix_players_sport ON players(sport);
CREATE INDEX ix_players_team ON players(team_id);

-- Detalhes específicos de cada esporte (mantêm as regras independentes).
CREATE TABLE football_player_details (
  player_id        TEXT PRIMARY KEY REFERENCES players(id) ON DELETE CASCADE,
  preferred_foot   TEXT CHECK (preferred_foot IN ('left','right','both') OR preferred_foot IS NULL),
  national_team_id TEXT REFERENCES teams(id),
  caps             INTEGER,
  intl_goals       INTEGER
);
CREATE TABLE basketball_player_details (
  player_id     TEXT PRIMARY KEY REFERENCES players(id) ON DELETE CASCADE,
  jersey_number TEXT,
  draft_year    INTEGER,
  draft_round   INTEGER,
  draft_pick    INTEGER,
  wingspan_cm   REAL
);

-- Estatísticas reais por temporada e origem (nunca inventadas).
CREATE TABLE player_season_stats (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  player_id   TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  season_id   TEXT NOT NULL REFERENCES seasons(id),
  source_id   TEXT NOT NULL REFERENCES data_sources(id),
  stats_json  TEXT NOT NULL CHECK (json_valid(stats_json)),
  fetched_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE (player_id, season_id, source_id)
);

-- Imagens autorizadas, versionadas, com licença e autoria. Seção 5.
CREATE TABLE player_images (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  player_id    TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  source_id    TEXT NOT NULL REFERENCES data_sources(id),
  source_url   TEXT NOT NULL,
  remote_name  TEXT,
  local_path   TEXT,
  width        INTEGER,
  height       INTEGER,
  sha256       TEXT,
  license      TEXT NOT NULL,
  author       TEXT,
  attribution  TEXT,
  version      INTEGER NOT NULL DEFAULT 1,
  is_current   INTEGER NOT NULL DEFAULT 1 CHECK (is_current IN (0,1)),
  fetched_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE (player_id, version)
);
CREATE UNIQUE INDEX ux_player_images_current ON player_images(player_id) WHERE is_current = 1;

-- Catálogo configurável de raridades (futebol) e tiers (basquete). CardRarity.
CREATE TABLE card_rarities (
  id            TEXT PRIMARY KEY,
  sport         TEXT NOT NULL REFERENCES sports(id),
  name          TEXT NOT NULL,
  category      TEXT NOT NULL,          -- base | legend | performance | event | tier
  tier_order    INTEGER,                -- basquete: 1..16
  ovr_min       INTEGER,
  ovr_max       INTEGER,
  ovr_reference INTEGER,
  is_special    INTEGER NOT NULL DEFAULT 0 CHECK (is_special IN (0,1)),
  enabled       INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0,1)),
  sort_order    INTEGER NOT NULL DEFAULT 0,
  reference     TEXT,                   -- conceito de referência (só documentação)
  description   TEXT,
  visual_json   TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(visual_json)),
  rules_json    TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(rules_json)),
  updated_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX ix_rarities_sport ON card_rarities(sport, sort_order);

-- Promoção/evento que gera cartas (Promotion).
CREATE TABLE promotions (
  id          TEXT PRIMARY KEY,
  sport       TEXT NOT NULL REFERENCES sports(id),
  name        TEXT NOT NULL,
  season_id   TEXT REFERENCES seasons(id),
  rarity_id   TEXT NOT NULL REFERENCES card_rarities(id),
  starts_at   TEXT,
  ends_at     TEXT,
  description TEXT,
  config_json TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(config_json)),
  enabled     INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0,1)),
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

-- Carta (FootballCard / BasketballCard). Cada versão é uma linha independente.
CREATE TABLE cards (
  id              TEXT PRIMARY KEY,
  sport           TEXT NOT NULL REFERENCES sports(id),
  player_id       TEXT NOT NULL REFERENCES players(id),
  rarity_id       TEXT NOT NULL REFERENCES card_rarities(id),
  promotion_id    TEXT REFERENCES promotions(id),
  season_id       TEXT NOT NULL REFERENCES seasons(id),
  version_label   TEXT,
  overall         INTEGER NOT NULL CHECK (overall BETWEEN 1 AND 100),
  position        TEXT NOT NULL,
  alt_positions_json TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(alt_positions_json)),
  attributes_json TEXT NOT NULL CHECK (json_valid(attributes_json)),
  badges_json     TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(badges_json)),
  team_id         TEXT REFERENCES teams(id),       -- clube na época da carta
  league_id       TEXT REFERENCES leagues(id),
  nation_id       TEXT REFERENCES nations(id),
  image_id        INTEGER REFERENCES player_images(id),
  parent_card_id  TEXT REFERENCES cards(id),       -- versões evoluídas
  rating_model    TEXT NOT NULL,                   -- como o overall foi calculado
  source_note     TEXT,
  is_obtainable   INTEGER NOT NULL DEFAULT 1 CHECK (is_obtainable IN (0,1)),
  created_at      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX ix_cards_player ON cards(player_id);
CREATE INDEX ix_cards_sport_rarity ON cards(sport, rarity_id);
CREATE INDEX ix_cards_sport_ovr ON cards(sport, overall);

-- A carta precisa ser do mesmo esporte do jogador, da raridade e da temporada.
CREATE TRIGGER trg_cards_sport_check BEFORE INSERT ON cards
BEGIN
  SELECT RAISE(ABORT, 'card sport must match player sport')
   WHERE (SELECT sport FROM players WHERE id = NEW.player_id) <> NEW.sport;
  SELECT RAISE(ABORT, 'card sport must match rarity sport')
   WHERE (SELECT sport FROM card_rarities WHERE id = NEW.rarity_id) <> NEW.sport;
  SELECT RAISE(ABORT, 'card sport must match season sport')
   WHERE (SELECT sport FROM seasons WHERE id = NEW.season_id) <> NEW.sport;
END;

-- Cartas são imutáveis: nova temporada/evolução = nova linha. Seção 6.
CREATE TRIGGER trg_cards_immutable BEFORE UPDATE ON cards
WHEN OLD.overall <> NEW.overall
  OR OLD.attributes_json <> NEW.attributes_json
  OR OLD.player_id <> NEW.player_id
  OR OLD.rarity_id <> NEW.rarity_id
  OR OLD.season_id <> NEW.season_id
  OR OLD.sport <> NEW.sport
BEGIN
  SELECT RAISE(ABORT, 'cards are immutable; create a new card version instead');
END;

CREATE TRIGGER trg_cards_no_delete BEFORE DELETE ON cards
BEGIN
  SELECT RAISE(ABORT, 'cards cannot be deleted; disable with is_obtainable = 0');
END;

CREATE TABLE card_evolutions (
  id                TEXT PRIMARY KEY,
  sport             TEXT NOT NULL REFERENCES sports(id),
  name              TEXT NOT NULL,
  description       TEXT,
  requirements_json TEXT NOT NULL CHECK (json_valid(requirements_json)),
  levels_json       TEXT NOT NULL CHECK (json_valid(levels_json)),
  enabled           INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0,1)),
  created_at        TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

-- Usuários locais (User). PIN guardado como hash scrypt.
CREATE TABLE users (
  id           TEXT PRIMARY KEY,
  username     TEXT NOT NULL UNIQUE COLLATE NOCASE,
  display_name TEXT NOT NULL,
  pin_hash     TEXT NOT NULL,
  avatar_json  TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(avatar_json)),
  created_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  last_seen_at TEXT
);

CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  expires_at TEXT NOT NULL
);

-- Progressão independente por esporte (moedas, XP, nível).
CREATE TABLE user_progress (
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  sport      TEXT NOT NULL REFERENCES sports(id),
  coins      INTEGER NOT NULL DEFAULT 0 CHECK (coins >= 0),
  xp         INTEGER NOT NULL DEFAULT 0 CHECK (xp >= 0),
  level      INTEGER NOT NULL DEFAULT 1 CHECK (level >= 1),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  PRIMARY KEY (user_id, sport)
);

-- Coleção: cada cópia possuída de uma carta (Collection).
CREATE TABLE user_cards (
  id           TEXT PRIMARY KEY,
  user_id      TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  card_id      TEXT NOT NULL REFERENCES cards(id),
  acquired_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  acquired_via TEXT NOT NULL CHECK (acquired_via IN ('pack','challenge','trade','draft','evolution','reward','starter','admin')),
  via_ref      TEXT,                     -- id do pacote/desafio/troca de origem
  tradeable    INTEGER NOT NULL DEFAULT 1 CHECK (tradeable IN (0,1)),
  locked       INTEGER NOT NULL DEFAULT 0 CHECK (locked IN (0,1)),   -- em troca/evolução
  is_new       INTEGER NOT NULL DEFAULT 1 CHECK (is_new IN (0,1))
);
CREATE INDEX ix_user_cards_user ON user_cards(user_id);
CREATE INDEX ix_user_cards_card ON user_cards(card_id);

-- Registro de quais cartas o usuário já teve (coleção / % de conclusão).
CREATE TABLE user_card_discoveries (
  user_id       TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  card_id       TEXT NOT NULL REFERENCES cards(id),
  first_seen_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  PRIMARY KEY (user_id, card_id)
);

-- Toda carta que entra na coleção é registrada como "descoberta".
CREATE TRIGGER trg_user_cards_discovery AFTER INSERT ON user_cards
BEGIN
  INSERT OR IGNORE INTO user_card_discoveries (user_id, card_id) VALUES (NEW.user_id, NEW.card_id);
END;

CREATE TABLE user_evolutions (
  id            TEXT PRIMARY KEY,
  user_id       TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  user_card_id  TEXT NOT NULL REFERENCES user_cards(id) ON DELETE CASCADE,
  evolution_id  TEXT NOT NULL REFERENCES card_evolutions(id),
  level         INTEGER NOT NULL DEFAULT 0,
  progress_json TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(progress_json)),
  status        TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','completed','cancelled')),
  started_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  finished_at   TEXT
);

-- Histórico de evoluções (preserva a carta original).
CREATE TABLE evolution_history (
  id                INTEGER PRIMARY KEY AUTOINCREMENT,
  user_evolution_id TEXT NOT NULL REFERENCES user_evolutions(id) ON DELETE CASCADE,
  from_card_id      TEXT NOT NULL REFERENCES cards(id),
  to_card_id        TEXT NOT NULL REFERENCES cards(id),
  level             INTEGER NOT NULL,
  applied_at        TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

-- Pacotes (Pack): definição configurável e transparente.
CREATE TABLE pack_definitions (
  id             TEXT PRIMARY KEY,
  sport          TEXT NOT NULL REFERENCES sports(id),
  name           TEXT NOT NULL,
  price_coins    INTEGER NOT NULL DEFAULT 0 CHECK (price_coins >= 0),
  card_count     INTEGER NOT NULL CHECK (card_count > 0),
  slots_json     TEXT NOT NULL CHECK (json_valid(slots_json)),
  duplicate_rule TEXT NOT NULL DEFAULT 'allow' CHECK (duplicate_rule IN ('allow','avoid_in_pack','avoid_owned')),
  visual_json    TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(visual_json)),
  enabled        INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0,1)),
  sort_order     INTEGER NOT NULL DEFAULT 0
);

-- Pacotes ainda não abertos (recompensas).
CREATE TABLE user_packs (
  id         TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  pack_id    TEXT NOT NULL REFERENCES pack_definitions(id),
  source     TEXT NOT NULL,
  granted_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  opened_at  TEXT
);

-- Histórico de aberturas.
CREATE TABLE pack_openings (
  id          TEXT PRIMARY KEY,
  user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  pack_id     TEXT NOT NULL REFERENCES pack_definitions(id),
  seed        TEXT NOT NULL,
  result_json TEXT NOT NULL CHECK (json_valid(result_json)),
  opened_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE squads (
  id          TEXT PRIMARY KEY,
  user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  sport       TEXT NOT NULL REFERENCES sports(id),
  name        TEXT NOT NULL,
  formation   TEXT NOT NULL,
  slots_json  TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(slots_json)),
  bench_json  TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(bench_json)),
  is_active   INTEGER NOT NULL DEFAULT 0 CHECK (is_active IN (0,1)),
  updated_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE UNIQUE INDEX ux_squads_active ON squads(user_id, sport) WHERE is_active = 1;

-- Desafios (SBC / Challenges).
CREATE TABLE challenges (
  id                TEXT PRIMARY KEY,
  sport             TEXT NOT NULL REFERENCES sports(id),
  name              TEXT NOT NULL,
  category          TEXT NOT NULL,
  description       TEXT,
  requirements_json TEXT NOT NULL CHECK (json_valid(requirements_json)),
  rewards_json      TEXT NOT NULL CHECK (json_valid(rewards_json)),
  repeatable        INTEGER NOT NULL DEFAULT 0 CHECK (repeatable IN (0,1)),
  enabled           INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0,1)),
  starts_at         TEXT,
  ends_at           TEXT
);

CREATE TABLE challenge_completions (
  id             TEXT PRIMARY KEY,
  user_id        TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  challenge_id   TEXT NOT NULL REFERENCES challenges(id),
  submitted_json TEXT NOT NULL CHECK (json_valid(submitted_json)),
  completed_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

-- Salas multiplayer (Room).
CREATE TABLE rooms (
  id            TEXT PRIMARY KEY,
  code          TEXT NOT NULL UNIQUE,
  sport         TEXT NOT NULL REFERENCES sports(id),
  mode          TEXT NOT NULL,          -- draft | fatal | challenge
  host_user_id  TEXT NOT NULL REFERENCES users(id),
  max_players   INTEGER NOT NULL CHECK (max_players BETWEEN 2 AND 8),
  status        TEXT NOT NULL DEFAULT 'lobby' CHECK (status IN ('lobby','playing','finished','abandoned')),
  settings_json TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(settings_json)),
  state_json    TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(state_json)),
  state_version INTEGER NOT NULL DEFAULT 0,
  created_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE room_members (
  room_id      TEXT NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
  user_id      TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  seat         INTEGER NOT NULL,
  is_ready     INTEGER NOT NULL DEFAULT 0 CHECK (is_ready IN (0,1)),
  is_connected INTEGER NOT NULL DEFAULT 0 CHECK (is_connected IN (0,1)),
  joined_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  last_seen_at TEXT,
  PRIMARY KEY (room_id, user_id),
  UNIQUE (room_id, seat)
);

-- Draft (solo ou dentro de uma sala).
CREATE TABLE drafts (
  id          TEXT PRIMARY KEY,
  sport       TEXT NOT NULL REFERENCES sports(id),
  user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  room_id     TEXT REFERENCES rooms(id) ON DELETE SET NULL,
  mode        TEXT NOT NULL DEFAULT 'solo',
  seed        TEXT NOT NULL,
  state_json  TEXT NOT NULL CHECK (json_valid(state_json)),
  score       INTEGER,
  status      TEXT NOT NULL DEFAULT 'building' CHECK (status IN ('building','playing','finished','abandoned')),
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  finished_at TEXT
);

-- Partidas (Match): Draft, Fatal, desafios, versus.
CREATE TABLE matches (
  id                TEXT PRIMARY KEY,
  sport             TEXT NOT NULL REFERENCES sports(id),
  mode              TEXT NOT NULL,
  room_id           TEXT REFERENCES rooms(id) ON DELETE SET NULL,
  seed              TEXT NOT NULL,
  participants_json TEXT NOT NULL CHECK (json_valid(participants_json)),
  result_json       TEXT NOT NULL CHECK (json_valid(result_json)),
  winner_user_id    TEXT REFERENCES users(id),
  created_at        TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

-- Trocas entre amigos (Trade).
CREATE TABLE trades (
  id            TEXT PRIMARY KEY,
  sport         TEXT NOT NULL REFERENCES sports(id),
  from_user_id  TEXT NOT NULL REFERENCES users(id),
  to_user_id    TEXT NOT NULL REFERENCES users(id),
  offer_json    TEXT NOT NULL CHECK (json_valid(offer_json)),     -- {cards:[user_card_id], coins}
  request_json  TEXT NOT NULL CHECK (json_valid(request_json)),
  status        TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','accepted','rejected','cancelled','completed','failed')),
  history_json  TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(history_json)),
  created_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  CHECK (from_user_id <> to_user_id)
);

-- Estatísticas do jogador do app (Statistics), chave/valor por esporte.
CREATE TABLE user_statistics (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  sport   TEXT NOT NULL REFERENCES sports(id),
  key     TEXT NOT NULL,
  value   INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, sport, key)
);

CREATE TABLE missions (
  id             TEXT PRIMARY KEY,
  sport          TEXT NOT NULL REFERENCES sports(id),
  period         TEXT NOT NULL CHECK (period IN ('daily','weekly')),
  name           TEXT NOT NULL,
  objective_json TEXT NOT NULL CHECK (json_valid(objective_json)),
  rewards_json   TEXT NOT NULL CHECK (json_valid(rewards_json)),
  enabled        INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0,1))
);

CREATE TABLE user_missions (
  user_id      TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  mission_id   TEXT NOT NULL REFERENCES missions(id),
  period_key   TEXT NOT NULL,          -- ex.: 2026-12-10 ou 2026-W50
  progress     INTEGER NOT NULL DEFAULT 0,
  completed_at TEXT,
  claimed_at   TEXT,
  PRIMARY KEY (user_id, mission_id, period_key)
);

CREATE TABLE achievements (
  id            TEXT PRIMARY KEY,
  sport         TEXT REFERENCES sports(id),  -- NULL = geral
  name          TEXT NOT NULL,
  description   TEXT,
  criteria_json TEXT NOT NULL CHECK (json_valid(criteria_json)),
  rewards_json  TEXT NOT NULL CHECK (json_valid(rewards_json))
);

CREATE TABLE user_achievements (
  user_id        TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  achievement_id TEXT NOT NULL REFERENCES achievements(id),
  unlocked_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  PRIMARY KEY (user_id, achievement_id)
);

-- Sincronizações e histórico de alterações dos dados importados. Seção 6.
CREATE TABLE sync_runs (
  id          TEXT PRIMARY KEY,
  sport       TEXT REFERENCES sports(id),
  source_id   TEXT NOT NULL REFERENCES data_sources(id),
  trigger     TEXT NOT NULL CHECK (trigger IN ('manual','auto','seed','test')),
  status      TEXT NOT NULL DEFAULT 'running' CHECK (status IN ('running','success','partial','failed')),
  stats_json  TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(stats_json)),
  error       TEXT,
  started_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  finished_at TEXT
);

CREATE TABLE change_log (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  sync_run_id TEXT REFERENCES sync_runs(id),
  entity      TEXT NOT NULL,
  entity_id   TEXT NOT NULL,
  change_type TEXT NOT NULL CHECK (change_type IN ('insert','update','deactivate')),
  field       TEXT,
  old_value   TEXT,
  new_value   TEXT,
  source_id   TEXT REFERENCES data_sources(id),
  changed_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX ix_change_log_entity ON change_log(entity, entity_id);

CREATE TABLE settings (
  key        TEXT PRIMARY KEY,
  value_json TEXT NOT NULL CHECK (json_valid(value_json)),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
