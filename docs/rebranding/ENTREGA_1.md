# Draft Rivals — rebranding e evolução do produto · Entrega 1 (diagnóstico e propostas)

17/12/2026. Primeira entrega pedida no briefing "Complete rebranding, game design & quality overhaul".
**Decisões do usuário (17/12/2026):** logo **C · Rivalidade** e moeda **RC 1**, já aplicados (ver [brand/final/BRAND_GUIDELINES.md](../../brand/final/BRAND_GUIDELINES.md)). **Ainda em aberto:** paleta, unificação da carteira (somar saldos ou reajustar preços) e atributos das cartas criadas a partir da arte.

- Propostas visuais (abrir no navegador): [`brand/propostas/index.html`](../../brand/propostas/index.html). **Refeitas em 17/12/2026 com as skills de design** (`frontend-design` e `ui-ux-pro-max:brand`), a pedido do usuário. Cada proposta virou uma prancha com as variantes das regras de logo (horizontal, empilhado, ícone, só o nome; a cores, invertido, monocromático escuro e claro), a área livre e os tamanhos mínimos. A B perdeu o contorno, porque logo não leva contorno nem transparência. A página saiu dos padrões genéricos (rótulos em caixa alta, pontos médios, cartões iguais).
- SVGs editáveis: `brand/propostas/*.svg` (símbolo, horizontal, vertical e ícone de cada proposta, mais as 4 moedas)
- Gerador das propostas: `node scripts/brand-propostas.mjs`. Os símbolos são definidos num lugar só, para ajustar depois.
- Captura da página inteira (para ver sem abrir o projeto): [`capturas/propostas-pagina-inteira.jpg`](capturas/propostas-pagina-inteira.jpg)

---

## 1. Estado atual (auditoria)

### Arquitetura e tecnologia
| Área | Como está | Arquivos |
|---|---|---|
| App | Electron 45 abre o servidor local numa janela. O mesmo jogo roda no navegador (`npm start`) e pela rede de casa | `electron/main.mjs`, `server/index.js` |
| Servidor | Node 20+ ESM, HTTP próprio (sem framework) e WebSocket (`ws`) para as salas | `server/index.js` (~1.050 linhas), `server/multi/hub.js` |
| Banco | SQLite via sql.js (WASM, sem compilação nativa), salvo em disco com `db.flush()`; 19 migrations; cartas imutáveis (trigger) | `server/db/` |
| Interface | SPA em JS puro, helper `el()`, rotas `#/<esporte>/<aba>`, CSS próprio (base, packs, squad) | `public/js/*.js` (~16 mil linhas com o servidor), `public/css/` |
| Dependências | Só 3 de produção: `sql.js`, `ws`, `electron-updater`. Opcionais (só para recorte de fotos): `sharp`, `onnxruntime-node` | `package.json` |
| Testes | `npm test` (node:test, **192 testes**), `npm run test:e2e` (Playwright, **23 passos**), `test:visual`, `test:load`, `revelacoes` (capturas de cada raridade) | `tests/`, `scripts/` |

### Sistemas de jogo (o que existe de fato)
- **Moedas:** **saldo separado por esporte**. `user_progress(user_id, sport, coins, xp, level)` tem uma linha para futebol e outra para basquete. **Não existe histórico de transações:** 20 chamadas a `addCoins` espalhadas pelos serviços, sem registro de origem.
- **Progressão:** XP e nível por esporte, missões diárias e semanais (com troca), conquistas, títulos e coleções por time, nação, liga e raridade (as grandes pagam por etapas).
- **Raridades e cartas:** futebol com raridades próprias (`football.rarities.json`) e basquete com 16 tiers (`basketball.tiers.json`). As cartas são "estimadas pelo modelo KJH" a partir de dados públicos (Wikidata) e marcadas como tal. Artes importadas pela extensão ficam por cima.
- **Importação:** extensão de Chrome (`ferramentas/extensao-cartas`) + `minhas-cartas/`.
  - O jogo liga cada imagem ao jogador pelo nome.
  - O `cartas.csv` dá o overall, o nome da versão e, desde a parte 33, a posição.
  - **A arte não cria carta:** só "veste" a carta estimada que já existe. Por isso aparece "Ouro · Base" numa carta "Destino à Glória".
