# Fontes de dados e imagens — avaliação

Pesquisa feita em 10/12/2026. Regra do projeto: **só usar dados e imagens com permissão documentada**. Nada de jogadores fictícios apresentados como reais e nada de estatística inventada.

## Resumo da decisão

| Necessidade | Fonte escolhida | Por quê |
|---|---|---|
| Identidade dos jogadores (nome, clube, liga, nacionalidade, posição, nascimento, altura) | **Wikidata** | Licença CC0 (uso livre), sem chave, sem custo, cobre futebol e NBA, tem lendas. Testado daqui. |
| Fotografias | **Wikimedia Commons** (arquivo indicado no Wikidata, propriedade P18) | Cada arquivo tem licença livre declarada (CC BY / CC BY-SA / CC0 / domínio público). O app guarda licença e autor de cada foto e mostra o crédito. |
| Overall e atributos | **Modelo KJH** (fórmula própria, documentada) a partir dos dados reais importados | Não existe fonte gratuita e autorizada com os ratings oficiais da EA ou da 2K. O overall é marcado na carta como "modelo KJH", nunca como rating oficial. |
| Estatísticas de temporada (opcional) | API-Football (futebol) e balldontlie (NBA), **com chave do próprio usuário** | Melhoram o modelo quando o usuário cadastrar uma chave grátis. Sem chave, o app funciona só com Wikidata. |
| Dados próprios | Importação CSV/JSON | Para o usuário carregar dados que ele tem direito de usar. A licença é declarada na importação. |

## Evidência coletada (consultas reais ao Wikidata, 10/12/2026)

- Premier League: **375** jogadores com vínculo atual (sem data de término, desde 2018), **331** com foto. Os vínculos estão atualizados (ex.: transferências da janela de 2025 já aparecem).
- NBA: **30** franquias e **987** jogadores com vínculo em aberto (inclui vínculos antigos sem data de término, que precisam ser filtrados na Fase 2). **900** com foto e **939** com altura.
- Lendas do futebol (jogadores com 60+ artigos na Wikipédia, nascidos antes de 1986): **248**.
- Algumas ligas não seguem o padrão de clube ligado à liga (propriedade P118). A Fase 2 precisa de um mapeamento por liga.

## Fontes avaliadas

