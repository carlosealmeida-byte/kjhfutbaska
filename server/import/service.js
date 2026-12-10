// Orquestra as atualizações de dados: Wikidata -> snapshot -> banco, fotos do
// Commons, aplicação do seed offline e atualização automática agendada.
// Usado pelo servidor (API de administração + agendador) e pela CLI.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WikidataSource } from './wikidata.js';
import { CommonsSource, syncPlayerImages } from './commons.js';
import { generateBaseCards } from '../cards/generate.js';
import { applySnapshot, readSnapshotFile, writeSnapshotFile } from './apply.js';

export const SEED_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'seed');
export const SPORTS = ['football', 'basketball'];
export const AUTO_KEY = 'auto_update';
export const AUTO_DEFAULT = { enabled: false, interval_hours: 24, images: true, sports: SPORTS };

export function seedFile(sport, dir = SEED_DIR) {
  for (const name of [`${sport}.wikidata.json`, `${sport}.wikidata.json.gz`]) {
    const f = path.join(dir, name);
    if (fs.existsSync(f)) return f;
  }
  return null;
}

export class SyncService {
  /**
   * @param {object} o
   * @param {import('../db/adapter.js').Database} o.db
   * @param {object} o.repos
   * @param {string} o.dataDir pasta de dados (imagens e snapshots baixados)
   * @param {string} [o.seedDir]
   * @param {() => WikidataSource} [o.wikidataFactory]
   * @param {() => CommonsSource} [o.commonsFactory]
   */
  constructor({ db, repos, dataDir, seedDir = SEED_DIR, wikidataFactory, commonsFactory, log = console.log }) {
    Object.assign(this, { db, repos, dataDir, seedDir, log });
    this.wikidataFactory = wikidataFactory ?? (() => new WikidataSource({ log }));
    this.commonsFactory = commonsFactory ?? (() => new CommonsSource());
    this.imagesDir = path.join(dataDir, 'images');
    this.snapshotsDir = path.join(dataDir, 'snapshots');
    this.current = null; // tarefa em andamento
    this.timer = null;
  }

  /** Aplica o seed embutido nos esportes que ainda não têm jogadores do Wikidata. */
  applySeedsIfEmpty() {
    const applied = [];
    for (const sport of SPORTS) {
      const has = this.db.get('SELECT COUNT(*) AS n FROM players WHERE sport = ? AND source_id = ?', [sport, 'wikidata']).n;
      const file = seedFile(sport, this.seedDir);
      if (has || !file) continue;
      const { syncRunId, stats } = applySnapshot(this.db, this.repos, readSnapshotFile(file), { trigger: 'seed' });
      this.log(`[seed] ${sport}: ${stats.inserted} jogadores do seed ${path.basename(file)} (${syncRunId})`);
      applied.push({ sport, syncRunId, inserted: stats.inserted });
    }
    if (applied.length) this.db.flush();
    return applied;
  }

  /** Gera as cartas base da temporada atual quando ainda não existem (ex.: logo após o seed). */
  ensureBaseCards() {
    const out = [];
    for (const sport of SPORTS) {
      const season = this.repos.catalog.currentSeason(sport);
      const players = this.db.get('SELECT COUNT(*) AS n FROM players WHERE sport = ? AND is_active = 1', [sport]).n;
      const cards = this.db.get("SELECT COUNT(*) AS n FROM cards WHERE sport = ? AND season_id = ? AND origin = 'project' AND kind IN ('base','legend')", [sport, season.id]).n;
      if (!players || cards) continue;
      const { syncRunId, stats } = generateBaseCards(this.db, this.repos, sport, { trigger: 'seed' });
      this.log(`[cartas] ${sport}: ${stats.created} cartas base geradas pelo modelo KJH (${syncRunId})`);
      out.push({ sport, syncRunId, created: stats.created });
    }
    if (out.length) this.db.flush();
    return out;
  }

  status() {
    const last = (source, sport) => this.repos.sync.lastSuccess(source, sport);
    return {
      running: this.current,
      auto: this.getAuto(),
      sports: Object.fromEntries(
        SPORTS.map((s) => [s, {
          players: this.db.get('SELECT COUNT(*) AS n FROM players WHERE sport = ? AND is_active = 1', [s]).n,
          images: this.repos.images.counts(s),
          last_data_sync: last('wikidata', s),
          last_image_sync: last('wikimedia_commons', s),
        }]),
      ),
    };
  }

