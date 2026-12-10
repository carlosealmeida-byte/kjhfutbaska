-- Curadoria das fotos dos jogadores (auditoria visual).
-- selected_by: quem escolheu esta foto. NULL = foto padrão do Wikidata (P18), não escolhida.
--   'usuario' = escolhida na interface/CLI; 'projeto' = escolhida pelo projeto com conferência visual.
-- reviewed: 0 = pendente; 1 = aprovada (é o jogador, em jogo, recorte bom); -1 = recusada.
-- framing: enquadramento ESTIMADO pela máscara do recorte: corpo_inteiro | meio_corpo | retrato | sem_pessoa.
-- cut_metrics_json: caixa do jogador, cobertura e bordas tocadas (para posicionar a foto em cada template).
ALTER TABLE player_images ADD COLUMN selected_by TEXT;
ALTER TABLE player_images ADD COLUMN reviewed INTEGER NOT NULL DEFAULT 0 CHECK (reviewed IN (-1, 0, 1));
ALTER TABLE player_images ADD COLUMN review_note TEXT;
ALTER TABLE player_images ADD COLUMN framing TEXT;
ALTER TABLE player_images ADD COLUMN cut_metrics_json TEXT CHECK (cut_metrics_json IS NULL OR json_valid(cut_metrics_json));
