# KJH FUT BASKA

Jogo de cartas colecionáveis de **futebol** e **basquete** para jogar com os amigos: pacotes, coleção, Draft, Squad Builder, desafios, Fatal, trocas e multiplayer em rede local ou pela internet.

Projeto de uso privado, sem fins comerciais. Identidade visual e nomes de raridades próprios. Dados de jogadores reais vêm só de fontes com licença aberta (Wikidata/Wikimedia Commons). Ver [docs/DATA_SOURCES.md](docs/DATA_SOURCES.md).

> **Estado atual:** Fase 1 de 12 concluída (arquitetura e banco de dados). Ainda não há interface jogável. Acompanhe em [DEVELOPMENT_STATUS.md](DEVELOPMENT_STATUS.md).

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

`npm start` sobe o servidor em `http://localhost:7777` (variáveis `PORT`, `HOST` e `KJH_DATA_DIR`). O banco fica em `data/kjh.sqlite`.

## Documentação
- [Arquitetura e modelo de dados](docs/ARCHITECTURE.md)
- [Roadmap, critérios de conclusão e riscos](docs/ROADMAP.md)
- [Fontes de dados e licenças](docs/DATA_SOURCES.md)
- [Abertura de pacotes — análise e especificação](docs/PACK_OPENING_SPEC.md)
- [Status de desenvolvimento](DEVELOPMENT_STATUS.md)
