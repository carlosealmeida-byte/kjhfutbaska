// Desafios (SBC, Fase 8): o jogador entrega cartas da coleção que cumprem os requisitos e recebe
// moedas e/ou um pacote (que fica em "Seus pacotes"). A entrega é atômica: valida tudo, tira as
// cópias da coleção (a carta continua "descoberta"), registra a conclusão e dá a recompensa numa
// transação só. Cartas escaladas no "Meu time" não podem ser entregues.

import { readCatalogFile } from '../db/catalog.js';
import { newId } from '../lib/ids.js';
import { PackError, getPack, rngFrom } from '../packs/engine.js';
import { artOnlyClause } from '../images/cardart.js';
import { modesCatalog } from './fatal.js';
import { rulesFor } from '../squad/service.js';

export const challengeCatalog = (sport) => modesCatalog().challenges[sport] ?? [];

let attrNames = null;
function attributeName(sport, key) {
  if (!attrNames) {
    const a = readCatalogFile('attributes.json');
    attrNames = Object.fromEntries(['football', 'basketball'].map((s) => [s,
      Object.fromEntries(Object.values(a[s].attribute_sets).flat().map((x) => [x.key, x.name]))]));
  }
  return attrNames[sport]?.[key] ?? key;
}

// Nomes das raridades/tiers (para o texto do requisito "rarity_in")
let rarNames = null;
function rarityName(id) {
  if (!rarNames) {
    rarNames = new Map();
    const walk = (x) => { if (Array.isArray(x)) x.forEach(walk); else if (x && typeof x === 'object') { if (x.id && x.name) rarNames.set(x.id, x.name); Object.values(x).forEach(walk); } };
    walk(readCatalogFile('football.rarities.json'));
    walk(readCatalogFile('basketball.tiers.json'));
  }
  return rarNames.get(id) ?? id;
}

/** Semana dos desafios semanais: começa na segunda 00:00 UTC. */
export function weekWindow(now = new Date()) {
  const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  const end = new Date(d); end.setUTCDate(end.getUTCDate() + 7);
  return { start: d.toISOString(), end: end.toISOString() };
}
export const challengeGroups = (sport) => modesCatalog().challenge_groups?.[sport] ?? [];

/** Copia os desafios do catálogo para a tabela challenges (não apaga conclusões antigas). */
export function syncChallenges(db) {
  db.transaction(() => {
    const ids = [];
    for (const sport of ['football', 'basketball']) {
      for (const c of challengeCatalog(sport)) {
        if (c.rewards.pack && !getPack(sport, c.rewards.pack)) throw new Error(`Desafio ${c.id}: pacote de recompensa inexistente (${c.rewards.pack})`);
        ids.push(c.id);
        db.run(`INSERT INTO challenges (id, sport, name, category, description, requirements_json, rewards_json, repeatable, enabled)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1)
                ON CONFLICT(id) DO UPDATE SET sport = excluded.sport, name = excluded.name, category = excluded.category,
                  description = excluded.description, requirements_json = excluded.requirements_json,
                  rewards_json = excluded.rewards_json, repeatable = excluded.repeatable, enabled = 1`,
        [c.id, sport, c.name, c.category, c.description ?? null, c.requirements, c.rewards, c.repeatable ? 1 : 0]);
      }
    }
    db.run(`UPDATE challenges SET enabled = 0 WHERE id NOT IN (${ids.map(() => '?').join(',')})`, ids);
  });
}

/**
 * Confere um conjunto de cartas contra os requisitos. Devolve uma linha por requisito
 * ({key, label, ok, current, target}) — a mesma usada na tela para mostrar o progresso.
 */
