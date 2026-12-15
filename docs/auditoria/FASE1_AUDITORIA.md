# Fase 1 — Auditoria (15/12/2026)

Base: commit da Fase 13 + troca de nome para **Draft Rivals**. Nada de interface foi redesenhado nesta fase; tudo aqui é diagnóstico para a Fase 2 (direção visual). Mapa arquivo a arquivo: [MAPA_TECNICO.md](../MAPA_TECNICO.md). Skills e agentes: [SKILLS_E_AGENTES.md](SKILLS_E_AGENTES.md).

Capturas "antes" (1280×800 e 1920×1080, perfil de teste com pacotes abertos): pasta [`antes/`](antes/). Para refazer depois: `npm run capturas`.

## 1. Arquitetura atual (resumo)
- **Um servidor Node faz tudo** (`server/index.js`, ~850 linhas): API REST, arquivos da interface, WebSocket, regras do jogo. O Electron só abre uma janela apontando para ele. O mesmo servidor atende amigos pela rede ("Hospedar para amigos").
- **Banco SQLite em memória (sql.js)** gravado em disco; 8 migrações; transações aninháveis. Toda regra (sorteio de pacote, química, prêmios, trocas) roda no servidor.
- **Interface sem framework**: 12 arquivos JS e 6 CSS, ~7.000 linhas; rotas por hash; cada aba recria a tela inteira (`route()` → `xxxView()`).
- **Dados de jogadores**: seed do Wikidata/Wikipédia (7.666 futebol, 652 basquete) e cartas estimadas pelo modelo KJH; importação CSV/JSON e cadastro manual; artes de carta da pasta do usuário (`card_art`).
- **Dependências**: só `sql.js` e `ws` em produção. `sharp`/`onnxruntime-node` opcionais (recorte de fotos). Nenhuma dependência desnecessária encontrada.

## 2. Funcionalidades existentes (não podem ser perdidas)
Pacotes (20, chances públicas, garantias, repetidas, "Seus pacotes"), coleção com progresso por raridade, Meu time (futebol e basquete, química, amistosos contra IA), Draft (futebol e basquete, partida simulada, box score), Fatal (contra IA e entre amigos, baralho guardado), Desafios, progressão (nível, missões com troca, conquistas, coleções de time, histórico), salas com código (Draft e Fatal, chat, revanche, prazo automático), trocas (bloqueio, confirmação, expiração, contraproposta), galeria de cartas e raridades, detalhe da carta, importação/cadastro/revisão (só no computador que hospeda), artes do usuário, curadoria de fotos (CLI), app Windows (instalador, portátil, atalho de hospedar, aviso de versão), `.bat` com atualização sozinha.

Todas cobertas por testes: `npm test` 162/162, `npm run test:e2e` 17/17 sem erro no console (15/12/2026).

## 3. Problemas visuais (com evidência)

### Navegação e hierarquia
1. **Home vazia, não "carregada".** O problema é o oposto do esperado: a Home (`homeView`, `public/js/app.js`) é só o logo e dois botões de esporte com contagem de jogadores ([antes/1280-home.webp](antes/1280-home.webp)). Não há perfil, progresso, destaque, atividade recente nem atalho. A pessoa cai direto na aba Pacotes de um esporte.
2. **Oito abas + "Mais" por esporte** (`GAME_TABS` em `app.js`): Pacotes, Coleção, Meu time, Draft, Fatal, Desafios, Amigos, Progresso. Tudo no mesmo nível, repetido nos dois esportes. "Amigos" e "Progresso" são do jogador, não do esporte, mas aparecem duas vezes. Ferramentas de administração (Importar, Revisão, Todas as cartas) ficam no "Mais" do jogo.
3. **Não existe área de Perfil nem Social**: o menu do avatar só tem trocar perfil/sair; estatísticas e histórico estão em Progresso; amigos, salas e trocas estão em "Amigos" dentro de cada esporte.
4. **Em 1920×1080 metade da tela fica vazia**: coleção e progresso ficam presos numa coluna de ~1200 px ([antes/1920-bk-colecao.webp](antes/1920-bk-colecao.webp)). As cartas não crescem com a tela.