- **Simulação:** futebol com gols por minuto, cansaço, substituições e lesões; basquete posse a posse, com faltas, cansaço e rodízio. Fórmulas separadas por esporte (`server/squad/football.js`, `basketball.js`).
- **Draft:** futebol estilo MADFUT (capitão, formação, química); basquete sem química (overall + equilíbrio perímetro/garrafão/defesa).
- **Fatal:** 1 contra 1, com categorias por carta, contra a IA e entre amigos (`server/game/fatal.js`, `server/multi/rooms.js`).
- **Multiplayer:** o servidor de quem hospeda é a autoridade. Tem salas (Draft e Fatal), convite, espectador, chat com moderação, revanche, trocas com contraproposta e prazo, e tempo por jogada.
- **Áudio:** **sintetizado por osciladores** (WebAudio, classe `Sfx` em `public/js/packfx.js`), sem arquivos de som, controle de volume nem música.
- **Animação:** CSS e um canvas de partículas próprio (`packfx.js`, ~700 linhas). Respeita `prefers-reduced-motion`. Existe a "abertura rápida".

### Problemas encontrados (P0 = urgente … P3 = depois)

| # | Pri. | Onde | Hoje | Causa provável | Impacto | Proposta | Complex. | Risco |
|---|---|---|---|---|---|---|---|---|
| 1 | **P0** | `server/images/cardart.js`, `cards` | Carta com arte "Destino à Glória 84" aparece como "Ouro · Base 83" | A arte só veste a carta estimada; o tipo e o overall da imagem não viram dado | O jogador vê uma carta e o jogo usa outra | Arte importada cria uma **versão de carta própria** (overall, tipo e posição do CSV), sem tocar na estimada | G | Médio: precisa de regra para atributos (ver §7) |
| 2 | **P0** | `user_progress.coins` | Duas carteiras e nenhum histórico | Desenho inicial por esporte | Briefing pede moeda única; sem histórico não dá para auditar | Carteira única + livro de transações (§6) | M | Alto se mal migrado: plano não destrutivo em §6 |
| 3 | **P1** | `public/css/packs.css`, `packs.js` | Embalagens com a mesma silhueta, gradiente e borda laranja repetida | Uma forma CSS com cor trocada | Categorias se distinguem só pela cor | Sistema de embalagem por família (§4) | M | Baixo |
| 4 | **P1** | `public/js/packfx.js` | Sons sintetizados, agudos e sem controle | Osciladores no lugar de arquivos | Soa artificial; sem volume ou mudo | Sistema de áudio com canais e volumes salvos, sons licenciados (§9) | M | Baixo |
| 5 | **P1** | `server/index.js` | Sem Content-Security-Policy | Nunca configurada | Menos defesa contra script injetado (as artes são de terceiros) | CSP restrita (`default-src 'self'`) | P | Baixo: conferir estilos inline |
| 6 | **P1** | listas de cartas | A grade carrega a imagem importada em tamanho cheio | Não existe miniatura | RAM e tempo de rolagem com milhares de cartas | Miniaturas geradas à parte (original intacto) e lista virtualizada | M | Baixo |
| 7 | **P1** | interface geral | Muitos "cartões" iguais com borda e brilho, cara de painel | Componentes cresceram sem um design system | O briefing chama de "dashboard SaaS" | Design system + menu novo (§4) | G | Médio: muitas telas |
| 8 | **P2** | `server/squad/basketball.js` | Basquete sem bônus de dupla, tema ou era | Química removida em 15/12; nada no lugar | Pouca profundidade na montagem | Dynamic Duos e bônus complementares (§7) | M | Médio: balanceamento |
| 9 | **P2** | `server/game/fatal.js` | Fatal usa as mesmas categorias nos dois esportes | Uma regra para os dois | Basquete raso no Fatal | Categorias próprias do basquete (§8) | M | Baixo |
| 10 | **P2** | `cardart.js` | Sem relatório de integridade (overall da imagem diferente do da carta, duplicadas, imagem corrompida) | Importação focou em ligar nome → jogador | Erros só aparecem jogando | Relatório na tela Artes + validação antes de gravar | M | Baixo |
| 11 | **P2** | `server/index.js` (`startServer`) | Ao hospedar, escuta em `0.0.0.0` (toda a rede local) | Necessário para jogar com amigos em casa | Visível para a rede, sem HTTPS | Já há PIN, limites por IP e ações "só no computador que hospeda". Proposta: avisar ao hospedar e permitir só a rede local | P | Baixo |
| 12 | **P3** | código | `setStat` repetido em 6 serviços; regras e SQL juntos nos serviços | Crescimento incremental | Manutenção | Extrair economia e estatísticas para serviços próprios (já planejado em §6) | M | Baixo com os testes existentes |
| 13 | **P3** | tela de cartas | O filtro "posição" usa a do banco, não a da carta | A posição pela carta chegou depois (parte 33) | Pequena inconsistência | Usar a posição efetiva | P | Baixo |

