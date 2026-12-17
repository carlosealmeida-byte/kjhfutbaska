> **17/12/2026 — rebranding:** o plano atualizado está em [docs/rebranding/ENTREGA_1.md](rebranding/ENTREGA_1.md) (§10, roadmap priorizado).

# Roadmap técnico

Cada fase só termina quando **todos** os critérios de conclusão estiverem atendidos, os testes automatizados passarem e o `DEVELOPMENT_STATUS.md` estiver atualizado. Interface pronta não conta como funcionalidade pronta.

## Viabilidade por funcionalidade

| Funcionalidade | Viável? | Observação |
|---|---|---|
| Jogadores reais de futebol e NBA (milhares) | Sim | Wikidata (CC0). Ver [DATA_SOURCES.md](DATA_SOURCES.md). |
| Fotos autorizadas | Sim, parcial | Commons cobre cerca de 90% dos jogadores testados. Os demais usam o visual sem foto, nunca a foto de outra pessoa. |
| Overall/atributos **oficiais** EA/2K por coleta automática | **Não** | Nenhuma fonte tem API pública documentada. As bases comunitárias bloqueiam robôs (ver [DATA_SOURCES.md](DATA_SOURCES.md#nba-2k-myteam--bases-avaliadas)). Não contornamos proteções. |
| Cartas 2K MyTEAM com overall, atributos e badges **originais**, por importação CSV/JSON | **Sim** (Fase 3) | Os valores importados são preservados sem alteração, com fonte, classe (oficial 2K × comunitária), data e versão do jogo. Vários registros por jogador. O modelo KJH só cobre quem não tem carta importada e é sempre marcado como estimado. |
| Estatísticas reais de temporada | Opcional | Exige chave grátis do usuário (API-Football / balldontlie). |
| Catálogo de raridades e tiers configurável | Sim | Pronto na Fase 1. |
| Visual próprio das cartas | Sim | CSS/SVG original, sem arquivos dos jogos. |
| Multiplayer LAN/internet sem serviço pago | Sim | Servidor próprio + WebSocket. A internet depende de VPN grátis ou porta aberta no roteador. |
| Instalador Windows | Sim | GitHub Actions com runner Windows. |

## Fases

### Fase 1 — Arquitetura e banco de dados ✅
Entregas: decisão de stack, schema com todas as entidades, migrations, adaptador SQLite com persistência atômica, catálogos configuráveis, repositórios base, servidor HTTP mínimo, testes e documentação.

Critérios de conclusão:
- [x] Todas as entidades da seção 12 existem no schema.
- [x] Migrations versionadas e idempotentes.
- [x] Dados persistem em disco entre execuções (teste).
- [x] Cartas imutáveis, vários cards por jogador e esportes isolados (testes).
- [x] 42 raridades de futebol e 16 tiers de basquete configuráveis, sem sobrescrever edições (testes).
- [x] Origem e histórico de alterações dos jogadores (testes).
- [x] Usuários com PIN em hash e progressão separada por esporte (testes).
- [x] Servidor responde `/api/health` usando o banco (teste).

### Fase 2 — Importadores e atualização ✅
Entregas: importador Wikidata (futebol: ligas configuráveis; NBA: 30 franquias; lendas), nações, ligas e times, importação incremental com `change_log`, detecção de novos jogadores e de transferências, desativação de quem saiu, download de fotos do Commons com licença, autor, versão, hash, cache e miniatura, importador CSV/JSON, atualização manual (comando/API) e automática (agendada, configurável), seed offline empacotado (snapshot CC0 versionado no repositório, **sem fotos**).

Critérios:
- [x] Importação real de pelo menos 8 ligas de futebol e de toda a NBA, com contagens registradas em `sync_runs`. *(Futebol: 16 ligas, 304 times, 7.540 jogadores atuais + 126 lendas. NBA: 30/30 elencos, 524 atuais + 128 lendas. 10/12/2026.)*
- [x] Reimportar sem mudanças gera 0 alterações. Uma alteração simulada aparece no `change_log`. *(Seed reaplicado: 7.666 inalterados; teste de transferência.)*
- [x] Jogador que sumiu da fonte é desativado, não apagado. As cartas continuam. *(Teste.)*
- [x] Toda foto tem licença e autor gravados. Foto sem licença reconhecida é rejeitada (teste).
- [x] Funciona offline com o seed versionado. *(Banco vazio + `npm start` sem rede aplica `seed/`.)*
- [x] Testes com respostas simuladas da API (fixtures sintéticas no formato do SPARQL, do Commons e do wikitexto), sem depender da internet na CI.

### Fase 3 — Sistema de cartas e raridades ✅
Entregas: modelo KJH de overall (futebol e basquete) com pesos configuráveis por posição, atributos estimados (21 no basquete) e badges, geração das cartas base por temporada, geração de versões especiais por promoção (regras configuráveis: elegibilidade, bônus, quantidade), lendas (Ídolo/Herói), versões de tier no basquete, Evoluções (elegibilidade, requisitos, níveis, histórico).

**Importação de cartas com ratings originais (prioridade no basquete).** Pedido de 10/12/2026: não limitar o basquete a atributos calculados.
- Importador de **cartas** por CSV e JSON (o de jogadores da Fase 2 só traz identidade): nome, overall original, posição principal e secundária, tier/raridade, série ou promoção, os 21 atributos, badges com nível, altura/peso/envergadura e a imagem da carta (só com permissão declarada).
- Mapeamento configurável de colunas, para aceitar exportações de formatos diferentes sem mudar código.
- Valores importados de fonte identificada são **gravados como vieram**: nada é recalculado nem "corrigido" pelo modelo.
- Cada carta registra a fonte (`data_sources`), a classe da fonte (`official`: publicado pela 2K; `community`: bases de fãs; `user`: digitado pelo usuário; `project`: estimado pelo modelo KJH), a data de atualização na fonte, a data de importação, a versão do jogo (ex.: `2K27`) e o id do registro na fonte.
- Várias cartas do mesmo jogador (raridades, séries e atributos diferentes) convivem. Uma reimportação cria nova versão quando os valores mudam e nunca sobrescreve a carta antiga.
- Ligação carta → jogador real por nome + data de nascimento/altura/franquia, com fila de revisão para casos ambíguos. Nunca se liga uma carta à pessoa errada só pelo nome.
- A interface mostra a origem em toda carta ("Oficial 2K", "Comunidade: <fonte>", "Estimado pelo modelo KJH"). Dado estimado nunca aparece como rating oficial.
- Futebol: o mesmo importador atende cartas no formato EA FC (quando o usuário tiver os dados), com os 6 atributos principais.

Critérios:
- [x] Fórmula documentada e reproduzível (mesma entrada = mesma carta). *([RATING_MODEL.md](RATING_MODEL.md) + teste.)*
- [x] Distribuição de overall validada por teste (percentis). *(Seed real do basquete: mediana 73, p99 87. Futebol medido: mediana 70, p99 87.)*
- [x] Jogador pode ter várias versões, e nem todo jogador tem todas. *(Base, revisão, promoção, evolução e importadas; promoções só para os selecionados.)*
- [x] Nova temporada não altera as cartas antigas (teste).
- [x] Evolução cria uma nova carta, preserva a original e registra o histórico (teste).
- [x] Importação de cartas por CSV e JSON preserva overall, atributos e badges originais, com fonte, classe, data e versão do jogo (teste).
- [x] Mesmo jogador com várias cartas importadas (raridades/séries diferentes) e reimportação que versiona sem sobrescrever (teste).
- [x] Dado oficial, comunitário e estimado aparecem separados na API (teste). *Na carta visual: feito na Fase 4 (selo na carta e quadro de origem no detalhe).*

Fora desta fase (registrado no status): imagem da carta importada (não importamos imagens da 2K/EA), interface de revisão e cadastro (Fase 4), métricas reais das Evoluções (Fases 6–8), rotas de Evolução do usuário (junto com login na interface, Fase 5).

### Fase 4 — Visual das cartas
Entregas: componente de carta com materiais por raridade e tier (metal, holográfico, gema, cósmico, pixel, magma, pérola, kintsugi...), efeitos (brilho que segue o mouse, partículas, animação de entrada), foto integrada à composição (máscara, duotone, camadas; avaliar remoção de fundo offline — ver [PACK_OPENING_SPEC.md §5.3](PACK_OPENING_SPEC.md)), fallback sem foto, crédito da imagem, layouts distintos para futebol e basquete. Perfis de efeito por raridade (`reveal-profiles.json`) usados depois pela abertura de pacotes. Tela de seleção de esporte. Galeria de raridades.

Critérios:
- [x] Todas as 58 raridades/tiers com visual próprio (capturas por teste Playwright). *`npm run test:visual`: 58 capturas, 58 perfis próprios, nenhuma imagem idêntica. Depois da Fase 4, a galeria passou a 90 modelos (catálogo `card-styles.json`), também capturados sem duplicatas.*
- [ ] 60 fps na coleção com 200 cartas (medição). *Medido sem GPU (SwiftShader): 60 parado, 59–60 com mouse, 49–56 rolando uma tela por vez. Refazer no Windows com GPU.*
- [x] Nenhum arquivo gráfico de terceiros. *Teste: `public/` só com html/css/js/json/svg próprios, sem fontes ou imagens externas; fotos só do Commons com crédito.*

### Fase 5 — Pacotes e coleções
Entregas: pacotes de futebol (9) e de basquete (11) configuráveis, probabilidades públicas na interface, garantias, regras de duplicata, histórico, cartas novas destacadas, moedas, venda rápida, coleção com filtros, faltantes e % por raridade. **Abertura cinematográfica** conforme [PACK_OPENING_SPEC.md](PACK_OPENING_SPEC.md): apresentação → antecipação na cor da raridade → ruptura → raridade → pistas (nação/liga/clube) → jogador → grade de resultado; perfis de efeito independentes por raridade/tier; pular, abertura rápida e rever; pacote de escolha ("pick").

Critérios:
- [x] Teste estatístico: 10.000 aberturas dentro de ±2% das probabilidades declaradas. *`tests/packs.test.js`, os 20 pacotes.*
- [x] Garantias respeitadas em 100% das aberturas (teste). *2.000 aberturas por pacote com garantia.*
- [x] Abertura é atômica (moedas + cartas + histórico) e acontece no servidor antes da animação. *Teste com falha simulada no meio.*
- [ ] Todos os critérios da seção 7 de [PACK_OPENING_SPEC.md](PACK_OPENING_SPEC.md). *Faltam capturas por raridade e 60 fps com GPU.*

### Fase 6 — Draft de futebol e Squad Builder
Formações, escolha de capitão e de jogadores, química (clube/liga/nação, com bônus de lendas configurável), overall do time, reservas, simulação de partidas contra IA e pontuação. Fluxo de referência observado no vídeo: [PACK_OPENING_SPEC.md §6](PACK_OPENING_SPEC.md).

Critérios:
- [x] 8 formações, capitão (5 opções) e escolha por posição (1 de 5), tudo sorteado no servidor com semente e opções gravadas (teste).
- [x] Química clube/liga/nação com regras de raridade configuráveis e overall do time (testes da fórmula).
- [x] Partida simulada reproduzível; o time mais forte vence bem mais (400 jogos, teste); mata-mata com pênaltis; reservas entram.
- [x] Prêmio pago uma vez, no fim do draft; cartas do draft fora da coleção (teste).
- [x] Squad Builder com a coleção: só cartas do jogador, sem jogador repetido, amistosos com limite diário de prêmio (teste).
- [ ] Química por ligação entre vizinhos e lendas com clube/liga (ver DEVELOPMENT_STATUS).

### Fase 7 — Draft de basquete e Squad Builder
Quinteto + reservas por posição, equilíbrio (perímetro/garrafão/defesa), química, simulação e pontuação.

Critérios:
- [x] Quinteto (PG, SG, SF, PF, C) com posições compatíveis, 5 reservas e química franquia/conferência/nação (testes).
- [x] Equilíbrio perímetro/garrafão/defesa a partir dos atributos (teste).
- [x] Jogo simulado posse a posse, reproduzível, sem empate (prorrogação), box score que bate com o placar, rodízio com os reservas (testes).
- [x] Draft com playoffs contra a IA e prêmio; Meu time com a coleção e amistosos (testes).
- [ ] Reservas obrigatórios por posição (ver DEVELOPMENT_STATUS).

### Fase 8 — Fatal e Desafios
Fatal (comparação de atributos) para futebol e basquete (pontos, rebotes, assistências, roubos, tocos, 3PT). Desafios (SBC) com requisitos de clube/franquia, temporada, nacionalidade, limite de overall e atributos. Recompensas.

Critérios:
- [x] Fatal contra a IA nos dois esportes, com categorias dos atributos da carta (basquete: pontos, rebotes, assistências, roubos, tocos, 3PT como médias de atributos, identificadas assim), mão da IA escondida, semente reproduzível e prêmio com limite diário (testes).
- [x] Desafios com requisitos de clube/franquia, liga/conferência, nação, temporada, overall (grupo, mínimo, máximo) e atributo; entrega atômica que tira as cartas e paga (testes).
- [x] Cartas do Meu time, bloqueadas, de outra pessoa ou repetidas são recusadas (testes).
- [x] Pacotes de recompensa guardados, abertos uma vez só e de graça (testes).
- [ ] Desafios com prazo e grupos de desafios; requisito de química e de raridade (ver DEVELOPMENT_STATUS).

### Fase 9 — Multiplayer
Servidor WebSocket: salas com código, participantes, limite, prontidão, início. Draft multiplayer com seed comum e ranking. Fatal multiplayer. Trocas (oferta, aceite, recusa, confirmação, histórico, transação atômica). Reconexão com `state_version`, tolerância a desconexão e persistência das partidas. Documentação LAN/internet.

Critérios:
- [x] Teste com 4 clientes simultâneos: criar sala, entrar, pronto, jogar, terminar (`tests/multi.test.js`, Draft de sala com 4 WebSockets até o ranking).
- [x] Cliente desconectado reconecta e recebe o estado correto (teste com versão antiga + reinício do servidor conferido no navegador).
- [x] Troca concorrente não duplica nem perde cartas (teste: aceites simultâneos da mesma carta, confirmação tripla, carta sumida no meio).
- [x] Jogada inválida é rejeitada pelo servidor (teste: fora da vez, carta fora da mão, categoria inválida, jogada dupla, baralho inválido).

### Fase 10 — Progressão
XP, níveis, missões diárias/semanais, conquistas, coleções temáticas, estatísticas e histórico de partidas.

Critérios:
- [x] XP vem das ações do jogo, com teto diário, e cada nível paga o prêmio uma vez (teste).
- [x] Missões contam só dentro do período e são resgatadas uma vez (teste, inclusive virada de dia e semana ISO).
- [x] Conquistas e coleções de time conferidas no servidor, com resgate único (teste).
- [x] Histórico mostra as partidas de todos os modos (teste com Fatal; telas conferidas no navegador).

### Fase 11 — Testes
Cobertura de ponta a ponta (Playwright) dos fluxos principais, testes de carga nas salas e revisão de segurança (entrada de dados, rede local).

Critérios:
- [x] Fluxos principais percorridos no navegador, clicando na interface, sem erro no console (`npm run test:e2e`: perfil, PIN, pacotes, coleção, Draft, Fatal, desafios, progresso, Draft e Meu time do basquete, sala com dois amigos e troca).
- [x] Muitas salas ao mesmo tempo terminam sem erro e sem inconsistência (`npm run test:load`, e uma versão leve em `npm test`).
- [x] Nenhuma rota devolve erro 500 com entrada malformada; não dá para ler arquivos fora de `public/`, mexer em recursos de outro perfil nem usar a administração pela rede (teste).

### Fase 12 — Empacotamento Windows
Electron + electron-builder no GitHub Actions: instalador NSIS e versão portátil. Dados do usuário em `%APPDATA%`. Atalho "Hospedar para amigos".

Critérios:
- [x] O aplicativo sobe o mesmo servidor do jogo e abre a interface numa janela própria (teste: `--smoke` no app e no pacote gerado).
- [x] Dados do usuário fora da pasta do programa (`%APPDATA%\Draft Rivals`), mantidos entre aberturas e ao desinstalar; importação dos dados do `Jogar Draft Rivals.bat` (teste).
- [x] Modo "só este computador" (127.0.0.1) por padrão e atalho/menu "Hospedar para amigos" (0.0.0.0, porta fixa) (teste).
- [x] Instalador NSIS e versão portátil gerados no GitHub Actions a cada push na main e publicados no link fixo de download.

### Fase 13 — Pendências de jogo
Itens deixados de fora nas Fases 8 a 10, fechados com servidor, tela e testes.

Critérios:
- [x] O Fatal volta com o último baralho válido (teste).
- [x] Uma missão do dia pode ser trocada por dia; há missões próprias do basquete e do futebol (teste).
- [x] Trocas paradas por 48 h expiram e liberam as cartas; contraproposta atômica a partir de uma proposta recebida (teste e e2e).
- [x] O draft de sala encerra sozinho no prazo (teste).
- [x] Salas com chat de texto puro, limitado, e revanche com um clique (teste e e2e).

## Riscos

| # | Risco | Impacto | Mitigação |
|---|---|---|---|
| R1 | Não há ratings oficiais com API livre; bases comunitárias bloqueiam robôs | Sem coleta automática dos ratings 2K/EA | Importação CSV/JSON de cartas preservando os valores originais e a origem (Fase 3); modelo KJH, marcado como estimado, só para quem não tiver carta importada |
| R2 | Commons limita requisições; fotos ausentes ou com licença ambígua | Cartas sem foto | Download lento com cache e SHA-1, só licenças reconhecidas (rejeições registradas), fallback visual |
| R3 | Vínculos no Wikidata desatualizados ou sem data de término | Jogador no clube errado | Elenco atual lido da Wikipédia em inglês (NBA e clubes de futebol), Wikidata como reserva com filtros de data/empréstimo/base; liga atual conferida na infobox só quando ela já está na temporada vigente; `change_log` para auditoria |
| R4 | sql.js mantém o banco em memória e grava o arquivo inteiro | Uso de memória e lentidão com bancos enormes | Adequado até dezenas de MB (dezenas de milhares de cartas). O adaptador é isolado e pode virar `node:sqlite` |
| R5 | Internet exige NAT/porta | Amigos fora da rede não conectam | VPN grátis (Tailscale/ZeroTier) documentada e redirecionamento de porta como alternativa |
| R6 | Instalador Windows gerado a partir do Linux | Executável não testado | Build e teste rápido no runner Windows do GitHub Actions |
| R7 | Nomes de promoções e tiers são marcas de terceiros | Problema de identidade/marca | Nomes originais configuráveis. O campo `reference` só documenta o conceito |
| R8 | Escopo muito grande | Fases incompletas | Critérios objetivos por fase, status sempre atualizado |
| R9 | O repositório no GitHub está **público** | Exposição do projeto | Fotos e dados de usuário nunca são versionados. Recomendado tornar o repositório privado |
