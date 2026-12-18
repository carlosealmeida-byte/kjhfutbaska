# Rivals Championship: documento de game design

**Fase 7 do briefing** ("Novos modos": torneios privados entre amigos). Versão 1 em 17/12/2026.

## Ideia
Um campeonato fechado entre amigos, no mesmo computador ou na mesma rede, com chave de mata-mata e campeão no fim.

Cada partida é um **Fatal entre amigos**: o modo já existente, com baralho de 7 cartas, categoria escondida, tempo por jogada, desistência e W.O. O campeonato organiza quem joga contra quem e guarda a história.

## Por que o Fatal primeiro
- **Partidas curtas** (7 rodadas): um campeonato de 4 cabe numa noite.
- **Infraestrutura pronta:** o Fatal já tem autoridade no servidor, reconexão, tempo por jogada e W.O.
- **Dá para jogar nos dois esportes,** cada um com as suas categorias.

O Draft entre amigos dura até 15 minutos por rodada e fica para a versão 2.

## Regras (versão 1)
- **Criação:** quem cria escolhe o nome, o esporte, o tamanho (4 ou 8 vagas) e o tempo por jogada (30, 45 ou 60 s). O jogo dá um código de 5 letras, como nas salas.
- **Inscrição:** os amigos entram com o código. Com pelo menos 3 inscritos, quem criou começa. Vagas que sobram viram **folga** (bye): o adversário avança direto.
- **Chave:** a ordem é sorteada com semente guardada, então é reproduzível. Na chave de 8, as folgas caem para os primeiros sorteados, no padrão 1×8, 4×5, 2×7, 3×6.
- **Partida:**
  - o jogo cria a sala de Fatal já com os dois jogadores;
  - cada um escolhe o baralho e marca "pronto";
  - com os dois prontos, a partida começa sozinha.
- **Empate no Fatal:** vence quem somou mais pontos nas categorias reveladas das 7 rodadas. Se ainda empatar, avança quem foi sorteado antes na chave. Não há segunda partida, para o campeonato não travar.
- **Ausência:** se um jogador está pronto e o outro não aparece em 10 minutos, quem criou o campeonato pode decidir a partida por W.O. Desistência e W.O. dentro da partida seguem as regras do Fatal.
- **Final:** quem vence a final é campeão. O campeonato fica em "encerrado", com a chave e o campeão guardados.

## Prêmios
- **Por partida:** cada partida paga o prêmio normal do Fatal entre amigos (vitória 300, empate 100, derrota 50 RC), com o mesmo limite diário de partidas premiadas.
- **Ao fim do campeonato:**

  | Tamanho | Campeão | Vice |
  |---|---|---|
  | 4 vagas | 1.500 RC | 600 RC |
  | 8 vagas | 3.000 RC | 1.200 RC |

  Os valores ficam em `server/catalog/modes.json`, em `multiplayer.championship`. Não há compra com dinheiro real.
- **Estatísticas:** ganham os contadores `championship_titles` e `championship_played`.

## Telas
- **Social, aba "Campeonato":** criar, entrar pelo código, lista dos seus campeonatos (em andamento e encerrados) e o histórico de campeões.
- **Página do campeonato:**
  - chave em colunas (quartas, semifinal, final) com placar de cada partida e destaque de quem avançou;
  - botão "Jogar minha partida", que leva à sala de Fatal;
  - para quem criou, "Começar" e "Decidir por W.O.".
- **Atualização:** a página se atualiza sozinha enquanto está aberta. As salas das partidas já são ao vivo pelo WebSocket.

## Retrospecto entre amigos (junto nesta fase)
O Multiplayer 2.0 pede "histórico de confrontos e estatísticas entre amigos".
- **Na página de amigos:** cada amigo mostra o retrospecto contra você no Fatal (V-E-D) e as colocações nos drafts de sala em que os dois jogaram.
- **Origem dos dados:** tudo vem da tabela `matches`, que o jogo já grava. Nada é estimado.

## Versão 2 (18/12/2026): fase de grupos e Draft como partida
- **Formato**, escolhido ao criar:
  - "Mata-mata": a chave da versão 1;
  - "Fase de grupos + mata-mata".
- **Grupos:**
  - até 4 inscritos, um grupo; de 5 a 8, dois grupos;
  - a divisão é em serpentina pela ordem sorteada: A recebe o 1º, o 4º, o 5º e o 8º sorteados; B recebe o 2º, o 3º, o 6º e o 7º;
  - dentro do grupo é todos contra todos.
- **Tabela:**
  - vitória vale 3, empate 1 e derrota 0;
  - "pró" e "contra" são as rodadas vencidas e perdidas no Fatal, ou os pontos do time no Draft;
  - desempate: saldo, pró, confronto direto e, por fim, a ordem do sorteio;
  - no grupo, empate no Fatal vale como empate (o desempate pela soma das categorias só vale no mata-mata).
- **Um jogo por vez:** cada jogador tem no máximo uma partida aberta do campeonato. Quando ela termina, abre a próxima que estiver livre.
- **Mata-mata depois dos grupos:**
  - um grupo: final entre o 1º e o 2º;
  - dois grupos: semifinais cruzadas (1º de A × 2º de B e 1º de B × 2º de A) e final.
- **Partida**, escolhida ao criar: Fatal 1×1 (como antes) ou **Draft 1×1**.
  - No Draft, cada um monta o seu time na mesma sala (draft clássico, mesma semente, prazo de 15 minutos).
  - Vence quem fizer mais pontos. Se os pontos empatarem, vence o maior overall do time; no mata-mata, persistindo o empate, avança quem foi sorteado antes.
  - Quem abandona o draft perde a partida.
  - A sala começa sozinha com os dois prontos e paga o prêmio normal do Draft de sala.
- O W.O. pelo organizador vale nas duas fases e nos dois tipos de partida.

- **Convite por nome (18/12/2026):** quem está no campeonato chama um amigo pelo nome de usuário enquanto as inscrições estão abertas. O amigo vê o convite em "Rivals Championship" (aba Amigos) e no sino, e entra com um clique.
- **Regras personalizadas (só no Fatal), escolhidas ao criar:**
  - overall médio máximo do baralho;
  - só cartas de uma raridade;
  - categorias proibidas (pelo menos duas ficam liberadas).
  - O baralho é conferido quando cada um marca "pronto", com o motivo da recusa. A categoria proibida some da partida, e a jogada automática por tempo também a evita.

## Fora das versões 1 e 2 (anotado)
- Nada pendente do que foi anotado na versão 1. Ideias futuras: regras para o Draft (teto de química, formação fixa) e campeonato com mais de 8 vagas.

## Riscos e cuidados
- **Resultado gravado uma vez só:**
  - o campeonato avança dentro da mesma transação que encerra a sala;
  - uma sala só fecha uma vez, porque o status muda para `finished`;
  - repetir o "avançar" não faz nada se a partida já tem vencedor.
- **Jogador que some:** W.O. decidido pelo organizador, com prazo mínimo.
- **Dados existentes:** tabelas novas (migration 023). As salas só ganham `settings.tournament`, e as salas antigas não mudam.
