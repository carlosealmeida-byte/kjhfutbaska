// Servidor KJH FUT BASKA. Fase 1: API mínima de saúde e catálogo, para
// validar a integração servidor <-> banco. As rotas de jogo entram nas
// próximas fases (ver docs/ROADMAP.md).

import http from 'node:http';
import { fileURLToPath } from 'node:url';
import { openDatabase } from './db/index.js';

const SPORTS = new Set(['football', 'basketball']);

function send(res, status, body) {
  const json = JSON.stringify(body);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(json);
}

/** Cria o servidor HTTP sobre um conjunto de repositórios já aberto. */
export function createServer({ db, repos }) {
  return http.createServer((req, res) => {
    try {
      const url = new URL(req.url, 'http://localhost');
      const parts = url.pathname.split('/').filter(Boolean);
      if (req.method !== 'GET') return send(res, 405, { error: 'Método não suportado' });

      if (url.pathname === '/api/health') {
        const schema = db.get('SELECT MAX(version) AS v FROM schema_migrations')?.v ?? 0;
        return send(res, 200, {
          ok: true,
          schemaVersion: schema,
          sports: Object.fromEntries(
            [...SPORTS].map((s) => [s, { players: repos.players.count(s), cards: repos.cards.count(s), season: repos.catalog.currentSeason(s)?.label ?? null }]),
          ),
        });
      }
      // /api/:sport/rarities  |  /api/:sport/seasons
      if (parts[0] === 'api' && SPORTS.has(parts[1]) && parts.length === 3) {
        if (parts[2] === 'rarities') return send(res, 200, repos.catalog.listRarities(parts[1]));
        if (parts[2] === 'seasons') return send(res, 200, repos.catalog.listSeasons(parts[1]));
      }
      if (url.pathname === '/api/sources') return send(res, 200, repos.catalog.listDataSources());
      return send(res, 404, { error: 'Rota não encontrada' });
    } catch (err) {
      console.error('[http]', err);
      return send(res, 500, { error: 'Erro interno' });
    }
  });
}

async function main() {
  const port = Number(process.env.PORT || 7777);
  const host = process.env.HOST || '0.0.0.0';
  const { db, repos } = await openDatabase();
  const server = createServer({ db, repos });
  server.listen(port, host, () => console.log(`KJH FUT BASKA rodando em http://${host}:${port}`));
  const shutdown = () => {
    server.close();
    db.close(); // grava o banco em disco antes de sair
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
