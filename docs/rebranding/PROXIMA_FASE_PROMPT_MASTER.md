# Próxima fase: Prompt Master do Draft Rivals (packs, abertura, partidas, placar ao vivo e pós-jogo)

**Situação:** guardado em 17/12/2026, a pedido do usuário. **Em andamento:** Entrega 1 (packs) feita em 18/12/2026, com a integração pronta e à espera das artes. Ver "Andamento" no fim.

Pedido do usuário: "A PRÓXIMA FASE depois de você ver e seguir tudo do prompt anterior (só pra deixar salvo)".

**Ordem:** esta fase começa depois das fases do briefing de rebranding que estão em andamento:
- Fase 6, parte 2: álbum;
- Fase 7: multiplayer e torneios;
- Fase 8: polimento.

## As duas referências visuais aprovadas (descrição)
As imagens foram enviadas no chat. Elas **não estão no git**: é arte de referência que não é do projeto, e a regra é não versionar arte de terceiros nem do usuário. Para começar a fase, peça as imagens de novo ou coloque-as numa pasta local fora do git.

1. **Packs Nebulosa e Icon**, lado a lado, sobre fundo preto.
   - **Formato comum:** embalagem vertical com selagem fina no topo e na base. No topo, o logo verde e laranja com "DRAFT RIVALS" em itálico, centralizado, ocupando cerca de 40% da largura. Embaixo, o nome da coleção em letras enormes, condensadas e itálicas.
   - **Nebulosa:**
     - superfície da bola de basquete em couro roxo profundo, com textura de pontinhos e costuras pretas, enquadrada bem de perto;
     - uma nebulosa violeta com estrelas atravessa na diagonal;
     - um anel orbital fino e prateado;
     - "NEBULOSA" em prata acetinada.
   - **Icon:**
     - marfim com veios discretos de mármore;
     - busto em baixo-relevo de um jogador clássico, de perfil e olhando para cima, com camisa de gola V;
     - atrás dele, um aro dourado champagne com raios finos;
     - "ICON" em preto de alto contraste.
   - **Mudança pedida:** tirar as palavras "BASQUETE" e "FUTEBOL" da base dos packs.
2. **Quadra com arremesso e placar dinâmico** (formato retrato).
   - **Topo:** "DRAFT RIVALS" e "● AO VIVO". Abaixo, o placar de transmissão: "MEU TIME 98 | 4º Q 02:34 | 102 RIVAIS", com a faixa laranja de um lado e a verde do outro.
   - **Quadra:**
     - vista de cima, em madeira escura, com tabelas e aros;
     - 10 jogadores como marcadores circulares numerados, laranja de um time e verde do outro;
     - a bola sai do jogador 3 numa trajetória curva pontilhada até a cesta.
   - **Faixa inferior:** foto do jogador, "+3" grande em laranja, "D. ROCHA" e "Bola de três".
   - **Controles:** pausar, 1x, 2x, 4x e "Simular até o fim".

## Anotações minhas antes de começar
- **Paleta:** o prompt traz uma paleta (`#090B0E`, `#20D695`, `#FF7935`…). Você tinha decidido "a paleta vai ter que ser essa", a atual, até nova decisão. As cores do prompt são próximas das atuais. **Decisão de 18/12/2026: fica a paleta atual do jogo;** os tokens não mudam.
- **Fontes:** Anton, Oswald e Inter são OFL. Entram como arquivos locais em `public/fonts`, com a licença junto, como a Barlow, sem buscar na internet.
- **Artes dos packs:** como já avisado na proposta das embalagens, não consigo gerar arte com a qualidade das referências (couro, mármore, baixo-relevo). Vou preparar a integração por arquivos (`assets/packs/...`, WebP 1024×1600, fundo transparente) e listar quais arquivos precisam vir de fora. Não vou apresentar arte provisória como definitiva.
- **Bibliotecas (GSAP, PixiJS, Howler, ECharts):** avaliar uma por uma, como manda a regra "não instalar dependências sem avaliar". O áudio já tem mixer próprio, então o Howler provavelmente é dispensável. Canvas 2D próprio pode bastar para a quadra e o campo.
- **Motor de partidas:** hoje o basquete gera eventos com tempo, time, jogador e pontos, mas sem posição na quadra nem passes. A Live Arena vai exigir eventos mais ricos, gerados pelo motor e não inventados na tela (o próprio prompt pede isso).
- **Testes que o prompt exige:** mesma semente dá mesmo resultado; velocidade, pausa e pular não mudam nada; o resultado é gravado uma vez só.

---

---

## Andamento

### Entrega 1 — Packs (18/12/2026): integração pronta, artes por conta de quem desenha
- **Por que não gerei as artes:** não tenho ferramenta que produza arte com a qualidade das referências (couro, mármore, baixo-relevo). O prompt manda, nesse caso, preparar a integração e listar os arquivos, sem apresentar provisório como definitivo.
- **Pasta das artes:** `minhas-cartas/embalagens/<futebol|basquete>/`, fora do git, como as fotos das cartas. O jogo procura o arquivo de cada pacote a cada pedido, então basta pôr o arquivo e recarregar.
- **Loja e abertura:**
  - a embalagem com arte usa a imagem inteira, sem texto por cima; preço e quantidade ficam fora;
  - ao passar o mouse, sobe 6 px, escala 1,03, inclina até 3° com o reflexo seguindo o cursor, em 300 ms, e respeita o movimento reduzido;
  - na abertura, a embalagem é centralizada e o rasgo é na selagem de cima (7% da altura), sem cortar a logo.
- **Sem arquivo:** a embalagem desenhada continua, agora sem "FUTEBOL"/"BASQUETE".
- **Tela Embalagens** (Perfil → Artes de carta → Embalagens dos pacotes):
  - **demonstração dos 6 modelos:** Básico/Ouro, Nebulosa e Antimatéria no basquete; Ouro, Ídolo e Herói no futebol, porque não existe TOTY no jogo;
  - **sem arte:** a vaga mostra "Falta a arte" e o nome esperado;
  - também traz a especificação, as pastas, o botão de abrir a pasta e a lista completa.
- **Teste com as referências:** recortei as duas referências (Nebulosa e Icon) só numa pasta de teste fora do repositório. Elas aparecem na demonstração, na loja e na abertura. As referências ainda têm "BASQUETE"/"FUTEBOL" escritos e precisam da versão final sem isso.

