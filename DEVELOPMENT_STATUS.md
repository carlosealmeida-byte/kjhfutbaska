# Status de desenvolvimento — Draft Rivals

O jogo se chama **Draft Rivals** desde 15/12/2026 (antes KJH FUT BASKA; o repositório continua `kjhfutbaska`).

Última atualização: 15/12/2026. **Roteiro original (Fases 1 a 13) feito.** Começou o **plano de evolução** (auditoria → direção visual → interface → integração de imagens → modos de jogo e economia → testes → refinamento): feitas a auditoria e a instalação de skills/agentes; a **direção visual (Etapa 2) foi aprovada**, com o logo **Duelo**, e a **extensão "Baixar Cartas" entrou no projeto**; o resto está em "Próximas tarefas". O jogo **não está "terminado"**.

Documentos: [Mapa técnico](docs/MAPA_TECNICO.md) · [Auditoria](docs/auditoria/FASE1_AUDITORIA.md) · [Direção visual (proposta)](docs/design/FASE2_DIRECAO_VISUAL.md) · [Skills e agentes](docs/auditoria/SKILLS_E_AGENTES.md) · [Arquitetura](docs/ARCHITECTURE.md) · [Roadmap, critérios e riscos](docs/ROADMAP.md) · [Fontes de dados](docs/DATA_SOURCES.md) · [Modelo de rating](docs/RATING_MODEL.md) · [Abertura de pacotes](docs/PACK_OPENING_SPEC.md) · [Jogar com amigos](docs/MULTIPLAYER.md)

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

**Fase 4 — Visual das cartas e telas**
- **Interface** (`public/`, HTML/CSS/JS puros, sem bundler), servida pelo próprio servidor em `http://localhost:7777`:
  - Seleção de esporte, com o número de jogadores e cartas de cada um.
  - Coleção de cartas: busca sem acento, filtros (raridade, origem, posição, liga, overall), ordenação e "Carregar mais".
  - Galeria das 58 raridades/tiers. Clicar abre uma vitrine com a entrada e as partículas da raridade; Esc fecha e Enter repete.
  - Detalhe da carta: rótulo de origem com fonte e evidência, atributos agrupados, insígnias, crédito da foto, entradas do modelo KJH, versões anteriores e outras cartas do jogador.
  - Importação CSV/JSON, cadastro manual e botão "Gerar / atualizar agora".
  - Fila de revisão: ligar a um candidato, buscar outro jogador ou ignorar.
- **Carta:** desenho próprio feito só com CSS (sem imagens de terceiros).
  - Futebol: octógono alongado.
  - Basquete: corte diagonal, overall em hexágono, faixa vertical do tier e faixa do nome inclinada.
  - 29 padrões de material (metal escovado, holográfico, prisma, mármore, carbono, gema, diamante, galáxia, pixel, lava, pérola, kintsugi...).
  - Brilho que segue o mouse e inclinação 3D, com um só ouvinte e `requestAnimationFrame`.
  - Camada animada só na carta sob o mouse ou em destaque.
  - 12 animações de entrada e partículas em um único canvas com pool de objetos.
  - Respeita "reduzir movimento" do sistema.
- **Foto:** só do Commons, com licença verificada e crédito na carta (autor + licença) e no detalhe (com links). Recebe máscara degradê e duotone opcional por raridade. Sem foto, a carta usa uma silhueta SVG própria.
- **Perfis de efeito** (`public/config/reveal-profiles.json`): um por raridade/tier (58), com herança por `extends`. Cada perfil define cores, luz, partículas, brilho, fundo, entrada, revelação, som, intensidade, tempos, walkout e filtro da foto. A Fase 5 usa os mesmos perfis na abertura de pacotes.
- **API:**
  - As cartas já saem prontas para exibir (`server/cards/view.js`): raridade e visual, time com sigla e cores, liga, nação, jogador e foto com crédito.
  - Novos filtros em `/api/:sport/cards`: `q`, `team`, `league`, `nation`, `position`, `sort`.
  - Novas rotas: `/api/:sport/attributes` e `/api/:sport/leagues`.
  - A busca de jogadores ignora acentos (função `kjh_norm` no SQLite).
- **Arquivos estáticos:** só tipos permitidos (html/css/js/json/svg). Rotas sem extensão caem no `index.html`. Travessia de diretório e byte nulo são recusados; cabeçalho `nosniff`.
- **Verificação visual automatizada:** `npm run test:visual` (Playwright + Chromium).

**Expansão da galeria de estilos (depois da Fase 4, direção visual de 10/12/2026)**
- **Direção:** futebol segue a linguagem visual do gênero EA SPORTS FC/FIFA (escudo, overall e posição no canto, foto à direita, 6 atributos em linha); basquete segue a do NBA 2K MyTEAM (moldura de gema, caixa do overall, placa com nome e sobrenome, insígnias). O MADFUT é referência só de mecânica e experiência. As duas identidades não se misturam. **Todos os desenhos são próprios, feitos em CSS**: nenhuma moldura, ornamento, logotipo, fonte ou imagem da EA/2K/MADFUT foi copiada ou traçada. A "cópia igual" do MADFUT foi recusada.
- **Catálogo de estilos** (`server/catalog/card-styles.json`): 90 modelos (62 futebol, 28 basquete), com os conceitos separados:
  - `kind`: raridade, lenda, promoção, tier, estilo ou série; `tier`, `rarity_id` (raridade jogável), `series`, `editions` (FC 24–26 e NBA 2K23–2K26), `template`, opções de desenho e `status` (jogável ou só galeria).
  - `reference`: conceito, fontes (oficial só para ea.com e nba.2k.com; comunidade; imagem do usuário) e evidência. Sem fonte, o texto diz "não verificada".
  - Os 42 modelos antigos do futebol foram mantidos e melhorados. Novos: raridade jogável Rumo à Glória, 3 variantes de "comum" e 16 promoções pesquisadas (só galeria). Basquete: tiers 1–9 com fonte oficial (nba.2k.com, 2K24) + 2kdb; Pixel, Magma, Pérola, Gama e Kintsugi marcados como estilo não verificado; 12 séries (Momentos, Reescrito, Mítico, GOAT, Joias…), cada uma sobre um tier.
- **API:** `GET /api/:sport/styles` junta o catálogo às raridades do banco (ativa/inativa) e acrescenta as raridades criadas pelo usuário (tipo "criada", sem referência).
- **Templates** (`public/css/templates.css` + registro `TEMPLATES` em `public/js/card.js`): futebol `fut` (escudo), `fut-arc` (arco) e `kjh-octo` (o antigo); basquete `myteam` (gema), `myteam-plate` (placa lateral) e `kjh-diag` (o antigo). 21 decorações do futebol e 11 motivos de série do basquete. O perfil de efeito define `template`, `deco`, `series` e `finish`; a Fase 5 usa o mesmo campo na abertura de pacotes.
- **Galeria:** uma amostra por modelo, agrupada, com filtros por categoria, tier, série, edição e tipo (guardados na URL). A vitrine ampliada tem opções de desenho, "Testar revelação", estática/animada, "Comparar com…", tabela (tier, raridade jogável, edições, template, efeitos) e a referência com links.
- **Perfis de efeito:** 96 (eram 58).

**Recorte, curadoria de fotos e piloto visual do basquete (pedido "Correção crítica de qualidade visual")**
- **Recorte de fundo offline:** U²-Netp (Apache-2.0, distribuído pelo rembg/MIT) via `onnxruntime-node` + `sharp` (dependências opcionais). O modelo (~4,6 MB) é baixado uma vez e conferido por SHA-256. A foto original é mantida; o recorte vai para `<arquivo>.cut.png`, e o crédito diz "fundo removido" (exigência da BY-SA de indicar alteração). Comando: `npm run import -- cutout <esporte> [--force]`.
- **Enquadramento estimado** pela caixa da máscara: corpo inteiro, meio corpo, retrato ou sem pessoa. É uma estimativa e fica marcada assim.
- **Migração 004:** `player_images` ganhou `selected_by`, `reviewed` (-1 recusada, 0 pendente, 1 aprovada), `review_note`, `framing` e `cut_metrics_json`.
- **Curadoria (CLI):**
  - `photos-audit [esporte]`: catálogo de todas as fotos (jogador, origem, licença, autor, resolução, recorte, enquadramento, revisão) em `<dados>/photos-audit[-esporte].json`, com status pronta / revisar / trocar.
  - `photo-candidates <jogadorId>`: busca no Commons (categoria do jogador + busca por nome e esporte) e lista só arquivos com licença livre aceita, ordenados por indícios de foto de jogo (ação, resolução, formato vertical).
  - `photo-adopt <jogadorId> --file "Arquivo.jpg" [--by] [--note]`: baixa em 1200 px, recorta e grava como **nova versão**; a foto anterior fica no histórico. Licença fora da lista é recusada.
  - `photo-review <imagemId> --ok|--reject [--note]`.
- **Regra das fotos:** só foto livre do jogador certo, jogando. Nenhuma arte/render do 2KDB, da 2K ou da EA. Sem foto revisada, a carta-piloto mostra "Imagem indisponível". Recortes de um esporte não são usados no outro.
- **Piloto de 5 cartas** (`#/basquete/piloto`, configuração em `public/config/pilot-basketball.json`, template `myteam-pro` em `public/js/mtpro.js`):
  - Moldura vetorial (SVG) dividida em fundo e frente, para o jogador sair por cima da moldura; selo hexagonal do overall, caixa de posição, placa de nome, marca da série e círculo do time.
  - Fundo próprio por carta (`public/js/art.js`): Pixel (pontilhado + skyline), Dark Matter (espiral), Galaxy Opal (nebulosa + flocos), Momentos (arena) e GOAT (raios + folha de ouro).
  - Cartas: Curry (Pixel), LeBron (Dark Matter), Wembanyama (Galaxy Opal), Kobe (Momentos) e Jordan (GOAT). Cada uma com foto de jogo escolhida à mão e revisada, com autor e licença na tela.
  - A página mostra a carta atual ao lado da nova.
  - Fonte condensada Barlow Condensed (SIL OFL, incluída com a licença em `public/fonts`).

**Expansão da composição em camadas para os 28 estilos do basquete (piloto aprovado pelo usuário em 11/12/2026)**
- **Padrão do basquete:** o template `myteam-pro` (composição em camadas) passou a ser o padrão dos 16 tiers e das 12 séries, nas cartas reais, na galeria e na vitrine. Os desenhos anteriores continuam como opção na vitrine e aparecem ao lado na página **Comparar visual** (`#/basquete/piloto`).
- **A especificação de cada estilo fica no perfil** (`pro` em `public/config/reveal-profiles.json`): arte de fundo, contorno, cores da moldura, selo do overall, formato da placa, ornamento, tratamento da foto e jogador de amostra. O antigo `pilot-basketball.json` foi incorporado aos perfis.
- **23 artes novas em SVG** (`public/js/art.js`), uma por estilo; um teste garante que nenhum estilo repete a arte de outro:
  - **Tiers:** chapa de ouro em chevron, lapidação esmeralda em degraus, cáusticas de safira, colunas de cristal de rubi, geodo de ametista, lapidação brilhante (diamante), vidro estilhaçado (diamante rosa), magma com brasas, nácar com pérolas, gama com arcos elétricos, kintsugi sobre ondas seigaiha e armadura de escamas (Invicto).
  - **Séries:** papel retrô com sol impresso, holofotes de palco, geometria mítica, mármore negro com veios de ouro (Série GOAT), anéis de foco, caverna com gemas, garras sobre gema, gema com linhas da quadra, art déco, mapa topográfico e confete de recompensa.
- **Moldura** (`public/js/mtpro.js`):
  - Contornos: chanfrado, em degraus, arredondado, art déco ou com entalhes.
  - Selo: hexágono, escudo, círculo ou losango.
  - Placa: chevron, reta, em arco ou em asa.
  - Ornamentos: GOAT, gema, louros, runa, déco ou estrela.
  - Tratamento da foto por variáveis CSS: luz de contorno, brilho, filtro e camada de cor.
- **Jogadores de amostra:** cada estilo mostra a carta real de um jogador com overall perto do tier, sem alterar os dados. **21 fotos de jogo novas** foram escolhidas à mão no Commons (licença livre), recortadas e revisadas uma a uma. Com as 5 do piloto, são 26 fotos aprovadas.
  - Trocas de jogador: Lillard por Donovan Mitchell e Reggie Miller por Paul Pierce, porque eles não têm foto de jogo boa no Commons.
  - O Larry Bird agora aparece jogando pelo Celtics em 1987, com corte para tirar o Dantley; antes aparecia como técnico.
- **Desempenho:** as molduras viram imagens SVG em cache, uma por estilo, como os fundos. Com SVG inline, a rolagem da grade de 200 cartas caía para 44 fps; com o cache, ficou em 54.
- **`photo-adopt --crop x,y,w,h`:** corta a foto antes de remover o fundo, para isolar o jogador quando há outra pessoa junto. O corte fica registrado na nota e nas métricas do recorte.

### Plano de evolução — Etapa 2 (direção visual), proposta de 15/12/2026
- Referências estudadas: EA FC 26, MADFUT, NBA 2K MyTEAM, sua imagem, Dribbble, Pixlpin e 60fps. Daqui não abriram o Awwwards, o site da EA e o madfut.gg (recusaram a conexão), nem o Designspells (checagem anti-robô, não contornada). Mobbin exige login para jogos. 2kdb/futbin ficaram só como fonte de fotos; Scrolltide foi descartado.
- Conceito "Noite de jogo": palco escuro, uma luz por tela (só na carta), um acento por esporte. Futebol = Estádio (verde, títulos itálicos, cortes em ângulo); Basquete = Arena (laranja, títulos retos, blocos retos).
- Paleta com contraste medido, tipografia (Barlow/Barlow Condensed, já no projeto), navegação de 6 destinos, Home, Coleção com álbum por raridade e painel de detalhe, resumo do pacote com a melhor carta em destaque.
- Protótipo com cartas e números reais: `docs/design/prototipo/fase2.html`, gerado por `npm run prototipo` (`scripts/prototipo-fase2.mjs`); 5 telas em `docs/design/fase2/`.
- IAs de UI/UX: Pixlpin MCP tem plano grátis mas precisa de conta sua; 60fps MCP (US$ 29/mês) e Mobbin MCP (conta) ficaram de fora pela regra de não depender de serviço pago.
- **Nada foi aplicado ao jogo.** Aprovados: conceito e navegação. Itálico e Pixlpin sem decisão.
- Revisão: fonte do protótipo corrigida (só ele caía em Arial; o jogo usa "KJH Cond" com todos os pesos), carteira com moeda e legenda por esporte, e 3 conceitos de logo (recomendado: "Corte").

### Pedido de 18/12/2026 (tarde): cartas sem foto e pacote Bronze vazio no futebol

- **Causa:** o tipo de carta "Raro" (a maioria dos arquivos do FC, ex.: `Aarón Escandell - 78 - Raro - 220383.webp`) não batia com nenhuma raridade e virava uma categoria própria "Raro". As cartas iam para essa categoria em vez de Bronze/Prata/Ouro, e o pacote Bronze ficava sem cartas com foto ("Não há cartas suficientes para o pacote Bronze").
- **Correção** (`server/cards/fromArt.js`): tipos comuns ("Raro", "Comum", "Ouro Raro", "Rare"…, `isBaseLabel`) vão para Bronze/Prata/Ouro pelo overall e ficam sem série. Assim não aparece mais o pacote de série "Raro".
- **Cartas já criadas com "Raro":** ganham na abertura do jogo uma versão nova na raridade certa, e as fotos passam para ela. A antiga sai dos pacotes e continua na coleção de quem já tem (cartas não são sobrescritas).
- **Tela inicial:** "Sua melhor carta" e "Últimas cartas" mostram só cartas com foto quando existe alguma. As cartas sem foto eram de aberturas antigas, de antes do "só com foto".
- **Verificação:** teste novo em `tests/cardart.test.js` (arquivo "Raro" 62 vira Bronze e entra no pacote Bronze; uma carta "Raro" antiga é corrigida uma vez só). 230 testes passam.
- **Não verificado aqui:** quantas das 9.981 fotos ligam no PC do usuário. Arquivos sem nome (ex.: `95 - 21487.png`) e jogadores fora das 16 ligas do banco continuam sem ligação.

### Pedidos de 18/12/2026: cartas 100, só jogadores com foto, importação do futebol, posições e estatísticas
- **Carta 100:**
  - o overall 100 agora é lido do nome do arquivo e do `cartas.csv` (antes, só de 40 a 99). Por isso a arte da carta 100 virava a aparência da carta normal (79);
  - artes já importadas recebem o overall pelo nome guardado e ganham a carta 100;
  - no padrão "Nome - 95 - id", o overall é o número do meio, não o id.
- **Só jogadores com foto:** no modo padrão, o esporte abre a partir de **8** jogadores com foto (antes, 30) e mostra só eles. Quem ficou em "mostrar todas" e já tem fotos suficientes volta, uma vez, para "só com foto".
- **Importação do futebol (9.981 arquivos, só uns 400 entravam):**
  - o padrão "Nome - 78 - Raro - id" não era entendido;
  - nomes de uma palavra (Abada, Pedri) nunca casavam, porque a busca só tinha nomes de 2 ou mais palavras;
  - agora o nome sai do padrão, o tipo da carta vira a categoria e há busca por sobrenome ou nome único, com desempate pelo overall;
  - numa simulação com 1.500 jogadores do jogo, as ligações foram de 727 para 1.363, todas certas;
  - jogadores de ligas que o jogo não tem continuam sem ligação.
- **Posições no basquete:** a carta joga só nas posições impressas nela. Antes, SG aceitava PG e SF, e por isso LeBron (SF/PF) entrava de SG. Sem nenhuma carta da posição (poucas fotos), o draft e a IA usam as vizinhas como último recurso.
- **Ao selecionar uma carta** (Draft e Meu time): as vagas onde ela joga acendem e as outras apagam. Trocar para uma posição em que ela não joga pede confirmação; cancelar não troca.
- **Toque longo ou botão direito** numa carta abre as estatísticas: a carta grande, as posições e todos os atributos com barras.
- **Pré-jogo:** a posição fica em vermelho quando o jogador está fora de posição. A partida guarda `in_pos` de cada titular.
- **Correções:**
  - um jogador excluído com 6 faltas podia cometer a 7ª na mesma posse;
  - sem reserva livre no rodízio, entra um titular que está descansando;
  - empate na liga de futebol ('draw') quebrava o pós-jogo, que achava que era um time;
  - a marca "><" do logo antigo no topo das telas de jogo virou o DR;
  - ícone: `build/icon.ico` com todos os tamanhos, e o instalador recria o atalho e manda o Windows redesenhar os ícones.

### Prompt Master, seções 36 e 37: testes funcionais das partidas no navegador (18/12/2026)
- **Novo:** `npm run test:partidas` (`scripts/partidas-check.mjs`; precisa do Playwright, como o e2e). Para basquete e futebol, com uma partida do motor e cartas de teste:
  - **pausar** não muda o placar nem a lista de lances;
  - **mudar a velocidade** (1x a 8x) e **ligar e desligar "só destaques"** não repetem nenhum lance; o placar do meio do jogo nunca passa do final;
  - **"simular até o fim"** termina no placar do motor, e o pós-jogo mostra o mesmo placar;
  - os **pontos ou gols dos jogadores** no pós-jogo somam o placar;
  - **"Continuar"** fecha tudo e avisa uma vez só;
  - pré-jogo, partida e pós-jogo cabem em **1280×720, 1366×768, 1600×900, 1920×1080 e 2560×1440** (seção 36);
  - **memória:** 6 partidas abertas e fechadas seguidas não deixam tela nem canvas na página, e o heap (medido depois da coleta de lixo) cresce 1,6 MB no basquete e 0,6 MB no futebol;
  - sem erros no console.
- **Bug achado e corrigido:** ligar e desligar "só destaques" podia mostrar de novo o lance em andamento. No futebol, um cartão amarelo aparecia duas vezes; a quadra tinha o mesmo risco. Agora a partida segue na etapa seguinte à já mostrada, e no campo cada lance do motor começa uma vez só.

