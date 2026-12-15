# Mapa técnico

Índice curto do código, arquivo por arquivo, para consultar antes de cada tarefa em vez de reler o repositório. A visão de arquitetura (diagramas e decisões) está em [ARCHITECTURE.md](ARCHITECTURE.md). Atualize este mapa quando um arquivo mudar de papel.

Última revisão: 15/12/2026 (Fase 13 + auditoria + direção visual proposta).

## Pilha
- **Node 20+, ESM, sem framework.** Servidor HTTP próprio em `server/index.js` e WebSocket (`ws`).
- **Banco:** SQLite via `sql.js`, em memória com gravação em disco (`db.flush()`). Migrações em `server/db/migrations/NNN_*.sql`, aplicadas em ordem.
- **Interface:** SPA em JS puro (`public/`), helper `el(tag, attrs, ...filhos)` em `public/js/app.js`. Texto entra como `textNode`; `html:` só com SVG fixo do código. Rotas por hash `#/<esporte>/<aba>`.
- **Desktop:** Electron (`electron/main.mjs`, janela com `contextIsolation` + `sandbox`, sem preload). Sobe o mesmo servidor do jogo.
- **Dependências de produção:** `sql.js`, `ws`. Opcionais: `sharp`, `onnxruntime-node` (recorte de fotos). Dev: `electron`, `electron-builder`. Playwright vem do ambiente.

## Servidor (`server/`)
| Área | Arquivos | Papel |
|---|---|---|
| HTTP + rotas | `index.js` | `createServer` (rotas de jogo, admin só local, limites por IP, relógio de manutenção), `startServer` (seed, artes, pacotes, sync) |
| Banco | `db/adapter.js`, `db/repositories/*.js`, `db/migrations/*.sql` | transações aninháveis, `get/all/run` (objeto vira JSON) |
| Catálogos | `catalog/*.json` | raridades/estilos (`card-styles.json`), pacotes (`packs.json`), squad/química, progressão, modos, multiplayer, curadoria de lendas |
| Cartas | `cards/*.js` | geração pelo modelo KJH, importação CSV/JSON, promoções, evoluções |
| Importação de dados | `import/*.js` | Wikidata/Wikipédia (SPARQL e wikitexto), Commons, CLI `npm run import` |
| Imagens | `images/cardart.js` | artes de carta da pasta do usuário (zip/pasta, `cartas.csv`, nome → jogador, sha256, tabela `card_art`) |
| | `images/curation.js`, `images/cutout.js` | curadoria de fotos do Commons e recorte U²-Netp offline |
| Pacotes | `packs/engine.js` | sorteio no servidor, chances públicas, garantias, moedas, repetidas |
| Modos | `squad/service.js`, `squad/football.js`, `squad/basketball.js` | Draft, Meu time, química, partidas simuladas |
| | `game/fatal.js`, `game/challenges.js`, `game/progress.js` | Fatal contra IA, Desafios, nível/missões/conquistas/coleções |
| Multiplayer | `multi/rooms.js`, `multi/trades.js`, `multi/hub.js` | salas (Draft/Fatal, chat, revanche, prazo), trocas (expiração, contraproposta), WebSocket |

## Interface (`public/`)
| Arquivo | Papel |
|---|---|
| `index.html` | casca: topo (`#topbar`, `#sport-switch`, `#tabs`), `#view`, `#toast` |
| `js/app.js` | sessão, carteira, moldura/abas (`frame`), Home (`homeView`), lista de cartas, raridades, detalhe, importar/revisão, roteador (`route`) |
| `js/card.js` | `renderCard` (cartas de futebol e base), vitrine |
| `js/mtpro.js`, `js/art.js` | cartas do basquete "myteam-pro" (molduras, cristal, matéria viva) e artes SVG geradas |
| `js/profiles.js` + `config/reveal-profiles.json` | perfil visual/efeito por raridade |
| `js/packs.js`, `js/packfx.js`, `js/fx.js` | loja, abertura de pacotes (palco em canvas), efeitos |
| `js/squad.js` | Draft, Meu time, coleção (`collectionView`), seletor de cartas |
| `js/modes.js`, `js/progress.js`, `js/multi.js` | Fatal/Desafios, Progresso, Amigos (salas, trocas) |
| `css/base.css` | tokens (`--bg*`, `--pitch`, `--court`, `--radius`, fontes Barlow/Condensed), layout geral |
| `css/card.css`, `css/myteam.css`, `css/templates.css` | cartas |
| `css/packs.css`, `css/squad.css` | pacotes; modos, amigos, progresso |

## Desktop (`electron/`)
`main.mjs` (janela, menu, "Hospedar para amigos", aviso de versão), `config.mjs` (pastas e opções).

## Testes
- `npm test`: `tests/*.test.js` (node:test).
- `npm run test:e2e`: `scripts/e2e.mjs` (Playwright; falha com erro no console; capturas em `artifacts/e2e/`).
- `npm run test:load`, `npm run test:visual`.
- `npm run capturas`: `scripts/capturas.mjs`, telas principais em 1280×800 e 1920×1080 (antes/depois).
- `npm run prototipo`: `scripts/prototipo-fase2.mjs` abre `docs/design/prototipo/fase2.html` (proposta da Etapa 2) dentro do servidor com dados reais e salva as telas em `artifacts/prototipo/`. Não faz parte do jogo.

## Onde mexer para…
- **Cor, fonte, espaçamento:** `public/css/base.css` (tokens). Direção proposta: `docs/design/FASE2_DIRECAO_VISUAL.md`.
- **Navegação/abas:** `frame()` e `route()` em `public/js/app.js` (barra principal `#mainnav`, barra do esporte `#subbar`, carteira `paintWallet()`).
- **Início e Perfil:** `homeView()` e `profileView()` em `public/js/home.js`.
- **Coleção:** `collectionView` em `public/js/squad.js`.
- **Abertura de pacotes:** `public/js/packs.js` (fluxo) + `packfx.js` (palco) + `reveal-profiles.json` (por raridade).
- **Artes importadas:** `server/images/cardart.js` + rotas `/api/card-art*` em `server/index.js`.

## Extensão "Baixar Cartas" (fonte principal das imagens)
- `ferramentas/extensao-cartas/`: extensão de Chrome/Edge (2kdb.net e futbin.com) que salva em `Downloads/2kdb-cartas/<jogo>/` com `cartas.csv`.
- `server/images/cardart.js`: lê essa pasta (e `minhas-cartas/`) ao abrir e a cada 2 minutos; `KJH_DOWNLOADS_CARDS_DIR` muda ou desliga.
- `electron/main.mjs`: menu **Jogo → Abrir pasta das cartas baixadas (extensão)**.
