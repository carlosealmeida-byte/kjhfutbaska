# Arquitetura — KJH FUT BASKA

## Visão geral

```
┌──────────────────────── Computador do anfitrião (Windows) ────────────────────────┐
│                                                                                    │
│  App desktop (Electron)                                                            │
│   ├─ janela = interface do jogo (HTML/CSS/JS servidos pelo servidor local)         │
│   └─ inicia o Servidor KJH no mesmo processo                                       │
│                                                                                    │
│  Servidor KJH (Node.js)                                                            │
│   ├─ HTTP: API REST + arquivos da interface                                        │
│   ├─ WebSocket: salas, Draft/Fatal multiplayer, trocas em tempo real (Fase 9)      │
│   ├─ Regras do jogo (pacotes, química, desafios, evoluções) — sempre no servidor   │
│   ├─ Importadores (Wikidata, Commons, CSV, APIs opcionais)                         │
│   └─ Banco SQLite (sql.js) ── data/kjh.sqlite  +  data/images/ (cache de fotos)    │
└────────────────────────────────────────────────────────────────────────────────────┘
        ▲  rede local (http://IP:7777)          ▲  internet (VPN grátis ou porta aberta)
        │                                       │
  Amigo com o app (modo "conectar")       Amigo pelo navegador
```

- **Offline / solo:** o app sobe o próprio servidor em `localhost`, e tudo funciona sem internet depois que os dados e as fotos estão no cache.
- **Com amigos:** um computador é o anfitrião (o banco dele guarda as contas, coleções e salas do grupo). Os outros conectam pelo app ou pelo navegador. Na rede local, o acesso é direto pelo IP. Pela internet, o caminho recomendado é uma VPN gratuita (Tailscale/ZeroTier) ou um redirecionamento de porta, sem serviço pago obrigatório.
- **O servidor é a autoridade:** o cliente nunca decide resultado de pacote, troca ou partida. Isso garante as "mesmas condições para todos" e a validação das jogadas.

## Escolha de tecnologias

| Item | Escolha | Alternativas consideradas e motivo |
|---|---|---|
| Desktop | **Electron** | Tauri exigiria Rust e um processo Node separado para o servidor de partidas, o que complica sem ganho. O Electron já embute Node, então app e servidor viram um só executável. |
| Backend | **Node.js 20+ (ESM)** | O mesmo runtime do Electron e dos testes. Roda sozinho (`npm start`) para quem quer só o servidor. |
| Banco | **SQLite via sql.js (WebAssembly)** | `better-sqlite3` é nativo e precisa ser recompilado para cada Electron/Windows, um risco no empacotamento. O `node:sqlite` ainda é experimental no Node 22. O sql.js não tem dependência nativa. A troca futura afeta só `server/db/adapter.js`. |
| Tempo real | **WebSocket (`ws`)** | Padrão, sem serviço externo, com reconexão controlada pelo app. |
| Interface | **HTML/CSS/JS com módulos ES, sem bundler** (a confirmar na Fase 4: Preact+htm vendorizados se a interface crescer) | React+TypeScript exigiria build (Vite/tsc) e mais configuração para o Electron. Para um jogo com muitas animações CSS, menos camadas significam menos atrito. |
| Linguagem | **JavaScript + JSDoc** | Sem passo de build. A validação de tipos pode ser ligada depois com `tsc --checkJs` sem reescrever nada. |
| Testes | **`node:test`** (unidade/integração) + **Playwright** (interface, a partir da Fase 4) | Sem dependências extras. |
| Instalador Windows | **electron-builder no GitHub Actions (windows-latest)** | Gera NSIS + portátil numa máquina Windows de verdade, sem Wine. |

## Estrutura de pastas

