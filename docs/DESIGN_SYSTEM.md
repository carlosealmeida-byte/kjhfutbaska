# Draft Rivals — design system

Fase 2 do rebranding (17/12/2026). Feito com as skills `ui-ux-pro-max:design-system` (três camadas de tokens, validador de valores soltos) e `frontend-design` (evitar a cara de template).

## Tokens: `public/css/tokens.css`
Carregado antes de todo o CSS. Três camadas:

| Camada | Para quê | Exemplos |
|---|---|---|
| Primitivos | Valores crus, só aqui | `--ink-950 #0a0d12`, `--pitch-500 #22c58b`, `--court-500 #ff7a2e`, `--space-4`, `--text-lg` |
| Semânticos | O que a interface usa | `--surface-0..3`, `--text`, `--text-muted`, `--line`, `--accent`, `--state-win/loss/draw/warn`, `--danger`, `--ok` |
| Componentes | Medidas de um componente | `--btn-height`, `--panel-bg`, `--bar-bg`, `--modal-radius` |

Os nomes antigos (`--bg`, `--bg2`, `--muted`, `--pitch`, `--court`, `--teal`…) continuam valendo como apelidos, para o CSS existente não quebrar. Código novo usa os semânticos.

## Regras
- **Paleta:** a atual do jogo, por decisão do usuário. Superfícies `ink`, texto `ice`, verde do futebol e laranja do basquete.
- **Modalidade = só o acento.** `body[data-sport="basketball"]` troca `--accent` (navegação ativa, botão principal, foco). A marca e as superfícies são as mesmas nos dois esportes.
- **Sem borda colorida em toda caixa.** A regra que punha 4 px laranja em todo item do basquete saiu. Borda de cor só quando ela informa um estado (vitória, derrota, empate, aviso) e com o token do estado.
- **Sem vidro fosco** no topo e na barra do esporte (fundo sólido, que também pesa menos). O único desfoque que fica é o fundo da janela de confirmação, que ajuda a focar na pergunta.
- **Duas sombras:** `--shadow-surface` para superfícies e `--shadow-float` para o que flutua (modal, menu).
- **Movimento:** `--dur-fast 120ms`, `--dur-base 180ms`, `--dur-slow 240ms`. Nada decorativo passa disso.
- **Tipo:** Barlow para texto, atributos e descrições; Barlow Condensed (`--font-display`) para títulos, números e rótulos curtos. A escala é de 1,25 (`--text-xs` … `--text-3xl`).
- **Espaço:** base de 4 px (`--space-1` … `--space-8`).

## Componentes (estado atual)
| Componente | Classe | Estados |
|---|---|---|
| Botão principal | `.btn` (cor do acento) | hover, `:active` (encolhe 3%), `:disabled` (45%), foco com anel do acento |
| Botão secundário | `.btn.ghost` | idem |
| Ação perigosa | `.btn.danger` (contorno vermelho) | idem |
| Confirmação | `ui-dialog.js` → `.ui-ask` | Enter confirma, Esc cancela, foco volta |
| Painel | `.panel`, `.pf-settings` | — |
| Aviso | `toast` | some sozinho |

## Medição (validador da skill, cores escritas direto no CSS)
| Arquivo | Antes | Depois |
|---|---|---|
| `base.css` | 43 | 25 |
| `squad.css` | 105 | 74 |
| `packs.css` | 94 | 94 (quase todas são cores das embalagens, que mudam no redesenho delas) |

`card.css`, `myteam.css` e `templates.css` desenham as cartas e seus materiais: as cores ali são arte, não interface, e ficam fora dessa conta.

## Próximas partes da Fase 2
Componentes da loja (sem nome repetido, preço que falta), menu principal como tela de jogo, embalagens por família, coleção e perfil. Capturas "antes" em `docs/rebranding/capturas/fase2-antes/`.
