# Status de desenvolvimento

Última atualização: 10/12/2026 — **Fases 1 e 2 concluídas**. Próxima: Fase 3 (sistema de cartas e raridades).

Documentos: [Arquitetura](docs/ARCHITECTURE.md) · [Roadmap, critérios e riscos](docs/ROADMAP.md) · [Fontes de dados](docs/DATA_SOURCES.md) · [Abertura de pacotes](docs/PACK_OPENING_SPEC.md)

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

## Em desenvolvimento
- Nada em andamento. A Fase 3 começa na próxima etapa.

## Fila (pedidos registrados, ainda não implementados)
- **Abertura cinematográfica de pacotes** (pedido de 10/12/2026, com vídeo de referência). Vídeo analisado quadro a quadro; sequência, tempos e especificação em [docs/PACK_OPENING_SPEC.md](docs/PACK_OPENING_SPEC.md). Implementação: visual e perfis de efeito na Fase 4; abertura, pick e integração com a coleção na Fase 5. O mesmo vídeo trouxe observações do Draft e da partida simulada (Fase 6).

## Pendentes
- Fase 3 — Modelo de overall, geração de cartas, promoções, lendas, Evoluções e **importação de cartas com ratings originais (CSV/JSON)**, separando oficial 2K, comunitário e estimado.
- Fase 4 — Visual das cartas e telas.
- Fase 5 — Pacotes e coleção.
- Fases 6 e 7 — Draft e Squad Builder (futebol e basquete).
- Fase 8 — Fatal e Desafios.
- Fase 9 — Multiplayer (salas, draft, fatal, trocas, reconexão).
- Fase 10 — Progressão (missões, conquistas, níveis).
- Fase 11 — Testes de ponta a ponta.
- Fase 12 — Instalador Windows.

Tabelas já criadas mas **sem lógica ainda** (implementadas nas fases indicadas): `promotions` (3), `card_evolutions`/`user_evolutions`/`evolution_history` (3), `pack_definitions`/`user_packs`/`pack_openings` (5), `squads`/`drafts`/`matches` (6–7), `challenges` (8), `rooms`/`room_members`/`trades` (9), `missions`/`achievements` (10).

## Problemas conhecidos / limitações
- **Ratings oficiais da 2K/EA não são coletados automaticamente.** O 2kdb.net (Cloudflare) e o 2kfilmroom.com (Vercel Security Checkpoint) bloqueiam acesso automatizado; a proteção não será contornada. O 2kmtkaku.com é comunitário e não tem API documentada. A página oficial de ratings da 2K está sob os termos da Take-Two. Alternativa planejada na Fase 3: importar cartas por CSV/JSON preservando os valores originais e a origem. O modelo KJH só preenche, marcado como estimado, quem não tiver carta importada. Detalhes em [DATA_SOURCES.md](docs/DATA_SOURCES.md).
- **Contagem de clubes de algumas ligas fica abaixo da real**, porque vem das listas de membros do Wikidata: Saudi Pro League 15/18, Liga MX 16/18, Süper Lig 16/18, Liga Portugal 17/18, Championship 23/24. A Scottish Premiership aparece com 13 (inclui o Livingston). Correção futura: completar pelas tabelas de temporada da Wikipédia.
- 27 clubes sem elenco legível na Wikipédia usam os vínculos do Wikidata, que podem estar desatualizados. 295 nomes de elencos não foram ligados a um item do Wikidata e ficaram de fora; não há jogador inventado para preencher.
- 184 clubes ficaram com a liga "não verificada" porque a predefinição da Wikipédia ainda estava na temporada 2025–26. Eles não são descartados.
- 10 jogadores de futebol e 1 de basquete sem posição na fonte.
- O clube atual segue a Wikipédia na data da importação. Exemplo: em 10/12/2026 o LeBron James aparece no Philadelphia 76ers porque é o que diz a predefinição "Philadelphia 76ers roster". O registro guarda a página de origem.
- Desta máquina, a API do Wikipedia (`api.php`) e a do Wikidata (fora do SPARQL) respondem 429. O importador usa o SPARQL e o wikitexto bruto (`index.php?action=raw`), que funcionam. O Commons respondeu 429 nos primeiros testes e funcionou depois (5 fotos baixadas).
- O sql.js mantém o banco em memória: adequado para o volume previsto (dezenas de milhares de cartas). Ver risco R4.
- O repositório GitHub (agora `carlosealmeida-byte/kjhfutbaska`) está **público**. Recomenda-se torná-lo privado. O branch padrão ainda tem o conteúdo antigo; o trabalho está no branch `claude/affectionate-fermat-8l9h1y`.