### Arquivos que precisam ser fornecidos
Especificação: 1024 × 1600 px (mestre), proporção 0,64:1 (vertical), webp ou png, fundo transparente. Frente reta, silhueta padrão, logo Draft Rivals no topo (~40% da largura), nome da coleção embaixo. Sem 'FUTEBOL'/'BASQUETE', preço, quantidade de cartas, overall, selos ou botões: isso fica na interface.

**Primeiro, os 6 da demonstração:** `basquete/basico.webp`, `basquete/nebulosa.webp`, `basquete/antimateria.webp`, `futebol/ouro.webp`, `futebol/idolo.webp`, `futebol/heroi.webp`.

**Futebol**
| Pacote | Arquivo | Também aceita |
|---|---|---|
| Bronze | `minhas-cartas/embalagens/futebol/bronze.webp` | – |
| Prata | `minhas-cartas/embalagens/futebol/prata.webp` | `silver` |
| Ouro | `minhas-cartas/embalagens/futebol/ouro.webp` | `gold` |
| Ouro Premium | `minhas-cartas/embalagens/futebol/ouro-premium.webp` | `rare-gold` |
| Jumbo Ouro | `minhas-cartas/embalagens/futebol/jumbo-ouro.webp` | `jumbo` |
| Veterano | `minhas-cartas/embalagens/futebol/veterano.webp` | – |
| Craque 85+ | `minhas-cartas/embalagens/futebol/craque.webp` | – |
| Escolha 83+ | `minhas-cartas/embalagens/futebol/escolha.webp` | – |
| Herói | `minhas-cartas/embalagens/futebol/heroi.webp` | `hero` |
| Hall do nível 40 | `minhas-cartas/embalagens/futebol/hall-nivel.webp` | `lenda-nivel` |
| Ídolo | `minhas-cartas/embalagens/futebol/idolo.webp` | `icon` |

**Basquete**
| Pacote | Arquivo | Também aceita |
|---|---|---|
| Básico | `minhas-cartas/embalagens/basquete/basico.webp` | `ouro`, `gold` |
| Esmeralda | `minhas-cartas/embalagens/basquete/esmeralda.webp` | `emerald` |
| Safira | `minhas-cartas/embalagens/basquete/safira.webp` | `sapphire` |
| Rubi | `minhas-cartas/embalagens/basquete/rubi.webp` | `ruby` |
| Ametista | `minhas-cartas/embalagens/basquete/ametista.webp` | `amethyst` |
| Veterano | `minhas-cartas/embalagens/basquete/veterano.webp` | – |
| Escolha Rubi+ | `minhas-cartas/embalagens/basquete/escolha.webp` | – |
| Diamante | `minhas-cartas/embalagens/basquete/diamante.webp` | `diamond` |
| Diamante Rosa | `minhas-cartas/embalagens/basquete/diamante-rosa.webp` | `pink-diamond` |
| Nebulosa | `minhas-cartas/embalagens/basquete/nebulosa.webp` | `nebula` |
| Elite do nível 40 | `minhas-cartas/embalagens/basquete/elite-nivel.webp` | – |
| Antimatéria | `minhas-cartas/embalagens/basquete/antimateria.webp` | `dark-matter` |
| Pixel / Magma | `minhas-cartas/embalagens/basquete/magma.webp` | `pixel-magma` |

**Pacotes de série:** Pacotes de série (das cartas importadas): serie-<nome da série em minúsculas, sem acento, com hífens>, ex.: serie-destino-a-gloria.webp

**Opcionais (o prompt cita):** `shared/wrapper`, `foil-mask`, `reflection-mask` e `seal`. Não são usados agora: a embalagem inteira vem num arquivo só, o que é mais simples de produzir e trocar. Se a arte vier em camadas, dá para ligar depois.

### Entrega 2 — Apresentação (18/12/2026): feita
- A embalagem sai da loja para o centro, aproxima na carga e abre pela selagem.
- Depois da melhor carta, cada uma das outras aparece sozinha ("Carta N de M") e então vem a grade.
- "Ver todas as cartas" pula para a grade a qualquer momento.

### Entrega 3 — Basquete (18/12/2026): feita
- Lance a lance gravado pelo motor, sem mudar resultados (200 partidas conferidas).
- Quadra animada em Canvas: 10 jogadores, passes só de assistências reais, arremessos em arco do local registrado, rebotes e tocos.
- Placar de transmissão com parcial e virada, faixa do lance com a carta e controles de 1x a 8x, só destaques, simular até o fim, estatísticas, som e tela cheia.
- 60 FPS.

### Entrega 4 — Futebol (18/12/2026): feita
- Lance a lance do motor (gols, cartões, substituições, lesões, pênaltis) mais uma camada de chances (defesas, para fora, bloqueios, escanteios), sem mudar resultados (200 partidas conferidas). A camada de chances é estimativa do modelo, e a tela diz isso.
- Campo animado em Canvas: 22 jogadores na formação, passe só de assistência real, chute do local sorteado, gol com rede e saída do meio, cartões, expulsão e substituição pela lateral, intervalo com troca de lado e disputa de pênaltis.
- Mesmo placar de transmissão e controles da quadra.

### Entrega 5 — Pós-jogo (18/12/2026): feita
- Modal de resultado substituído por uma sequência (apito ou buzina, resultado, momento decisivo, números, MVP com a carta), que dá para pular, com duração configurável no Perfil, e depois um resumo em abas (Resumo, Estatísticas, Jogadores, Momentos, Duplas, Progresso).
- Variações de resultado, momentos decisivos e resumo em texto gerados no próprio jogo, a partir do lance a lance. O que o motor não calcula não aparece.

### Seção 14 — Pré-jogo (18/12/2026): feita
- Apresentação antes da partida, com escudos, comparação dos elencos, titulares nas posições, destaques e duplas. Botões para iniciar e para pular, e opção de não mostrar mais.

### Seção 23 — Momentum (18/12/2026): feita
- Avisos curtos ao vivo no basquete (double-double, triple-double, maior vantagem, recuperação, estouro do relógio) e no futebol (pressão, grande chance, virada, hat-trick, defesa decisiva), sempre só com o que já aconteceu. Gol nos acréscimos fica de fora: o motor não simula acréscimos.

