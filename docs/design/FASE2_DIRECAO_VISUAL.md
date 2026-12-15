# Etapa 2 — Direção visual do Draft Rivals (proposta para aprovação)

Status: **conceito "Noite de jogo" e navegação de 6 destinos aprovados** (15/12/2026). Itálico só no futebol e Pixlpin MCP: sem decisão por enquanto (fica como proposto). Logo: **Duelo** escolhido por enquanto (seção 11). Nada aplicado ao jogo ainda; a Etapa 3 aplica.

As telas abaixo são um protótipo (`docs/design/prototipo/fase2.html`). Ele roda dentro do servidor do jogo, com cartas, números e moedas reais de um perfil de teste, e não tem botões ligados.
Para gerar de novo: `npm run prototipo` (salva em `artifacts/prototipo/`).

| Início | Coleção (futebol) | Coleção (basquete) |
|---|---|---|
| ![Início](fase2/home.webp) | ![Coleção futebol](fase2/col-football.webp) | ![Coleção basquete](fase2/col-basketball.webp) |

| Pacote aberto (futebol) | Pacote aberto (basquete) | Logo (3 conceitos) |
|---|---|---|
| ![Resumo futebol](fase2/pk-football.webp) | ![Resumo basquete](fase2/pk-basketball.webp) | ![Logo](fase2/logo.webp) |

As cartas ainda aparecem sem foto ("foto indisponível") porque as fotos virão da sua exportação.

---

## 1. Referências: o que foi visto e o que cada uma ensina

O objetivo é entender os princípios por trás das referências, não copiar artes, logotipos ou composições.

