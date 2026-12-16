-- Etapa 6, parte 33: posição impressa na carta importada (ex.: ["SF","PF"]), lida da coluna "posicao"
-- do cartas.csv da extensão. Quando a carta do jogo mostra essa arte, vale essa posição (draft, time).
ALTER TABLE card_art ADD COLUMN positions TEXT;
