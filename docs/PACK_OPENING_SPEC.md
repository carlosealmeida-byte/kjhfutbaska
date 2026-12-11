# Abertura de pacotes — análise do vídeo de referência e especificação

Status: **na fila** (implementação nas Fases 4 e 5; ver [ROADMAP.md](ROADMAP.md)).

Fonte: gravação de tela de outro jogo de cartas, enviada pelo usuário em 10/12/2026 (147 s, 384×848, 60 fps, retrato). O vídeo serviu **só** para entender sequência, ritmo e efeitos. Nenhum quadro, arte, logo ou som dele entra no projeto, e o arquivo não é versionado.

Método: extração de quadros a 1 fps (visão geral) e a 5 fps nos trechos de abertura (126–131 s e 138,5–147 s), com medição dos tempos quadro a quadro.

## 1. O que o vídeo mostra (linha do tempo)

| Trecho | Conteúdo | Uso no projeto |
|---|---|---|
| 0–8 s | Recompensa diária e menu principal | Fase 10 |
| 9–70 s | Draft: formação → capitão → escolha por posição → time montado | Fase 6 (observações na seção 6) |
| 71–118 s | Resumo do draft, liga, partida simulada, vitória e recompensas | Fases 6 e 10 |
| 120–125 s | Loja: lista de pacotes com descrição, preço e "Open" | Fase 5 |
| **126–131 s** | **Pacote de escolha ("pick")**: revela 4 cartas e o jogador fica com 1 | Fase 5 |
| 131–139 s | Loja (abas "pacotes de hoje" / "meus pacotes") | Fase 5 |
| **139,9–146,5 s** | **Abertura de pacote múltiplo (3 especiais + ouros)**: pacote → abrir → revelação da melhor carta → grade com todas → salvar | Fases 4 e 5 |

## 2. Abertura do pacote múltiplo — sequência medida

| t (s) | Duração | Etapa | O que acontece |
|---|---|---|---|
| 139,9 | ~0,3 | Transição da loja | Toque em "Open". A loja desliza e a tela de abertura entra. |
| 140,3–141,5 | ~1,2 (espera o toque) | **1. Apresentação** | Pacote grande e centralizado (cerca de 60% da altura), parado, levemente inclinado em perspectiva. Fundo escuro com textura de fibra/carbono. Botão "OPEN" discreto embaixo. |
| 141,5–141,9 | ~0,4 | Antecipação | **Faixas de luz na cor da melhor raridade** (laranja/dourado) começam a vazar pelas bordas do pacote e pelo fundo. É a primeira pista da raridade, antes da ruptura. |
| 141,9–142,3 | ~0,4 | **2. Ruptura** | O pacote se divide em faixas horizontais que deslizam para cima e para baixo em direções opostas, revelando a carta atrás. |
| 142,3–142,9 | ~0,6 | **3a. Raridade** | A carta aparece **só com o design da raridade** (moldura e fundo com chamas laranja), sem jogador, nome ou números. Selo "NEW" no canto. |
| 142,9–143,8 | ~0,9 | **3b. Pistas** | Surgem embaixo a **bandeira da nação**, o **logo da liga** e o **escudo do clube** (estilo "walkout": raridade → nação/liga/clube → jogador). O botão vira "SKIP". |
| 143,8 | flash ~0,1 | **4. Revelação do jogador** | A foto recortada do jogador, o overall, a posição, o nome e os 6 atributos entram de uma vez com um brilho rápido. O botão vira "SHOW". |
| 143,8–144,6 | espera o toque | Contemplação | Carta completa e parada, com fundo levemente animado. |
| 144,6–144,9 | ~0,3 | Saída | A carta perde opacidade e encolhe. |
| 145,0–145,6 | ~0,6 | **5. Resultado** | Grade de 3 colunas. As cartas entram deslizando da esquerda/borda, linha por linha (escalonado de ~0,05–0,1 s por carta). Ordem: especiais na 1ª linha, depois por overall decrescente. Todas com "NEW". |
| 145,6 | — | Final | Botão "SAVE" (salvar na coleção). |

