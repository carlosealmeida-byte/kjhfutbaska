// Importação manual de jogadores por CSV ou JSON.
//
// É a alternativa para dados que não têm API livre: o próprio usuário fornece
// o arquivo e DECLARA a origem e a licença/permissão. Cada importação vira uma
// fonte rastreável (data_sources "user_*") e uma execução em sync_runs; cada
// campo alterado vai para o change_log, como no importador do Wikidata.
//
// Colunas aceitas (cabeçalho, sem diferenciar maiúsculas):
//   external_id*  full_name*  display_name  birth_date (AAAA-MM-DD)
//   nation (nome, ISO2 ou ISO3)  height_cm  weight_kg
//   primary_position  positions (separadas por | ou ;)
//   team  league  conference  division  is_legend (1/0, sim/não, true/false)
// (* obrigatórias)

import { readCatalogFile } from '../db/catalog.js';

/** Parser CSV (RFC 4180): aspas, aspas escapadas, vírgula/; como separador, CRLF. */
export function parseCsv(text) {
  const src = String(text).replace(/^﻿/, '');
  const firstLine = src.slice(0, src.indexOf('\n') === -1 ? src.length : src.indexOf('\n'));
  const sep = (firstLine.match(/;/g)?.length ?? 0) > (firstLine.match(/,/g)?.length ?? 0) ? ';' : ',';
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"') {
        if (src[i + 1] === '"') { field += '"'; i++; } else quoted = false;
      } else field += ch;
    } else if (ch === '"' && field === '') quoted = true;
    else if (ch === sep) { row.push(field); field = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && src[i + 1] === '\n') i++;
      row.push(field); field = '';
      if (row.some((c) => c !== '')) rows.push(row);
      row = [];
    } else field += ch;
  }
  if (quoted) throw new Error('CSV inválido: aspas não fechadas');
  row.push(field);
  if (row.some((c) => c !== '')) rows.push(row);
  if (!rows.length) return [];
  const header = rows[0].map((h) => h.trim().toLowerCase());
  return rows.slice(1).map((r, idx) => {
    if (r.length > header.length) throw new Error(`CSV inválido: linha ${idx + 2} tem mais colunas que o cabeçalho`);
    return Object.fromEntries(header.map((h, j) => [h, (r[j] ?? '').trim()]));
  });
}