## Testes realizados
`npm test` → **54 testes, 54 passando** (Node 22). Fase 1 (30) e Fase 2 (24):
- Adaptador: persistência e recarga, salvamento automático, chaves estrangeiras após salvar, rollback, savepoint, parâmetros, recusa de transação assíncrona.
- Schema: todas as tabelas, idempotência, contagem e ordem do catálogo, preservação de edições, nova categoria, tiers por overall com ajuste por temporada, temporada atual única.
- Jogadores e cartas: várias versões por jogador, imutabilidade, proibição de apagar, nova versão preserva a original, isolamento de esporte, validação de atributos (linha, goleiro, 21 do basquete), histórico de alterações com fonte, desativação, detalhes por esporte, origem obrigatória, estatísticas por temporada.
- Usuários e coleção: PIN em hash, login, sessão e logout, nomes únicos, progressão independente, moedas não negativas, estatísticas, cópias, duplicadas, novas, % de conclusão, persistência em disco entre execuções.
- Servidor: health, raridades, fontes, 404 e 405.

- Importação (sem rede, com fixtures sintéticas no formato do SPARQL, do Commons e do wikitexto): posições, clube atual (empréstimo, base, vínculo antigo, registro parado), snapshot determinístico, inserção/reimportação/transferência/desativação/reativação com `change_log`, carta preservada após desativação, snapshot inválido sem gravar, elencos NBA e de clubes, queda para o Wikidata quando a página falha, liga pela infobox (com temporada antiga ignorada), licenças aceitas e rejeitadas, versão de foto por hash, CSV (aspas, `;`, CRLF, validação, tudo ou nada, licença obrigatória), seed só com banco vazio, atualização única por vez, falha registrada sem alterar dados, atualização automática, API pública e de administração, bloqueio de conexões não locais.

Verificação manual (10/12/2026):
- Fase 1: `db:migrate`, `db:status` e `npm start` com `curl` em `/api/health` e `/api/basketball/rarities`. O banco foi gravado no desligamento (SIGTERM).
- Fase 2: importação real de futebol (443 s, com cache) e de basquete. Banco novo + `npm start`: o seed foi aplicado (7.666 + 652 jogadores), e `/api/football/players?q=Saliba`, `/api/basketball/players?q=LeBron` e `/api/players/:id` responderam. `snapshot-apply` do mesmo seed: 0 inseridos, 0 alterados, 7.666 inalterados. `images basketball --limit 5`: 5 fotos baixadas (CC BY-SA 2.0/4.0); na segunda vez, 5 sem mudança; `/api/images/5` entregou o JPEG com cabeçalhos de licença e autor.

## Próximas tarefas (Fase 3)
1. Modelo KJH de overall com pesos por posição (futebol: 6 atributos; basquete: 21 atributos e badges), documentado e reproduzível, sempre marcado como estimado.
2. Importador de cartas CSV/JSON com mapeamento de colunas: overall, atributos e badges originais, tier/série, fonte, classe (oficial/comunitária/usuário), versão do jogo e datas. Ligação carta → jogador por nome + nascimento/altura/time, com fila de revisão.
3. Geração das cartas base da temporada; versões por promoção; lendas; tiers do basquete.
4. Evoluções (elegibilidade, requisitos, níveis, histórico) criando nova carta sem alterar a original.
5. API e testes: distribuição de overall por percentis, temporada nova sem mexer nas cartas antigas, oficial/comunitário/estimado separados.
