# KJH FUT BASKA

Jogo de cartas colecionáveis de **futebol** e **basquete** para jogar com os amigos: pacotes, coleção, Draft, Squad Builder, desafios, Fatal, trocas e multiplayer em rede local ou pela internet.

Projeto de uso privado, sem fins comerciais. Identidade visual e nomes de raridades próprios. Dados de jogadores reais vêm só de fontes com licença aberta: Wikidata (CC0), elencos da Wikipédia em inglês (CC BY-SA 4.0) e fotos do Wikimedia Commons (licença e autor de cada foto). Também é possível importar planilhas próprias com a fonte declarada. Ver [docs/DATA_SOURCES.md](docs/DATA_SOURCES.md).

> **Estado atual:** Fases 1 e 2 de 12 concluídas (banco de dados e importação de jogadores reais: 16 ligas de futebol e a NBA inteira). Ainda não há cartas nem interface jogável. Acompanhe em [DEVELOPMENT_STATUS.md](DEVELOPMENT_STATUS.md).

## Requisitos (desenvolvimento)
- Node.js 20 ou superior

## Comandos
```bash
npm install
```
```bash
npm test
```
```bash
npm run db:migrate
```
```bash
npm run db:status
```
```bash
npm start
```

`npm start` sobe o servidor em `http://localhost:7777` (variáveis `PORT`, `HOST` e `KJH_DATA_DIR`). O banco fica em `data/kjh.sqlite`. Na primeira execução o servidor carrega os jogadores do seed offline (`seed/`), sem precisar de internet.

### Atualizar jogadores e fotos
Precisa de internet. As fontes são gratuitas e o importador respeita um intervalo entre requisições, então a atualização completa do futebol leva alguns minutos.
```bash
npm run import -- sync football
```
```bash
npm run import -- sync basketball
```
```bash
npm run import -- images basketball --limit 50
```
```bash
npm run import -- runs
```
Outros comandos:
- `changes <id>`: o que mudou numa execução.
- `players arquivo.csv --sport basketball --source-id user_minha_planilha --source-name "Minha planilha" --license "…"`: importa uma planilha própria.
- `auto on --hours 24`: liga a atualização automática.
- `--cache`: reaproveita respostas baixadas.

As mesmas ações existem na API de administração (`/api/admin/...`), que só aceita conexões do próprio computador.

## Créditos dos dados
- Jogadores, clubes, ligas e nações: [Wikidata](https://www.wikidata.org) (CC0).
- Elencos atuais: Wikipédia em inglês (CC BY-SA 4.0). A página de origem fica gravada em cada jogador.
- Fotos: Wikimedia Commons. Autor e licença de cada arquivo aparecem no detalhe do jogador e em `/api/images/:id`.

## Documentação
- [Arquitetura e modelo de dados](docs/ARCHITECTURE.md)
- [Roadmap, critérios de conclusão e riscos](docs/ROADMAP.md)
- [Fontes de dados e licenças](docs/DATA_SOURCES.md)
- [Abertura de pacotes — análise e especificação](docs/PACK_OPENING_SPEC.md)
- [Status de desenvolvimento](DEVELOPMENT_STATUS.md)
