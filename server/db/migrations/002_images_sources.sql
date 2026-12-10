-- Fase 2: dados extras para versionar e creditar fotos do Wikimedia Commons.
-- remote_sha1: SHA-1 do arquivo original informado pelo Commons; permite saber
--   se a foto mudou na fonte sem baixá-la de novo.
-- license_url / license_code / mime / description_url: crédito e licença exibidos ao jogador.
ALTER TABLE player_images ADD COLUMN remote_sha1 TEXT;
ALTER TABLE player_images ADD COLUMN license_code TEXT;
ALTER TABLE player_images ADD COLUMN license_url TEXT;
ALTER TABLE player_images ADD COLUMN mime TEXT;
ALTER TABLE player_images ADD COLUMN description_url TEXT;
CREATE INDEX ix_player_images_player ON player_images(player_id);

-- Arquivos rejeitados (licença não permitida etc.), para não tentar de novo
-- a cada sincronização e para mostrar o motivo na tela de administração.
CREATE TABLE image_rejections (
  player_id   TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  remote_name TEXT NOT NULL,
  remote_sha1 TEXT,
  reason      TEXT NOT NULL,
  license     TEXT,
  checked_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  PRIMARY KEY (player_id, remote_name)
);

-- Classe de cada fonte, para separar dados oficiais (publicados pela 2K/EA/ligas),
-- comunitários, abertos, do projeto (estimados) e fornecidos pelo usuário.
-- Nenhum dado de uma classe é apresentado como se fosse de outra.
ALTER TABLE data_sources ADD COLUMN kind TEXT NOT NULL DEFAULT 'open_data'
  CHECK (kind IN ('open_data','official','community','commercial_api','project','user'));
