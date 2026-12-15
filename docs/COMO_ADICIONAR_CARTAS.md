# Como adicionar cartas ao jogo

Há dois tipos de coisa que dá para adicionar:

1. **A arte da carta** (a imagem pronta, baixada com uma extensão do navegador). Ela muda só a aparência de uma carta que já existe no jogo.
2. **Os dados da carta** (overall, posição, atributos, série). Eles criam cartas novas ou versões novas.

O uso das imagens é só no seu computador. A pasta `minhas-cartas/` não vai para o GitHub, porque as imagens são de terceiros.

---

## 1. Arte das cartas com uma extensão de baixar imagens

Use uma extensão que baixe todas as imagens de uma página e salve em `.zip` ou numa pasta. Por exemplo, "Image Downloader" ou "Download All Images", no Chrome ou no Edge.

### Passo a passo
1. Abra no navegador a página com as cartas e role até o fim, para todas as imagens carregarem.
2. Na extensão:
   - filtre pelo tamanho, para pegar só as cartas (ex.: largura maior que 200 px; ícones e logos ficam de fora);
   - marque, se houver, a opção de usar o **texto alternativo/título como nome do arquivo**;
   - baixe tudo como `.zip`, ou numa pasta.
3. Confira os nomes dos arquivos. É pelo nome que o jogo liga a imagem ao jogador:
   - ✅ `LeBron James - 97 - 123456.webp` (nome, overall, qualquer número)
   - ✅ `LeBron James - 97.png`
   - ❌ `img_00231.webp` (sem nome não dá para ligar; veja "Arquivos sem nome" abaixo)
4. Coloque o `.zip` (do jeito que baixou) ou a pasta em:
   - `minhas-cartas/basquete/` para o basquete;
   - `minhas-cartas/futebol/` para o futebol.
5. Abra o jogo de novo: o `Jogar Draft Rivals.bat`, o aplicativo, ou `npm start`. A importação acontece sozinha na abertura.
6. No jogo, abra **Mais → Usar minhas artes**. As cartas ligadas passam a usar a imagem.

### Arquivos sem nome (ou com nome estranho)
Crie um `cartas.csv` dentro da pasta ou do `.zip`, separado por ponto e vírgula:

```
nome;overall;carta;arquivo
LeBron James;97;Season 2 / Fright;img_00231.webp
Stephen Curry;96;;img_00232.webp
```

### O que acontece por trás
- Cada `.zip` ou pasta entra **uma vez**. Se você trocar o arquivo por um maior, só as imagens novas entram.
- As imagens ficam guardadas em `data/card-art/`.
- Imagem de jogador que não existe no jogo, homônimo duvidoso ou arquivo sem nome **fica de fora**: nada é ligado no chute. A lista do que entrou e do que ficou de fora está em `data/card-art/relatorio-*.json`.
- A carta continua com o overall e os atributos do jogo. A imagem é só aparência.

---

## 2. Dados das cartas (planilha CSV/JSON ou uma a uma)

Fica em **Mais → Importar / cadastrar**.

### Planilha
1. Monte um CSV com pelo menos o nome do jogador e o overall. Posição, time, série, atributos e badges são opcionais.
2. Em "Formato", escolha:
   - **Genérico**, para a sua planilha;
   - **2kcn (JSON)** ou **2kratings / Kaggle (CSV)**, se o arquivo veio dessas bases.
3. Se as colunas tiverem outros nomes, preencha o "Mapa de colunas". Exemplo: `Nome Completo=name,OVR=overall`.
4. Preencha a fonte:
   - **Id da fonte:** começa com `user_`, por exemplo `user_minhas_cartas`;
   - **Nome da fonte:** por exemplo "Minhas cartas";
   - **Licença / permissão:** por exemplo "digitado por mim".
5. Escolha a **Classe**:
   - "Digitado por mim";
   - "Base comunitária";
   - "Oficial", que **só vale com o link de uma página oficial** (nba.2k.com, ea.com…). Sem o link, a carta fica como "digitada pelo usuário".
6. Clique em **Importar**. O resultado mostra o que foi criado, as novas versões e o que ficou sem mudança.
7. Linhas que não dá para ligar com segurança a um jogador (só o nome, homônimo, jogador não encontrado) vão para **Mais → Revisão**. Lá você liga ou ignora cada uma.

Importar o mesmo arquivo de novo não duplica nada. Um overall diferente cria uma **nova versão** da carta, e a antiga continua na coleção de quem já tem.

### Uma carta só
Na mesma tela, em "Cadastro manual":
1. escolha o jogador;
2. preencha o overall, a posição, a raridade (ou "pelo overall") e a série;
3. salve.

---

## Problemas comuns
- **Não apareceu nada:**
  - confira se ligou **Mais → Usar minhas artes**;
  - confira se o arquivo está em `minhas-cartas/basquete` ou `minhas-cartas/futebol`;
  - feche e abra o jogo de novo.
- **Algumas cartas ficaram de fora:** abra o `relatorio-*.json` mais novo em `data/card-art/`. Ele diz o motivo de cada uma. Normalmente o jeito é renomear o arquivo ou usar o `cartas.csv`.
- **Jogador não existe no jogo:** primeiro ele precisa entrar na base (atualização de jogadores). Imagem sozinha não cria jogador.
