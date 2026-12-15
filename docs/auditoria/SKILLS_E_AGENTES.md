# Fase 8 — Skills e agentes (15/12/2026)

## Avaliação das skills pedidas

| Skill | Licença | O que faz | Decisão |
|---|---|---|---|
| **Frontend Design** (anthropics/skills, `skills/frontend-design`) | Apache 2.0 | Obriga a escolher uma direção visual antes de codar; lista os "vícios" de interface gerada por IA (cards iguais, gradiente decorativo, rótulos em caixa alta, etc.) | **Instalada** no projeto: `.claude/skills/frontend-design` (commit `c82f95b` do repositório de origem, sem alterações). |
| **UI/UX Pro Max** (nextlevelbuilder) | MIT | Base pesquisável de estilos, paletas, pares de fontes e regras de UX | **Ativada como plugin do projeto** em `.claude/settings.json` (marketplace `nextlevelbuilder/ui-ux-pro-max-skill`). No seu Claude Code local, ao abrir o projeto, ele pede para instalar. Nesta sessão já estava instalado. Uso: consulta de dados; as stacks dele são React/Tailwind etc., então só a parte de paleta/fonte/UX serve. |
| **Vercel Agent Skills** (vercel-labs) | MIT | 8 skills: React, React Native, Next, deploy na Vercel, CLI, "composition patterns", **web-design-guidelines** | **Só `web-design-guidelines` instalada** (`.claude/skills/web-design-guidelines`, commit `18e8440`): revisão de interface por regras (acessibilidade, foco, formulários, animação, tipografia) com as regras guardadas junto, sem buscar na internet. As de React/Next/Vercel não servem: o jogo não usa React e não vai para a Vercel. |
| **Playwright** | Apache 2.0 | Automação de navegador | **Já faz parte do projeto**: `npm run test:e2e`, `npm run test:visual`, `npm run capturas`. Não precisa de skill nem de MCP extra; o agente de QA usa esses comandos. |
| **Claude Code Frontend Design Toolkit** (wilwaldon) | — | Não é uma skill: é uma lista curada (64 itens) de skills, plugins e MCPs | **Não instalado** (não há o que instalar). Da lista, o que já está coberto: Frontend Design, UI/UX Pro Max, Playwright, Web Design Guidelines, "Make Interfaces Feel Better" (já disponível nesta sessão). Itens de React/Tailwind/shadcn/Figma/Vercel não se aplicam. Possível depois: um `DESIGN.md` do projeto com os tokens da Fase 2 (ideia da seção "Site-Wide Theming"), escrito por nós. |

Sobreposições evitadas: Frontend Design (direção) × UI/UX Pro Max (dados) × Web Design Guidelines (revisão por regras) têm papéis diferentes. Não foram instaladas skills de React, Tailwind ou bibliotecas de componentes, que puxariam o projeto para outra tecnologia.

## Agentes criados (`.claude/agents/`)
Papéis e regras de coordenação: [docs/AGENTES.md](../AGENTES.md).

| Agente | Usa | Edita |
|---|---|---|
| `design-director` | frontend-design, ui-ux-pro-max | só tokens/fontes/`docs/design`, quando pedido |
| `ui-ux-reviewer` | web-design-guidelines, capturas Playwright | nada (relatório) |
| `game-experience-designer` | código dos modos e pacotes | nada (relatório) |
| `qa-engineer` | `npm test`, e2e, carga, visual, capturas | só testes/scripts/artifacts |

Todos começam pelo [mapa técnico](../MAPA_TECNICO.md) e por esta auditoria, em vez de reler o repositório.

## Como usar no seu computador
1. Abra o projeto no Claude Code: as skills de `.claude/skills/` e os agentes de `.claude/agents/` carregam sozinhos.
2. Aceite a instalação do plugin UI/UX Pro Max quando o Claude Code perguntar (vem de `.claude/settings.json`).
3. Para chamar um agente: peça, por exemplo, "use o ui-ux-reviewer na tela de Coleção".
