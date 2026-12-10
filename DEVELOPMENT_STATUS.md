# Status de desenvolvimento

Última atualização: 10/12/2026 — **Fases 1, 2 e 3 concluídas**. Próxima: Fase 4 (visual das cartas e telas).

Documentos: [Arquitetura](docs/ARCHITECTURE.md) · [Roadmap, critérios e riscos](docs/ROADMAP.md) · [Fontes de dados](docs/DATA_SOURCES.md) · [Modelo de rating](docs/RATING_MODEL.md) · [Abertura de pacotes](docs/PACK_OPENING_SPEC.md)

## Funcionalidades concluídas

**Fase 1 — Arquitetura e banco de dados**
- Stack definida e justificada: Electron + Node.js + SQLite (sql.js) + WebSocket + interface sem bundler.
- Adaptador SQLite com gravação atômica em disco (temporário + rename), salvamento automático, transações aninhadas e chaves estrangeiras.
- Migrations versionadas e idempotentes. Schema com todas as entidades da seção 12 e as de apoio (40 tabelas de domínio).
- Regras no banco: cartas imutáveis e não apagáveis, esportes isolados, moedas ≥ 0, uma temporada atual por esporte, descoberta automática de cartas.
- Catálogo configurável: 42 raridades de futebol (base, lendas, desempenho, eventos) e 16 tiers de basquete com overall de referência. Permite criar categorias novas. O sync nunca sobrescreve edições. Os overalls dos tiers são ajustáveis por temporada.
- Atributos e posições: 6+6 do futebol (linha e goleiro) e os 21 atributos do basquete. Toda carta é validada contra eles.
- Repositórios: catálogo/temporadas, jogadores (upsert por fonte com histórico de alterações, desativação sem apagar, detalhes por esporte, estatísticas por temporada), cartas (versões, nova versão a partir de outra), usuários (PIN em hash scrypt, sessões em hash, progressão por esporte), coleção (cópias, duplicadas, novas, % de conclusão), sincronizações e configurações.
- Servidor HTTP mínimo: `/api/health`, `/api/:sport/rarities`, `/api/:sport/seasons`, `/api/sources`.
- CLI: `npm run db:migrate`, `npm run db:status`.
- Estudo de viabilidade das fontes com consultas reais ao Wikidata (ver DATA_SOURCES.md).

**Fase 2 — Importadores e atualização**
- Importador Wikidata (SPARQL, CC0) com cliente HTTP próprio: intervalo entre requisições, retry com backoff, User-Agent genérico (sem dados pessoais) e cache em disco. Ligas configuráveis em `server/catalog/import.json`.
- Futebol: 16 ligas (Premier League, LaLiga, Serie A, Bundesliga, Ligue 1, Liga Portugal, Eredivisie, Brasileirão, Pro League, Süper Lig, Argentina, Saudi Pro League, MLS, Liga MX, Championship, Scottish Premiership). **304 times, 7.540 jogadores atuais e 126 lendas.**
- NBA: **30/30 elencos, 524 jogadores atuais e 128 lendas.**
- Clube atual: lido dos elencos da Wikipédia em inglês (predefinições `<Time> roster` da NBA; seção "Current squad" dos clubes; CC BY-SA 4.0, creditado no snapshot). Quando a página falha ou não tem elenco legível, o importador usa os vínculos do Wikidata, com regras de empréstimo, categoria de base, vínculo sem data e registro parado.
- Liga atual conferida na infobox do clube (predefinição "football updater" do país). A conferência só vale quando a predefinição já está na temporada vigente: em 10/12/2026 a inglesa ainda apontava para 2025–26, então esses clubes ficam como "não verificados" em vez de mudar de liga.
- Lendas: jogadores aposentados com muitos artigos na Wikipédia que jogaram em clubes das ligas importadas. As ligas configuradas são masculinas, então jogadoras ficam fora; falecidos não entram como jogadores atuais.
- Aplicação de snapshot em uma transação com `sync_runs` e `change_log`. Reimportação sem mudanças = 0 alterações. Quem sai da fonte é desativado, nunca apagado, e as cartas continuam. Volta à liga = reativação registrada.
- Fotos do Wikimedia Commons: lista branca de licenças livres (CC0, domínio público, CC BY, CC BY-SA), rejeição registrada de NC/ND/uso justo/sem licença, autor e atribuição gravados, miniatura de 480 px, versão por SHA-1, arquivos em `data/images/`. Rota `/api/images/:id` com cabeçalhos de licença e autor.
- Importador CSV/JSON de jogadores com fonte declarada pelo usuário (id, nome, licença, classe), validação, "tudo ou nada" e idempotência.
- Classe de cada fonte em `data_sources.kind`: `open_data`, `official`, `community`, `commercial_api`, `project`, `user`.
- Atualização manual (CLI `npm run import -- …` e `POST /api/admin/sync`) e automática (intervalo de 6 a 720 h, desligada por padrão). Rotas de administração só aceitam conexões locais. Uma atualização por vez (409 se já houver outra).
- Seed offline versionado: `seed/football.wikidata.json` (4,2 MB) e `seed/basketball.wikidata.json` (0,4 MB), aplicados automaticamente no primeiro `npm start` com banco vazio. Fotos não entram no repositório.
- API pública: `/api/:sport/teams`, `/api/:sport/players` (busca e paginação), `/api/players/:id` (fonte, crédito da foto, histórico), `/api/sources`.

