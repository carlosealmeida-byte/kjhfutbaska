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

### Wikimedia Commons — ESCOLHIDA (fotos)
- A licença varia por arquivo e é lida pela API `imageinfo` com `extmetadata` (campos License, LicenseShortName, Artist, UsageTerms) ([CommonsMetadata](https://www.mediawiki.org/wiki/Extension:CommonsMetadata/en)).
- CC BY e CC BY-SA **exigem crédito** com autor e licença ([Commons:Credit line](https://commons.wikimedia.org/wiki/Commons:Credit_line/en)). O app mostrará o crédito no detalhe da carta e numa tela de créditos.
- Os metadados são texto livre e podem ser imperfeitos. Arquivos sem licença reconhecida não são usados (a carta usa o visual de fallback, sem foto).
- Redimensionamento: o próprio Commons gera miniaturas (`thumburl` com `iiurlwidth`), então o app não precisa de biblioteca nativa de imagens.
- Desta máquina o Commons respondeu 429 (limite de requisições). O download será feito no computador do usuário, com intervalo entre requisições e cache local. **As fotos não são versionadas no repositório.**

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

### FUT.GG, FUTBIN, 2K Film Room — SÓ REFERÊNCIA DE MECÂNICA
- Esses sites republicam ratings, atributos e artes que pertencem à EA e à 2K. Não há licença para copiar esses dados nem as artes. Não encontramos permissão de coleta automatizada.
- **Uso no projeto:** só como referência para entender mecânicas (raridades, estrutura de pacotes, tiers, química). Nenhum dado, imagem ou arte desses sites entra no app.
- Se o usuário quiser os números oficiais, ele pode importá-los por CSV no próprio computador, sob responsabilidade dele. O app marca a origem como "importação manual".

## Como o overall é calculado (resumo; detalhado na Fase 3)

O overall KJH é um **índice derivado** e configurável. Os insumos:
1. Notoriedade: quantidade de artigos na Wikipédia (sitelinks do Wikidata), em escala logarítmica.
2. Força da liga ou do clube (coeficiente configurável por liga).
3. Convocação para a seleção, prêmios (Wikidata P166) e, quando houver chave, estatísticas reais da temporada.
4. Idade (curva de pico) e posição.

A distribuição final é calibrada por percentis para parecer com a de jogos de cartas (poucos acima de 90). Os atributos por posição são **estimados** pelo modelo, usando dados reais quando existem (altura e peso no basquete, estatísticas quando importadas). Toda carta grava `rating_model` (versão da fórmula), e o app mostra "Atributos estimados pelo modelo KJH".
