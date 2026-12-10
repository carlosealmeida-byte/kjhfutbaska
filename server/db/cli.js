// Uso: node server/db/cli.js migrate|status
import { openDatabase, DEFAULT_DB_FILE } from './index.js';
import { appliedVersions } from './migrate.js';

const cmd = process.argv[2] || 'status';
const { db, repos, migration, catalog } = await openDatabase();
try {
  if (cmd === 'migrate') {
    console.log(`Banco: ${DEFAULT_DB_FILE}`);
    console.log(`Migrations aplicadas agora: ${migration.applied.length ? migration.applied.join(', ') : 'nenhuma'}`);
    console.log(`Catálogo inserido: ${JSON.stringify(catalog)}`);
  } else if (cmd === 'status') {
    console.log(`Banco: ${DEFAULT_DB_FILE}`);
    for (const m of appliedVersions(db)) console.log(`  migration ${m.name} em ${m.applied_at}`);
    for (const sport of ['football', 'basketball']) {
      console.log(
        `  ${sport}: ${repos.players.count(sport)} jogadores, ${repos.cards.count(sport, { obtainableOnly: false })} cartas, ` +
          `${repos.catalog.listRarities(sport, { includeDisabled: true }).length} raridades, temporada atual ${repos.catalog.currentSeason(sport)?.label}`,
      );
    }
  } else {
    console.error(`Comando desconhecido: ${cmd}`);
    process.exitCode = 1;
  }
} finally {
  db.close();
}
