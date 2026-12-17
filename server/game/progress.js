// Progressão (Fase 10): XP e nível por esporte, missões diárias/semanais, conquistas,
// coleções de time (descobrir todos os jogadores de um clube/franquia), estatísticas e
// histórico de partidas.
//
// O XP não tem uma lista própria de "eventos": ele escuta as estatísticas que o jogo já soma
// em user_statistics (pacotes abertos, vitórias, trocas...). Cada estatística vale um tanto
// de XP (server/catalog/progression.json), com teto diário. Missões contam as mesmas
// estatísticas, mas só as que acontecem dentro do período (dia/semana, no horário do
// computador que hospeda). Recompensas de missões, conquistas e coleções são resgatadas
// pelo jogador; o prêmio de subir de nível é pago na hora.

import { readCatalogFile } from '../db/catalog.js';
import { nowIso } from '../lib/ids.js';
import { PackError, getPack, rngFrom } from '../packs/engine.js';
import { modesCatalog } from './fatal.js';
import { artOnlyClause } from '../images/cardart.js';

const SPORTS = ['football', 'basketball'];
let cache = null;
export const progressionCatalog = () => (cache ??= readCatalogFile('progression.json'));

// ------------------------------------------------------------------ nível
/** Curva: do nível L para L+1 são first_step + step_growth × (L−1) XP. */
/** Nome do título de perfil (ou null). */
export const titleName = (id) => (id ? progressionCatalog().titles?.list?.find((t) => t.id === id)?.name ?? null : null);

export function levelCurve(cfg = progressionCatalog().levels) {
  const need = (L) => cfg.first_step + cfg.step_growth * (L - 1);
  return {
    need,
    levelOf(xp) {
      let L = 1, acc = 0;
      while (L < cfg.max && xp >= acc + need(L)) { acc += need(L); L++; }
      return { level: L, into: xp - acc, next: L < cfg.max ? need(L) : null };
    },
  };
}

// ------------------------------------------------------------------ períodos (hora local)
const pad = (n) => String(n).padStart(2, '0');
export const dayKey = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
/** Semana ISO (segunda a domingo), ex.: 2026-W50. */
export function weekKey(d) {
  const t = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  t.setDate(t.getDate() - ((t.getDay() + 6) % 7) + 3); // quinta-feira desta semana
  const y = t.getFullYear();
  const firstThu = new Date(y, 0, 4);
  firstThu.setDate(firstThu.getDate() - ((firstThu.getDay() + 6) % 7) + 3);
  return `${y}-W${pad(1 + Math.round((t - firstThu) / (7 * 86400e3)))}`;
}
const periodKey = (period, d) => (period === 'daily' ? dayKey(d) : weekKey(d));
function resetsAt(period, d) {
  if (period === 'daily') return new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + 7 - ((d.getDay() + 6) % 7));
}

/** As missões do período: as mesmas para todos, sorteadas pela data. */
export function activeMissions(sport, period, key) {
  const cfg = progressionCatalog().missions;
  const pool = cfg[period].filter((m) => !m.sports || m.sports.includes(sport));
  const rng = rngFrom(`missoes:${sport}:${key}`);
  for (let i = pool.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [pool[i], pool[j]] = [pool[j], pool[i]]; }
  return pool.slice(0, cfg[`${period}_count`]);
}

/** Missões que podem entrar no lugar de uma trocada: as do período fora da lista, em ordem sorteada pela data. */
export function swapPool(sport, period, key) {
  const cfg = progressionCatalog().missions;
  const active = new Set(activeMissions(sport, period, key).map((m) => m.id));
  const pool = cfg[period].filter((m) => (!m.sports || m.sports.includes(sport)) && !active.has(m.id));
  const rng = rngFrom(`missoes-troca:${sport}:${key}`);
  for (let i = pool.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [pool[i], pool[j]] = [pool[j], pool[i]]; }
  return pool;
}