### Prompt Master, seção 23: momentum e acontecimentos especiais (18/12/2026)
- **Durante a partida**, avisos curtos na etiqueta do placar e uma linha na lista de lances, sem pausar o jogo:
  - **basquete:** double-double e triple-double na hora em que acontecem; maior vantagem (de 10 pontos em diante, de 5 em 5); recuperação, quando o time que esteve 10 ou mais atrás empata ou vira; cesta no estouro do relógio, com a faixa "BUZZER";
  - **futebol:** pressão (3 finalizações seguidas do mesmo time em até 8 minutos, no máximo uma a cada 15 minutos); grande chance (finalização a até 11 m que não entrou); virada; hat-trick, com a faixa; defesa decisiva (de 75' em diante, com o jogo empatado ou por um gol).
- Tudo é calculado com o que já aconteceu até aquele lance, então não entrega o resultado. Refazer a linha do tempo ("só destaques") não repete aviso.
- **Já existiam:** parcial, "Muda a liderança", "Últimos 2 minutos", "Reta final", prorrogação e pênaltis.
- **Código:** `public/js/momentum.js` (puro).
- **Teste:** em 30 jogos de basquete e 60 de futebol simulados, cada aviso confere com o placar e o box até ali, e o hat-trick sai exatamente no terceiro gol.

### Prompt Master, seção 14: pré-jogo (18/12/2026)
- **Antes da quadra ou do campo** há uma apresentação com:
  - escudo (iniciais do time no corte de escudo), nome, formação e overall de cada lado;
  - comparação dos elencos em barras: overall do time, média dos titulares, média dos 3 melhores, química e reservas;
  - os titulares de cada time nas posições, com as cartas do próprio usuário;
  - o destaque de cada lado e, no basquete, as duplas do quinteto.
- **Saída:** "Iniciar partida" ou "Pular apresentação" (Enter ou Esc).
- **Desligar:** "Não mostrar esta apresentação de novo", que também fica no Perfil > Som e imagem. Com movimento reduzido, a apresentação não aparece.
- Só lê o que a partida já trouxe (`match.home/away`, `cards`, `duos`); nada muda o resultado.
- **Código:** `public/js/pregame.js` e `public/css/pregame.css`.
- **Camadas:** as telas de jogo (campo, quadra, pós-jogo e pré-jogo) passaram para a camada 60, acima da bandeja de comparação de cartas, que cobria os botões. O aviso (toast) foi para a 70.
- **Testes:** os números do pré-jogo têm teste próprio. O e2e passa pelo pré-jogo nas 4 partidas e confere os titulares dos dois times. São 226 testes, e o e2e passa 26 de 26.

### Dynamic Duos: bônus de mesma franquia e mesma coleção (18/12/2026)
- Com as duas cartas da dupla do mesmo time (+1) ou da mesma série de carta (+1), o bônus sobe, sempre só com os dois em quadra. *Era* fica de fora (sem dado confiável). Os valores estão em `squad.json` (`duos.bonus`).

### Campeonato: convite por nome e regras do Fatal; marca e cartas (18/12/2026)
- **Convite por nome:** no campeonato com inscrição aberta, qualquer inscrito chama um amigo pelo nome de usuário. O amigo vê o convite na aba Amigos e no sino ("convite para campeonato") e entra com um clique.
- **Regras do Fatal no campeonato:**
  - overall médio máximo do baralho, só uma raridade e categorias proibidas;
  - o baralho é conferido no "pronto", com o motivo da recusa;
  - a categoria proibida some da partida, é recusada se alguém tentar e a jogada automática por tempo não a usa;
  - código: `normalizeRules`, `checkRoomRules` e `allowedCategories` em `server/game/fatal.js`;
  - teste em `tests/multi.test.js`.
- **Moeda:** o símbolo do Rivals Credits agora é o **losango de pick**, escolha do usuário entre 6 propostas novas.
- **Paleta:** fica a atual (decisão do usuário).
- **Logo B:** o nome por extenso virou contorno, idêntico ao texto com a fonte.
- **Cartas:**
  - filtro de posição da tela de cartas pela posição impressa na arte;
  - categoria nova do futebol vinda das cartas importadas ganha raridade e visual próprios, sempre a partir de uma carta com foto. As cartas antigas não são reclassificadas.

### Fase 7, versão 2: campeonato com fase de grupos e Draft como partida (18/12/2026)
- **Formatos ao criar:** "Mata-mata" ou "Fase de grupos + mata-mata".
  - Com até 4 inscritos há um grupo; de 5 a 8, dois grupos, divididos em serpentina pela ordem sorteada.
  - Dentro do grupo é todos contra todos. Cada jogador tem uma partida aberta por vez; quando ela termina, a próxima abre sozinha.
- **Tabela do grupo:**
  - pontos (vitória 3, empate 1), jogos, vitórias, empates, derrotas, pró, contra e saldo;
  - desempate: saldo, pró, confronto direto e ordem do sorteio;
  - os dois primeiros vão ao mata-mata: final (1 grupo) ou semifinais cruzadas e final (2 grupos).
- **Partida do campeonato pode ser Draft 1×1:**
  - cada um monta o time na mesma sala, e a sala começa sozinha com os dois prontos;
  - vence quem fizer mais pontos (desempate: overall do time);
  - abandono do draft é derrota.
- **Código:**
  - `server/multi/tournaments.js` (`makeGroups`, `roundRobin`, `standings`, `resultOf`) e `server/multi/rooms.js` (sala de campeonato também em modo Draft, `beginDraftRoom`);
  - o gancho passou a se chamar `matchFinished` e vale para Fatal e Draft;
  - tela em `public/js/championship.js` (tabela e jogos por grupo, formato e tipo de partida no formulário);
  - as classes novas são `tn-`, porque `ch-groups` já era usada nos Desafios.
- **Regras** no `docs/rebranding/GDD_RIVALS_CHAMPIONSHIP.md` (versão 2).
- **Testes novos:**
  - grupo de 4 com 6 jogos, um por vez; pontos batem com os resultados; final entre 1º e 2º; campeão;
  - campeonato de Draft: a sala é de Draft, começa sozinha, avança quem fez mais pontos e a final também é Draft.

### Prompt Master — Entrega 6 (refinamento), em andamento, 18/12/2026
- **Jogar num computador sem as fotos:** a tela "faltam fotos" ganhou o botão "Jogar com todas as cartas (sem foto)". Ele libera o jogo na hora, e dá para voltar em Artes > "Mostrar só cartas com foto". Nada é apagado.
- **Desempenho do campo e da quadra:** o canvas agora é opaco (`alpha: false`), o que deixa mais barato compor a tela em monitores grandes. Medido no navegador sem placa de vídeo, a 8x, em quadros por segundo (antes → depois):

  | Tela | 1280 × 720 | 1920 × 1080 | 2560 × 1440 |
  |---|---|---|---|
  | Campo | 60 | 60 | 37 → 53 |
  | Quadra | 60 | 60 | 49 → 60 |

  - Duas tentativas pioraram o resultado e foram descartadas: limitar a resolução interna e separar o fundo numa camada própria.
- **Telas de computador** (1280, 1920 e 2560): nada passa da largura e os controles ficam visíveis no campo, na quadra e no pós-jogo.
- **Celular:** fica para depois, a pedido.

### Prompt Master — Entrega 5 (pós-jogo), 18/12/2026
- **O modal de resultado foi substituído** por uma tela de pós-jogo própria, no futebol e no basquete. O placar fica no alto o tempo todo.
- **Sequência curta** (cerca de 10 s), com cada etapa entrando por uma máscara diagonal:
  1. apito final ou buzina;
  2. resultado com os números subindo e a tabela por quarto ou tempo;
  3. momento decisivo (um ou dois);
  4. os números que explicam o jogo, em barras;
  5. MVP com a carta original e a linha de estatísticas.
  - "Próximo" avança uma etapa; "Ver resumo" ou Esc pula tudo.
  - **Duração configurável** no Perfil > Som e imagem > Fim de partida: sequência completa, rápida (~5 s) ou direto ao resumo. Com movimento reduzido, vai direto ao resumo.
- **Variações do resultado:** vitória, derrota e empate, e também virada, decidido nos segundos finais ou no fim, prorrogação, pênaltis e vitória com folga ou derrota pesada. Tudo sai do placar ao longo do jogo.
- **Momentos decisivos, detectados sozinhos:**
  - basquete: decidido no fim, final apertado (quem encostou e como terminou), quarto decisivo, reação ou virada no segundo tempo, parcial do vencedor, prorrogação e parcial de reação do perdedor;
  - futebol: gol da vitória, virada, expulsão e o que veio depois, e disputa de pênaltis.
- **Destaques:**
  - MVP geral, destaque do seu time e destaque do rival, além de cestinha ou artilheiro, assistente e defesa ou goleiro;
  - conquistas: double-double, triple-double, "faltou 1 rebote para o triple-double", hat-trick, gol e assistência, sem sofrer gols, expulsão;
  - o índice usado para escolher o MVP está escrito na aba Estatísticas.
- **Resumo automático** (gerado no próprio jogo, sem IA externa): como foi o jogo, quem decidiu e o motivo estatístico (arremessos, rebotes, bolas de 3, perdas, garrafão; no futebol, finalizações).
- **Abas:**
  - **Resumo**;
  - **Estatísticas**: barras comparativas;
    - basquete: arremessos, 3 pontos, lances livres, rebotes, assistências, roubos, tocos, perdas, faltas, pontos no garrafão, pontos de 2ª chance e maior vantagem;
    - futebol: gols, pênaltis, finalizações, no alvo, defesas, bloqueios, escanteios e cartões;
  - **Jogadores**: tabela com miniatura da carta, ordenação por coluna e filtro por time; ao clicar, painel lateral com a carta e os números;
  - **Momentos**: os momentos decisivos e a linha do tempo com o placar;
  - **Duplas**: quando houve Dynamic Duo em quadra;
  - **Progresso**: créditos da partida e link para missões e conquistas.
- **O que não aparece porque o motor não calcula:** posse, passes, gols esperados, faltas e impedimentos do futebol. A tela diz isso. Finalizações, defesas e escanteios do futebol continuam marcados como estimativa do modelo.
- **Código:**
  - `public/js/postgame-model.js`: análise pura, testada em `tests/postgame.test.js`. Os pontos pelos arremessos batem com o placar, os gols dos jogadores batem com o placar e as defesas fecham com os chutes no alvo;
  - `public/js/postgame.js`: a tela;
  - `public/css/postgame.css`: classes `pgm-`, para não colidir com a tela de Progresso.
  - Partidas antigas, sem lance a lance, continuam com a tela antiga.
- **Testes:** 222 testes. O e2e passa pelo pós-jogo nos dois esportes, confere o placar com o do campo e da quadra e abre as abas Jogadores e Estatísticas.

### Prompt Master — Entrega 4 (campo animado do futebol), 18/12/2026
- **Motor (`server/squad/football.js`):** a partida devolve o lance a lance (`plays`), a escalação inicial (`start`) e `chances`:
  - **o que já era do motor:** gols com assistência, cartões, substituições, lesões e cobranças de pênalti, com o minuto e o placar;
  - **camada de chances (nova):** finalizações sem gol (defesa do goleiro, para fora, bloqueio) e escanteios. Saem de um sorteio próprio e repetível, a partir da força dos times em cada minuto, **depois** que a partida foi decidida. Não consomem o sorteio do jogo;
  - **prova de que nada mudou:** em 200 partidas, o resultado ficou idêntico ao da versão anterior, e os gols do lance a lance batem com o placar em todas (média de 17,8 finalizações e 2,54 gols por jogo);
  - **aviso:** finalizações, defesas e escanteios são **estimativa do modelo**, não dado oficial. A tela de estatísticas do campo diz isso.
- **Linha do tempo (`public/js/pitch-timeline.js`, puro):** minuto a minuto, lances, intervalo, disputa de pênaltis e fim, com placar e contagem de pênaltis em cada etapa. "Só destaques" encurta o que não é gol, expulsão, pênalti ou intervalo.
- **Campo (`public/js/pitch.js`, Canvas 2D, mesma tela da quadra):**
  - **campo:** 105 × 68 m com faixas de corte, linhas oficiais (áreas, meia-lua, marca do pênalti, escanteios), gols com rede e "DR" no centro;
  - **jogadores:** 22 marcadores numerados nas posições da formação (seu time em verde, rivais em laranja, goleiros em amarelo). O bloco acompanha a bola, e os times trocam de lado no intervalo;
  - **chance e gol:** a bola sai de quem deu a assistência (só se houve), vai para quem finalizou no local sorteado e segue para a rede, as mãos do goleiro, para fora (com escanteio quando houve) ou é bloqueada. No gol, a rede acende, o placar muda quando a bola entra, aparece a faixa "GOL — minuto" com a carta, a assistência e o placar, e o jogo recomeça no meio;
  - **cartões:** ícone sobre o jogador; o expulso sai pela lateral. **Substituição:** quem sai deixa o campo e quem entra assume a posição. **Pênaltis:** cobrança da marca, com a contagem no placar;
  - **controles:** os mesmos da quadra (pausar, 1x a 8x, só destaques, simular até o fim, estatísticas, som, tela cheia). Apito e som de rede sintetizados, pelo mixer;
  - com movimento reduzido nas preferências, vai direto para a tela de resultado de antes.
- **Testes:** determinismo, gols = placar e jogadores em campo (`tests/squad.test.js`); linha do tempo (`tests/arena.test.js`); e2e do Draft agora passa pelo campo e confere o placar do campo com o do resultado. 219 testes e 26/26 no e2e.

### Prompt Master — Entrega 3 (quadra animada do basquete), 18/12/2026
- **Motor (`server/squad/basketball.js`):** agora grava o lance a lance completo (`plays`):
  - **o que entra:** cada posse com início e fim no relógio, o quinteto quando muda e as ações que o motor já decidia (perda e roubo, arremesso com tipo, resultado, assistência, toco e placar no momento da cesta, lance livre, rebote ofensivo ou defensivo, falta);
  - **local do arremesso:** vem de um hash próprio a partir do tipo sorteado, sem consumir o sorteio do jogo;
  - **prova de que nada mudou:** em 200 partidas comparadas com a versão anterior, o resultado ficou idêntico, e os pontos do lance a lance batem com o placar em todas;
  - **tamanho:** cerca de 35 KB por partida, gravado só nas partidas do jogador.
- **Linha do tempo (`public/js/arena-timeline.js`, puro):**
  - transforma o lance a lance em etapas (posse, passe só quando houve assistência, deslocamento, arremesso, lance livre, rebote, falta, perda, fim de quarto), com relógio e placar em cada uma;
  - "só destaques" encurta as posses comuns sem mudar o placar.
- **Quadra (`public/js/arena.js`, Canvas 2D, tela própria):**
  - **quadra:** vista de cima em madeira escura com tábuas, medidas reais (garrafão, linha de 3 com cantos, aros e tabelas) e "DR" no círculo central;
  - **jogadores:** 10 marcadores numerados por posição (seu time em laranja, rivais em verde). Movem-se com suavização, sem teletransporte; a defesa acompanha quem marca; os times trocam de lado no intervalo e quem entra vem do banco;
  - **bola:** tem altura e sombra. O arremesso sai do local registrado em arco até o aro, com a trajetória tracejada; na cesta o aro reage, no erro a bola quica para o rebote, no toco ela é desviada;
  - **placar de transmissão:** times, placar com número que rola, quarto e relógio, posse, faltas no quarto, parcial (8–0, 12–2), "Muda a liderança" e "Últimos 2 minutos". O placar muda quando a bola cai;
  - **faixa do lance:** cesta de 3, enterrada, cesta e falta, toco ou roubo, com a carta do jogador, "+3", o tipo, a assistência e PTS·REB·AST até ali;
  - **lista dos últimos lances** ao lado, em telas largas;
  - **controles:** pausar (espaço), 1x/2x/4x/8x (teclas 1–4), só destaques, simular até o fim (Esc), estatísticas ao vivo, som e tela cheia;
  - **no fim:** "Ver resultado" abre o resultado completo atual (box score e duplas). O pós-jogo novo é a Entrega 5.
- **Movimento reduzido:** vai direto ao resultado, como antes.
- **Futebol:** continua com a tela atual; o campo animado é a Entrega 4.
- **Verificação:**
  - `npm test`: 217 passam (novos `tests/arena.test.js` e lance a lance em `squad-basketball.test.js`: placar e pontos ao vivo batem com o motor, quartos com parcial certo, relógio e placar nunca voltam, só destaques termina igual);
  - e2e: 26/26. Draft rápido e Liga do basquete passam pela quadra, e o placar da quadra é igual ao do resultado;
  - desempenho: 60 FPS em 2x e 8x no Chromium sem GPU.

### Prompt Master — Entrega 2 (apresentação e abertura), 18/12/2026
- **A sequência do §11 agora completa:**
  1. a embalagem sai do lugar dela na loja e vai para o centro (FLIP, só `transform`, 460 ms), enquanto o palco aparece;
  2. aproximação discreta (escala 1,05) durante a carga;
  3. abertura da selagem superior;
  4. separação da embalagem;
  5. entrada e revelação da melhor carta (como antes);
  6. **apresentação individual das outras cartas**, uma por vez, da melhor para a menor, com "Carta N de M". Passa sozinha (0,9 s; 1,5 s para as raras, com brilho), e o clique adianta;
  7. a grade com a coleção recebida.
- **Pular:** o botão agora diz "Ver todas as cartas" e vai direto para a grade a qualquer momento. Clicar no palco pula só a etapa atual. Modo rápido e movimento reduzido continuam indo direto para a grade.
- **Pacotes guardados:** também partem da embalagem na lista.
- **Erro 400 intermitente do e2e (anotado na Fase 8): achado e corrigido.**
  - **Causa:** `POST /api/basketball/league` recusava com "Escale os 5 titulares". As cartas do teste vêm de pacotes aleatórios e às vezes faltava jogador de uma posição. A regra do jogo está certa; o teste dependia da sorte.
  - **Correção no teste:** antes da liga, ele abre pacotes grátis até o quinteto completar.
  - **Registro novo no e2e:** respostas HTTP com erro (método, endereço e motivo), para o próximo erro já vir com a causa.
- **Verificação:**
  - `npm test`: 214 passam;
  - e2e: 26/26 em três execuções seguidas. O passo da abertura exige que a embalagem parta da loja e que a apresentação individual apareça;
  - capturas da sequência inteira com uma arte de teste.

### Prompt Master — Entrega 1 (packs): integração da arte das embalagens, 18/12/2026
- **Pasta das artes:** `minhas-cartas/embalagens/<futebol|basquete>/`, fora do git. Os nomes de arquivo por pacote estão em `server/catalog/pack-art.json` (aceita os nomes em inglês do prompt).
- **Servidor:**
  - `server/images/packart.js` só aceita nomes simples, só `.webp`/`.png` e só dentro da pasta;
  - a loja e os pacotes guardados mandam `art_url` quando o arquivo existe;
  - rotas `GET /api/pack-art` (o que existe e o que falta) e `GET /pack-art/...` (o arquivo);
  - "Abrir pasta das embalagens", só no computador que hospeda.
- **Cliente:**
  - `packEl` usa a imagem inteira, mantendo as metades do rasgo;
  - hover com subida, escala, inclinação de até 3° e reflexo no cursor;
  - na abertura, o rasgo é na selagem de cima;
  - a embalagem desenhada perdeu o "FUTEBOL"/"BASQUETE".
- **Tela Embalagens** (`#/embalagens`): os 6 modelos (sem arquivo mostra o nome esperado), a especificação e a lista completa.
- **Artes:** não gerei. O prompt pede para não apresentar arte provisória como definitiva; a lista de arquivos está em [docs/rebranding/PROXIMA_FASE_PROMPT_MASTER.md](docs/rebranding/PROXIMA_FASE_PROMPT_MASTER.md).
- **Verificação:**
  - `npm test`: 214 passam (novo `tests/packart.test.js`: nomes, apelidos, travessia bloqueada, `art_url` só com arquivo, imagem servida);
  - e2e: 26/26 (a tela Embalagens abre pela tela Artes e mostra as 6 vagas);
  - capturas com as referências do usuário recortadas numa pasta de teste fora do repositório: demonstração, loja com hover e abertura.

### Fase 8 do briefing — parte 1: polimento (resoluções, CSP, textos em RC, controle e medições), 18/12/2026
- **Resoluções:** varredura automática de 9 telas em 1280×720, 1366×768, 1600×900, 1920×1080, 2560×1440 e 3440×1440 (ultrawide). Nenhuma tela passa da largura.
  - **Telas largas:** antes, tudo ficava preso em cerca de 1.235 px. Agora:
    - a área principal usa até 1.760 px a partir de 1900 de largura e até 2.240 px a partir de 2500;
    - a Coleção acompanha (9 cartas por linha em 2560) e o Início vai a 1.680 px em 2560+;
    - Time, Draft e Perfil continuam estreitos de propósito (campo e texto).
  - **Celular (390 px):** a lista "Suas salas" não empurra mais a etiqueta para fora quando os nomes são longos. A partida de campeonato expôs o problema; agora a etiqueta desce de linha.
- **CSP sem `'unsafe-inline'` em `style-src`:**
  - o `el()` aplica `style` pelo CSSOM (`style.cssText`), que o CSP permite;
  - os SVG de arte com estilo são imagens (`data:`), que o CSP da página não bloqueia;
  - varredura de 18 telas sem nenhuma violação, e o e2e (que falha com erro no console) passa.
- **Textos "moedas" viraram "RC":**
  - prêmios, liga, desafios, trocas, Fatal, progresso e histórico;
  - mensagens de erro do servidor ("RC insuficientes", "Valor de RC inválido");
  - concordância corrigida ("RC recebidos").
- **Controle (gamepad)** em `public/js/gamepad.js`, pela Gamepad API, sem biblioteca:
  - direcional ou analógico: setas na tela ou foco no próximo/anterior;
  - A confirma; B fecha ou volta; LB/RB trocam o esporte;
  - foco sempre visível enquanto usa o controle (some ao mexer o mouse);
  - o laço só roda com controle conectado.
- **Medições, Coleção com 200 cartas** (Chromium sem GPU deste container, então números indicativos):
  - monta em 270–390 ms, com cerca de 9.300 elementos e 10 MB de heap;
  - rolando por 2 s: 97–112 quadros, 9–21 lentos (uma página vazia dá 121 e 0);
  - `content-visibility: auto` já estava nas células;
  - **lista virtual:** não troquei por lista virtual sem medir num computador com GPU (fica na pendência).
- **Verificação:**
  - `npm test`: 212 passam (novo `tests/gamepad.test.js`);
  - e2e: 26/26 em duas execuções seguidas, com passo novo de controle simulado (RB/LB trocam o esporte, direcional chega ao menu, A abre o modo);
  - **instabilidade:** uma execução anterior teve um erro 400 no console perto do passo 17 que não se repetiu (anotado para investigar).
- **Ajustes no e2e:**
  - o rótulo do campo de troca agora é "RC que você pede";
  - a comparação não exige nota maior, porque goleiro × linha com o mesmo overall é possível.

### Fase 7 do briefing — parte 1: auditoria do multiplayer, Rivals Championship e retrospecto, 17/12/2026
- **Auditoria do Multiplayer 2.0** (briefing, seção 18):
  - **O que já estava certo:**
    - o servidor de quem hospeda é a autoridade, e toda jogada é validada lá;
    - a reconexão é automática, com espera crescente, e o estado é sincronizado pela versão (`watch` com a última versão vista);
    - conexões mortas são detectadas por ping a cada 20 s;
    - há W.O. por desconexão, jogada automática quando o tempo estoura e prazo no draft de sala;
    - não há corrida entre requisições: o Node processa uma por vez, em transações síncronas.
  - **Ações repetidas:**
    - escolher de novo dá 409 "Você já escolheu";
    - responder de novo dá 400, porque a carta saiu da mão;
    - desistir duas vezes dá 409;
    - revanche em dobro entra na mesma sala.
  - **O que faltava:** torneios e o histórico entre amigos. Os dois entraram nesta parte.
- **Rivals Championship** (GDD em [docs/rebranding/GDD_RIVALS_CHAMPIONSHIP.md](docs/rebranding/GDD_RIVALS_CHAMPIONSHIP.md)):
  - **Formato:** mata-mata de 4 ou 8 vagas entre amigos, por código. Começa com 3 ou mais inscritos; vaga que sobra vira folga.
  - **Chave:** sorteada com semente guardada, no padrão 1×4, 2×3 / 1×8, 4×5, 2×7, 3×6.
  - **Partidas:** cada uma é uma sala de Fatal entre amigos criada pelo campeonato, com os dois jogadores já dentro. Ninguém mais entra, ninguém sai no lobby e ela começa sozinha quando os dois ficam prontos.
  - **Regra personalizada:** tempo por jogada de 30, 45 ou 60 s.
  - **Avanço:** a chave avança na mesma transação que encerra a sala, e repetir não faz nada.
  - **Empate no Fatal:** decide a soma das categorias reveladas; se ainda empatar, a ordem da chave.
  - **Ausência:** o organizador decide por W.O. depois de 10 minutos, se um está pronto e o outro não.
  - **Prêmios:** cada partida paga como Fatal entre amigos. Campeão e vice ganham 1.500/600 RC (4 vagas) ou 3.000/1.200 RC (8 vagas), configuráveis em `modes.json`. Há os contadores `championship_titles` e `championship_played`.
  - **Telas:** na aba Amigos, a caixa "Rivals Championship" (criar, entrar pelo código, seus campeonatos, campeões). Na página do campeonato, a chave em colunas, "Jogar minha partida", "Começar" e "Decidir por W.O.". A sala da partida mostra de qual campeonato ela é.
  - **Arquivos:** migration `023_tournaments.sql` e `server/multi/tournaments.js`. Em `rooms.js` entraram a sala fechada de campeonato, o início automático, o tempo por jogada da sala e o gancho de fim de partida. Novos: `public/js/championship.js` e o CSS em `squad.css`.
  - **Zerar créditos e cartas:** cancela os campeonatos abertos, como faz com as salas. Os encerrados e seus campeões ficam.
- **Retrospecto entre amigos:** a caixa "Retrospecto" na aba Amigos mostra, contra cada pessoa, o Fatal (V-E-D) e os drafts de sala (à frente ou atrás). Rota `GET /api/:sport/rivals`. Tudo vem da tabela `matches`, nada estimado.
- **Verificação:**
  - `npm test`: 210 passam. Teste novo de ponta a ponta pela API: folga, sala fechada, início automático com 30 s, semifinal jogada, final por desistência, prêmio pago uma vez, W.O. com prazo e permissão, retrospecto.
  - e2e: 25/25. Passo novo: criar pela tela, amiga entra pelo código, chave com folga e retrospecto do Fatal jogado antes.
- **Fora desta parte (no GDD):**
  - fase de grupos;
  - Draft como partida de campeonato;
  - regras como teto de overall;
  - convite por nome.
- **Próximo:** Fase 8 (polimento), parte 1 feita acima.

### Fase 6 do briefing — parte 2: álbum, 17/12/2026
- **O que é:** o modo "Álbum" na Coleção (`public/js/album.js`, novo). Ele mostra as coleções que já existiam no Progresso (clubes ou times, nações, ligas e raridades) como páginas de álbum. Não tem regra nova: o prêmio, as etapas e o resgate são os mesmos.
- **Página do álbum:**
  - **Vagas:** cada jogador é uma vaga numerada. O número é fixo, pela ordem de overall e depois nome, então não muda quando você pega uma carta.
  - **Vaga preenchida:** mostra a melhor carta que você descobriu daquele jogador na coleção.
  - **Vaga vazia:** contorno tracejado, silhueta, overall e nome, mais o coração da lista de desejos. Leva à página da carta.
  - **Cabeçalho:** quantos jogadores você tem, o prêmio e o botão "Resgatar" quando a coleção ou uma etapa fecha.
  - **Navegação:** índice lateral com barra de progresso por página e setas ‹ › ou ← → do teclado. Coleções grandes (ex.: Bronze com 1.758 jogadores) vêm em blocos de 40 vagas.
- **Servidor:** `GET /api/:sport/sets/:id?views=1&offset&limit` devolve as vagas numeradas, cada uma com a carta pronta para desenhar. A carta da vaga é a melhor descoberta; se falta, a melhor que ainda sai em pacote.
- **Correção nas coleções:**
  - **Problema:** com "só cartas com foto" ligado (o padrão), os pacotes só soltam jogadores com foto, mas as coleções contavam todos os jogadores do clube. Uma coleção com jogador sem foto nunca fechava.
  - **Agora:** com o modo ativo, as coleções contam só jogadores com foto (por jogador: qualquer carta dele vale). Lista, detalhe, resgate e o aviso de "coleção completa" usam a mesma regra.
  - **Sem o modo:** nada muda. Resgates já feitos ficam como estão.
- **Verificação:**
  - `npm test`: 209 passam (novo teste: carta de cada vaga e coleção com e sem foto de todos os jogadores);
  - e2e: 24/24 (o passo da Coleção agora abre o álbum, troca de página pela seta e abre Raridades);
  - capturas com Playwright.
- **Próximo:** Fase 7 (multiplayer e torneios), parte 1 feita acima.

### Fase 6 do briefing — parte 1: Coleção 2.0 (favoritos, lista de desejos e comparador), 17/12/2026
- **Banco:** migration `022_card_marks.sql`, tabela `user_card_marks(user_id, card_id, kind 'fav'|'wish')`. É só preferência do jogador: não mexe em cartas, sorteio nem economia. "Zerar créditos e cartas" mantém as marcas.
- **Servidor** (`server/db/repositories/collection.js`, `server/index.js`):
  - **Rotas:** `GET /api/:sport/marks` (com `views=1`, traz as cartas e quais você tem) e `POST /api/:sport/marks {card_id, kind, on}`.
  - **Regras:** favorito só em carta que você tem (409 se não tiver); lista de desejos com no máximo 200 cartas por esporte; carta de outro esporte dá 400.
  - **Abertura de pacote:** a carta que estava na lista de desejos vem com `wished: true`. Vale também para "rever" e histórico.
- **Coleção** (`public/js/packs.js`, `public/js/marks.js` novo):
  - modos novos "Favoritas" e "Lista de desejos";
  - estrela nas favoritas da grade;
  - coração para guardar uma carta que falta (no modo "Faltando" e na lista);
  - "Você já tem" quando uma desejada chegou;
  - no painel da carta, "Favoritar" e "Comparar".
- **Página da carta:** "Quero esta carta" (lista de desejos) e "Comparar".
- **Abertura de pacote:** selo "♥ Da sua lista de desejos" na revelação e "♥ Desejada" no resumo.
- **Comparador** (`#/comparar`):
  - **Escolha:** a bandeja fixa no canto mostra as 2 cartas escolhidas. Fica neste computador; carta de outro esporte recomeça a bandeja.
  - **Tela:**
    - as duas cartas e uma tabela atributo por atributo, com a maior nota destacada e a diferença ("◀ +3");
    - no basquete, pelos grupos 2K;
    - goleiro contra jogador de linha mostra os dois conjuntos e explica que só o overall é comparável;
    - "Trocar" tira uma carta.
- **Verificação:**
  - `npm test`: 208 passam (novo teste HTTP: regras do favorito, do desejo e do aviso na abertura);
  - e2e: 24/24 (passo novo: favoritar, filtro de favoritas, desejo em "Faltando", lista de desejos, comparar e trocar);
  - capturas com Playwright.
- **Próximo:** Fase 6, parte 2, o álbum (feita, acima). Depois, as Fases 7 e 8. Em seguida, a fase guardada no [Prompt Master](docs/rebranding/PROXIMA_FASE_PROMPT_MASTER.md) (packs, abertura, Live Arena, placar ao vivo e pós-jogo).

### Fase 5 do briefing (o que faltava) + sons da Kenney, 17/12/2026
- **Fatal do basquete, desempate (proposta aprovada, Entrega 1 §8):**
  - **Regra:** empatou na categoria, vence o maior overall. Se o overall também empatar, a rodada não conta.
  - **Onde vale:** contra a IA (`server/game/fatal.js`, `duelResult`) e nas salas (`server/multi/rooms.js`).
  - **Na tela:** "Empate na categoria: vence o maior overall".
  - **Fora:** o futebol continua sem desempate (a proposta era só do basquete), e a categoria "Overall" não tem o que desempatar.
- **Dynamic Duos na partida:**
  - o resultado guarda, por jogador da dupla, a nota original da carta e a nota com bônus (teto de 99);
  - na tela final, os jogadores da dupla ganham o selo "Dupla" no placar;
  - o quadro "Duplas em quadra" mostra, por exemplo, "garrafão ~~86~~ → 90" para cada jogador. A carta e o overall não mudam.
- **Sons da Kenney (enviados pelo usuário, CC0):**
  - **Digital Audio:** analisei os dois pacotes por volume (LUFS), pico e brilho (centroide). Este pacote é quase todo laser, zap e power-up de arcade e estridente (centroide de 3 a 5 kHz), então ficou de fora.
  - **Interface Sounds, 6 sons usados**, normalizados em −16 LUFS com pico de −1 dBTP (clique e moedas ficaram abaixo, presos pelo pico):

    | nome no jogo | arquivo | uso |
    |---|---|---|
    | clique | select_002 | botões, abas, menu |
    | abrir / fechar | maximize_009 / minimize_009 | janela de confirmação |
    | confirmar | confirmation_001 | "OK" da confirmação |
    | moedas | glass_001 | quando o saldo sobe (RC do dia, vendas, prêmios) |
    | revelacao | confirmation_002 | mesclado por cima do impacto sintetizado nas cartas de nível 4 ou mais |

  - **Arquivos:** os sons ficam em `public/audio/`, com crédito em `sons.json` e a licença em `LICENSE-Kenney.txt`.
  - **Teste de guarda:** "public/ sem mídia de terceiros" passou a aceitar só sons CC0/CC-BY listados com crédito. Um som sem crédito continua barrando o teste.
  - **Sons sintetizados que ficam:** a abertura de pacote (subida, rasgo, impacto), porque o pacote não tem nada parecido.
  - **Textos:** três "moedas" que sobravam viraram "RC" (RC do dia, venda de repetidas).
- **Novo teste:** todos os JS da interface passam por `node --check`. Um parêntese faltando em `squad.js` só tinha aparecido no e2e.
- **Verificação:**
  - `npm test`: 207 passam;
  - e2e: 23/23;
  - no navegador, os 6 sons baixam com 200 e decodificam, sem erro no console;
  - captura da tela final da partida com as duas duplas.
- **Fase 5, o que fica de fora:**
  - **Bônus complementares (Theme e Era):** eram opcionais. Era precisaria da década de cada jogador, que o jogo não tem com segurança.
  - **"Revisão do draft":** a correção de posições foi feita nas partes 32 e 33. Não há outro item concreto na proposta.

### Fase 3 do briefing — parte 1: som e movimento com ajustes no Perfil, 17/12/2026
- **Preferências deste computador (`public/js/prefs.js`, novo):**
  - **Opções:** volume geral, efeitos, interface, "Sem som", movimento ("Seguir o sistema" ou "Reduzido"), animações decorativas e qualidade gráfica (alta, média ou baixa).
  - **Onde ficam:** salvas em `localStorage['kjh.prefs']` e aplicadas no `<html>` como `data-motion`, `data-decor` e `data-quality`.
  - **Migração:** herda o antigo "Som: desligado" da abertura de pacotes.
- **Mixer de áudio (`public/js/audio.js`, novo):**
  - **Canais:** um AudioContext com geral → efeitos e interface, mais um limitador de picos. No máximo 3 sons ao mesmo tempo.
  - **Pacotes:** os sons da abertura (`Sfx` em `packfx.js`) agora tocam pelo canal de efeitos. O botão "Som" da abertura e da loja é o mudo geral.
  - **Clique da interface:** curto e grave, em botões, abas e menu.
- **Arquivos de som opcionais:**
  - `public/audio/sons.json` lista os arquivos (`.ogg`, `.mp3` ou `.wav`), com crédito. Hoje está vazia, então tudo continua sintetizado.
  - O site da Kenney (CC0) respondeu 403 ao acesso automático e não foi contornado. Fica para baixar pelo navegador (ver pendências).
  - O servidor passou a entregar `.ogg`, `.mp3` e `.wav` da pasta `public`.
- **Movimento:**
  - **Novos tokens:** `--dur-screen` (200 ms, entrada de tela) e `--dur-modal` (160 ms). A janela de confirmação perdeu o "pulo".
  - **Entrada de tela:** só opacidade, e só quando muda de tela.
  - **"Reduzido" escolhido no jogo:** vale como o do sistema, no CSS (regra global) e no JS (`reducedMotion()` em `packfx.js`, `fx.js` e `squad.js`). Com ele, a abertura de pacote vai direto ao resumo.
  - **Correção:** a regra de movimento reduzido deixava animações infinitas piscando a 0,01 ms. Agora elas dão uma volta só.
  - **"Animações decorativas" desligada:** param o brilho em repetição das cartas, a matéria viva, o brilho e a flutuação dos pacotes da loja, o pulso da vaga vazia e os loops depois da revelação. As emissões contínuas de partículas também param.
  - **Qualidade gráfica:** multiplica as partículas (1; 0,6; 0,3) e baixa a resolução da luz na abertura.
- **Perfil:** nova seção "Som e imagem" com esses controles. Todos funcionam: mudam na hora, e o som de teste toca ao soltar o controle de volume.
- **Não feito:** controle de música, porque o jogo não tem música. Um controle sem efeito seria um botão sem funcionalidade, então fica para quando houver música.
- **Verificação:**
  - `npm test`: 205 passam (novo `tests/prefs.test.js`).
  - e2e: 23/23. O passo do perfil liga o movimento reduzido e desliga as decorativas, recarrega a página, confere que ficou salvo e volta.

### Fase 2 do briefing — parte 6: Perfil mais limpo, 17/12/2026
- **Pedido:** "esqueça essa reformulação das imagens dos packs por enquanto e siga para as demais partes". A proposta das embalagens (parte 5) fica parada, sem aplicar, para o usuário rever o conceito (anotado em `docs/rebranding/PENDENCIAS.md`).
- **Feito no Perfil (`public/js/home.js`, `public/css/base.css`), com a skill frontend-design:**
  - **Saldo:** fica no cabeçalho, ao lado do nome, e leva ao histórico. Saiu o "Moedas" repetido em cada esporte, porque a carteira é única.
  - **Quadros dos esportes:** futebol e basquete agora têm o mesmo quadro (antes, um tinha canto cortado e o outro borda laranja). O canto é cortado na diagonal, como o D R da marca, e tem uma linha da cor do esporte no topo. Cada um mostra 3 números (Nível, Cartas, Coleção).
  - **"Só com sua arte: desligado (0 de 30)":** virou uma frase curta que leva à tela Artes. Exemplos: "Fotos de 0 de 30 jogadores para usar só cartas com foto", "Fechado: faltam fotos de N jogadores", "Só cartas com foto: N jogadores".
  - **Títulos:** só os liberados aparecem como botões. Os bloqueados ficam em "Próximos títulos (N)", que abre ao clicar, com uma linha por esporte.
  - **Carteira:** mostra só o histórico (o saldo já está no cabeçalho).
  - **Ajustes:** os botões ficam numa linha.
  - **Recomeçar do zero:** "moedas" virou "créditos" ou "Rivals Credits".
- **Bug corrigido (`public/js/app.js`):** o saldo da barra de cima leva a `#/perfil#carteira`, mas o roteador lia "perfil#carteira" como um caminho só e não abria o Perfil. Agora separa a âncora e rola até a carteira.
- **Verificação:**
  - `npm test`: 202 passam.
  - e2e: 23/23. O passo do perfil agora abre "Próximos títulos", confere que o quadro de esporte não mostra "Moedas" e que o saldo está no cabeçalho.
  - Capturas antes e depois com Playwright.
- **Próximo:** Fase 3 (movimento e áudio), feita na parte 1 acima.

### Fase 2 do briefing — parte 5: direção de arte das embalagens (proposta, não aplicada), 17/12/2026
Pedido: "Pack art direction overhaul… para adicionar nas fases que faz sentido". Entrou na Fase 2 (embalagens).
- **4 direções** (Signature, Material Series, Street, Elite) × **16 categorias** = 64 artes SVG próprias, com silhueta de embalagem selada, material por categoria, o D R do logo B e a marca da modalidade.
- Página de comparação: `brand/embalagens/index.html` (atual × propostas, direções lado a lado, estudos de material com paleta, aplicação na loja, tipografia e arquivos). Capturas por Playwright em `docs/rebranding/capturas/embalagens/`. Documento: [docs/rebranding/EMBALAGENS.md](docs/rebranding/EMBALAGENS.md).
- **Limitação registrada:** sem gerador de imagem nem texturas licenciadas aqui, os acabamentos fotográficos são aproximações vetoriais. O documento lista quais texturas, em que formato e tamanho, levariam ao nível do MyTEAM.
- **Não aplicado no jogo:** espera a escolha da direção. Raridades, regras, probabilidades e saldos não mudaram.

### Fase 2 do briefing — parte 4: Coleção; e correção do "Preencher com as melhores", 17/12/2026
**Coleção** (skills `frontend-design` e `ui-ux-pro-max`)
- **Progresso por raridade numa faixa só**, como a lombada de um álbum: cada trecho ocupa espaço pelo tamanho da raridade (escala logarítmica, para as pequenas não sumirem) e se enche com o que foi descoberto. Clicar filtra. Antes eram 5 caixas iguais.
- Filtros numa barra, sem caixa. "Vender repetidas (+N RC)" na mesma linha, à direita, e não mais um botão amarelo solto sobre a grade. A confirmação usa a janela do jogo e fala em RC.
- A legenda das cartas fica só com o nome; o overall já aparece na carta.
- As funções novas da Coleção 2.0 (favoritos, lista de desejos, comparador, álbum por time) são da Fase 6 do briefing.
- Captura: `docs/rebranding/capturas/fase2-colecao-depois.png`.

**Defeito achado pelo e2e e corrigido no jogo: "Preencher com as melhores" deixava vaga vazia sem precisar**
- A falha "de vez em quando" do passo "Meu time do basquete" era isto, não tempo. O passo passou a dizer por que falhava e mostrou primeiro "4 de 5 posições" e depois "vaga SG vazia, mas há jogador para ela".
- **Causa:** o preenchimento era guloso. Ele podia pôr um SG na vaga de PG e depois não achar ninguém para a de SG, mesmo existindo uma troca que enchia as duas.
- **Correção:** depois do guloso, cada vaga vazia tenta um remanejamento (caminho aumentante). O jogador que serve nela entra, e quem ocupava a vaga dele é movido para outra que lhe sirva. O time sai com o máximo de vagas cheias. Vale para futebol e basquete.
- **Teste novo:** cinco cartas em que só o remanejamento enche as 5 vagas. Ele falha sem a correção e passa com ela.
- O e2e agora confere a regra de verdade: a coleção do teste vem de pacotes aleatórios e pode não ter pivô, mas nenhuma vaga pode ficar vazia se existir jogador livre que caiba nela.
- **Verificado:** `npm test` 202 e e2e 23/23 em 4 rodadas seguidas.

### Fase 2 do briefing — parte 3: menu principal como tela de jogo, 17/12/2026
Com as skills `frontend-design` (um elemento forte, sem rótulo em caixa alta nem meta com pontos médios, nada de cartões iguais) e `ui-ux-pro-max` (tokens, foco visível, teclado).
- **Escolha da modalidade em destaque:** **Futebol | Basquete** em letras grandes, com a barra na cor da modalidade. Q e E trocam, a escolha fica salva, e a tela toda pega o acento da modalidade escolhida.
- **Palco:** a melhor carta da modalidade, o nome do jogador, uma linha em texto corrido ("83 de overall, Ouro, Napoli") e a ação principal **Abrir pacote**. "Pegar RC do dia" aparece ao lado quando há bônus.
- **Menu de modos em linhas, não cartões:** Draft, Liga, Fatal, Desafios, Jogar com amigos, Coleção e Progresso, cada um com o estado (ex.: "Terceira divisão: começar temporada", "50 cartas", "Nível 1, missões e conquistas"). As setas andam pela lista e Enter abre; o item em foco ganha a barra do acento.
- **Últimas cartas** da modalidade embaixo.
- **Saiu:** os rótulos "SUA MELHOR CARTA", "LIGA" e "ATALHOS" em caixa alta, as moedas por esporte (a carteira é única e está no topo) e as ações escondidas no fim da tela. A tela de entrada (sem perfil) continua a mesma.
- Captura: `docs/rebranding/capturas/fase2-inicio-depois.png` (antes: `fase2-antes/03b-home.png`).
- **Verificado:** e2e 23/23. O passo do Início agora confere que E troca para o basquete (acento laranja), Q volta e as setas chegam ao menu de modos. Celular a 390 px sem estourar a largura. `npm test` 201.

### Fase 2 do briefing — parte 2: loja e embalagens por família, 17/12/2026
Com as skills `frontend-design` (um elemento forte, sem informação repetida, menos efeito) e `ui-ux-pro-max:design-system` (tokens).
- **Família de embalagem pela silhueta** (`packFamily` em `packfx.js`, atributo `data-family`):
  - **envelope** (comuns): com as dobras;
  - **caixa** (1 carta de alto nível): rígida, sem dobras, cantos retos e faixa de tampa;
  - **pasta** (escolha): aba no alto;
  - **lacrado** (liberado por nível): faixa de lacre atravessada;
  - **série** (pacotes por categoria): fundo neutro com a faixa diagonal do logo B na cor da modalidade.
  - Vale na loja e na animação de abertura.
- **Menos efeito:** sem o reflexo animado em toda embalagem; cor chapada com a faixa de baixo mais escura; nome sem itálico nem brilho; padrão de fundo mais discreto.
- **Sem informação repetida:** o nome e a quantidade de cartas ficam só na embalagem (o item tem `aria-label` com os dois, para leitor de tela). Embaixo fica só o que não está nela: "Veja 3 e fique com 1", série, nível.
- **Saldo insuficiente:** o botão vira "Faltam 7.000", discreto, em vez do laranja apagado que parecia quebrado. O preço passou a usar a cor do texto, sem o amarelo dourado.
- Captura "depois": `docs/rebranding/capturas/fase2-loja-depois.png`.
- **Verificado:** `npm test` 201 e e2e 23/23.

### Fase 2 do briefing — parte 1: design system (tokens) e limpeza visual, 17/12/2026
Pedido: "seguir para a ordem que mandei de acordo com as fases". Feito com as skills `ui-ux-pro-max:design-system` e `frontend-design`.
- **`public/css/tokens.css`:** tokens em três camadas (primitivos → semânticos → componentes). Inclui escalas de tipo, espaço, raio, sombra e movimento, e estados de vitória, derrota, empate e aviso. Os nomes antigos continuam como apelidos. Documentação em [docs/DESIGN_SYSTEM.md](docs/DESIGN_SYSTEM.md).
- **Saíram:**
  - a borda laranja de 4 px em toda caixa do basquete (a da loja que o usuário mostrou);
  - o vidro fosco do topo e da barra do esporte;
  - as cores de estado soltas (viraram `--state-*`).
- **Medido com o validador da skill:** base.css de 43 para 25 cores soltas, squad.css de 105 para 74. O packs.css ainda tem 94 (embalagens, próxima parte).
- Capturas "antes" guardadas em `docs/rebranding/capturas/fase2-antes/`.
- **Verificado:** `npm test` 201, e2e 23/23 e captura da loja sem a borda laranja.

### Fase 8 (segurança): Content-Security-Policy, 17/12/2026
- Item P1 nº 5 da auditoria. A página do jogo sai com uma CSP restrita: `default-src 'self'`, `script-src 'self'` (sem script embutido nem `eval`), imagens e fontes só do próprio jogo (e `data:` para os ícones SVG), `connect-src 'self' ws: wss:` (salas), `object-src 'none'`, `frame-ancestors 'none'` e `form-action 'self'`.
- O `style-src` aceita `'unsafe-inline'`, porque as telas usam estilos calculados (larguras de barras, cores de raridade). Tirar isso exigiria mover esses valores para classes ou variáveis; fica anotado.
- Conferido antes de ligar: a interface só carrega arquivos do próprio servidor, sem endereço externo e sem eventos embutidos no HTML.
- O e2e usava condição em texto (`waitForFunction` com string), que o navegador executa por `eval` e a CSP bloqueou. Virou função.
- **Verificado:** `npm test` (teste novo do cabeçalho) e e2e 23/23 sem erro no console, onde qualquer bloqueio da CSP apareceria.

### Fase 5: Dynamic Duos no basquete, 17/12/2026
- **8 duplas do Draft Rivals** (Kobe e Shaq, Jordan e Pippen, Curry e Klay, Stockton e Malone, LeBron e Wade, Durant e Westbrook, Duncan e Parker, Magic e Kareem). Ficam em `squad.json`, marcadas como do Draft Rivals, não oficiais.
- **Regra:** vale com os dois em quadra ao mesmo tempo (titulares ou rodízio, conferida a cada posse): +4 nas 3 notas do papel da dupla, limite 99. Cada jogador entra em no máximo 1 dupla, e o time tem no máximo 2. O overall e as cartas não mudam.
- **Tela:** Meu time e Draft do basquete mostram as duplas do quinteto e o que elas ganham. O resultado da partida traz `duos`.
- **Balanceamento medido** em 2.000 jogos entre times iguais: sem dupla 49,6%; 1 dupla 51,2%; 2 duplas 55,4%. Detalhes e fórmulas em [docs/DYNAMIC_DUOS.md](docs/DYNAMIC_DUOS.md).
- **Verificado:** `npm test` com 2 testes novos (limites, só com os dois em quadra, overall intacto; ganho em 1.000 jogos entre 50% e 62%).

### Rebranding — fase 2a, segunda metade: pacotes pelas categorias das cartas, 17/12/2026
Pedido: "já tem que criar também com base no nome das cartas".
- **Pacote por série:** cada categoria das cartas criadas a partir das artes (`card_series`, ex.: "Galaxy Opal Season 3", "Destino à Glória") com pelo menos 5 jogadores vira um pacote na loja do esporte, com o nome da categoria. A lista se refaz sozinha a cada abertura da loja, então série nova aparece sem mexer no catálogo.
- **Preço e tamanho pelo overall médio da série:**

  | Média da série | Preço | Cartas |
  |---|---|---|
  | abaixo de 80 | 3.000 RC | 3 |
  | 80 a 84 | 8.000 RC | 3 |
  | 85 a 87 | 15.000 RC | 3 |
  | 88 a 89 | 25.000 RC | 1 |
  | 90 ou mais | 40.000 RC | 1 |

- **Sorteio** só entre as cartas da série, sem repetir no mesmo pacote. As aberturas ficam no histórico como qualquer pacote: as definições vão para `pack_definitions` com ids `serie_fb_…`/`serie_bk_…`.
- Na loja aparece "Só cartas desta série: N jogadores, média X". A arte das embalagens continua a atual; o redesenho está nas pendências do final.
- **Verificado:** `npm test` 198 (teste novo: 6 cartas "Galaxy Opal Season 3" com 93 viram pacote de 40.000 RC e 1 carta, a abertura só traz cartas da série e é cobrada, e a série com 4 jogadores não vira pacote). e2e 23/23.

### Rebranding — fase 2a: carta própria a partir da arte importada, 17/12/2026
Pedido: "não é só ouro: com base no nome das cartas já cria a separação pelas categorias (NBA: nebulosa; futebol: ícone/herói)". Era o problema P0 nº 1 da auditoria: o Renato Veiga aparecia como "Ouro · Base 83" com a arte de "Destino à Glória 84".

**Feito** (`server/cards/fromArt.js`, migration `021_card_art_card.sql`)
- **Cada arte importada com overall** (do `cartas.csv` ou do nome do arquivo) **vira uma versão de carta do jogador**, uma vez só:
  - `kind 'imported'`, `origin 'community'`;
  - overall, categoria (`card_series` e nome da versão) e posição: os da carta importada;
  - raridade:
    - **basquete:** pelo tier do overall, como no MyTEAM (ex.: 93 → o tier da faixa de 93);
    - **futebol:** pela categoria quando o nome bate com uma raridade do jogo (ex.: "Herói" → Herói); senão, pela faixa de overall, guardando a categoria como série;
  - **atributos:** os da carta estimada do jogador, ajustados pela diferença de overall (1–99) e marcados como estimados. A tela diz "Carta importada por você": overall, categoria e posição da carta; atributos estimados, não os originais.
- **Ligação arte → carta** (`card_art.card_id`): a carta nova mostra a arte, e a estimada deixa de vesti-la. No modo "só cartas com foto", o jogador com carta ligada aparece **só com a versão da arte** em pacotes, Draft, IA, Fatal, coleção e lista.
- **Nada é sobrescrito:** a carta estimada continua existindo (cartas são imutáveis) e a nova aponta para ela (`parent_card_id`). A mesma imagem em duas pastas reaproveita a carta.
- **Quando roda:** ao abrir o jogo (depois da importação automática) e sempre que a leitura das pastas traz arte nova, inclusive pelo botão "Procurar fotos agora".
- **Fonte única da escolha da arte** (`artForCard`): escolha manual > arte ligada à carta > escolha automática entre as artes livres. Usada pela tela, pela posição pela carta e pela escolha manual.

**Verificado**
- `npm test`: 197 passam. Testes novos:
  - **basquete:** a arte de 93 com "Galaxy Opal Season 3" e "PF/C" cria a carta de 93 no tier certo, com posição PF/C, atributos da base +8 e a carta estimada intacta. A arte fica só na carta nova e, no modo "só com foto", aparece só ela. Rodar de novo não duplica;
  - **futebol:** "Herói 88" vira raridade Herói; "Destino à Glória 84" guarda a série e fica com a raridade pela faixa de overall.
- **No navegador, com o servidor real e uma imagem de teste:** "Renato Veiga 84 · Destino à Glória" aparece como carta própria (Ouro · Importada · Destino à Glória) ao lado da estimada de 83, que ficou sem a arte.
- e2e 23/23. Numa rodada, o passo "Meu time do basquete" estourou o tempo e passou nas duas seguintes: é a instabilidade antiga, anotada nas pendências.

### Rebranding — logo trocado para a B; moeda e ajustes de design ficam para o final, 17/12/2026
Pedidos: "o logo vai para o B, mas não gostei do logo da moeda" e "pode deixar isso para o final, pode continuar as fases; se precisar mudar algo, anote".
- **Logo B aplicado:**
  - o par D R cortado na diagonal, em uma cor, no topo do jogo, com "DRAFT" 900 e "RIVALS" no tom secundário;
  - favicon, ícone do aplicativo (`build/icon.svg`/`.png`) e selo das embalagens (branco sobre a cor de cada pacote).
- **Moeda:** o RC 1 continua provisório. As ideias novas estão anotadas em [docs/rebranding/PENDENCIAS.md](docs/rebranding/PENDENCIAS.md), junto com os outros ajustes de design deixados para o final.
- Verificado: captura da loja com o logo B no topo e nos pacotes, e o e2e.

### Rebranding — seis propostas refeitas com as skills de design, 17/12/2026
Pedido: "refaça as 6 propostas usando a skill / as skills é pra tudo envolvendo design e ui ux".
- **Skills usadas:**
  - `frontend-design`: plano de cores e tipos, evitar os sinais de página gerada (rótulos em caixa alta, pontos médios, cartões iguais), um elemento de destaque só e autocrítica por captura;
  - `ui-ux-pro-max:brand` (regras de uso de logo): variantes, área livre, tamanhos mínimos de 24 e 32 px, sem contorno, sem gradiente, sem sombra e sem transparência no logo.
- **Mudanças:**
  - cada proposta virou uma prancha de marca (mosaico sobre tinta, papel e a cor da modalidade) com aplicações reais: topo do jogo, barra de tarefas e aba, embalagens, preço em RC e área livre;
  - a B não usa mais contorno; a D perdeu o rótulo em caixa alta;
  - a C aparece marcada como aprovada;
  - paleta da página = a atual do jogo;
  - arquivo novo `-nome.svg` (só o nome); `-vertical.svg` virou `-empilhado.svg`.
- Captura: `docs/rebranding/capturas/propostas-pagina-inteira.jpg`.

### Rebranding — carteira única (Rivals Credits) e "Zerar moedas e cartas", 17/12/2026
Pedido: "carteira única / a paleta vai ter que ser essa / já reseta o dinheiro e as cartas ganhadas, menos o usuário".

**Feito**
- **Carteira única:** um saldo de Rivals Credits por perfil, o mesmo no futebol e no basquete (migration `020_wallet.sql`).
  - Tabelas `wallets` (saldo, CHECK ≥ 0) e `wallet_tx` (histórico: valor, saldo depois, esporte, tipo, data).
  - **Migração não destrutiva:** o saldo novo é a soma dos dois antigos, com um lançamento "migração" no histórico. Os saldos antigos continuam guardados em `user_progress.coins`, que o jogo não usa mais.
  - Todas as entradas e saídas já passavam por `repos.users.addCoins`; agora ele grava na carteira e no histórico, dentro de uma transação. Nada mudou nos 20 lugares que pagam e cobram.
  - Perfil novo: 15.000 RC uma vez só (antes eram 15.000 em cada esporte).
- **Topo:** um saldo só ("Rivals Credits"), com link para a carteira no Perfil.
- **Perfil → Carteira:** saldo e últimas 30 transações (recebido/gasto e em qual esporte). Rota `GET /api/wallet`.
- **Perfil → Recomeçar do zero → "Zerar moedas e cartas":** só no computador que hospeda (403 pela rede), com a janela de confirmação do jogo e a palavra `ZERAR` no pedido.
  - **Cópia do banco antes:** `<dados>/backups/kjh-antes-de-zerar-<data>.sqlite`.
  - **Esvazia:** cartas e descobertas, pacotes guardados, trocas, coleções resgatadas (e etapas), escalações, e fecha salas abertas.
  - **Carteiras:** todas voltam a 15.000 RC, com o registro "reset" no histórico.
  - **Mantém:** perfis, PIN, nível e XP, estatísticas, missões, conquistas, títulos e histórico de partidas.
  - **Por que um botão:** um reset automático na atualização também zeraria o jogo de quem roda em outro PC.
- **Paleta:** continuam as cores atuais do jogo, conforme pedido.

**Verificado**
- `npm test`: 195 passam. Testes novos:
  - carteira compartilhada, com histórico em ordem e saldo nunca negativo;
  - migração de um banco no estado da 019 (7.000 + 2.500 = 9.500, saldos antigos guardados);
  - zerar com cópia do banco e o perfil mantido;
  - zerar pela rota HTTP (400 sem a palavra, 200 com ela).
- e2e 23/23.
- **No navegador, com um jogo temporário:** abrir pacote, entrar no Perfil, zerar e confirmar na janela levou de 5 cartas a 0, o saldo voltou a 15.000, a cópia apareceu em `backups/` e o perfil continuou entrando.
- **Defeito achado nesse teste e corrigido:** o primeiro endereço (`/api/admin/...`) era capturado por outro roteador; o teste da função não pegava isso. Agora é `/api/economy/reset`, com teste pela rota.

**Skills:** a partir deste pedido, todo trabalho de design e UI/UX passa pelas skills de design. A `frontend-design` foi usada aqui: textos dizem o que acontece ("Zerar moedas e cartas" → "Moedas e cartas zeradas"), sem rótulo decorativo nem ponto médio no texto novo. As 6 propostas de identidade serão refeitas com elas.

### Rebranding — Fase 1: logo C e moeda RC 1 aplicados, 17/12/2026
Pedido: "gostei do logo da C / Moeda: RC 1 tbm".

**Feito**
- **Logo C (Rivalidade):** um círculo partido ao meio, com as metades deslizando (verde do futebol à esquerda, laranja do basquete à direita). Aplicado em:
  - topo do jogo, com o nome em Barlow Condensed 700 espaçado;
  - favicon;
  - ícone do aplicativo (`build/icon.svg` e `build/icon.png`, 512 px, usado pelo instalador e pela janela);
  - selo das embalagens (no lugar da antiga marca "Duelo").
- **Rivals Credits (RC 1):** o R com duas barras substitui a bolinha dourada em todos os preços, prêmios e botões. O símbolo é uma máscara CSS na cor do texto, sem dourado. A carteira do topo mostra "RC · futebol" e "RC · basquete", com o ponto da modalidade. O botão virou "Pegar RC do dia".
- Arquivos finais e regras de uso em [brand/final/](brand/final/BRAND_GUIDELINES.md).

**Verificado**
- `npm test`: 192 passam. e2e 23/23 (o passo da loja usa o texto novo do botão). Captura da loja do basquete conferida: logo no topo e nos pacotes, RC nos preços e na carteira.

**Ainda em aberto (depende do usuário)**
- Paleta do briefing ou uma das alternativas: as cores atuais continuam.
- **Carteira única:** as moedas continuam separadas por esporte. A unificação espera a escolha entre somar os saldos mantendo os preços ou reajustar.
- Arte nova das embalagens e menu principal (fase 2b) e carta a partir da arte importada (fase 2a).

### Rebranding e evolução do produto — Entrega 1 (diagnóstico e propostas), 17/12/2026
Pedido: briefing "Draft Rivals — complete rebranding, game design & quality overhaul". A primeira entrega é diagnóstico e propostas, **sem aplicar nada no jogo antes da aprovação**.
- Documento: [docs/rebranding/ENTREGA_1.md](docs/rebranding/ENTREGA_1.md). Contém:
  - auditoria com 13 problemas P0–P3, cada um com arquivo, causa, impacto, solução, complexidade e risco;
  - análise das imagens enviadas;
  - direção de arte e futebol × basquete;
  - Dynamic Duos com limites e regra de balanceamento;
  - migração não destrutiva da moeda para Rivals Credits;
  - roadmap, dependências, riscos e as 5 decisões que dependem do usuário.
- Propostas visuais: [brand/propostas/index.html](brand/propostas/index.html):
  - 6 identidades (A monograma DR, B wordmark, C rivalidade, D colecionismo, E editorial, F evolução da atual), cada uma em fundo escuro e claro, vertical, monocromática, reduzida (48–16 px), ícone, menu, embalagem e moeda;
  - 4 símbolos de Rivals Credits;
  - 3 paletas e a hierarquia tipográfica.
- SVGs editáveis em `brand/propostas/`, gerados por `node scripts/brand-propostas.mjs`. Os símbolos são desenhos próprios; os nomes usam Barlow Condensed (OFL), que será convertida em contorno na versão aprovada.
- **Não aplicado:** logo, moeda, paleta, regras novas. A próxima parte sem dependência de aprovação é a 2a do roadmap: carta própria a partir da arte importada e pacotes pelas categorias reais.

### Plano de evolução — Etapa 6, parte 34 (só cartas com foto, pasta fácil de achar, janela de confirmação nova), 17/12/2026
Pedidos:
- "ja remove do jogo as cartas que vc inventou que n tem fotos e deixa mais facil o lugar pra colcoca ras fotos";
- "esse ngc de esoclhe rficou muito feio ta parecendo program antigo".

**Feito**
- **Só cartas com foto (padrão do jogo):** na primeira abertura desta versão, o jogo grava `art_only_mode = 'sempre'` (tabela `settings`).
  - **Esporte com foto de pelo menos 30 jogadores:** só as cartas com foto aparecem nos pacotes, no Draft, na IA, no Fatal, nos desafios, na lista de cartas, na coleção e no "Preencher com as melhores".
  - **Esporte com menos de 30:** fica **fechado**. As telas de jogo mostram "faltam fotos", com um botão para a tela Artes. O servidor recusa com 409 abrir pacote, Liga, Draft, amistoso, Fatal e criar sala.
  - **Nada é apagado:** cartas, cópias dos perfis e histórico continuam no banco, só escondidos. Com a foto, a carta volta.
  - Na tela Artes dá para voltar ao modo antigo ("Mostrar também as cartas sem foto"). `KJH_ART_ONLY=auto` faz o mesmo na primeira abertura; o script de capturas usa isso. O e2e e os testes ficam no modo antigo porque não gravam a escolha.
- **Onde colocar as fotos (tela Artes):** a seção "Onde colocar as fotos" mostra o caminho exato de três pastas, com o botão **Abrir pasta**, que abre o Explorador de Arquivos:
  - a da extensão (`Downloads\2kdb-cartas`);
  - `minhas-cartas\futebol`;
  - `minhas-cartas\basquete`.
  - Explica que não é a pasta do programa (`Local\Programs\Draft Rivals`), onde o usuário procurou, e que as imagens ficam dentro de uma subpasta ou `.zip`.
  - **Procurar fotos agora** relê as pastas na hora. A pasta `minhas-cartas` agora também é relida a cada 2 minutos, como a da extensão; antes era só ao abrir.
  - Os caminhos só aparecem no computador que hospeda, porque contêm o nome do usuário do Windows. Abrir pasta, procurar e trocar a regra também só funcionam lá (403 pela rede). Abrir pasta só aceita as três pastas do jogo.
- **Janela de confirmação do jogo:** os 12 `confirm()` do navegador, que no app aparecia como caixinha do Windows, viraram uma janela no visual do jogo (`public/js/ui-dialog.js`). Ela tem título, botão de perigo em vermelho, Enter confirma, Esc ou clicar fora cancela, e o foco volta para onde estava. No pacote de escolha: "Escolher carta · Ficar com ela / Ver de novo".

**Verificado**
- Testes automáticos (teste HTTP novo):
  - modo antigo abre o pacote;
  - com "sempre" e sem fotos, pacote e Draft dão 409 com a mensagem, a lista e a coleção ficam vazias e as cópias continuam no banco;
  - com fotos de 30 jogadores, abre e só eles aparecem;
  - modo inválido dá 400, e pasta fora das do jogo dá 400.
- `npm test`: 192 passam.
- e2e 23/23. O e2e clica de verdade em "Confirmar" na janela nova, e a tela Artes confere a regra, as três pastas e "Procurar fotos agora".
- O e2e achou dois defeitos da troca, já corrigidos:
  - na troca de cartas, um parâmetro chamado `ask` escondia a função nova;
  - o clique automático do teste não rodava (o observador ligava antes de existir o `<html>`).
- Captura da tela de esporte fechado com o servidor real (sem fotos de futebol): "Futebol: faltam fotos", com o botão para a tela Artes.

**Próximo (pedido do usuário, ainda não feito)**
- Tipo da carta pelo nome da arte (ex.: Nebulosa, Destino à Glória, Ícone, Herói), em vez de tudo "Ouro · Base".
- Pacotes montados a partir dessas categorias, e arte dos pacotes refeita.

### Plano de evolução — Etapa 6, parte 33 (posição pela carta, não pela do jogador), 16/12/2026
Pedido: "é pela carta e n pela posição do jgaodr oficial" (o Paul George tem carta de SF/PF e aparecia como armador).

**Feito**
- **Extensão 5.2:** lê a posição que a lista mostra para cada carta (coluna POS/Position, ou uma célula só com posições, ex.: `SF/PF`, `CAM`) e grava a coluna `posicao` no `cartas.csv`. A coluna `repetida` ganhou o cabeçalho, que faltava: o jogo não a via.
- **Jogo:**
  - o importador lê `posicao` e guarda em `card_art.positions` (migration 019). Aceita códigos do 2K (PG, SG, SF, PF, C) e do FC em inglês ou português (CAM → MEI, ST → ATA…);
  - a mesma imagem importada de novo só completa a posição. Por isso basta passar a lista de novo com a extensão para as cartas já baixadas.
- **Onde vale:** quando a carta mostra uma arte com posição (a escolhida à mão ou a automática pelo overall), essa posição substitui a do banco:
  - no draft, nas opções por vaga (SQL + conferência pela arte);
  - no Meu time e no preenchimento automático;
  - no rodízio e nas regras do time;
  - no detalhe e nas listas de cartas, com `position_from_art` e a do banco em `db_position`.
- Sem arte com posição, continua a do banco (Wikidata).

**Verificado**
- `npm test`: 191 passam. Testes novos:
  - leitura de "SF/PF", "pg, sg", "CAM", "ST / LW";
  - a primeira importação sem a coluna vale o banco, e a segunda com `SF/PF` atualiza a mesma imagem e a tela mostra SF/PF;
  - no draft, armadores com carta de SF/PF não aparecem na vaga de PG.
- Extensão: leitura da posição testada numa tabela simulada no Chromium (coluna POS com quebra de linha, "SG / SF", célula solta "PG/SG", "CAM", linha sem posição e um time chamado "C. Hawks").
- e2e 23/23.

**O que ficou de fora**
- **Não testei no 2kdb nem no futbin de verdade** (os dois recusam acesso daqui). Se a lista deles não mostrar a posição em coluna ou célula própria, a coluna `posicao` sai vazia e vale a do banco. Nesse caso, mande um print da lista.
- O filtro "posição" da tela de cartas ainda filtra pela posição do banco.

### Plano de evolução — Etapa 6, parte 32 (opções do draft pela posição natural; extensão sem anúncio no print), 16/12/2026

**Feito**
- **Draft:** a vaga de titular agora sorteia primeiro só jogadores cuja posição **principal** é a da vaga. Antes, a vaga de PG aceitava qualquer SG, então apareciam alas-armadores (ex.: Paul George, Zach LaVine) como opção de armador. As posições compatíveis (`positions_ok`) só completam as opções quando faltam cartas da posição natural, o que acontece no modo "só com sua arte", com poucos jogadores. Vale para futebol e basquete. Escalar fora da posição natural e o rodízio continuam com a regra larga.
- **Extensão (v5.1):** no futbin, a carta não é salva se tiver anúncio, cabeçalho ou janela na frente, nem antes nem na hora do print. Não esconde nada da página.
- **fut.gg avaliado e não usado:** os termos da Stormstrike, dona do site, proíbem acesso automatizado ("bots, scrapers, or crawlers") e o uso do conteúdo sem autorização escrita.
- **futbin e 2kdb:** os dois recusaram a leitura automática do `robots.txt` e da página inicial (403). Os termos deles não puderam ser conferidos daqui. O usuário foi avisado para conferir no navegador antes de usar o modo automático.

**Verificado**
- `npm test`: 189 passam (no draft do basquete, as 5 opções de cada vaga têm a posição da vaga como principal).
- e2e completo.
- Extensão: as funções da página testadas no Chromium com uma página simulada (sem anúncio salva; anúncio fixo por cima, ou anúncio que aparece na hora, não salva).

**O que ficou de fora**
- ~~As posições vêm da Wikidata e às vezes discordam do 2K. Exemplo: Kasparas Jakučionis é PG/SG na Wikidata e SG/SF na carta do 2K. A extensão não lê a posição do site.~~ (Etapa 6, parte 33: vale a posição da carta.)

### Plano de evolução — Etapa 6, parte 31 (e2e estável e pendências antigas conferidas), 16/12/2026

**Feito**
- **Falhas ocasionais do e2e:** a causa provável era um clique logo depois de abrir a tela. A tela se redesenha quando chegam os dados (cartas, avisos), e o clique caía num botão que já tinha saído da página. Por isso falhava em passos diferentes, como "Preencher com as melhores" no basquete e o chat da sala. Agora cada tela aberta no e2e espera a rede ficar quieta (no máximo 5 s) antes de agir. O teste não ficou mais lento (~63 s).
- **Pendências antigas conferidas no código:**
  - convite direto, espectadores e tempo por jogada no Fatal entre amigos já estavam feitos (partes 4 a 6). A linha "Ainda abertos de antes" foi corrigida;
  - a atualização automática do app instalado também já existia (`electron-updater`, grátis). A anotação antiga foi corrigida.

**Verificado**
- e2e 23/23 em 5 execuções seguidas. Antes, 2 de 8 tinham falhado.

### Plano de evolução — Etapa 6, parte 30 (banco de reservas cobrindo as posições), 16/12/2026

**Feito**
- O banco continua aceitando qualquer posição, como no MyTEAM. Obrigar posição fixa tiraria liberdade do jogador.
- **"Preencher com as melhores"** agora põe primeiro o melhor reserva de cada grupo, e depois completa com os melhores pelo overall:
  - futebol (7 reservas): Goleiro, Defesa, Meio e Ataque;
  - basquete (5 reservas): Armador, Ala e Pivô.
  - Uma posição secundária da carta também conta para o grupo.
- **Aviso na tela Meu time:** "Banco sem reserva para: Goleiro…", com o efeito no jogo. No futebol, lesionado ou cansado é trocado por um reserva fora de posição. No basquete, o rodízio e a exclusão por 6 faltas põem gente fora de posição. Banco vazio não mostra o aviso.
- Os grupos ficam em `squad.json` → `bench_cover`, com os nomes. A API do time traz `bench_missing`.

**Verificado**
- `npm test`: 189 passam (futebol: o banco automático tem goleiro e nada falta; banco só com atacantes avisa Goleiro e não Ataque; banco vazio não avisa. Basquete: armador, ala e pivô no banco).
- e2e 23/23.

### Plano de evolução — Etapa 6, parte 29 (escolher a arte da carta quando há várias), 16/12/2026

**Feito**
- No detalhe da carta, quando o jogador tem mais de uma arte importada, aparece o painel "Escolher a arte (N)" com as miniaturas. Clicar numa delas faz essa arte valer para a carta. "Voltar à escolha automática" desfaz.
- A escolha é por carta: outras versões do mesmo jogador continuam com a escolha automática, que pega o overall do nome do arquivo mais perto do overall da carta.
- Só aceita arte do mesmo jogador da carta (409 se for de outro). Apagar a arte na tela Artes apaga a escolha, e a carta volta ao automático.
- A escolha vale para todos os perfis do computador, como as próprias artes. Por isso só quem está no computador que hospeda pode escolher (403 pela rede). Pela rede o painel aparece só para ver.
- Migration `018_card_art_choice.sql`. Rotas `GET /api/card-art/choices?card=` e `POST /api/card-art/choose` `{ card_id, art_id | null }`. A carta passa a trazer `art.chosen` e `art.options`.

**Verificado**
- `npm test`: 189 passam. O teste novo cobre automática, escolha, outro jogador recusado, volta ao automático e arte apagada.
- No navegador, com duas imagens de teste geradas aqui (retângulos coloridos com "imagem de teste", sem foto de ninguém) importadas por `minhas-cartas/basquete`: a carta trocou da arte 88 para a 95 ao clicar, sem erros no console. O e2e completo também passou.

### Plano de evolução — Etapa 6, parte 28 (coleções grandes pagam por etapas), 16/12/2026

**Feito**
- Coleções com 30 jogadores ou mais (clubes, nações, ligas e raridades) pagam por etapas: ao chegar em 25%, 50% e 75% dos jogadores, o jogador resgata a parte daquela etapa. Exemplo: o Brasil tem 613 jogadores e paga 6.130 moedas em 154, 307 e 460 jogadores, e o resto ao completar.
- **O prêmio total não muda.** A completa paga o que ainda não foi pago. Quem completa sem resgatar as etapas recebe tudo de uma vez, e as etapas aparecem como "pulada".
- Coleções pequenas (menos de 30) continuam como antes: só a completa paga.
- A lista mostra "Etapa alcançada! Resgatar". O detalhe mostra as 4 etapas com jogadores necessários, moedas e estado. O sino conta a etapa pronta como coleção para resgatar.
- Os limites ficam em `progression.json` → `sets.stages` (`min_players` 30, `percent` [25, 50, 75]). A migration `017_set_stages.sql` cria a tabela das etapas pagas.
- A conquista "Complete N coleções de time" continua contando só coleções completas.

**Verificado**
- `npm test`: 188 passam (teste novo com um clube de 40 jogadores: etapa de 25% paga 400, recusa antes da próxima, a completa paga as etapas puladas e a soma dá o prêmio cheio).
- e2e completo e captura do detalhe do Brasil conferida.

### Plano de evolução — Etapa 6, parte 27 (aviso de pacote liberado pelo nível), 16/12/2026

**Feito**
- A central de avisos (sino) mostra "Futebol: pacote Veterano liberado no nível 15" quando o nível libera um pacote. Se forem vários ao mesmo tempo, mostra quantos. O aviso leva à loja do esporte.
- O aviso some quando o jogador abre a loja daquele esporte. O servidor guarda o maior nível já visto em `user_statistics` (`level_packs_seen`, fora da lista de estatísticas da tela).

**Verificado**
- `npm test`: 187 passam (o teste de nível agora confere o aviso, e que só a loja aberta pela tela o apaga).
- e2e: 23/23 nas últimas 4 execuções. Em 8 execuções do dia, 2 falharam por tempo esgotado em passos diferentes (Meu time do basquete, chat da sala), sem relação com a mudança: os mesmos passos passaram em seguida.

**O que ficou de fora**
- ~~O e2e às vezes estoura o tempo de 15 s em passos pesados nesta máquina. Ainda não foi investigado.~~ (Etapa 6, parte 31.)

### Plano de evolução — Etapa 6, parte 26 (pacotes liberados por nível), 16/12/2026

**Feito**
- Pacotes da loja podem ter `min_level` (inteiro ≥ 2, validado ao carregar `server/catalog/packs.json`). O nível considerado é o do esporte do pacote, calculado pelo XP do jogador com a mesma curva da tela Progresso.
- Novos pacotes (sorteio com as mesmas regras dos demais, sem jogador inventado):
  - futebol: **Veterano** (15.000, nível 15) e **Hall do nível 40** (40.000, nível 40);
  - basquete: **Veterano** (16.000, nível 15) e **Elite do nível 40** (50.000, nível 40).
- O servidor recusa com 403 a abertura antes do nível, com a mensagem "Este pacote é liberado no nível N do futebol/basquete". Pacotes recebidos de prêmio (gratuitos) abrem sempre, mesmo que o modelo tenha nível mínimo.
- A loja mostra o pacote em cinza com "🔒 Liberado no nível N", e o botão vira "Nível N", desativado. Depois do nível aparece "Exclusivo do nível N+".
- Celular: a home e a tela Amigos passavam alguns pixels da largura quando havia cartas ou salas. A causa era uma coluna de grade `1fr`, que não encolhe abaixo do conteúdo. Agora é `minmax(0, 1fr)`. O passo de celular do e2e passou a dizer qual elemento estoura.

**Verificado**
- `npm test`: 187 passam (teste novo: 403 antes do nível, abre depois de ganhar XP, prêmio gratuito abre sempre, loja informa `locked`).
- e2e: 23/23 em 4 execuções seguidas. Captura da loja com os pacotes bloqueados conferida.

**O que ficou de fora**
- ~~Não há aviso quando o jogador atinge o nível de um pacote; ele só aparece liberado na loja.~~ (Etapa 6, parte 27.)

### Plano de evolução — Etapa 6, parte 25 (capturas automáticas das revelações por raridade), 16/12/2026
- `npm run revelacoes` (script `scripts/revelacoes.mjs`) captura a revelação de **cada raridade jogável** pela mesma animação da abertura de pacotes (`playOpening`):
  - sobe um servidor próprio com dados temporários;
  - para cada raridade, abre um "pacote" com a melhor carta dela, espera a carta aparecer e tira a captura;
  - no fim monta uma folha por esporte (`folha-futebol.png` e `folha-basquete.png`) e um `relatorio.json` com nível do efeito, tempo até a carta e erros;
  - termina com erro se alguma revelação não chegar à carta ou der erro no console.
- Raridade sem carta no banco (as promoções do futebol e os tiers 12 a 16 do basquete, que vêm da importação): usa a melhor carta real só com o visual da raridade, marcada **"(amostra)"** na folha, como na galeria. Os dados do jogador não mudam.
- **Primeira rodada:** 59 revelações (16 com carta da raridade e 43 de amostra), nenhuma com problema. Do nível 1 (Bronze, Ouro do basquete: ~4,5 s) ao nível 5 (Gama, Kintsugi, Invicto, GOAT: ~9,6 s).
- As capturas não entram no git (ficam em `artifacts/`).

### Plano de evolução — Etapa 6, parte 24 (celular), 16/12/2026
- **A página não rola mais para o lado no celular.** Antes, a carteira com os rótulos "MOEDAS · FUTEBOL/BASQUETE" deixava o topo com 449 px numa tela de 390, e o menu do perfil ficava fora da tela.
  - No celular a carteira mostra só o número e a moeda. O ponto verde (futebol) ou laranja (basquete) diz de qual esporte é, e o rótulo completo continua no `title`.
  - A marca e os espaços do topo ficam menores.
- **Menu "Mais" no celular:** abria cortado, porque fica dentro da barra de abas que rola para o lado. Agora abre fixo na tela, inteiro.
- A tabela de prêmios do Draft e da Liga não estoura mais a largura.
- e2e novo (23/23): no tamanho de um iPhone (390 px), 6 telas sem passar da largura e o menu "Mais" visível (captura `13-celular-menu`). 186 testes.
- Também marcados como superados os itens da Fase 7 sobre química das lendas e conferências do basquete: o basquete não tem mais química desde 15/12/2026.

### Plano de evolução — Etapa 6, parte 23 (revanche do Fatal com o mesmo baralho), 16/12/2026
- A sala do Fatal guarda as cópias que cada um escolheu ao ficar pronto. Na revanche, o lobby já vem com **o mesmo baralho da partida anterior**, com a marca "o mesmo da partida anterior".
- Se alguma carta foi vendida ou trocada nesse meio tempo, volta para a sugestão normal: o último baralho contra a IA ou os 7 melhores.
- Corrigido junto: a resposta de "Revanche" saía antes de a sala nova ser ligada à anterior.
- Teste: quem escolheu o baralho recebe o mesmo; quem usou o automático não recebe nada. 186 testes, e2e 22/22.

### Plano de evolução — Etapa 6, parte 22 (limite de perfis guardado no banco), 16/12/2026
- O limite de **10 perfis por hora por aparelho da rede** passa a ficar no banco (tabela `rate_limits`, migração 016). Antes, reiniciar o servidor zerava a contagem.
- **Ficam na memória, de propósito:** o limite de ações (120 em 10 s) e o do chat (1 mensagem a cada 0,8 s). Um reinício demora mais que a janela deles, então guardar no banco não protegeria nada e só geraria uma gravação a cada clique.
- Teste: servidor reiniciado com o mesmo banco continua recusando o 11º perfil. 186 testes.

### Plano de evolução — Etapa 6, parte 21 (desenho padrão escolhido na galeria), 16/12/2026
- Na vitrine da galeria (Basquete/Futebol → Mais → Raridades → clicar num modelo), escolher outra "opção de desenho" mostra **"Definir como padrão"**:
  - as cartas daquela raridade passam a usar esse desenho em todo o jogo: coleção, pacotes, times e a própria grade da galeria;
  - "Voltar ao original" desfaz.
- A escolha fica **neste aparelho** (no navegador, chave `kjh.cardTemplates`). Cada amigo escolhe o seu, e um não muda o do outro.
- A tabela da vitrine agora mostra o desenho que está na tela.
- **Bug corrigido antes de publicar:** a linha do padrão escrevia "null" na tela, pelo mesmo motivo do bug da tela Artes.
- e2e novo (22/22): define, confere a grade, recarrega, confere de novo e volta ao original (captura `06c-galeria-padrao`). 186 testes.

### Plano de evolução — Etapa 6, parte 20 (cansaço e lesões no futebol), 16/12/2026
- **Cansaço** na simulação do futebol (`fatigue` em `squad.json`): a partir dos 55 minutos cada titular rende 0,3% a menos por minuto, até 10%. Quem entra do banco está descansado.
- **Substituições de verdade:** antes, o reserva só entrava se tivesse overall maior que o titular, então o banco quase nunca jogava. Agora entra quando rende mais que o titular cansado até o fim do jogo (máximo de 3 por time).
- **Lesões** (`injury_per_team`, 0,12 por time e por jogo): o jogador sai. Entra o melhor reserva da posição (ou outro, fora de posição, com química 0), e isso gasta uma substituição. Sem reserva ou sem substituição sobrando, o time fica com um a menos. A linha do tempo mostra "✚ sai lesionado".
- **Medido** em 3.000 jogos entre titulares 84:
  - gols continuam em ~2,7 por jogo e lesões ficam em 0,24 por jogo;
  - com reservas 82 entram ~2,9 substituições por jogo;
  - com reservas 85, o time vence 44% dos jogos e o adversário sem banco 31% (antes: 36%).
- Teste: reserva um pouco pior entra por causa do cansaço, lesionado não volta, no máximo 3 substituições, time sem banco fica com um a menos. 186 testes, e2e 21/21.

### Plano de evolução — Etapa 6, parte 19 (prazo da troca escolhido por quem propõe), 16/12/2026
- Ao propor uma troca, dá para escolher o **prazo para responder: 12, 24, 48 (padrão) ou 72 horas**. A contraproposta herda o prazo da proposta original.
- O prazo fica guardado no histórico da própria troca (sem mudar o banco). A lista mostra `expire_hours` e o horário em que a troca expira.
- A varredura de trocas vencidas usa o prazo de cada uma.
- Teste: prazo fora da lista é recusado, a de 12 h vence e a de 72 h continua aberta depois de 49 h. 185 testes, e2e 21/21.

### Plano de evolução — Etapa 6, parte 18 (trocar missão da semana), 16/12/2026
- **Missões da semana também trocam**, uma vez por semana e por esporte (`swaps_per_week` em `progression.json`). A troca do dia continua à parte.
- A mesma rota `POST /api/:sport/missions/:id/swap` descobre se a missão é do dia ou da semana e responde com `period`.
- **Bug corrigido:** a lista da semana passava o índice da missão no lugar de "é do dia". Com isso, a 2ª e a 3ª missão semanal mostravam "Trocar", e o servidor recusava a troca (botão sem função). Agora o botão aparece só onde a troca é aceita.
- Teste: troca da semana, a do dia continua intacta, segunda troca na semana recusada, dia novo não libera a semanal e semana nova libera. 185 testes, e2e 21/21.

### Plano de evolução — Etapa 6, parte 17 (moderação do chat das salas), 16/12/2026
- **Apagar mensagem:** cada mensagem tem "apagar" para quem escreveu. Quem criou a sala pode apagar qualquer uma. A mensagem some para todos, ao vivo.
- **Silenciar pessoa:** "silenciar" numa mensagem de outra pessoa esconde tudo o que ela escreve, só para quem silenciou. Vale em todas as salas e aparelhos, porque fica guardado no perfil. Os silenciados aparecem embaixo do chat, com um botão para voltar a mostrar.
- Rotas: `POST /api/rooms/:id/chat-delete` e `POST /api/rooms/:id/mute`. Só quem enxerga a sala (membro ou espectador) pode usar.
- Teste HTTP (não apaga a mensagem dos outros, não se silencia, silenciar só para quem pediu, desfazer, dono apaga). O e2e silencia, desfaz e apaga entre as duas telas (captura `09a-chat-silenciado`). 185 testes, e2e 21/21.

### Plano de evolução — Etapa 6, parte 16 (cansaço no basquete), 16/12/2026
- **Cansaço** na simulação do basquete, com a configuração em `squad.json` (`fatigue`):
  - cada jogador tem energia de 0 a 1. Em quadra gasta a cada posse, no banco recupera, e entre os quartos todo mundo recupera um pouco (mais no intervalo);
  - sem energia o jogador rende até 15% a menos em todos os atributos.
- **Efeito:** o banco agora vale. Antes, um quinteto 85 com reservas 78 perdia 62% dos jogos para o mesmo quinteto sem reservas, porque os reservas só tiravam minutos dos titulares. Agora vence 55%. A pontuação não mudou (~217 por jogo).
- A IA do Draft e dos amistosos já escala 3 reservas, então ninguém leva vantagem de graça.
- **Não implementado (de propósito):**
  - "clutch": os dados dos jogadores não têm um atributo para isso, e inventar um seria criar estatística;
  - mando de quadra: o usuário é sempre o mandante na tela da partida, então seria só um bônus fixo para ele.
- Teste: time com banco mais fraco vence um igual sem banco e a pontuação continua realista. 185 testes, e2e 21/21.

### Plano de evolução — Etapa 6, parte 15 (faltas pessoais no basquete), 16/12/2026
- **Faltas pessoais** na simulação do basquete, com a configuração em `squad.json` (`common_foul_chance`, `foul_limit`):
  - falta comum na posse (sem arremesso) e falta no arremesso (lances livres e "and-one") contam para quem defendeu;
  - quem já tem muitas faltas se cuida (peso menor), e o marcador direto comete mais;
  - **com 6 faltas o jogador é excluído**: sai e o melhor reserva livre entra no lugar (de preferência na mesma posição). A linha do tempo mostra "excluído com 6 faltas".
- Medido em 2.000 jogos: **18,8 faltas por time e cerca de 0,05 exclusão por jogo**. A pontuação não mudou (~218 por jogo).
- O box score tem a coluna **FAL**, destacada em vermelho para quem chegou a 6. As colunas ficaram mais estreitas para caber tudo.
- Teste: médias, exclusão com 6 e excluído que não volta. 184 testes, e2e 21/21.

### Plano de evolução — Etapa 6, parte 14 (cartões nas partidas de futebol), 16/12/2026
- **Amarelo e vermelho** na simulação do futebol (Draft, Liga, Meu time e amistosos), com a configuração em `squad.json` (`yellow_per_team`, `red_per_team`, `red_card_penalty`):
  - zagueiros e volantes levam mais cartão, atacantes menos e goleiros quase nunca;
  - quem já tem amarelo se cuida (peso menor), mas dois amarelos viram vermelho;
  - **o expulso sai e não volta**: não marca, não dá assistência e não é substituído. Cada jogador a menos tira 3 pontos do ataque e da defesa do time até o fim;
  - para o jogo não acabar, ninguém é expulso abaixo de 7 jogadores.
- Medido em 2.000 jogos entre times iguais: **1,7 amarelo por time e 0,2 vermelho por jogo**, perto da média do futebol profissional. Mais da metade dos vermelhos vem do segundo amarelo.
- A tela da partida mostra o cartão (amarelo ou vermelho) na linha do tempo. O vermelho também fica marcado na barra do jogo.
- Teste: médias, expulso que não reaparece, segundo amarelo que vira vermelho e vantagem de quem tem um a mais. 183 testes, e2e 21/21.

### Plano de evolução — Etapa 6, parte 13 (telas só do computador que hospeda), 16/12/2026
- `GET /api/network` agora diz `local`, isto é, se o pedido veio do próprio computador do jogo.
- **Pela rede (amigos):**
  - o menu "Mais" não mostra mais "Importar / cadastrar" nem "Revisão";
  - abrir esses endereços direto mostra "Só no computador que hospeda", com o motivo;
  - a tela "Artes" mostra as artes e o histórico, sem "Apagar" e sem a busca de "ligar arquivo", com um aviso. O servidor já recusava essas ações, então eram botões sem função para quem vinha pela rede.
- **Bug corrigido:** a tela "Artes" mostrava a palavra "null" quando não havia importação rodando. O e2e agora falha se aparecer "null" ou "undefined" solto nessa tela.
- Conferido abrindo pelo endereço de rede num navegador de teste: aviso na tela de importar e menu só com "Todas as cartas" e "Raridades". O teste de segurança confere `local` falso pela rede e verdadeiro no próprio computador. 182 testes, e2e 21/21.

### Plano de evolução — Etapa 6, parte 12 (títulos de perfil pelo nível), 16/12/2026
- **Títulos de perfil** (`titles` em `progression.json`). São só aparência: não dão vantagem no jogo.
  - Futebol, nos níveis 10, 25, 50, 75 e 100: Promessa, Titular absoluto, Craque da rodada, Camisa 10, Lenda do gramado.
  - Basquete, nos mesmos níveis: Calouro, Sexto homem, Dono do garrafão, Cestinha, Lenda da quadra.
- No Perfil, a seção "Título" mostra todos: os bloqueados aparecem com o nível que falta, e dá para ficar sem título. O escolhido aparece ao lado do nome no Perfil, no menu do perfil e na lista de jogadores das salas.
- Guardado em `users.avatar_json` (campo `title`), sem migration nova. O servidor confere o nível antes de aceitar.
- Rotas: `GET /api/titles` e `POST /api/titles {title}` (`null` tira o título). `/api/me` traz `title_name`.
- Teste e2e: em 1 de 10 execuções, o passo "chat e revanche" esperou além do limite. Não se repetiu nas outras 9. O relatório do e2e agora mostra em qual seletor ele travou, para achar a causa se voltar.
- Testes: 182 (títulos bloqueados/liberados por esporte, escolha, nome). O e2e confere a seção e tira a captura `12-perfil-titulos`, 21/21.

### Plano de evolução — Etapa 6, parte 11 (coleções por raridade), 16/12/2026
- Novo botão **Raridades** na aba Coleções, nos dois esportes. Para completar, é preciso uma carta daquela raridade de cada jogador que já teve uma (por exemplo, todos os que têm carta Ouro). O prêmio é de 40 moedas por jogador, com resgate uma vez.
- A migration `015_rarity_sets.sql` refaz `user_theme_sets` para aceitar o tipo `rarity` (o SQLite não muda CHECK), sem perder os resgates de antes.
- A central de avisos também conta as coleções de raridade completas.
- Testes: coleção Ouro com total, progresso, recusa de resgate incompleto e detalhe. O e2e abre a aba. 181 testes, e2e 21/21.

### Plano de evolução — Etapa 6, parte 10 (carga das salas de Draft), 15/12/2026
- `node scripts/load-rooms.mjs draft 10`: 10 salas de Draft com 4 jogadores cada (40 pessoas montando o time ao mesmo tempo pela API, com formação, capitão, 11 posições e partidas).
- No fim confere: todas as salas terminaram, o ranking tem todos e está em ordem, o prêmio pago bate com a colocação e a coleção de ninguém mudou.
- Resultado aqui: 10/10 em 3 s, 1.220 pedidos, sem erro. Cada passo do draft leva cerca de 95 ms (p95 141 ms). O passo mais lento, cerca de 1,7 s, é o "terminar", que simula as partidas.
- Versão leve no `npm test` (3 salas × 4 jogadores). 181 testes.

### Plano de evolução — Etapa 6, parte 9 (central de avisos), 15/12/2026
- **Sino na barra de cima**, ao lado das moedas, com o número de coisas esperando por você **nos dois esportes**: bônus diário, missões e conquistas para resgatar, coleções completas (time, nação, liga), pacotes guardados, convites para sala e trocas que dependem de você (proposta recebida ou aceite para confirmar).
- Cada aviso é um link para a tela certa. A lista atualiza ao trocar de tela, no máximo a cada 3 s.
- Rota `GET /api/notices` → `{ total, notices: [{ sport, kind, count, text, href }] }`. Só lê: não resgata nada sozinho.
- Testes: o convite aparece na central (com o link de Amigos) e sem sessão dá 401. O e2e abre o sino com o bônus diário (captura `02a-avisos`). 180 testes, e2e 21/21.

### Plano de evolução — Etapa 6, parte 8 (trava do PIN no banco e coleções por nação e liga), 15/12/2026
Pedido: "continua as fases por enquanto mantém o nome Draft Rivals". O nome fica **Draft Rivals**.
- **Trava do PIN no banco** (migration `013_login_locks.sql`). Antes ficava na memória e reiniciar o servidor zerava a contagem. As regras não mudaram: 5 erros travam, e cada trava dura o dobro, até 1 h. O teste agora reinicia o servidor com o mesmo banco e confere que a trava continua.
- **Coleções por nação e por liga** (migration `014_theme_sets.sql`). A aba "Coleções" (antes "Coleções de time") tem três botões: Clubes, Nações e Ligas. O basquete tem só Times e Nações, porque lá a liga é uma só.
  - A regra é a mesma das de time: uma carta de cada jogador, qualquer versão. O prêmio é de 40 moedas por jogador, com resgate uma vez.
  - Nas nações grandes o prêmio é alto (Brasil: 613 jogadores), mas completar é proporcionalmente difícil. *(Etapa 6, parte 28: coleções com 30+ jogadores pagam por etapas.)*
  - A conquista "Complete N coleções de time" continua contando só as de time.
  - API: `GET /api/:esporte/sets?kind=team|nation|league`. Os ids de nação e liga levam o tipo na frente (`nation:…`, `league:…`). Detalhe e resgate usam as rotas que já existiam.
- Testes: 180 (nação/liga e trava depois de reiniciar). O e2e abre a aba Nações (captura `08a-progress-nations`), 21/21.

### Plano de evolução — Etapa 6, parte 7 (desafios de ligação e de clube da semana), 15/12/2026
- **Cartas ligadas** (`linked_min`, futebol): uma carta conta se outra do grupo tem o mesmo clube, a mesma liga ou a mesma nação. É a ligação da química **sem depender de formação** (desafio não tem campo), e o texto diz isso. Novo desafio "Time entrosado" (categoria Química): as 5 cartas ligadas, overall 70+, 900 moedas, uma vez.
- **Clube da semana** (`featured_team_min`): o clube (ou franquia) muda toda semana. É sorteado de forma fixa pela semana e pelo desafio, **só entre clubes com pelo menos o dobro das cartas pedidas disponíveis nos pacotes**. Isso respeita a regra "só com sua arte", então não aparece clube cujas cartas não saem. O nome do clube vem dos dados importados, nada inventado.
- Sem clube que sirva, o desafio aparece como indisponível, com o motivo, e não deixa montar.
- Novos semanais: "Clube da semana" (futebol: 3 do clube, 600 moedas + Ouro) e "Franquia da semana" (basquete: 2 da franquia, 600 + Esmeralda).
- Testes: ligação (conta e recusa), clube da semana (mesmo clube na mesma semana, entrega com e sem o clube). 179 testes, e2e 21/21.

### Plano de evolução — Etapa 6, parte 6 (espectadores nas salas), 15/12/2026
- Em "Jogar com amigos", o botão **Assistir** ao lado de "Entrar" usa o código para ver a sala **sem ocupar vaga** (até 8 espectadores, `multiplayer.max_spectators` em `modes.json`).
- O espectador recebe tudo ao vivo pelo WebSocket. No Fatal ele vê o placar, a vez de quem, o relógio da jogada e as rodadas: **só as cartas já reveladas**, nunca a mão de ninguém nem a carta escolhida antes da resposta. No Draft vê o andamento e o ranking.
- Pode usar o chat. Não fica pronto, não joga e não ganha moedas (as ações de jogador recusam com 404). Se ainda houver vaga no lobby, tem o botão **Entrar como jogador**. "Parar de assistir" tira o nome da lista sem mexer na partida.
- Os jogadores veem "Assistindo (N): nomes" embaixo dos participantes.
- Rotas: `POST /api/rooms/spectate {code}`; `GET /api/rooms/:id` e o `watch` do WebSocket aceitam membro ou espectador; `leave` também serve para o espectador sair.
- Testes: `tests/multi.test.js` (vaga livre, carta escondida, não joga, chat, saída). O e2e tem uma terceira pessoa assistindo ao Fatal do começo ao fim (captura `09-room-fatal-espectador`). 178 testes, e2e 21/21.

### Plano de evolução — Etapa 6, parte 5 (convite direto para a sala), 15/12/2026
- Quem está numa sala esperando jogadores convida um amigo **pelo nome de usuário** (campo "Convidar amigo", com sugestão dos perfis do servidor). Não precisa mais passar o código.
- O convite fica guardado na própria sala (até 20) e só vale enquanto ela espera jogadores. Não dá para convidar a si mesmo, quem já está na sala ou numa sala cheia.
- O convidado recebe **aviso ao vivo** (mensagem `invites` do WebSocket) e vê a lista "Convites" em "Jogar com amigos", com o botão **Entrar** (usa o mesmo caminho do código). O convite some quando ele entra, a sala começa ou enche.
- Rotas: `POST /api/rooms/:id/invite {username}`; os convites vêm junto em `GET /api/:esporte/rooms` (`invites`).
- Testes: `tests/multi.test.js` (convite, erros, aviso ao vivo, só o convidado vê, some ao entrar). O e2e agora coloca a segunda pessoa na sala de Fatal **pelo convite**. 177 testes, e2e 21/21.

### Plano de evolução — Etapa 6, parte 4 (tempo por jogada no Fatal entre amigos), 15/12/2026
- **Cada jogada tem 45 segundos** (`multiplayer.move_seconds` em `modes.json`). A tela mostra "Você tem Ns para jogar" ou "Fulano tem Ns para jogar", em vermelho nos últimos 10 s.
- **Tempo esgotado:** o servidor joga pelo atrasado a melhor carta e a melhor categoria (a mesma regra da IA gulosa). Isso vale tanto para escolher quanto para responder, e a partida não trava mais quando alguém some sem cair. Quem teve jogada automática vê "O tempo acabou N× e o jogo jogou por você".
- Um relógio no servidor confere as salas a cada 5 s. A lógica da jogada passou para uma função só (`applyMove`), usada pela jogada normal e pela automática.
- O W.O. (desconectado por 1 minuto) continua igual. Partidas antigas sem horário de início não ganham relógio.
- Teste novo: prazo visível, escolha e resposta automáticas e novo prazo para a jogada seguinte (176 testes, e2e 21/21).

### Plano de evolução — Etapa 6, parte 3 (desafios com prazo, grupos e raridade), 15/12/2026
- **Desafios da semana** (categoria "Da semana", no topo da lista): valem uma vez por semana e voltam toda segunda (00:00 UTC). O selo mostra "semanal · N dia(s)" e, depois de feito, "Feito nesta semana · volta em N dia(s)".
  - Futebol: "Faxina de prata" (5 Prata → 400 + Prata) e "Ouro da semana" (3 Ouro → Ouro).
  - Basquete: "Faxina de ouro" (5 Ouro → 400 + Esmeralda) e "Esmeraldas da semana" (2 Esmeralda/Safira → Safira).
  - Dão destino às repetidas, que agora vendem por pouco.
- **Requisito novo de raridade** (`rarity_in`): "Pelo menos N cartas Prata", com o nome da raridade tirado do catálogo.
- **Grupos de desafios** (`challenge_groups` em `modes.json`): terminar todos os desafios do grupo dá um prêmio extra, uma vez. A tela mostra o progresso de cada grupo, e cada desafio diz a que grupo pertence.
  - Futebol: "Caminho do iniciante" (1.000 + Ouro) e "Montando a seleção" (Jumbo).
  - Basquete: "Caminho do iniciante" (1.000 + Safira) e "Especialistas" (Ametista).
- Requisitos de química e de clube específico ficaram de fora. A química depende da formação, e um clube fixo poderia não existir com a regra "só com sua arte". (Resolvido na parte 7 com "cartas ligadas" e "clube da semana".)
- Testes: raridade, semanal (recusa na mesma semana, volta na seguinte) e grupo (paga uma vez, pacote em "Seus pacotes"). O e2e confere os grupos e o selo semanal. 175 testes, e2e 21/21.

### Plano de evolução — Etapa 6, parte 2 (pacote grátis não vira fonte de moedas), 15/12/2026
- **Problema achado na conta da economia:** com o pacote grátis infinito e a coleção cheia, cada abertura vira 5 repetidas. Isso dava ≈ 500 moedas por Bronze e ≈ 1.200 por Básico (as cartas Ouro do basquete vendem por 150 a 400). Com a abertura rápida, eram milhares de moedas por minuto, mais que uma temporada inteira de Liga.
- **Regra nova (o pacote continua infinito):** a cópia que saiu de um pacote grátis vende por **10%** do valor (`free_pack_sell_multiplier` em `packs.json`; mínimo 1 moeda). Cópias de pacotes pagos, prêmios, desafios e trocas valem o preço cheio.
- **"Vender repetidas" escolhe as cópias certas:** fica na coleção a cópia de menor valor (a do pacote grátis) e saem as mais valiosas. A coleção, o painel da carta e o resumo da abertura mostram o total real (`dup_sell_total`), e o selo "Grátis" na loja explica a regra.
- Testes: venda da cópia grátis a 10%, e uma mistura de cópia paga com cópia grátis (a paga sai, a grátis fica, o total bate). 174 testes, e2e 21/21.

### Plano de evolução — Etapa 6, parte 1 (Liga ligada à progressão e ao Início), 15/12/2026
- **Liga conta para a progressão:**
  - XP por jogo (vitória 25, empate 12, derrota 6), por título (120) e por acesso (60).
  - Missão do dia "Jogue 2 jogos de Liga" e da semana "Vença 6 jogos de Liga".
  - Gols e pontos da Liga contam nas missões de gols/pontos (texto atualizado).
  - Conquistas novas no grupo "Liga": "Taça na estante" (1 título), "Clube gigante" (10 títulos) e "Rumo à Elite" (subir 3 vezes).
  - O Draft rápido já contava como jogo de Draft.
- **Seu time sempre como mandante** nos jogos de Liga, inclusive nos playoffs, para a tela da partida mostrar o seu time à esquerda.
- **Tela Artes mostra a importação em andamento** (ao abrir o jogo ou quando a extensão baixa cartas): arquivo atual e "N de M", atualizando a cada 2,5 s até terminar. Com isso a **Etapa 4 está concluída**.
- **README** com as Etapas 3, 4 e 4B na tabela "O que já tem".
- **Início:** bloco "Liga" com a temporada em andamento de cada esporte (divisão, rodada ou fase) ou "Começar temporada", mais a Draft League em andamento, com atalho direto.

### Plano de evolução — Etapa 5, parte 1 (testes dos modos novos) e primeira calibragem, 15/12/2026
- **Teste novo `tests/economy.test.js`:**
  - Liga do basquete inteira pelo servidor (HTTP): pede perfil, não começa sem time escalado, outro perfil não joga a sua liga (404), sem empates no basquete, histórico.
  - Rotas da tela Artes pelo HTTP.
  - Conta das moedas por modo.
- **Bug achado e corrigido:** "Apagar" e "Ligar" da tela Artes não chegavam ao servidor. A trava que só deixa passar GET vinha antes dessas rotas, então o app respondia "Método não suportado". As rotas agora vêm antes da trava, e o teste HTTP cobre as duas.
- **Economia medida** (time forte, média de 6 temporadas e 10 drafts rápidos no teste):
  - Liga: ≈ 6.500 moedas por temporada (≈ 720 por jogo, subindo de divisão a cada temporada).
  - Draft rápido: ≈ 240 por partida.
  - Por posição: campeão da Terceira ≈ 3.800 + pacote Prata/Esmeralda; campeão da Elite ≈ 9.000 + Jumbo/Ametista.
  - Comparação com a loja: Prata 1.200, Ouro 3.000, Jumbo 15.000.
- **Calibragem:** a Draft League era grátis e pagava como uma temporada inteira com um time de draft (capitão 86+), dinheiro fácil demais. Agora custa **1.500** (o Draft clássico custa 1.000 por 4 jogos) e joga na **Primeira divisão** (IA ~82, ×1,8), que combina com a força de um time de draft. O botão mostra o preço e fica desativado sem moedas.
- e2e: o passo da Draft League abandona antes um draft clássico que tenha ficado aberto (dependia do resultado do sorteio) e captura a tela do Draft com os três botões (21/21). Total: 173 testes.

### Plano de evolução — Etapa 4B, parte 3 (Draft League), 15/12/2026
- **Botão "Draft League"** na tela Draft (grátis), ao lado do Draft clássico e do Draft rápido. A montagem é igual. Com o time pronto, "Começar a Draft League" leva para a aba Liga (`#/<esporte>/liga/draft`), e o time do draft joga a mesma liga da franquia: 7 clubes da IA, turno único e playoffs.
- **Divisão fixa** (Primeira desde a calibragem da Etapa 5; entrada 1.500), **sem acesso nem rebaixamento**, e a divisão da franquia não muda. Moedas por jogo e prêmio de fim de temporada iguais aos da Liga, com pacote para o campeão.
- Corre em paralelo com a franquia (uma de cada por esporte). Quando a liga começa, o draft sai de "em andamento", então dá para montar outro draft enquanto ela corre. No histórico do Draft aparece como "Draft League". A aba Liga mostra o atalho "Draft League em andamento".
- Banco: migração 012 (`kind` e `draft_id` em `franchise_seasons`). Testes: unitário da Draft League e e2e "Draft League" no futebol (171 testes, e2e 21/21).
- **Com isso, os três modos da Etapa 4B estão feitos.** Próximo passo: Etapa 5 (testes) e Etapa 6 (refino e balanceamento das moedas).

### Plano de evolução — Etapa 4B, parte 2 (Liga / franquia), 15/12/2026
- **Aba nova "Liga"** no futebol e no basquete, entre Meu time e Draft. O time salvo em "Meu time" joga uma temporada contra 7 clubes da IA.
- **Clubes inventados** (nomes próprios do jogo, sem nomes de clubes reais), com elencos de **cartas reais** perto do nível da divisão, uns um pouco abaixo e outros acima. O elenco de cada clube fica fixo na temporada. A regra "só com sua arte" vale também para eles.
- **Formato:** turno único (7 rodadas, os outros jogos da rodada são simulados), tabela com pontos (3/1/0), saldo e gols, e playoffs dos 4 primeiros (1º×4º, 2º×3º, final). Fora dos playoffs, o resto é simulado e a temporada acaba.
- **4 divisões:** Terceira (IA ~74 no futebol, ~75 no basquete) → Segunda → Primeira → Elite (~86/87). Os 2 primeiros da tabela sobem e os 2 últimos caem. A próxima temporada começa na divisão nova.
- **Moedas:** 200, 70 ou 30 por vitória, empate ou derrota, multiplicadas pela divisão (×1 a ×2,4). No fim, prêmio por colocação (campeão 2.000 × divisão) e pacote para o campeão (Prata/Ouro/Ouro Premium/Jumbo no futebol; Esmeralda/Safira/Rubi/Ametista no basquete), que vai para "Seus pacotes". Abandonar mantém as moedas dos jogos, sem prêmio final e sem mudar de divisão.
- O time evolui: cada rodada usa o "Meu time" da hora, então cartas novas dos pacotes já entram.
- Banco: migração 011 (`franchise_seasons`; `leagues` já era a tabela das ligas reais). API: `GET/POST /api/:esporte/league`, `GET /api/:esporte/league/history`, `POST /api/seasons/:id/play|abandon`.
- Testes: temporada completa no unitário (tabela fecha, todos jogam 7, moedas batem, acesso e divisão da próxima) e e2e "basquete: Liga" (170 testes, e2e 20/20).

### Plano de evolução — Etapa 4B, parte 1 (Draft rápido), 15/12/2026
- **Draft rápido** na tela Draft, ao lado de "Começar draft": mesma montagem (formação, capitão, 1 entre 5 por posição, banco), mas **uma partida só** contra a IA (overall 82 no futebol, 84 no basquete). Depois o draft acaba e já dá para montar outro.
- **Entrada grátis.** Vitória rende 450 moedas e derrota 100, até 15 partidas premiadas por dia por esporte. Depois disso joga sem moedas, e a tela avisa. Valores em `server/catalog/squad.json` (`quick_draft`).
- O Draft clássico (mata-mata de 4 jogos, entrada de 1.000, pacote do campeão) continua igual.
- O histórico mostra "Rápido · vitória/derrota". Testes: unitário novo (entrada, uma partida, moedas, limite diário) e o e2e do basquete agora joga o Draft rápido (169 testes, e2e 19/19).

### Plano de evolução — Etapa 4, parte 3 (tela Artes e histórico de importação), 15/12/2026
- **Histórico no banco** (migração 009, `card_art_imports`): cada importação automática (pasta `minhas-cartas` ou `Downloads/2kdb-cartas`) guarda o resumo (importadas, repetidas, sem jogador, ambíguas) e a lista dos arquivos pendentes. Os `relatorio-*.json` na pasta continuam.
- **Tela "Artes"** (`#/artes`, botão "Gerenciar artes e importações" no Perfil): estado da regra "só com sua arte" por esporte, lista das artes com prévia, busca por jogador ou arquivo, paginação de 60 em 60 e botão **Apagar**, que remove o arquivo e o registro. O histórico mostra cada importação, com "Revisar N arquivo(s)" listando quem não achou jogador ou ficou ambíguo, e os candidatos.
- **Ligar à mão** (migração 010, `card_art_links`): em "Revisar", cada arquivo pendente tem uma busca de jogador. Escolhido o jogador, a ligação fica salva e o jogo importa o arquivo da origem na hora (o .zip ou a pasta ainda precisam existir; se não existirem, entra na próxima exportação). A ligação vale como o mapa CSV em todas as importações seguintes.
- **Segurança:** apagar (`DELETE /api/card-art/:id`) e ligar (`POST /api/card-art/link`) só funciona no computador onde o jogo roda. Amigos na rede recebem 403. A listagem (`GET /api/card-art/manage`) é só leitura.
- Testes: o histórico e a busca entram no teste da importação do .zip; o e2e ganhou o passo "perfil → tela Artes" (19/19).

### Plano de evolução — Etapa 4, parte 1 (só jogadores com a sua arte), 15/12/2026
- Com **30 ou mais jogadores com arte importada** num esporte, pacotes, Draft (capitão e opções), times da IA, baralho da IA no Fatal e a lista "Faltando" da Coleção usam **só esses jogadores**. Abaixo disso a regra fica desligada para o jogo não travar por falta de cartas.
- O Perfil mostra o estado por esporte: "Só com sua arte: ligado (N jogadores)" ou "desligado (N de 30)".
- **Só a versão que a arte mostra:** quando a arte traz o overall (a extensão grava no nome do arquivo e no `cartas.csv`), o jogador só sai na carta com esse overall (±2). Ex.: arte do Sabonis 95 → não sai Sabonis 80 inventado em outro tier. Arte sem overall libera todas as versões do jogador.
- Cartas que você já tem continuam na coleção.
- Teste novo: com poucas artes nada muda; com 30, o sorteio só traz jogadores com arte (168 testes).

### Atualização dentro do app (sem baixar outro instalador), 15/12/2026
- **Pedido:** não ter mais de baixar o instalador inteiro pelo navegador a cada versão.
- **Como ficou:** o jogo instalado usa o `electron-updater`, do mesmo projeto do electron-builder (MIT, sem parte nativa, sem serviço pago). Ele lê o `latest.yml` da release "jogo" no GitHub, baixa em segundo plano só os blocos que mudaram (`.blockmap`) e instala em silêncio no mesmo lugar ao reiniciar, ou ao fechar o jogo se a pessoa escolher "Depois". O progresso aparece na barra de tarefas e no menu Ajuda. Perfis, moedas e coleções ficam na pasta de dados e não mudam.
- **Empacotamento:** a versão sobe a cada build (`0.12.<número do build>`). O instalador sai com a versão no nome e o GitHub Actions publica esse arquivo, o `.blockmap` e o `latest.yml`, além das cópias de nome fixo para o botão de download. Guarda as 6 versões mais novas para o download parcial funcionar e confere no Windows que o app tem o `app-update.yml`.
- **Portátil:** um `.exe` só não se atualiza sozinho, então continua avisando e abrindo o link do portátil novo.
- **Transição:** quem tem a versão antiga ainda vê o aviso antigo e precisa baixar o instalador **mais uma vez**. A partir dessa instalação, as próximas versões chegam sozinhas.

### Plano de evolução — Etapa 3, parte 3 (arte dos pacotes e revelação de carta boa), 15/12/2026
- **Pacotes redesenhados:** cada pacote tem cor e padrão próprios no catálogo (`hue` + `motif`: listras, chevron, grade, estrelas, raios, "três cartas" na Escolha), o nome grande no meio, a marca Duelo no topo, o esporte, a quantidade num selo e uma faixa "Grátis" / "Escolha" no canto. A película arco-íris que deixava todos arroxeados saiu. Ouro, Ouro Premium (preto e ouro) e Jumbo (pérola) não são mais iguais; Herói (vinho e ouro) e Ídolo (marfim) também não.
- **Verso das cartas** com a marca Duelo no lugar do "DR" em texto.
- **Carta muito boa ganha destaque** (nível 3 em diante, por exemplo Safira 86): uma faixa de anúncio cruza a tela antes da virada ("Carta rara", "Carta de elite", "Puxada máxima", com o nome da raridade, sem dizer quem é), holofotes girando atrás da carta e o overall subindo até o valor. Nível 4–5: barras de cinema fecham a cena até a virada, a carta treme mais e a borda da tela pulsa na cor da raridade. Tudo some com "reduzir movimento".
- **Resumo da abertura com a melhor carta em destaque:** ela fica grande à esquerda, com "Melhor carta", overall e raridade; as outras numa grade ao lado, menores nos pacotes grandes (o Jumbo de 20 cabe numa tela 1280×900). Contagem de novas e repetidas no topo. No pacote de escolha todas continuam do mesmo tamanho, porque são opções equivalentes.
- **Coleção com painel de detalhe:** clicar numa carta seleciona e mostra ao lado a carta grande, posição, clube/time, nação, origem do rating, cópias e valor de venda. Ações: "Usar no time", "Vender repetidas" (só aparece quando há cópia extra) e "Ver página da carta". Ctrl+clique ainda abre a página. Em telas estreitas, o painel vai para baixo.
- **Identidade por esporte nas telas de jogo:** Futebol = Estádio (títulos em itálico, linhas finas de campo ao fundo, botões com corte em ângulo) e Basquete = Arena (títulos retos em caixa alta, linhas de quadra, botões retos, filete laranja nos blocos). Coleção, Social, Início e Perfil ficam neutros. Só CSS (`base.css`).
- Capturas: `docs/auditoria/depois/pacotes-futebol.webp`, `abertura-faixa.webp`, `abertura-revelacao.webp` e `abertura-resumo.webp`.

### Plano de evolução — Etapa 3, parte 2 (placar, basquete sem química, pacote grátis), 15/12/2026
- **Placar com cara de transmissão** nos dois esportes: faixa com os times (o seu na cor do esporte), placar em blocos que pulsam no ponto/gol, período e relógio no meio, selo "Ao vivo" → "Encerrado".
- **Basquete sem química** (como no MyTEAM): o time conta só pelo overall. Na posição certa a carta ainda mostra o aviso visual, fora dela não; a sala multijogador não mostra mais a coluna de química no basquete.
- **Arte da carta na quadra**: com "Usar minhas artes" ligado, os chips do Draft/Meu time do basquete mostram a arte importada.
- **Pacote grátis sem limite** (estilo MADFUT): Bronze no futebol e Básico no basquete custam 0 e abrem quantas vezes quiser. Chance baixa de carta boa; as exclusivas de outros pacotes (Herói, Ídolo, Ametista para cima) nunca saem nele.
- **Venda só de repetida:** a venda rápida recusa a última cópia de uma carta, em qualquer pacote.
- Testes: 167 unitários e 18/18 de ponta a ponta (o e2e confere que o Bronze não cobra moedas).

## O que ficou de fora da Etapa 3, parte 2 (para revisar)
- As moedas continuam vindo também do bônus diário, das missões, do Draft e dos amistosos; a Liga (Etapa 4B) vira a fonte principal.
- ✅ Pacote grátis sem espera entre aberturas: repetidas dele agora vendem por 10% (Etapa 6, parte 2).

### Plano de evolução — Etapa 3, parte 1 (barra, Início e Perfil), 15/12/2026
- **Barra principal com 6 destinos:** Início · Futebol · Basquete · Coleção · Social · Perfil. Abaixo, a barra do esporte com as abas de jogo (Pacotes, Meu time, Draft, Fatal, Desafios, Progresso e "Mais"). Na Coleção e no Social, a barra de baixo só escolhe o esporte. Nenhuma tela saiu; as rotas antigas (`#/futebol/colecao`, `#/futebol/amigos`…) continuam as mesmas.
- **Carteira legível:** as duas moedas sempre visíveis, com ícone e legenda "moedas · futebol" / "moedas · basquete"; a do esporte aberto vem primeiro.
- **Início novo** (`public/js/home.js`): palco com a sua melhor carta de verdade (link para o detalhe), "Abrir pacote", "Pegar bônus diário" (só quando disponível; usa o bônus real), entradas Estádio/Arena com seus números, últimas cartas dos pacotes e atalhos. Sem perfil, o palco mostra a entrada; sem cartas, o primeiro pacote.
- **Perfil novo** (`#/perfil`): nível, moedas, cartas e % da coleção por esporte, chave "Usar minhas artes de carta" e sair.
- Paleta "Noite de jogo" nos tokens de `base.css` (fundo #0A0D12, laranja #FF7A2E…).
- Teste de ponta a ponta novo: barra de 6 destinos, melhor carta, últimas cartas, perfil e Coleção (18/18). Capturas "depois" em `docs/auditoria/depois/`.

## O que ficou de fora da Etapa 3, parte 1 (para revisar)
- Coleção, telas dos esportes e abertura de pacotes ainda com o visual anterior (próximas partes).
- ~~Layout de celular só ajustado no básico (a barra quebra em duas linhas).~~ Etapa 6, parte 24: nada passa da largura, menu "Mais" inteiro e checagem no e2e.

### Logo "Duelo", 15/12/2026
- Duas setas frente a frente (verde × laranja), formas próprias. Aplicado no ícone do app/instalador (`build/icon.svg`/`icon.png`), favicon, barra do jogo e banner do README (agora `docs/img/banner.png`). Escolha "por enquanto": trocar é só refazer esses quatro arquivos.

### Extensão "Baixar Cartas" no projeto, 15/12/2026
- Junção do branch `claude/extensao-cartas-automatica`: a extensão fica em `ferramentas/extensao-cartas` e passa a ser a **fonte principal das imagens das cartas**. O jogo lê `Downloads/2kdb-cartas/<jogo>` ao abrir e a cada 2 minutos; no app de Windows, **Jogo → Abrir pasta das cartas baixadas (extensão)**.
- A pasta `minhas-cartas` (zip/pasta manual) continua funcionando.
- Conflitos resolvidos mantendo o nome Draft Rivals; 166 testes passando.
- A extensão só foi testada contra páginas falsas nos testes; o uso real no 2kdb/futbin é feito por você, no seu navegador.

## O que ficou de fora da Etapa 2 (para revisar)
- Awwwards e Designspells não analisados (bloqueados daqui): dá para analisar links específicos que você mandar.
- O itálico verdadeiro do Barlow Condensed não está no projeto; o protótipo usa itálico sintético.
- A sequência de abertura (luz da raridade antes da carta) está só descrita, não prototipada em movimento.
- Logotipo e checagem de domínio/marca continuam para depois.

### Plano de evolução — Etapa 1 (auditoria) e Etapa 8 (skills e agentes), 15/12/2026
- **Auditoria** do código e das telas, com capturas "antes" em 1280×800 e 1920×1080: [docs/auditoria/FASE1_AUDITORIA.md](docs/auditoria/FASE1_AUDITORIA.md). Principais achados: Home vazia (só logo e esportes), 8 abas repetidas por esporte, sem área de Perfil/Social, telas presas em ~1200 px em monitores grandes, caixas com borda em tudo, coleção que começa por barras de progresso, cartas de futebol sem foto, artes importadas sem fila de revisão nem histórico.
- **Mapa técnico** para não reler o repositório a cada tarefa: [docs/MAPA_TECNICO.md](docs/MAPA_TECNICO.md).
- **`npm run capturas`** (`scripts/capturas.mjs`): telas principais nos dois tamanhos, para comparar antes/depois.
- **Skills instaladas no projeto** (`.claude/skills/`): Frontend Design (Anthropic) e Web Design Guidelines (Vercel). UI/UX Pro Max ativado como plugin do projeto (`.claude/settings.json`). Avaliação de todas as pedidas, inclusive as não instaladas: [SKILLS_E_AGENTES.md](docs/auditoria/SKILLS_E_AGENTES.md).
- **Quatro agentes** (`.claude/agents/`): design-director, ui-ux-reviewer, game-experience-designer, qa-engineer, com dono por arquivo: [docs/AGENTES.md](docs/AGENTES.md).
- **Nome novo: Draft Rivals.** Mudou: título da janela, logo do topo e da Home, arte dos pacotes e da costa da carta, ícone, favicon, banner, instalador, atalhos ("Draft Rivals", "Hospedar para amigos (Draft Rivals)"), nomes dos downloads (`Draft-Rivals-Instalador.exe`, `-Portatil.exe`, `.zip`), `Jogar Draft Rivals.bat`, README e documentos. Sem perder nada:
  - a pasta de dados antiga (`%APPDATA%\KJH FUT BASKA`) continua sendo usada por quem já jogava (teste novo em `tests/desktop.test.js`);
  - o `appId` do instalador não mudou (atualiza por cima);
  - a release publica também os arquivos com os nomes antigos, e o `Jogar KJH.bat` virou um atalho para o novo, para as cópias antigas continuarem se atualizando.

## O que ficou de fora das Etapas 1 e 8 (para revisar)
- **Nomes técnicos mantidos de propósito:** modelo de rating "modelo KJH" (e o selo "Estimado KJH" na carta), banco `kjh.sqlite`, variáveis `KJH_*`, chaves `kjh.*` do navegador, `appId` `local.kjh.futbaska` e nome do pacote npm. Mudar qualquer um deles faria perder dados ou sessões. O selo da carta pode mudar na Fase 3 (é só texto).
- **Ícone e banner novos são provisórios** (letras "DR"): o logotipo de verdade sai da etapa de identidade.
- **Domínio e marca "Draft Rivals"** não verificados.
- **Estudo das referências visuais** é a próxima etapa (Fase 2).
- A troca de nome só aparece no instalador depois que o GitHub Actions gerar a versão nova.

### Fase 13 — Pendências de jogo (baralho do Fatal, missões, trocas, salas), 15/12/2026
Itens que estavam em "O que ficou de fora" das Fases 8, 9, 10 e das pendências de 14/12, agora com servidor, tela e testes:
- **Fatal: baralho guardado.** Cada partida guarda as cópias usadas. A tela (e o lobby do Fatal entre amigos) volta com o mesmo baralho, com a marca "o mesmo da última partida". Se uma carta foi vendida, trocada ou escalada no time, o baralho volta para as 7 melhores.
- **Missões:**
  - Trocar 1 missão do dia por dia ("Trocar"), por outra do mesmo período que não esteja na lista. Missão já cumprida não pode ser trocada.
  - Missões por esporte: "Marque 6 gols"/"30 gols na semana" (futebol) e "Faça 400 pontos"/"2.000 pontos na semana" (basquete), contadas pelo placar dos jogos do Draft e dos amistosos (estatística nova `scored`).
- **Trocas:**
  - Proposta parada por 48 horas (sem resposta ou sem confirmação) **expira**: as cartas ficam livres e ela aparece como "Expirou sem resposta". A tela mostra até quando cada troca aberta vale.
  - **Contraproposta:** quem recebe abre a proposta já invertida, ajusta cartas e moedas e envia. A original vira "Respondida com contraproposta" e a nova aparece marcada para a outra pessoa. Tudo numa transação: se a contraproposta for inválida, a original continua aberta.
- **Draft de sala:** no fim do prazo o **servidor encerra sozinho** (relógio de 30 s), mesmo sem ninguém na tela. Quem não terminou conta como desistência, como no encerramento manual.
- **Salas:**
  - **Chat:** mensagens de até 200 caracteres, só texto (a tela nunca interpreta HTML), no máximo uma por segundo por pessoa, as 40 últimas guardadas na sala. Funciona no lobby, durante e depois da partida.
  - **Revanche:** no fim, "Revanche" abre uma sala nova com o mesmo modo e tamanho. Os outros veem "Entrar na revanche de …" e entram com um clique. Ninguém é colocado numa sala sem querer.
- Correção achada no teste de ponta a ponta: quem saía do lobby podia receber uma atualização da sala já sem estar nela e a tela dava erro no console. Agora mostra "Você saiu desta sala".

## O que ficou de fora da Fase 13 (para revisar)
- **Fotos de jogadores:** a pedido do usuário, não são mais buscadas na internet. Ele mesmo vai exportar as fotos (como as do NBA) e colocar pela pasta `minhas-cartas` (ver [Como adicionar cartas](docs/COMO_ADICIONAR_CARTAS.md)).
- **Trocas:** a expiração usa a hora de quem hospeda e roda a cada 30 s (ou ao abrir a lista). ~~O prazo de 48 h não é configurável na tela~~ (Etapa 6, parte 19: 12, 24, 48 ou 72 h).
- **Chat:** ~~sem moderação, sem bloquear pessoa e sem apagar mensagem~~ (Etapa 6, parte 17: apagar e silenciar). O limite de frequência fica na memória (reiniciar zera). Mensagens ficam na sala para sempre (40 últimas).
- **Revanche:** ~~não guarda o baralho do Fatal da sala anterior~~ (Etapa 6, parte 23).
- **Missões:** ~~a troca vale só para as diárias; as semanais não trocam~~ (Etapa 6, parte 18).
- **Ainda abertos de antes:** ~~convite direto e espectadores nas salas; limite de tempo por jogada no Fatal entre amigos~~ (Etapa 6, partes 4 a 6); HTTPS; 60 fps com GPU; teste no Windows de verdade. ~~Nome novo do jogo~~: Draft Rivals (15/12/2026).

### Redesign da interface, matéria viva nas cartas e abertura por material, 14/12/2026
Pedido: "ta tudo muito IA slop, fontes feias, muita informação"; usar as skills de design (ui-ux-pro-max, frontend-design, Impeccable, Taste, Emil Kowalski, Vercel web-design-guidelines, Better UI, Refero) e melhorar o desenho e a abertura das cartas ("se for magma, um efeito de vulcão"). A imagem de referência de molduras de cristal enviada pelo usuário serviu só de direção: os desenhos são gerados por código, sem copiar a imagem.
- **Interface "noite de jogo":**
  - Fontes Barlow e Barlow Condensed (SIL OFL, em `public/fonts`).
  - Cor de destaque por esporte: verde gramado no futebol, laranja quadra no basquete.
  - Barra de cima em uma linha (esporte em controle segmentado, abas com sublinhado). O menu "Mais" guarda as ferramentas; o menu do perfil tem "Progresso" e "Sair".
  - Login em duas abas com campos rotulados.
  - Loja de pacotes em blocos (preço e "Abrir" juntos; chances recolhidas).
  - Textos longos foram encurtados; as regras ficam em "Como funciona", que abre e fecha.
  - Seguindo as skills: sem texto em degradê, sem ícones de emoji, foco visível, transições de 150–250 ms e movimento reduzido respeitado.
- **Pacote:** a marca KJH já não fica por cima do losango. Usa fonte condensada e cor sólida.
- **Vulcão no Magma:** arte nova `volcano` (`art.js`):
  - céu de cinzas, pluma de fumaça, cone de basalto com rachaduras acesas;
  - cratera incandescente, jato de lava, rios de lava descendo as encostas e lago de lava na base.
- **Matéria viva** (`mtpro.js` + `myteam.css`, camada `.pro-fx` entre a arte e o jogador):
  - Magma: brasas subindo, cratera respirando, jato pulsando e clarão no céu.
  - Diamante e Espetáculo: brilhos de lapidação.
  - Nebulosa: estrelas piscando e gás girando.
  - Pérola: bolhas subindo.
  - Gama e Mítico: anel de energia com clarão.
  - Kintsugi, Invicto e GOAT: faixa de luz correndo.
  - Antimatéria: vórtice girando.
  - Só transform/opacity; desliga com movimento reduzido e nas cartas paradas (`.still`).
- **Moldura de cristal** (`frame: "crystal"`): escudo com coroa no alto e ponta embaixo.
  - A borda é uma faixa de cristais lapidados nas cores da moldura, com um estilhaço de vidro e brilhos. A semente é fixa, então a mesma carta sempre sai igual.
  - Fica atrás do jogador no alto e na frente dele embaixo; o recorte da face usa os mesmos pontos.
  - Usada em Ouro, Esmeralda, Safira, Rubi, Ametista, Diamante, Diamante Rosa, Nebulosa, Antimatéria, Magma, Gama e GOAT.
- **Abertura pela matéria da melhor carta** (só a partir do nível 3, para não entregar o resultado):
  - Magma: o chão vira lava durante a carga, uma erupção de bombas de lava esfria do amarelo ao vermelho, o tremor é mais longo e a carta brilha em brasa.
  - Gama e tempestade: raios caem do alto da tela.
  - Pérola: bolhas. Confete, pixel, neve e estrelas têm forma própria.
  - A entrada da carta mudou. Antes eram 3 giros, que mostravam a frente antes da hora; agora a carta sobe de dentro do pacote, de costas.
  - Títulos com fonte condensada.
- Testes: +2 (`tests/ui.test.js`: matéria viva com CSS e construtor, keyframes só com transform/opacity, reduced-motion, magma = vulcão, recorte da face igual ao escudo, moldura estável; matérias da abertura, tema só no nível 3+, sem giro que revela a frente).

## O que ficou de fora do redesign (para revisar)
- **Refero** exige conta paga: só o método dele foi usado (pesquisar referências antes de desenhar).
- "Megabrain", citado no pedido, não existe como ferramenta ou skill disponível aqui. Foi lido como "pensar a fundo".
- Matéria viva só nas cartas de basquete (composição em camadas). O futebol continua com os materiais animados em CSS que já tinha.
- Medir o custo da matéria viva numa grade grande com GPU real. Nesta máquina (SwiftShader) não houve erro, mas o fps não foi medido de novo.
- As bibliotecas de animação citadas (anime.js, lottie, motion…) não foram adicionadas. A cena já roda em canvas e CSS próprios, sem dependências.

### Pendências das fases resolvidas, 14/12/2026
Pedido: "continua ate onde vai / as fotos eu vou pegar depois para enviar igual as do nba".
- **Curadoria das lendas** (`server/catalog/legends-review.json`, `server/cards/legends.js`):
  - lista de exclusão revisada à mão, com o motivo de cada um e o id do Wikidata;
  - fora: quem não é jogador (Jason Statham, Julio Iglesias) e técnicos cuja carreira de jogador foi pequena (Alex Ferguson, José Mourinho, Jürgen Klopp, Joachim Löw, Louis van Gaal);
  - ficam: técnicos que foram jogadores de verdade (Ancelotti, Guardiola, Deschamps, Klinsmann, Arteta). As 128 lendas da NBA foram conferidas e são todas jogadores.
  - Valem na importação do Wikidata, na geração das cartas base e nas promoções.
  - Ao abrir, o servidor tira dos pacotes, do Draft e da IA as cartas já geradas desses nomes (`is_obtainable = 0`). Quem já tem a carta continua com ela.
  - No banco de uma cópia real: 6 cartas saíram (Ferguson e Mourinho 94, Klopp e Iglesias 92, Löw 90, van Gaal 89). O Statham não tinha carta.
- **Prazo do draft de sala** (`multiplayer.draft_deadline_minutes`, padrão 15):
  - a sala mostra até que horas dá para montar o time;
  - quem já terminou ganha o botão **"Encerrar com quem terminou"**. Funciona depois do prazo, ou antes dele se todos que faltam estão desconectados há mais que o tempo de W.O.;
  - os drafts não terminados contam como desistência (sem colocação e sem moedas). O ranking diz quem encerrou e por quê.
- **Pacote do campeão do Draft** (futebol e basquete): vai para **"Seus pacotes"**, em vez de abrir na hora. A tela final leva até lá.
- **Limite de pedidos por IP:**
  - para quem vem pela rede: 120 ações a cada 10 s, 10 perfis por hora e 20 conexões WebSocket ao mesmo tempo;
  - acima disso a resposta é 429, com uma mensagem em português dizendo quanto esperar;
  - leituras (GET) não contam, e o próprio computador que hospeda não tem limite.
- **E2E do basquete:** o roteiro do navegador ganhou o Draft do basquete (capitão → quinteto e banco → jogo com box score) e o Meu time do basquete preenchido com a coleção. **15 passos.**
- **Aviso de nova versão no aplicativo:**
  - o GitHub Actions grava no app o commit de que ele foi gerado (`electron/build-info.json`);
  - depois de publicar os `.exe`, sobe o `versao-app.txt` para a release, assim o aviso nunca aparece antes do instalador novo estar disponível;
  - ao abrir, o app compara os dois em segundo plano. Sem internet, ou se o GitHub não responder em 8 s, não faz nada;
  - quando há versão nova: "Baixar o instalador" abre o link e "Agora não" só volta a avisar na próxima versão. O menu Ajuda tem "Procurar nova versão…";
  - **o app não instala nada sozinho;**
  - o teste do `.exe` no Actions agora confere que o app sabe de qual versão é.

## O que ficou de fora das pendências resolvidas (para revisar)
- **Lendas:** o seed versionado (`seed/football.wikidata.json`) ainda traz os 7 nomes. Eles são filtrados ao gerar as cartas e só saem do arquivo quando o importador rodar de novo, com internet. A lista de exclusão é manual: nomes novos que o Wikidata trouxer precisam ser revisados.
- ~~**Prazo do draft:** o encerramento é manual.~~ Fase 13: o servidor encerra sozinho no prazo.
- **Limites por IP:** ~~ficam na memória (reiniciar zera)~~ (Etapa 6, parte 22: o de perfis fica no banco; os de janela curta continuam na memória, de propósito). Amigos atrás do mesmo roteador, vistos de fora pelo mesmo IP (por exemplo pelo Tailscale com relay), dividem o limite.
- **Aviso de versão:** compara o commit, não um número de versão. Um `.exe` de uma execução cancelada do Actions também avisa, o que está certo, porque a release tem outro commit. Sem atualização automática.
- **Ainda abertos:** 60 fps com GPU; lista de fotos aprovadas (as fotos do futebol virão do usuário, como as do NBA); teste no Windows de verdade.

### Fase 12 — Aplicativo para Windows (instalador, portátil, "Hospedar para amigos"), 11/12/2026
Pedido: "e pq vc n continuou as fases".
- **Aplicativo Electron** (`electron/main.mjs`): sobe o mesmo servidor do `npm start` dentro do app e abre o jogo numa janela própria. Só abre uma vez (o segundo clique traz a janela). Links para fora (fontes, licenças) abrem no navegador.
- **Servidor como função:** `startServer({ port, host, dataDir, cardsDir })` em `server/index.js`. O `npm start` e o `Jogar KJH.bat` usam o mesmo caminho. Porta ocupada dá erro claro e não deixa o banco aberto.
- **Dados em `%APPDATA%\KJH FUT BASKA`:** `dados/` (banco, fotos, artes) e `minhas-cartas/` (com o LEIA-ME). Atualizar ou desinstalar não apaga nada.
  - **Importar do `Jogar KJH.bat`:** menu Jogo → escolher a pasta `data` antiga. O banco do app vira `kjh.sqlite.antes-da-importacao` e as subpastas (fotos, artes) são copiadas.
- **Modos de rede:**
  - **padrão: só este computador** (escuta em 127.0.0.1; ninguém da rede entra). A aba Amigos avisa;
  - **Hospedar para amigos:** atalho próprio criado pelo instalador (`--hospedar`) ou menu Jogo (fica salvo em `config.json`). Escuta em 0.0.0.0 na porta 7777 fixa; o endereço aparece no título da janela e em Jogo → Endereço para os amigos (com botão de copiar).
- **Menu Jogo:** hospedar, endereço, pasta de dados, pasta minhas-cartas, importar dados antigos, abrir no navegador, recarregar, tela cheia, sair. **Ajuda:** guia de amigos, página do GitHub, versão e porta.
- **Ícone próprio** (`build/icon.svg` → `icon.png`): carta inclinada nas cores do logo.
- **Empacotamento** (`electron-builder`, configuração no `package.json`):
  - instalador NSIS (`KJH-FUT-BASKA-Instalador.exe`): escolha de pasta, atalhos na área de trabalho e no menu Iniciar, mais o atalho "Hospedar para amigos (KJH)" (`build/installer.nsh`);
  - versão portátil (`KJH-FUT-BASKA-Portatil.exe`);
  - fora do pacote: testes e as dependências opcionais de recorte de fotos (sharp/onnxruntime), que só servem para a curadoria.
- **GitHub Actions:** o workflow "Pacote para download" ganhou o job `windows` (depois do `.zip`): `npm ci`, `npm test` no Windows (informativo), gera os dois `.exe`, **abre o aplicativo gerado em modo de teste** e publica no mesmo link fixo da release `jogo`.
- **`Jogar KJH.bat`:** agora instala só as dependências do jogo (`npm install --omit=dev`), sem baixar o Electron.
- **README:** o botão principal baixa o instalador; portátil e `.zip` ficam como alternativas.
- **Conferido aqui (Linux, sem tela, via Xvfb):** o app abre e carrega o jogo (`--smoke`) nos dois modos; o pacote gerado pelo electron-builder (`--linux dir`, com tudo dentro do `.asar`) também abre e cria o banco na pasta do usuário; a pasta fica com o nome `KJH FUT BASKA`.

## O que ficou de fora da Fase 12 (para revisar)
- **Assinatura de código:** o instalador não é assinado (certificado é pago). O Windows mostra o aviso do SmartScreen na primeira vez.
- ~~**Atualização automática do aplicativo:** não tem.~~ Já existe na versão instalada (`electron-updater`, grátis, lendo a release "jogo"); só o portátil avisa e abre o link. Texto antigo: Para atualizar, baixe o instalador de novo (os dados ficam). O `.bat` continua se atualizando sozinho. *(14/12/2026: o app agora avisa quando sai versão nova, mas não instala sozinho.)*
- **Portátil:** guarda os dados no mesmo `%APPDATA%` do instalado (não numa pasta ao lado do `.exe`) e não tem atalho de hospedar (usa o menu).
- **Firewall:** o app não cria regra no firewall; o Windows pergunta na primeira vez que hospeda.
- **Recorte de fotos (curadoria):** só pelo `npm` (dependências opcionais fora do pacote).
- **macOS/Linux:** sem instalador (o app roda com `npm run app`).
- **Pendentes de antes:** 60 fps com GPU; lista de fotos aprovadas. *(Prazo do draft de sala, lendas, pacote do campeão, E2E do basquete e limite por IP: resolvidos em 14/12/2026.)*

### Fase 11 — Testes de ponta a ponta, carga e segurança, 11/12/2026
Pedido: "e pq vc n continuou as fases".
- **Ponta a ponta no navegador** (`npm run test:e2e`, `scripts/e2e.mjs`, Chromium via Playwright, banco em memória com o seed real). Eram 13 passos clicando na interface (15 desde 14/12/2026, com o basquete):
  - criar perfil; sair e entrar com o PIN (PIN errado recusado);
  - moedas do dia; abrir pacote completo (apresentação → revelação → grade) e com abertura rápida; histórico de pacotes;
  - coleção; Draft inteiro com partida; Fatal contra a IA até o fim; entregar um desafio;
  - progresso (missões, conquistas, coleções, histórico);
  - **duas janelas:** a segunda pessoa entra pelo código, as duas jogam um Fatal até o fim e fazem uma troca (proposta, aceite e confirmação, com atualização ao vivo).
  - O roteiro falha se aparecer qualquer erro no console. Capturas em `artifacts/e2e/`.
- **Carga nas salas** (`npm run test:load`, `scripts/load-rooms.mjs`):
  - joga N salas de Fatal ao mesmo tempo, com o servidor numa thread própria; cada jogador tem o seu WebSocket e joga quando a atualização chega;
  - no fim confere: todas terminaram, 7 rodadas, placar fechando, prêmio pago aos dois, sala gravada como encerrada e nenhuma carta criada ou perdida;
  - uma versão leve (8 salas) roda no `npm test`.
  - **Medido aqui** (robôs jogando sem pausa nenhuma, o pior caso):

    | Salas ao mesmo tempo | Jogada (p50 / p95) | Atualização chega ao outro (p50 / p95) |
    |---|---|---|
    | 1 | 12 / 17 ms | 5 / 6 ms |
    | 20 (40 jogadores) | 128 / 191 ms | 122 / 196 ms |
    | 60 (120 jogadores) | 360 / 472 ms | 369 / 468 ms |

    O servidor gasta ~3 ms de processamento por jogada (montar a visão de cada jogador e consultar o banco). Com pessoas de verdade, que levam segundos para escolher, isso sobra.
- **Revisão de segurança** (`tests/security.test.js`):
  - **Entradas malformadas:** ~45 rotas × 10 corpos inválidos (vazio, `null`, lista, texto, JSON quebrado, tipos errados, números negativos e fracionados, listas de 3.000 itens), mais consultas GET com parâmetros ruins. Nenhum erro 500.
  - **Corrigido:** corpo `null` ou que não é objeto (antes dava erro 500 no login) agora dá 400; lista de cartas que não é lista numa troca também dá 400.
  - **Arquivos:** caminhos com `..` codificado não saem de `public/`.
  - **Outro perfil:** não dá para ver nem mexer em Draft, Fatal, sala ou troca de outra pessoa, nem vender carta dela. Sessão encerrada não vale mais.
  - **Administração:** recusada quando o pedido vem pela rede (teste com o IP da máquina); funciona no próprio computador.
  - **PIN:** a trava agora cresce. Depois de 5 erros: 30 s; cada nova série dobra (até 1 h). Vale até com o PIN certo e não afeta outros perfis. O mapa de tentativas é limpo quando passa de 5.000 nomes.
  - **Cabeçalhos:** `X-Content-Type-Options: nosniff` em todas as respostas; `X-Frame-Options: DENY` e `Referrer-Policy: no-referrer` nas páginas.
  - **Conferido no código:** importação e cadastro só em `/api/admin` (bloqueado fora do computador que hospeda); a interface não monta HTML com texto do usuário; WebSocket com limite de 16 KB por mensagem; corpo HTTP limitado a 20 MB; PIN com scrypt.
- **Bug achado pelo E2E e corrigido:** na grade final da abertura de pacote, durante a entrada das cartas aparecia a **frente espelhada** no lugar do verso. A causa era a opacidade animada no mesmo elemento 3D, que desliga o `backface-visibility`. A opacidade passou para o elemento de fora.

## O que ficou de fora da Fase 11 (para revisar)
- ~~**E2E:** cobre o futebol. O basquete não passa pelo navegador no roteiro.~~ Feito em 14/12/2026 (Draft e Meu time do basquete).
- **CI:** o E2E e a carga não rodam no GitHub Actions (precisam do Chromium); rodam à mão. O `npm test` (com a carga leve) roda normalmente.
- **Carga:** ~~só salas de Fatal~~ salas de Draft com 40 jogadores ao mesmo tempo desde a Etapa 6, parte 10. Não houve otimização: com 60 salas jogando sem pausa a jogada leva ~0,4 s.
- ~~**Limite de pedidos:** só o login tem trava.~~ Feito em 14/12/2026: limite por IP para ações, perfis e conexões.
- **Rede:** continua sem HTTPS (ver `docs/MULTIPLAYER.md`). A sessão fica guardada no navegador (localStorage).
- ~~**Trava do PIN:** fica na memória. Reiniciar o servidor zera.~~ No banco desde a Etapa 6, parte 8.
- **Fuzz:** lista fixa de entradas ruins, não um gerador aleatório.
- **Pendentes de antes:** 60 fps com GPU; lista de fotos aprovadas. *(Os demais foram resolvidos em 14/12/2026.)*

### Fase 10 — Progressão (nível, missões, conquistas, coleções, histórico), 11/12/2026
Pedido: "e pq vc n continuou as fases".
- **Aba Progresso** (futebol e basquete; cada esporte tem o seu nível). O topo mostra o nível ao lado das moedas, e uma mensagem avisa quando você sobe de nível.
- **XP** (`server/game/progress.js`, valores em `server/catalog/progression.json`):
  - **De onde vem:** das estatísticas que o jogo já contava (pacote aberto, vitória no Draft, título, Fatal, amistoso, desafio, troca, partidas em sala). Cada uma vale um tanto de XP; vender cartas não dá XP.
  - **Teto:** **1.500 XP por dia** vindos de partidas, para não dar para farmar nível com amistosos.
  - **Curva:** do nível L para L+1 são 200 + 50×(L−1) XP, até o nível 100.
  - **Prêmio por nível:** 150 + 10×nível moedas, pagas na hora. A cada 5 níveis, um pacote (Ouro no futebol, Safira no basquete) em "Seus pacotes".
- **Missões:**
  - 3 diárias e 3 semanais, sorteadas pela data entre 7 de cada tipo. São as mesmas para todos os perfis.
  - **Períodos:** contam só o que acontece no período (dia e semana ISO, segunda a domingo, no relógio do computador que hospeda).
  - **Resgate:** com botão, uma vez. Missões dão moedas e XP fora do teto diário. A tela mostra quanto falta para renovar.
  - Ficam nas tabelas `missions`/`user_missions` (já existiam desde a 001).
- **Conquistas:** 22 por esporte, em 7 grupos: pacotes, coleção (cartas descobertas e coleções de time), Draft, Fatal, desafios, amigos e nível.
  - O progresso vem das estatísticas, das descobertas e do nível.
  - **Resgate único:** `INSERT OR IGNORE` em `user_achievements`. As maiores dão pacote.
- **Coleções de time:** descobrir uma carta de cada jogador que já teve carta pelo clube/franquia (qualquer versão vale).
  - Só entram times com 5+ jogadores. Prêmio: 40 moedas por jogador.
  - A tela tem busca e mostra quem falta, do melhor overall para baixo.
  - O resgate fica na tabela nova `user_collection_sets` (migration 007).
- **Estatísticas e histórico:**
  - contadores com nome;
  - coleção: descobertas sobre o total, cópias e coleções completas;
  - últimas 50 partidas (Draft, amistosos, Fatal contra a IA, Fatal e Draft com amigos), com resultado, placar, adversário e moedas.
- **Correção:** no Draft de sala, o vencedor agora conta também como "Draft com amigos" (antes contava só como vitória). Quem desistiu não conta.
- **Rotas:**
  - `GET /api/:sport/progress`, `GET /api/:sport/history`, `GET /api/:sport/sets[/:team]`;
  - `POST /api/:sport/missions|achievements|sets/:id/claim`.
- **Conferido no navegador** com uma cópia do banco real, sem erros no console:
  - nível e missões, com resgate de missão;
  - conquistas;
  - coleções com busca e detalhe;
  - histórico com um Fatal jogado.

## O que ficou de fora da Fase 10 (para revisar)
- ~~**Coleções temáticas:** só por time/franquia.~~ Nação e liga na Etapa 6, parte 8; raridade na parte 11.
- **Times com muitas cartas históricas:** por exemplo, o Barcelona com lendas é difícil de completar. O prêmio cresce com o tamanho, mas não há um "nível de dificuldade" separado.
- **Níveis:** ~~não liberam nada além do prêmio~~ liberam títulos de perfil desde a Etapa 6, parte 12. ~~Pacotes exclusivos por nível ainda não.~~ (Etapa 6, parte 26: 4 pacotes liberados nos níveis 15 e 40.)
- ~~**Missões:** sem reroll e sem missões específicas de basquete.~~ Fase 13: 1 troca por dia e missões de gols/pontos por esporte.
- **Avisos:** a mensagem de nível novo aparece só na próxima atualização da tela (até 0,4 s depois de uma ação com moedas). ~~Não existe central de notificações.~~ Sino com a central de avisos na Etapa 6, parte 9.
- **Datas:** a hora local é a do computador que hospeda. Amigos em outro fuso veem a virada do dia no horário de quem hospeda.
- **Pendentes de antes:** 60 fps com GPU; lista de fotos aprovadas. *(Os demais foram resolvidos em 14/12/2026.)*

### Fase 9 — Multiplayer (salas, Draft e Fatal entre amigos, trocas), 11/12/2026
Pedido: "pode continuar as fases".
- **Aba Amigos** (futebol e basquete). Guia de rede local e internet: [docs/MULTIPLAYER.md](docs/MULTIPLAYER.md).
- **Salas com código** (`server/multi/rooms.js`, tabelas `rooms`/`room_members` que já existiam desde a migration 001):
  - **Código:** 5 caracteres, sem letras ambíguas.
  - **Entrar:** aceita o código em minúsculas; quem já está na sala pode entrar de novo.
  - **Recusas:** sala cheia ou já começada → 409; código errado → 404; quem não é da sala não vê a sala (404).
  - **Começar:** só o dono, com todos prontos (403/409).
  - **Dono sai do lobby:** a sala passa para o próximo; sala vazia é fechada.
  - **Estado:** fica no banco com `state_version`, que sobe a cada mudança.
- **Draft entre amigos (2 a 8):**
  - Cada um recebe um draft próprio (tabela `drafts`, `mode = 'room'`, `room_id`), todos com **a mesma semente**: mesmas formações, capitães e opções. A semente aparece no fim.
  - Não há entrada, e o draft de sala não aparece como "draft em andamento" da aba Draft.
  - Ao enviar o time, não há partidas contra a IA: quando todos enviaram ou desistiram, a sala fecha o **ranking** (pontos do time, desempate pelo overall) e paga por colocação.
  - O resultado vai para `matches` (`mode = 'draft_room'`).
  - A tela de montar o time é a mesma do Draft solo (`draftView` agora aceita um draft de sala).
- **Fatal entre amigos (2):**
  - Cada um escolhe 7 cartas da coleção (ou usa as sugeridas). As regras são as do Fatal contra a IA: quem escolhe alterna, a categoria é anunciada, e a carta de quem escolheu **não é enviada** ao outro até a resposta.
  - **Recusas do servidor:**
    - jogar fora da vez ou duas vezes (409);
    - carta que não está na mão ou categoria inválida (400);
    - baralho inválido (400).
  - **Fim:** desistência dá vitória ao outro (quem desiste ganha 0). **W.O.** quando o adversário fica 60 s desconectado.
  - O resultado vai para `matches` (`mode = 'fatal_room'`).
  - Até 10 partidas de sala premiadas por dia.
- **Trocas** (`server/multi/trades.js`, tabela `trades`, com o histórico em `history_json`):
  - **Fluxo:** oferta → aceite (só quem recebeu) → confirmação (só quem propôs). Recusar e cancelar liberam as cartas.
  - **Reserva:** as cartas oferecidas ficam bloqueadas (`locked`) e não podem ser vendidas nem entrar em outra troca.
  - **Não podem ser trocadas:** cartas do time ativo, cartas de outro esporte e mais de 20 cartas de cada lado.
  - **Confirmação atômica:** move cada cópia só se ela ainda pertence ao dono e está reservada. Se qualquer uma falhar, nada muda e a troca vira `failed`.
  - O histórico guarda quem fez cada passo e a foto das cartas oferecidas.
- **Tempo real** (`server/multi/hub.js`, dependência nova `ws` 8, licença MIT, sem dependências):
  - **Conexão:** WebSocket em `/ws?token=…`; token inválido é recusado.
  - **Mensagens:** `watch` (com a última versão vista), `unwatch` e `ping`.
  - **Envio:** o servidor manda o estado de cada sala **por pessoa**, sem a mão do adversário, e avisa de trocas novas.
  - **Reconexão:** a tela reconecta sozinha e mostra o indicador "ao vivo / sem conexão".
  - **Reinício do servidor:** as salas continuam, e todos começam desconectados.
  - **Endereço:** `GET /api/network` mostra o endereço da rede local para passar aos amigos.
- **Conferido no navegador** com dois jogadores ao mesmo tempo (dois contextos do Chromium, cópia do banco real), sem erros no console:
  - lobby, Fatal completo dos dois lados e fim;
  - Draft de sala até o ranking;
  - proposta, aceite e confirmação de troca, com a outra tela atualizando sozinha.
  - **Reinício do servidor com a sala aberta:** a tela mostrou "sem conexão", voltou sozinha e recebeu a mudança feita enquanto estava fora.

## O que ficou de fora da Fase 9 (para revisar)
- ~~**Draft de sala:** não tem prazo.~~ Feito em 14/12/2026: prazo de 15 min e "Encerrar com quem terminou".
- **Salas:**
  - ~~Sem chat.~~ Fase 13: chat de texto curto.
  - ~~Sem convite direto (é só por código).~~ Feito na Etapa 6, parte 5.
  - ~~Sem espectadores.~~ Feito na Etapa 6, parte 6.
  - ~~Sem revanche automática.~~ Fase 13: botão "Revanche".
- ~~**Fatal entre amigos:** sem limite de tempo por jogada.~~ 45 s por jogada desde a Etapa 6, parte 4.
- **Trocas:**
  - ~~Sem contraproposta.~~ Fase 13.
  - ~~Sem expiração automática das propostas abertas.~~ Fase 13: 48 h.
- **Conexão:**
  - Sem HTTPS: em internet aberta, use Tailscale/ZeroTier (ver o guia).
  - ~~Não há limite de conexões por usuário.~~ 14/12/2026: 20 conexões por IP da rede.
- **Pendentes de antes:** 60 fps com GPU; lista de fotos aprovadas. *(Os demais foram resolvidos em 14/12/2026.)*

### Fase 8 — Fatal e Desafios, 11/12/2026
Pedido: "vai seguindo as fases".
- **Fatal** (abas Fatal no futebol e no basquete). São 7 cartas suas contra 7 da IA.
  - Em cada rodada, um lado escolhe a carta e a categoria. O outro responde já sabendo a categoria. Quem escolhe alterna, e cada carta é usada uma vez. Maior valor vence a rodada.
  - **Futebol:** Geral, Ritmo, Finalização, Passe, Drible, Defesa e Físico. Goleiros ficam de fora, porque os atributos deles são outros.
  - **Basquete:** Geral, Pontos, Rebotes, Assistências, Roubos, Tocos e 3PT. Não há estatísticas de jogo no banco (`player_season_stats` está vazia), então esses valores são **médias de atributos da carta** e a tela diz isso. Por exemplo, Pontos é a média de arremesso curto, bandeja, média distância, três e lance livre. Nada é apresentado como estatística real.
  - **Baralho da IA:** cartas reais do banco, sem repetir jogador, perto da média do seu baralho (Fácil −4, Médio igual, Difícil +4).
  - **Estratégia da IA:** Fácil sorteia, Médio acerta metade das vezes e Difícil sempre joga a melhor opção.
  - **Prêmio:** vitória, empate e derrota pagam moedas, com bônus por vencer as 7 rodadas. Só as 10 primeiras partidas do dia pagam.
  - **Desistir** conta como derrota, sem moedas.
  - Tudo é sorteado no servidor com a semente da partida, e a semente aparece no fim. A mão da IA nunca vai para o navegador antes de cada carta ser jogada.
  - O estado fica na tabela nova `fatal_games` (migration 006); o resultado vai também para `matches` (`mode = 'fatal'`).
- **Desafios (SBC)** (aba Desafios). São 10 por esporte, configurados em `server/catalog/modes.json` e copiados para a tabela `challenges`.
  - **Requisitos:**
    - número exato de cartas;
    - overall do grupo (mesma conta do Meu time) e overall mínimo/máximo por carta;
    - mínimo da mesma franquia/clube, da mesma conferência/liga e da mesma nação;
    - número de clubes/franquias e de nações diferentes;
    - cartas da temporada atual;
    - atributo mínimo (ex.: 3 cartas com Arremesso de três 85+).
  - A tela mostra cada requisito com o progresso (atual/meta) enquanto você escolhe as cartas.
  - **Entrega atômica:** valida tudo, tira as cópias da coleção (a carta continua "descoberta"), grava a conclusão e paga, numa transação só. Se qualquer coisa falhar, nada muda.
  - **São recusadas:** cartas de outra pessoa, repetidas, do mesmo jogador, bloqueadas ou escaladas no Meu time.
  - Desafios únicos e repetíveis.
- **Pacotes de recompensa (`user_packs`):**
  - Os pacotes ganhos em desafios ficam em "Seus pacotes", no topo da loja.
  - Abrir é grátis, uma vez só, com a mesma animação da loja.
  - Rotas: `GET /api/:sport/user-packs` e `POST /api/user-packs/:id/open`.
- **Conferido no navegador** com uma cópia do banco real, sem erros no console:
  - Fatal: preparação, escolha de categoria, revelação, vez da IA e fim.
  - Desafios: lista, seletor de cartas, requisitos ao vivo e entrega.
  - Fatal de basquete pela API.

## O que ficou de fora da Fase 8 (para revisar)
- ~~**Draft:** o pacote do campeão ainda abre na hora.~~ Feito em 14/12/2026: vai para "Seus pacotes".
- **Requisitos que não entraram nos Desafios:**
  - ~~**Química mínima:**~~ "cartas ligadas" na Etapa 6, parte 7.
  - ~~**Raridade:**~~ `rarity_in` na Etapa 6, parte 3.
  - ~~**Clube específico:**~~ "clube da semana" na Etapa 6, parte 7 (sorteado entre os clubes importados).
- ~~**Desafios:** sem prazo e sem grupos.~~ Semanais e grupos na Etapa 6, parte 3.
- **Fatal:**
  - Só contra a IA. Contra amigos: feito na Fase 9 (aba Amigos).
  - ~~O baralho não é guardado entre partidas.~~ Fase 13: volta o último baralho válido.
  - ~~As lendas de futebol que são técnicos também podem cair no baralho da IA.~~ Resolvido com a curadoria das lendas (14/12/2026).

### Fase 7 — Draft e time do basquete, 11/12/2026
Pedido: "vai seguindo as fases".
- **Mesmo motor do futebol** (`server/squad/service.js` agora atende os dois esportes). As regras próprias ficam em `server/squad/basketball.js`, com configuração na seção `basketball` de `server/catalog/squad.json`.
- **Quinteto:** PG, SG, SF, PF e C na meia quadra, mais 5 reservas.
  - **Posições compatíveis:** o SG joga de PG, o PF joga de C, e assim por diante. As posições secundárias da carta também valem.
  - **Química de 0 a 3 por jogador (até 15)** por franquia, conferência (Leste/Oeste) e nação dos titulares em posição. As regras de raridade continuam valendo.
  - **Equilíbrio:** barras de perímetro (3 pontos, meia distância, controle de bola), garrafão (finalização perto da cesta, enterradas, rebote ofensivo) e defesa (perímetro, garrafão, roubo, toco, rebote defensivo), calculadas dos atributos das cartas.
- **Draft do basquete** (aba **Draft**, em Basquete):
  - Entrada de 1.000 moedas.
  - Vai direto ao capitão: 5 opções de 90+. Em cada posição, 1 entre 5 cartas compatíveis: 45% de 64–79, 30% de 80–86, 18% de 87–91 e 7% de 92+. Mais 5 reservas.
  - **Playoffs contra a IA:** Primeira rodada, Semifinal de conferência, Final de conferência e Finais. A IA fica em torno de 80, 84, 87 e 90, com cartas reais do banco e reservas.
  - Prêmios iguais aos do futebol, e o campeão ganha o pacote **Rubi**.
- **Jogo simulado posse a posse** (servidor, mesma semente = mesmo jogo):
  - 4 quartos de 12 minutos, com cerca de 110 pontos por time.
  - Perdas de bola e roubos.
  - O arremesso (3 pontos, meia distância ou garrafão) é escolhido pelos atributos do arremessador, e o acerto depende da defesa do marcador. Há tocos, faltas, lances livres, "and-one", assistências e rebotes ofensivos e defensivos.
  - **Rodízio:** os reservas entram no meio de cada quarto e descansam quem mais jogou. Fora de posição, rendem como química 0.
  - **Prorrogação de 5 minutos** até alguém vencer.
  - Na tela: relógio por quarto (12:00 → 00:00), parciais por quarto, lances de destaque (bolas de 3, enterradas, tocos, roubos) com a carta, "Pular", e no fim o **box score** dos dois times (MIN, PTS, REB, AST, ROU, TOC, 3PT).
- **Meu time do basquete** com a coleção: quinteto, 5 reservas, "Preencher com as melhores" e amistosos fácil, médio e difícil (IA ~76, ~83 e ~89).
- **Testes novos (7, `tests/squad-basketball.test.js`):**
  - Quinteto, compatibilidade e química (15 com todos ligados; contagem por conferência; 0 fora de posição).
  - Equilíbrio pelos atributos.
  - Jogo:
    - reproduzível e sem empate;
    - o placar bate com o box score e com as parciais;
    - o mais forte vence mais de 83% em 300 jogos;
    - entre iguais há prorrogação;
    - os reservas jogam minutos e os minutos somam 5 × a duração.
  - Draft completo do basquete, sem mexer nas moedas do futebol.
  - Meu time com amistoso, e a IA com reservas.
  - HTTP.
- **Conferido no navegador** com o banco real, sem erros no console: capitão, opções, quadra com o quinteto e as barras de equilíbrio, jogo no meio e no fim (box score), Meu time.

## O que ficou de fora da Fase 7 (para revisar)
- ~~**Lendas do basquete sem franquia:** as cartas de lenda só têm nação, então não somam química de franquia nem de conferência.~~ Superado em 15/12/2026: o basquete não tem mais química (estilo MyTEAM), e o time conta só pelo overall.
- ~~**Reservas por posição fixa** (por exemplo, 2 armadores, 2 alas e 1 pivô no banco) não foram exigidos~~ (Etapa 6, parte 30: o banco continua livre, como no MyTEAM, mas o preenchimento automático cobre cada grupo e a tela avisa o que falta).
- O jogo não tem quadra animada nem jogada a jogada completa na tela; mostra os destaques e o box score.
- ~~Sem faltas pessoais~~ (Etapa 6, parte 15) ~~e cansaço~~ (parte 16). Sem "clutch" (não há atributo nos dados). O mando de quadra não dá vantagem (o usuário é sempre o mandante).
- ~~Os 20 times sem conferência no banco (seleções e times antigos de lendas) não contam para a química de conferência.~~ Superado: sem química no basquete.

### Fase 6 — Draft de futebol, Meu time e partidas simuladas, 11/12/2026
Pedido: "vai seguindo com as fases que estavam paradas".
- **Regras do time** (`server/squad/football.js`, configuráveis em `server/catalog/squad.json`):
  - **8 formações** com as posições desenhadas no campo: 4-3-3, 4-4-2, 4-2-3-1, 3-5-2, 4-1-2-1-2, 5-3-2, 3-4-3 e 4-3-2-1.
  - **Posições compatíveis:** por exemplo, um zagueiro serve de lateral e um MC serve de volante. A lista fica no catálogo porque o banco quase não tem laterais esquerdos nem meias abertos.
  - **Química de 0 a 3 por jogador (até 33)** por clube, liga e nação, em degraus configuráveis. Fora de posição vale 0 e não conta para os outros. As regras de raridade de `football.rarities.json` valem: Ídolo tem química cheia em posição; Herói e Ídolo contam em dobro.
  - **Overall do time:** média mais a correção pelo que cada um passa da média. A química pesa em campo: química 0 joga a 94% do overall.
- **Draft** (aba **Draft**):
  - Entrada de 1.000 moedas.
  - Escolhas: 6 formações sorteadas, 5 capitães (86+, um por jogador) e, em cada posição, **1 entre 5 cartas compatíveis**. O nível de cada opção é sorteado: 52% 74–81, 30% 82–85, 14% 86–89, 4% 90+.
  - 5 reservas.
  - O topo mostra overall, química, ligas, nações e pontos a cada escolha. Toque num jogador e depois em outra posição para trocar os dois.
  - Tudo é sorteado no servidor com a semente do draft. As opções já sorteadas ficam gravadas, então recarregar a página não troca nada. Jogador repetido é recusado.
  - As cartas do draft **não entram na coleção**.
  - **Mata-mata de 4 jogos:** oitavas, quartas, semi e final. Os rivais da IA ficam em torno de 79, 82, 85 e 88 e são montados **com cartas reais do banco**; nenhum jogador é inventado.
  - Perder encerra o draft. **Prêmio:** 200, 800, 1.800, 3.500 ou 6.000 moedas, e o campeão ganha um pacote Ouro Premium, que entra na coleção e no histórico de pacotes.
  - Abandonar na montagem não devolve a entrada. Abandonar já nos jogos paga pelo que ganhou.
- **Partida simulada** (servidor, mesma semente = mesmo jogo):
  - Gols minuto a minuto: a chance depende do ataque de um time contra a defesa do outro. O autor do gol é escolhido pela finalização e o da assistência pelo passe.
  - Entre 58' e 75', o reserva melhor entra no lugar do titular mais fraco da mesma posição.
  - Empate no mata-mata vai para os pênaltis.
  - Na tela: 90 minutos em cerca de 30 s com relógio, barra do tempo com as marcas dos gols, destaque "GOL!" com a carta e lista de eventos. **"Pular"** (ou Esc/Espaço) vai direto ao fim, que mostra o resultado e as moedas ganhas.
  - Todas as partidas ficam gravadas (`matches`).
- **Meu time** (aba **Meu time**, Squad Builder com a coleção):
  - Escolha da formação e do nome. Toque numa posição para escolher uma carta sua; a lista mostra só as da posição, com busca. Também dá para trocar de lugar ou tirar do time.
  - **"Preencher com as melhores"**, 7 reservas e salvamento automático.
  - O servidor confere o dono, a carta repetida e o jogador repetido. Uma carta vendida sai do time sozinha.
  - **Amistosos contra a IA** (fácil, médio, difícil). As primeiras 10 partidas do dia dão moedas (vitória: 250, 450 ou 800).
- **Testes novos (11, `tests/squad.test.js`):**
  - Formações e posições.
  - Química: 33 com todos ligados, 0 fora de posição, química cheia por raridade, contagem em dobro.
  - Fórmula do overall.
  - Partida: reproduzível, o mais forte vence mais de 82% em 400 jogos, o mata-mata nunca empata, os gols batem com os eventos, e a substituição acontece.
  - Draft completo: entrada, opções gravadas, escolhas inválidas recusadas, troca, jogos até o fim, prêmio pago uma vez, cartas fora da coleção, mesma semente dá os mesmos jogos, abandono e falta de moedas.
  - Meu time: carta de outra pessoa, jogador repetido, preenchimento automático em posição, carta vendida e limite diário de prêmio.
  - HTTP: login obrigatório, basquete com 501, cartas completas na resposta, partida de outra pessoa negada.
- **Conferido no navegador** com o banco real (Playwright, sem erros no console): início do draft, formações, capitães, opções por posição, campo completo, rodadas, partida no meio e no fim (com pênaltis), Meu time e a lista de escolha.

## O que ficou de fora da Fase 6 (para revisar)
- **Química por ligação entre vizinhos** (estilo de jogos mais antigos) não foi feita. A química é por contagem de clube, liga e nação no time inteiro.
- **Lendas com clube e liga:** as cartas de lenda do banco só têm nação, então Herói não ganha a bônus de liga (só a de nação, se houver).
- **Lista de lendas com técnicos:** as lendas vêm do Wikidata por popularidade entre quem jogou futebol, então técnicos famosos que também jogaram entram com overall alto. Exemplo visto no draft: Jürgen Klopp, Ídolo 92, zagueiro. Precisa de curadoria (lista de exclusão ou de aprovação), na importação da Fase 2. *(Feito em 14/12/2026: `legends-review.json`.)*
- **Partida sem campo animado:** não há jogadores se mexendo. A tela mostra placar, relógio, linha do tempo e eventos, como no vídeo de referência.
- ~~Sem cartão amarelo ou vermelho~~ (Etapa 6, parte 14). ~~Ainda sem lesões e cansaço~~ (parte 20).
- **Draft multiplayer** (mesma semente para todos e ranking): feito na Fase 9.
- Pontos do draft = overall + química. Ranking entre amigos: Draft de sala (Fase 9).
- Valores de entrada, prêmios e níveis são uma primeira proposta; ajuste em `server/catalog/squad.json`.

### Atualização automática e navegador no Windows, 11/12/2026
Pedido: "ainda não está abrindo automático, quero que abra automático, não forneça um link".
- A tela enviada pelo usuário mostrava **uma cópia antiga do jogo** (a mensagem "rodando em http://0.0.0.0:7777" é de antes da correção).
- **O `Jogar KJH.bat` agora se atualiza sozinho:** o pacote do botão de download leva um `versao.txt`. Ao abrir, o .bat compara com o da última versão publicada e, se mudou, baixa, confere, copia por cima (sem tocar em `data/`, `minhas-cartas/`, `.runtime/` e `node_modules/`) e reinicia. Sem internet, segue com a versão atual.
- **Abertura do navegador no Windows:** primeiro `rundll32 url.dll,FileProtocolHandler`, depois `cmd /c start` e, por último, `explorer`.
- **É preciso baixar o zip uma última vez** (o .bat antigo não sabe se atualizar). Depois disso, as próximas versões chegam sozinhas.
- Não testado no Windows de verdade (este ambiente é Linux). Conferido: o .bat continua ASCII com CRLF e os rótulos e saltos estão certos.

### Fase 5 — Pacotes de verdade, moedas e coleção, 11/12/2026
Pedido: "as animação tá muito travada e continuam muito feias, tá muito básica, tem que melhorar isso" + "pode dar continuidade nas outras fases".
- **Sorteio no servidor** (`server/packs/engine.js`): moedas descontadas, cartas na coleção e histórico numa **transação** (tudo ou nada), **antes** da animação. A semente de cada abertura fica salva: o mesmo seed refaz o mesmo sorteio (auditoria) e **"Rever"** só mostra de novo, sem sortear.
- **Loja configurável** (`server/catalog/packs.json`): **9 pacotes de futebol** (Bronze, Prata, Ouro, Ouro Premium, Jumbo Ouro 20 cartas, Craque 85+, Escolha 83+, Herói, Ídolo) e **11 de basquete** (Básico, Esmeralda, Safira, Rubi, Ametista, Escolha Rubi+, Diamante, Diamante Rosa, Nebulosa, Antimatéria, Pixel/Magma). Cada slot tem opções com %; a loja mostra as chances e quantas cartas existem em cada grupo. Garantias são slots só com opções acima do mínimo. Sem repetir carta no mesmo pacote.
- **Pacote de escolha (pick):** 3 opções; só a escolhida entra na coleção, uma vez (pode escolher depois, pelo histórico).
- **Perfis locais** (nome + PIN, hash scrypt, sessão por token): moedas e coleção separadas por esporte. Começa com 15.000 moedas; **moedas do dia** (3.000, uma vez por dia por esporte). PIN errado 5 vezes trava 30 s. Moedas são do jogo: não há compra com dinheiro real.
- **Repetidas e venda rápida:** a carta que você já tinha vem marcada "Repetida", com botão de vender (tabela de valores por overall em `packs.json`; lendas valem 1,5×). Na coleção, "Vender repetidas" deixa 1 de cada. A carta vendida continua contando como descoberta.
- **Aba Coleção:** % de cartas descobertas, barra por raridade/tier, filtros (raridade, nome, só repetidas, **faltando**), cópias (×N) e marca "NOVA".
- **Abertura refeita de novo** (`public/js/packfx.js`), pelo "travada" e "feia":
  - **Desempenho:** toda a luz (fundo, feixes girando, ondas de choque, faíscas, flash) agora é desenhada num **único canvas** com sprites em cache e **resolução que se ajusta sozinha** se o PC não segurar 60 quadros. Saíram os culpados: névoa com `mix-blend-mode` em tela cheia, 7 feixes com máscara, sombra (`filter`) animada na carta grande e reflexo com `color-dodge`. As fotos da carta são decodificadas antes da virada.
  - **Medição (sem placa de vídeo, Chromium em software, 1280×720):** o "show" foi de 39 para 52–54 fps; carga 57; a média da abertura inteira ficou em 52–55 fps, sem quadro acima de 50 ms. **Com GPU, a medição ainda falta.**
  - **Visual:** luz na cor viva da raridade (antes ficava acinzentada), faíscas sugadas para o pacote na carga (nível 3+), estouro no rasgo, **pistas em texto** nos níveis 4–5 (posição → nação → time; não é walkout de jogador), carta de costas girando, batidas de suspense, virada com flash, ondas de choque, tremor e explosão; overall grande, raridade e nome entrando; "Nova" ou "Repetida". Na grade, as cartas de nível alto pulsam luz ao virar.
  - **Som novo** (WebAudio, gerado): batida grave no suspense e nas pistas, compressor para não estourar.
- **Sem foto revisada:** o quadro tracejado grande "IMAGEM INDISPONÍVEL" virou uma **silhueta genérica discreta** com a etiqueta pequena "Foto indisponível" (continua identificável; não é foto de ninguém).
- **Testes novos (9):** 10.000 aberturas de cada um dos 20 pacotes a ±2 pontos das chances declaradas; garantias em 100% de 2.000 aberturas por pacote; semente reproduzível; atomicidade (falha simulada na 3ª carta: moedas, coleção e histórico voltam); repetida + venda; pick; moedas do dia; fluxo HTTP completo (perfil → loja → abrir → coleção → histórico → rever → vender → trava de PIN).

## O que ficou de fora da Fase 5 (para revisar)
- **60 fps com GPU não medido** (esta máquina não tem placa de vídeo). Falta medir no Windows do usuário, principalmente na revelação GOAT (o banco atual não tem cartas acima de Magma 96).
- ~~**Capturas automáticas de cada revelação por raridade** (critério da spec §7) não foram feitas~~ (Etapa 6, parte 25: `npm run revelacoes`, 59 raridades).
- **Sem foto nas cartas no PC do usuário:** as fotos livres do Commons não vão no `.zip`. Falta deixar a lista de fotos aprovadas no repositório para o jogo baixar sozinho na primeira vez.
- Pacotes de recompensa (`user_packs`, vindos de desafios) só entram com os modos de jogo (Fases 6–8).
- O preço e as chances são uma primeira proposta; ajuste em `server/catalog/packs.json`.

### Iniciar com dois cliques no Windows (`Jogar KJH.bat`), 11/12/2026
Pedido: ".bat que abre um html seria a melhor opção ou um programa com instalador?". Um HTML sozinho não roda o jogo (precisa do servidor: banco, sorteio, artes importadas). Por isso:
- **`Jogar KJH.bat`:** se o jogo já está aberto, só abre o navegador. Usa o Node 20+ do sistema; sem ele, baixa o Node 22 portátil de nodejs.org para `.runtime/` (ignorado pelo git), com verificação de SHA-256 pelo `SHASUMS256.txt` oficial (x64 ou ARM64). Roda `npm install` na primeira vez, cria `minhas-cartas/basquete` e `futebol`, liga o servidor e abre o navegador quando `/api/health` responde.
- **Correção após o teste do usuário (o navegador não abriu):** a espera em PowerShell consultava `localhost`, que no Windows pode ir para IPv6 (::1) enquanto o servidor escuta em IPv4. Agora o próprio servidor abre o navegador quando está pronto (`KJH_OPEN=1`, `cmd /c start`), a checagem de "já aberto" usa 127.0.0.1 e a mensagem mostra `http://localhost:7777` em vez de `0.0.0.0`.
- O servidor agora também salva ao **fechar a janela** no Windows (SIGHUP) e no Ctrl+Break (SIGBREAK).
- `.gitattributes` força CRLF nos `.bat`.
- **Não testado num Windows de verdade** (esta sessão roda em Linux). Conferido: só ASCII, CRLF, e o padrão de download bate com o `SHASUMS256.txt` atual (node-v22.24.0, win-x64 e win-arm64). **Falta o teste do usuário.**
- **Instalador (.exe com ícone, atalho, sem janela preta)** fica para quando o jogo estiver jogável (Fase 5 com coleção e moedas). Opção prevista: Electron ou Node empacotado + Inno Setup. Hoje ele só acrescentaria peso (~100–150 MB) e um passo a mais a cada atualização.

### Abertura de pacotes refeita (visual de console), 11/12/2026
Retorno do usuário: "as cartas ficaram de alto nível e a animação de ganhar ficou uma bosta, parecendo jogo de celular de 2012". A abertura foi refeita:
- **Palco:** fundo escuro com vinheta, **feixes de luz suaves** (gradiente com máscara, girando devagar, no lugar dos raios duros), névoa, brilho no chão e **brasas com brilho** num canvas próprio (sprites pré-renderizados, composição aditiva, profundidade e cintilação).
- **Pacote 3D:** segue o mouse, folha holográfica e reflexo passando. Na **carga**, a luz do palco vira a cor da melhor carta, a fenda acende e o tremor cresce. No **rasgo**, a parte de cima voa, a de baixo cai e a luz sai pela fenda.
- **Carta de costas** (desenho KJH na cor da raridade) chega girando. Nos níveis altos tem **suspense** (pulsa como batimento) e depois **vira em 3D**.
- **Impacto:** flash, ondas de luz (1 ou 2), explosão de faíscas, tremor e **reflexo holográfico** passando pela carta. O nome da raridade entra batendo e o nome do jogador sobe embaixo.
- **Grade:** cada carta entra de costas e vira, com um som curto.
- **Som gerado no navegador (WebAudio):** subida de tensão, rasgo, giro e impacto grave, com brilho musical nos níveis 3+. Botão "Som" no palco e na loja.
- **Tudo escala com o nível 1–5** (`timingFor`): a carga vai de 0,65 a 2,1 s; o suspense de 0 a 1,3 s; a virada de 0,38 a 0,9 s; partículas, ondas e tremor aumentam. Carta comum: rápida e discreta.
- Verificado quadro a quadro (Playwright) no basquete e no futebol, sem erros no console. Vídeos em `artifacts/packs/` (sem som: a gravação do Playwright não captura áudio).

### Cartas do NBA 2K27 carregadas sozinhas (pasta minhas-cartas), 11/12/2026
Pedido: "segue as fotos, tem que estar no jogo já, pra não ficar nessa de importar toda hora" (o usuário enviou `NBA 2K27.zip`: 1.468 imagens `.webp` do 2KDB + `cartas.csv`).
- **As imagens não foram para o GitHub.** O repositório é público e as imagens são arte oficial da 2K (com logos da NBA/WNBA). Publicá-las seria redistribuir arte de terceiros. Para não precisar importar toda hora:
  - **Importação automática ao iniciar o servidor:** tudo em `minhas-cartas/basquete/` ou `minhas-cartas/futebol/` (o `.zip` como baixado ou uma pasta) é importado **uma vez** e fica em `data/card-art/`. Cada item é lembrado pelo nome, tamanho e data em `settings` (`card_art_inbox`). A pasta fica no `.gitignore`, exceto o `LEIA-ME.md`.
  - **Leitura direta do `.zip`** (`server/lib/zip.js`, sem dependência nova; stored/deflate com o zlib do Node).
  - **`cartas.csv`:** nome, overall e nome da carta (ex.: "Season 2 / Fright") vêm da lista quando existe; a ligação é pelo nome do arquivo sem extensão (o CSV diz `.png`, os arquivos são `.webp`).
  - **Apelidos conferidos** em `server/catalog/card-art-aliases.json` (8 no basquete, ex.: Herbert Jones → Herb Jones, Naz Reid → Nazreon Reid). Pai e filho não entram (Tim Hardaway, Larry Nance).
  - **Escolha da arte:** a de overall mais perto do overall da carta (antes: igual ou a mais recente).
- **Teste com o arquivo real:** 786 cartas ligadas a 510 dos 652 jogadores do basquete; importa em ~3 s ao subir o servidor; 18 ligações com grafia diferente conferidas uma a uma (todas certas). Pacotes e lista mostram as cartas sem erros no console.

## O que ficou de fora das cartas do NBA 2K27 (para revisar)
- **682 imagens sem jogador no jogo** (WNBA, lendas e calouros que o banco não tem). Não crio jogador a partir de imagem; para elas entrarem, é preciso importar esses jogadores de uma fonte (Wikidata) primeiro.
- **O número na imagem é o da 2K; o da carta é o do KJH** (ex.: Ja Morant mostra 80 na arte e 85 na carta). O detalhe da carta avisa. Usar os ratings da 2K exige importá-los como dado "comunidade", não como oficial.
- **Jogadores com várias versões no KJH** (ex.: Jokić Gama e Pérola) podem mostrar a mesma arte quando os overalls são parecidos.
- Na tela de 1280 px, a chave "Artes (N)" desce para uma segunda linha do topo.

### Prévia da abertura de pacotes (início da Fase 5), 11/12/2026
Pedido: "tem que ter o open de packs igual do nba e do madfut, não precisa ter toda aquela animação de jogador aparecendo, mas tem que ter efeito dependendo da carta tirada" + "consegue fazer um preview do jogo?".
- Aba **Pacotes (prévia)** no futebol e no basquete (`public/js/packs.js`, `public/css/packs.css`). Há 4 pacotes de prévia: Básico (3 cartas), Ouro (5, garantia 80+), Premium (10, garantia 85+) e Lendário (1 carta 90+). As chances aparecem na loja.
- (Primeira versão; refeita depois, ver acima.) **Sequência:** pacote flutuando → toque → **antecipação** (luz da cor da melhor carta vaza, com tremor proporcional ao nível) → **ruptura** (o pacote se divide em 6 faixas) → **revelação da melhor carta** → toque → **grade** com todas (entram uma a uma; especiais primeiro).
- **Sem walkout**, como pedido: não há etapas de nação, clube e jogador entrando. A carta aparece inteira.
- **Efeito pela carta (nível 1–5):** é o maior entre a intensidade do perfil da raridade/tier (`reveal-profiles.json`) e o overall (86+ → 3, 90+ → 4).
  - 1: entrada suave. 2: + partículas do perfil.
  - 3: + onda de choque. 4: + raios girando e tremor de tela.
  - 5 (ex.: GOAT): + segunda onda, fundo pulsando e partículas contínuas.
  - Cor, partícula e duração vêm do perfil de cada raridade.
- Controles: Pular/Ver todas, Esc pula, Espaço/Enter avança, "abertura rápida" (direto para a grade, salva no navegador). Respeita `prefers-reduced-motion`.
- **É prévia:** o sorteio é de demonstração, no navegador, com cartas reais do banco, e **nada entra na coleção** (está escrito na loja e na grade). O sorteio de verdade, no servidor e com moedas/coleção, é o próximo passo da Fase 5.
- Verificado no Playwright, nos dois esportes: 4 pacotes abertos, pular com Esc, sem erros no console. Vídeos e capturas em `artifacts/packs/` (fora do git). Novo teste: sorteio (tamanho, garantia, sem repetir, pool pequeno) e nível do efeito.

### Artes de carta importadas da pasta do usuário (uso local), 11/12/2026
Pedido: usar as cartas da pasta `C:\Users\...\Downloads\2kdb-cartas\NBA 2K27` no basquete.
- **Não consegui acessar o computador do usuário** a partir desta sessão (nenhuma pasta compartilhada disponível). Por isso fiz um **importador que o usuário roda no próprio PC**: `npm run import -- card-art basketball "<pasta>" --source "..." --edition "NBA 2K27" [--map mapa.csv] [--dry-run]`.
- **Uso local apenas:** as imagens são copiadas para `data/card-art/<esporte>/` (ignorado pelo git), nunca para o repositório. Cada uma é marcada com a origem informada e o rótulo "Arte importada · uso local". **Não é tratada como dado oficial** e não muda overall, atributos ou raridade.
- Nova tabela `card_art` (migration 005), módulo `server/images/cardart.js`, rotas `/api/card-art` (contagem) e `/api/card-art/:id` (arquivo, com proteção de caminho), campo `art` na carta.
- **Ligação:** nome do arquivo e das subpastas, como palavras inteiras, o nome mais longo vence ("Seth Curry" não vira "Stephen Curry"). Aceita "LeBronJames", "lebron_james" e "LeBron James". Homônimos ficam como ambíguos e desconhecidos como não ligados, no relatório. Mapa CSV opcional. Repetidas são detectadas por SHA-256.
- **Escolha da arte:** se o nome do arquivo tem um número de 40 a 99, ele é o overall sugerido. Vale a arte com overall igual ao da carta; senão, a mais recente.
- **Tela:** a carta mostra a imagem inteira, sem moldura gerada. O detalhe explica a origem e avisa quando o overall da imagem difere do da carta. A chave "Artes importadas (N)" no topo só aparece se houver artes do esporte e fica salva no navegador. Raridades e Comparar visual continuam com o desenho gerado.
- Verificado com imagens de teste geradas aqui (nomes de jogadores reais, conteúdo "imagem de teste"): 3 ligadas, 1 não ligada, chave liga e desliga, sem erros no console.

## O que ficou de fora das artes importadas (para revisar)
- **Não testei com os arquivos reais da pasta do usuário** (não tenho acesso a ela). Se os nomes dos arquivos não tiverem o nome do jogador (ex.: só um número), quase tudo cai em "não ligado" e o caminho é o mapa CSV. O `--dry-run` mostra isso antes de copiar.
- **Só liga jogadores que existem no banco** (652 no basquete nesta base de desenvolvimento). Cartas de jogadores que não estão no banco ficam no relatório; não crio jogador a partir de imagem.
- O rótulo da versão vem do nome do arquivo (ex.: "galaxy opal"); não há leitura do conteúdo da imagem.
- ~~Não há tela no app para importar (só linha de comando) nem para escolher manualmente qual arte usar quando há várias.~~ Importar: pasta `minhas-cartas` e extensão, lidas sozinhas (Etapa 4). Escolher a arte: Etapa 6, parte 29.

## O que ficou de fora da expansão do basquete (para revisar)
- **Shawn Marion (Joias Escondidas) ficou sem foto aprovada:** nas fotos disponíveis, o logo do patrocinador ou outras pessoas ficam grudados no recorte. A carta dele mostra "imagem indisponível" até alguém escolher outra foto (`photo-candidates bkp_wikidata_Q311869`).
- **Kareem Abdul-Jabbar** usa uma foto posada de uniforme (1980), não uma foto de jogo. **Westbrook** aparece entrando na quadra. Nos dois casos, as fotos de ação tinham outras pessoas coladas no corpo.
- **Fotos aprovadas só para os jogadores de amostra.** As cartas reais dos outros jogadores do basquete mostram "imagem indisponível" no template novo até terem foto de jogo revisada. É honesto, mas a grade de cartas fica cheia de cartas sem foto: a próxima etapa é curar mais fotos (a CLI está pronta).
- **Futebol ainda não recebeu a composição nova** (linguagem EA FC). Ele vem depois desta etapa.

## O que ficou de fora do recorte/piloto (para revisar)
- ~~A direção visual do piloto aguarda aprovação do usuário.~~ Aprovada em 11/12/2026 e estendida aos 28 estilos.
- **Auditoria das fotos do basquete (64 fotos, antes da curadoria):** todas ficaram como "revisar". 64 eram a foto padrão do Wikidata, sem escolha humana; 47 estavam com baixa resolução (< 700 px); 7 eram retratos. Exemplo: o Larry Bird aparece como técnico, de terno, e precisa de uma foto de jogo (`photo-candidates` / `photo-adopt`).
- **Faltam fotos de jogo revisadas** para os outros 59 jogadores do basquete e para todo o futebol. Nada foi inventado: sem foto revisada, aparece "Imagem indisponível" no template novo.
- **A curadoria ainda é só por linha de comando.** Uma tela no app para ver candidatas, adotar e revisar fica para depois.
- **Os recortes são automáticos (U²-Netp).** Cabelo e dedos podem perder detalhe. Não há retoque manual de máscara.
- **O servidor guarda o banco em memória.** Fotos adotadas pela CLI com o servidor aberto só aparecem depois de reiniciá-lo.

## O que ficou de fora da Fase 3 (para revisar)
- **Imagens de cartas da 2K/EA não são importadas.** O roadmap previa "imagem da carta só com permissão declarada", mas nenhuma fonte encontrada dá essa permissão. As cartas usam o visual próprio (Fase 4) e as fotos livres do Commons.
- **Rotas de Evolução do usuário** (iniciar, progresso, cancelar) existem só no código e nos testes. As rotas HTTP entram com o login na interface (Fase 5), porque ainda não há sessão de usuário na API.
- **Métricas das Evoluções** (partidas, gols, vitórias…) só serão alimentadas pelos modos de jogo (Fases 6–8).
- ~~Interface de revisão, de cadastro manual e da carta com o rótulo de origem~~: feita na Fase 4.
- **Variantes holo/prisma** do futebol e as raridades de evento não são geradas automaticamente. Elas nascem de promoções criadas pelo usuário (API), com nomes e regras configuráveis.
- **WNBA não é suportada.** Na importação de teste do 2kcn, 223 cartas da WNBA foram para a fila de revisão como "não encontrado".
- **Tier numérico do 2kdb** (4–21) não tem correspondência documentada. Ele fica registrado como `source_tier`, e a raridade sai do overall. Nada é chutado.
- **Teste real com o JSON do 2kcn (só local, nada versionado):** 755 cartas ligadas (649 por nome+time, 106 por nome+altura) e 713 para revisão (699 não encontradas, 13 só pelo nome, 1 ambígua). Reimportar: 0 mudanças.
- **Modelo KJH:** mede notoriedade, não desempenho. Revelações recentes ficam baixas, e a posição segue o Wikidata (ex.: LeBron James como armador). Ver limitações em RATING_MODEL.md.

## O que ficou de fora da Fase 4 (para revisar)
- **60 fps não confirmado em todas as situações.** Medido com 200 cartas, nesta máquina (sem GPU: Chromium headless com SwiftShader, 4 CPUs):
  - Parado: 60 fps.
  - Mouse passando sobre as cartas: 59–60 fps.
  - Rolando uma tela por vez: 49–56 fps, com quadros de ~33 ms logo após cada salto.

  A mesma grade com caixas simples no lugar das cartas fica em 60; nenhum efeito isolado explica a diferença. O custo está em rasterizar cartas novas na CPU.

  Correção feita durante a medição: a camada animada e o brilho ficavam ativos (invisíveis) em todas as cartas. Isso derrubava a grade parada para 41 fps; agora ficam só na carta ativa.

  **A refazer:** medir no Windows com GPU (`npm run test:visual`). O critério do roadmap fica desmarcado até lá.
- **Escudos e bandeiras** aparecem como siglas em texto (ex.: "HR", "USA"), não como logotipos. Logos de clubes são marcas registradas e não serão baixados. Bandeiras livres (domínio público, no Commons) podem entrar depois, com crédito.
- **Som (`sfx`), revelação, walkout e tempos** dos perfis estão definidos, mas só são usados na abertura de pacotes (Fase 5). Na Fase 4 a vitrine usa a entrada, as partículas e o brilho.
- **Remoção de fundo da foto:** ~~não adotada~~ adotada depois (U²-Netp offline, ver "Recorte, curadoria de fotos e piloto"). Os modelos offline (ex.: U²-Net/rembg) têm centenas de MB, exigem runtime de ML nativo e têm licenças a conferir. A foto usa máscara degradê + duotone, que não alteram a imagem original (a licença BY-SA pede que alterações sejam indicadas).
- **Fotos:** só jogadores com foto livre no Commons e já baixada têm foto. Na base de teste desta verificação, 5 fotos baixadas (CC BY-SA 2.0/4.0) e todas exibidas com crédito. O restante usa a silhueta própria. Baixar todas: `npm run import -- images <esporte>`.
- **Rotas de Evolução do usuário** continuam sem tela, pois dependem do login (Fase 5).
- **Sem tela de administração das promoções.** Elas continuam pela API/CLI; a tela entra junto com a loja (Fase 5).
- As telas "Importar / cadastrar" e "Revisão" abrem em qualquer computador da rede, mas as rotas de administração só aceitam pedidos do próprio computador (já testado na Fase 2). ~~Ainda não verifiquei como a tela se comporta quando a ação é recusada em outro computador.~~ Desde a Etapa 6, parte 13, essas telas ficam escondidas para quem vem pela rede.

## O que ficou de fora da expansão da galeria (para revisar)
- **Comum/rara ainda não é propriedade da carta.** As variantes "comum" existem só na galeria.
- **Promoções "só galeria"** (16 do futebol e as séries do basquete) não entram em pacotes. Para virarem jogáveis, precisam de uma promoção criada (API/CLI) ou da Fase 5.
- **Pixel, Magma, Pérola, Gama e Kintsugi:** não encontrei fonte que os confirme como tiers do MyTEAM; ficam como estilos "não verificados".
- **Edições:** muitos modelos mostram "edição não registrada", porque a fonte não deixou claro em qual edição apareceram. Nada foi chutado.
- ~~**"Definir opção padrão"** da vitrine não é gravado: a opção escolhida vale só na tela~~ (Etapa 6, parte 21: grava neste aparelho e vale em todo o jogo).
- **Abertura de pacotes com o template:** o campo `template` do perfil já existe; o uso na abertura é Fase 5.
- **Nação e clube** continuam como siglas em texto (sem bandeiras ou escudos).
- Fps da galeria nova medido só com SwiftShader (ver Fase 4).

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
`npm test` → **162 testes, 162 passando** (Node 22). Troca de nome (15/12/2026): regra da pasta de dados antiga × nova no teste do app; `npm run test:e2e`: 17/17. Fase 13 (15/12/2026): 5 testes (Fatal volta o último baralho e cai nas 7 melhores se uma carta sumir; missões por esporte com troca diária e contagem de gols/pontos; missão cumprida não troca; troca expira em 48 h liberando cartas e contraproposta invertida, atômica e única; draft de sala encerrado pelo relógio do servidor, chat com limites e texto puro, revanche com os mesmos jogadores); `npm run test:e2e`: 17/17, sem erro no console (novos passos: chat e revanche entre duas janelas; contraproposta). Redesign e matéria viva (14/12/2026): 2 testes; `npm run test:e2e`: 15/15, sem erro no console. Pendências de 14/12/2026: 6 testes (lendas excluídas e carta antiga retirada sem sumir da coleção; prazo do draft de sala por prazo e por ausentes; pacote do campeão em "Seus pacotes"; limites por IP de perfis, ações e WebSocket; aviso de nova versão com resposta estranha, sem internet e demora). `npm run test:e2e` em 14/12/2026: 15/15 passos, sem erro no console. Fase 12: 3 testes (`tests/desktop.test.js`: argumentos do atalho, pastas, configuração estragada, título; importação dos dados do `.bat` com cópia de segurança; servidor embutido com pasta própria, só este computador × hospedar, perfil mantido ao reabrir, porta ocupada). App aberto com `--smoke` (direto e empacotado). Fase 11: 6 testes (`tests/security.test.js`: entradas malformadas em ~45 rotas sem erro 500; travessia de pastas e cabeçalhos; recursos de outro perfil; trava do PIN; administração recusada pela rede. `tests/load.test.js`: 8 salas de Fatal ao mesmo tempo). `npm run test:e2e` em 11/12/2026: 13/13 passos, sem erro no console. `npm run test:load`: 20/20 e 60/60 salas sem erro. Fase 10: 6 testes (`tests/progress.test.js`: dia/semana ISO com virada de ano; XP pelas estatísticas, prêmio de nível, pacote no nível 5 e teto diário; missões do período com resgate único e novo dia zerando; conquistas por estatística, descobertas e nível, com pacote; coleções de time com mínimo de jogadores, versão alternativa da carta e resgate único; histórico do Fatal e rotas HTTP). Fase 9: 6 testes (`tests/multi.test.js`: salas e permissões; 4 clientes WebSocket ao mesmo tempo do lobby ao ranking, com prêmio conferido; reconexão com versão antiga; Fatal com jogadas inválidas, carta escondida, fim e W.O.; trocas com bloqueio, histórico e moedas; trocas concorrentes, confirmação tripla simultânea e carta sumida no meio). Fase 8: 10 testes (`tests/modes.test.js`). Fase 7: 7 testes (`tests/squad-basketball.test.js`). Fase 6: 11 testes (`tests/squad.test.js`). Fase 5: 9 testes de pacotes (chances com 10.000 aberturas por pacote, garantias, semente, atomicidade, repetida/venda, pick, moedas do dia, fluxo HTTP) e o teste da cena de abertura (níveis, tempos, sem mix-blend-mode). Fase 1 (30), Fase 2 (24), Fase 3 (13), Fase 4 (7), galeria (4), curadoria de fotos (5) e artes importadas (4: nome do arquivo e overall sugerido; ligação por nome sem chutar homônimos/desconhecidos, repetidas e modo teste; "Seth Curry" × "Stephen Curry" e mapa CSV; escolha pelo overall e remoção das cópias). `npm run test:visual` em 11/12/2026, depois das artes importadas: 23/25. As 2 falhas são de fps no basquete (mouse ~54, rolagem ~43). **A mesma medição no commit anterior, sem estas mudanças, deu os mesmos números agora**, então a queda é do ambiente (SwiftShader mais lento nesta sessão), não destas mudanças. Medição anterior: 25/25 (inclui a página Comparar visual com os 28 estilos; grade de 200 cartas do basquete com o template novo: parado 60 fps, mouse 60, rolagem 54 com SwiftShader). Piloto conferido por captura de tela, sem erros no console:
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

- Interface (Fase 4):
  - Os 58 perfis existem e têm cores, fundo, entrada, partículas e intensidade.
  - Todo fundo, entrada e partícula citados existem no CSS/JS (25+ fundos distintos).
  - Herança e ciclos de `extends`.
  - `public/` só com html/css/js/json/svg e sem fontes ou imagens externas.
  - Arquivos estáticos: MIME, fallback de rota, travessia e byte nulo recusados, `/api` desconhecida em JSON.
  - Carta pronta para exibir com time, sigla, liga e foto nula.
  - Busca sem acento e filtros de posição, liga e ordenação.
  - Siglas dos times.

- Galeria de estilos:
  - Catálogo com os 90 modelos, campos obrigatórios e cobertura de todas as raridades do banco.
  - Referências: "oficial" só com URL da ea.com/nba.2k.com; sem fonte, texto "não verificada".
  - Todo template, decoração e motivo citado tem CSS e construtor.
  - `/api/:sport/styles` com raridade criada pelo usuário, estado ativo e série sobre o tier.

`npm run test:visual` → **23 verificações, 23 OK** (Chromium headless, banco em memória com o seed real; capturas em `artifacts/visual/`, fora do git):
- Galeria: 90 de 90 modelos capturados, nenhuma imagem idêntica, template certo em cada esporte; filtros (tipo=série → 12; FC 26 → 7).
- Vitrine: opção de desenho, comparar (2 cartas), estática/animada.
- Vitrines GOAT e Ídolo abrem e fecham com Esc.
- 200 cartas na tela de cada esporte, com fps medido parado, com mouse e rolando (números acima). Com os templates novos: futebol 60/60/56, basquete 60/60/54 (SwiftShader).
- Pela interface:
  - Importação CSV: 1 carta criada e 1 enviada para revisão.
  - Revisão: ligar remove o item da fila.
  - Cadastro "oficial" sem evidência é gravado como "digitado pelo usuário", e o detalhe mostra esse rótulo.
- Nenhum erro no console.

Verificação manual (10/12/2026):
- Fase 1: `db:migrate`, `db:status` e `npm start` com `curl` em `/api/health` e `/api/basketball/rarities`. O banco foi gravado no desligamento (SIGTERM).
- Fase 2: importação real de futebol (443 s, com cache) e de basquete. Banco novo + `npm start`: o seed foi aplicado (7.666 + 652 jogadores), e `/api/football/players?q=Saliba`, `/api/basketball/players?q=LeBron` e `/api/players/:id` responderam. `snapshot-apply` do mesmo seed: 0 inseridos, 0 alterados, 7.666 inalterados. `images basketball --limit 5`: 5 fotos baixadas (CC BY-SA 2.0/4.0); na segunda vez, 5 sem mudança; `/api/images/5` entregou o JPEG com cabeçalhos de licença e autor.

- Fase 3: banco novo + `npm start` gerou 7.656 + 651 cartas. `/api/football/cards`, `/api/basketball/cards?min=85`, `/api/cards/:id` e `/api/players/:id` responderam com o rótulo de origem. O cadastro manual "oficial" sem evidência foi gravado como "digitado pelo usuário"; com a URL do nba.2k.com, como oficial. A promoção de teste (top 5) criou 5 cartas e, na segunda aplicação, 0.
- Fase 4: `npm start` com o seed, navegação por todas as telas no Chromium (capturas revisadas uma a uma). Problemas de layout encontrados e corrigidos:
  - Nome sobre os atributos (futebol).
  - Rodapé sobre as siglas (basquete).
  - Baixo contraste do overall na Pérola.
  - Amostra do Bronze com overall 1.
  - Crédito da foto ilegível sobre a imagem.

  Fotos reais: `images basketball --limit 5` e detalhe do Jabari Smith Jr. com foto CC BY-SA 4.0 e crédito na carta.

## Próximas tarefas
Plano de evolução (pedido de 15/12/2026), uma etapa por vez, sem reconstruir nem remover nada:
1. **Etapa 2 — Direção visual:** aprovada ([docs/design/FASE2_DIRECAO_VISUAL.md](docs/design/FASE2_DIRECAO_VISUAL.md)). Logo: Duelo (seção 11).
2. **Etapa 3 — Interface:** feitos barra, Início e Perfil. Feitos também placar de TV, pacotes novos e revelação com destaque. Feito também o resumo da abertura com a melhor carta em destaque. Coleção com painel de detalhe e identidade dos esportes feitas: **Etapa 3 concluída** (revisões visuais podem voltar na Etapa 6).
3. **Etapa 4 — Integração de imagens (concluída):** a extensão é a fonte principal; extensão e pasta entram pelo mesmo importador, com histórico, ligação manual das pendentes e tela "Artes".
   - ✅ **Só jogadores com a foto que você exportou** (feito, parte 1): pacotes, Draft, times da IA, Fatal e a lista "faltando" da Coleção passam a usar só jogadores que têm arte importada daquele esporte. Exemplo: Bill Russell e Yao Ming em Pixel foram gerados pelo jogo e não existem no MyTEAM. A regra liga quando houver artes suficientes para montar times (perto de 30 jogadores); abaixo disso o jogo avisa que faltam artes, em vez de quebrar. Ponto de mudança: a busca de cartas dos pacotes (`poolFor`) e do Draft/IA (`candidates`), mais as contas da Coleção.
   - ✅ Carta só no overall que a arte mostra (±2), sem versões inventadas em outros tiers.
   - ✅ Tela "Artes" (pelo Perfil): lista, busca, apagar (só no computador do jogo), histórico de importações e revisão dos arquivos sem jogador ou ambíguos.
   - ✅ Ligar à mão um arquivo pendente a um jogador pela tela (busca o jogador, liga; vale para as próximas exportações).
   - ✅ Importação visível enquanto roda: a tela Artes mostra "Importando agora: arquivo (N de M)" e se atualiza sozinha até terminar.
4. **Etapa 4B — Modos de jogo e economia** (pedido de 15/12/2026; entra depois das imagens e antes dos testes finais, para a Etapa 5 já testar tudo):
   - ✅ **Liga (franquia), futebol e basquete** (feito, parte 2): o seu time da coleção joga uma temporada contra 7 clubes da IA (nomes inventados, elencos com cartas reais), turno único e playoffs dos 4 primeiros (semifinal e final). Os 2 primeiros sobem, os 2 últimos caem: terceira → segunda → primeira → elite, com a IA mais forte a cada divisão. Moedas por jogo (vitória/empate/derrota, multiplicadas pela divisão) e prêmio no fim da temporada (campeão ganha pacote). O time evolui com as cartas que você tira; o histórico de temporadas fica salvo.
   - ✅ **Draft League** (feito, parte 3): montar um time de draft e jogar uma liga inteira com ele.
   - ✅ **Draft rápido** (feito): monta o time de draft, joga uma partida e reseta. Entrada grátis, moedas pelo resultado, com limite diário.
   - ✅ Moedas vindo principalmente desses modos (o pacote grátis já existe). Falta só calibrar os valores jogando de verdade (Etapa 6).
5. **Etapas 5 e 6 — Testes e refinamento.**
6. **Identidade da marca:** logo Duelo escolhido. Primeira checagem do nome feita em 15/12/2026, por busca na web (não é consulta jurídica):
   - Não apareceu jogo, app nem registro chamado exatamente "Draft Rivals", nem o domínio draftrivals.com em uso.
   - **Cuidado com nomes vizinhos no mesmo ramo (esporte + cartas):** "NFL Rivals" (Mythical Games), "DraftKings Rivals" / "21 Rivals" (DraftKings, novembro de 2026), marcas da Rivals.com e o "Rivals Draft Set" de Star Wars: Destiny.
   - Para um jogo entre amigos, sem venda, o risco é baixo. Antes de publicar em loja, falta a consulta oficial: INPI (Brasil), USPTO e EUIPO, e o WHOIS do domínio.

Pendências que continuam:
1. **Conferir no Windows de verdade:** instalar, abrir pelos dois atalhos, hospedar para um amigo na rede e importar os dados do `.bat`. Aqui o app só foi aberto no Linux; no GitHub Actions, o `.exe` gerado é aberto em modo de teste.
2. **Pendências das fases:**
   - 60 fps com GPU (precisa de uma máquina com placa de vídeo);
   - fotos: virão do usuário, exportadas por ele (não buscar na internet);
   - ✅ salas: tempo por jogada no Fatal entre amigos (Etapa 6, parte 4), convite direto (parte 5) e espectadores (parte 6);
   - ✅ desafios com prazo (semanais), grupos e requisito de raridade (Etapa 6, parte 3); ✅ cartas ligadas e clube da semana (parte 7).
3. **Possíveis melhorias do aplicativo:** assinatura de código (sem ela o Windows pode mostrar o aviso do SmartScreen) e regra de firewall na instalação. A atualização que instala sozinha foi feita.