### Revisão pelos critérios da seção 39 (18/12/2026)

| Critério | Situação | Base |
|---|---|---|
| Packs com qualidade próxima das referências | **Depende das artes.** O jogo já mostra a arte que for colocada, com a embalagem saindo da loja, a carga e o rasgo pela selagem. As artes finais (Nebulosa, Icon e as outras) são feitas fora, por quem desenha. | Entrega 1; pasta `minhas-cartas/embalagens/` |
| Cada coleção com identidade própria | **Parcial.** Cada raridade tem material e cores próprios, e categoria importada nova ganha raridade e visual próprios. A identidade final das embalagens espera as artes. | `reveal-profiles.json`, `categoryVisual` |
| Nome dos esportes fora das embalagens | **Sim.** | Entrega 1 |
| Interface com experiência esportiva | **Sim, a revisar por você.** Placar de transmissão, faixas de lance, pré-jogo, momentum e pós-jogo em sequência. | Entregas 3 a 5, seções 14 e 23 |
| Cartas originais preservadas | **Sim.** Cartas não são reescritas; as categorias novas valem só para as importações novas. | Regra do projeto, testes de cartas |
| Jogadores se movem de forma coerente | **Sim, com limite.** Os movimentos são suavizados, sem saltos; a defesa acompanha e o bloco do futebol segue a bola. Não é uma simulação física de cada jogador. | `arena.js`, `pitch.js` |
| Dá para acompanhar passes e arremessos | **Sim.** Passe só quando houve assistência; arremesso em arco do local registrado; chute com trajetória tracejada. | Entregas 3 e 4 |
| Acontecimentos correspondem à simulação | **Sim, com teste.** O placar ao vivo, o pós-jogo e os avisos de momentum batem com o motor. No futebol, finalizações, defesas e escanteios são estimativa do modelo e aparecem marcados assim. | `test:partidas`, `arena.test.js`, `postgame.test.js` |
| Placar com apresentação dinâmica | **Sim.** O número rola quando a bola cai; parcial, liderança e reta final aparecem. | Entregas 3 e 4 |
| Pós-jogo como sequência de momentos | **Sim.** Apito, resultado, momento decisivo, números e MVP, com duração configurável. | Entrega 5 |
| Tela final deixou de parecer relatório | **Sim, a revisar por você.** As tabelas completas ficam nas abas, depois da sequência. | Entrega 5 |
| Sem excesso de 3D nem visual cartunesco | **Sim.** Tudo em 2D (Canvas e CSS), cores sóbrias, sem 3D. | Toda a fase |
| Jogo continua funcionando | **Sim.** 227 testes, e2e 26/26 e `test:partidas` passando nas 5 resoluções da seção 36. | CI e testes locais |

**O que ainda falta para "concluído" pelos critérios:** as artes finais das embalagens, a sua revisão visual jogando (fluidez num computador com placa de vídeo) e o celular, que ficou para depois a pedido.

### Próximas entregas
- **Entrega 6 — Refinamento** (testes, performance, responsividade, padronização e validação visual).
- **Antes de trocar os tokens de cor:** confirmar a paleta do prompt.

---

# Texto do prompt (como enviado pelo usuário)

Segue o **prompt unificado do Draft Rivals**, reunindo o redesign dos packs, abertura de pacotes, simulação dinâmica das partidas, placar ao vivo e pós-jogo.

Envie ao Claude junto com as duas referências visuais que aprovamos:

- A imagem dos packs **Nebulosa e Icon**.
- A última imagem da **quadra com arremesso e placar dinâmico**.

---

# PROMPT MASTER — DRAFT RIVALS
## Redesign dos packs, experiência de abertura e sistema de partidas

Repositório: https://github.com/carlosealmeida-byte/kjhfutbaska

Quero realizar uma grande evolução visual e funcional no Draft Rivals, abrangendo tanto futebol quanto basquete, preservando as funcionalidades existentes e a identidade original do projeto.

O objetivo é desenvolver uma experiência de jogo esportivo colecionável com qualidade profissional, personalidade própria e consistência visual entre todas as funcionalidades.

Utilize as imagens anexadas como referências visuais prioritárias e aprovadas.

Antes de qualquer implementação, analise profundamente o projeto atual, sua arquitetura, componentes, dependências, sistema de cartas, renderização, persistência e motor de simulação.

Não quero alterações superficiais. Caso seja necessário reconstruir componentes visuais inteiros para atingir o resultado esperado, faça isso preservando a lógica funcional existente.

# 1. Direção artística global

O Draft Rivals deve encontrar um equilíbrio entre design gráfico esportivo, realismo controlado e elementos de videogame.

A direção artística deve seguir aproximadamente esta proporção:

- 70% design gráfico esportivo 2D.
- 20% materiais e texturas realistas.
- 10% profundidade, iluminação e relevo.

Esses percentuais representam uma orientação artística.

### Características obrigatórias

- Identidade esportiva profissional.
- Estética semi-realista.
- Tipografia forte e condensada.
- Hierarquia visual clara.
- Animações fluidas.
- Texturas detalhadas e intencionais.
- Reflexos controlados.
- Profundidade discreta.
- Interface responsiva.
- Consistência entre futebol e basquete.
- Aproveitamento do espaço disponível.
- Prioridade para as cartas e jogadores.

### Evitar completamente

- Aparência de dashboard SaaS.
- Interfaces administrativas.
- Estética cartunesca.
- Excesso de elementos tridimensionais.
- Personagens 3D genéricos.
- Efeitos visuais exagerados.
- Glassmorphism excessivo.
- Excesso de neon.
- Gradientes aleatórios.
- Polígonos decorativos sem significado.
- Sombras artificiais pesadas.
- Excesso de bordas arredondadas.
- Partículas espalhadas por toda a interface.
- Aparência genérica de conteúdos produzidos por IA.

# 2. Identidade visual e design system

Preservar o nome e o símbolo original do Draft Rivals, composto pelos elementos verde e laranja.

### Paleta principal

