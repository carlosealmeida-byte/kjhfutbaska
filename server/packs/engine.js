// Pacotes (Fase 5): catálogo, sorteio no servidor, abertura atômica, escolha (pick),
// venda rápida e recompensa diária.
//
// Regras:
// - As chances vêm só de server/catalog/packs.json e são as mesmas mostradas na loja.
// - O sorteio acontece no servidor, ANTES da animação, dentro de uma transação:
//   moedas descontadas + cartas na coleção + histórico, ou nada.
// - Cada abertura guarda a semente (seed). O mesmo seed refaz o mesmo sorteio (auditoria / "rever").
// - Moedas são do jogo; não existe compra com dinheiro real.

import crypto from 'node:crypto';
import { readCatalogFile } from '../db/catalog.js';
import { newId, nowIso } from '../lib/ids.js';
import { artOnlyClause } from '../images/cardart.js';
import { levelCurve } from '../game/progress.js';

export class PackError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

let catalogCache = null;
/** Catálogo validado (pacotes por esporte + economia). */
export function packCatalog() {
  if (catalogCache) return catalogCache;
  const raw = readCatalogFile('packs.json');
  for (const sport of ['football', 'basketball']) {
    for (const p of raw[sport]) validatePack(p);
  }
  catalogCache = raw;
  return raw;
}

export function validatePack(p) {
  if (!p.id || !p.name || !Array.isArray(p.slots) || !p.slots.length) throw new Error(`Pacote inválido: ${p.id}`);
  if (!Number.isInteger(p.price) || p.price < 0) throw new Error(`Preço inválido: ${p.id}`);
  for (const s of p.slots) {
    if (!Number.isInteger(s.count) || s.count < 1) throw new Error(`Slot sem quantidade: ${p.id}`);
    const sum = s.options.reduce((a, o) => a + o.weight, 0);
    if (Math.abs(sum - 100) > 1e-6) throw new Error(`Chances do pacote ${p.id} somam ${sum}%, não 100%`);
  }
  if (p.min_level != null && (!Number.isInteger(p.min_level) || p.min_level < 2)) throw new Error(`Nível mínimo inválido: ${p.id}`);
  if (p.pick && p.pick >= cardCount(p)) throw new Error(`Pacote de escolha ${p.id}: pick precisa ser menor que o total`);
}

export const cardCount = (p) => p.slots.reduce((a, s) => a + s.count, 0);

/** Grava/atualiza as definições no banco (tabela pack_definitions). O catálogo é a fonte. */
export function syncPackDefinitions(db) {
  const cat = packCatalog();
  db.transaction(() => {
    for (const sport of ['football', 'basketball']) {
      cat[sport].forEach((p, i) => {
        db.run(
          `INSERT INTO pack_definitions (id, sport, name, price_coins, card_count, slots_json, duplicate_rule, visual_json, enabled, sort_order)
           VALUES (:id, :sport, :name, :price, :count, :slots, :dup, :visual, 1, :sort)
           ON CONFLICT(id) DO UPDATE SET name = excluded.name, price_coins = excluded.price_coins, card_count = excluded.card_count,
             slots_json = excluded.slots_json, duplicate_rule = excluded.duplicate_rule, visual_json = excluded.visual_json, sort_order = excluded.sort_order`,
          { id: p.id, sport, name: p.name, price: p.price, count: cardCount(p), slots: p.slots, dup: p.duplicate_rule ?? 'avoid_in_pack',
            visual: { hue: p.hue ?? 'gold', motif: p.motif ?? 'plain', pick: p.pick ?? 0 }, sort: i },
        );
      });
    }
  });
}

/** Pacote do catálogo por id (e esporte). */
export function getPack(sport, id) {
  return packCatalog()[sport]?.find((p) => p.id === id) ?? seriesCache[sport]?.get(id) ?? null;
}