**Segurança do Electron (conferido):**
- já seguro: `contextIsolation: true`, `sandbox: true`, `nodeIntegration: false`, sem preload;
- links externos abrem no navegador; a navegação para fora do jogo é bloqueada;
- o SQL é parametrizado. A única interpolação (`artOnlyClause`) usa um esporte validado por regex e nomes de coluna fixos;
- falta a CSP (item 5).

### Imagens enviadas por você (o que cada uma mostra)
- **Loja de pacotes do basquete:** mesma silhueta em todos os pacotes, borda laranja à esquerda repetida em cada caixa, nome do pacote duplicado (na arte e embaixo), botão "Abrir" apagado parecendo desativado → itens 3 e 7.
- **Pacote de escolha:** a caixinha "OK/Cancelar" era o `confirm()` do Windows → **já corrigido na parte 34** (janela do jogo).
- **Detalhe da carta (Renato Veiga):** "Ouro · Base" e overall 83 com arte de 84 "Destino à Glória" → item 1.
- **Opções do draft (PG):** alas como opção de armador → **corrigido nas partes 32–33** (posição natural e posição pela carta).
- **Pasta do programa vazia:** as fotos ficam em `%APPDATA%` → **corrigido na parte 34** (caminho e botão "Abrir pasta" na tela Artes).
- **Gravações:** nenhuma chegou nesta conversa. Se mandar, analiso as animações a partir delas.

## 2. Identidade visual — seis propostas
Detalhes e aplicações em `brand/propostas/index.html`. Resumo:

| | Proposta | Ideia | Força | Cuidado |
|---|---|---|---|---|
| A | Monograma DR | R dentro do contraforma do D, inclinado 8° | Muito legível em 16 px; vira ícone e moeda sem esforço | Monogramas de letra são comuns; o diferencial está na perna do R apoiada no D |
| B | Wordmark | "DRAFT" cheio + "RIVALS" em contorno, cortados por uma diagonal | Assinatura forte em telas grandes e embalagens | O símbolo reduzido (D R) é o mais fraco das seis |
| C | Rivalidade | Círculo partido ao meio com metades deslizando (face-off) | Abstrato, funciona sem esporte; as duas cores contam a história | Simples demais pode parecer genérico; pede tipografia forte ao lado |
| D | Colecionismo | Silhueta de carta protegida (slab) com gema de "pick" | Liga o jogo ao objeto colecionável | Menos "esportivo" e mais "loja de cartas" |
| E | Editorial esportivo | Tarja inclinada de transmissão com D R vazado e barra de placar | Vira sistema gráfico: títulos, placares, transições | Precisa de disciplina para não virar enfeite em toda tela |
| F | Evolução da atual | As duas lâminas verde/laranja refeitas a 60° e cruzadas | Continuidade com o que você já usa | Herda a leitura "><"; é a menos nova |

