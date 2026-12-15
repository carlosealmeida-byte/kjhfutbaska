# Jogar com amigos (multiplayer)

O Draft Rivals não tem servidor na nuvem. Uma pessoa **hospeda** (deixa o jogo aberto no computador dela) e os amigos entram no mesmo servidor pelo navegador. Cada pessoa usa o próprio perfil (nome + PIN), com as próprias moedas e coleção.

Na aba **Amigos** (futebol ou basquete):
- **Sala de Draft** (2 a 8 jogadores):
  - Todos montam um time ao mesmo tempo, com a **mesma semente**, ou seja, com as mesmas opções de formação, capitão e jogadores.
  - O ranking é feito pelos pontos do time (overall + química), com desempate pelo overall.
  - Não há custo de entrada.
  - **Prêmios:** 1º 1.500, 2º 800, 3º 400 e demais 150 moedas.
- **Sala de Fatal** (2 jogadores):
  - Cada um escolhe 7 cartas da própria coleção, e as regras são as do Fatal contra a IA.
  - Quem escolhe a carta e a categoria alterna a cada rodada; o outro responde sabendo só a categoria.
  - A carta de quem escolheu fica escondida até a resposta.
  - **Prêmios:** vitória 300, empate 100 e derrota 50.
- **Prêmios das salas:** só as 10 primeiras partidas de sala de cada dia pagam. Os valores ficam em `server/catalog/modes.json` (`multiplayer`).
- **Trocas:**
  1. Você propõe cartas e/ou moedas e pede cartas e/ou moedas de um amigo.
  2. O amigo aceita (ou recusa).
  3. Você confirma, e as cartas mudam de dono numa única transação: se algo mudou no meio do caminho, a troca falha e nada sai do lugar.
  - Enquanto a troca está aberta, as cartas ficam reservadas e não dá para vendê-las. Cartas do time ativo não podem ser trocadas.

Tudo é decidido no servidor (sorteio, jogadas, prêmios, trocas). A tela só mostra o estado e envia as ações, e jogadas fora da vez ou com carta que não é sua são recusadas.

## Na mesma rede (Wi-Fi ou cabo)

1. Quem hospeda abre o jogo pronto para receber amigos:
   - **aplicativo instalado:** pelo atalho **Hospedar para amigos (Draft Rivals)**, ou no menu **Jogo → Hospedar para amigos** (a escolha fica salva). Fora desse modo o aplicativo aceita só conexões do próprio computador, e a aba Amigos avisa isso;
   - **`Jogar Draft Rivals.bat` ou `npm start`:** já abre aceitando a rede.
2. Na aba **Amigos** aparece o endereço para os amigos, por exemplo `http://192.168.0.15:7777`. No aplicativo ele também aparece no título da janela e em **Jogo → Endereço para os amigos** (com botão de copiar); no `.bat`, na janela do servidor.
3. Os amigos abrem esse endereço no navegador (PC ou celular), criam o próprio perfil e entram na sala com o código de 5 letras.

**Windows:** na primeira vez, o Windows pergunta se o Node.js pode usar a rede. Marque **Redes privadas** e permita. Se ninguém conseguir entrar:
- confira se a rede do Windows está como "Privada";
- em último caso, libere a porta 7777 no Firewall do Windows (Regra de entrada → Porta → TCP 7777 → apenas perfil Privado).

Para usar outra porta, defina `PORT` antes de abrir o jogo, por exemplo `set PORT=8080` no `.bat`.

## Pela internet

Escolha **uma** destas opções. As duas primeiras não abrem nada no roteador e são as mais seguras.

### Tailscale (recomendado)
1. Todos instalam o [Tailscale](https://tailscale.com/) (gratuito para uso pessoal) e entram na mesma rede (tailnet). Quem hospeda convida os amigos pelo painel.
2. Os amigos abrem `http://<IP-do-Tailscale-de-quem-hospeda>:7777`. O IP começa com `100.` e aparece no aplicativo do Tailscale.

### ZeroTier
1. Quem hospeda cria uma rede em [ZeroTier](https://www.zerotier.com/) e passa o ID da rede.
2. Os amigos entram na rede, e quem hospeda autoriza cada um no painel.
3. Os amigos usam o IP do ZeroTier de quem hospeda, com `:7777`.

### Redirecionamento de porta (só se souber o que está fazendo)
- No roteador, redirecione a porta TCP 7777 para o IP local do computador que hospeda e passe aos amigos o seu IP público.
- **Atenção:** isso expõe o jogo para a internet inteira. Qualquer um que achar o endereço consegue criar perfis no seu servidor.
- Feche o redirecionamento quando terminar de jogar.

## Conexão e quedas

- A tela fica ligada ao servidor por WebSocket (`/ws`), e o indicador no canto mostra **ao vivo**, **conectando…** ou **sem conexão**.
- **Reconexão:**
  - Se a conexão cair, a tela tenta de novo sozinha.
  - Ao voltar, ela manda a última versão da sala que viu (`state_version`) e recebe o estado atual, se algo mudou.
  - Recarregar a página também funciona: o estado da sala fica no banco, não no navegador.
- **Fatal:** se o adversário ficar **60 segundos** desconectado, você pode pedir **vitória por W.O.**
  - Desistir conta como derrota e não dá moedas a quem desistiu.
- **Draft:**
  - Quem cai pode voltar e continuar o próprio time de onde parou.
  - Quem toca em **Desistir** fica fora do ranking.
  - A sala termina quando todos enviaram o time ou desistiram. Há um prazo (15 min, em `multiplayer.draft_deadline_minutes`): depois dele, quem já terminou pode tocar em **Encerrar com quem terminou**. Também dá para encerrar antes, se todos que faltam caíram há mais que o tempo de W.O. Quem não terminou fica sem colocação e sem moedas.
- Se o servidor for fechado e aberto de novo, as salas continuam de onde pararam, e todos aparecem como desconectados até voltarem.

## Segurança

- **Sessão:**
  - O token de sessão vai na conexão WebSocket (`/ws?token=…`), igual às chamadas da API.
  - Sem token válido, a conexão é recusada.
  - Cada pessoa só recebe o estado das salas em que está, e no Fatal não recebe a mão do adversário.
- **Rede:** o servidor escuta em todas as interfaces (`HOST=0.0.0.0`) para a rede local funcionar.
  - Para jogar só no próprio computador, use `HOST=127.0.0.1`.
- **Admin:** as rotas de administração (importação de dados, revisão) continuam respondendo só no computador que hospeda.
- **Limites para quem vem pela rede** (o computador que hospeda não tem):
  - 120 ações a cada 10 segundos (leituras não contam);
  - 10 perfis novos por hora;
  - 20 conexões ao mesmo tempo.
  - Acima disso, a tela pede para esperar alguns segundos. Amigos que aparecem com o mesmo IP dividem o limite.
- **PIN:** os PINs são guardados com hash (scrypt), mas a conexão é HTTP simples, sem HTTPS. Use PINs que você não usa em mais nada. Em Tailscale/ZeroTier o tráfego já vai criptografado pela própria VPN.
- **Tentativas de PIN:** depois de 5 PINs errados seguidos, o perfil fica travado por 30 segundos (vale até com o PIN certo). Cada nova série de erros dobra a espera (1 min, 2 min, 4 min…), até no máximo 1 hora. A trava é só daquele perfil: os outros continuam entrando normalmente. Fechar o servidor zera as travas.
