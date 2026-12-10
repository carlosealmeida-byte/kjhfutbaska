// Utilitários de teste. Jogadores criados aqui usam a fonte 'demo' e
// is_demo = 1: são dados de demonstração, não jogadores reais.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openDatabase } from '../server/db/index.js';

export async function memoryDb() {
  return openDatabase({ file: null });
}

export function tempDbFile() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kjh-test-'));
  return { file: path.join(dir, 'test.sqlite'), cleanup: () => fs.rmSync(dir, { recursive: true, force: true }) };
}

export function footballAttrs(v = 70) {
  return { pace: v, shooting: v, passing: v, dribbling: v, defending: v, physical: v };
}

export function goalkeeperAttrs(v = 70) {
  return { diving: v, handling: v, kicking: v, reflexes: v, speed: v, positioning: v };
}

export function basketballAttrs(v = 70) {
  const keys = [
    'close_shot', 'driving_layup', 'driving_dunk', 'standing_dunk', 'post_control', 'mid_range', 'three_point',
    'free_throw', 'ball_handle', 'speed_with_ball', 'pass_accuracy', 'perimeter_defense', 'interior_defense',
    'steal', 'block', 'offensive_rebound', 'defensive_rebound', 'speed', 'agility', 'strength', 'vertical',
  ];
  return Object.fromEntries(keys.map((k) => [k, v]));
}

export function demoPlayer(repos, sport, n = 1, extra = {}) {
  return repos.players.upsertFromSource({
    sport,
    source_id: 'demo',
    external_id: `demo-${sport}-${n}`,
    full_name: `Jogador Demo ${n}`,
    is_demo: true,
    primary_position: sport === 'football' ? 'ATA' : 'PG',
    ...extra,
  }).player;
}

export function demoCard(repos, sport, player, extra = {}) {
  const season = repos.catalog.currentSeason(sport);
  const isFb = sport === 'football';
  return repos.cards.create({
    sport,
    player_id: player.id,
    rarity_id: isFb ? 'fb_ouro' : 'bk_t01_ouro',
    season_id: season.id,
    overall: 80,
    position: isFb ? 'ATA' : 'PG',
    attributes: isFb ? footballAttrs(80) : basketballAttrs(80),
    rating_model: 'test',
    ...extra,
  });
}