**Recomendação:** **A como marca principal** (ícone, moeda, menus) e **E como linguagem gráfica** das telas (títulos, placares, tarjas). Elas combinam porque as duas são inclinadas e de traço firme. A **C** é a melhor alternativa se você quiser algo sem letras.

Nome: mantido **Draft Rivals**. Alternativas só para registro, sem trocar agora: *Rival Draft*, *Pick & Play*, *Rivals Club*.

## 3. Rivals Credits — quatro símbolos
| | Símbolo | Por que | Arquivo |
|---|---|---|---|
| RC 1 | R cortado por duas barras | Lê como moeda (à maneira de € e ¥) | `rc-1.svg` |
| RC 2 | Ficha hexagonal com o corte da marca | Objeto de jogo, empilhável | `rc-2.svg` |
| RC 3 | Emblema serrilhado com RC gravado | Metal cunhado, sem dourado | `rc-3.svg` |
| RC 4 | Ligadura RC | Tipográfica, vira o prefixo "RC 1.200" | `rc-4.svg` |

**Recomendação:** RC 1, se a marca for a A (as duas compartilham o desenho do R), ou RC 3, se você quiser algo "moeda" mais evidente.

## 4. Direção de arte e sistema visual
- **Base neutra:** carbon/graphite/ice. O verde é do futebol e o laranja do basquete. **As duas juntas só onde a rivalidade é o tema** (tela inicial, logo C/F). Duas paletas alternativas na página.
- **Tipografia:** Barlow Condensed (títulos, números, rótulos curtos) + Barlow (texto, atributos, descrições). As duas são OFL e já estão no jogo, sem download. Nada de condensada em parágrafo.
- **Menos efeito:** sem glassmorphism, sem borda colorida em todo contêiner, sem gradiente em todo botão; partícula só na revelação de carta rara. Contêiner = fundo graphite + separação por espaço, não por borda.
- **Menu principal:** vira **tela de jogo**, não painel.
  - Faixa grande da modalidade ativa, com foto/arte e a ação principal (Jogar Draft / Abrir pacote).
  - Atalhos para Coleção, Fatal, Multiplayer e Desafios em tamanhos diferentes, conforme a importância.
  - Troca de modalidade com Tab/Q-E e foco visível. Rascunho de composição na página.
- **Embalagens:** silhueta por **família** (pacote comum, premium, escolha, prêmio de nível/draft), não só por cor.
  - Tipografia grande do nome, faixa de série e textura própria de cada família (linhas, malha, pontilhado).
  - O nome não se repete embaixo; a caixa mostra só preço e ação.
  - Os pacotes também passam a sair das **categorias reais das suas cartas** (ex.: "Nebulosa", "Destino à Glória"), item 1.
- **Cartas importadas:** preservadas inteiras (proporção, cores, transparência), sem recorte nem moldura por cima. Isso já vale hoje e continua.

## 5. Futebol × basquete
| | Futebol (MADFUT / FUT) | Basquete (MyTEAM / 2KDB) |
|---|---|---|
| Qualidade | Overall da carta | **Overall original da carta** (nunca substituído) |
| Montagem | Formação, posição e posição secundária, química por clube/liga/nação | 5 posições (PG–C) + secundárias, **sem química** |
| Bônus | Química, PlayStyles quando houver dado | **Dynamic Duos** (principal) + Theme/Era/Franchise opcionais (§7) |
| Simulação | Gols por minuto, cansaço, subs, lesões (existe) | Posse a posse, arremesso, rebote, defesa, faltas, rodízio (existe) |
| Fatal | Ataque, defesa, controle, passe, velocidade, físico | Finalização, arremesso, criação, defesa de perímetro, defesa interior, rebote, atletismo (§8) |
| Desafios | SBC (já existem) | Lineup Challenges (novos) |

