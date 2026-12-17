# Como adicionar cartas ao jogo

Há dois tipos de coisa que dá para adicionar:

1. **A arte da carta** (a imagem pronta, baixada com uma extensão do navegador). Ela muda só a aparência de uma carta que já existe no jogo.
2. **Os dados da carta** (overall, posição, atributos, série). Eles criam cartas novas ou versões novas.

O uso das imagens é só no seu computador. A pasta `minhas-cartas/` não vai para o GitHub, porque as imagens são de terceiros.

---

## 1. Arte das cartas com a extensão "Baixar Cartas" (do próprio KJH)

A extensão fica em [`ferramentas/extensao-cartas`](../ferramentas/extensao-cartas/LEIA-ME.md) e funciona no
**2kdb.net** (NBA 2K), no **futbin.com** (FC) e no **fut.gg** (FC).

### Passo a passo
1. Instale a extensão (veja o LEIA-ME dela).
2. Deixe aberta uma lista de jogadores, por exemplo `2kdb.net/players/27`, `futbin.com/27/players` ou `fut.gg/pt-br/jogadores/`.
   Com o **Modo automático** ligado, ela baixa tudo sozinha em segundo plano, sem repetir.
3. As cartas vão para `Downloads/2kdb-cartas/<jogo>/` (ex.: `NBA 2K27`, `FC 27`), já com o nome certo
   (`Nome - Overall - número`) e um `cartas.csv`.
4. O jogo lê essa pasta sozinho, ao abrir e a cada 2 minutos com o jogo aberto. Não precisa mover nada:
   - `NBA 2K..` entra no basquete;
   - `FC ..` entra no futebol.
5. No jogo, abra **Mais → Usar minhas artes**. As cartas ligadas passam a usar a imagem.

No aplicativo de Windows: **Jogo → Abrir pasta das cartas baixadas (extensão)**.
Outra pasta: defina `KJH_DOWNLOADS_CARDS_DIR`. Vazio desliga.

### Outra extensão ou outro site
Também dá para usar qualquer extensão de baixar imagens. Coloque o `.zip` (do jeito que baixou) ou a pasta em:
- `minhas-cartas/basquete/` para o basquete;
- `minhas-cartas/futebol/` para o futebol.

É pelo nome do arquivo que o jogo liga a imagem ao jogador:
- ✅ `LeBron James - 97 - 123456.webp` (nome, overall, qualquer número)
- ✅ `LeBron James - 97.png`
- ❌ `img_00231.webp` (sem nome não dá para ligar; veja "Arquivos sem nome" abaixo)

### Arquivos sem nome (ou com nome estranho)
Crie um `cartas.csv` dentro da pasta ou do `.zip`, separado por ponto e vírgula:

```
nome;overall;carta;arquivo
LeBron James;97;Season 2 / Fright;img_00231.webp
Stephen Curry;96;;img_00232.webp
```

### O que acontece por trás
- Cada `.zip` ou pasta entra **uma vez**. Se entrarem arquivos novos (ou você trocar o `.zip` por um maior), só as imagens novas entram.
- Imagem igual a outra que já está no jogo é pulada, mesmo com outro nome.
- Linhas do `cartas.csv` marcadas como `repetida` são ignoradas.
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
  - confira se o arquivo está em `Downloads/2kdb-cartas/<jogo>`, `minhas-cartas/basquete` ou `minhas-cartas/futebol`;
  - feche e abra o jogo de novo.
- **Algumas cartas ficaram de fora:** abra o `relatorio-*.json` mais novo em `data/card-art/`. Ele diz o motivo de cada uma. Normalmente o jeito é renomear o arquivo ou usar o `cartas.csv`.
- **Jogador não existe no jogo:** primeiro ele precisa entrar na base (atualização de jogadores). Imagem sozinha não cria jogador.

## Posições dos jogadores vindas das cartas

Quando o jogo abre (e depois a cada 2 minutos), ele lê os `cartas.json` das pastas de
download (`NBA 2K27`, `NBA 2K26`, `FC 27`…) e atualiza a posição de cada jogador do jogo:

- Vale o jogo mais novo que tiver carta do jogador (2K27 ganha do 2K26).
- A posição principal é a que mais aparece nas cartas dele; no empate, a da carta de menor overall (a carta "normal").
- As outras posições entram em seguida, das mais frequentes para as menos.
- Basquete usa PG/SG/SF/PF/C. No futebol, as posições do fut.gg viram as do jogo (MCE → MC, ADD → LD, ZAE → ZAG…).
- O fut.gg mostra muitos jogadores só pelo sobrenome ("Mbappé"). Nesses casos o jogo liga pela data de nascimento da carta + o nome, só se exatamente um jogador bater nos dois. Desde a v5.12 a extensão também guarda o nome completo da carta.
- Carta repetida, nome que não bate com nenhum jogador e nome que bate com mais de um ficam de fora: nada é chutado.
- A atualização dos elencos (Wikipedia) não desfaz isso: a posição das cartas é reaplicada sempre que as cartas base são geradas.
- Se alguma posição mudou, as cartas base daquele esporte são refeitas sozinhas. Se nada mudou nos arquivos, nada é refeito.