| Elemento | Cor |
|---|---|
| Background principal | `#090B0E` |
| Superfície secundária | `#13171C` |
| Superfície elevada | `#1B2026` |
| Futebol | `#20D695` |
| Basquete | `#FF7935` |
| Vitória | `#32D583` |
| Derrota | `#F05261` |
| Destaque premium | `#D9B568` |
| Texto principal | `#F4F5F7` |
| Texto secundário | `#929BA8` |

As coleções especiais podem utilizar paletas próprias.

### Tipografia

- Barlow Condensed Black Italic para títulos esportivos.
- Anton para títulos de grande impacto.
- Oswald Bold para placares.
- Inter para informações e estatísticas.
- Números tabulares para cronômetros e pontuações.

Criar tokens reutilizáveis para cores, espaçamentos, tipografia, sombras, transições e duração das animações.

# FASE 1 — REDESIGN DEFINITIVO DOS PACKS

## 3. Referência visual obrigatória

Analise detalhadamente a imagem anexada dos packs Nebulosa e Icon.

Essa imagem representa a direção artística aprovada para o projeto.

Preservar especialmente:

- Proporção da embalagem.
- Posicionamento do logotipo.
- Composição frontal.
- Qualidade dos materiais.
- Texturas semi-realistas.
- Tipografia inferior.
- Identidade individual das coleções.
- Equilíbrio entre realismo e design gráfico.

Reduzir discretamente os amassados e reflexos da embalagem.

**Remover completamente os nomes BASQUETE e FUTEBOL da parte inferior dos packs.**

Também não adicionar:

- Quantidade de cartas.
- Preços.
- Descrições.
- Overall.
- Etiquetas promocionais.
- Botões.
- Informações adicionais.

Essas informações devem permanecer na interface externa.

## 4. Estrutura padrão das embalagens

### Região superior

- Selagem horizontal fina.
- Logotipo original centralizado.
- Símbolo verde e laranja.
- Nome Draft Rivals.
- Logotipo ocupando aproximadamente 40% da largura.
- Espaçamento proporcional.

### Região central

- Identidade artística exclusiva da coleção.
- Elemento gráfico integrado ao material.
- Texturas relacionadas à temática.
- Composição ocupando a superfície da embalagem.
- Iluminação controlada.

### Região inferior

- Nome da coleção em destaque.
- Tipografia condensada.
- Inclinação esportiva.
- Acabamento adaptado à coleção.
- Selagem inferior discreta.

## 5. Pack Nebulosa

Seguir a primeira referência aprovada.

- Roxo profundo.
- Preto e violeta.
- Textura realista de couro de basquete.
- Costuras integradas.
- Enquadramento aproximado da superfície da bola.
- Nebulosa atravessando diagonalmente a embalagem.
- Pequenos detalhes cósmicos.
- Linha orbital metálica fina.
- Tipografia prateada acetinada.

Evitar transformar a bola de basquete em uma ilustração ou ícone centralizado.

## 6. Pack Icon

Seguir a segunda referência aprovada.

- Marfim.
- Mármore natural discreto.
- Acabamento dourado champagne.
- Escultura clássica em baixo-relevo.
- Representação artística de uma lenda esportiva.
- Elemento circular dourado.
- Iluminação suave.
- Tipografia preta de alto contraste.

A composição deve transmitir legado, história e prestígio.

## 7. Identidade das coleções de basquete

Cada coleção deve possuir uma direção artística individual.

| Coleção | Direção artística |
|---|---|
| Gold | Ouro escovado e couro esportivo |
| Emerald | Esmeralda mineral e superfícies translúcidas |
| Sapphire | Safira profunda e metal anodizado |
| Ruby | Cristal vermelho e acabamento acetinado |
| Amethyst | Ametista natural lapidada |
| Diamond | Diamante e prata fria |
| Pink Diamond | Cristal rosado e ouro rosé |
| Galaxy Opal | Opala iridescente e reflexos multicoloridos |
| Dark Matter | Obsidiana e distorções gravitacionais |
| Nebulosa | Couro esportivo e composição cósmica |
| Pixel Cut | Recortes digitais e mosaicos de precisão |
| Magma | Rocha vulcânica e fissuras incandescentes |
| Pearlescent | Nácar e cerâmica perolada |
| Gamma | Grafite e detalhes fluorescentes |
| Kintsugi | Cerâmica preta e reparos dourados |
| Invincible | Titânio e relevos monumentais |
| GOAT | Ônix, ouro e referências ao legado esportivo |

## 8. Identidade das coleções de futebol

| Coleção | Direção artística |
|---|---|
| Bronze | Bronze envelhecido |
| Silver | Alumínio escovado |
| Gold | Ouro acetinado |
| Rare Gold | Ouro refinado e detalhes gravados |
| TOTW | Preto e dourado editorial |
| TOTY | Azul profundo e arquitetura monumental |
| TOTS | Azul vibrante e superfícies cristalinas |
| Icon | Mármore e escultura clássica |
| Hero | Arte editorial esportiva histórica |
| Future Stars | Materiais tecnológicos iridescentes |
| Ultimate | Preto e prata premium |

Consultar as categorias realmente existentes no projeto antes da implementação.

Não alterar os identificadores, overall, regras ou categorias cadastradas apenas para encaixá-las nessas sugestões.

## 9. Especificações técnicas dos packs

| Propriedade | Especificação |
|---|---|
| Proporção | 0,64:1 |
| Resolução mestre | 1024 × 1600 |
| Formato | WebP ou PNG |
| Fundo | Transparente |
| Perspectiva | Frontal |
| Orientação | Vertical |
| Silhueta | Padronizada |
| Iluminação | Discreta |
| Material | Semi-realista |

Cada pack deverá possuir um asset individual.

Não tentar reproduzir todas as artes exclusivamente com CSS e gradientes procedurais.

Preparar uma arquitetura que permita receber artes externas de alta qualidade.

```text
assets/
└── packs/
    ├── shared/
    │   ├── wrapper.webp
    │   ├── foil-mask.webp
    │   ├── reflection-mask.webp
    │   └── seal.webp
    ├── basketball/
    │   ├── gold.webp
    │   ├── ruby.webp
    │   ├── nebula.webp
    │   ├── dark-matter.webp
    │   └── goat.webp
    └── football/
        ├── gold.webp
        ├── icon.webp
        ├── hero.webp
        ├── toty.webp
        └── tots.webp
```