// ------------------------------------------------------------------ pacotes por série (fase 2a, 17/12/2026)
// Pedido: "já tem que criar também com base no nome das cartas". Cada categoria das cartas criadas a partir
// das artes importadas (card_series, ex.: "Destino à Glória", "Galaxy Opal") com jogadores suficientes vira
// um pacote só dela. O preço sobe com o overall médio da série. A lista se refaz sozinha a cada consulta.
export const SERIES_MIN_PLAYERS = 5;
const seriesCache = { football: new Map(), basketball: new Map() };
const SERIES_PRICE = [[80, 3000, 3], [85, 8000, 3], [88, 15000, 3], [90, 25000, 1], [101, 40000, 1]]; // [abaixo de, preço, cartas]
const slugOf = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 40);

/** Recalcula os pacotes de série do esporte e registra em pack_definitions (as aberturas apontam para lá). */
export function refreshSeriesPacks(db, sport) {
  const has = db.get("SELECT 1 AS ok FROM pragma_table_info('cards') WHERE name = 'card_series'");
  const rows = has ? db.all(`SELECT card_series AS name, COUNT(DISTINCT player_id) AS players, AVG(overall) AS avg
                             FROM cards WHERE sport = ? AND kind = 'imported' AND card_series IS NOT NULL AND card_series <> ''
                               AND is_obtainable = 1 AND superseded_by IS NULL
                             GROUP BY card_series HAVING players >= ? ORDER BY avg, card_series`, [sport, SERIES_MIN_PLAYERS]) : [];
  const map = new Map();
  const prefix = sport === 'football' ? 'serie_fb_' : 'serie_bk_';
  for (const r of rows) {
    const [, price, count] = SERIES_PRICE.find(([below]) => r.avg < below);
    const p = { id: prefix + slugOf(r.name), name: r.name, price, hue: 'gold', motif: 'plain', series: r.name, players: r.players,
      avg_overall: Math.round(r.avg), duplicate_rule: 'avoid_in_pack', slots: [{ count, options: [{ weight: 1, series: r.name }] }] };
    if (!p.id.endsWith('_') && !map.has(p.id)) map.set(p.id, p);
  }
  seriesCache[sport] = map;
  for (const [i, p] of [...map.values()].entries()) {
    db.run(`INSERT INTO pack_definitions (id, sport, name, price_coins, card_count, slots_json, duplicate_rule, visual_json, enabled, sort_order)
            VALUES (?, ?, ?, ?, ?, ?, 'avoid_in_pack', ?, 1, ?)
            ON CONFLICT(id) DO UPDATE SET name = excluded.name, price_coins = excluded.price_coins, card_count = excluded.card_count, slots_json = excluded.slots_json`,
    [p.id, sport, p.name, p.price, p.slots[0].count, JSON.stringify(p.slots), JSON.stringify({ hue: p.hue, motif: p.motif, series: true }), 1000 + i]);
  }
  return [...map.values()];
}

// ------------------------------------------------------------------ grupos de cartas
/** Cartas que podem sair numa opção: atuais, obtíveis, do esporte, dentro do grupo. */
export function poolFor(db, sport, opt) {
  const where = ['sport = :sport', 'superseded_by IS NULL', 'is_obtainable = 1'];
  const params = { sport };
  if (opt.rarities?.length) {
    where.push(`rarity_id IN (${opt.rarities.map((_, i) => `:r${i}`).join(',')})`);
    opt.rarities.forEach((r, i) => { params[`r${i}`] = r; });
  }
  if (opt.min != null) { where.push('overall >= :min'); params.min = opt.min; }
  if (opt.max != null) { where.push('overall <= :max'); params.max = opt.max; }
  if (opt.kind) { where.push('kind = :kind'); params.kind = opt.kind; }
  if (opt.series) { where.push('card_series = :series'); params.series = opt.series; }
  return db.all(`SELECT id FROM cards WHERE ${where.join(' AND ')}${artOnlyClause(db, sport, 'cards.player_id', 'cards.overall')} ORDER BY id`, params).map((r) => r.id);
}

/** Grupos de um pacote: pools[slot][opção] = ids. */
export function poolsOf(db, sport, pack) {
  return pack.slots.map((s) => s.options.map((o) => poolFor(db, sport, o)));
}

