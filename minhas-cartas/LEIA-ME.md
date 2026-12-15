# minhas-cartas

Coloque aqui as imagens de cartas que você tem no seu computador. O jogo carrega tudo sozinho quando o servidor inicia (`npm start`). Não precisa rodar nenhum comando.

- `minhas-cartas/basquete/`: o `.zip` como você baixou (ex.: `NBA 2K27.zip`) ou uma pasta com as imagens.
- `minhas-cartas/futebol/`: o mesmo, para o futebol.

Usando a extensão do Draft Rivals (`ferramentas/extensao-cartas`), não precisa usar esta pasta: o jogo lê sozinho
`Downloads/2kdb-cartas/<jogo>` (`NBA 2K27` → basquete, `FC 27` → futebol), ao abrir e a cada 2 minutos.

## Como funciona
- Cada `.zip` ou pasta é importado **uma vez**. As imagens ficam guardadas em `data/card-art/`. Se você trocar o `.zip` por um maior, só as imagens novas entram.
- A ligação com o jogador é pelo nome do arquivo (`A'ja Wilson - 95 - 2761632.webp`). Se tiver um `cartas.csv` com as colunas `nome;overall;carta;arquivo`, ele também é usado.
- Imagem de um jogador que não existe no jogo fica de fora. Nada é inventado: o relatório fica em `data/card-art/relatorio-*.json`.
- A carta continua com o overall e os atributos do Draft Rivals; a imagem é só a aparência. Liga e desliga no topo da tela: **Artes importadas**.

**Esta pasta não vai para o GitHub** (está no `.gitignore`): as imagens são de terceiros e o uso é só local.