**Fase 3 — Sistema de cartas e raridades**
- **Investigação das fontes de dados do NBA 2K** (pedido de 10/12/2026), com tabela comparativa em [DATA_SOURCES.md](docs/DATA_SOURCES.md#investigação-ampliada-10122026). Resumo:
  - Não existe API pública nem exportação documentada da 2K. A página oficial de ratings existe, mas os termos da Take-Two (§6.4) proíbem coleta por robôs.
  - 2kdb, 2kratings e 2kfilmroom bloqueiam robôs (Cloudflare/Vercel). Nada foi contornado.
  - Datasets públicos: o repositório `ftao88332-web/2kcn` publica um JSON com ~1.470 cartas do 2K27 (41 atributos, badges com nível, tier, coleção), atualizado 2×/dia, **sem licença**, extraído do 2kdb. O dataset do Kaggle (NBA 2K25, ~1.040 linhas, badges) vem do 2kratings. Nenhum dos dois é oficial; nenhum entra no repositório.
  - Decisão: importação de cartas CSV/JSON (com presets para esses dois formatos) + cadastro manual, com origem e evidência registradas. O uso de bases comunitárias é decisão do usuário, e elas entram sempre como "comunidade".
- **Modelo de rating KJH (`kjh-v1`)**, documentado em [RATING_MODEL.md](docs/RATING_MODEL.md): overall por liga, notoriedade, idade e posição; atributos (6+6 no futebol, 21 no basquete) coerentes com o overall; 14 badges com nomes próprios. Parâmetros em `server/catalog/rating-model.json`. Sempre marcado como estimado.
- **Cartas base da temporada:** 7.656 de futebol (Bronze/Prata/Ouro + 120 lendas Ídolo/Herói) e 651 de basquete (tiers pelo overall). São geradas no primeiro `npm start` e depois de cada atualização de jogadores.
- **Versionamento sem sobrescrever:** mudança relevante (overall ±2, posição, time ou raridade) cria uma nova versão, e a antiga é marcada `superseded_by` e sai dos pacotes. Jogador desativado: a carta sai dos pacotes e continua na coleção. Temporada nova: cartas novas, e as antigas ficam intactas.
- **Classes de origem por carta:** `project` (estimado KJH), `official`, `community` e `user`.
  - `official` só com URL de evidência num domínio oficial (nba.2k.com, 2k.com, take2games.com, ea.com). Sem ela, a carta vira `user`, com o pedido original (`requested_origin`) e o motivo gravados.
  - A planilha inteira marcada "oficial" sem evidência é rebaixada (verificado com 349 linhas reais).
- **Importação de cartas CSV/JSON:**
  - Overall, atributos (completos ou parciais) e badges são gravados como vieram, junto com série, tier da fonte, versão do jogo, datas, URL de evidência e SHA-256 do arquivo.
  - Presets: `generic`, `2kcn` e `2kratings_csv`. Mapeamento de colunas configurável (`columns` / `--map`).
  - Tudo ou nada (ou `allowPartial`). Reimportar igual não muda nada; valores novos geram nova versão.
- **Ligação segura carta → jogador:** por `player_id`, pelo id externo, ou pelo nome confirmado por data de nascimento, time ou altura (±3 cm). Só o nome, homônimo ou jogador não encontrado vão para a **fila de revisão** (`card_import_reviews`): ligar ou ignorar.
- **Cadastro manual** de uma carta (`POST /api/admin/cards/manual`), com as mesmas regras de origem.
- **Promoções:** seleção configurável (jogadores, posições, ligas, nações, times, origens, faixa de overall, lendas, top N), bônus de atributos e idempotência. A carta nova aponta para a base. Só usa cartas com todos os atributos, porque o bônus não inventa atributos que a fonte não trouxe.
- **Evoluções:** 4 padrão (2 por esporte) em `server/catalog/evolutions.json`; elegibilidade, níveis com tarefas por métrica, nova carta por nível (original preservada), histórico, bloqueio da carta durante a evolução e cancelamento.
- **API:**
  - Pública: `/api/:sport/cards` (filtros), `/api/cards/:id` (rótulo de origem, evidência, versões anteriores) e `/api/:sport/evolutions`. `/api/players/:id` passou a listar as cartas.
  - Admin (só local): `cards/generate`, `cards/import`, `cards/manual`, `cards/reviews`, `promotions` (criar, listar, aplicar).
- **CLI:** `cards generate|import|stats|reviews|review-link|review-ignore`, `promo list|apply`.

## Em desenvolvimento
- Nada em andamento. A Fase 4 começa na próxima etapa.

## Fila (pedidos registrados, ainda não implementados)
- **Abertura cinematográfica de pacotes** (pedido de 10/12/2026, com vídeo de referência). Vídeo analisado quadro a quadro; sequência, tempos e especificação em [docs/PACK_OPENING_SPEC.md](docs/PACK_OPENING_SPEC.md). Implementação: visual e perfis de efeito na Fase 4; abertura, pick e integração com a coleção na Fase 5. O mesmo vídeo trouxe observações do Draft e da partida simulada (Fase 6).

## O que ficou de fora da Fase 3 (para revisar)
- **Imagens de cartas da 2K/EA não são importadas.** O roadmap previa "imagem da carta só com permissão declarada", mas nenhuma fonte encontrada dá essa permissão. As cartas usam o visual próprio (Fase 4) e as fotos livres do Commons.
- **Rotas de Evolução do usuário** (iniciar, progresso, cancelar) existem só no código e nos testes. As rotas HTTP entram com o login na interface (Fase 5), porque ainda não há sessão de usuário na API.
- **Métricas das Evoluções** (partidas, gols, vitórias…) só serão alimentadas pelos modos de jogo (Fases 6–8).
- **Interface** de revisão, de cadastro manual e da carta com o rótulo de origem: Fase 4. Por enquanto só API e CLI.
- **Variantes holo/prisma** do futebol e as raridades de evento não são geradas automaticamente. Elas nascem de promoções criadas pelo usuário (API), com nomes e regras configuráveis.
- **WNBA não é suportada.** Na importação de teste do 2kcn, 223 cartas da WNBA foram para a fila de revisão como "não encontrado".
- **Tier numérico do 2kdb** (4–21) não tem correspondência documentada. Ele fica registrado como `source_tier`, e a raridade sai do overall. Nada é chutado.
- **Teste real com o JSON do 2kcn (só local, nada versionado):** 755 cartas ligadas (649 por nome+time, 106 por nome+altura) e 713 para revisão (699 não encontradas, 13 só pelo nome, 1 ambígua). Reimportar: 0 mudanças.
- **Modelo KJH:** mede notoriedade, não desempenho. Revelações recentes ficam baixas, e a posição segue o Wikidata (ex.: LeBron James como armador). Ver limitações em RATING_MODEL.md.

## Pendentes
- Fase 4 — Visual das cartas e telas.
- Fase 5 — Pacotes e coleção.
- Fases 6 e 7 — Draft e Squad Builder (futebol e basquete).
- Fase 8 — Fatal e Desafios.
- Fase 9 — Multiplayer (salas, draft, fatal, trocas, reconexão).
- Fase 10 — Progressão (missões, conquistas, níveis).
- Fase 11 — Testes de ponta a ponta.
- Fase 12 — Instalador Windows.

Tabelas já criadas mas **sem lógica ainda** (implementadas nas fases indicadas): `pack_definitions`/`user_packs`/`pack_openings` (5), `squads`/`drafts`/`matches` (6–7), `challenges` (8), `rooms`/`room_members`/`trades` (9), `missions`/`achievements` (10).

## Problemas conhecidos / limitações
- **Ratings oficiais da 2K/EA não são coletados automaticamente.** Não há API pública; os termos da Take-Two proíbem robôs na página oficial; o 2kdb, o 2kratings e o 2kfilmroom bloqueiam acesso automatizado, e a proteção não será contornada. Alternativa implementada: importação de cartas CSV/JSON e cadastro manual, preservando os valores e a origem. Todo jogador tem também a carta estimada pelo modelo KJH, sempre marcada como estimada. Detalhes em [DATA_SOURCES.md](docs/DATA_SOURCES.md).
- **Contagem de clubes de algumas ligas fica abaixo da real**, porque vem das listas de membros do Wikidata: Saudi Pro League 15/18, Liga MX 16/18, Süper Lig 16/18, Liga Portugal 17/18, Championship 23/24. A Scottish Premiership aparece com 13 (inclui o Livingston). Correção futura: completar pelas tabelas de temporada da Wikipédia.
- 27 clubes sem elenco legível na Wikipédia usam os vínculos do Wikidata, que podem estar desatualizados. 295 nomes de elencos não foram ligados a um item do Wikidata e ficaram de fora; não há jogador inventado para preencher.
- 184 clubes ficaram com a liga "não verificada" porque a predefinição da Wikipédia ainda estava na temporada 2025–26. Eles não são descartados.
- 10 jogadores de futebol e 1 de basquete sem posição na fonte.
- O clube atual segue a Wikipédia na data da importação. Exemplo: em 10/12/2026 o LeBron James aparece no Philadelphia 76ers porque é o que diz a predefinição "Philadelphia 76ers roster". O registro guarda a página de origem.
- Desta máquina, a API do Wikipedia (`api.php`) e a do Wikidata (fora do SPARQL) respondem 429. O importador usa o SPARQL e o wikitexto bruto (`index.php?action=raw`), que funcionam. O Commons respondeu 429 nos primeiros testes e funcionou depois (5 fotos baixadas).
- O sql.js mantém o banco em memória: adequado para o volume previsto (dezenas de milhares de cartas). Ver risco R4.
- O repositório GitHub (`carlosealmeida-byte/kjhfutbaska`) está **público**. Recomenda-se torná-lo privado.
- **GitHub sem conteúdo do GTA:** o histórico foi refeito do zero, a pedido do usuário e sem backup. Os branches `main`, `claude/affectionate-fermat-8l9h1y` e `claude/vibrant-einstein-e44g9e` (o antigo padrão) têm só o KJH FUT BASKA. **Pendente, manual:** em GitHub → Settings → Branches, trocar o branch padrão para `main`. A ferramenta de automação não tem permissão para mudar configurações do repositório. Depois disso, `claude/vibrant-einstein-e44g9e` pode ser apagado.

## Testes realizados
`npm test` → **67 testes, 67 passando** (Node 22). Fase 1 (30), Fase 2 (24) e Fase 3 (13):
- Adaptador: persistência e recarga, salvamento automático, chaves estrangeiras após salvar, rollback, savepoint, parâmetros, recusa de transação assíncrona.
- Schema: todas as tabelas, idempotência, contagem e ordem do catálogo, preservação de edições, nova categoria, tiers por overall com ajuste por temporada, temporada atual única.
- Jogadores e cartas: várias versões por jogador, imutabilidade, proibição de apagar, nova versão preserva a original, isolamento de esporte, validação de atributos (linha, goleiro, 21 do basquete), histórico de alterações com fonte, desativação, detalhes por esporte, origem obrigatória, estatísticas por temporada.
- Usuários e coleção: PIN em hash, login, sessão e logout, nomes únicos, progressão independente, moedas não negativas, estatísticas, cópias, duplicadas, novas, % de conclusão, persistência em disco entre execuções.
- Servidor: health, raridades, fontes, 404 e 405.

- Importação (sem rede, com fixtures sintéticas no formato do SPARQL, do Commons e do wikitexto): posições, clube atual (empréstimo, base, vínculo antigo, registro parado), snapshot determinístico, inserção/reimportação/transferência/desativação/reativação com `change_log`, carta preservada após desativação, snapshot inválido sem gravar, elencos NBA e de clubes, queda para o Wikidata quando a página falha, liga pela infobox (com temporada antiga ignorada), licenças aceitas e rejeitadas, versão de foto por hash, CSV (aspas, `;`, CRLF, validação, tudo ou nada, licença obrigatória), seed só com banco vazio, atualização única por vez, falha registrada sem alterar dados, atualização automática, API pública e de administração, bloqueio de conexões não locais.

- Cartas (dados sintéticos "Teste", mais o seed real do basquete só para a distribuição):
  - Modelo determinístico e dentro dos limites; overall = média ponderada dos atributos.
  - Geração idempotente; revisão cria nova versão e preserva a antiga; desativação tira a carta dos pacotes; temporada nova não mexe nas antigas.
  - Importação CSV preserva valores, fonte, classe, versão do jogo e evidência; reimportação versiona.
  - Rebaixamento de "oficial" sem evidência (ou com domínio parecido, mas falso); oficial aceito com URL do nba.2k.com.
  - Fila de revisão (só nome, homônimo, não encontrado; ligar e ignorar; sem duplicar).
  - Presets 2kcn e 2kratings_csv; mapeamento de colunas; tudo ou nada.
  - Promoção idempotente e sem cartas parciais; evolução em 2 níveis com histórico e desbloqueio.
  - API separando origens; distribuição de percentis no seed real.

Verificação manual (10/12/2026):
- Fase 1: `db:migrate`, `db:status` e `npm start` com `curl` em `/api/health` e `/api/basketball/rarities`. O banco foi gravado no desligamento (SIGTERM).
- Fase 2: importação real de futebol (443 s, com cache) e de basquete. Banco novo + `npm start`: o seed foi aplicado (7.666 + 652 jogadores), e `/api/football/players?q=Saliba`, `/api/basketball/players?q=LeBron` e `/api/players/:id` responderam. `snapshot-apply` do mesmo seed: 0 inseridos, 0 alterados, 7.666 inalterados. `images basketball --limit 5`: 5 fotos baixadas (CC BY-SA 2.0/4.0); na segunda vez, 5 sem mudança; `/api/images/5` entregou o JPEG com cabeçalhos de licença e autor.

- Fase 3: banco novo + `npm start` gerou 7.656 + 651 cartas. `/api/football/cards`, `/api/basketball/cards?min=85`, `/api/cards/:id` e `/api/players/:id` responderam com o rótulo de origem. O cadastro manual "oficial" sem evidência foi gravado como "digitado pelo usuário"; com a URL do nba.2k.com, como oficial. A promoção de teste (top 5) criou 5 cartas e, na segunda aplicação, 0.

## Próximas tarefas (Fase 4)
1. Componente de carta com materiais por raridade/tier (CSS/SVG próprios), foto do Commons integrada e crédito, fallback sem foto, **rótulo de origem** visível.
2. Perfis de efeito por raridade (`reveal-profiles.json`) para a abertura de pacotes.
3. Telas: seleção de esporte, galeria de raridades, detalhe da carta com versões; revisão de importação e cadastro manual.
4. Capturas por Playwright das 58 raridades/tiers e medição de 60 fps com 200 cartas.
