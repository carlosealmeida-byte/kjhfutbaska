# Pendências para o final (pedido do usuário em 17/12/2026)
"Pode deixar isso para o final, pode continuar as fases. Se precisar mudar algo, anote e deixe para o final."
Tudo aqui espera a rodada final de design. O trabalho segue nas fases enquanto isso.

## Próxima fase (guardada)
- [x] **Prompt Master** ([PROXIMA_FASE_PROMPT_MASTER.md](PROXIMA_FASE_PROMPT_MASTER.md)), Entregas 1 a 5 feitas em 18/12/2026; Entrega 6 (refinamento) em andamento. Escopo original: packs com arte por coleção (Nebulosa e Icon como referência), abertura, pré-jogo, Live Arena com quadra e campo animados pelos eventos reais, placar de transmissão, pós-jogo em sequência e resumo automático. Começa depois das Fases 6 (parte 2), 7 e 8.

## Marca e moeda
- [x] **Símbolo da moeda (Rivals Credits):** escolhido em 18/12/2026, o **5, losango de pick**, já no jogo. Histórico: o usuário não gostou do RC 1. Desenhar ideias novas que combinem com o logo B (o corte diagonal do D R), com as skills de design. Ideias iniciais:
  - ficha com borda dentada e o corte diagonal;
  - pilha de créditos inclinada;
  - R da marca numa ficha;
  - ingresso com a perfuração diagonal;
  - losango de pick;
  - C cortado.
  Até a escolha, o RC 1 continua no jogo.
  - **18/12/2026:** seis propostas novas no desenho do logo B: ficha de aposta, pilha de créditos, R na ficha, ingresso, losango de pick e C cortado. Estão em `docs/rebranding/moedas/index.html` (captura em `propostas-rc2.png`), e os SVGs em `brand/propostas/rc2-*.svg`. Gerador: `node scripts/moedas-rc.mjs`. **Espera a sua escolha;** trocar no jogo é só mudar a máscara `.coin` em `public/css/packs.css`.
- [x] ~~Converter o nome por extenso do logo B em contorno~~ (18/12/2026): `b-nome`, `b-horizontal` e `b-empilhado` em `brand/propostas/` agora são desenho, tirado da Barlow Condensed 900 com o kerning da fonte. Conferido por sobreposição com o texto. Gerador: `scripts/logo-contorno.py`.
- [x] ~~Trocar "moedas" por "RC"~~ (Fase 8, parte 1). Nota antiga: nos textos que sobraram (prêmios, mensagens de erro, missões). Já trocados: RC do dia, venda de repetidas, Recomeçar do zero.

## Interface
- [x] ~~Arte nova das embalagens~~: famílias por silhueta, sem borda laranja e sem nome repetido (Fase 2, partes 1 e 2). Ainda dá para refinar texturas por família.
- [x] ~~Menu principal como tela de jogo~~ (Fase 2, parte 3). Controle (gamepad) feito na Fase 8, parte 1.
- [x] ~~Perfil: os quadros "Só com sua arte" por esporte ainda usam o texto antigo~~ (Fase 2, parte 6).
- [ ] **Arte das embalagens por categoria:** a proposta das 4 direções (`docs/rebranding/EMBALAGENS.md`, parte 5) está parada. O usuário vai rever porque "ainda não entendeu o conceito principal". O conceito veio no **Prompt Master** (referências Nebulosa e Icon), guardado em [PROXIMA_FASE_PROMPT_MASTER.md](PROXIMA_FASE_PROMPT_MASTER.md). É a próxima fase, depois das Fases 6 (parte 2), 7 e 8.
- [x] ~~Filtro "posição" da tela de cartas: usar a posição pela carta (parte 33)~~ (18/12/2026: `positionFilterByArt` em `server/images/cardart.js`; quem não tem posição na arte segue a do banco).
- [x] Paleta: **decidido em 18/12/2026, fica a atual do jogo** (tokens de `public/css/tokens.css`). A do Prompt Master não será aplicada.

## Som (Fase 3)
- [x] ~~**Sons em arquivo CC0**~~: o usuário enviou os pacotes da Kenney; 6 sons do Interface Sounds em uso (o Digital Audio é arcade/estridente e ficou de fora). Nota antiga: o site da Kenney bloqueia acesso automático (403). Baixe pelo navegador o pacote "Interface Sounds" (CC0) em kenney.nl. Ponha os arquivos escolhidos em `public/audio/` e liste em `public/audio/sons.json` (nomes `clique`, `teste-sfx`, `teste-ui`), com o crédito. O jogo passa a usar os arquivos no lugar da síntese.
- [ ] Abertura de pacotes: subida, rasgo e impacto seguem sintetizados (nenhum som dos pacotes enviados combina). A revelação de carta muito boa já mescla um som em arquivo.
- [x] Fase 5 opcional: bônus complementares das duplas (18/12/2026). **Mesma franquia** (+1, as duas cartas do mesmo time) e **mesma coleção** (+1, a mesma série de carta), somados ao +4 da dupla. Ficam em `squad.json` (`duos.bonus`) e aparecem em Meu time e na aba Duplas do pós-jogo. **Era** fica de fora: o jogo não tem a década do jogador com segurança.
- [ ] Controle de **música**: só quando houver música licenciada no jogo.

## Técnico
- [ ] Medir a rolagem da Coleção/álbum num computador com GPU; se perder quadros, trocar a grade por lista virtual (no container sem GPU: 97–112 quadros em 2 s, 9–21 lentos).
- [x] ~~e2e: erro 400 intermitente~~: era a liga do basquete recusando time incompleto (cartas aleatórias). Corrigido no teste (Prompt Master, Entrega 2).
- [x] ~~e2e: o passo "Meu time do basquete" falhava de vez em quando~~: era o "Preencher com as melhores" deixando vaga vazia (corrigido na Fase 2, parte 4).
- [x] Futebol: categorias de cartas importadas sem raridade no jogo (ex.: "Destino à Glória"). **Decisão de 18/12/2026: cada uma ganha raridade própria.**
  - Na importação, a categoria que não bate com nenhuma raridade cria uma só vez a `fb_cat_<nome>`, com o nome da categoria, tipo "evento" e visual próprio: cores e material tirados do nome, sempre iguais (`ensureCategoryRarity` em `server/cards/fromArt.js`; cores aplicadas em `public/js/profiles.js`).
  - As cartas já criadas antes continuam com a raridade da faixa, porque cartas não são reescritas; só as importações novas usam a raridade da categoria.
  - **Decisão de 18/12/2026:** não reclassificar as antigas e não criar categorias sem carta. A raridade só nasce de uma carta importada com foto (`syncArtCards` lê só as artes importadas); nenhuma categoria é inventada.
- [ ] Miniaturas das artes importadas (auditoria P1 nº 6). As imagens já carregam só ao aparecer na tela (`loading=lazy`, `decoding=async`). Falta gerar miniaturas sem mexer no original. Opções: `sharp` (opcional, nem sempre no instalador) ou o `nativeImage` do Electron (só no app). Medir RAM e rolagem com uma coleção grande antes de escolher.
- [x] ~~CSP: tirar `'unsafe-inline'` do `style-src`~~ (Fase 8, parte 1), movendo os estilos calculados para classes ou variáveis CSS.
- [x] Dynamic Duos: bônus complementares (Franchise e Theme feitos; Era fora por falta de dado confiável). O atributo original × modificado já aparece na tela da partida e na aba Duplas do pós-jogo.