### Excesso de "painel"
5. **Tudo é caixa com borda e raio**: em `squad.css` há 78 `border-radius` e 29 `box-shadow`; os raios mais usados são 50%, 999px, 8, 10, 12, 18 e 16 px (sem escala). Exemplos: cada pacote é uma caixa com borda contendo a arte do pacote, nome, linha, preço e botão ([antes/1280-fut-pacotes.webp](antes/1280-fut-pacotes.webp)); progresso tem caixas dentro de caixas (missão dentro de painel dentro de seção, [antes/1280-fut-progresso.webp](antes/1280-fut-progresso.webp)).
6. **Coleção começa por barras de progresso**, não pelas cartas: 5 (futebol) a 11 (basquete) caixas de raridade antes do filtro e da grade ([antes/1280-fut-colecao.webp](antes/1280-fut-colecao.webp)).
7. **Textos explicativos em toda tela** ("Toque numa posição para escolher…", "Escale os 11 titulares…", "Como funciona", "Como ganhar XP"): competem com o conteúdo.
8. **Fatal e Meu time têm cartas pequenas** (fichas de ~75 px no baralho do Fatal, [antes/1280-fut-fatal.webp](antes/1280-fut-fatal.webp)); fora da coleção, a carta não é a protagonista.

### Cartas
9. **Futebol sem foto**: quase todas as cartas mostram a silhueta "foto indisponível" (só há foto livre do Commons para poucos jogadores). As fotos virão de você (extensão/pasta). Isso pesa mais na percepção de qualidade do que qualquer ajuste de CSS.
10. **Dois sistemas de carta com acabamento diferente**: o basquete usa a família "myteam-pro" (`mtpro.js`: moldura, cristal, matéria viva), o futebol usa `card.js` + `templates.css`. A carta do futebol tem nação e clube como siglas pequenas; a do basquete está mais próxima do MyTEAM.
11. **Gradiente é a linguagem padrão das cartas**: 115 `gradient(` em `card.css`, 58 em `templates.css`, 38 em `myteam.css`. Na carta isso é aceitável (é o material), mas também aparece em painéis (`base.css`, `squad.css`, `packs.css` somam 43).

### Identidade
12. **Tipografia**: Barlow + Barlow Condensed, bem carregadas (woff2 locais, latin + latin-ext). Funcionam, mas são a escolha "esportiva padrão"; não há fonte de display própria nem escala tipográfica definida (tamanhos soltos em cada CSS).
13. **Paleta**: tokens bons (`--pitch` verde, `--court` laranja, `--accent` muda por esporte), mas fundo, painéis e bordas são iguais nos dois esportes; a personalidade de cada modalidade é só a cor do destaque.

## 4. Problemas técnicos
1. **`public/js/app.js` mistura moldura, roteador e 8 telas** (Home, cartas, raridades, detalhe, importar, revisão, piloto). Para redesenhar a navegação com segurança, convém separar moldura/roteador das telas antes, sem mudar comportamento.
2. **Estilos espalhados**: `squad.css` concentra modos, amigos e progresso (417 linhas); há 29 `style:` inline em JS (`progress.js` 8, `app.js` 7, `squad.js` 7). Isso dificulta trocar o visual de forma consistente.
3. **Sem escala de espaçamento/raio/tipo em tokens**: só `--radius`, `--radius-lg` e `--shadow`. Cada tela define os seus valores.
4. **Memória em mapas que crescem**: os limites por IP já limpam quando crescem; o mapa do chat (`lastChat` em `server/multi/rooms.js`) não limpa. O impacto é pequeno (uma entrada por pessoa por sala), mas fica anotado.
5. **Artes importadas ligadas ao jogador, não à carta**: `card_art` guarda `player_id` + `ovr_hint`, e a carta escolhe a arte pelo overall mais próximo (`pickArt`). Edição e raridade não entram na escolha. Imagens não ligadas ou ambíguas só aparecem no relatório da importação: **não existe fila de revisão guardada**, nem histórico de sincronizações.
6. **Duas fontes de artes em paralelo**: a pasta `minhas-cartas/` (lida ao abrir) e, no branch `claude/extensao-cartas-automatica` (não juntado), a pasta `Downloads/2kdb-cartas/`. A Fase 4 pede **um único** sistema; a API local deve alimentar o mesmo `importCardArt`/`card_art`.
7. **Segurança da API local**: a administração já recusa pedidos que não vêm do próprio computador (`isLocalRequest`); há limites por IP, PIN com trava e teste de ~45 rotas com entrada malformada. Para a extensão falar com o app, será preciso: rota só local, token gerado pelo app (a extensão não pode ser "qualquer página aberta no navegador"), limite de tamanho e tipo do arquivo, e CORS fechado. Hoje não há CORS liberado (bom).
8. **Electron**: `contextIsolation` e `sandbox` ligados, sem `nodeIntegration`, navegação externa bloqueada. Sem pontos críticos.
9. **Desempenho**: 60 fps não confirmado com GPU (só SwiftShader). A abertura de pacotes usa canvas com orçamento de partículas; cartas animadas só na carta ativa.