Se não houver acesso a ferramentas capazes de produzir artes com a qualidade das referências, preparar a integração e informar quais arquivos precisam ser fornecidos externamente.

Não apresentar placeholders genéricos como artes definitivas.

# FASE 2 — EXPERIÊNCIA DE ABERTURA

## 10. Apresentação dos packs

Criar uma apresentação visual fluida para as coleções conquistadas durante o jogo.

### Estado normal

- Sombra de contato suave.
- Iluminação ambiental discreta.
- Reflexo sutil.
- Movimento mínimo.

### Hover

- Elevação entre 4 e 8 pixels.
- Escala máxima de 1.04.
- Inclinação máxima de 3 graus.
- Reflexo acompanhando o cursor.
- Transição entre 250 e 350 ms.

### Seleção

- Centralização da embalagem.
- Redução dos elementos externos.
- Destaque da identidade da coleção.
- Transição suave para a apresentação das cartas.

## 11. Sequência de apresentação

A experiência deve valorizar o design dos itens colecionáveis já conquistados pelo jogador.

1. Centralização do pack.
2. Aproximação discreta.
3. Abertura da selagem superior.
4. Separação visual da embalagem.
5. Entrada das cartas.
6. Apresentação individual.
7. Exibição da coleção recebida.

Adicionar opções de pular animação e visualizar todas as cartas imediatamente.

As animações devem utilizar os assets originais já disponíveis no projeto.

## 12. Preservação das cartas existentes

As imagens das cartas e dos jogadores serão fornecidas pelo sistema de importação e extensão existente.

Não redesenhar essas cartas.

Preservar:

- Fotografias.
- Recortes.
- Molduras.
- Proporções.
- Artes originais fornecidas.
- Overall.
- Categorias.
- Identificadores.
- Resolução.

A implementação deve trabalhar sobre a apresentação e movimentação dos assets.

# FASE 3 — REFORMULAÇÃO DA EXPERIÊNCIA DE PARTIDAS

## 13. Auditoria do motor de simulação

Antes de modificar a interface, analisar:

- Motor de partidas.
- Sistema de pontuação.
- Cálculo de estatísticas.
- Funcionamento do overall.
- Controle de tempo.
- Eventos disponíveis.
- Sistema de duplas.
- Estrutura dos jogadores.
- Histórico de partidas.
- Persistência.
- Renderização das cartas.

Identificar os dados existentes e aqueles que precisam ser implementados.

Não inventar estatísticas ou acontecimentos apenas para preencher a interface.

## 14. Pré-jogo

Criar uma apresentação exclusiva antes da partida.

Elementos:

- Escudos personalizados.
- Nome das equipes.
- Overall.
- Comparação dos elencos.
- Apresentação das cartas titulares.
- Destaque dos principais jogadores.
- Duplas disponíveis.
- Formação.
- Posições.
- Botão de iniciar partida.
- Opção de pular apresentação.

Utilizar as próprias cartas do usuário para valorizar o elenco montado.

# FASE 4 — LIVE ARENA E PLACAR DINÂMICO

## 15. Referência visual principal

Utilizar como referência a parte esquerda da imagem anexada da partida.

A quadra vista de cima, a trajetória do arremesso, o placar esportivo e o jogador responsável pelo lance representam a direção aprovada.

A partida deve ocupar uma tela exclusiva, aproveitando toda a área disponível.

Não utilizar um pequeno modal sobre a interface principal.

## 16. Placar ao vivo

Implementar um placar inspirado em transmissões esportivas profissionais.

### Basquete

- Nome das equipes.
- Escudos.
- Pontuação.
- Cronômetro.
- Quarto atual.
- Prorrogação.
- Posse de bola.
- Temporizador de arremesso, quando disponível.
- Faltas coletivas.
- Sequência de pontos.
- Identificação de mudança de liderança.

### Futebol

- Escudos.
- Nome das equipes.
- Gols.
- Cronômetro.
- Primeiro e segundo tempo.
- Acréscimos.
- Prorrogação.
- Penalidades.
- Cartões.
- Indicador de posse, quando disponível.

### Animações

- Atualização vertical dos números.
- Destaque momentâneo da equipe que pontuou.
- Indicadores de +1, +2 e +3.
- Transição entre períodos.
- Mudança de liderança.
- Aviso de últimos minutos.
- Encerramento de período.

Evitar animações longas para acontecimentos comuns.

# 17. Simulação visual de basquete

Implementar uma quadra 2D vista de cima com acabamento semi-realista.

### Características visuais

- Madeira escura texturizada.
- Marcações proporcionais.
- Tabelas e aros estilizados.
- Iluminação discreta.
- Identidade Draft Rivals integrada à quadra.
- Dez jogadores representados visualmente.
- Bola independente e animada.

Os jogadores devem utilizar marcadores esportivos minimalistas, com números, iniciais ou pequenas fotografias circulares.

Permitir opcionalmente a utilização de miniaturas das cartas.

Não utilizar personagens cartunescos ou modelos humanos tridimensionais completos.

## 18. Movimentação dos jogadores

Os jogadores precisam se movimentar de maneira coerente com a partida.

Implementar quando suportado pelo motor:

- Posicionamento ofensivo.
- Posicionamento defensivo.
- Transição entre ataque e defesa.
- Movimentação sem bola.
- Aproximação para recebimento de passes.
- Infiltrações.
- Disputa por rebotes.
- Contra-ataques.
- Marcação individual.
- Reposicionamento após uma cesta.

Utilizar interpolação, coordenadas normalizadas e curvas de movimento.

Evitar teletransporte entre posições.

## 19. Movimentação da bola e arremessos

Esse é um dos pontos mais importantes de toda a reformulação.

Quero acompanhar visualmente os acontecimentos da partida.

### Passe

- A bola sai do jogador responsável.
- Percorre uma trajetória.
- Chega ao destinatário.
- O indicador de posse é atualizado.

### Arremesso

- O jogador recebe destaque temporário.
- A bola é lançada em direção à cesta.
- Uma trajetória curva discreta aparece.
- A bola percorre o caminho.
- O resultado do arremesso é apresentado.
- O placar é atualizado no momento correspondente.

### Arremesso convertido

- Movimento de entrada na cesta.
- Reação discreta do aro ou rede.
- Indicador de pontuação.
- Destaque do responsável.
- Atualização do placar.