// ------------------------------------------------------------------ sorteio
/** Gerador determinístico (sfc32) a partir de uma semente em texto. Retorna () => [0,1). */
export function rngFrom(seed) {
  const h = crypto.createHash('sha256').update(String(seed)).digest();
  let a = h.readUInt32LE(0), b = h.readUInt32LE(4), c = h.readUInt32LE(8), d = h.readUInt32LE(12);
  const next = () => {
    let t = (a + b) | 0;
    a = b ^ (b >>> 9);
    b = (c + (c << 3)) | 0;
    c = (c << 21) | (c >>> 11);
    d = (d + 1) | 0;
    t = (t + d) | 0;
    c = (c + t) | 0;
    return (t >>> 0) / 4294967296;
  };
  for (let i = 0; i < 12; i++) next();
  return next;
}

/**
 * Sorteia as cartas de um pacote. Função pura (sem banco): pools[slot][opção] = ids possíveis.
 * Cada carta: escolhe a opção pelo peso; depois uma carta ao acaso do grupo.
 * Sem repetir no mesmo pacote (avoid_in_pack): se o grupo sorteado esgotou, o peso é
 * redistribuído entre as opções DO MESMO SLOT que ainda têm cartas (a garantia se mantém).
 * @returns {{card_id:string, slot:number, option:number}[]}
 */
export function drawPack(pack, pools, rng) {
  const used = new Set();
  const avoid = (pack.duplicate_rule ?? 'avoid_in_pack') !== 'allow';
  const out = [];
  pack.slots.forEach((slot, si) => {
    for (let k = 0; k < slot.count; k++) {
      const avail = slot.options.map((o, oi) => (avoid ? pools[si][oi].filter((id) => !used.has(id)) : pools[si][oi]));
      const live = slot.options.map((o, oi) => (avail[oi].length ? o.weight : 0));
      const total = live.reduce((a, w) => a + w, 0);
      if (!total) throw new PackError(409, `Não há cartas suficientes para o pacote ${pack.name}`);
      let r = rng() * total, oi = 0;
      while (oi < live.length - 1 && (r -= live[oi]) >= 0) oi++;
      while (!live[oi]) oi--; // segurança numérica: nunca cai num grupo vazio
      const list = avail[oi];
      const id = list[Math.floor(rng() * list.length)];
      used.add(id);
      out.push({ card_id: id, slot: si, option: oi });
    }
  });
  return out;
}

/** Chances públicas: por slot, a % de cada opção e quantas cartas existem no grupo. */
export function publicOdds(db, sport, pack) {
  const pools = poolsOf(db, sport, pack);
  return pack.slots.map((s, si) => ({
    count: s.count,
    guarantee: s.guarantee ?? null,
    options: s.options.map((o, oi) => ({ label: o.label, percent: o.weight, cards: pools[si][oi].length })),
  }));
}

// ------------------------------------------------------------------ economia

export function sellValue(card) {
  const eco = packCatalog().economy;
  const row = eco.quick_sell.find(([lo, hi]) => card.overall >= lo && card.overall <= hi);
  const base = row ? row[2] : 0;
  return Math.round(card.kind === 'legend' ? base * eco.legend_sell_multiplier : base);
}

/** Pacote grátis (preço 0) pelo id, para a venda das cópias que saíram dele. */
export function isFreePack(packId) {
  if (!packId) return false;
  const cat = packCatalog();
  return ['football', 'basketball'].some((sp) => (cat[sp] ?? []).some((p) => p.id === packId && p.price === 0));
}
/** Valor de venda de uma cópia: o da carta, reduzido se a cópia veio de pacote grátis. */
export function copyValue(card, fromPackId = null) {
  const v = sellValue(card);
  return isFreePack(fromPackId) ? Math.max(1, Math.round(v * (packCatalog().economy.free_pack_sell_multiplier ?? 1))) : v;
}

const today = () => Math.floor(Date.now() / 86400e3);

