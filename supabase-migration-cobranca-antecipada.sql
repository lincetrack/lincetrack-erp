-- =====================================================================
-- Cobrança automática: envio da cobrança N dias ANTES do vencimento
--   0 = no dia do vencimento (comportamento anterior). A recobrança continua
--   em automacao_config.dias_recobranca (padrão 4) dias DEPOIS do vencimento.
-- Rodar uma vez no SQL Editor do Supabase. Pode rodar de novo sem efeito colateral.
-- =====================================================================

ALTER TABLE automacao_config
  ADD COLUMN IF NOT EXISTS dias_antes_cobranca INT NOT NULL DEFAULT 0
  CHECK (dias_antes_cobranca BETWEEN 0 AND 15);

COMMENT ON COLUMN automacao_config.dias_antes_cobranca IS
  'Dias antes do vencimento para enviar a cobrança (0 = no dia do vencimento)';

SELECT ativo, data_inicio, dias_antes_cobranca, dias_recobranca FROM automacao_config WHERE id = 1;
