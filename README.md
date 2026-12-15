<p align="center">
  <img src="docs/img/banner.png" alt="Draft Rivals" width="100%">
</p>

<p align="center">
  <a href="https://github.com/carlosealmeida-byte/kjhfutbaska/releases/download/jogo/Draft-Rivals-Instalador.exe"><img src="docs/img/baixar.svg" alt="Baixar o jogo (instalador para Windows)" height="76"></a>
</p>
<p align="center">
  Sem instalar: <a href="https://github.com/carlosealmeida-byte/kjhfutbaska/releases/download/jogo/Draft-Rivals-Portatil.exe">versão portátil (.exe)</a> · <a href="https://github.com/carlosealmeida-byte/kjhfutbaska/releases/download/jogo/Draft-Rivals.zip">.zip com o "Jogar Draft Rivals.bat"</a>
</p>

<p align="center">
  Jogo de cartas de <b>futebol</b> e <b>basquete</b> para jogar com os amigos.<br>
  Grátis, sem anúncio, sem dinheiro real. Roda no seu PC.<br>
  <sub>Antes se chamava KJH FUT BASKA (o repositório continua <code>kjhfutbaska</code>). Quem já jogava não perde nada: perfis, moedas e coleção continuam.</sub>
</p>

<p align="center">
  <img src="docs/img/abertura.gif" alt="Abertura de pacote" width="520">
</p>

## Como jogar (Windows)

| | |
|---|---|
| **1. Baixe** | Clique no botão **BAIXAR O JOGO** acima (`Draft-Rivals-Instalador.exe`). |
| **2. Instale** | Dê dois cliques no arquivo. O instalador não tem assinatura paga, então o Windows pode avisar: clique em **Mais informações → Executar assim mesmo**. |
| **3. Jogue** | Abra pelo atalho **Draft Rivals** na área de trabalho. O jogo abre numa janela própria e já vem com todos os jogadores. Não precisa de internet para jogar. |

**Jogar com amigos:** abra pelo atalho **Hospedar para amigos (Draft Rivals)** (ou ligue no menu **Jogo → Hospedar para amigos**). A janela mostra o endereço que os amigos abrem no navegador, por exemplo `http://192.168.0.10:7777`. Se o Windows perguntar sobre o firewall, permita em **Redes privadas**. Pela internet: veja o [guia](docs/MULTIPLAYER.md).

**Suas cartas:** para usar as imagens de cartas que você baixou (com uma extensão de baixar imagens do navegador) ou importar uma planilha, veja [como adicionar cartas](docs/COMO_ADICIONAR_CARTAS.md).

**Versão nova:** o jogo instalado se atualiza sozinho. Ele baixa em segundo plano só o que mudou (a barra verde aparece no ícone da barra de tarefas) e pergunta se quer reiniciar; se escolher "Depois", instala quando você fechar o jogo. Também dá para procurar em Ajuda → Procurar nova versão. A versão portátil não se atualiza sozinha: baixe o `.exe` novo.

**Onde ficam os dados:** em `%APPDATA%\Draft Rivals` (perfis, moedas, coleções e fotos). Atualizar ou desinstalar o jogo não apaga nada. O menu **Jogo** tem atalhos para a pasta de dados e para a pasta **minhas-cartas** (onde você coloca o `.zip` das suas artes de carta, que entram sozinhas e ficam só no seu PC).

**Já jogava pelo `Jogar Draft Rivals.bat`?** No menu **Jogo → Importar dados do "Jogar Draft Rivals.bat"**, escolha a pasta `data` do jogo antigo. Perfis, moedas e coleções passam para o aplicativo (o banco anterior do aplicativo fica guardado como cópia).

**Versão portátil:** o `Draft-Rivals-Portatil.exe` abre sem instalar (os dados ficam no mesmo lugar). Para hospedar, use o menu **Jogo → Hospedar para amigos**.

<details>
<summary>Alternativa sem instalador: <code>.zip</code> com o "Jogar Draft Rivals.bat"</summary>