/** Copia missões e conquistas do catálogo para as tabelas (as conclusões antigas ficam). */
export function syncProgression(db) {
  const cat = progressionCatalog();
  for (const sport of SPORTS) {
    if (!getPack(sport, cat.levels.packs[sport])) throw new Error(`progression.json: pacote de nível inexistente (${cat.levels.packs[sport]})`);
  }
  db.transaction(() => {
    const ids = [];
    for (const sport of SPORTS) {
      for (const period of ['daily', 'weekly']) {
        for (const m of cat.missions[period]) {
          if (m.sports && !m.sports.includes(sport)) continue;
          const id = `${sport}:${m.id}`;
          ids.push(id);
          db.run(`INSERT INTO missions (id, sport, period, name, objective_json, rewards_json, enabled) VALUES (?, ?, ?, ?, ?, ?, 1)
                  ON CONFLICT(id) DO UPDATE SET period = excluded.period, name = excluded.name, objective_json = excluded.objective_json,
                    rewards_json = excluded.rewards_json, enabled = 1`,
          [id, sport, period, m.name, { stats: m.stats, count: m.count }, m.rewards]);
        }
      }
      for (const a of cat.achievements) {
        db.run(`INSERT INTO achievements (id, sport, name, description, criteria_json, rewards_json) VALUES (?, ?, ?, ?, ?, ?)
                ON CONFLICT(id) DO UPDATE SET name = excluded.name, description = excluded.description,
                  criteria_json = excluded.criteria_json, rewards_json = excluded.rewards_json`,
        [`${sport}:${a.id}`, sport, a.name, a.description, a.criteria, a.rewards]);
      }
    }
    db.run(`UPDATE missions SET enabled = 0 WHERE id NOT IN (${ids.map(() => '?').join(',')})`, ids);
  });
}