export function evaluate(sport, req, cards, { currentSeason = null, featuredTeam = null } = {}) {
  const bk = sport === 'basketball';
  const leagueKey = bk ? 'conference' : 'league_id';
  const maxSame = (k) => {
    const m = new Map();
    for (const c of cards) if (c[k] != null) m.set(c[k], (m.get(c[k]) ?? 0) + 1);
    return Math.max(0, ...m.values());
  };
  const distinct = (k) => new Set(cards.map((c) => c[k]).filter((x) => x != null)).size;
  const out = [];
  const add = (key, label, current, target, ok) => out.push({ key, label, current, target, ok });
  if (req.cards != null) add('cards', `Exatamente ${req.cards} cartas`, cards.length, req.cards, cards.length === req.cards);
  if (req.min_rating != null) {
    const r = cards.length ? rulesFor(sport).teamRating(cards) : 0;
    add('min_rating', `Overall do grupo: no mínimo ${req.min_rating}`, r, req.min_rating, r >= req.min_rating);
  }
  if (req.min_overall != null) {
    const lo = cards.length ? Math.min(...cards.map((c) => c.overall)) : 0;
    add('min_overall', `Cada carta: overall ${req.min_overall} ou mais`, lo, req.min_overall, cards.length > 0 && lo >= req.min_overall);
  }
  if (req.max_overall != null) {
    const hi = cards.length ? Math.max(...cards.map((c) => c.overall)) : 0;
    add('max_overall', `Cada carta: overall até ${req.max_overall}`, hi, req.max_overall, cards.length > 0 && hi <= req.max_overall);
  }
  if (req.same_team_min != null) {
    add('same_team_min', `Pelo menos ${req.same_team_min} ${bk ? 'da mesma franquia' : 'do mesmo clube'}`, maxSame('team_id'), req.same_team_min, maxSame('team_id') >= req.same_team_min);
  }
  if (req.same_league_min != null) {
    add('same_league_min', `Pelo menos ${req.same_league_min} da mesma ${bk ? 'conferência' : 'liga'}`, maxSame(leagueKey), req.same_league_min, maxSame(leagueKey) >= req.same_league_min);
  }
  if (req.same_nation_min != null) {
    add('same_nation_min', `Pelo menos ${req.same_nation_min} da mesma nação`, maxSame('nation_id'), req.same_nation_min, maxSame('nation_id') >= req.same_nation_min);
  }
  if (req.distinct_teams_min != null) {
    add('distinct_teams_min', `Pelo menos ${req.distinct_teams_min} ${bk ? 'franquias' : 'clubes'} diferentes`, distinct('team_id'), req.distinct_teams_min, distinct('team_id') >= req.distinct_teams_min);
  }
  if (req.distinct_nations_min != null) {
    add('distinct_nations_min', `Pelo menos ${req.distinct_nations_min} nações diferentes`, distinct('nation_id'), req.distinct_nations_min, distinct('nation_id') >= req.distinct_nations_min);
  }
  if (req.current_season_min != null) {
    const n = cards.filter((c) => currentSeason && c.season_id === currentSeason).length;
    add('current_season_min', `Pelo menos ${req.current_season_min} da temporada atual`, n, req.current_season_min, n >= req.current_season_min);
  }
  // Cartas ligadas (futebol): a carta conta se outra do grupo tem o mesmo clube, liga ou nação.
  // É a ligação da química sem depender de formação (o desafio não tem campo).
  if (req.linked_min != null) {
    const linked = cards.filter((c) => cards.some((o) => o !== c && (
      (c.team_id != null && o.team_id === c.team_id) || (c.league_id != null && o.league_id === c.league_id) || (c.nation_id != null && o.nation_id === c.nation_id)))).length;
    add('linked_min', `Pelo menos ${req.linked_min} cartas ligadas (mesmo clube, liga ou nação de outra carta do grupo)`, linked, req.linked_min, linked >= req.linked_min);
  }
  // Clube da semana: sorteado entre os clubes que têm cartas suficientes no jogo (ver featuredTeamOf).
  if (req.featured_team_min != null) {
    const n = featuredTeam ? cards.filter((c) => c.team_id === featuredTeam.id).length : 0;
    add('featured_team_min', featuredTeam ? `Pelo menos ${req.featured_team_min} ${bk ? 'da franquia' : 'do clube'} da semana: ${featuredTeam.name}`
      : `${bk ? 'Franquia' : 'Clube'} da semana indisponível (faltam cartas no jogo)`, n, req.featured_team_min, !!featuredTeam && n >= req.featured_team_min);
  }
  if (req.rarity_in) {
    const { rarities, count } = req.rarity_in;
    const n = cards.filter((c) => rarities.includes(c.rarity_id)).length;
    add('rarity_in', `Pelo menos ${count} ${count === 1 ? 'carta' : 'cartas'} ${rarities.map(rarityName).join(' ou ')}`, n, count, n >= count);
  }
  if (req.attribute_min) {
    const { key, value, count } = req.attribute_min;
    const n = cards.filter((c) => Number(c.attributes?.[key] ?? 0) >= value).length;
    add('attribute_min', `Pelo menos ${count} com ${attributeName(sport, key)} ${value}+`, n, count, n >= count);
  }
  return out;
}

