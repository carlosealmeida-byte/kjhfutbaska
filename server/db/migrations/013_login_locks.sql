-- Etapa 6: a trava do PIN (5 erros seguidos) passa a ficar no banco. Antes ficava na memória e
-- reiniciar o servidor zerava a contagem, o que ajudava quem tenta adivinhar o PIN.
CREATE TABLE login_locks (
  username   TEXT PRIMARY KEY,           -- em minúsculas, como foi digitado (inclui nomes que não existem)
  fails      INTEGER NOT NULL DEFAULT 0, -- erros desde a última trava
  strikes    INTEGER NOT NULL DEFAULT 0, -- quantas travas já houve (cada uma dura o dobro)
  until_ms   INTEGER NOT NULL DEFAULT 0  -- travado até este instante (ms desde 1970)
);
