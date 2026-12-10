// Evoluções: o usuário escolhe uma carta da coleção que cumpre os requisitos;
// cada nível concluído cria uma NOVA carta (parent_card_id = anterior), a cópia
// do usuário passa a apontar para ela e a original continua existindo.
// As tarefas são medidas por métricas (partidas, vitórias, gols, pontos...),
// registradas pelos modos de jogo (Fase 6 em diante) via recordProgress().

import { newId, nowIso, parseJsonColumns } from '../lib/ids.js';
import { computeOverall, loadRatingModel, deriveBadges } from './model.js';

export function evolutionsRepository(db) {
  return {
    list(sport, { includeDisabled = false } = {}) {
      return db
        .all(`SELECT * FROM card_evolutions WHERE sport = ? ${includeDisabled ? '' : 'AND enabled = 1'} ORDER BY name`, [sport])
        .map(parseJsonColumns);
    },
    get(id) {
      return parseJsonColumns(db.get('SELECT * FROM card_evolutions WHERE id = ?', [id]));
    },
    create({ id = null, sport, name, description = null, requirements, levels }) {
      validateDefinition({ sport, requirements, levels });
      const eid = id ?? newId('evo');
      db.run('INSERT INTO card_evolutions (id, sport, name, description, requirements_json, levels_json) VALUES (?, ?, ?, ?, ?, ?)',
        [eid, sport, name, description, requirements, levels]);
      return this.get(eid);
    },
    getUserEvolution(id) {
      return parseJsonColumns(db.get('SELECT * FROM user_evolutions WHERE id = ?', [id]));
    },
    listUserEvolutions(userId, { status = null } = {}) {
      return db
        .all(`SELECT * FROM user_evolutions WHERE user_id = ? ${status ? 'AND status = ?' : ''} ORDER BY started_at DESC`, status ? [userId, status] : [userId])
        .map(parseJsonColumns);
    },
    history(userEvolutionId) {
      return db.all('SELECT * FROM evolution_history WHERE user_evolution_id = ? ORDER BY level', [userEvolutionId]);
    },
  };
}

function validateDefinition({ sport, requirements, levels }) {
  if (!['football', 'basketball'].includes(sport)) throw new Error('Esporte inválido');
  if (!requirements || typeof requirements !== 'object') throw new Error('Requisitos obrigatórios');
  if (!Array.isArray(levels) || !levels.length) throw new Error('A evolução precisa de ao menos um nível');
  for (const l of levels) {
    if (!Array.isArray(l.tasks) || !l.tasks.length) throw new Error('Cada nível precisa de tarefas');
    for (const t of l.tasks) if (!t.metric || !(t.target > 0)) throw new Error('Tarefa inválida (metric/target)');
  }
}

/** Motivos pelos quais uma carta não pode entrar na evolução ([] = elegível). */
export function eligibilityProblems(evo, card) {
  const r = evo.requirements ?? {};
  const out = [];
  if (card.sport !== evo.sport) out.push('esporte diferente');
  if (r.max_overall != null && card.overall > r.max_overall) out.push(`overall acima de ${r.max_overall}`);
  if (r.min_overall != null && card.overall < r.min_overall) out.push(`overall abaixo de ${r.min_overall}`);
  if (r.positions?.length && !r.positions.includes(card.position)) out.push(`posição ${card.position} não aceita`);
  if (r.kinds?.length && !r.kinds.includes(card.kind)) out.push(`tipo de carta ${card.kind} não aceito`);
  if (r.rarity_ids?.length && !r.rarity_ids.includes(card.rarity_id)) out.push('raridade não aceita');
  if (!card.attributes_complete) out.push('carta sem todos os atributos (dado importado incompleto)');
  return out;
}

export function startEvolution(db, repos, { userId, userCardId, evolutionId }) {
  const evo = repos.evolutions.get(evolutionId);
  if (!evo || !evo.enabled) throw new Error('Evolução não encontrada ou desativada');
  const owned = db.get('SELECT * FROM user_cards WHERE id = ?', [userCardId]);
  if (!owned || owned.user_id !== userId) throw new Error('Carta não pertence ao usuário');
  if (owned.locked) throw new Error('Carta bloqueada (já está em evolução ou troca)');
  const card = repos.cards.get(owned.card_id);
  const problems = eligibilityProblems(evo, card);
  if (problems.length) throw new Error(`Carta não elegível: ${problems.join('; ')}`);
  const id = newId('uevo');
  db.transaction(() => {
    db.run('INSERT INTO user_evolutions (id, user_id, user_card_id, evolution_id, level, progress_json) VALUES (?, ?, ?, ?, 0, ?)',
      [id, userId, userCardId, evolutionId, {}]);
    db.run('UPDATE user_cards SET locked = 1 WHERE id = ?', [userCardId]);
  });
  return repos.evolutions.getUserEvolution(id);
}