### Arremesso errado

- Contato com aro ou tabela.
- Alteração de trajetória.
- Disputa pelo rebote.
- Definição da próxima posse.

Também considerar:

- Lances livres.
- Assistências.
- Tocos.
- Interceptações.
- Roubos de bola.
- Enterradas.
- Pontes aéreas.
- Faltas.

**Toda animação deve corresponder a um evento real da simulação.**

Não movimentar a bola aleatoriamente enquanto uma função independente aumenta o placar.

# 20. Simulação visual de futebol

Utilizar a mesma arquitetura do basquete, adaptada às características do futebol.

### Campo

- Vista superior.
- Gramado com textura discreta.
- Faixas naturais.
- Marcações proporcionais.
- Gols.
- Área técnica simplificada.
- Identidade visual própria.

### Jogadores

- Onze representantes por equipe, respeitando expulsões e demais acontecimentos.
- Posicionamento baseado na formação.
- Movimentação de acordo com as posições.
- Linhas defensivas.
- Deslocamento coletivo.
- Identificação do jogador com posse.

### Eventos animados

- Passes curtos.
- Lançamentos.
- Cruzamentos.
- Dribles.
- Desarmes.
- Interceptações.
- Finalizações.
- Defesas.
- Rebotes.
- Gols.
- Escanteios.
- Faltas.
- Pênaltis.
- Cartões.
- Substituições.
- Impedimentos.

Cada evento deve respeitar o tempo e a lógica da partida.

# 21. Apresentação dos acontecimentos

Inspirar-se na área inferior da referência aprovada.

Quando acontecer uma jogada importante, apresentar uma faixa esportiva contendo:

- Fotografia original do jogador.
- Nome.
- Equipe.
- Tipo de acontecimento.
- Pontuação ou consequência.
- Assistente, quando aplicável.
- Estatísticas relevantes.

Exemplo de basquete:

> **STEPHEN CURRY**  
> **+3 PONTOS**  
> Arremesso de três pontos  
> Assistência de Kobe Bryant  
> 25 PTS · 8 REB · 5 AST

Exemplo de futebol:

> **GOL — 78'**  
> Nome do jogador  
> Assistência do companheiro  
> Meu time 2 × 1 Rivais

A faixa deve entrar e sair naturalmente sem bloquear a visualização da partida.

# 22. Controles da simulação

Disponibilizar uma barra inferior discreta.

| Controle | Funcionamento |
|---|---|
| 1x | Velocidade normal |
| 2x | Velocidade acelerada |
| 4x | Simulação rápida |
| 8x | Simulação muito rápida |
| Pausar | Congelar a partida |
| Só destaques | Exibir acontecimentos relevantes |
| Simular até o fim | Processar o restante da partida |
| Estatísticas | Consultar dados ao vivo |
| Áudio | Controlar efeitos sonoros |
| Tela cheia | Aproveitar toda a tela |

Alterar a velocidade deve modificar apenas a apresentação temporal.

O resultado da partida deve permanecer consistente.

# 23. Momentum e acontecimentos especiais

Implementar um sistema de identificação de momentos relevantes baseado nos dados reais.

### Basquete

- Sequência de 8–0.
- Sequência de 12–2.
- Mudança de liderança.
- Maior vantagem.
- Recuperação de desvantagem.
- Double-double.
- Triple-double.
- Buzzer beater.
- Cesta decisiva.
- Prorrogação.

### Futebol

- Pressão ofensiva.
- Sequência de finalizações.
- Grandes oportunidades.
- Virada.
- Hat-trick.
- Gol nos acréscimos.
- Defesa decisiva.
- Disputa de pênaltis.

Criar apresentações especiais curtas para esses acontecimentos.

Não interromper excessivamente o ritmo da partida.

# FASE 5 — PÓS-JOGO DINÂMICO

## 24. Remover o modal de resultado atual

A tela atual apresenta estatísticas demais simultaneamente e não transmite a emoção de uma partida esportiva.

Substituir por uma experiência exclusiva de pós-jogo.

A imagem anexada da direita representa diferentes momentos de uma apresentação sequencial.

**Não colocar os três blocos permanentemente empilhados na mesma tela.**

Também não utilizar uma fotografia gigante de jogador ocupando metade da interface.

## 25. Sequência de encerramento

| Momento | Apresentação |
|---|---|
| 0–1s | Buzina ou apito final |
| 1–2s | Congelamento e transição da arena |
| 2–4s | Revelação do resultado |
| 4–6s | Momento decisivo |
| 6–8s | Estatísticas relevantes |
| 8–10s | Destaque individual |
| Final | Resumo interativo |

Permitir pular qualquer etapa.

A duração deve ser configurável e adaptada às preferências do usuário.

### Transições desejadas

- Faixas esportivas deslizantes.
- Recortes diagonais discretos.
- Entrada progressiva dos números.
- Preenchimento animado de gráficos.
- Mudança de informações utilizando máscaras.
- Transições coordenadas com efeitos sonoros.
- Permanência do placar durante a navegação.

Evitar efeitos de câmera 3D exagerados.

## 26. Apresentação do resultado

O resultado precisa assumir uma posição central.

Exemplo baseado na partida atual:

### FIM DE JOGO

## MEU TIME 104 × 115 RIVALS

**DERROTA**

|  | 1º Q | 2º Q | 3º Q | 4º Q | Total |
|---|---:|---:|---:|---:|---:|
| Meu time | 29 | 17 | 29 | 29 | 104 |
| Rivals | 29 | 33 | 28 | 25 | 115 |

Criar variações visuais para:

- Vitória.
- Derrota.
- Empate.
- Vitória por virada.
- Vitória no último segundo.
- Vitória na prorrogação.
- Vitória nos pênaltis.

Cada situação deve utilizar uma apresentação adequada ao contexto.

## 27. Momento decisivo

O sistema deve identificar automaticamente acontecimentos que expliquem o resultado.

Exemplo utilizando os números da partida atual:

### 2º QUARTO DECISIVO

**Meu time 17 × 33 Rivals**

Desvantagem de 16 pontos.

Em seguida:

### REAÇÃO NO SEGUNDO TEMPO

**Meu time 58 × 53 Rivals**