Total do toque em "Open" até a grade: **cerca de 5,5 s** sem pular. Só a melhor carta tem revelação individual; as outras aparecem direto na grade.

## 3. Pacote de escolha ("pick") — sequência medida

| t (s) | Etapa |
|---|---|
| 126,3 | Toque em "Open". Tela escura com faixas diagonais de luz em movimento (~0,8 s sem carta): suspense. |
| 127,3 | 1ª carta grande à esquerda e coluna de miniaturas à direita (4 opções). A cor das faixas do fundo muda para a da raridade da carta em destaque. |
| 127,3–129,1 | As 4 cartas são apresentadas em sequência (~0,5–0,6 s cada) e trocam com fade/zoom. A miniatura correspondente acende. |
| 129,1–130,7 | O usuário toca nas miniaturas para comparar. A selecionada ganha moldura verde e aparece o botão "CHOOSE PLAYER". |
| 130,7 | Confirmação → volta para a loja. Só a carta escolhida é adicionada. |

## 4. Composição da carta observada

- Formato de escudo com cantos chanfrados. Overall grande e posição no canto superior esquerdo.
- **Foto recortada (sem fundo)** do jogador, do peito para cima, ocupando o centro e passando por cima da moldura em algumas raridades.
- Nome numa faixa abaixo da foto. Linha com 6 atributos (rótulo + valor). Na base: bandeira, liga e clube.
- O fundo da carta é a identidade da raridade (chamas, ondas, gradientes, padrões). A foto recebe luz e sombra coerentes com esse fundo.
- Selo "NEW" verde no canto superior direito para cartas nunca obtidas.

## 5. Especificação do sistema (implementação original)

### 5.1 Separação de responsabilidades
1. **Servidor (lógica):** `POST /api/:sport/packs/:id/open` sorteia no servidor, com seed registrada, debita moedas, adiciona as cartas à coleção e grava o histórico, **tudo numa transação**, antes de qualquer animação. A resposta traz as cartas ordenadas, a marcação de "nova" e o plano de revelação (qual carta tem walkout). A animação **não decide nem influencia** o sorteio.
2. **Cliente (apresentação):** `PackOpeningDirector`, uma máquina de estados com as etapas `present → anticipate → burst → rarity → clues → reveal → next → summary`. Cada etapa é um componente independente que recebe a carta e o perfil de efeitos.
3. **Perfis de efeito (configuração):** `public/config/reveal-profiles.json`, um perfil por raridade/tier, herdável (`extends`). *Criado na Fase 4 com os 58 perfis. Entrada, partículas, fundo e brilho já são usados na galeria; revelação, som, tempos e walkout entram na abertura (Fase 5). Na expansão da galeria, os perfis passaram a 96 e ganharam `template` (fut, fut-arc, kjh-octo, myteam, myteam-plate, kjh-diag), `deco`, `series` e `finish`: a abertura deve montar a carta com `renderCard(card, perfil)`, que já aplica o template do perfil.*

### 5.2 Perfil de efeito por raridade (campos)
`primaryColor`, `secondaryColor`, `lighting` (tipo, intensidade, direção), `particles` (forma, quantidade, velocidade, gravidade, cor), `glow` (raio, pulso), `background` (padrão animado: carbono, chamas, galáxia, pixel, lava, pérola, rachaduras douradas…), `enterAnimation`, `revealAnimation`, `sfx` (sons próprios gerados por WebAudio ou arquivos originais), `intensity` (1–5), `durations` (antecipação, ruptura, raridade, pistas, revelação), `walkout` (sim/não/regra por overall).