## 5. Componentes importantes (mexer com cuidado)
| Componente | Onde | Por quê |
|---|---|---|
| `renderCard` / `buildPro` | `card.js`, `mtpro.js` | usados em coleção, pacotes, Draft, Fatal, trocas, galeria |
| `reveal-profiles.json` | `public/config` | 2.700 linhas: perfil visual e de revelação de cada raridade/tier |
| `frame()` / `route()` | `app.js` | toda a navegação e a carteira |
| `collectionPicker`, `chip` | `squad.js`, `multi.js` | escolha de cartas em Meu time, Fatal, trocas, salas |
| palco da abertura | `packfx.js` | tempos e níveis testados em `tests/ui.test.js` |
| `e2e.mjs` | `scripts` | seletores de texto/classe: mudar rótulo ou classe quebra o e2e (é o alarme de regressão) |

## 6. Riscos das alterações
- **Quebrar fluxos ao trocar a navegação**: os hashes `#/<esporte>/<aba>` estão no e2e, nos links internos e no hábito de quem joga. Proposta: manter as rotas antigas redirecionando para as novas.
- **Perder dados com o nome novo**: resolvido nesta fase. A pasta `%APPDATA%\KJH FUT BASKA` continua sendo usada (teste em `tests/desktop.test.js`). O `appId` do instalador não mudou, então o instalador novo atualiza por cima do antigo.
- **Cópias antigas pararem de se atualizar**: a release publica também os nomes antigos (`KJH-FUT-BASKA.zip`, `-Instalador.exe`, `-Portatil.exe`), e o `Jogar KJH.bat` virou um atalho para o `Jogar Draft Rivals.bat`.
- **Direitos de imagem**: as artes da extensão (2kdb/futbin) são de terceiros: ficam só no seu computador (fora do git e do pacote), como já acontece com `minhas-cartas`.
- **Desempenho das cartas maiores**: aumentar a escala das cartas na coleção aumenta o custo de desenhar sem GPU; medir com `npm run test:visual` a cada etapa.

## 7. Oportunidades (para a Fase 2 decidir)
1. Home de jogo: perfil + progresso resumido, um destaque grande (pacote do dia, missão, revanche pendente), entrada visual dos dois esportes, atividade recente.
2. Navegação de 6 entradas (Home, Futebol, Basquete, Coleção, Social, Perfil), com os modos dentro de cada esporte e as ferramentas de cadastro fora do caminho do jogo.
3. Coleção começando pelas cartas, grade que cresce com a tela, progresso por raridade recolhido em filtro.
4. Pacotes: vitrine com o pacote em destaque (sem caixa em volta), preço e botão integrados.
5. Tokens de espaçamento, raio, tipo e superfície; personalidade por esporte além da cor (textura discreta de gramado/estádio × madeira/arena).
6. Sistema de artes único com fila, revisão e histórico (Fase 4), juntando a pasta, a extensão e a API local.

## 8. O que ficou de fora desta auditoria
- **Estudo das referências visuais** (EA FC, MADFUT, NBA 2K, 2kdb, Mobbin, Scrolltide): é a Fase 2. Nesta máquina, os sites com Cloudflare (2kdb, futbin) bloqueiam o acesso automático; o estudo vai usar o que for acessível e as capturas que você mandar.
- **Disponibilidade de domínio e de marca de "Draft Rivals"**: não verificada (fica para a etapa de identidade).
- **App Electron no Windows**: não foi aberto aqui (só Linux e CI).