Diferença reduzida de 16 para 11 pontos.

Essas informações devem aparecer com barras animadas, contadores e transições esportivas.

Identificar dinamicamente situações semelhantes em outras partidas.

## 28. Destaques individuais

Utilizar a carta original do jogador como elemento principal.

Não gerar uma nova fotografia ou personagem.

Apresentar:

- MVP da partida.
- Destaque do seu time.
- Melhor pontuador.
- Melhor assistente.
- Melhor desempenho defensivo.
- Conquistas individuais relevantes.

Exemplo:

### SHAQUILLE O'NEAL

| PTS | REB | AST | MIN |
|---:|---:|---:|---:|
| 28 | 13 | 9 | 48 |

**Double-double**

Faltou uma assistência para conquistar um triple-double.

A carta deve entrar com uma animação curta e elegante, acompanhada das estatísticas.

O sistema precisa separar o MVP geral do melhor jogador de cada equipe.

# 29. Tela interativa de estatísticas

Após a apresentação, disponibilizar uma navegação horizontal.

| Aba | Conteúdo |
|---|---|
| Resumo | Resultado e principais destaques |
| Estatísticas | Comparação entre equipes |
| Jogadores | Estatísticas individuais |
| Momentos | Linha temporal da partida |
| Duplas | Combinações e impacto |
| Progresso | Missões e conquistas existentes |

### Estatísticas de basquete

- Pontos.
- Aproveitamento de arremessos.
- Aproveitamento de três pontos.
- Lances livres.
- Rebotes.
- Assistências.
- Roubos.
- Tocos.
- Turnovers.
- Faltas.
- Pontos no garrafão.
- Pontos de segunda chance.
- Maior vantagem.

### Estatísticas de futebol

- Posse.
- Finalizações.
- Finalizações no alvo.
- Gols esperados, quando calculados.
- Precisão de passes.
- Defesas.
- Escanteios.
- Faltas.
- Impedimentos.
- Cartões.

Utilizar barras comparativas horizontais e gráficos esportivos.

Manter tabelas completas disponíveis para consultas detalhadas.

## 30. Estatísticas individuais

Criar uma tabela esportiva interativa contendo:

- Miniatura da carta.
- Nome.
- Posição.
- Overall.
- Minutos.
- Estatísticas.
- Destaques.
- Ordenação por coluna.
- Filtros por equipe.

Ao selecionar um jogador, abrir um painel lateral com sua carta e desempenho detalhado.

# 31. Sistema de duplas

Preservar as regras existentes.

No basquete, o desempenho deve continuar baseado principalmente no overall e nos atributos dos jogadores.

Não implementar um sistema geral de entrosamento semelhante ao futebol.

As duplas podem conceder bônus específicos enquanto ambos os jogadores estiverem em quadra.

Não alterar permanentemente o overall das cartas.

Exemplo:

**Kobe Bryant + Shaquille O'Neal**

| Atributo | Original | Com dupla |
|---|---:|---:|
| Garrafão | 86 | 90 |
| Média distância | 86 | 90 |
| Defesa interior | 86 | 90 |

Apresentar as cartas lado a lado com uma conexão visual discreta.

Mover as informações detalhadas das duplas para uma aba exclusiva, evitando ocupar a tela principal de resultado.

# 32. Resumo automático da partida

Implementar um gerador local de resumos baseado nos acontecimentos e nas estatísticas.

Exemplo:

> Após um primeiro quarto equilibrado, seu time sofreu uma parcial de 33–17 e foi para o intervalo com 16 pontos de desvantagem. Apesar de vencer os dois últimos quartos, a reação não foi suficiente.
>
> Shaquille O'Neal foi um dos destaques da equipe, registrando 28 pontos, 13 rebotes e 9 assistências.

O sistema deve identificar:

- Momentos decisivos.
- Motivos estatísticos da derrota ou vitória.
- Reações.
- Viradas.
- Desempenhos individuais.
- Superioridade em determinados fundamentos.

Não depender obrigatoriamente de APIs externas de IA.

# FASE 6 — ARQUITETURA E PERFORMANCE

## 33. Separação de responsabilidades

Separar o motor lógico da camada de apresentação.

Estrutura sugerida:

```text
src/
├── packs/
│   ├── PackRenderer
│   ├── PackAssets
│   ├── PackAnimations
│   └── CardPresentation
├── match/
│   ├── engine/
│   │   ├── MatchEngine
│   │   ├── EventGenerator
│   │   ├── StatisticsCalculator
│   │   └── MatchSummary
│   ├── simulation/
│   │   ├── BasketballSimulation
│   │   ├── FootballSimulation
│   │   ├── PlayerMovement
│   │   └── BallMovement
│   ├── presentation/
│   │   ├── MatchIntro
│   │   ├── LiveScoreboard
│   │   ├── LiveArena
│   │   ├── EventFeed
│   │   ├── PlayerHighlight
│   │   ├── MomentumChart
│   │   ├── MatchResult
│   │   └── MatchStatistics
│   └── animations/
│       ├── ScoreAnimations
│       ├── EventAnimations
│       └── ResultAnimations
├── audio/
└── shared/
```

Adaptar à estrutura existente do projeto.

## 34. Sistema orientado a eventos

Cada acontecimento deve possuir dados suficientes para alimentar a interface e a animação.

Exemplo ilustrativo:

```javascript
{
  id: "event_0342",
  sport: "basketball",
  period: 4,
  clock: "02:34",
  type: "three_pointer",

  teamId: "home",
  playerId: "curry",
  assistPlayerId: "bryant",

  points: 3,
  successful: true,

  scoreBefore: {
    home: 95,
    away: 102
  },

  scoreAfter: {
    home: 98,
    away: 102
  },

  position: {
    x: 0.72,
    y: 0.28
  },

  target: {
    x: 0.95,
    y: 0.50
  },

  importance: "high"
}
```

A apresentação deve consumir os eventos produzidos pelo motor.

Garantir que a posição do arremesso, trajetória, pontuação e resultado sejam coerentes.

## 35. Tecnologias recomendadas

Avaliar as seguintes tecnologias:

