# Draft Rivals — marca aprovada (17/12/2026)

Escolhas do usuário na entrega 1 do rebranding:
- **Logo:** proposta **B · Wordmark** (troca pedida em 17/12/2026; antes era a C). O par D R é cortado por uma diagonal, como a escolha de draft que separa dois lados. O nome vai com "DRAFT" em Barlow Condensed 900 e "RIVALS" no tom secundário (`--muted`), sem contorno nem transparência.
- **Moeda:** nome **Rivals Credits (RC)**. Símbolo: **losango de pick**. É a proposta 5 das ideias novas, escolhida em 18/12/2026: o losango do "pick" do draft, com o R do logo B vazado e a diagonal da marca. Substituiu o RC 1, o R com duas barras.

## Arquivos
| Arquivo | Uso |
|---|---|
| `../propostas/b-simbolo.svg`, `b-horizontal.svg`, `b-empilhado.svg`, `b-nome.svg`, `b-icone-app.svg` | Logo B em todas as versões (uma cor, `currentColor`). O nome já está em contorno, então não depende da fonte instalada (`scripts/logo-contorno.py`) |
| `simbolo-cores.svg`, `simbolo-mono.svg` | Logo C anterior (guardado como registro) |
| `rc.svg` | Símbolo da moeda (losango de pick), uma cor (`currentColor`): segue a cor do número ao lado. As outras propostas ficam em `../propostas/rc2-*.svg` |
| `../../build/icon.svg` / `icon.png` | Ícone do aplicativo (512 px) |

## Regras de uso
- O símbolo D R é de uma cor só (a cor do texto); o corte diagonal nunca muda de ângulo nem some.
- O nome por extenso é **DRAFT RIVALS** em Barlow Condensed 900, espaçamento 0,02 em, com "RIVALS" no tom secundário.
- Área livre em volta do símbolo: 1/4 da largura dele. Tamanho mínimo: 16 px (a costura continua visível).
- **RC** sempre na cor do texto do valor, sem dourado e sem brilho. Nos preços: símbolo + número (ex.: R 1.200, com o símbolo no lugar do R).
- Paleta: fica a atual do jogo (decisão de 18/12/2026). Cores de modalidade: `--pitch` (futebol) e `--court` (basquete), em `public/css/tokens.css`.

## Onde já está aplicado
- Logo B: topo do jogo, aba do navegador (favicon), ícone do aplicativo e selo das embalagens.
- Losango de pick em todos os preços, prêmios e na carteira do topo. No CSS é a máscara `.coin` em `public/css/packs.css`; na carteira, o `coinSvg` em `public/js/app.js`.
- As carteiras ainda são duas, uma por esporte: a unificação espera a decisão sobre preços (ENTREGA_1 §6).