## 6. Economia: Rivals Credits e migração
**Hoje:** dois saldos (`user_progress.coins` por esporte), sem histórico.

**Proposta técnica:**
- **Tabelas novas** (nada é apagado):
  - `wallets(user_id, balance CHECK ≥ 0)`;
  - `wallet_tx(id único, user_id, amount, kind, ref, sport, created_at)`, com `UNIQUE(user_id, kind, ref)` para impedir crédito duplicado (ex.: o mesmo prêmio duas vezes).
- **Um serviço só** (`economy.credit/debit`) dentro de transação SQLite. Os 20 `addCoins` passam por ele, e preço e prêmio são conferidos no servidor.
- **Migração não destrutiva:**
  1. cópia de segurança automática do banco antes;
  2. `wallets.balance = futebol + basquete` de cada perfil;
  3. dois lançamentos `migracao:futebol` e `migracao:basquete` no histórico;
  4. `user_progress.coins` fica como estava (só leitura, como registro) e o jogo passa a usar a carteira.
  - Se algo falhar, a migration volta atrás e o banco antigo continua valendo.
- **Ajuste de preços (decisão sua):** somar os saldos dobra o poder de compra de quem jogava os dois. Opções:
  - **(a) somar e manter os preços:** ninguém perde nada; recomendado, já que o jogo é entre amigos e sem dinheiro real;
  - **(b) somar e reajustar preços e prêmios** para uma moeda só.
- **Testes:** saldo nunca negativo, crédito repetido ignorado, migração de um banco antigo de verdade (cópia do e2e) e trocas entre amigos com o mesmo saldo.

## 7. Dynamic Duos (proposta para balanceamento)
- **Fonte:** o 2KDB e as cartas trazem as duplas oficiais por versão de carta. Elas vêm do `cartas.csv`, se a lista mostrar essa coluna; **não vou presumir duplas oficiais**.
  - Duplas criadas pelo Draft Rivals ficam numa tabela à parte, com o selo "Dupla Draft Rivals".
  - Os exemplos do briefing (Kobe–Shaq, Jordan–Pippen…) entram como duplas Draft Rivals até haver dado oficial.
- **Regra:**
  - ativa quando os dois jogadores estão **em quadra ao mesmo tempo** (titulares ou no rodízio);
  - efeito: **+3 em 3 atributos ligados ao papel da dupla** (ex.: arremesso de 3 e criação para dupla de armadores);
  - **o overall não muda** e os atributos originais ficam guardados.
- **Limites:** cada jogador em no máximo 1 dupla ativa; no máximo 2 duplas ativas por time; o atributo fica limitado a 99.
- **Complementares (opcionais, menores):**
  - Theme: 3 cartas da mesma coleção dão +1 em 2 atributos;
  - Era: 3 jogadores da mesma década dão +1 em 2 atributos;
  - Franchise: desligado por padrão.
  - **Teto: +5 no total por atributo, somando tudo.** Assim não vira química disfarçada.
- **Tela:** atributo original e modificado lado a lado, e o selo da dupla ativa na quadra.
- **Antes de ligar:** simulação de 1.000 jogos para mostrar o ganho de vitória de um time com e sem dupla. A meta é algo entre +3 e +6 pontos percentuais, não decisivo.

## 8. Fatal do basquete (resumo)
- **Categorias:** Finalização, Arremesso, Criação, Defesa de perímetro, Defesa interior, Rebote, Atletismo. Cada uma é a média dos atributos 2K correspondentes.
- **A regra do jogo continua:** quem escolhe a categoria, a carta escondida, o tempo por jogada e a desistência/W.O.
- **Empate:** vence o maior overall; se ainda empatar, a rodada não conta.

## 9. Áudio e movimento (direção)
- **Áudio:** arquivos curtos e licenciados no lugar dos osciladores.
  - Fontes: Kenney (CC0) e Freesound (só CC0/CC-BY, com o crédito listado).
  - Canais com volume próprio e salvo: geral, música, efeitos e interface, mais o modo mudo.
  - Normalização em −16 LUFS e no máximo 3 sons ao mesmo tempo.
  - Nenhum som estridente em recompensa aleatória.
  - **Howler.js não é necessário:** o WebAudio já existe e um gerenciador próprio de ~150 linhas resolve.