// ------------------------------------------------------------------ serviço
export function progressService(db, repos, packs, { clock = () => new Date() } = {}) {
  const cat = progressionCatalog();
  const curve = levelCurve(cat.levels);
  const mustSport = (sport) => { if (!SPORTS.includes(sport)) throw new PackError(404, 'Esporte desconhecido'); };
  const setStat = (u, s, k, v) => db.run(`INSERT INTO user_statistics (user_id, sport, key, value) VALUES (?, ?, ?, ?)
                                           ON CONFLICT(user_id, sport, key) DO UPDATE SET value = excluded.value`, [u, s, k, v]);
  const dayNum = () => Number(dayKey(svc.clock()).replace(/-/g, ''));

  /** Soma XP e paga cada nível novo (moedas; a cada `pack_every` níveis, um pacote em "Seus pacotes"). */
  function addXp(userId, sport, amount) {
    const p = repos.users.progress(userId, sport);
    if (!p || amount <= 0) return [];
    const before = curve.levelOf(p.xp).level;
    const xp = p.xp + amount;
    const after = curve.levelOf(xp).level;
    db.run('UPDATE user_progress SET xp = ?, level = ?, updated_at = ? WHERE user_id = ? AND sport = ?', [xp, after, nowIso(), userId, sport]);
    const ups = [];
    for (let L = before + 1; L <= after; L++) {
      const coins = cat.levels.coins_base + cat.levels.coins_per_level * L;
      repos.users.addCoins(userId, sport, coins);
      const pack = L % cat.levels.pack_every === 0 ? packs.grantPack(userId, sport, cat.levels.packs[sport], `level:${L}`) : null;
      ups.push({ level: L, coins, pack });
    }
    return ups;
  }

  /** Quantas trocas o período permite (diária: swaps_per_day; semanal: swaps_per_week). */
  const swapsAllowed = (period) => (period === 'daily' ? cat.missions.swaps_per_day ?? 1 : cat.missions.swaps_per_week ?? 1);

  /** Lista do período para este jogador: a sorteada pela data, com a troca dele aplicada. */
  function listFor(userId, sport, period, key) {
    const base = activeMissions(sport, period, key);
    const sw = db.get('SELECT old_id, new_id FROM user_mission_swaps WHERE user_id = ? AND sport = ? AND period_key = ?', [userId, sport, key]);
    if (!sw) return base;
    const repl = cat.missions[period].find((m) => m.id === sw.new_id);
    return repl ? base.map((m) => (m.id === sw.old_id ? { ...repl, swapped: true } : m)) : base;
  }

  function bumpMissions(userId, sport, stat, by) {
    const now = svc.clock();
    for (const period of ['daily', 'weekly']) {
      const key = periodKey(period, now);
      for (const m of listFor(userId, sport, period, key)) {
        if (!m.stats.includes(stat)) continue;
        const id = `${sport}:${m.id}`;
        const row = db.get('SELECT progress, completed_at FROM user_missions WHERE user_id = ? AND mission_id = ? AND period_key = ?', [userId, id, key]);
        if (row?.completed_at) continue;
        const progress = Math.min(m.count, (row?.progress ?? 0) + by);
        db.run(`INSERT INTO user_missions (user_id, mission_id, period_key, progress, completed_at) VALUES (?, ?, ?, ?, ?)
                ON CONFLICT(user_id, mission_id, period_key) DO UPDATE SET progress = excluded.progress, completed_at = excluded.completed_at`,
        [userId, id, key, progress, progress >= m.count ? nowIso() : null]);
      }
    }
  }

  // Cada estatística somada em qualquer parte do jogo passa por aqui.
  repos.users.onStat((userId, sport, stat, by) => {
    if (!SPORTS.includes(sport) || !(by > 0)) return;
    const per = cat.xp_events[stat];
    if (per) {
      const s = repos.users.stats(userId, sport);
      const today = dayNum();
      const used = s.xp_day === today ? (s.xp_today ?? 0) : 0;
      const gain = Math.max(0, Math.min(per * by, cat.daily_xp_cap - used));
      if (gain) {
        setStat(userId, sport, 'xp_day', today);
        setStat(userId, sport, 'xp_today', used + gain);
        addXp(userId, sport, gain);
      }
    }
    bumpMissions(userId, sport, stat, by);
  });

  // ---------------------------------------------------------------- valores para conquistas
  const statSum = (stats, keys) => keys.reduce((a, k) => a + (stats[k] ?? 0), 0);
  const discovered = (userId, sport) => db.get(
    'SELECT COUNT(*) AS n FROM user_card_discoveries d JOIN cards c ON c.id = d.card_id WHERE d.user_id = ? AND c.sport = ?', [userId, sport]).n;
  const setsDone = (userId, sport) => db.get('SELECT COUNT(*) AS n FROM user_collection_sets WHERE user_id = ? AND sport = ?', [userId, sport]).n;
  function achievementState(userId, sport, a, ctx) {
    const c = a.criteria;
    const target = c.count ?? c.discovered ?? c.level ?? c.sets;
    const value = c.stats ? statSum(ctx.stats, c.stats) : c.discovered != null ? ctx.discovered() : c.level != null ? ctx.level : ctx.sets();
    return { target, value: Math.min(value, target) };
  }
  const lazyCtx = (userId, sport) => {
    let d, s;
    return { stats: repos.users.stats(userId, sport), level: repos.users.progress(userId, sport).level,
      discovered: () => (d ??= discovered(userId, sport)), sets: () => (s ??= setsDone(userId, sport)) };
  };

  // ---------------------------------------------------------------- coleções de time
  // Coleções por nação e por liga (Etapa 6): a mesma regra, agrupando pela nacionalidade ou pela
  // liga da carta. O id na API leva o tipo na frente ("nation:…", "league:…"); time continua sem prefixo.
  const THEME = {
    nation: { col: 'c.nation_id', join: 'JOIN nations t ON t.id = c.nation_id', extra: '' },
    league: { col: 'c.league_id', join: 'JOIN leagues t ON t.id = c.league_id', extra: 'AND t.sport = c.sport' },
    // raridade: um jogador de cada que já teve carta daquela raridade (Ouro, Esmeralda…)
    rarity: { col: 'c.rarity_id', join: 'JOIN card_rarities t ON t.id = c.rarity_id', extra: 'AND t.sport = c.sport' },
  };
  const parseSetId = (id) => {
    const m = /^(nation|league|rarity):(.+)$/.exec(String(id));
    return m ? { kind: m[1], ref: m[2] } : { kind: 'team', ref: String(id) };
  };
  // "Só cartas com foto" ativo: os pacotes só soltam jogadores com foto, então as coleções contam só esses
  // (senão pediriam jogadores impossíveis de tirar). Por jogador, não por versão: qualquer carta dele vale.
  const artPlayers = (sport) => (artOnlyClause(db, sport) ? ` AND c.player_id IN (SELECT player_id FROM card_art WHERE sport = '${sport === 'basketball' ? 'basketball' : 'football'}')` : '');
  function themeRows(userId, sport, kind, refId = null) {
    const k = THEME[kind];
    return db.all(`SELECT ${k.col} AS ref_id, t.name,
                          COUNT(DISTINCT c.player_id) AS total,
                          COUNT(DISTINCT CASE WHEN d.card_id IS NOT NULL THEN c.player_id END) AS got
                   FROM cards c ${k.join} ${k.extra}
                   LEFT JOIN user_card_discoveries d ON d.card_id = c.id AND d.user_id = ?
                   WHERE c.sport = ? ${refId ? `AND ${k.col} = ?` : ''}${artPlayers(sport)}
                   GROUP BY ${k.col} HAVING total >= ?`,
    refId ? [userId, sport, refId, cat.sets.min_players] : [userId, sport, cat.sets.min_players])
      .map((r) => ({ ...r, team_id: `${kind}:${r.ref_id}`, short_name: null, is_national: 0 }));
  }
  const claimedThemes = (userId, sport, kind) => new Map(db.all('SELECT ref_id, claimed_at, coins FROM user_theme_sets WHERE user_id = ? AND sport = ? AND kind = ?', [userId, sport, kind])
    .map((r) => [`${kind}:${r.ref_id}`, r]));
  const rowsOf = (userId, sport, kind, id = null) => (kind === 'team' ? setRows(userId, sport, id) : themeRows(userId, sport, kind, id));
  const claimedOf = (userId, sport, kind) => (kind === 'team' ? claimedSets(userId, sport) : claimedThemes(userId, sport, kind));

  function setRows(userId, sport, teamId = null) {
    return db.all(`SELECT c.team_id, t.name, t.short_name, t.is_national, t.league_id,
                          COUNT(DISTINCT c.player_id) AS total,
                          COUNT(DISTINCT CASE WHEN d.card_id IS NOT NULL THEN c.player_id END) AS got
                   FROM cards c JOIN teams t ON t.id = c.team_id
                   LEFT JOIN user_card_discoveries d ON d.card_id = c.id AND d.user_id = ?
                   WHERE c.sport = ? ${teamId ? 'AND c.team_id = ?' : ''}${artPlayers(sport)}
                   GROUP BY c.team_id HAVING total >= ?`,
    teamId ? [userId, sport, teamId, cat.sets.min_players] : [userId, sport, cat.sets.min_players]);
  }
  const claimedSets = (userId, sport) => new Map(db.all('SELECT team_id, claimed_at, coins FROM user_collection_sets WHERE user_id = ? AND sport = ?', [userId, sport]).map((r) => [r.team_id, r]));
  /** Etapas pagas de cada coleção do jogador: set_id → Map(pct → moedas). */
  const stagesPaid = (userId, sport) => {
    const out = new Map();
    for (const x of db.all('SELECT set_id, pct, coins FROM user_set_stages WHERE user_id = ? AND sport = ?', [userId, sport])) {
      if (!out.has(x.set_id)) out.set(x.set_id, new Map());
      out.get(x.set_id).set(x.pct, x.coins);
    }
    return out;
  };
  /** Etapas de uma coleção (vazio nas pequenas): quantos jogadores pede, quanto paga e o estado. */
  const stagesOf = (r, paid, claimed) => {
    const st = cat.sets.stages;
    if (!st || r.total < st.min_players) return [];
    const reward = r.total * cat.sets.coins_per_player;
    let prev = 0;
    return st.percent.map((pct) => {
      const coins = Math.floor((reward * pct) / 100) - Math.floor((reward * prev) / 100);
      prev = pct;
      const need = Math.ceil((r.total * pct) / 100);
      const done = paid?.has(pct);
      return { pct, need, coins: done ? paid.get(pct) : coins, status: done ? 'claimed' : claimed ? 'skipped' : r.got >= need ? 'claimable' : 'open' };
    });
  };
  const setOut = (r, claimed, paid) => {
    const stages = stagesOf(r, paid, claimed);
    const reward = r.total * cat.sets.coins_per_player;
    const paidSum = stages.filter((x) => x.status === 'claimed').reduce((t, x) => t + x.coins, 0);
    const stageReady = stages.some((x) => x.status === 'claimable');
    return { team_id: r.team_id, name: r.name, short_name: r.short_name, national: !!r.is_national, total: r.total, got: r.got,
      reward, paid: paidSum, stages, claimed_at: claimed?.claimed_at ?? null,
      status: claimed ? 'claimed' : r.got >= r.total || stageReady ? 'claimable' : 'open',
      complete: r.got >= r.total };
  };

  const svc = {
    clock,
    catalog: () => cat,

    /** Títulos de perfil (Etapa 6): liberados pelo nível de cada esporte; um escolhido por vez. */
    titles(userId) {
      const lv = Object.fromEntries(['football', 'basketball'].map((sp) => [sp, repos.users.progress(userId, sp).level]));
      const cur = repos.users.get(userId)?.avatar?.title ?? null;
      return { current: cur, titles: (cat.titles?.list ?? []).map((t) => ({ ...t, unlocked: lv[t.sport] >= t.level, selected: t.id === cur })) };
    },
    setTitle(userId, titleId) {
      if (titleId == null || titleId === '') { repos.users.setAvatar(userId, { title: null }); return svc.titles(userId); }
      const t = svc.titles(userId).titles.find((x) => x.id === titleId);
      if (!t) throw new PackError(404, 'Título não encontrado');
      if (!t.unlocked) throw new PackError(409, `Chegue ao nível ${t.level} no ${t.sport === 'basketball' ? 'basquete' : 'futebol'} para usar esse título`);
      repos.users.setAvatar(userId, { title: t.id });
      return svc.titles(userId);
    },

    /** Nível, missões, conquistas e estatísticas de um esporte. */
    overview(userId, sport) {
      mustSport(sport);
      const p = repos.users.progress(userId, sport);
      const lv = curve.levelOf(p.xp);
      const s = repos.users.stats(userId, sport);
      const today = dayNum();
      return {
        level: lv.level, xp: p.xp, into: lv.into, next: lv.next, max_level: cat.levels.max,
        next_reward: lv.level < cat.levels.max ? { coins: cat.levels.coins_base + cat.levels.coins_per_level * (lv.level + 1), pack: (lv.level + 1) % cat.levels.pack_every === 0 ? getPack(sport, cat.levels.packs[sport]).name : null } : null,
        xp_today: s.xp_day === today ? (s.xp_today ?? 0) : 0, xp_cap: cat.daily_xp_cap,
        xp_table: cat.xp_events,
        missions: svc.missions(userId, sport),
        achievements: svc.achievements(userId, sport),
        stats: svc.stats(userId, sport),
      };
    },

    missions(userId, sport) {
      mustSport(sport);
      const now = svc.clock();
      return Object.fromEntries(['daily', 'weekly'].map((period) => {
        const key = periodKey(period, now);
        const swapped = !!db.get('SELECT 1 FROM user_mission_swaps WHERE user_id = ? AND sport = ? AND period_key = ?', [userId, sport, key]);
        return [period, { key, resets_at: resetsAt(period, now).toISOString(), can_swap: !swapped && swapsAllowed(period) > 0,
          list: listFor(userId, sport, period, key).map((m) => {
          const row = db.get('SELECT * FROM user_missions WHERE user_id = ? AND mission_id = ? AND period_key = ?', [userId, `${sport}:${m.id}`, key]);
          return { id: m.id, name: m.name, count: m.count, progress: row?.progress ?? 0, rewards: m.rewards, swapped: !!m.swapped,
            status: row?.claimed_at ? 'claimed' : row?.completed_at ? 'claimable' : 'open' };
        }) }];
      }));
    },

    claimMission(userId, sport, missionId) {
      mustSport(sport);
      let out;
      db.transaction(() => {
        const now = svc.clock();
        const found = ['daily', 'weekly'].map((period) => ({ period, key: periodKey(period, now), m: listFor(userId, sport, period, periodKey(period, now)).find((x) => x.id === missionId) })).find((x) => x.m);
        if (!found) throw new PackError(404, 'Missão não encontrada neste período');
        const id = `${sport}:${missionId}`;
        const row = db.get('SELECT * FROM user_missions WHERE user_id = ? AND mission_id = ? AND period_key = ?', [userId, id, found.key]);
        if (!row?.completed_at) throw new PackError(409, 'Missão ainda não concluída');
        if (row.claimed_at || db.run('UPDATE user_missions SET claimed_at = ? WHERE user_id = ? AND mission_id = ? AND period_key = ? AND claimed_at IS NULL',
          [nowIso(), userId, id, found.key]).changes !== 1) throw new PackError(409, 'Recompensa já resgatada');
        const r = found.m.rewards;
        if (r.coins) repos.users.addCoins(userId, sport, r.coins);
        const level_ups = addXp(userId, sport, r.xp ?? 0);
        out = { mission: missionId, rewards: r, level_ups };
      });
      return { ...out, progress: repos.users.progress(userId, sport) };
    },

    /**
     * Troca uma missão do dia (uma vez por dia) ou da semana (uma vez por semana) por outra do catálogo. Não vale para
     * missão já concluída; o progresso da nova começa do zero.
     */
    swapMission(userId, sport, missionId) {
      mustSport(sport);
      let out;
      db.transaction(() => {
        const now = svc.clock();
        const period = ['daily', 'weekly'].find((p) => listFor(userId, sport, p, periodKey(p, now)).some((m) => m.id === missionId));
        if (!period) throw new PackError(404, 'Essa missão não está entre as de hoje nem as da semana');
        const when = period === 'daily' ? 'hoje' : 'nesta semana';
        if (swapsAllowed(period) < 1) throw new PackError(409, 'Troca de missões desligada');
        const key = periodKey(period, now);
        const list = listFor(userId, sport, period, key);
        if (db.get('SELECT 1 FROM user_mission_swaps WHERE user_id = ? AND sport = ? AND period_key = ?', [userId, sport, key])) {
          throw new PackError(409, `Você já trocou uma missão ${when}`);
        }
        const row = db.get('SELECT completed_at FROM user_missions WHERE user_id = ? AND mission_id = ? AND period_key = ?', [userId, `${sport}:${missionId}`, key]);
        if (row?.completed_at) throw new PackError(409, 'Missão já concluída não pode ser trocada');
        const ids = new Set(list.map((m) => m.id));
        const next = swapPool(sport, period, key).find((m) => !ids.has(m.id));
        if (!next) throw new PackError(409, `Não há outra missão para trocar ${when}`);
        db.run('INSERT INTO user_mission_swaps (user_id, sport, period_key, old_id, new_id) VALUES (?, ?, ?, ?, ?)', [userId, sport, key, missionId, next.id]);
        out = { period, from: missionId, to: { id: next.id, name: next.name } };
      });
      return { ...out, missions: svc.missions(userId, sport) };
    },

    achievements(userId, sport) {
      mustSport(sport);
      const ctx = lazyCtx(userId, sport);
      const got = new Map(db.all('SELECT achievement_id, unlocked_at FROM user_achievements WHERE user_id = ? AND achievement_id LIKE ?', [userId, `${sport}:%`]).map((r) => [r.achievement_id, r.unlocked_at]));
      return cat.achievements.map((a) => {
        const st = achievementState(userId, sport, a, ctx);
        const unlocked = got.get(`${sport}:${a.id}`) ?? null;
        return { id: a.id, group: a.group, name: a.name, description: a.description, ...st,
          rewards: { coins: a.rewards.coins ?? 0, pack: a.rewards.pack ? getPack(sport, cat.levels.packs[sport]).name : null },
          unlocked_at: unlocked, status: unlocked ? 'claimed' : st.value >= st.target ? 'claimable' : 'open' };
      });
    },

    claimAchievement(userId, sport, achievementId) {
      mustSport(sport);
      const a = cat.achievements.find((x) => x.id === achievementId);
      if (!a) throw new PackError(404, 'Conquista não encontrada');
      let out;
      db.transaction(() => {
        const st = achievementState(userId, sport, a, lazyCtx(userId, sport));
        if (st.value < st.target) throw new PackError(409, 'Conquista ainda não alcançada');
        if (db.run('INSERT OR IGNORE INTO user_achievements (user_id, achievement_id) VALUES (?, ?)', [userId, `${sport}:${a.id}`]).changes !== 1) {
          throw new PackError(409, 'Conquista já resgatada');
        }
        if (a.rewards.coins) repos.users.addCoins(userId, sport, a.rewards.coins);
        const pack = a.rewards.pack ? packs.grantPack(userId, sport, cat.levels.packs[sport], `achievement:${a.id}`) : null;
        out = { achievement: a.id, coins: a.rewards.coins ?? 0, pack };
      });
      return { ...out, progress: repos.users.progress(userId, sport) };
    },

    /** Coleções de time. `q` filtra pelo nome; por padrão, as mais adiantadas primeiro. */
    sets(userId, sport, { q = '', limit = 60, kind = 'team' } = {}) {
      mustSport(sport);
      if (!['team', 'nation', 'league', 'rarity'].includes(kind)) throw new PackError(400, 'Tipo de coleção inválido: team, nation, league ou rarity');
      const claimed = claimedOf(userId, sport, kind);
      const paid = stagesPaid(userId, sport);
      const all = rowsOf(userId, sport, kind).map((r) => setOut(r, claimed.get(r.team_id), paid.get(r.team_id)));
      const needle = String(q).trim().toLowerCase();
      const order = { claimable: 0, open: 1, claimed: 2 };
      const list = all.filter((x) => !needle || x.name.toLowerCase().includes(needle))
        .sort((a, b) => order[a.status] - order[b.status] || b.got / b.total - a.got / a.total || a.name.localeCompare(b.name));
      return { kind, total: all.length, completed: all.filter((x) => x.status === 'claimed').length,
        claimable: all.filter((x) => x.status === 'claimable').length, sets: list.slice(0, Math.min(300, Math.max(1, Number(limit) || 60))) };
    },

    /** Jogadores de uma coleção de time, com o que falta. */
    setDetail(userId, sport, teamId) {
      mustSport(sport);
      const { kind, ref } = parseSetId(teamId);
      const r = rowsOf(userId, sport, kind, ref)[0];
      if (!r) throw new PackError(404, 'Coleção não encontrada');
      const col = kind === 'team' ? 'c.team_id' : THEME[kind].col;
      const players = db.all(`SELECT p.id AS player_id, p.display_name AS name, MAX(c.overall) AS overall,
                                     MAX(CASE WHEN d.card_id IS NOT NULL THEN 1 ELSE 0 END) AS got
                              FROM cards c JOIN players p ON p.id = c.player_id
                              LEFT JOIN user_card_discoveries d ON d.card_id = c.id AND d.user_id = ?
                              WHERE c.sport = ? AND ${col} = ?${artPlayers(sport)} GROUP BY p.id ORDER BY got, overall DESC, name`, [userId, sport, ref])
        .map((x) => ({ ...x, got: !!x.got }));
      // Álbum (Fase 6): a carta de cada vaga. Descoberto: a melhor versão que você descobriu nesta coleção.
      // Faltando: a melhor que ainda sai em pacote (respeitando "só cartas com foto"); senão, qualquer uma dele aqui.
      const firstBy = (rows) => { const m = new Map(); for (const x of rows) if (!m.has(x.player_id)) m.set(x.player_id, x.id); return m; };
      const mine = firstBy(db.all(`SELECT c.player_id, c.id FROM cards c JOIN user_card_discoveries d ON d.card_id = c.id AND d.user_id = ?
                                  WHERE c.sport = ? AND ${col} = ? ORDER BY c.overall DESC, c.id`, [userId, sport, ref]));
      const open = firstBy(db.all(`SELECT c.player_id, c.id FROM cards c WHERE c.sport = ? AND ${col} = ? AND c.is_obtainable = 1 AND c.superseded_by IS NULL
                                  ${artOnlyClause(db, sport, 'c.player_id', 'c.overall')} ORDER BY c.overall DESC, c.id`, [sport, ref]));
      const any = firstBy(db.all(`SELECT c.player_id, c.id FROM cards c WHERE c.sport = ? AND ${col} = ? ORDER BY c.overall DESC, c.id`, [sport, ref]));
      for (const p of players) p.card_id = (p.got ? mine.get(p.player_id) : open.get(p.player_id)) ?? any.get(p.player_id) ?? null;
      return { ...setOut(r, claimedOf(userId, sport, kind).get(r.team_id), stagesPaid(userId, sport).get(r.team_id)), kind, players };
    },

    claimSet(userId, sport, teamId) {
      mustSport(sport);
      let out;
      db.transaction(() => {
        const { kind, ref } = parseSetId(teamId);
        const r = rowsOf(userId, sport, kind, ref)[0];
        if (!r) throw new PackError(404, 'Coleção não encontrada');
        const o = setOut(r, claimedOf(userId, sport, kind).get(r.team_id), stagesPaid(userId, sport).get(r.team_id));
        if (o.status === 'claimed') throw new PackError(409, 'Coleção já resgatada');
        if (r.got < r.total) {
          // coleção grande ainda incompleta: paga a próxima etapa alcançada
          const st = o.stages.find((x) => x.status === 'claimable');
          if (!st) throw new PackError(409, `Faltam ${r.total - r.got} jogador(es) para completar`);
          db.run('INSERT INTO user_set_stages (user_id, sport, set_id, pct, coins) VALUES (?, ?, ?, ?, ?)', [userId, sport, r.team_id, st.pct, st.coins]);
          repos.users.addCoins(userId, sport, st.coins);
          out = { team_id: teamId, name: r.name, coins: st.coins, stage: st.pct };
          return;
        }
        const coins = o.reward - o.paid;
        const ins = kind === 'team'
          ? db.run('INSERT OR IGNORE INTO user_collection_sets (user_id, sport, team_id, players, coins) VALUES (?, ?, ?, ?, ?)', [userId, sport, ref, r.total, coins])
          : db.run('INSERT OR IGNORE INTO user_theme_sets (user_id, sport, kind, ref_id, players, coins) VALUES (?, ?, ?, ?, ?, ?)', [userId, sport, kind, ref, r.total, coins]);
        if (ins.changes !== 1) throw new PackError(409, 'Coleção já resgatada');
        repos.users.addCoins(userId, sport, coins);
        out = { team_id: teamId, name: r.name, coins };
      });
      return { ...out, progress: repos.users.progress(userId, sport) };
    },

    /** Estatísticas com nome (as contadas pelo jogo) e números da coleção. */
    stats(userId, sport) {
      mustSport(sport);
      const s = repos.users.stats(userId, sport);
      const totalCards = db.get('SELECT COUNT(*) AS n FROM cards WHERE sport = ?', [sport]).n;
      const copies = db.get('SELECT COUNT(*) AS n FROM user_cards uc JOIN cards c ON c.id = uc.card_id WHERE uc.user_id = ? AND c.sport = ?', [userId, sport]).n;
      return {
        counters: Object.entries(cat.stat_names).map(([key, name]) => ({ key, name, value: s[key] ?? 0 })),
        collection: { discovered: discovered(userId, sport), total_cards: totalCards, copies, sets_completed: setsDone(userId, sport) },
      };
    },

    /** Histórico de partidas (Draft, amistosos, Fatal, salas), do mais novo para o mais velho. */
    history(userId, sport, { limit = 30 } = {}) {
      mustSport(sport);
      const rows = db.all(`SELECT * FROM matches WHERE sport = ? AND participants_json LIKE ? ORDER BY created_at DESC, rowid DESC LIMIT ?`,
        [sport, `%"${userId}"%`, Math.min(100, Math.max(1, Number(limit) || 30))]);
      const name = (id) => repos.users.get(id)?.username ?? '—';
      return rows.map((r) => {
        const parts = JSON.parse(r.participants_json);
        const res = JSON.parse(r.result_json);
        const base = { id: r.id, mode: r.mode, created_at: r.created_at, seed: r.seed };
        if (r.mode === 'draft' || r.mode === 'friendly') {
          const result = res.winner === 'home' ? 'win' : res.winner === 'away' ? 'loss' : 'draw';
          return { ...base, title: parts.round ?? (r.mode === 'draft' ? 'Draft' : 'Amistoso'), result,
            score: `${res.score.home} × ${res.score.away}${res.penalties ? ` (pên. ${res.penalties.home}-${res.penalties.away})` : ''}`,
            opponent: `${parts.away.name} (${parts.away.rating})`, coins: res.reward?.coins ?? null, ref: parts.ref };
        }
        if (r.mode === 'fatal') {
          return { ...base, title: 'Fatal contra a IA', result: res.result, score: `${res.score.player} × ${res.score.ai}`,
            opponent: `IA · ${modesCatalog().fatal.difficulties.find((d) => d.id === parts[1]?.ai)?.name ?? parts[1]?.ai ?? ''}`, coins: res.reward?.coins ?? null };
        }
        if (r.mode === 'fatal_room') {
          const seat = parts.findIndex((p) => p.user_id === userId);
          const other = parts[seat === 0 ? 1 : 0];
          const result = res.result.winner == null ? 'draw' : res.result.winner === userId ? 'win' : 'loss';
          return { ...base, title: 'Fatal com amigo', result, score: `${res.score[seat]} × ${res.score[seat === 0 ? 1 : 0]}`,
            opponent: name(other?.user_id), coins: res.prizes?.[userId] ?? null, ended_by: res.ended_by ?? null };
        }
        if (r.mode === 'draft_room') {
          const me = res.ranking.find((x) => x.user_id === userId);
          return { ...base, title: `Draft com amigos (${res.ranking.length} jogadores)`, result: me?.points == null ? 'left' : me.place === 1 ? 'win' : 'place',
            score: me?.points == null ? 'desistiu' : `${me.place}º lugar · ${me.points} pts`,
            opponent: res.ranking.filter((x) => x.user_id !== userId).map((x) => name(x.user_id)).join(', '), coins: me?.coins ?? null };
        }
        return { ...base, title: r.mode, result: null, score: '', opponent: '' };
      });
    },
  };
  return svc;
}