1. Baixe o [`.zip`](https://github.com/carlosealmeida-byte/kjhfutbaska/releases/download/jogo/Draft-Rivals.zip) e descompacte numa pasta.
2. Dê dois cliques em **`Jogar Draft Rivals.bat`**. Na primeira vez ele baixa o Node.js portátil (site oficial, conferido por SHA‑256) se o PC não tiver, e instala o que precisa. Leva alguns minutos e precisa de internet.
3. O navegador abre sozinho em `http://localhost:7777`. Para sair, feche a janela preta. Amigos na mesma rede entram por `http://IP-DO-SEU-PC:7777`.

Nessa versão os dados ficam na pasta `data/` e as artes em `minhas-cartas/`, dentro da pasta do jogo.
</details>

## Telas

<p align="center">
  <img src="docs/img/inicio.png" alt="Tela inicial" width="49%">
  <img src="docs/img/revelacao.png" alt="Carta revelada" width="49%">
</p>
<p align="center">
  <img src="docs/img/cartas.png" alt="Cartas" width="70%">
</p>

## O que já tem

| | Estado |
|---|---|
| Jogadores reais de 16 ligas de futebol e da NBA inteira | ✅ |
| Cartas com 90 visuais próprios por raridade | ✅ |
| Fotos com licença livre e crédito do autor | ✅ |
| Suas próprias artes de carta (pasta `minhas-cartas`) | ✅ |
| Abertura de pacotes com efeito por raridade | ✅ |
| Perfis, moedas, 20 pacotes com chances abertas, coleção, repetidas e histórico | ✅ (Fase 5) |
| Draft de futebol, Meu time (Squad Builder), química e partidas simuladas contra a IA | ✅ (Fase 6) |
| Draft do basquete, quinteto da coleção e jogos simulados com box score | ✅ (Fase 7) |
| Fatal (comparação de atributos contra a IA) e Desafios (entregar cartas por pacotes e moedas) | ✅ (Fase 8) |
| Jogar com amigos: salas de Draft e Fatal com código, trocas de cartas ([como conectar](docs/MULTIPLAYER.md)) | ✅ (Fase 9) |
| Progressão: nível por esporte, missões diárias e semanais, conquistas, coleções de time e histórico de partidas | ✅ (Fase 10) |
| Testes de ponta a ponta no navegador, teste de carga das salas e revisão de segurança | ✅ (Fase 11) |
| Aplicativo para Windows: instalador, versão portátil e atalho "Hospedar para amigos" | ✅ (Fase 12) |
| Baralho do Fatal guardado, troca de missão do dia, missões por esporte, contraproposta e expiração de trocas, chat e revanche nas salas | ✅ (Fase 13) |
| Pacote grátis sem limite (Bronze / Básico), venda só de repetidas, placar estilo TV, atualização dentro do app | ✅ (Etapa 3) |
| Só jogadores com a arte que você exportou, tela **Artes** (lista, busca, apagar, histórico e ligar arquivo pendente a um jogador) | ✅ (Etapa 4) |
| **Liga** (franquia com 4 divisões, playoffs, acesso e rebaixamento), **Draft League** e **Draft rápido**, que são a fonte principal de moedas | ✅ (Etapa 4B) |

Detalhes de cada fase: [DEVELOPMENT_STATUS.md](DEVELOPMENT_STATUS.md).

<sub>Fotos das capturas (Wikimedia Commons): Kawhi Leonard, Chensiyuan, CC BY-SA 4.0; Kevin Durant, Keith Allison, CC BY-SA 2.0; Amar'e Stoudemire, Keith Allison, CC BY-SA 2.0; Kobe Bryant, Sgt. Joseph A. Lee, domínio público. Projeto de uso privado, sem fins comerciais; identidade visual e nomes de raridades próprios.</sub>

---

# Para desenvolvedores

Dados de jogadores reais vêm só de fontes com licença aberta: Wikidata (CC0), elencos da Wikipédia em inglês (CC BY-SA 4.0) e fotos do Wikimedia Commons (licença e autor de cada foto). Também é possível importar planilhas próprias com a fonte declarada. Ver [docs/DATA_SOURCES.md](docs/DATA_SOURCES.md).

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

`npm start` sobe o servidor em `http://localhost:7777` (variáveis `PORT`, `HOST` e `KJH_DATA_DIR`). O banco fica em `data/kjh.sqlite`. Na primeira execução o servidor carrega os jogadores do seed offline (`seed/`), sem precisar de internet, e gera as cartas da temporada.

### Aplicativo (Electron)
```bash
npm run app        # abre o jogo numa janela (dados em ~/.config/kjh-fut-baska no Linux, %APPDATA%\Draft Rivals no Windows)
npm run app -- --hospedar
npm run dist:win   # instalador NSIS e versão portátil em dist/ (no GitHub Actions, a cada push na main)
```
O aplicativo (`electron/main.mjs`) sobe o mesmo servidor do `npm start` (`startServer` em `server/index.js`) dentro do processo. Sem `--hospedar`, ele escuta só em `127.0.0.1`. O `Jogar Draft Rivals.bat` instala só as dependências do jogo (`npm install --omit=dev`), sem o Electron.

### Interface
Abra `http://localhost:7777` no navegador. As telas disponíveis são:
- Escolha do esporte.
- **Cartas:** busca e filtros.
- **Galeria de estilos:** 90 modelos (futebol no estilo do gênero FC, basquete no estilo do gênero MyTEAM, desenhos próprios em CSS), com filtros, vitrine ampliada, opções de desenho, comparação e a referência de cada um.
- Detalhe da carta, com a origem do dado e o crédito da foto.
- **Importar / cadastrar:** CSV/JSON e cadastro manual.
- **Revisão:** linhas da importação que precisam de confirmação.

As ações de importação, cadastro e revisão só funcionam no próprio computador que roda o servidor.

### Verificação visual
Requer o Playwright com Chromium (`npm i -D playwright` e `npx playwright install chromium`).
```bash
npm run test:visual
```
O comando captura os 90 modelos da galeria, mede o fps com 200 cartas e testa pela interface a importação, a revisão e o cadastro. As capturas e o `report.json` ficam em `artifacts/visual/`.

### Testes de ponta a ponta e de carga
```bash
npm run test:e2e
```
Abre o jogo no Chromium e joga como uma pessoa faria: cria o perfil, sai e entra com o PIN, pega as moedas do dia, abre pacotes, monta um Draft, joga o Fatal, entrega um desafio, resgata missões, joga um Draft rápido e o Meu time do basquete (com box score do jogo), uma rodada da Liga e da Draft League, abre a tela Artes e, com uma segunda janela, joga uma sala de Fatal e faz uma troca. Falha se algum passo não acontecer ou se aparecer erro no console. As capturas ficam em `artifacts/e2e/`.
```bash
npm run test:load
```
Joga 20 salas de Fatal ao mesmo tempo (40 jogadores, 40 conexões WebSocket) e mostra o tempo de cada jogada e quanto a atualização leva para chegar ao outro jogador. Para testar com mais salas: `node scripts/load-rooms.mjs 60`.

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

### Cartas
Na primeira execução o servidor gera as cartas base com o **modelo KJH** (estimado, não oficial — ver [docs/RATING_MODEL.md](docs/RATING_MODEL.md)). Depois de cada atualização de jogadores, as cartas acompanham: mudança relevante = nova versão, a antiga é preservada.
```bash
npm run import -- cards generate football
```
```bash
npm run import -- cards import minhas_cartas.csv --sport basketball --source-id user_minhas_cartas --source-name "Minhas cartas" --license "digitado por mim" --game-version "NBA 2K27"
```
```bash
npm run import -- cards reviews basketball
```
Opções da importação de cartas:
- `--kind community|user|official`: classe da fonte. `official` só vale com `--evidence-url` de um domínio oficial (ex.: nba.2k.com). Sem isso, a carta fica como "digitada pelo usuário", com o motivo registrado.
- `--preset 2kcn|2kratings_csv`: formatos comunitários conhecidos.
- `--map "Nome=name,OVR=overall"`: planilhas com outros nomes de coluna.
- `--partial`: grava as linhas válidas mesmo se houver erros.

Linhas que não podem ser ligadas com segurança a um jogador (só pelo nome, homônimos) vão para a fila de revisão: `cards review-link <id> <player_id>` ou `cards review-ignore <id>`. Promoções: `promo list football` e `promo apply <id>` (criação pela API).

API pública: `/api/:sport/cards` (filtros `rarity`, `origin`, `kind`, `min`, `max`, `player`, `versions=all`), `/api/cards/:id` (origem, evidência e versões anteriores), `/api/:sport/evolutions`.

As mesmas ações existem na API de administração (`/api/admin/...`), que só aceita conexões do próprio computador.

### Artes de carta da sua pasta (uso local)
**Jeito automático (recomendado):** coloque o `.zip` como você baixou (ex.: `NBA 2K27.zip`) ou a pasta das imagens em `minhas-cartas/basquete/` (ou `minhas-cartas/futebol/`) e rode `npm start`. O servidor importa sozinho, **uma vez só**, e as cartas ficam guardadas em `data/card-art/`. Não precisa de comando. Detalhes em [minhas-cartas/LEIA-ME.md](minhas-cartas/LEIA-ME.md).

Se você tem imagens de cartas salvas no seu computador (por exemplo, uma pasta com cartas do NBA 2K27), o app pode mostrá-las no lugar do desenho gerado. O comando abaixo faz o mesmo à mão e aceita pasta ou `.zip`. As imagens são **copiadas só para a pasta de dados** (`data/card-art/`, fora do git), **não vão para o repositório** e ficam marcadas como "Arte importada · uso local", com a origem que você informar. Elas **não mudam a carta**: overall, atributos e raridade continuam os do KJH.

Teste primeiro (não copia nada, só mostra o que liga com quem):
```bash
npm run import -- card-art basketball "C:\Users\SEU_USUARIO\Downloads\2kdb-cartas\NBA 2K27" --source "2KDB (salvo por mim)" --edition "NBA 2K27" --dry-run
```
Depois importe de verdade (mesmo comando sem `--dry-run`), com o servidor **fechado** (o servidor guarda o banco em memória).

- **Ligação pelo nome do arquivo** (e das subpastas): `LeBron James 99.png`, `stephen_curry_98_dark_matter.png`. Um número de 40 a 99 no nome é lido como o overall da imagem: se o jogador tiver mais de uma arte, aparece a de overall igual ao da carta; se não houver, a mais recente.
- **Nada é chutado:** um arquivo sem nome de jogador conhecido, ou com dois jogadores possíveis, fica no relatório (`data/card-art-report-basketball.json`). Para ligar esses arquivos, crie um CSV `arquivo;jogador` (jogador = id ou nome completo) e rode de novo com `--map mapa.csv`.
- Reimportar a mesma pasta não duplica nada (cada imagem é identificada pelo conteúdo).
- Liga e desliga no topo da tela: **Artes (N)**.
- Se a pasta tiver um `cartas.csv` (`id;nome;overall;carta;arquivo`), o nome, o overall e o nome da carta vêm dele.
- Grafias diferentes da mesma pessoa (ex.: "Herbert Jones" × "Herb Jones") ficam em `server/catalog/card-art-aliases.json`, conferidas à mão. Na aba Raridades e na Comparar visual continua o desenho gerado.
- Para desfazer: `npm run import -- card-art-remove basketball`, ou `--id N` para remover uma só.

## Créditos dos dados
- Jogadores, clubes, ligas e nações: [Wikidata](https://www.wikidata.org) (CC0).
- Elencos atuais: Wikipédia em inglês (CC BY-SA 4.0). A página de origem fica gravada em cada jogador.
- Fotos: Wikimedia Commons. Autor e licença de cada arquivo aparecem no detalhe do jogador e em `/api/images/:id`.

## Documentação
- [Arquitetura e modelo de dados](docs/ARCHITECTURE.md)
- [Roadmap, critérios de conclusão e riscos](docs/ROADMAP.md)
- [Fontes de dados e licenças](docs/DATA_SOURCES.md)
- [Modelo de rating KJH](docs/RATING_MODEL.md)
- [Abertura de pacotes — análise e especificação](docs/PACK_OPENING_SPEC.md)
- [Status de desenvolvimento](DEVELOPMENT_STATUS.md)