// ------------------------------------------------------------------ operações do jogador
export function packService(db, repos) {
  const eco = () => packCatalog().economy;

  function setStat(userId, sport, key, value) {
    db.run(`INSERT INTO user_statistics (user_id, sport, key, value) VALUES (?, ?, ?, ?)
            ON CONFLICT(user_id, sport, key) DO UPDATE SET value = excluded.value`, [userId, sport, key, value]);
  }

  const levelFor = (userId, sport) => levelCurve().levelOf(repos.users.progress(userId, sport)?.xp ?? 0).level;

  return {
    /** Pacotes de nível que o jogador já liberou e ainda não viu na loja (para a central de avisos). */
    levelPacksUnseen(userId, sport) {
      const lvl = levelFor(userId, sport);
      const seen = repos.users.stats(userId, sport).level_packs_seen ?? 1;
      return packCatalog()[sport].filter((p) => p.min_level && p.min_level <= lvl && p.min_level > seen).map((p) => ({ id: p.id, name: p.name, min_level: p.min_level }));
    },

    /** Marca como vistos os pacotes liberados até o nível atual (chamado quando a loja é aberta). */
    markLevelPacksSeen(userId, sport, lvl = levelFor(userId, sport)) {
      const seen = repos.users.stats(userId, sport).level_packs_seen ?? 1;
      if (lvl > seen) setStat(userId, sport, 'level_packs_seen', lvl);
    },

    /** Loja do esporte: pacotes com preço e chances públicas (com o jogador, diz o que o nível ainda não liberou). */
    shop(sport, userId = null, { markSeen = false } = {}) {
      const lvl = userId ? levelFor(userId, sport) : null;
      if (markSeen && userId) this.markLevelPacksSeen(userId, sport, lvl);
      const series = refreshSeriesPacks(db, sport);
      return [...packCatalog()[sport], ...series].map((p) => ({
        id: p.id, name: p.name, price: p.price, hue: p.hue ?? 'gold', motif: p.motif ?? 'plain', cards: cardCount(p), pick: p.pick ?? 0,
        min_level: p.min_level ?? null, locked: !!(p.min_level && lvl != null && lvl < p.min_level),
        series: p.series ?? null, series_players: p.players ?? null, avg_overall: p.avg_overall ?? null,
        duplicate_rule: p.duplicate_rule ?? 'avoid_in_pack', slots: publicOdds(db, sport, p),
      }));
    },

    /**
     * Abre um pacote: desconta as moedas, sorteia, coloca as cartas na coleção e grava o
     * histórico, tudo numa transação. Pacote de escolha: as cartas ficam como opções até o pick.
     */
    open(userId, sport, packId, { seed = crypto.randomBytes(16).toString('hex'), free = false } = {}) {
      if (String(packId).startsWith('serie_') && !getPack(sport, packId)) refreshSeriesPacks(db, sport);
      const pack = getPack(sport, packId);
      if (!pack) throw new PackError(404, 'Pacote não encontrado');
      const openingId = newId('po');
      let result;
      db.transaction(() => {
        const prog = repos.users.progress(userId, sport);
        if (!prog) throw new PackError(404, 'Jogador não encontrado');
        // pacote liberado por nível: comprar exige o nível; ganho de prêmio (free) abre sempre
        if (!free && pack.min_level && levelCurve().levelOf(prog.xp ?? 0).level < pack.min_level) {
          throw new PackError(403, `Este pacote é liberado no nível ${pack.min_level} do ${sport === 'football' ? 'futebol' : 'basquete'}`);
        }
        if (!free && prog.coins < pack.price) throw new PackError(402, `Moedas insuficientes: o pacote custa ${pack.price} e você tem ${prog.coins}`);
        if (!free && pack.price) repos.users.addCoins(userId, sport, -pack.price);
        const drawn = drawPack(pack, poolsOf(db, sport, pack), rngFrom(seed));
        const owned = new Set(db.all(
          `SELECT DISTINCT card_id FROM user_cards WHERE user_id = ? AND card_id IN (${drawn.map(() => '?').join(',')})`,
          [userId, ...drawn.map((d) => d.card_id)],
        ).map((r) => r.card_id));
        const items = drawn.map((d) => ({ ...d, duplicate: owned.has(d.card_id), user_card_id: null }));
        if (!pack.pick) {
          for (const it of items) it.user_card_id = repos.collection.grant(userId, it.card_id, { via: 'pack', ref: openingId }).id;
        }
        result = { pack_id: pack.id, pack_name: pack.name, price: free ? 0 : pack.price, free_pack: pack.price === 0, pick: pack.pick ?? 0, picked: null, items };
        db.run('INSERT INTO pack_openings (id, user_id, pack_id, seed, result_json, opened_at) VALUES (?, ?, ?, ?, ?, ?)',
          [openingId, userId, pack.id, seed, result, nowIso()]);
        repos.users.incrementStat(userId, sport, 'packs_opened');
      });
      return { id: openingId, seed, ...result, coins: repos.users.progress(userId, sport).coins };
    },

    /** Pacote de escolha: fica com uma das opções sorteadas (uma vez só). */
    pick(userId, openingId, cardId) {
      let out;
      db.transaction(() => {
        const row = db.get('SELECT * FROM pack_openings WHERE id = ? AND user_id = ?', [openingId, userId]);
        if (!row) throw new PackError(404, 'Abertura não encontrada');
        const res = JSON.parse(row.result_json);
        if (!res.pick) throw new PackError(400, 'Este pacote não é de escolha');
        if (res.picked) throw new PackError(409, 'A escolha deste pacote já foi feita');
        const it = res.items.find((i) => i.card_id === cardId);
        if (!it) throw new PackError(400, 'Essa carta não é uma das opções');
        it.user_card_id = repos.collection.grant(userId, cardId, { via: 'pack', ref: openingId }).id;
        res.picked = cardId;
        db.run('UPDATE pack_openings SET result_json = ? WHERE id = ?', [res, openingId]);
        out = { id: openingId, ...res };
      });
      return out;
    },

    /** Histórico de aberturas (mais recentes primeiro). */
    history(userId, sport, { limit = 30 } = {}) {
      return db.all(
        `SELECT po.id, po.pack_id, po.seed, po.result_json, po.opened_at FROM pack_openings po
         JOIN pack_definitions pd ON pd.id = po.pack_id WHERE po.user_id = ? AND pd.sport = ?
         ORDER BY po.opened_at DESC, po.rowid DESC LIMIT ?`, [userId, sport, limit],
      ).map((r) => ({ id: r.id, pack_id: r.pack_id, seed: r.seed, opened_at: r.opened_at, ...JSON.parse(r.result_json) }));
    },

    opening(userId, openingId) {
      const r = db.get('SELECT * FROM pack_openings WHERE id = ? AND user_id = ?', [openingId, userId]);
      return r && { id: r.id, pack_id: r.pack_id, seed: r.seed, opened_at: r.opened_at, ...JSON.parse(r.result_json) };
    },

    /** Venda rápida: tira as cópias da coleção e dá moedas. A carta continua "descoberta". */
    quickSell(userId, userCardIds) {
      if (!Array.isArray(userCardIds) || !userCardIds.length) throw new PackError(400, 'Nenhuma carta para vender');
      const ids = [...new Set(userCardIds)];
      let total = 0, sport = null;
      db.transaction(() => {
        for (const ucId of ids) {
          const uc = db.get(`SELECT uc.id, uc.card_id, uc.locked, c.overall, c.kind, c.sport,
                               CASE WHEN uc.acquired_via = 'pack' THEN (SELECT pack_id FROM pack_openings WHERE id = uc.via_ref) END AS from_pack
                             FROM user_cards uc JOIN cards c ON c.id = uc.card_id
                             WHERE uc.id = ? AND uc.user_id = ?`, [ucId, userId]);
          if (!uc) throw new PackError(404, 'Carta não encontrada na sua coleção');
          if (uc.locked) throw new PackError(409, 'Carta bloqueada (em troca ou evolução)');
          if (sport && uc.sport !== sport) throw new PackError(400, 'Venda cartas de um esporte por vez');
          sport = uc.sport;
          // como no estilo MADFUT: só a repetida vai para a venda, a última cópia fica sempre
          const left = db.get('SELECT COUNT(*) AS n FROM user_cards WHERE user_id = ? AND card_id = ?', [userId, uc.card_id]).n;
          if (left < 2) throw new PackError(409, 'Só dá para vender carta repetida: a última cópia fica na coleção');
          total += copyValue(uc, uc.from_pack);
          db.run('DELETE FROM user_cards WHERE id = ?', [ucId]);
        }
        repos.users.addCoins(userId, sport, total);
        repos.users.incrementStat(userId, sport, 'cards_sold', ids.length);
      });
      return { sold: ids.length, coins_earned: total, coins: repos.users.progress(userId, sport).coins };
    },

    /** Recompensa diária (uma vez por dia por esporte, dia em UTC). */
    daily(userId, sport) {
      const day = today();
      const last = repos.users.stats(userId, sport).daily_day ?? -1;
      if (last >= day) throw new PackError(409, 'Recompensa de hoje já recebida. Volte amanhã.');
      db.transaction(() => {
        repos.users.addCoins(userId, sport, eco().daily_coins);
        setStat(userId, sport, 'daily_day', day);
      });
      return { coins_earned: eco().daily_coins, coins: repos.users.progress(userId, sport).coins };
    },
    dailyAvailable(userId, sport) {
      return (repos.users.stats(userId, sport).daily_day ?? -1) < today();
    },

    /** Coleção: cartas possuídas (agrupadas, com cópias). */
    collection(userId, sport, { rarity = null, q = null, onlyDuplicates = false, limit = 200, offset = 0 } = {}) {
      // "só cartas com foto": a carta sem foto do usuário fica escondida (não é apagada)
      const where = ['uc.user_id = :u', 'c.sport = :s', `1 = 1${artOnlyClause(db, sport, 'c.player_id', 'c.overall')}`];
      const params = { u: userId, s: sport, limit, offset };
      if (rarity) { where.push('c.rarity_id = :r'); params.r = rarity; }
      if (q) { where.push('p.full_name LIKE :q'); params.q = `%${q}%`; }
      const having = onlyDuplicates ? 'HAVING COUNT(*) > 1' : '';
      const rows = db.all(
        `SELECT c.id AS card_id, COUNT(*) AS copies, MAX(uc.is_new) AS is_new, json_group_array(uc.id) AS user_card_ids
         FROM user_cards uc JOIN cards c ON c.id = uc.card_id JOIN players p ON p.id = c.player_id
         WHERE ${where.join(' AND ')} GROUP BY c.id ${having}
         ORDER BY c.overall DESC, p.full_name LIMIT :limit OFFSET :offset`, params,
      );
      const total = db.get(
        `SELECT COUNT(*) AS n FROM (SELECT c.id FROM user_cards uc JOIN cards c ON c.id = uc.card_id JOIN players p ON p.id = c.player_id
         WHERE ${where.join(' AND ')} GROUP BY c.id ${having})`, params,
      ).n;
      // cópias em ordem de venda: a de menor valor (de pacote grátis) fica por último na coleção, as outras
      // vêm depois e são as que "Vender repetidas" vende; dup_sell_total = o que essas rendem de verdade
      const out = rows.map((r) => ({ ...r, user_card_ids: JSON.parse(r.user_card_ids) }));
      const ids = out.flatMap((r) => (r.copies > 1 ? r.user_card_ids : []));
      const origin = new Map(ids.length ? db.all(`SELECT uc.id, CASE WHEN uc.acquired_via = 'pack' THEN po.pack_id END AS from_pack, c.overall, c.kind
        FROM user_cards uc JOIN cards c ON c.id = uc.card_id LEFT JOIN pack_openings po ON po.id = uc.via_ref
        WHERE uc.id IN (${ids.map(() => '?').join(',')})`, ids).map((x) => [x.id, x]) : []);
      for (const r of out) {
        if (r.copies < 2) continue;
        const val = (id) => { const o = origin.get(id); return o ? copyValue(o, o.from_pack) : 0; };
        r.user_card_ids.sort((a, b) => val(a) - val(b));
        r.dup_sell_total = r.user_card_ids.slice(1).reduce((n, id) => n + val(id), 0);
      }
      return { total, rows: out };
    },

    /** % por raridade: descobertas / total de cartas obtíveis atuais. */
    progressByRarity(userId, sport) {
      return db.all(
        `SELECT r.id, r.name, r.sort_order,
                (SELECT COUNT(*) FROM cards c WHERE c.rarity_id = r.id AND c.is_obtainable = 1 AND c.superseded_by IS NULL) AS total,
                (SELECT COUNT(*) FROM user_card_discoveries d JOIN cards c ON c.id = d.card_id
                  WHERE d.user_id = :u AND c.rarity_id = r.id AND c.is_obtainable = 1 AND c.superseded_by IS NULL) AS discovered
         FROM card_rarities r WHERE r.sport = :s ORDER BY r.sort_order`, { u: userId, s: sport },
      ).filter((r) => r.total > 0).map((r) => ({ ...r, percent: Math.round((r.discovered / r.total) * 1000) / 10 }));
    },

    /** Cartas que faltam (obtíveis, atuais, nunca descobertas), das melhores para as piores. */
    missing(userId, sport, { rarity = null, limit = 60, offset = 0 } = {}) {
      return db.all(
        `SELECT c.id FROM cards c WHERE c.sport = :s AND c.is_obtainable = 1 AND c.superseded_by IS NULL ${rarity ? 'AND c.rarity_id = :r' : ''}${artOnlyClause(db, sport, 'c.player_id', 'c.overall')}
           AND NOT EXISTS (SELECT 1 FROM user_card_discoveries d WHERE d.user_id = :u AND d.card_id = c.id)
         ORDER BY c.overall DESC, c.id LIMIT :limit OFFSET :offset`, { s: sport, u: userId, r: rarity, limit, offset },
      ).map((r) => r.id);
    },

    markSeen(userId, sport) { return repos.collection.markSeen(userId, sport); },

    /** Guarda um pacote de recompensa (desafio etc.) para o jogador abrir quando quiser. */
    grantPack(userId, sport, packId, source) {
      const pack = getPack(sport, packId);
      if (!pack) throw new PackError(404, `Pacote de recompensa não encontrado: ${packId}`);
      const id = newId('up');
      db.run('INSERT INTO user_packs (id, user_id, pack_id, source) VALUES (?, ?, ?, ?)', [id, userId, pack.id, String(source)]);
      return { id, pack_id: pack.id, pack_name: pack.name, source };
    },

    /** Pacotes de recompensa ainda fechados. */
    ownedPacks(userId, sport) {
      return db.all(`SELECT up.id, up.pack_id, up.source, up.granted_at FROM user_packs up JOIN pack_definitions pd ON pd.id = up.pack_id
                     WHERE up.user_id = ? AND pd.sport = ? AND up.opened_at IS NULL ORDER BY up.granted_at, up.rowid`, [userId, sport])
        .map((r) => {
          const p = getPack(sport, r.pack_id);
          return { ...r, name: p?.name ?? r.pack_id, hue: p?.hue ?? 'gold', motif: p?.motif ?? 'plain', cards: p ? cardCount(p) : 0, pick: p?.pick ?? 0 };
        });
    },

    /** Abre um pacote de recompensa (de graça, uma vez só). */
    openOwned(userId, userPackId, { seed } = {}) {
      let out;
      db.transaction(() => {
        const row = db.get(`SELECT up.*, pd.sport FROM user_packs up JOIN pack_definitions pd ON pd.id = up.pack_id
                            WHERE up.id = ? AND up.user_id = ?`, [userPackId, userId]);
        if (!row) throw new PackError(404, 'Pacote não encontrado');
        if (row.opened_at) throw new PackError(409, 'Esse pacote já foi aberto');
        db.run('UPDATE user_packs SET opened_at = ? WHERE id = ?', [nowIso(), row.id]);
        out = this.open(userId, row.sport, row.pack_id, { free: true, ...(seed ? { seed } : {}) });
      });
      return out;
    },
    startingCoins: () => eco().starting_coins,
  };
}
