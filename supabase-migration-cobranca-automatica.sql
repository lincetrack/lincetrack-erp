-- =====================================================================
-- Cobrança automática via WhatsApp
-- Rodar no Supabase: SQL Editor -> colar e executar (uma vez).
--
-- Regras:
--   D+0 (dia do vencimento): mensagem de cobrança
--   D+4 (se não pago): mensagem de recobrança — depois disso o financeiro assume
--   Janela: 08:00–12:00 (America/Sao_Paulo), uma fatura por execução
--   Só faturas com vencimento >= automacao_config.data_inicio
-- =====================================================================

-- 1) Controle de envio automático por fatura
ALTER TABLE faturas ADD COLUMN IF NOT EXISTS auto_cobranca_em TIMESTAMPTZ;
ALTER TABLE faturas ADD COLUMN IF NOT EXISTS auto_cobranca_tentativas INT NOT NULL DEFAULT 0;
ALTER TABLE faturas ADD COLUMN IF NOT EXISTS auto_recobranca_em TIMESTAMPTZ;
ALTER TABLE faturas ADD COLUMN IF NOT EXISTS auto_recobranca_tentativas INT NOT NULL DEFAULT 0;

COMMENT ON COLUMN faturas.auto_cobranca_em IS 'Quando a automação enviou (ou reservou o envio de) a cobrança D+0';
COMMENT ON COLUMN faturas.auto_recobranca_em IS 'Quando a automação enviou (ou reservou o envio de) a recobrança D+4';

-- 2) Configuração da automação (linha única)
CREATE TABLE IF NOT EXISTS automacao_config (
  id INT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  ativo BOOLEAN NOT NULL DEFAULT false,
  data_inicio DATE NOT NULL DEFAULT '2027-01-01',
  dias_recobranca INT NOT NULL DEFAULT 4,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

INSERT INTO automacao_config (id, ativo, data_inicio, dias_recobranca)
VALUES (1, true, '2027-01-01', 4)
ON CONFLICT (id) DO NOTHING;

ALTER TABLE automacao_config ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Usuarios autenticados podem ver automacao_config" ON automacao_config;
DROP POLICY IF EXISTS "Usuarios autenticados podem atualizar automacao_config" ON automacao_config;

CREATE POLICY "Usuarios autenticados podem ver automacao_config"
  ON automacao_config FOR SELECT TO authenticated USING (true);

CREATE POLICY "Usuarios autenticados podem atualizar automacao_config"
  ON automacao_config FOR UPDATE TO authenticated USING (true) WITH CHECK (true);

-- 3) whatsapp_logs: identifica envios automáticos
ALTER TABLE whatsapp_logs ADD COLUMN IF NOT EXISTS origem VARCHAR(20) NOT NULL DEFAULT 'manual';
