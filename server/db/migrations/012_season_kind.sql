-- Etapa 4B: Draft League. A mesma estrutura da Liga, mas com o time montado num draft.
-- 'franquia' = time da coleção (divisões, acesso/rebaixamento); 'draft' = time do draft (divisão fixa).
ALTER TABLE franchise_seasons ADD COLUMN kind TEXT NOT NULL DEFAULT 'franquia' CHECK (kind IN ('franquia','draft'));
ALTER TABLE franchise_seasons ADD COLUMN draft_id TEXT REFERENCES drafts(id);