| Tecnologia | Aplicação |
|---|---|
| [GSAP](https://gsap.com/) | Animações e sequências |
| [PixiJS](https://pixijs.com/) | Quadra, campo e movimentação 2D |
| [Howler.js](https://howlerjs.com/) | Efeitos sonoros |
| [Motion](https://motion.dev/) | Microinterações |
| [Apache ECharts](https://echarts.apache.org/) | Gráficos esportivos |
| [Canvas API](https://developer.mozilla.org/en-US/docs/Web/API/Canvas_API) | Renderização personalizada |
| [Web Animations API](https://developer.mozilla.org/en-US/docs/Web/API/Web_Animations_API) | Animações nativas |

Priorizar PixiJS ou Canvas para a simulação visual e GSAP para sequências de apresentação, caso sejam compatíveis com a arquitetura.

Não instalar bibliotecas redundantes.

Evitar dependência de 3D quando uma solução 2D atingir o resultado esperado.

## 36. Performance

- Buscar 60 FPS em computadores compatíveis.
- Utilizar `requestAnimationFrame`.
- Implementar interpolação de movimentos.
- Reutilizar elementos gráficos.
- Realizar cache dos assets.
- Carregar imagens sob demanda.
- Evitar recriar toda a interface a cada evento.
- Controlar consumo de memória.
- Cancelar animações ao sair da tela.
- Disponibilizar opção de reduzir movimentos.
- Preservar funcionamento local.
- Evitar dependências desnecessárias de internet.

Validar especialmente as resoluções:

- 1280 × 720.
- 1366 × 768.
- 1600 × 900.
- 1920 × 1080.
- 2560 × 1440.

# FASE 7 — REFERÊNCIAS E PESQUISA VISUAL

Consultar as seguintes referências antes de finalizar o design.

### Interfaces esportivas

- https://nba.2k.com/
- https://www.ea.com/games/ea-sports-fc
- https://www.footballmanager.com/
- https://www.sofascore.com/
- https://www.fotmob.com/
- https://www.nba.com/

### Interfaces de videogames

- https://www.gameuidatabase.com/
- https://interfaceingame.com/
- https://www.artstation.com/

### Design gráfico e embalagens

- https://www.behance.net/search/projects/sports%20packaging
- https://www.behance.net/search/projects/trading%20cards
- https://www.behance.net/search/projects/sports%20branding
- https://thedieline.com/
- https://packagingoftheworld.com/

### Skill de frontend

- https://github.com/anthropics/skills/tree/main/skills/frontend-design

Estudar composição, movimento, hierarquia, tipografia e acabamento.

As imagens anexadas continuam sendo as referências prioritárias.

# FASE 8 — TESTES E VALIDAÇÃO

## 37. Testes funcionais obrigatórios

Garantir que:

- Alterar a velocidade não modifique o resultado.
- Pular animações não altere estatísticas.
- Pausar não duplique eventos.
- Simular instantaneamente preserve o resultado para a mesma partida e semente.
- O placar corresponda aos acontecimentos.
- A soma dos períodos corresponda ao resultado.
- Os pontos individuais sejam consistentes.
- Os gols correspondam aos respectivos eventos.
- As prorrogações funcionem.
- As substituições sejam respeitadas.
- Os bônus de duplas sejam aplicados corretamente.
- O resultado seja persistido apenas uma vez.
- O histórico seja preservado.
- Não ocorram vazamentos de memória.
- Os dados existentes não sejam perdidos.

## 38. Ordem de implementação

Não implementar todas as coleções e interfaces simultaneamente sem validar a direção visual.

### Entrega 1 — Packs

Criar uma tela de demonstração com seis modelos:

**Basquete**

- Gold.
- Nebulosa.
- Dark Matter.

**Futebol**

- Gold.
- Icon.
- TOTY.

### Entrega 2 — Apresentação

- Seleção de embalagem.
- Animação de abertura.
- Apresentação das cartas existentes.
- Visualização individual e coletiva.

### Entrega 3 — Basquete

- Quadra dinâmica.
- Movimentação dos dez jogadores.
- Passes.
- Arremessos animados.
- Rebotes.
- Placar ao vivo.
- Acontecimentos.
- Controles de velocidade.

### Entrega 4 — Futebol

- Campo dinâmico.
- Movimentação dos jogadores.
- Passes.
- Cruzamentos.
- Finalizações.
- Defesas.
- Gols.
- Placar ao vivo.

### Entrega 5 — Pós-jogo

- Encerramento animado.
- Resultado.
- Momento decisivo.
- Destaques.
- Estatísticas.
- Histórico.
- Resumo automático.

### Entrega 6 — Refinamento

- Testes.
- Performance.
- Responsividade.
- Correção de bugs.
- Padronização.
- Validação visual.

Apresentar demonstrações funcionais e capturas de tela das etapas visuais antes de expandir os modelos para todas as coleções.

## 39. Critérios finais de qualidade

Antes de considerar o trabalho concluído, revisar:

- Os packs possuem qualidade próxima das referências anexadas?
- Cada coleção tem identidade própria?
- Os nomes dos esportes foram removidos das embalagens?
- A interface transmite uma experiência esportiva?
- As cartas originais foram preservadas?
- Os jogadores se movimentam de forma coerente?
- É possível acompanhar visualmente passes e arremessos?
- Os acontecimentos correspondem à simulação?
- O placar possui uma apresentação dinâmica?
- O pós-jogo apresenta uma sequência de momentos?
- A tela final deixou de parecer um relatório?
- A estética evita tanto o excesso de 3D quanto o aspecto cartunesco?
- O jogo continua funcionando corretamente?

**Não considere o trabalho concluído apenas porque o código funciona. A qualidade visual, a experiência do usuário, a fluidez das animações e a fidelidade às referências fazem parte dos critérios de conclusão.**

---

## Orientação final ao Claude

Quero que você trabalhe como diretor de arte, designer de interfaces de videogames e desenvolvedor especializado em experiências esportivas interativas.

O Draft Rivals precisa possuir uma identidade reconhecível desde a apresentação das coleções até o encerramento de uma partida.

O usuário deve sentir que está utilizando o elenco que construiu, acompanhando seus jogadores participarem das jogadas e entendendo como cada partida se desenvolveu.

**A prioridade é qualidade visual, dinamismo, consistência e funcionamento real. Preserve tudo que já funciona e reconstrua os componentes que estiverem impedindo o projeto de atingir esse nível.**
