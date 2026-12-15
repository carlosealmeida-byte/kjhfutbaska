# Agentes do projeto

| Agente | Papel | Pode editar |
|---|---|---|
| `design-director` | identidade, paleta, tipografia, tokens, direção de arte | `public/css/base.css`, `public/css/templates.css`, `public/fonts/**`, `docs/design/**` (quando pedido) |
| `ui-ux-reviewer` | hierarquia, navegação, excesso de informação, acessibilidade | nada (relatório) |
| `game-experience-designer` | pacotes, revelação, coleção, Draft, Fatal, progressão, social | nada (relatório) |
| `qa-engineer` | testes, regressões, desempenho, capturas antes/depois | `tests/`, `scripts/`, `artifacts/` |

## Coordenação
- Um dono por arquivo: só a sessão principal integra mudanças fora das áreas acima.
- Revisores trabalham em paralelo (só leem); quem edita trabalha um de cada vez.
- Todos começam por `docs/MAPA_TECNICO.md` e pela auditoria em `docs/auditoria/`, em vez de reler o repositório.
- Relatórios com evidência (`arquivo:linha` ou captura) e recomendação concreta.