function evolvedCard(repos, card, level, evo, levelIndex, model) {
  const attrs = { ...card.attributes };
  for (const [k, v] of Object.entries(level.boost?.attributes ?? {})) if (k in attrs) attrs[k] = Math.min(99, attrs[k] + v);
  const overall = Math.min(99, Math.max(card.overall + (level.boost?.overall ?? 0), computeOverall(card.sport, card.position, attrs, model)));
  const rarity_id = card.sport === 'football' ? 'fb_evolucao' : repos.catalog.basketballTierForOverall(overall, { seasonId: card.season_id })?.id ?? card.rarity_id;
  return repos.cards.create({
    ...card, id: undefined, superseded_by: undefined, created_at: undefined,
    rarity_id, overall, attributes: attrs,
    badges: card.sport === 'basketball' && card.origin === 'project' ? deriveBadges(attrs, model) : card.badges,
    kind: 'evolution', origin: 'project', requested_origin: null, parent_card_id: card.id, promotion_id: null,
    version_label: `${evo.name} · ${level.name ?? `Nível ${levelIndex + 1}`}`,
    rating_model: `${model.model_id}+evo`, source_id: 'kjh_model', source_record_id: null,
    evidence: { evolution: evo.id, level: levelIndex + 1, based_on_card: card.id, based_on_origin: card.origin },
    source_note: card.origin === 'project' ? `Evolução KJH "${evo.name}"` : `Evolução KJH "${evo.name}" sobre carta ${card.origin}`,
    is_obtainable: false,
  });
}

/**
 * Soma métricas ao progresso e conclui os níveis cumpridos.
 * @param {Record<string, number>} metrics ex.: { matches_played: 1, goals: 2 }
 */
export function recordProgress(db, repos, userEvolutionId, metrics, { model = loadRatingModel() } = {}) {
  const ue = repos.evolutions.getUserEvolution(userEvolutionId);
  if (!ue) throw new Error('Evolução do usuário não encontrada');
  if (ue.status !== 'active') throw new Error('Evolução não está ativa');
  const evo = repos.evolutions.get(ue.evolution_id);
  const completedLevels = [];
  db.transaction(() => {
    const progress = { ...ue.progress };
    for (const [k, v] of Object.entries(metrics ?? {})) {
      if (!(Number.isFinite(v) && v >= 0)) throw new Error(`Métrica inválida: ${k}`);
      progress[k] = (progress[k] ?? 0) + v;
    }
    let level = ue.level;
    while (level < evo.levels.length) {
      const lv = evo.levels[level];
      // o progresso de cada nível conta a partir do início do nível
      const base = progress[`_start_${level}`] ?? {};
      const done = lv.tasks.every((t) => (progress[t.metric] ?? 0) - (base[t.metric] ?? 0) >= t.target);
      if (!done) break;
      const owned = db.get('SELECT * FROM user_cards WHERE id = ?', [ue.user_card_id]);
      const from = repos.cards.get(owned.card_id);
      const to = evolvedCard(repos, from, lv, evo, level, model);
      db.run('UPDATE user_cards SET card_id = ?, is_new = 1 WHERE id = ?', [to.id, owned.id]);
      db.run('INSERT OR IGNORE INTO user_card_discoveries (user_id, card_id) VALUES (?, ?)', [ue.user_id, to.id]);
      db.run('INSERT INTO evolution_history (user_evolution_id, from_card_id, to_card_id, level) VALUES (?, ?, ?, ?)', [ue.id, from.id, to.id, level + 1]);
      completedLevels.push({ level: level + 1, from_card_id: from.id, to_card_id: to.id, overall: to.overall });
      level++;
      progress[`_start_${level}`] = Object.fromEntries(Object.entries(progress).filter(([k]) => !k.startsWith('_')));
    }
    const finished = level >= evo.levels.length;
    db.run('UPDATE user_evolutions SET level = ?, progress_json = ?, status = ?, finished_at = ? WHERE id = ?',
      [level, progress, finished ? 'completed' : 'active', finished ? nowIso() : null, ue.id]);
    if (finished) db.run('UPDATE user_cards SET locked = 0 WHERE id = ?', [ue.user_card_id]);
  });
  return { userEvolution: repos.evolutions.getUserEvolution(ue.id), completedLevels };
}

export function cancelEvolution(db, repos, userEvolutionId, userId) {
  const ue = repos.evolutions.getUserEvolution(userEvolutionId);
  if (!ue || ue.user_id !== userId) throw new Error('Evolução não encontrada');
  if (ue.status !== 'active') throw new Error('Evolução não está ativa');
  db.transaction(() => {
    db.run("UPDATE user_evolutions SET status = 'cancelled', finished_at = ? WHERE id = ?", [nowIso(), ue.id]);
    db.run('UPDATE user_cards SET locked = 0 WHERE id = ?', [ue.user_card_id]);
  });
  // níveis já concluídos permanecem (a carta evoluída continua com o usuário)
  return repos.evolutions.getUserEvolution(ue.id);
}
