#!/usr/bin/env node
// CLI de importação/atualização de dados (Fase 2).
//
//   npm run import -- sync football            Wikidata + fotos do Commons
//   npm run import -- sync basketball --no-images
//   npm run import -- sync football --leagues Q9448,Q324867 --no-legends
//   npm run import -- images football --limit 200
//   npm run import -- images basketball --limit 80 --top   (melhores overall primeiro)
//   npm run import -- cutout basketball                    (remove o fundo das fotos, offline)
//   npm run import -- photos-audit [esporte]                 (catálogo de fotos: origem, licença, recorte, problemas)
//   npm run import -- photo-candidates <jogador>             (fotos de jogo no Commons, com licença livre)
//   npm run import -- photo-adopt <jogador> --file "X.jpg" [--crop x,y,w,h]   (troca a foto; a anterior fica no histórico;
//        --crop isola o jogador em frações da foto, antes do recorte de fundo)
//   npm run import -- photo-review <imagem> --ok|--reject
//   npm run import -- card-art basketball "C:\pasta\NBA 2K27" --source "2KDB" --edition "NBA 2K27" [--map mapa.csv] [--test]
//        (artes de carta de uma pasta SUA, só uso local; card-art-remove basketball [--id N] desfaz)
//   npm run import -- seed-build football       gera seed/football.wikidata.json
//   npm run import -- seed-apply                aplica o seed se o banco estiver vazio
//   npm run import -- snapshot-apply arquivo.json[.gz]
//   npm run import -- players arquivo.csv --sport basketball --source-id user_minha_planilha \
//        --source-name "Minha planilha" --license "dados digitados por mim" [--kind user|community|official] [--url URL]
//   npm run import -- runs                      últimas execuções
//   npm run import -- changes <sync_run_id>     alterações de uma execução
//   npm run import -- auto on|off [--hours 24]  atualização automática
//   npm run import -- cards generate football     cartas base estimadas pelo modelo KJH (Fase 3)
//   npm run import -- cards import arquivo.csv --sport basketball --source-id user_x --source-name "X" --license "..." \
//        [--kind user|community|official] [--preset generic|2kcn|2kratings_csv] [--evidence-url URL] [--game-version "NBA 2K27"] [--partial]
//        [--map "Nome Completo=name,OVR Final=overall"]   (colunas com outros nomes, sem mudar código)
//   npm run import -- cards stats basketball | cards reviews basketball | cards review-link <id> <player_id> | cards review-ignore <id>
//   npm run import -- promo list football | promo apply <promotion_id>

