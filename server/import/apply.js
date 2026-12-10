// Aplica um snapshot normalizado (formato 'kjh-snapshot', gerado pelo
// importador do Wikidata ou carregado de seed/) ao banco de dados.
//
// Regras:
//  - tudo dentro de uma transação e de uma execução registrada em sync_runs;
//  - jogadores são inseridos/atualizados via players.upsertFromSource, que
//    grava cada campo alterado no change_log;
//  - jogadores que sumiram da fonte são DESATIVADOS (nunca apagados), e só
//    dentro do escopo do snapshot (ligas importadas / lendas);
//  - cartas nunca são tocadas aqui.

import fs from 'node:fs';
import zlib from 'node:zlib';

export const SNAPSHOT_FORMAT = 'kjh-snapshot';

/** Valida a estrutura mínima de um snapshot; lança erro descritivo. */
export function validateSnapshot(snap) {
  if (!snap || snap.format !== SNAPSHOT_FORMAT) throw new Error('Arquivo não é um snapshot KJH');
  if (snap.version !== 1) throw new Error(`Versão de snapshot não suportada: ${snap.version}`);
  if (!['football', 'basketball'].includes(snap.sport)) throw new Error(`Esporte inválido no snapshot: ${snap.sport}`);
  if (!snap.source) throw new Error('Snapshot sem fonte (source)');
  for (const key of ['nations', 'leagues', 'teams', 'players']) {
    if (!Array.isArray(snap[key])) throw new Error(`Snapshot sem a lista "${key}"`);
  }
  const ids = new Set();
  for (const p of snap.players) {
    if (!p.external_id || !p.full_name) throw new Error(`Jogador inválido no snapshot: ${JSON.stringify(p).slice(0, 120)}`);
    if (ids.has(p.external_id)) throw new Error(`Jogador duplicado no snapshot: ${p.external_id}`);
    ids.add(p.external_id);
  }
  return snap;
}

/** Lê um snapshot de arquivo (.json ou .json.gz). */
export function readSnapshotFile(file) {
  let buf = fs.readFileSync(file);
  if (file.endsWith('.gz')) buf = zlib.gunzipSync(buf);
  return validateSnapshot(JSON.parse(buf.toString('utf8')));
}

/**
 * Grava um snapshot em disco de forma legível em diffs: um jogador por linha.
 * Arquivos .gz são comprimidos.
 */
export function writeSnapshotFile(file, snap) {
  validateSnapshot(snap);
  const { players, teams, nations, leagues, ...head } = snap;
  const list = (arr) => (arr.length ? `[\n${arr.map((x) => JSON.stringify(x)).join(',\n')}\n]` : '[]');
  const text = `${JSON.stringify(head, null, 1).slice(0, -2)},\n"nations": ${list(nations)},\n"leagues": ${list(leagues)},\n"teams": ${list(teams)},\n"players": ${list(players)}\n}\n`;
  JSON.parse(text); // garante que o texto gerado é JSON válido
  fs.writeFileSync(file, file.endsWith('.gz') ? zlib.gzipSync(text) : text);
}

/**
 * Aplica o snapshot.
 * @param {import('../db/adapter.js').Database} db
 * @param {ReturnType<import('../db/repositories/index.js').createRepositories>} repos
 * @param {object} snap snapshot validado
 * @param {{trigger?: 'manual'|'auto'|'seed'|'test', deactivateMissing?: boolean}} [opts]
 * @returns {{syncRunId: string, stats: object}}
 */
export function applySnapshot(db, repos, snap, { trigger = 'manual', deactivateMissing = true } = {}) {
  validateSnapshot(snap);
  const { sport, source } = snap;
  if (!db.get('SELECT 1 FROM data_sources WHERE id = ?', [source])) throw new Error(`Fonte desconhecida: ${source}`);
  const syncRunId = repos.sync.start({ sourceId: source, sport, trigger });
  const stats = { inserted: 0, updated: 0, unchanged: 0, reactivated: 0, deactivated: 0, nations: 0, leagues: 0, teams: 0, fields: {} };

  try {
    db.transaction(() => {
      const nationIds = new Set();
      for (const n of snap.nations) {
        repos.players.upsertNation({ id: n.id, name: n.name, iso2: n.iso2, iso3: n.iso3, source_id: source });
        nationIds.add(n.id);
        stats.nations++;
      }
      const leagueIds = new Set();
      for (const l of snap.leagues) {
        repos.players.upsertLeague({
          id: l.id, sport, name: l.name, short_name: l.short_name ?? null,
          nation_id: nationIds.has(l.nation_id) ? l.nation_id : null, source_id: source, external_id: l.external_id ?? null,
        });
        leagueIds.add(l.id);
        stats.leagues++;
      }
      const teamIds = new Set();
      for (const t of snap.teams) {
        repos.players.upsertTeam({
          id: t.id, sport, league_id: leagueIds.has(t.league_id) ? t.league_id : null, name: t.name, short_name: t.short_name ?? null,
          conference: t.conference ?? null, division: t.division ?? null, source_id: source, external_id: t.external_id ?? null,
        });
        teamIds.add(t.id);
        stats.teams++;
      }

      const seen = new Set();
      for (const p of snap.players) {
        const res = repos.players.upsertFromSource(
          {
            sport, source_id: source, external_id: p.external_id,
            full_name: p.full_name, display_name: p.display_name,
            birth_date: p.birth_date ?? null,
            nation_id: nationIds.has(p.nation_id) ? p.nation_id : null,
            height_cm: p.height_cm ?? null, weight_kg: p.weight_kg ?? null,
            primary_position: p.primary_position ?? null, positions: p.positions ?? [],
            team_id: teamIds.has(p.team_id) ? p.team_id : null,
            is_active: true, is_legend: !!p.is_legend, extra: p.extra ?? {},
          },
          { syncRunId },
        );
        seen.add(res.player.id);
        if (res.change === 'insert') stats.inserted++;
        else if (res.change === 'update') stats.updated++;
        else stats.unchanged++;
        if (res.fields.includes('is_active')) stats.reactivated++;
        for (const f of res.fields) stats.fields[f] = (stats.fields[f] ?? 0) + 1;
      }

      if (deactivateMissing) {
        // Escopo: jogadores atuais cujo time pertence a uma liga importada
        // (ou sem time) e, se o snapshot inclui lendas, as lendas.
        const scopeLeagues = snap.scope?.leagues ?? [...leagueIds];
        const candidates = db.all(
          `SELECT p.id, p.is_legend, t.league_id FROM players p LEFT JOIN teams t ON t.id = p.team_id
            WHERE p.sport = ? AND p.source_id = ? AND p.is_active = 1`,
          [sport, source],
        );
        for (const c of candidates) {
          if (seen.has(c.id)) continue;
          const inScope = c.is_legend ? !!snap.scope?.legends : c.league_id == null || scopeLeagues.includes(c.league_id);
          if (inScope && repos.players.deactivate(c.id, { syncRunId, sourceId: source })) stats.deactivated++;
        }
      }
    });
  } catch (err) {
    repos.sync.finish(syncRunId, { status: 'failed', stats, error: err.message });
    throw err;
  }

  stats.snapshot = { generated_at: snap.generated_at ?? null, license: snap.license ?? null, players: snap.players.length, source_stats: snap.stats ?? null };
  repos.sync.finish(syncRunId, { status: 'success', stats });
  return { syncRunId, stats };
}