| Referência | Acesso daqui | O que levar para o Draft Rivals |
|---|---|---|
| **EA SPORTS FC 26 (Ultimate Team)** | Site da EA recusou a conexão automatizada; usei a análise pública do novo menu ([RealSport101](https://realsport101.com/article/fc-26s-new-ui-a-deep-dive-into-the-redesigned-ultimate-team-menu), [EA Pitch Notes](https://www.ea.com/games/ea-sports-fc/fc-26/news/pitch-notes-fc26-fut-deep-dive)) | O menu foi reconstruído em volta de um hub "para você" (continuar, novidades, próximos eventos) e mostra os objetivos na própria tela do modo. **Levar:** a Home mostra o que fazer agora, não um índice de tudo. A carta de futebol é limpa, com hierarquia clara (nota > posição > nome > atributos). |
| **MADFUT 26/27** | Capturas da [App Store](https://apps.apple.com/us/app/madfut-26/id6752884808); madfut.gg falhou daqui | Blocos grandes de modo (um toque, um destino), barra fixa de moedas no topo, tipografia condensada pesada e itálica, pacote como evento. **Levar:** poucos alvos grandes e a sensação de abrir pacote. **Não levar:** o neon roxo/teal, a moldura hexagonal e qualquer arte deles. |
| **NBA 2K MyTEAM** | [nba.2k.com](https://nba.2k.com/2k27/features/myteam/) abriu; leitura também do [Courtside Report](https://nba.2k.com/2k26/courtside-report/myteam) | 2K27 diz que tudo foi "streamlined so everything you need is right at your fingertips". Tipografia condensada em caixa alta e reta (sem itálico), preto profundo, um acento quente, piso de arena; telas de escolha ("pick") com contorno da seleção. **Levar:** a personalidade do basquete, mais pesada, reta e de arena. |
| **Sua imagem de referência** | Anexo da conversa | Estádio à noite com a luz caindo sobre a carta; carta grande no centro; tela de escolha com contorno. **Levar:** refletor de cima e piso escuro, e a carta como única coisa iluminada. |
| **Dribbble** | [dribbble.com](https://dribbble.com/search/sports-card-game) abriu | Os conceitos de eFootball (Flatstudio) usam fundo neutro, fotos grandes de jogadores em blocos retangulares e **um** acento forte; os "pack opening" mais curtidos põem o pacote ou a carta sozinhos no centro com luz de palco. **Levar:** um acento por esporte e blocos grandes sem enfeite. **Cuidado:** muitas peças lá são exatamente o "IA slop" que você quer evitar (brilho em tudo, gradiente em tudo). |
| **Pixlpin** | [pixlpin.com](https://pixlpin.com/) abriu (364 telas de jogos) | Biblioteca de telas reais. Serve para consultar padrões de navegação, abas e listas. |
| **60fps.design** | [60fps.design](https://60fps.design/) abriu | Animações de interface de apps iOS. **Levar:** a regra do site de que movimento tem gatilho, início, meio e assentamento. Toda animação do Draft Rivals deve ter motivo: revelar, confirmar ou recompensar. |
| **Awwwards** | Recusou a conexão automatizada daqui | Não analisado. Posso olhar telas específicas se você mandar os links. |
| **Designspells** | Bloqueia robôs com uma checagem de segurança; não contornei | Não analisado. Mesmo caso: mande links de detalhes específicos. |
| **Mobbin** | Biblioteca exige login; as categorias de jogos e esportes dão "página não encontrada" sem conta | Só as telas de amostra da página inicial (apps genéricos). Não serviu para jogos. |
| ~~Scrolltide~~ | Domínio estacionado | Descartado, como você pediu. |
| ~~2kdb / futbin~~ | — | Não são referência de design: são só fonte das fotos das cartas (pela extensão). |

### IAs de UI/UX (MCP)

| Ferramenta | Custo | Situação |
|---|---|---|
| **Pixlpin MCP** | Página diz "Start free" (limites do plano grátis não verificados) | Conecta a IA às 77 mil telas da Pixlpin. Precisa de conta sua; eu não crio conta por você. Se quiser, crie a conta e a gente liga no `.claude/settings.json`. |
| **Mobbin MCP** | Exige conta (anunciado no 60fps como patrocinador) | Não testado: sem conta não dá para ver o plano. |
| **60fps MCP** | US$ 29/mês | Fora: a regra do projeto é não depender de serviço pago. Além disso, gera código SwiftUI (iOS), que não serve para o nosso app em JS. |
| **UI/UX Pro Max, frontend-design, web-design-guidelines** | Grátis, já instalados (Etapa 8) | Usados nesta proposta: paleta, tipografia e a checagem contra "IA slop". |

---

## 2. Conceito: "Noite de jogo"

Uma marca e dois palcos. O Draft Rivals é um lugar escuro e neutro, e a luz só cai na carta. Cada esporte tem o seu palco:

- **Futebol: Estádio.** Refletor branco-esverdeado, verde de gramado como único acento, linhas finas de campo. Títulos em **itálico** condensado (movimento, velocidade). Cortes em ângulo nos botões e blocos.
- **Basquete: Arena.** Preto mais quente, laranja de quadra como único acento, linhas de quadra. Títulos **retos** em caixa alta, mais pesados. Blocos retos com filete lateral grosso.

O que une os dois é a mesma grade, a mesma barra de navegação, as mesmas fontes e a mesma regra de luz. Só mudam o acento, o ângulo e a postura dos títulos.

### Regras (para não virar "IA slop")

1. **Uma luz por tela.** Só a carta principal recebe luz (refletor + sombra no piso). Nada de brilho em botão, texto ou borda.
2. **Gradiente só em luz.** Refletor e piso. Botões, blocos e textos têm cor sólida (o único texto em gradiente atual, o título da Home, sai).
3. **Sem cartão dentro de cartão.** Seções são separadas por espaço e por filetes de 1px, não por caixas com sombra.
4. **Raio não é uniforme.** As cartas têm o próprio recorte; botões e blocos do futebol têm corte em ângulo; os do basquete são retos; só avatar e indicadores são redondos.
5. **Um acento por esporte.** Verde no futebol, laranja no basquete. Dourado só para moedas e recompensas.
6. **Texto curto.** Um rótulo por bloco e números em fonte tabular. Explicações longas ficam nas telas de ajuda.
7. **Ícone só quando ajuda.** Nada de ícone decorativo ao lado de cada título.

---

## 3. Paleta

| Papel | Cor | Uso |
|---|---|---|
| Fundo | `#0A0D12` | Palco (todas as telas) |
| Superfície | `#11151C` | Painel lateral, detalhe |
| Superfície 2 | `#181D26` / `#232A35` | Campos, trilhos de barra |
| Filete | `rgba(255,255,255,.08)` | Separadores |
| Texto | `#EEF1F6` | Principal (contraste 17,2:1 no fundo) |
| Texto suave | `#8A94A6` | Rótulos e secundário (6,4:1 no fundo, 6,0:1 na superfície) |
| Futebol | `#22C58B` | Acento, aba ativa, seleção |
| Futebol, fundo | `#07140F` | Bloco do esporte |
| Futebol, luz | `#E9F7EF` | Botão principal e refletor |
| Basquete | `#FF7A2E` | Acento, botão principal, seleção |
| Basquete, fundo | `#120A05` | Bloco do esporte |
| Recompensa | `#F2C14E` | Moedas, "repetida vira moedas" |
| Erro | `#FF5A6A` | Mantido |

Os tons de verde e laranja quase não mudam em relação aos atuais (`#22C58B` / `#FF8A3D`), para não quebrar o que já usa essas cores.

## 4. Tipografia

- **Display:** Barlow Condensed 800–900, caixa alta. No futebol, **itálico**; no basquete, reto.
- **Texto:** Barlow 500–700.
- **Números:** `font-variant-numeric: tabular-nums` (moedas, notas, contagens não "pulam").

As duas famílias já estão no projeto (licença OFL, arquivos locais, sem dependência nova). O itálico de verdade do Barlow Condensed **não** está incluído: no protótipo, o navegador inclina a fonte reta. Na Etapa 3 a proposta é adicionar só os arquivos woff2 itálicos 800/900 (OFL, mesma origem do `@fontsource/barlow-condensed`), não um pacote npm.

## 5. Navegação

Barra superior fixa com seis destinos: **Início · Futebol · Basquete · Coleção · Social · Perfil**. A carteira fica à direita, sempre visível: cada esporte tem a sua, então cada valor vem com moeda, o número e a legenda "moedas · futebol" / "moedas · basquete" (antes eram só bolinhas coloridas, difíceis de entender).

- **Futebol / Basquete:** o palco do esporte, com as abas que já existem (Pacotes, Time, Draft, Fatal, Desafios, Progresso). Nenhuma é removida.
- **Coleção:** uma entrada só, com seletor Futebol/Basquete (hoje fica dentro de cada esporte).
- **Social:** Amigos, Trocas, Salas e Desafios entre amigos, hoje espalhados.
- **Perfil:** nome, PIN, avatar, estatísticas, ajustes (importar cartas, arte importada ligada/desligada, gerenciar imagens da Etapa 4).
- A aba ativa ganha o sublinhado na cor do esporte; nas áreas neutras, branco.
- Rotas antigas (`#/futebol/colecao` etc.) continuam funcionando e redirecionam.

## 6. Início (Home)

Da esquerda para a direita:

1. **Palco:** "Sua melhor carta", em tamanho grande, com refletor e piso; o nome do jogador em display gigante ao lado. Embaixo, uma ação principal ("Abrir pacote") e uma secundária ("Pacote diário grátis", só quando disponível de verdade).
2. **Coluna lateral:** perfil curto (nome, nível, barra de XP fina), as duas **entradas dos esportes** (Estádio e Arena, cada uma com sua textura de linhas e dois números reais), **últimas cartas** (do histórico real de pacotes) e **atalhos** (Draft, Fatal, Missões, Trocas).

Tudo o que aparece vem de dados reais. Se não houver carta (perfil novo), o palco mostra o pacote diário como destaque, em vez de uma carta inventada.

## 7. Coleção

- Título grande, seletor de esporte e um **álbum por raridade**: "35 de 456", com barra fina. Os números vêm de `by_rarity` (descobertas ÷ total obtível).
- Filtros numa linha: Todas · Novas · Repetidas · Faltando · busca.
- Grade grande (6 por linha em 1440px). Clicar seleciona; não muda de página.
- **Painel de detalhe** fixo à direita: carta grande, atributos na linguagem do esporte (RIT/FIN/PAS… no futebol; ARR/INF/ARM… no basquete), origem do rating ("Estimado pelo modelo KJH", "Oficial" etc.), e as ações "Usar no time" e "Vender".

## 8. Abertura de pacotes

A animação atual (`packfx.js`) continua. A proposta muda o ritmo e o fim:

1. **Pacote no palco:** só o pacote iluminado, fundo apagado.
2. **Sinal da raridade antes da carta:** a cor da luz do refletor indica o melhor tier do pacote (dourado, raro, lendário). É a tensão, sem copiar a "walkout" de ninguém e sem animação de jogador.
3. **Revelação uma a uma**, com efeito proporcional à carta (já existe por material: magma, gelo etc.), e opção "pular" sempre visível.
4. **Resumo** (protótipo acima): a **melhor do pacote** fica grande, à esquerda, com a luz; as outras ficam em grade; cada uma diz se é "Nova" ou "Repetida · vira moedas". A ação principal é "Abrir outro".
5. No basquete, o mesmo fluxo com o palco de arena (luz laranja, títulos retos). Nos pacotes de escolha ("pick"), contorno na cor do esporte sobre as escolhidas.

## 9. O que não muda

- Desenho das cartas (templates, materiais, MyTEAM-pro): a Etapa 2 é sobre as telas em volta.
- Regras de jogo, sorteio, preços e probabilidades.
- Nenhuma funcionalidade sai: Draft, Fatal, Desafios, Trocas, Salas, Missões, Galeria de estilos e importação continuam, só mudam de lugar na navegação.

## 10. Decisões

1. Conceito "Noite de jogo": **aprovado**.
2. Navegação de 6 destinos: **aprovada**.
3. Itálico só no futebol: sem decisão; segue como proposto e pode mudar depois.
4. Pixlpin MCP: sem decisão; não ligado.

A Etapa 3 começa pela Home, depois navegação, telas dos esportes, Coleção e abertura de pacotes, com capturas "antes/depois" de cada uma.

## 11. Logo

O quadrado verde/laranja da barra era provisório. Três conceitos próprios, só com formas geométricas (sem fonte, sem arte de terceiros), testados grandes, com o nome, como ícone em fundo escuro e claro e em 32 px:

- **Corte:** o contorno de uma carta partido por um corte diagonal, verde de um lado e laranja do outro. Dois rivais na mesma carta, e a carta é o centro do jogo. Lê bem pequeno e vira ícone do app.
- **Duelo (escolhido em 15/12/2026, por enquanto):** duas setas frente a frente, verde contra laranja. Forte e simples; o risco é parecer com outros símbolos de "versus", então vale checar antes de registrar marca.
- **Monograma:** D e R inclinados. Mais "escudo de time"; perde leitura em 32 px.

Aplicado: `build/icon.svg` e `icon.png` (ícone do app e do instalador), favicon, marca na barra do jogo (`.brand-mark`) e banner do README (`docs/img/banner.png`, com a fonte do jogo). O verso das cartas e o pacote ainda usam "DR"/"DRAFT RIVALS" em texto; entram na Etapa 3. Domínio e registro de marca ainda não foram checados.
