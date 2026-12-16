// Monta os dados que a interface precisa para desenhar uma carta:
// jogador, time, liga, nação, foto (com crédito e licença), raridade e origem.
// Nada é inventado: campo ausente na fonte volta como null e a interface
// mostra o fallback (silhueta, sigla em texto).

import fs from 'node:fs';
import path from 'node:path';
import { describeOrigin } from './import.js';
import { cutoutPath } from '../images/cutout.js';
import { artsOf, pickArt, cardPositionsByArt } from '../images/cardart.js';

/** O recorte (fundo removido) existe ao lado da foto original? */
export function hasCutout(imagesDir, localPath) {
  if (!imagesDir || !localPath) return false;
  const abs = path.resolve(imagesDir, localPath);
  return abs.startsWith(path.resolve(imagesDir) + path.sep) && fs.existsSync(cutoutPath(abs));
}

/** Sigla do time a partir do nome (sem logotipos de terceiros). */
export function teamAbbr(name) {
  if (!name) return null;
  const skip = new Set(['fc', 'cf', 'sc', 'ac', 'afc', 'cd', 'ss', 'as', 'de', 'da', 'do', 'del', 'la', 'le', 'the', 'club', 'clube', 'futebol', 'football', 'calcio', 'sport', 'sporting']);
  const words = name.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9 ]+/g, ' ').split(/\s+/).filter(Boolean);
  const main = words.filter((w) => !skip.has(w.toLowerCase()) && !/^\d+$/.test(w));
  const use = main.length ? main : words;
  if (use.length === 1) return use[0].slice(0, 3).toUpperCase();
  return use.slice(0, 3).map((w) => w[0]).join('').toUpperCase();
}

/** Cria um montador com cache por requisição (listas de até 500 cartas). */
export function cardViewer(repos, db, imagesDir = null) {
  const cache = { team: new Map(), league: new Map(), nation: new Map(), rarity: new Map(), source: new Map(), image: new Map(), player: new Map(), art: new Map(), 'art-choice': new Map() };
  const memo = (kind, id, fn) => {
    if (id == null) return null;
    if (!cache[kind].has(id)) cache[kind].set(id, fn(id));
    return cache[kind].get(id);
  };
  const team = (id) => memo('team', id, () => {
    const t = db.get('SELECT id, name, short_name, colors_json FROM teams WHERE id = ?', [id]);
    return t && { id: t.id, name: t.name, abbr: t.short_name || teamAbbr(t.name), colors: JSON.parse(t.colors_json || '[]') };
  });
  const league = (id) => memo('league', id, () => {
    const l = db.get('SELECT id, name, short_name FROM leagues WHERE id = ?', [id]);
    return l && { id: l.id, name: l.name, abbr: l.short_name || teamAbbr(l.name) };
  });
  const nation = (id) => memo('nation', id, () => {
    const n = db.get('SELECT id, name, iso2, iso3 FROM nations WHERE id = ?', [id]);
    return n && { id: n.id, name: n.name, iso2: n.iso2, iso3: n.iso3 ?? n.iso2 ?? null };
  });
  const rarity = (id) => memo('rarity', id, () => {
    const r = repos.catalog.getRarity(id);
    return r && { id: r.id, name: r.name, category: r.category ?? null, tier_order: r.tier_order ?? null, visual: r.visual ?? {} };
  });
  const source = (id) => memo('source', id, () => repos.catalog.getDataSource(id));
  const image = (playerId) => memo('image', playerId, () => {
    const img = repos.images.current(playerId);
    if (!img?.local_path) return null;
    const cut = hasCutout(imagesDir, img.local_path);
    return { id: img.id, url: `/api/images/${img.id}`, cutout_url: cut ? `/api/images/${img.id}/cut` : null, framing: img.framing ?? null, reviewed: img.reviewed ?? 0,
      selected_by: img.selected_by ?? null, author: img.author, license: img.license, license_url: img.license_url,
      attribution: img.attribution, description_url: img.description_url };
  });
  // Artes de carta importadas pelo usuário (uso local; ver server/images/cardart.js).
  const arts = (playerId) => memo('art', playerId, () => (db.get("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'card_art'") ? artsOf(db, playerId) : []));
  // escolha manual na tela da carta (Etapa 6, parte 29) vale por cima da automática
  const choices = () => memo('art-choice', 'all', () => (db.get("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'card_art_choice'")
    ? new Map(db.all('SELECT card_id, art_id FROM card_art_choice').map((r) => [r.card_id, r.art_id])) : new Map()));
  const art = (c) => {
    const list = arts(c.player_id);
    const pick = choices().get(c.id);
    const a = (pick != null && list.find((x) => x.id === pick)) || pickArt(list, c.overall);
    return a && { id: a.id, url: `/api/card-art/${a.id}`, source_label: a.source_label, edition: a.edition, label: a.label, ovr_hint: a.ovr_hint,
      original_name: a.original_name, width: a.width, height: a.height, imported_by_user: true, chosen: pick === a.id, options: list.length };
  };
  const player = (id) => memo('player', id, () => {
    const p = repos.players.get(id);
    return p && { id: p.id, name: p.display_name, full_name: p.full_name, birth_date: p.birth_date, height_cm: p.height_cm,
      weight_kg: p.weight_kg, is_legend: !!p.is_legend, is_active: !!p.is_active, is_demo: !!p.is_demo };
  });

  return (c) => ({
    id: c.id,
    sport: c.sport,
    player_id: c.player_id,
    player_name: c.player_name ?? player(c.player_id)?.name ?? null,
    overall: c.overall,
    // posição pela carta: a impressa na arte mostrada vale por cima da do banco (Etapa 6, parte 33)
    ...((pos) => (pos ? { position: pos[0], alt_positions: pos.slice(1), position_from_art: true, db_position: c.position }
      : { position: c.position, alt_positions: c.alt_positions ?? [] }))(cardPositionsByArt(db)(c)),
    attributes: c.attributes,
    attributes_complete: !!c.attributes_complete,
    extra_attributes: c.extra_attributes ?? {},
    badges: c.badges ?? [],
    kind: c.kind,
    origin: c.origin,
    origin_info: describeOrigin(c, source(c.source_id)),
    version_label: c.version_label,
    card_series: c.card_series ?? null,
    game_version: c.game_version ?? null,
    season_id: c.season_id,
    is_obtainable: !!c.is_obtainable,
    superseded_by: c.superseded_by ?? null,
    parent_card_id: c.parent_card_id ?? null,
    created_at: c.created_at,
    rarity: rarity(c.rarity_id),
    player: player(c.player_id),
    team: team(c.team_id),
    league: league(c.league_id),
    nation: nation(c.nation_id),
    image: image(c.player_id),
    art: art(c),
  });
}