- **Movimento:** entrada de tela de 180–240 ms, modal de 160 ms, sem rotação nem "3D" falso, partícula só na carta rara.
  - Opções: "movimento reduzido", "sem animações decorativas" e "qualidade gráfica".
  - **Sem GSAP, Motion, Pixi ou Three por enquanto:** o que existe em CSS e canvas basta e pesa menos.

## 10. Roadmap priorizado
| Fase | Conteúdo | Complexidade | Depende de |
|---|---|---|---|
| 0 | Auditoria (esta entrega) | — | — |
| **1** | Escolha do logo, da moeda e da paleta; versão final em contorno; ícone do app | P | **sua aprovação** |
| **2a** | **Carta própria a partir da arte importada** (tipo, overall e posição do CSV) + **pacotes pelas categorias reais** | G | — (pedido seu anterior; não depende do logo) |
| 2b | Design system, menu principal, carteira, embalagens novas, coleção e perfil | G | Fase 1 |
| 3 | Áudio novo, movimento, configurações de acessibilidade | M | 2b |
| 4 | Rivals Credits: carteira única, histórico, migração | M | aprovação do §6 (preços) |
| 5 | Dynamic Duos, Fatal do basquete, revisão do draft | G | aprovação do §7 |
| 6 | Coleção 2.0 (álbum, comparador, favoritos, lista de desejos) | G | 2b |
| 7 | Multiplayer 2.0 + um modo novo de cada vez (sugestão: Rivals Championship primeiro) | G | 4, 5 |
| 8 | CSP, miniaturas e virtualização, métricas antes e depois, testes em 1366/1920/2560/ultrawide | M | contínuo |

## 11. Dependências
- **Nenhuma nova é necessária nas fases 1–4.**
- Possíveis depois, com avaliação de licença e tamanho:
  - um virtualizador de lista (ou próprio, ~100 linhas);
  - os arquivos de som (assets, não bibliotecas).
- As skills de design citadas no briefing ficam como referência de leitura. O projeto já tem `frontend-design` e `ui-ux-pro-max` disponíveis, então não é preciso instalar mais nada para esta fase.

## 12. Riscos
1. **Migração da moeda:** risco de perder saldo. A mitigação é cópia de segurança, migration transacional, saldos antigos guardados e teste com banco real.
2. **Cartas a partir da arte:** os atributos da versão especial não existem nos dados.
   - Opção segura: a versão usa os atributos estimados da carta base, ajustados ao overall da arte, com o selo "estimado".
   - Opção melhor: a extensão lê os atributos da página da carta. Exige conferir os termos do 2KDB e do futbin, que não consegui ler daqui (§ parte 32).
3. **Termos dos sites de cartas:** o 2KDB e o futbin bloqueiam acesso automático. O fut.gg proíbe explicitamente (parte 32). O modo automático da extensão fica por sua conta, depois de você conferir os termos.
4. **Tamanho da reforma visual:** mexe em quase todas as telas. A mitigação é fazer por fases, com capturas antes e depois e o e2e em cada uma.
5. **Balanceamento das duplas:** pode desequilibrar o draft. A mitigação é simular antes de ligar e manter tudo configurável em JSON.

## 13. O que preciso de você
1. **Logo:** qual proposta (ou combinação: a recomendação é A + E).
2. **Moeda:** qual símbolo RC (recomendação: RC 1 com a marca A).
3. **Paleta:** a do briefing ou uma das alternativas.
4. **Economia:** somar os saldos mantendo os preços (a) ou reajustar (b).
5. **Cartas a partir da arte:** atributos estimados ajustados (seguro, já dá para fazer) ou leitura dos atributos pela extensão (depende de você conferir os termos dos sites).
