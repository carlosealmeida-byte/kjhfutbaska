# Dynamic Duos (basquete)

Inspirados nos Dynamic Duos do NBA 2K MyTEAM, mas **criados pelo Draft Rivals**: não são as duplas oficiais das cartas 2K. Quando o jogo tiver a dupla oficial de uma carta (vinda do `cartas.csv`), ela entra marcada como oficial. Hoje todas aparecem como "Dupla Draft Rivals".

## Regra
- A dupla vale **enquanto os dois jogadores estão em quadra ao mesmo tempo**, sejam titulares ou do rodízio. Ela é conferida a cada posse.
- **Efeito:** +`boost` (hoje **4**) nas 3 notas do papel da dupla, com limite de 99. O **overall não muda** e a carta não é alterada: o bônus existe só durante a simulação.
- **Limites:**
  - cada jogador em no máximo **1** dupla ativa (vale a primeira da lista);
  - no máximo **2** duplas ativas por time (`max_active`).
- **Sem química disfarçada:** jogadores de franquias, épocas ou coleções diferentes não perdem nada. Só a dupla ganha.

## Duplas atuais (`server/catalog/squad.json` → `basketball.duos.list`)
| Dupla | Notas que sobem |
|---|---|
| Kobe Bryant e Shaquille O'Neal | garrafão, meia distância, defesa interior |
| Michael Jordan e Scottie Pippen | defesa de perímetro, meia distância, roubo |
| Stephen Curry e Klay Thompson | arremesso de 3, meia distância, lance livre |
| John Stockton e Karl Malone | passe, garrafão, meia distância |
| LeBron James e Dwyane Wade | garrafão, passe, defesa de perímetro |
| Kevin Durant e Russell Westbrook | meia distância, garrafão, drible |
| Tim Duncan e Tony Parker | garrafão, defesa interior, passe |
| Magic Johnson e Kareem Abdul-Jabbar | passe, garrafão, rebote defensivo |

A ligação é pelo nome do jogador na carta, sem diferenciar acentos ou maiúsculas. Para acrescentar uma dupla, basta uma linha nova na lista.

## Balanceamento medido (2.000 jogos, times iguais de 85, mando alternado)
| Bônus | Sem dupla | 1 dupla | 2 duplas |
|---|---|---|---|
| +3 | 49,6% | 50,2% | 54,3% |
| **+4 (escolhido)** | 49,6% | **51,2%** | **55,4%** |
| +5 | 49,6% | 51,6% | 56,7% |

A meta da proposta era +3 a +6 pontos percentuais para um time com duplas. Com +4, o time com 2 duplas ganha +5,8 pontos: ajuda, mas não decide sozinho. Um teste automático confere que o ganho fica entre 50% e 62%.

## Onde aparece
- **Meu time e Draft do basquete:** "Kobe Bryant e Shaquille O'Neal jogam juntos: +4 em garrafão, meia distância, defesa interior". Passando o mouse, aparece o aviso de que é dupla do Draft Rivals.
- **Resultado da partida:** `duos.home`/`duos.away` listam as duplas que jogaram juntas, com `players[].values` = `{nota: [original, com bônus]}`. A tela final mostra o selo "Dupla" no placar e o quadro "Duplas em quadra".

## Ainda não feito
- Bônus complementares (Theme, Era, Franchise) e badges: ficam para depois, com o mesmo teto.
- ~~Mostrar atributo original e modificado lado a lado~~: feito no fim da partida (quadro "Duplas em quadra" e selo "Dupla" no placar).