/** Aceita texto CSV, texto JSON (lista ou {players: [...]}) ou um array já carregado. */
export function parseTable(input, format = null) {
  if (Array.isArray(input)) return input;
  const text = String(input);
  const fmt = format ?? (/^\s*[[{]/.test(text) ? 'json' : 'csv');
  if (fmt === 'csv') return parseCsv(text);
  const data = JSON.parse(text);
  const list = Array.isArray(data) ? data : data.players;
  if (!Array.isArray(list)) throw new Error('JSON deve ser uma lista ou um objeto com "players"');
  return list;
}

const slug = (s) =>
  String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 40);

const toBool = (v) => /^(1|true|sim|yes|s|y)$/i.test(String(v ?? '').trim());
const toNum = (v, { min, max }) => {
  if (v === '' || v == null) return null;
  const n = Number(String(v).replace(',', '.'));
  if (!Number.isFinite(n) || n < min || n > max) throw new Error(`valor fora do intervalo ${min}–${max}: ${v}`);
  return n;
};

/**
 * Valida e normaliza as linhas. Não grava nada.
 * @returns {{rows: object[], errors: {line:number, error:string}[]}}
 */
export function normalizeRows(sport, raw) {
  const attrs = readCatalogFile('attributes.json')[sport];
  if (!attrs) throw new Error(`Esporte inválido: ${sport}`);
  const valid = new Set(attrs.positions.map((p) => p.code ?? p));
  const rows = [];
  const errors = [];
  const ids = new Set();
  raw.forEach((r, i) => {
    const line = i + 2; // linha 1 = cabeçalho
    try {
      const get = (k) => (r[k] == null ? '' : String(r[k]).trim());
      const external_id = get('external_id');
      const full_name = get('full_name');
      if (!external_id) throw new Error('external_id vazio');
      if (!/^[\w.:-]{1,64}$/.test(external_id)) throw new Error('external_id deve ter só letras, números, _ . : -');
      if (ids.has(external_id)) throw new Error(`external_id repetido: ${external_id}`);
      if (!full_name) throw new Error('full_name vazio');
      const birth = get('birth_date');
      if (birth && !/^\d{4}-\d{2}-\d{2}$/.test(birth)) throw new Error('birth_date deve estar no formato AAAA-MM-DD');
      const positions = get('positions').split(/[|;]/).map((s) => s.trim().toUpperCase()).filter(Boolean);
      const primary = get('primary_position').toUpperCase() || positions[0] || '';
      for (const p of [primary, ...positions].filter(Boolean)) if (!valid.has(p)) throw new Error(`posição inválida para ${sport}: ${p}`);
      ids.add(external_id);
      rows.push({
        external_id,
        full_name,
        display_name: get('display_name') || full_name,
        birth_date: birth || null,
        nation: get('nation') || null,
        height_cm: toNum(get('height_cm'), { min: 140, max: 240 }),
        weight_kg: toNum(get('weight_kg'), { min: 45, max: 170 }),
        primary_position: primary || null,
        positions: [...new Set([primary, ...positions].filter(Boolean))],
        team: get('team') || null,
        league: get('league') || null,
        conference: get('conference') || null,
        division: get('division') || null,
        is_legend: toBool(get('is_legend')),
      });
    } catch (err) {
      errors.push({ line, error: err.message });
    }
  });
  return { rows, errors };
}

/**
 * Importa jogadores de uma tabela. Com qualquer erro de validação nada é
 * gravado (tudo ou nada), a menos que allowPartial seja true.
 * @param {object} opts
 * @param {'football'|'basketball'} opts.sport
 * @param {{id:string,name:string,url?:string,license:string,kind?:string,notes?:string}} opts.source fonte declarada
 */
export function importPlayersTable(db, repos, input, { sport, source, format = null, allowPartial = false, deactivateMissing = false, trigger = 'manual' }) {
  const src = repos.catalog.ensureUserDataSource(source);
  const { rows, errors } = normalizeRows(sport, parseTable(input, format));
  if (errors.length && !allowPartial) {
    const e = new Error(`${errors.length} linha(s) inválida(s); nada foi importado`);
    e.details = errors;
    throw e;
  }
  const syncRunId = repos.sync.start({ sourceId: src.id, sport, trigger });
  const stats = { rows: rows.length, invalid: errors.length, inserted: 0, updated: 0, unchanged: 0, deactivated: 0, errors: errors.slice(0, 50) };
  const pfx = sport === 'football' ? 'fb' : 'bk';
  try {
    db.transaction(() => {
      const nations = db.all('SELECT id, name, iso2, iso3 FROM nations');
      const findNation = (v) => {
        if (!v) return null;
        const up = v.toUpperCase();
        const hit = nations.find((n) => n.iso2 === up || n.iso3 === up || n.name.localeCompare(v, 'pt', { sensitivity: 'base' }) === 0 || n.id === v);
        if (hit) return hit.id;
        const created = repos.players.upsertNation({ id: `nat_${slug(v)}`, name: v, source_id: src.id });
        nations.push(created);
        return created.id;
      };
      const seen = new Set();
      for (const r of rows) {
        let leagueId = null;
        if (r.league) leagueId = repos.players.upsertLeague({ id: `${pfx}l_${src.id}_${slug(r.league)}`, sport, name: r.league, source_id: src.id }).id;
        let teamId = null;
        if (r.team) {
          teamId = repos.players.upsertTeam({
            id: `${pfx}t_${src.id}_${slug(r.team)}`, sport, league_id: leagueId, name: r.team,
            conference: r.conference, division: r.division, source_id: src.id,
          }).id;
        }
        const res = repos.players.upsertFromSource(
          {
            sport, source_id: src.id, external_id: r.external_id, full_name: r.full_name, display_name: r.display_name,
            birth_date: r.birth_date, nation_id: findNation(r.nation), height_cm: r.height_cm, weight_kg: r.weight_kg,
            primary_position: r.primary_position, positions: r.positions, team_id: teamId, is_legend: r.is_legend,
            extra: { imported_from: src.id },
          },
          { syncRunId },
        );
        seen.add(res.player.id);
        stats[res.change === 'insert' ? 'inserted' : res.change === 'update' ? 'updated' : 'unchanged']++;
      }
      if (deactivateMissing) {
        for (const { id } of db.all('SELECT id FROM players WHERE sport = ? AND source_id = ? AND is_active = 1', [sport, src.id])) {
          if (!seen.has(id) && repos.players.deactivate(id, { syncRunId, sourceId: src.id })) stats.deactivated++;
        }
      }
    });
  } catch (err) {
    repos.sync.finish(syncRunId, { status: 'failed', stats, error: err.message });
    throw err;
  }
  repos.sync.finish(syncRunId, { status: errors.length ? 'partial' : 'success', stats });
  return { syncRunId, stats };
}
