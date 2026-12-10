import test from 'node:test';
import assert from 'node:assert/strict';
import { Database } from '../server/db/adapter.js';
import { migrate, listMigrations } from '../server/db/migrate.js';
import { syncCatalog } from '../server/db/catalog.js';
import { memoryDb } from './helpers.js';

const EXPECTED_TABLES = [
  // entidades pedidas na seção 12
  'players', 'football_player_details', 'basketball_player_details', 'cards', 'card_rarities', 'promotions',
  'seasons', 'user_cards', 'pack_definitions', 'drafts', 'squads', 'challenges', 'users', 'rooms', 'matches',
  'trades', 'user_statistics',
  // apoio
  'sports', 'data_sources', 'nations', 'leagues', 'teams', 'player_season_stats', 'player_images', 'card_evolutions',
  'user_evolutions', 'evolution_history', 'sessions', 'user_progress', 'user_card_discoveries', 'user_packs',
  'pack_openings', 'challenge_completions', 'room_members', 'missions', 'user_missions', 'achievements',
  'user_achievements', 'sync_runs', 'change_log', 'settings', 'schema_migrations',
];

test('migrations criam todas as tabelas esperadas', async () => {
  const { db } = await memoryDb();
  const tables = new Set(db.all("SELECT name FROM sqlite_master WHERE type = 'table'").map((r) => r.name));
  for (const t of EXPECTED_TABLES) assert.ok(tables.has(t), `tabela ausente: ${t}`);
  db.close();
});

test('migrations são idempotentes', async () => {
  const db = await Database.open({ file: null });
  const first = migrate(db);
  const second = migrate(db);
  assert.equal(first.applied.length, listMigrations().length);
  assert.deepEqual(second.applied, []);
  assert.equal(second.current, first.current);
  db.close();
});

test('catálogo: 43 raridades de futebol e 16 tiers de basquete em ordem', async () => {
  const { db, repos } = await memoryDb();
  const fb = repos.catalog.listRarities('football');
  const bk = repos.catalog.listRarities('basketball');
  assert.equal(fb.length, 43);
  assert.deepEqual(new Set(fb.map((r) => r.category)), new Set(['base', 'legend', 'performance', 'event']));
  assert.equal(bk.length, 16);
  assert.deepEqual(bk.map((t) => t.tier_order), [...Array(16)].map((_, i) => i + 1));
  assert.equal(bk.find((t) => t.tier_order === 5).ovr_reference, 90);
  assert.equal(bk.find((t) => t.tier_order === 16).ovr_reference, 100);
  db.close();
});

test('catálogo: sync não sobrescreve edições do usuário', async () => {
  const { db, repos } = await memoryDb();
  repos.catalog.updateRarity('fb_selecao_rodada', { name: 'TOTW', enabled: false });
  const inserted = syncCatalog(db);
  assert.deepEqual(inserted, { sources: 0, seasons: 0, rarities: 0, evolutions: 0 });
  const r = repos.catalog.getRarity('fb_selecao_rodada');
  assert.equal(r.name, 'TOTW');
  assert.equal(r.enabled, 0);
  assert.ok(!repos.catalog.listRarities('football').some((x) => x.id === 'fb_selecao_rodada'));
  db.close();
});

test('catálogo: permite criar categoria nova e recusa campo não editável', async () => {
  const { db, repos } = await memoryDb();
  const r = repos.catalog.createRarity('football', { id: 'fb_custom_amigos', name: 'Lendas da Rua', category: 'event' });
  assert.equal(r.sport, 'football');
  assert.throws(() => repos.catalog.updateRarity('fb_custom_amigos', { sport: 'basketball' }), /não editável/);
  db.close();
});

test('tiers do basquete por overall, com ajuste por temporada', async () => {
  const { db, repos } = await memoryDb();
  const t = (o, opts) => repos.catalog.basketballTierForOverall(o, opts).id;
  assert.equal(t(75), 'bk_t01_ouro');
  assert.equal(t(82), 'bk_t02_esmeralda');
  assert.equal(t(88), 'bk_t04_rubi');
  assert.equal(t(90), 'bk_t05_ametista');
  assert.equal(t(94), 'bk_t09_antimateria');
  assert.equal(t(100), 'bk_t16_goat');
  repos.catalog.createSeason({
    id: 'bk_test', sport: 'basketball', label: 'teste',
    config: { tier_overrides: { bk_t05_ametista: { ovr_reference: 89 }, bk_t04_rubi: { ovr_max: 88 } } },
  });
  assert.equal(t(89, { seasonId: 'bk_test' }), 'bk_t05_ametista');
  db.close();
});

test('temporada atual: apenas uma por esporte', async () => {
  const { db, repos } = await memoryDb();
  assert.equal(repos.catalog.currentSeason('football').id, 'fb_2026_27');
  repos.catalog.createSeason({ id: 'fb_2027_28', sport: 'football', label: '2027/28' });
  repos.catalog.setCurrentSeason('football', 'fb_2027_28');
  assert.equal(repos.catalog.currentSeason('football').id, 'fb_2027_28');
  assert.equal(db.get("SELECT COUNT(*) AS n FROM seasons WHERE sport='football' AND is_current=1").n, 1);
  assert.throws(() => repos.catalog.setCurrentSeason('basketball', 'fb_2027_28'), /inválida/);
  db.close();
});