export function challengeService(db, repos, packs, squads) {
  const load = squads.load;
  const currentSeason = (sport) => db.get('SELECT id FROM seasons WHERE sport = ? AND is_current = 1 LIMIT 1', [sport])?.id ?? null;
  const getChallenge = (sport, id) => {
    const c = challengeCatalog(sport).find((x) => x.id === id);
    if (!c) throw new PackError(404, 'Desafio não encontrado');
    return c;
  };
  const completions = (userId, id) => db.get('SELECT COUNT(*) AS n FROM challenge_completions WHERE user_id = ? AND challenge_id = ?', [userId, id]).n;
  // desafio semanal: vale uma vez por semana (prazo até a próxima segunda, UTC)
  const weekCompletions = (userId, id) => db.get('SELECT COUNT(*) AS n FROM challenge_completions WHERE user_id = ? AND challenge_id = ? AND completed_at >= ?',
    [userId, id, weekWindow().start]).n;
  const availableFor = (userId, c) => (c.weekly ? weekCompletions(userId, c.id) === 0 : !!c.repeatable || completions(userId, c.id) === 0);
  const groupKey = (g) => `chgroup_${g.id}`;
  /** Grupos: terminar todos os desafios do grupo dá um prêmio extra, uma vez. */
  function groupsOut(userId, sport) {
    const stats = repos.users.stats(userId, sport);
    return challengeGroups(sport).map((g) => {
      const done = g.challenges.filter((id) => completions(userId, id) > 0).length;
      return { id: g.id, name: g.name, challenges: g.challenges, done, total: g.challenges.length, rewards: rewardOut(sport, g.rewards), claimed: !!stats[groupKey(g)] };
    });
  }
  function payGroups(userId, sport) {
    const paid = [];
    for (const g of groupsOut(userId, sport)) {
      if (g.claimed || g.done < g.total) continue;
      const def = challengeGroups(sport).find((x) => x.id === g.id);
      if (def.rewards.coins) repos.users.addCoins(userId, sport, def.rewards.coins);
      const pack = def.rewards.pack ? packs.grantPack(userId, sport, def.rewards.pack, `challenge-group:${g.id}`) : null;
      repos.users.incrementStat(userId, sport, groupKey(g));
      paid.push({ id: g.id, name: g.name, rewards: g.rewards, user_pack: pack });
    }
    return paid;
  }
  const rewardOut = (sport, r) => ({ coins: r.coins ?? 0, pack: r.pack ?? null, pack_name: r.pack ? getPack(sport, r.pack)?.name ?? r.pack : null });

  /** Carrega as cartas entregues, validando dono, esporte, repetição, bloqueio e "Meu time". */
  function loadSubmitted(userId, sport, userCardIds) {
    if (!Array.isArray(userCardIds)) throw new PackError(400, 'Envie a lista de cartas');
    const ids = userCardIds.map(String);
    if (new Set(ids).size !== ids.length) throw new PackError(400, 'A mesma carta aparece duas vezes');
    const sq = squads.activeSquad(userId, sport);
    const inSquad = new Set(sq ? [...JSON.parse(sq.slots_json), ...JSON.parse(sq.bench_json)].filter(Boolean) : []);
    const players = new Set();
    return ids.map((u) => {
      const r = db.get('SELECT id, card_id, locked FROM user_cards WHERE id = ? AND user_id = ?', [u, userId]);
      const c = r && load(r.card_id);
      if (!c || c.sport !== sport) throw new PackError(404, 'Carta não encontrada na sua coleção');
      if (r.locked) throw new PackError(409, `${c.player_name}: carta bloqueada (em troca ou evolução)`);
      if (inSquad.has(u)) throw new PackError(409, `${c.player_name} está escalado no Meu time. Tire do time antes de entregar.`);
      if (players.has(c.player_id)) throw new PackError(400, `${c.player_name} aparece duas vezes`);
      players.add(c.player_id);
      return { ...c, user_card_id: u };
    });
  }

  /**
   * Clube (ou franquia) da semana de um desafio: sorteio fixo pela semana e pelo desafio, só entre
   * clubes com pelo menos o dobro de cartas pedidas disponíveis nos pacotes (respeita a regra
   * "só com sua arte"). Sem clube assim, o desafio fica indisponível — nada de clube que não sai.
   */
  function featuredTeamOf(sport, c) {
    const need = c.requirements?.featured_team_min;
    if (need == null) return null;
    const rows = db.all(`SELECT t.id, t.name, COUNT(DISTINCT c.id) AS n FROM cards c JOIN teams t ON t.id = c.team_id
                         WHERE c.sport = ? AND t.is_national = 0 ${artOnlyClause(db, sport, 'c.player_id', 'c.overall')}
                         GROUP BY t.id HAVING n >= ? ORDER BY t.id`, [sport, need * 2]);
    if (!rows.length) return null;
    const t = rows[Math.floor(rngFrom(`${weekWindow().start}:${sport}:${c.id}`)() * rows.length)];
    return { id: t.id, name: t.name };
  }
  const evalOpts = (sport, c) => ({ currentSeason: currentSeason(sport), featuredTeam: featuredTeamOf(sport, c) });

  return {
    list(userId, sport) {
      rulesFor(sport);
      const week = weekWindow();
      const groupOf = new Map(challengeGroups(sport).flatMap((g) => g.challenges.map((id) => [id, g.name])));
      return challengeCatalog(sport).map((c) => {
        const done = completions(userId, c.id);
        const featured = featuredTeamOf(sport, c);
        const blocked = c.requirements?.featured_team_min != null && !featured;
        return { id: c.id, name: c.name, category: c.category, description: c.description, repeatable: !!c.repeatable, weekly: !!c.weekly,
          expires_at: c.weekly ? week.end : null, group: groupOf.get(c.id) ?? null,
          requirements: c.requirements, checks: evaluate(sport, c.requirements, [], { featuredTeam: featured }).map(({ key, label, target }) => ({ key, label, target })),
          rewards: rewardOut(sport, c.rewards), completed: done, available: !blocked && availableFor(userId, c),
          unavailable: blocked ? 'Ainda não há clube com cartas suficientes no jogo para este desafio.' : null };
      });
    },

    groups(userId, sport) {
      rulesFor(sport);
      return groupsOut(userId, sport);
    },

    /** Confere sem entregar (para a tela mostrar o que falta). */
    check(userId, sport, challengeId, userCardIds) {
      const c = getChallenge(sport, challengeId);
      const cards = loadSubmitted(userId, sport, userCardIds);
      const checks = evaluate(sport, c.requirements, cards, evalOpts(sport, c));
      return { ok: checks.every((x) => x.ok), checks };
    },

    /** Entrega: valida, tira as cartas, registra e paga — tudo ou nada. */
    submit(userId, sport, challengeId, userCardIds) {
      const c = getChallenge(sport, challengeId);
      let out;
      db.transaction(() => {
        if (!availableFor(userId, c)) throw new PackError(409, c.weekly ? 'Esse desafio semanal já foi feito esta semana. Volta na segunda.' : 'Esse desafio já foi concluído');
        const cards = loadSubmitted(userId, sport, userCardIds);
        const checks = evaluate(sport, c.requirements, cards, evalOpts(sport, c));
        const missing = checks.filter((x) => !x.ok);
        if (missing.length) throw new PackError(400, `Requisitos não cumpridos: ${missing.map((x) => x.label).join('; ')}`);
        for (const card of cards) {
          if (!db.run('DELETE FROM user_cards WHERE id = ? AND user_id = ? AND locked = 0', [card.user_card_id, userId]).changes) {
            throw new PackError(409, 'Uma das cartas mudou enquanto você entregava. Tente de novo.');
          }
        }
        const completionId = newId('cc');
        db.run('INSERT INTO challenge_completions (id, user_id, challenge_id, submitted_json) VALUES (?, ?, ?, ?)',
          [completionId, userId, c.id, cards.map((x) => ({ user_card_id: x.user_card_id, card_id: x.id }))]);
        if (c.rewards.coins) repos.users.addCoins(userId, sport, c.rewards.coins);
        const pack = c.rewards.pack ? packs.grantPack(userId, sport, c.rewards.pack, `challenge:${c.id}`) : null;
        repos.users.incrementStat(userId, sport, 'challenges_completed');
        out = { completion_id: completionId, challenge_id: c.id, cards_used: cards.length, rewards: rewardOut(sport, c.rewards), user_pack: pack,
          groups_completed: payGroups(userId, sport) };
      });
      return { ...out, coins: repos.users.progress(userId, sport).coins };
    },
  };
}
