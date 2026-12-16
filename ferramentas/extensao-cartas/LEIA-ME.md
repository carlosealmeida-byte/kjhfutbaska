# Extensão "Baixar Cartas" (Chrome / Edge)

Baixa as cartas do **2kdb.net** (NBA 2K) e do **futbin.com** (FC) para `Downloads/2kdb-cartas/<jogo>/`.
O Draft Rivals lê essa pasta sozinho: ao abrir e, com o jogo aberto, a cada 2 minutos. Não precisa mover nada.

- Nome de cada arquivo: `Nome - Overall - número.webp` (ex.: `Bam Adebayo - 87 - 2761446.webp`).
- Uma subpasta por jogo (`NBA 2K27`, `NBA 2K26`, `FC 27`…) e um `cartas.csv` em cada uma, com nome, overall, carta e arquivo.
- Não baixa repetido: pula o jogador que já baixou e também a imagem igual a outra (compara o conteúdo).
- 2kdb: a carta já é uma imagem pronta. futbin: a carta é montada na tela, então a extensão salva um print recortado dela (PNG).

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

A extensão percebe a lista e baixa tudo sozinha, página por página, numa janela à parte, sem mexer na sua aba:
- no 2kdb, a janela fica minimizada;
- no futbin, a janela fica visível, porque o print da carta só sai de uma janela que aparece. Não minimize.

Depois ela confere de novo a cada 12 horas, enquanto a lista continuar aberta, e baixa só as cartas novas.
O número no ícone mostra quantas cartas já foram. Para desligar, desmarque **Modo automático**.

No futbin, o Chrome pede uma vez a permissão de **"ler e alterar dados em todos os sites"**. É a única forma de uma
extensão tirar print de uma aba.

**Posição da carta (versão 5.2):** a extensão lê a posição que a lista mostra para cada carta (ex.: `SF/PF`,
`CAM`) e grava na coluna `posicao` do `cartas.csv`. No jogo, essa posição vale no lugar da do banco: no draft,
um jogador com carta de SF/PF não aparece como opção de armador. Para as cartas que você já baixou, passe a lista
de novo com a extensão (as imagens repetidas não são baixadas outra vez, só o `cartas.csv` é atualizado).

**Anúncio na frente da carta (versão 5.1):** antes do print, a extensão confere se tem algo na frente da carta
(anúncio flutuante, cabeçalho, aviso). Se tiver, ela muda a posição da carta na tela e espera alguns segundos.
Se continuar coberta, **não salva** e põe o jogador em **Ver erros**. Ele é tentado de novo na próxima vez.
A extensão não esconde nem bloqueia nada da página. Se uma imagem errada já foi salva antes, apague o arquivo na
pasta `Downloads/2kdb-cartas/FC …` e, no jogo, em **Perfil → Artes**, clique em **Apagar** na arte.

## Manual
- **Baixar esta lista inteira:** a lista aberta agora, todas as páginas.
- **Baixar os jogos marcados:** escolha o site e os jogos (2K20…2K27, FC 22…FC 27).
- **Começar na página / Máximo de páginas:** para baixar só um pedaço.
- **Ver erros:** o que deu errado, com o endereço e o que a página mostrava.

A pasta `2kdb-cartas` tem que ficar dentro de Downloads, porque o Chrome só deixa extensões salvarem ali.
Se mudar o nome dela na extensão, avise o jogo com a variável `KJH_DOWNLOADS_CARDS_DIR`.

As imagens são de terceiros: uso só no seu computador. Elas ficam fora do repositório.