import fs from 'node:fs';
import path from 'node:path';
import { openDatabase, DEFAULT_DB_FILE } from '../db/index.js';
import { SyncService, SEED_DIR } from './service.js';
import { WikidataSource } from './wikidata.js';
import { CommonsSource, syncPlayerImages } from './commons.js';
import { applySnapshot, readSnapshotFile, writeSnapshotFile } from './apply.js';
import { importPlayersTable } from './tabular.js';
import { HttpClient } from './http.js';
import { generateBaseCards } from '../cards/generate.js';
import { importCards, resolveReview } from '../cards/import.js';
import { applyPromotion } from '../cards/promotions.js';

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
      case 'card-art': {
        // npm run import -- card-art basketball "C:\\pasta\\NBA 2K27" --source "2KDB (salvo pelo usuário)" --edition "NBA 2K27" [--map mapa.csv] [--test]
        // npm run import -- card-art-remove basketball [--id N]
        const { importCardArt, readMap } = await import('../images/cardart.js');
        const folder = pos[2];
        if (!folder) throw new Error('Informe a pasta: card-art basketball "C:\\...\\NBA 2K27"');
        const report = await importCardArt(db, {
          sport: needSport(arg), dir: folder, artDir: path.join(dataDir, 'card-art'),
          sourceLabel: typeof flags.source === 'string' ? flags.source : 'pasta do usuário (origem não informada)',
          edition: typeof flags.edition === 'string' ? flags.edition : null, map: readMap(typeof flags.map === 'string' ? flags.map : null), dryRun: !!(flags.test || flags['dry-run']),
        });
        if (!(flags.test || flags['dry-run'])) db.flush();
        const out = path.join(dataDir, `card-art-report-${arg}.json`);
        fs.writeFileSync(out, JSON.stringify(report, null, 2));
        const pend = report.itens.filter((x) => x.status === 'nao_ligado' || x.status === 'ambiguo');
        print({ importadas: report.importadas, repetidas: report.repetidas, nao_ligadas: report.nao_ligadas, ambiguas: report.ambiguas, relatorio: out,
          exemplos_sem_ligacao: pend.slice(0, 15).map((x) => `${x.arquivo}${x.candidatos ? ` → ${x.candidatos.join(' | ')}` : ''}`) });
        if (flags.test || flags['dry-run']) console.log('Modo teste: nada foi copiado nem gravado. Rode de novo sem --dry-run para importar.');
        if (pend.length) console.log('Para ligar os que faltaram: crie um CSV "arquivo;jogador" (jogador = id ou nome) e rode de novo com --map arquivo.csv');
        break;
      }
      case 'card-art-remove': {
        const { removeCardArt } = await import('../images/cardart.js');
        const n = removeCardArt(db, { artDir: path.join(dataDir, 'card-art'), sport: needSport(arg), id: flags.id ? Number(flags.id) : null });
        db.flush();
        print({ removidas: n });
        break;
      }
      case 'images': {
        const out = await syncPlayerImages(db, repos, {
          sport: needSport(arg), source: new CommonsSource(), imagesDir: sync.imagesDir,
          limit: flags.limit ? Number(flags.limit) : Infinity, order: flags.top ? 'overall' : 'id', log: console.log,
        });
        print(out);
        break;
      }
      case 'photos-audit': {
        const { auditImages } = await import('../images/curation.js');
        const rows = auditImages(db, { sport: arg ? needSport(arg) : null, imagesDir: sync.imagesDir });
        const out = flags.out ?? path.join(dataDir, `photos-audit${arg ? `-${arg}` : ''}.json`);
        fs.writeFileSync(out, JSON.stringify(rows, null, 2));
        const by = (k) => rows.reduce((m, r) => ((m[r[k]] = (m[r[k]] ?? 0) + 1), m), {});
        print({ file: out, total: rows.length, status: by('status'), framing: by('framing'), issues: rows.flatMap((r) => r.issues).reduce((m, i) => ((m[i] = (m[i] ?? 0) + 1), m), {}) });
        break;
      }
      case 'photo-candidates': {
        // npm run import -- photo-candidates <id do jogador>
        const { findCandidates } = await import('../images/curation.js');
        const p = repos.players.get(arg);
        if (!p) throw new Error('Informe o id do jogador (ex.: bkp_wikidata_Q41421)');
        print((await findCandidates({ playerName: p.display_name, sport: p.sport, limit: Number(flags.limit ?? 25) }))
          .map((c) => ({ file: c.file, score: c.score, size: `${c.width}x${c.height}`, license: c.license, author: c.author, reasons: c.reasons.join('; '), page: c.description_url })));
        break;
      }
      case 'photo-adopt': {
        // npm run import -- photo-adopt <id do jogador> --file "Nome do arquivo.jpg" [--crop x,y,w,h] [--by projeto] [--note "..."]
        const { adoptPhoto, parseCrop } = await import('../images/curation.js');
        const crop = parseCrop(flags.crop);
        const { createCutter, ensureModel } = await import('../images/cutout.js');
        if (!flags.file) throw new Error('Informe --file "Nome do arquivo no Commons.jpg"');
        let cutter = null;
        try { cutter = await createCutter(await ensureModel(path.join(dataDir, 'models'))); } catch (e) { console.log(`[aviso] sem recorte: ${e.message}`); }
        const img = await adoptPhoto(db, repos, { playerId: arg, file: flags.file, imagesDir: sync.imagesDir, selectedBy: flags.by ?? 'usuario', note: flags.note ?? null, cutter, crop });
        db.flush();
        print({ image_id: img.id, version: img.version, framing: img.framing, license: img.license, author: img.author });
        break;
      }
      case 'photo-review': {
        // npm run import -- photo-review <id da imagem> --ok|--reject [--note "..."]
        const { reviewPhoto } = await import('../images/curation.js');
        if (!flags.ok && !flags.reject) throw new Error('Use --ok ou --reject');
        reviewPhoto(db, { imageId: Number(arg), ok: !!flags.ok, note: flags.note ?? null });
        db.flush();
        print(repos.images.get(Number(arg)));
        break;
      }
      case 'cutout': {
        const { cutoutPlayerImages } = await import('../images/cutout.js');
        print(await cutoutPlayerImages(db, {
          sport: needSport(arg), imagesDir: sync.imagesDir, modelsDir: path.join(path.dirname(sync.imagesDir), 'models'),
          limit: flags.limit ? Number(flags.limit) : Infinity, force: !!flags.force, log: console.log,
        }));
        db.flush();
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
        print({ seeds: sync.applySeedsIfEmpty(), cards: sync.ensureBaseCards() });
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
      case 'cards': {
        const [, sub, a2, a3] = pos;
        if (sub === 'generate') print(generateBaseCards(db, repos, needSport(a2), { seasonId: flags.season ?? null }));
        else if (sub === 'stats') print(repos.cards.stats(needSport(a2)));
        else if (sub === 'reviews') print(repos.cards.listReviews(needSport(a2), { status: flags.status ?? 'pending', limit: Number(flags.limit ?? 50) }));
        else if (sub === 'review-link') print(resolveReview(db, repos, a2, { action: 'link', playerId: a3 }));
        else if (sub === 'review-ignore') print(resolveReview(db, repos, a2, { action: 'ignore' }));
        else if (sub === 'import') {
          if (!a2) throw new Error('Informe o arquivo CSV ou JSON');
          const out = importCards(db, repos, fs.readFileSync(a2, 'utf8'), {
            sport: needSport(flags.sport), format: a2.toLowerCase().endsWith('.json') ? 'json' : 'csv', preset: flags.preset ?? 'generic',
            allowPartial: !!flags.partial, gameVersion: flags['game-version'] ?? null, columns: flags.map ?? null,
            evidence: flags['evidence-url'] ? { url: flags['evidence-url'], note: flags['evidence-note'] ?? null, captured_at: flags['captured-at'] ?? null } : null,
            source: { id: flags['source-id'], name: flags['source-name'], license: flags.license, kind: flags.kind ?? 'user', url: flags.url ?? null, notes: flags.notes ?? null },
          });
          print(out);
        } else throw new Error('Uso: cards generate|import|stats|reviews|review-link|review-ignore');
        db.flush();
        break;
      }
      case 'promo': {
        const [, sub, a2] = pos;
        if (sub === 'list') print(repos.promotions.list(needSport(a2)));
        else if (sub === 'apply') print(applyPromotion(db, repos, a2));
        else throw new Error('Uso: promo list <esporte> | promo apply <id>');
        db.flush();
        break;
      }
      default:
        console.log(fs.readFileSync(new URL(import.meta.url), 'utf8').split('\n').filter((l) => l.startsWith('//')).slice(0, 34).map((l) => l.slice(3)).join('\n'));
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