### Wikidata — ESCOLHIDA (principal)
- Licença dos dados estruturados: CC0 ([Wikidata:Licensing](https://www.wikidata.org/wiki/Wikidata:Licensing)).
- Acesso pelo SPARQL público (`query.wikidata.org`), sem chave. Precisa de User-Agent identificável e respeitar o limite de uso. O importador fará cache e importação incremental.
- Limitações: não tem rating de jogo. As estatísticas de carreira (jogos/gols nos vínculos) são incompletas. Alguns vínculos não têm data de término.

### Wikipédia em inglês — ESCOLHIDA (elenco atual)
Adicionada na Fase 2, depois de medir a qualidade dos vínculos do Wikidata:
- Na NBA, quase nenhum vínculo jogador–franquia tem data no Wikidata, e veteranos aparecem "em aberto" em todos os times por onde passaram. Só com o Wikidata saíram **79** jogadores atuais confiáveis, contra cerca de 520 reais.
- No futebol, ligas inteiras pararam de ser atualizadas no Wikidata por volta de 2015/2016 (ex.: elencos de clubes brasileiros). A lista de clubes de cada liga também inclui clubes rebaixados.

Como é usada:
- **NBA:** predefinição de elenco de cada franquia (`Template:<Franquia> roster`, campos `{{player2}}`).
- **Futebol:** seção "Current squad"/"First-team squad" do artigo do clube (`{{Fs player}}`), ignorando emprestados a outros clubes, base e time feminino. A liga atual do clube vem da infobox (predefinição "football updater" do país). Clube que não está mais na liga fica de fora.
- Lida como wikitexto bruto (`index.php?action=raw`), uma página por clube, com intervalo entre requisições. Desta máquina esse endereço respondeu normalmente, enquanto a API (`api.php`) respondeu 429.
- A Wikipédia diz **quem está em qual elenco hoje** e completa número da camisa, altura e peso quando o Wikidata não tem. Cada jogador é ligado ao item do Wikidata pelo título do artigo. Sem artigo, não há ligação: ninguém é ligado só pelo nome.
- Licença do texto: CC BY-SA 4.0. A página de origem fica gravada em cada jogador (`extra.roster_source`), e a fonte `wikipedia_en` aparece em `/api/sources`. A tela de créditos (Fase 4) lista essa atribuição.
- Se a página falhar ou não tiver elenco reconhecível, aquele clube usa o método do Wikidata (com os filtros de vínculo desatualizado).

### Wikimedia Commons — ESCOLHIDA (fotos)
- A licença varia por arquivo e é lida pela API `imageinfo` com `extmetadata` (campos License, LicenseShortName, Artist, UsageTerms) ([CommonsMetadata](https://www.mediawiki.org/wiki/Extension:CommonsMetadata/en)).
- CC BY e CC BY-SA **exigem crédito** com autor e licença ([Commons:Credit line](https://commons.wikimedia.org/wiki/Commons:Credit_line/en)). O app mostrará o crédito no detalhe da carta e numa tela de créditos.
- Os metadados são texto livre e podem ser imperfeitos. Arquivos sem licença reconhecida não são usados (a carta usa o visual de fallback, sem foto).
- Redimensionamento: o próprio Commons gera miniaturas (`thumburl` com `iiurlwidth`), então o app não precisa de biblioteca nativa de imagens.
- Desta máquina a API do Commons respondeu 429 nos primeiros testes. Num teste posterior (10/12/2026) baixou 5 fotos de jogadores da NBA, todas com licença reconhecida (CC BY-SA 2.0/4.0), autor gravado e hash; a segunda execução marcou as 5 como "sem mudança". O download completo roda no computador do usuário, com intervalo entre requisições e cache local. **As fotos não são versionadas no repositório.**

### API-Football (api-sports.io) — OPCIONAL (estatísticas)
- Plano grátis: 100 requisições/dia, acesso a todos os endpoints, sem cartão ([pricing](https://www.api-football.com/pricing)). Pago a partir de cerca de US$ 19/mês.
- Exige chave (daqui respondeu 403 sem chave).
- **Imagens:** os termos avisam que dados esportivos podem ter direitos de terceiros (ligas, federações) ([terms](https://www.api-football.com/terms)). Não há concessão clara de uso de fotos. **Decisão: não usar as fotos da API-Football.**

### SportsDataIO — NÃO USADA
- O teste grátis traz dados **embaralhados** (valores alterados de 5% a 20%) para demonstração ([scrambled data](https://sportsdata.io/help/scrambled-data), [free trial](https://sportsdata.io/free-trial?sport=nba)). Usar isso violaria a regra de "não inventar estatísticas".
- As fotos (NBA) são licenciadas por terceiros e só pelo time de vendas ([headshots](https://sportsdata.io/developers/sports-player-headshots-api)). Os preços são sob contrato ([pricing](https://sportsdata.io/pricing)).

### Sportradar — NÃO USADA
- O teste dura 30 dias, e o acesso de produção é só para clientes ([account](https://developer.sportradar.com/getting-started/docs/your-account)).
- As fotos vêm de terceiros (ex.: Getty), com aviso de copyright anual e crédito obrigatório. Uso adicional exige pagamento separado ([Third Party Images Addendum](https://developer.sportradar.com/Third_Party_Images_Addendum), [Images API](https://developer.sportradar.com/images-and-editorials/reference)).

### balldontlie — OPCIONAL (NBA)
- Exige chave grátis. Plano grátis com 5 req/min. As médias de temporada aparentam exigir plano pago (fontes divergem) ([balldontlie](https://www.balldontlie.io/), [docs](https://docs.balldontlie.io/)). Uso opcional com chave do usuário.

### NBA.com / stats.nba.com — NÃO USADA
- API não documentada, sem licença de reuso. Daqui a conexão nem completou. Serve só como referência humana.

### NBA 2K MyTEAM — bases avaliadas
Verificação feita em 10/12/2026, com acesso simples (uma requisição por página, User-Agent identificado), **sem tentar contornar proteções**.

| Fonte | Classe | API / exportação documentada | Acesso automatizado | Conclusão |
|---|---|---|---|---|
| [nba.2k.com/2k27/ratings](https://nba.2k.com/2k27/ratings/) | **Oficial (2K)** | Não encontrada. É uma página web ("the official source for all news and updates regarding in-game ratings") sob os termos da Take-Two ([legal](https://www.take2games.com/legal/en-US/)). | Respondeu 200. | Ratings oficiais dos jogadores (não das cartas MyTEAM). Pode ser fonte de importação **manual** (CSV/JSON preparado pelo usuário, para uso privado). Não fazemos coleta automática sem permissão nos termos. |
| [2kdb.net](https://2kdb.net/) | Comunitária | Não encontrada. | **Bloqueado:** desafio anti-robô da Cloudflare ("Just a moment…", HTTP 403) até no `robots.txt`. | Sem integração automática. Proteção não será contornada. |
| [2kfilmroom.com/myteam/cards](https://2kfilmroom.com/myteam/cards) | Comunitária | Não encontrada. | **Bloqueado:** "Vercel Security Checkpoint" (HTTP 429) até no `robots.txt`. | Sem integração automática. Proteção não será contornada. |
| [2kmtkaku.com](https://2kmtkaku.com/) | Comunitária (site chinês não oficial) | Não há API pública documentada nem exportação. A página usa rotas internas `/api/...` não documentadas. | Respondeu 200. O `robots.txt` permite rastreamento geral (bloqueia `/preview-` e `/compare?`). | A página "关于本站与数据来源" diz que é um site **não oficial**, que os dados são compilados de informações do jogo e de anúncios oficiais, e que **imagens das cartas e marcas pertencem aos detentores dos direitos** (2K/NBA). Rotas internas não documentadas não serão usadas como API. Imagens das cartas **não** são usadas. |

#### Investigação ampliada (10/12/2026): GitHub, datasets e exportações
Pedido do usuário: procurar repositórios, datasets e exportações já publicados antes de partir para digitação manual. Busca feita na API de busca do GitHub ("2kdb", "nba 2k myteam", "myteam cards", "2k ratings", "nba2k ratings dataset", "2kratings", "myteam database"), em buscadores e nos sites. Repositórios promissores foram baixados (só leitura, nenhum código deles foi executado). Nenhuma proteção foi contornada.

| Alternativa | Dados | Quantidade | Atributos | Badges / raridade | Formato | Licença / condições | Atualização |
|---|---|---|---|---|---|---|---|
| **Página oficial** [nba.2k.com/2k27/ratings](https://nba.2k.com/2k27/ratings/) | Overall oficial dos jogadores da NBA (não as cartas MyTEAM), destaques, "quem subiu/caiu" | Todos os jogadores da NBA (lista carregada no navegador) | Não na página inicial | Não | HTML + componente React (sem API documentada) | Termos da Take-Two, seção 6.4(3): proíbe "script, bot… methods… to collect information". `robots.txt` não bloqueia, mas os termos sim | Ao longo da temporada (oficial) |
| **2kdb.net** | Banco comunitário de todas as cartas MyTEAM | Todas as cartas do 2K27 | Sim (≈41) | Sim, com nível; tier | Site + API interna tRPC (não documentada) | Sem termos legíveis (Cloudflare bloqueia até o `robots.txt`). Sem licença publicada | Diária (comunidade) |
| **[ftao88332-web/2kcn](https://github.com/ftao88332-web/2kcn)** ("2K Card Lab") | Espelho em JSON do 2kdb: cartas, atributos, badges, tier, posições, time, altura/envergadura, coleção, link da carta no 2kdb | **1.468 cartas 2K27** (`scraper/out/cards_full.json`, 17 MB, commit de 10/12/2026) | Sim, 41 por carta | Sim: badges com nível (`market.upgrades`), tier numérico (4 a 21), coleção/série | JSON | **Sem licença** (todos os direitos reservados por padrão). Os dados vêm da API interna do 2kdb; o próprio projeto declara que as artes são da 2K/Take-Two | GitHub Actions duas vezes por dia |
| **[2kmtkaku.com](https://2kmtkaku.com/)** | Cartas MyTEAM 2K26 e 2K27 com atributos, badges, tier, versões por jogador | ≈7.015 páginas de carta (sitemap) | Sim (36) | Sim | HTML; botão "导出球员卡" exporta a imagem da carta, não dados | "© 2026 2KMT 卡库", sem licença de reuso; "数据仅供查询参考" (só para consulta) | Contínua |
| **[Kaggle / ReinerJasin](https://github.com/ReinerJasin/nba2k25_web_scraping)** (dados do 2kratings.com) | Ratings de jogadores do **2K25** (não cartas MyTEAM), biografia | 457 atuais + 461 históricos + 123 WNBA | Sim (≈35) | Badges sim (colunas `badge_*`); sem raridade | CSV | Selo "MIT" no código, mas o autor diz que os dados vêm do 2kratings.com, que não pertence a ele. 2kratings bloqueia os termos com Cloudflare | Parado desde 08/2025 |
| **[lightmatmul/nba2k27-builder-dataset](https://github.com/lightmatmul/nba2k27-builder-dataset)** | Regras do MyPLAYER Builder: tetos de atributos, custo de overall, requisitos de badges | Não tem cartas | — | Requisitos de badges | JSON | Sem licença; "All game data belongs to its owners" | Por versão do jogo |
| **[jpallen2828/nba-2k17-myteam-viewer](https://github.com/jpallen2828/nba-2k17-myteam-viewer)** | Leitor de cartas a partir da instalação do NBA 2K17 do próprio usuário | Só 2K17 | — | — | Arquivos do jogo | Depende do jogo instalado e usa injeção de processo | Não se aplica |
| **[elcreador-web/card2k](https://github.com/elcreador-web/card2k)** | Interface de exemplo | 4 cartas de exemplo | Parcial | Não | JS | MIT | — |
| APIs de estatística (balldontlie, NBA stats) | Estatísticas **reais** de jogo, não ratings 2K | Todos os jogadores | — | — | JSON | Cada uma com seus termos; algumas exigem chave gratuita | Diária |

**Conclusões**
1. **Não existe fonte que seja ao mesmo tempo completa, com licença de uso e com acesso automático permitido.** As fontes completas (2kdb, 2kcn, 2kmtkaku) não têm licença. A oficial proíbe coleta por robô.
2. O **2kcn** é tecnicamente o melhor formato pronto: JSON com 1.468 cartas 2K27, 41 atributos, badges com nível, tier e link de cada carta no 2kdb. Como não tem licença, **não é baixado nem incluído pelo app**. Se o usuário decidir usá-lo no próprio computador, o importador reconhece esse formato (`--preset 2kcn`). As cartas entram como **comunitárias** (2kdb via 2kcn), com o link de cada carta como evidência. As imagens das cartas não são importadas.
3. O CSV do Kaggle (2K25) também tem preset (`--preset 2kratings_csv`), classificado como comunitário. São ratings de jogador, não cartas MyTEAM.
4. **"Oficial 2K" só com evidência oficial.** Uma carta só é marcada como oficial quando tem uma URL de evidência num domínio oficial da 2K (`nba.2k.com`, `2k.com`, `take2games.com`). Valor digitado sem evidência fica como "digitado pelo usuário". Valor de base de fãs fica como "comunitário". Mesmo que a importação declare `--kind official`, a carta sem evidência oficial é rebaixada, e o motivo fica gravado.
5. Também existe cadastro manual de carta, uma por vez (API e CLI), com campo de evidência (URL, observação, data da consulta).
6. Estatísticas reais (balldontlie etc.) podem melhorar o modelo estimado no futuro. Ficam como opção, não como substituto de rating oficial.

### FUT.GG, FUTBIN, 2K Film Room — SÓ REFERÊNCIA DE MECÂNICA
- Esses sites republicam ratings, atributos e artes que pertencem à EA e à 2K. Não há licença para copiar esses dados nem as artes. Não encontramos permissão de coleta automatizada.
- **Uso no projeto:** só como referência para entender mecânicas (raridades, estrutura de pacotes, tiers, química). Nenhum dado, imagem ou arte desses sites entra no app.
- Se o usuário quiser os números oficiais, ele pode importá-los por CSV/JSON no próprio computador, sob responsabilidade dele. O app registra a fonte declarada e a classe dela (oficial ou comunitária) e nunca os mistura com valores estimados.

## Como o overall é calculado (resumo; detalhado na Fase 3)

O overall KJH é um **índice derivado** e configurável. Os insumos:
1. Notoriedade: quantidade de artigos na Wikipédia (sitelinks do Wikidata), em escala logarítmica.
2. Força da liga ou do clube (coeficiente configurável por liga).
3. Convocação para a seleção, prêmios (Wikidata P166) e, quando houver chave, estatísticas reais da temporada.
4. Idade (curva de pico) e posição.

A distribuição final é calibrada por percentis para parecer com a de jogos de cartas (poucos acima de 90). Os atributos por posição são **estimados** pelo modelo, usando dados reais quando existem (altura e peso no basquete, estatísticas quando importadas). Toda carta grava `rating_model` (versão da fórmula), e o app mostra "Atributos estimados pelo modelo KJH".
