-- =====================================================================
-- Cobrança automática: limite diário de clientes (proteção do número de WhatsApp)
--   Número novo: comece baixo (ex.: 30) e aumente aos poucos ao longo de semanas.
--   Número antigo, que já conversa com os clientes: o padrão 250 é seguro.
-- Rodar uma vez no SQL Editor do Supabase. Pode rodar de novo sem efeito colateral.
-- =====================================================================

ALTER TABLE automacao_config
  ADD COLUMN IF NOT EXISTS limite_diario INT NOT NULL DEFAULT 250
  CHECK (limite_diario BETWEEN 1 AND 1000);

COMMENT ON COLUMN automacao_config.limite_diario IS
  'Máximo de clientes por dia na cobrança automática (o excedente sai nos dias seguintes)';

SELECT ativo, dias_antes_cobranca, dias_recobranca, limite_diario FROM automacao_config WHERE id = 1;
