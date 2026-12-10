#!/usr/bin/env node
// CLI de importação/atualização de dados (Fase 2).
//
//   npm run import -- sync football            Wikidata + fotos do Commons
//   npm run import -- sync basketball --no-images
//   npm run import -- sync football --leagues Q9448,Q324867 --no-legends
//   npm run import -- images football --limit 200
//   npm run import -- seed-build football       gera seed/football.wikidata.json
//   npm run import -- seed-apply                aplica o seed se o banco estiver vazio
//   npm run import -- snapshot-apply arquivo.json[.gz]
//   npm run import -- players arquivo.csv --sport basketball --source-id user_minha_planilha \
//        --source-name "Minha planilha" --license "dados digitados por mim" [--kind user|community|official] [--url URL]
//   npm run import -- runs                      últimas execuções
//   npm run import -- changes <sync_run_id>     alterações de uma execução
//   npm run import -- auto on|off [--hours 24]  atualização automática

import fs from 'node:fs';
import path from 'node:path';
import { openDatabase, DEFAULT_DB_FILE } from '../db/index.js';
import { SyncService, SEED_DIR } from './service.js';
import { WikidataSource } from './wikidata.js';
import { CommonsSource, syncPlayerImages } from './commons.js';
import { applySnapshot, readSnapshotFile, writeSnapshotFile } from './apply.js';
import { importPlayersTable } from './tabular.js';
import { HttpClient } from './http.js';

function parseArgs(argv) {
  const pos = [];
  const flags = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--no-')) flags[a.slice(5)] = false;
    else if (a.startsWith('--')) {
      const next = argv[i + 1];
      if (next == null || next.startsWith('--')) flags[a.slice(2)] = true;
      else { flags[a.slice(2)] = next; i++; }
    } else pos.push(a);
  }
  return { pos, flags };
}

const needSport = (s) => {
  if (!['football', 'basketball'].includes(s)) throw new Error('Informe o esporte: football ou basketball');
  return s;
};

async function main() {
  const { pos, flags } = parseArgs(process.argv.slice(2));
  const [cmd, arg] = pos;
  const { db, repos } = await openDatabase();
  const dataDir = path.dirname(DEFAULT_DB_FILE);
  const cacheDir = flags.cache ? path.join(dataDir, 'http-cache') : null;
  const sync = new SyncService({
    db, repos, dataDir,
    wikidataFactory: () => new WikidataSource({ log: console.log, client: cacheDir ? new HttpClient({ minIntervalMs: 1500, cacheDir }) : undefined }),
  });
  const print = (x) => console.log(JSON.stringify(x, null, 2));
  try {
    switch (cmd) {
      case 'sync': {
        const out = await sync.run({
          sport: needSport(arg), images: flags.images !== false, legends: flags.legends !== false,
          leagues: typeof flags.leagues === 'string' ? flags.leagues.split(',') : null,
          imageLimit: flags.limit ? Number(flags.limit) : Infinity,
        });
        print({ data: out.data.stats, images: out.images?.stats ?? 'não executado', snapshot: out.data.snapshot_file });
        break;
      }
      case 'images': {
        const out = await syncPlayerImages(db, repos, {
          sport: needSport(arg), source: new CommonsSource(), imagesDir: sync.imagesDir,
          limit: flags.limit ? Number(flags.limit) : Infinity, log: console.log,
        });
        print(out);
        break;
      }
      case 'seed-build': {
        const sport = needSport(arg);
        const snap = await sync.wikidataFactory().fetchSnapshot(sport, {});
        fs.mkdirSync(SEED_DIR, { recursive: true });
        const file = path.join(SEED_DIR, `${sport}.wikidata.json`);
        writeSnapshotFile(file, snap);
        print({ file, stats: snap.stats });
        break;
      }
      case 'seed-apply':
        print(sync.applySeedsIfEmpty());
        break;
      case 'snapshot-apply':
        if (!arg) throw new Error('Informe o arquivo do snapshot');
        print(applySnapshot(db, repos, readSnapshotFile(arg), { trigger: 'manual' }));
        break;
      case 'players': {
        if (!arg) throw new Error('Informe o arquivo CSV ou JSON');
        const out = importPlayersTable(db, repos, fs.readFileSync(arg, 'utf8'), {
          sport: needSport(flags.sport),
          format: arg.toLowerCase().endsWith('.json') ? 'json' : 'csv',
          allowPartial: !!flags.partial,
          deactivateMissing: !!flags['deactivate-missing'],
          source: { id: flags['source-id'], name: flags['source-name'], license: flags.license, kind: flags.kind ?? 'user', url: flags.url ?? null, notes: flags.notes ?? null },
        });
        print(out);
        break;
      }
      case 'runs':
        for (const r of repos.sync.list({ limit: Number(flags.limit ?? 20) })) {
          const s = r.stats ?? {};
          console.log(`${r.started_at}  ${r.id}  ${r.source_id}/${r.sport ?? '-'}  ${r.trigger}  ${r.status}  ins=${s.inserted ?? s.downloaded ?? 0} upd=${s.updated ?? 0} deact=${s.deactivated ?? 0}${r.error ? `  erro: ${r.error}` : ''}`);
        }
        break;
      case 'changes':
        if (!arg) throw new Error('Informe o id da execução');
        print(repos.sync.changes(arg));
        break;
      case 'auto':
        if (arg === 'on' || arg === 'off') print(sync.setAuto({ enabled: arg === 'on', ...(flags.hours ? { interval_hours: Number(flags.hours) } : {}) }));
        else print(sync.getAuto());
        break;
      default:
        console.log(fs.readFileSync(new URL(import.meta.url), 'utf8').split('\n').filter((l) => l.startsWith('//')).slice(0, 16).map((l) => l.slice(3)).join('\n'));
        process.exitCode = cmd ? 1 : 0;
    }
  } catch (err) {
    console.error(`Erro: ${err.message}`);
    if (err.details) console.error(err.details);
    process.exitCode = 1;
  } finally {
    db.close();
  }
}

main();
