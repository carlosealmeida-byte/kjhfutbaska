# Modelo de rating KJH (`kjh-v1`)

> **Estimado, não oficial.** Os overalls, atributos e badges gerados por este modelo são uma estimativa do próprio projeto.
> Não são ratings da EA, da 2K nem de qualquer base comunitária. A API e a carta mostram sempre
> "Estimado pelo modelo KJH" (`origin = project`).

Parâmetros: `server/catalog/rating-model.json`. Código: `server/cards/model.js` (cálculo) e `server/cards/generate.js` (geração das cartas).

## Para que serve

Não há fonte livre e documentada de ratings oficiais (ver [DATA_SOURCES.md](DATA_SOURCES.md)). O modelo gera uma carta base para **todo jogador real importado**, de modo que o jogo funcione sem depender de terceiros. Cartas importadas de outras fontes (oficial, comunidade, usuário) convivem com a carta do modelo. Elas são cartas separadas e nunca são recalculadas.

## Entradas (todas reais, da Fase 2)

| Entrada | Origem | Uso |
|---|---|---|
| Liga atual | Wikidata + elenco da Wikipédia | Base de overall por liga (`league_base`) |
| Notoriedade | Nº de artigos da Wikipédia sobre o jogador (`sitelinks`, Wikidata) | Posição relativa dentro da liga |
| Idade | Data de nascimento (Wikidata), na data de início da temporada | Desconto da carreira longa, declínio, jovens |
| Posição | Wikidata | Perfil e pesos dos atributos |
| Altura e peso | Wikidata | Ajustes físicos dos atributos |

Nenhuma estatística de jogo é inventada. Quem não tem posição reconhecida na fonte **não recebe carta** (fica registrado em `sync_runs.stats.skipped_reasons`).

## Fórmula (jogadores atuais)

1. **Pontuação de fama:** `s = ln(1 + sitelinks) − career_weight · ln(max(1, idade − career_start_age))`.
   O segundo termo desconta a fama acumulada só por tempo de carreira (veterano conhecido ≠ melhor jogador).
2. **Posição na liga:** `r` = posto médio de `s` entre os jogadores da mesma liga, de 0 a 1.
3. **Bônus de estrela:** para quem está acima do quantil `star_quantile` (0,9) de `s` no esporte inteiro:
   `star = star_bonus · (s − s_q) / (s_max − s_q)`.
4. **Idade:** `−age_decline_per_year` por ano acima de `age_decline_from`; `−young_penalty_per_year` por ano abaixo de `young_from`.
5. **Bruto:** `o = league_base[liga] + rank_spread · (r − 0,5) + star + ajuste_idade`.
6. **Teto suave:** acima de `soft_cap_from` (82): `82 + 13 · (1 − e^(−(o − 82)/13))`. Isso evita dezenas de 95+.
7. **Limites:** arredonda e limita a `[min_overall, max_overall]` (futebol 45–95, basquete 55–95).

### Lendas
Overall de auge pela notoriedade entre as lendas do esporte: `min + (max − min) · r` (futebol 86–95, basquete 86–96).
No futebol, posto ≥ 0,4 vira Ídolo (`fb_idolo`) e o resto vira Herói (`fb_heroi`).

### Atributos
`atributo = alvo + perfil_da_posição + ajuste_físico`. Depois, tudo é deslocado para que a média ponderada pelos pesos da posição dê exatamente o overall-alvo (até 4 iterações, valores entre 1 e 99).
- Futebol: 6 atributos de linha ou 6 de goleiro. Altos (≥ 190 cm) ganham físico e perdem ritmo; baixos (≤ 172 cm) o inverso. O ritmo cai depois dos 31 anos.
- Basquete: 21 atributos. A altura em relação à média da posição mexe em toco, rebote, defesa interna, enterrada parada, drible e velocidade. O peso mexe na força. Os atributos atléticos caem depois dos 32 anos.

O overall de qualquer carta do modelo é sempre `computeOverall(atributos)` (teste).

### Badges (basquete)
14 badges com nomes próprios do projeto. Cada uma usa a média de 2 a 3 atributos e tem um nível por limite:
Bronze 72 · Prata 79 · Ouro 86 · Hall da Fama 92 · Lendário 97.

### Raridade da carta base
- Futebol: Bronze, Prata ou Ouro pela faixa de overall do catálogo; Ídolo ou Herói para lendas.
- Basquete: o tier do catálogo correspondente ao overall (ajustável por temporada).

## Reprodutibilidade e versões

- Mesma entrada + mesmo `rating-model.json` = mesma carta (teste). Cada carta guarda as entradas usadas em `rating_inputs_json` e o modelo em `rating_model`.
- O modelo é relativo à população. Por isso, quando entra ou sai um jogador, outros podem mudar de posição na liga.
- Uma carta nova nasce **só** se o overall mudar `revision_threshold` (2) ou mais, ou se mudarem a posição, o time ou a raridade.
- A carta antiga nunca é alterada. Ela é marcada como substituída (`superseded_by`) e sai dos pacotes. Quem já a tem continua com ela.
- Temporada nova = cartas novas. As cartas das temporadas anteriores ficam intactas (teste).

## Distribuição verificada (seed real de 10/12/2026)

| Esporte | Cartas | p1 | p10 | p50 | p90 | p99 | máx (atuais) | Lendas |
|---|---|---|---|---|---|---|---|---|
| Futebol | 7.656 (10 sem posição) | 56 | 61 | 70 | 79 | 87 | 91 | 86–95 |
| Basquete | 651 (1 sem posição) | 64 | 66 | 73 | 80 | 87 | 89 | 86–96 |

O teste `distribuição no seed real do basquete` confere a mediana (68–78), o p99 (≤ 92), as lendas (≥ 86) e o teto (≤ 96).

## Limitações conhecidas
- A notoriedade mede fama, não desempenho atual. Jogadores muito conhecidos fora de forma ficam altos, e revelações recentes ficam baixas até ganharem artigos.
- A base por liga é uma escolha do projeto (configurável), não um dado externo.
- O basquete tem uma única liga (NBA), então a posição na liga é a posição no esporte inteiro.
- A posição vem do Wikidata e pode diferir da usada em jogos comerciais (ex.: um ala listado como armador).