```
server/
  index.js              servidor HTTP (entrada do `npm start`)
  db/
    adapter.js          SQLite (sql.js) com escrita atômica e transações
    migrate.js          executor de migrations versionadas
    migrations/*.sql    schema
    catalog.js          sincroniza catálogos padrão (só insere o que falta)
    repositories/*.js   acesso a dados por entidade
    cli.js              npm run db:migrate | db:status
  catalog/*.json        raridades, tiers, atributos, fontes e temporadas padrão
  catalog/card-styles.json  catálogo da galeria: 90 modelos com tipo, tier, raridade jogável, série, edições, template, status e referência (fontes + evidência)
  lib/                  ids, hash de PIN, utilidades
  import/
    http.js             cliente HTTP: User-Agent, intervalo mínimo, retry/backoff, cache
    wikidata.js         consultas SPARQL + normalização -> snapshot
    apply.js            aplica snapshot no banco (change_log, desativação) e lê/grava arquivos
    commons.js          fotos do Commons: lista branca de licenças, download, versões
    tabular.js          importação manual CSV/JSON com fonte e licença declaradas
    service.js          orquestração: seed offline, atualização manual e automática
    cli.js              npm run import -- <comando>
  cards/                (Fase 3)
    model.js            modelo de rating KJH (overall, atributos, badges) — ver RATING_MODEL.md
    generate.js         cartas base/lendas da temporada, versionamento, retirada dos pacotes
    import.js           importação de cartas CSV/JSON, classes de origem, fila de revisão, cadastro manual
    promotions.js       promoções (seleção, bônus, idempotência)
    evolutions.js       evoluções (elegibilidade, níveis, histórico)
    styles.js           catálogo de estilos + raridades do banco (ativa) + raridades do usuário → GET /api/:sport/styles
    view.js             (Fase 4) carta pronta para a interface: raridade/visual, time (sigla, cores), liga, nação, foto e crédito
  (Fase 5+) game/       regras: pacotes, química, draft, fatal
  (Fase 9)  realtime/   salas e protocolo WebSocket
public/                 (Fase 4) interface servida pelo próprio servidor (sem bundler, sem dependências)
  index.html            casca da SPA (rotas por hash: #/, #/futebol/cartas, #/carta/:id ...)
  css/base.css          telas
  css/card.css          componente de carta: moldura por esporte, 29 materiais, entradas
  css/templates.css     templates fut/fut-arc (futebol) e myteam/myteam-plate (basquete), 21 decorações, 11 motivos de série
  js/app.js             roteador e telas (coleção, galeria, detalhe, importação, revisão)
  js/card.js            monta a carta a partir da API + perfil; registro TEMPLATES (um construtor por template); brilho/inclinação com rAF
  js/profiles.js        carrega reveal-profiles.json e resolve "extends"
  js/fx.js              partículas em um único canvas com pool de objetos
  config/reveal-profiles.json  perfil visual/efeito por raridade (usado também na abertura de pacotes)
scripts/visual-check.mjs  npm run test:visual (Playwright)
seed/                   snapshots CC0 do Wikidata (sem fotos) para funcionar offline
electron/               (Fase 12) app desktop
tests/                  testes automatizados
docs/                   documentação
```

## Interface e desempenho (Fase 4)
- O servidor entrega `public/` com lista fechada de tipos (html/css/js/json/svg), `nosniff` e caminho resolvido dentro da pasta. Pedidos sem extensão caem no `index.html`, e `/api/*` nunca cai no index.
- Animações contínuas usam só `transform`/`opacity`. A camada animada do material e o brilho existem apenas na carta ativa (sob o mouse ou em destaque). Na grade, as outras cartas ficam estáticas, e as células usam `content-visibility: auto`.
- Um ouvinte delegado de `pointermove` por área de cartas (não um por carta) e no máximo um `requestAnimationFrame` por quadro. As partículas ficam em um só canvas com pool fixo.
- `prefers-reduced-motion` desliga animações e partículas.
- Template, tier, série, promoção e raridade são conceitos separados: o catálogo diz o que cada modelo é; o perfil (`template`, `deco`, `series`, `finish`) diz como desenhar; o CSS é escolhido por atributos `data-tpl`/`data-deco`/`data-motif`/`data-finish`. Novo template = um construtor em `TEMPLATES` + regras em `templates.css`.
- Visual 100% próprio: nenhuma fonte, imagem ou logotipo de terceiros. As únicas imagens externas são as fotos do Commons, com licença verificada e crédito.

## Modelo de dados

Convenções: datas em ISO-8601 UTC (TEXT), colunas `*_json` validadas com `json_valid`, chaves estrangeiras ativas e coluna `sport` em toda entidade esportiva (`football` | `basketball`).