Exemplos de identidade (todos originais):
- **Bronze/Prata/Ouro:** sem walkout. Brilho metálico curto. Partículas mínimas.
- **Herói:** traços de quadrinho, explosão de "impacto". **Ídolo / Hall da Fama:** mármore, luz celestial vinda de cima, poeira dourada lenta.
- **Seleção da Rodada:** fundo carbono escuro com cortes dourados. **Seleção do Ano:** cósmico azul-noite com estrelas. **Seleção da Temporada:** azul/dourado com confete.
- **Diamante Rosa:** facetas rosadas com reflexos que giram. **Nebulosa:** galáxia em movimento, poeira estelar. **Antimatéria:** vazio escuro com distorção e faíscas roxas. **Invicto:** prisma com arco-íris refratado. **GOAT:** realeza, coroa de luz, chuva dourada e a maior intensidade de todas.
- Os outros tiers e raridades do catálogo ganham perfis próprios, e as raridades criadas pelo usuário herdam de um perfil base.

### 5.3 Integração da foto
- Camadas: fundo da raridade → luz traseira → **foto** (máscara com degradê inferior e lateral, ajuste de cor/duotone conforme a raridade, sombra projetada) → moldura → textos/ícones → brilho especular que segue o mouse.
- As fotos do Commons **vêm com fundo**. Opções, em ordem:
  1. Máscara + duotone + vinheta (padrão, sem dependências).
  2. Remoção de fundo offline na importação (modelo de segmentação local). Fica a avaliar na Fase 4: tamanho do modelo, licença e qualidade.
- Sem foto licenciada: silhueta estilizada da raridade, nunca a foto de outra pessoa.
- O crédito da foto (autor/licença) aparece no detalhe da carta.

### 5.4 Futebol × basquete
Mesmo diretor de animação e mesmos perfis. Muda só a **composição da carta**: futebol em escudo (6 atributos, nação/liga/clube) e basquete em formato próprio (overall, tier, posição, franquia, 3–4 atributos-chave + badges).

### 5.5 Controles
- **Pular** (vai direto ao resultado), **abertura rápida** (configuração: sem walkout e com grade imediata), **rever** (repete a revelação a partir do histórico, sem novo sorteio), **adicionar à coleção / ver na coleção**.
- Cartas com "NEW", ordenação igual à observada, venda rápida de duplicadas no resultado.
- Teclado: Espaço/Enter avança e Esc pula. Respeita `prefers-reduced-motion`.

### 5.6 Desempenho
Animações só com `transform`/`opacity`. Partículas em um único `<canvas>` com pool de objetos. Imagens pré-carregadas durante a etapa de apresentação. Layout em unidades relativas (vh/vw/clamp) para qualquer resolução.

## 6. Observações do Draft no mesmo vídeo (para a Fase 6, implementadas: aba Draft)
- Escolha de formação entre 6 opções em grade 2×3, com miniatura do campo.
- Capitão: 5 opções. Cada opção mostra a carta e, ao lado, liga, clube e nação.
- Toque em uma posição vazia → 4–5 opções daquela posição → volta ao campo. O topo mostra **Rating** e **Química** atualizados a cada escolha. Há reservas ("Bench").
- O fundo da tela de escolha muda de cor conforme a raridade das opções.
- Resumo: rating do time, química, nº de ligas e nações, pontuação final, posição relativa e pontos de draft. Depois: modos (Fatal, ligas, copas).
- Partida simulada: placar, minuto correndo (90 min em cerca de 32 s), barra de linha do tempo, "GOAL" em destaque, lista de eventos com a carta do autor e da assistência, "WIN" e tela de recompensas (pacotes + moedas).

## 7. Critérios de aceitação (entram na Fase 5)
- [x] Sorteio 100% no servidor. Teste estatístico mostra probabilidades iguais com animação completa, rápida ou pulada. *O sorteio acontece antes e não sabe o modo da animação.*
- [x] Abertura atômica: se a animação falhar ou a janela fechar, as cartas já estão na coleção (teste).
- [x] "Rever" não gera novo sorteio (teste).
- [ ] Todas as raridades/tiers com perfil próprio. Capturas automáticas de cada revelação (Playwright).
- [x] Futebol e basquete; pacotes de 1, 3, 5, 10 e 12+ cartas; pacote de escolha (pick). *Jumbo Ouro tem 20.*
- [x] Pular e abertura rápida funcionando. Teclado e redução de movimento.
- [ ] 60 fps na revelação mais pesada (GOAT) em notebook comum (medição).
