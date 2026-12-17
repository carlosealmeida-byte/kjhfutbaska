# Direção de arte das embalagens — proposta para aprovação (17/12/2026)

Pedido: "Pack art direction overhaul". Entra na **Fase 2** do briefing (embalagens e apresentação gráfica). **Nada foi aplicado ao jogo.** Raridades, regras, probabilidades, saldos e coleções não mudam.

- **Página de comparação:** [`brand/embalagens/index.html`](../../brand/embalagens/index.html). Capturas em [`capturas/embalagens/`](capturas/embalagens/): página inteira, cada direção e as 16 categorias.
- **Artes:** `brand/embalagens/svg/<direção>-<categoria>.svg`, 4 direções × 16 categorias = 64 SVGs editáveis, 300 × 480.
- **Gerador:** `node scripts/pack-art.mjs`. As artes são geradas com semente fixa: cada categoria sai sempre igual.

## O que mudou em relação à embalagem atual
A atual é um retângulo em CSS com degradê, uma faixa embaixo e um padrão repetido, igual para todas. As propostas são **artes vetoriais próprias**:
- **silhueta** de embalagem selada, com dentes em cima e embaixo e laterais levemente côncavas;
- **material próprio** em cada categoria;
- **assinatura comum:** o par D R cortado (logo B) e a marca da modalidade (hexágono da bola no futebol, arco do garrafão no basquete).
- O CSS do jogo só vai posicionar a imagem.

## Quatro direções
| Direção | Ideia |
|---|---|
| **Rivals Signature** | Grafite e prata. Uma lâmina de prata (o corte do logo) atravessa a embalagem e emoldura o material. Nome grande alinhado à esquerda. |
| **Rivals Material Series** | O material ocupa a embalagem inteira. A marca fica numa plaqueta de grafite, como um selo de lote, e o nome vai pequeno e espaçado embaixo. |
| **Rivals Street** | Quadra e arquibancada: composição assimétrica, nome enorme na vertical sangrando a borda, etiqueta de modalidade como adesivo e retícula. |
| **Rivals Elite** | Minimalismo metálico: grafite quase liso, uma janela estreita mostra o material, emblema circular com o D R e fio de metal na moldura. |

## As 16 categorias (todas existem no jogo, como tiers do basquete)
Básico (ouro escovado), Esmeralda (facetas minerais), Safira (estilhaços cristalinos), Rubi (lâminas carmesim), Ametista (facetas violeta), Diamante (gelo e prata), Diamante Rosa (cristal com faixa de cromo), Nebulosa (gás em camadas, poucas estrelas), Antimatéria (obsidiana com frestas de metal frio), Magma (placas com lava nas frestas), Pixel (grade digital), Pérola (perolado suave), Gama (geometria suíça), Kintsugi (cerâmica com linhas de ouro), Invicto (pedra monumental), GOAT (capa editorial).

No futebol, os pacotes têm outros nomes (Bronze, Prata, Ouro, Ouro Premium, Herói, Ídolo…). Depois da escolha da direção, cada um recebe o material mais próximo (ex.: Herói = Rubi; Ídolo = Pérola ou GOAT). Esse mapa fica para a aplicação.

## Como foi feito e limitações (honesto)
- **Skills:** `frontend-design` e `ui-ux-pro-max` (as instaladas). As skills `canvas-design` e `impeccable` não estão nesta sessão e não foram instaladas, conforme a regra de avaliar antes de instalar.
- **Referências** (MyTEAM, Ultimate Team, Topps Chrome, Panini Prizm, Select, National Treasures): estudadas pelos princípios, sem copiar arte, logo ou embalagem. Silhueta selada, material como protagonista, assinatura de marca fixa e tipografia forte no nome. Nenhuma imagem de terceiros foi usada.
- **Sem gerador de imagem nem banco de texturas aqui.** Os materiais são vetoriais (geometria e filtros SVG). Facetas, estilhaços e fragmentos ficam bons. Ouro escovado, pérola e pedra são aproximações.
- **Para o acabamento fotográfico do MyTEAM:** somar, por categoria, uma **textura licenciada** (PNG ou WebP de 1200 × 1920) como camada por baixo da composição vetorial. Por exemplo: ouro escovado, pérola, lava, mármore e papel. Fontes possíveis: Texturelabs ou fotos próprias, verificando a licença de cada uma. As imagens de referência que o usuário mandou (rosa de cristal, nebulosa, obsidiana, magma) servem de direção. Para virar arte final, precisam ter licença de uso ou ser substituídas por texturas licenciadas.

## Estrutura técnica prevista (depois da aprovação)
- `public/img/packs/<categoria>.svg` (ou `.webp`, quando houver textura): um arquivo por categoria, na direção escolhida.
- O `packEl` passa a mostrar `<img>` da arte. O nome, a quantidade e o selo de grátis ou escolha continuam como texto acessível fora da arte.
- O catálogo `packs.json` ganha `art: "<categoria>"` por pacote. As probabilidades não mudam.