| Entidade pedida | Tabela(s) | Observações |
|---|---|---|
| FootballPlayer / BasketballPlayer | `players` + `football_player_details` / `basketball_player_details` | Identidade comum + detalhes por esporte. `source_id` + `external_id` são únicos. `is_demo` marca dado de demonstração. |
| FootballCard / BasketballCard | `cards` | Uma linha por versão. **Imutável** (trigger): nova temporada, revisão, promoção ou evolução gera uma nova linha com `parent_card_id`; a versão substituída recebe `superseded_by` e sai dos pacotes. Não pode ser apagada. Migration 003: `origin` (`project` estimado · `official` · `community` · `user`), `requested_origin` (o que foi pedido antes do rebaixamento), `kind` (`base`, `legend`, `promotion`, `evolution`, `imported`), fonte e id do registro na fonte, versão do jogo, datas, série, `evidence_json` (URL, nota, SHA-256 do arquivo, motivo de rebaixamento), `rating_inputs_json` (entradas do modelo), atributos extras e `attributes_complete`. |
| Revisão de importação | `card_import_reviews` | Linhas que não puderam ser ligadas com segurança a um jogador (só nome, ambíguo, não encontrado). Resolvidas por ligação manual ou ignoradas. |
| CardRarity | `card_rarities` | Catálogo configurável: raridades do futebol (42) e tiers do basquete (16). Edições do usuário nunca são sobrescritas. |
| Promotion | `promotions` | Evento que gera cartas de uma raridade numa temporada. |
| Season | `seasons` | Uma atual por esporte (índice único parcial). `config_json.tier_overrides` ajusta os overalls de tier por temporada. |
| Collection | `user_cards` + `user_card_discoveries` | Cópias possuídas + histórico do que já foi obtido (% de conclusão). |
| Pack | `pack_definitions`, `user_packs`, `pack_openings` | Probabilidades em `slots_json`, abertura com seed e histórico completo. |
| Draft | `drafts` | Solo ou em sala, com seed (mesmas condições para todos). |
| Squad | `squads` | Formação, titulares e reservas. Uma ativa por esporte. |
| Challenge | `challenges`, `challenge_completions` | Requisitos e recompensas em JSON. |
| User | `users`, `sessions`, `user_progress` | PIN com hash scrypt. O token de sessão é guardado só como hash. Moedas, XP e nível são **separados por esporte**. |
| Room | `rooms`, `room_members` | Código curto, limite de jogadores, prontidão, conexão e `state_version` para reconexão. |
| Match | `matches` | Participantes, resultado e seed (reprodutível). |
| Trade | `trades` | Oferta e pedido (cartas + moedas), status e histórico. |
| Statistics | `user_statistics` (do app), `player_season_stats` (reais, por fonte) | |
| Atualização | `sync_runs`, `change_log`, `data_sources` | Cada importação registra início/fim/estatísticas e cada campo alterado (valor antigo → novo, fonte). `data_sources.kind` separa dados abertos, oficiais, comunitários, de API comercial, do projeto (estimados) e do usuário. |
| Imagens | `player_images`, `image_rejections` | Versão, licença (nome, código, URL), autor, crédito, SHA-1 da fonte, SHA-256 local e caminho. Uma versão atual por jogador. Arquivos recusados ficam registrados com o motivo. |
| Progressão | `missions`, `user_missions`, `achievements`, `user_achievements` | |
| Evoluções | `card_evolutions`, `user_evolutions`, `evolution_history` | A carta original é preservada. |

## Regras garantidas pelo banco (testadas)

- Cartas são imutáveis e não podem ser apagadas.
- Carta, jogador, raridade e temporada precisam ser do mesmo esporte.
- Moedas nunca ficam negativas.
- Só uma temporada atual por esporte e um elenco ativo por usuário e esporte.
- Toda carta recebida é registrada em "descobertas" (base do % de coleção).
- Usuário de troca ≠ usuário de destino.
- Carta `official` exige URL de evidência num domínio oficial (nba.2k.com, 2k.com, take2games.com, ea.com); sem isso o código grava `user` e registra o motivo. Carta `project` exige todos os atributos.
