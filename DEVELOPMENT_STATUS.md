# Status de desenvolvimento

Última atualização: 10/12/2026 — **Fase 1 concluída**. Próxima: Fase 2.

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

## Em desenvolvimento
- Nada em andamento. A Fase 2 começa na próxima etapa.

## Fila (pedidos registrados, ainda não implementados)
- **Abertura cinematográfica de pacotes** (pedido de 10/12/2026, com vídeo de referência). Vídeo analisado quadro a quadro; sequência, tempos e especificação em [docs/PACK_OPENING_SPEC.md](docs/PACK_OPENING_SPEC.md). Implementação: visual e perfis de efeito na Fase 4; abertura, pick e integração com a coleção na Fase 5. O mesmo vídeo trouxe observações do Draft e da partida simulada (Fase 6).

## Pendentes
- Fase 2 — Importadores (Wikidata, fotos do Commons, CSV) e atualização manual/automática.
- Fase 3 — Modelo de overall, geração de cartas, promoções, lendas, Evoluções.
- Fase 4 — Visual das cartas e telas.
- Fase 5 — Pacotes e coleção.
- Fases 6 e 7 — Draft e Squad Builder (futebol e basquete).
- Fase 8 — Fatal e Desafios.
- Fase 9 — Multiplayer (salas, draft, fatal, trocas, reconexão).
- Fase 10 — Progressão (missões, conquistas, níveis).
- Fase 11 — Testes de ponta a ponta.
- Fase 12 — Instalador Windows.

Tabelas já criadas mas **sem lógica ainda** (implementadas nas fases indicadas): `promotions` (3), `card_evolutions`/`user_evolutions`/`evolution_history` (3), `pack_definitions`/`user_packs`/`pack_openings` (5), `squads`/`drafts`/`matches` (6–7), `challenges` (8), `rooms`/`room_members`/`trades` (9), `missions`/`achievements` (10), `player_images` (2).

## Problemas conhecidos / limitações
- **Overall e atributos oficiais da EA/2K não serão usados:** não existe fonte autorizada gratuita. Serão derivados pelo modelo KJH e identificados como tal (Fase 3).
- O Commons limitou requisições (HTTP 429) a partir do ambiente de desenvolvimento. O download de fotos vai rodar no computador do usuário (Fase 2).
- No Wikidata, alguns jogadores têm vínculos antigos sem data de término (ex.: NBA com 987 vínculos em aberto para cerca de 30 elencos). A filtragem fica para a Fase 2.
- O sql.js mantém o banco em memória: adequado para o volume previsto (dezenas de milhares de cartas). Ver risco R4.
- O repositório GitHub está **público**. Recomenda-se torná-lo privado.

## Testes realizados
`npm test` → **30 testes, 30 passando** (Node 22):
- Adaptador: persistência e recarga, salvamento automático, chaves estrangeiras após salvar, rollback, savepoint, parâmetros, recusa de transação assíncrona.
- Schema: todas as tabelas, idempotência, contagem e ordem do catálogo, preservação de edições, nova categoria, tiers por overall com ajuste por temporada, temporada atual única.
- Jogadores e cartas: várias versões por jogador, imutabilidade, proibição de apagar, nova versão preserva a original, isolamento de esporte, validação de atributos (linha, goleiro, 21 do basquete), histórico de alterações com fonte, desativação, detalhes por esporte, origem obrigatória, estatísticas por temporada.
- Usuários e coleção: PIN em hash, login, sessão e logout, nomes únicos, progressão independente, moedas não negativas, estatísticas, cópias, duplicadas, novas, % de conclusão, persistência em disco entre execuções.
- Servidor: health, raridades, fontes, 404 e 405.

Verificação manual: `db:migrate` + `db:status` + `npm start` com `curl` em `/api/health` e `/api/basketball/rarities`. O banco foi gravado no desligamento (SIGTERM).

## Próximas tarefas (Fase 2)
1. Mapear as ligas de futebol (IDs do Wikidata) e a estratégia de filtro de vínculos atuais.
2. Importador Wikidata com consultas paginadas, cache de respostas, User-Agent e retry com backoff.
3. Nações, ligas e times. Jogadores com `change_log` por execução e desativação de quem saiu.
4. Fotos do Commons: metadados de licença, lista de licenças aceitas, download de miniatura, hash, versão e cache.
5. Importador CSV/JSON com validação e declaração de licença.
6. Atualização manual (CLI + API) e automática (intervalo configurável), com registro em `sync_runs`.
7. Snapshot CC0 versionado para uso offline.
8. Testes com fixtures gravadas (sem rede na CI).