  /**
   * Atualiza um esporte a partir das fontes. Só uma atualização por vez.
   * @param {{sport: string, trigger?: string, images?: boolean, leagues?: string[]|null, legends?: boolean, imageLimit?: number}} opts
   */
  async run({ sport, trigger = 'manual', images = true, leagues = null, legends = true, imageLimit = Infinity }) {
    if (!SPORTS.includes(sport)) throw new Error(`Esporte inválido: ${sport}`);
    if (this.current) {
      const e = new Error(`Já existe uma atualização em andamento (${this.current.sport})`);
      e.status = 409;
      throw e;
    }
    this.current = { sport, trigger, started_at: new Date().toISOString(), step: 'wikidata' };
    try {
      const result = { sport };
      let snap;
      try {
        snap = await this.wikidataFactory().fetchSnapshot(sport, { leagues, legends });
      } catch (err) {
        // Falha de rede/fonte: registra a execução como falha, sem tocar nos dados.
        const id = this.repos.sync.start({ sourceId: 'wikidata', sport, trigger });
        this.repos.sync.finish(id, { status: 'failed', error: err.message });
        this.db.flush();
        throw err;
      }
      fs.mkdirSync(this.snapshotsDir, { recursive: true });
      const snapFile = path.join(this.snapshotsDir, `${sport}-${snap.generated_at.replace(/[:.]/g, '-')}.json.gz`);
      writeSnapshotFile(snapFile, snap);
      result.data = applySnapshot(this.db, this.repos, snap, { trigger });
      result.data.snapshot_file = snapFile;
      // jogadores mudaram: as cartas base acompanham (novas versões, nunca sobrescrita)
      result.cards = generateBaseCards(this.db, this.repos, sport, { trigger });
      this.db.flush();
      if (images) {
        this.current.step = 'images';
        result.images = await syncPlayerImages(this.db, this.repos, {
          sport, source: this.commonsFactory(), imagesDir: this.imagesDir, trigger, limit: imageLimit, log: this.log,
        });
        this.db.flush();
      }
      return result;
    } finally {
      this.current = null;
    }
  }

  getAuto() {
    return { ...AUTO_DEFAULT, ...this.repos.settings.get(AUTO_KEY, {}) };
  }

  setAuto(patch) {
    const next = { ...this.getAuto() };
    if ('enabled' in patch) next.enabled = Boolean(patch.enabled);
    if ('interval_hours' in patch) {
      const h = Number(patch.interval_hours);
      if (!Number.isFinite(h) || h < 6 || h > 720) throw new Error('interval_hours deve estar entre 6 e 720');
      next.interval_hours = h;
    }
    if ('images' in patch) next.images = Boolean(patch.images);
    if ('sports' in patch) {
      if (!Array.isArray(patch.sports) || patch.sports.some((s) => !SPORTS.includes(s))) throw new Error('sports inválido');
      next.sports = patch.sports;
    }
    this.repos.settings.set(AUTO_KEY, next);
    this.db.flush();
    return next;
  }

  /** Esportes cuja última atualização com sucesso é mais velha que o intervalo. */
  dueSports(now = Date.now()) {
    const auto = this.getAuto();
    if (!auto.enabled) return [];
    return auto.sports.filter((s) => {
      const last = this.repos.sync.lastSuccess('wikidata', s);
      return !last || now - Date.parse(last.finished_at) >= auto.interval_hours * 3600e3;
    });
  }

  /** Executa as atualizações automáticas vencidas (uma de cada vez). */
  async tick() {
    if (this.current) return [];
    const done = [];
    for (const sport of this.dueSports()) {
      try {
        await this.run({ sport, trigger: 'auto', images: this.getAuto().images });
        done.push({ sport, ok: true });
      } catch (err) {
        this.log(`[auto] falha ao atualizar ${sport}: ${err.message}`);
        done.push({ sport, ok: false, error: err.message });
      }
    }
    return done;
  }

  startAuto({ everyMs = 15 * 60e3 } = {}) {
    this.stopAuto();
    this.timer = setInterval(() => this.tick().catch((e) => this.log(`[auto] ${e.message}`)), everyMs);
    this.timer.unref();
  }

  stopAuto() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }
}
