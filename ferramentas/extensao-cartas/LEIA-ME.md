# Extensão "Baixar Cartas" (Chrome / Edge)

Baixa as cartas do **2kdb.net** (NBA 2K), do **futbin.com** (FC) e do **fut.gg** (FC) para `Downloads/2kdb-cartas/<jogo>/`.
O KJH lê essa pasta sozinho: ao abrir e, com o jogo aberto, a cada 2 minutos. Não precisa mover nada.

- Nome de cada arquivo: `Nome - Overall - número.webp` (ex.: `Bam Adebayo - 87 - 2761446.webp`).
- Uma subpasta por jogo (`NBA 2K27`, `NBA 2K26`, `FC 27`…) e um `cartas.csv` em cada uma, com nome, overall, carta e arquivo.
- Não baixa repetido: pula o jogador que já baixou e também a imagem igual a outra (compara o conteúdo).
- 2kdb: a carta já é uma imagem pronta. fut.gg: também, e o nome, o overall e o tipo vêm da própria
  lista (ex.: `Raphinha - 90 - Ultimate Scream - 100896715.webp`), então é o mais rápido. futbin: a carta é montada na tela, então a extensão salva um print recortado dela (PNG).

## Instalar
1. Abra `chrome://extensions` (no Edge: `edge://extensions`).
2. Ative o **Modo do desenvolvedor**.
3. Clique em **Carregar sem compactação** e escolha esta pasta (`ferramentas/extensao-cartas`).
4. Fixe o ícone na barra (ícone de quebra-cabeça → alfinete).
5. Em Configurações → Downloads, desligue **"Perguntar onde salvar cada arquivo"**.

Para atualizar: substitua a pasta e clique em **Recarregar** no cartão da extensão.

## Modo automático (ligado por padrão)
É só deixar aberta uma lista de jogadores:
- `https://2kdb.net/players/27` (ou 26, 25…);
- `https://www.futbin.com/27/players` (pode usar os filtros do site antes).
- `https://www.fut.gg/pt-br/jogadores/` (jogo atual) ou `https://www.fut.gg/pt-br/26/jogadores/` (anteriores).
  O fut.gg mostra no máximo 10.000 cartas por lista (334 páginas); para pegar mais, use os filtros do site
  (ex.: por versão da carta) e deixe cada lista filtrada aberta.

A extensão percebe a lista e baixa tudo sozinha, página por página, numa janela à parte, sem mexer na sua aba:
- no 2kdb, a janela fica minimizada;
- no futbin, a janela fica visível, porque o print da carta só sai de uma janela que aparece. Não minimize.

Depois ela confere de novo a cada 12 horas, enquanto a lista continuar aberta, e baixa só as cartas novas.
O número no ícone mostra quantas cartas já foram. Para desligar, desmarque **Modo automático**.

No futbin, o Chrome pede uma vez a permissão de **"ler e alterar dados em todos os sites"**. É a única forma de uma
extensão tirar print de uma aba.

## Manual
- **Baixar esta lista inteira:** a lista aberta agora, todas as páginas.
- **Baixar os jogos marcados:** escolha o site e os jogos (2K20…2K27, FC 22…FC 27).
- **Começar na página / Máximo de páginas:** para baixar só um pedaço.
- **Ver erros:** o que deu errado, com o endereço e o que a página mostrava.

A pasta `2kdb-cartas` tem que ficar dentro de Downloads, porque o Chrome só deixa extensões salvarem ali.
Se mudar o nome dela na extensão, avise o jogo com a variável `KJH_DOWNLOADS_CARDS_DIR`.

As imagens são de terceiros: uso só no seu computador. Elas ficam fora do repositório.

## Só os dados, com stats

No popup, em **"O que baixar"**:

- **Imagens das cartas**: desmarque para baixar só os dados (bem mais rápido, nada de imagem).
- **Stats de cada jogador**: lê a página de cada carta e guarda posição, atributos etc.
  - fut.gg: posição, outras posições, pé, dribles, perna ruim, altura, peso, clube, liga, nação, os 6 stats da
    carta (RIT, FIN, PAS, DRI, DEF, FIS; goleiro: ELA, MAN, CHU, REF, VEL, POS) e os 35 atributos.
  - 2kdb: os atributos do NBA 2K (Close Shot, Three-Point Shot, Speed, Block...) e, quando a página mostra,
    posição e altura.
  - futbin: stats ainda não.

Tudo vai para **cartas.csv** (abre no Excel) e **cartas.json** (para o jogo), na pasta de cada jogo.
No 2kdb, a primeira carta de cada busca também gera **stats-exemplo.txt** (o que a página mostrou e o que
foi salvo), para conferir se os números estão nos atributos certos.

Cartas que já têm stats não são lidas de novo (as do NBA lidas antes da versão 5.9 são lidas de novo sozinhas,
porque vinham com números trocados entre atributos); para ler tudo de novo, use "Esquecer o que já foi baixado".

