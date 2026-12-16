-- Etapa 6: o limite de criação de perfis por IP (janela de 1 h) passa a ficar no banco. Antes ficava
-- na memória e reiniciar o servidor zerava a contagem. Os limites curtos (ações em 10 s, chat em
-- menos de 1 s) continuam na memória: um reinício demora mais que a janela deles.
CREATE TABLE rate_limits (
  kind      TEXT NOT NULL,
  ip        TEXT NOT NULL,
  start_ms  INTEGER NOT NULL, -- início da janela (ms desde 1970)
  n         INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (kind, ip)
);
