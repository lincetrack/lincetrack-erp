-- =====================================================================
-- NFS-e Nacional (emissão a partir das faturas)
-- Rodar no Supabase: SQL Editor -> colar e executar (idempotente).
--
-- Cria: nfse_servicos, nfse_config, nfse_certificado, nfses,
--       função nfse_reservar_numero() e bucket privado 'nfse'.
-- Altera: faturas (data_pagamento), clientes (codigo_ibge, numero,
--         complemento) e whatsapp_logs (nfse_id).
-- Escrita em nfses/nfse_config/nfse_certificado: somente service role (API).
-- =====================================================================

-- 1) Alterações em tabelas existentes
ALTER TABLE faturas ADD COLUMN IF NOT EXISTS data_pagamento DATE;
UPDATE faturas SET data_pagamento = updated_at::date
  WHERE status = 'pago' AND data_pagamento IS NULL;

ALTER TABLE clientes ADD COLUMN IF NOT EXISTS codigo_ibge CHAR(7);
ALTER TABLE clientes ADD COLUMN IF NOT EXISTS numero VARCHAR(20);
ALTER TABLE clientes ADD COLUMN IF NOT EXISTS complemento VARCHAR(100);

-- 2) Serviços fiscais
CREATE TABLE IF NOT EXISTS nfse_servicos (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  nome VARCHAR(100) NOT NULL,
  ctrib_nac CHAR(6) NOT NULL,
  item_lc116 VARCHAR(5),
  ctrib_mun VARCHAR(20),
  nbs VARCHAR(12),
  descricao_padrao TEXT,
  aliquota_iss NUMERIC(5,2),            -- percentual, configurável pelo usuário
  iss_retido BOOLEAN NOT NULL DEFAULT false,
  ativo BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ DEFAULT now(),
  updated_at TIMESTAMPTZ DEFAULT now()
);

INSERT INTO nfse_servicos (nome, ctrib_nac, item_lc116, nbs, aliquota_iss, descricao_padrao)
SELECT 'Monitoramento e rastreamento veicular', '110501', '11.05', NULL, NULL,
       'Serviços de monitoramento e rastreamento veicular'
WHERE NOT EXISTS (SELECT 1 FROM nfse_servicos);

-- 3) Configuração (linha única)
CREATE TABLE IF NOT EXISTS nfse_config (
  id INT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  ambiente TEXT NOT NULL DEFAULT 'producao_restrita'
    CHECK (ambiente IN ('producao_restrita','producao')),
  prestador_cnpj VARCHAR(14),
  prestador_razao_social TEXT,
  prestador_im VARCHAR(20),
  prestador_codigo_ibge CHAR(7) NOT NULL DEFAULT '4115200',
  prestador_telefone VARCHAR(20),
  prestador_email VARCHAR(255),
  op_simples_nacional SMALLINT NOT NULL DEFAULT 3,
  reg_apuracao_sn SMALLINT NOT NULL DEFAULT 1,
  reg_especial_trib SMALLINT NOT NULL DEFAULT 0,
  aliquota_simples_nacional NUMERIC(5,2),
  trib_aprox_federal NUMERIC(5,2),
  trib_aprox_estadual NUMERIC(5,2),
  trib_aprox_municipal NUMERIC(5,2),
  serie_dps VARCHAR(5) NOT NULL DEFAULT '1',
  proximo_numero_dps BIGINT NOT NULL DEFAULT 1 CHECK (proximo_numero_dps > 0),
  servico_padrao_id UUID REFERENCES nfse_servicos(id),
  modelo_descricao TEXT NOT NULL DEFAULT 'Rastreamento veicular - competência {competencia} - {qtd_veiculos} veículo(s) - Fatura nº {numero_fatura}',
  competencia_base TEXT NOT NULL DEFAULT 'vencimento'
    CHECK (competencia_base IN ('vencimento','pagamento')),
  cert_titular TEXT,
  cert_cnpj VARCHAR(14),
  cert_validade TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

INSERT INTO nfse_config (id, servico_padrao_id)
VALUES (1, (SELECT id FROM nfse_servicos WHERE ctrib_nac = '110501' ORDER BY created_at LIMIT 1))
ON CONFLICT (id) DO NOTHING;

-- 4) Certificado digital (linha única, cifrado pela aplicação)
CREATE TABLE IF NOT EXISTS nfse_certificado (
  id INT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  pfx_cifrado TEXT NOT NULL,
  senha_cifrada TEXT NOT NULL,
  atualizado_por UUID,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- RLS habilitado SEM nenhuma policy: nem usuários autenticados nem anon
-- enxergam esta tabela. Só a service role (API server-side) acessa.
ALTER TABLE nfse_certificado ENABLE ROW LEVEL SECURITY;

-- 5) NFS-e emitidas
CREATE TABLE IF NOT EXISTS nfses (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  fatura_id UUID NOT NULL REFERENCES faturas(id) ON DELETE RESTRICT,
  cliente_id UUID NOT NULL REFERENCES clientes(id) ON DELETE RESTRICT,
  servico_id UUID REFERENCES nfse_servicos(id),
  ambiente TEXT NOT NULL CHECK (ambiente IN ('producao_restrita','producao')),
  serie VARCHAR(5) NOT NULL,
  numero_dps BIGINT NOT NULL,
  id_dps VARCHAR(45) NOT NULL, -- único por ambiente (uq_nfses_ambiente_id_dps)
  chave_acesso VARCHAR(50) UNIQUE,
  numero_nfse VARCHAR(20),
  situacao TEXT NOT NULL DEFAULT 'processando'
    CHECK (situacao IN ('processando','emitida','rejeitada','cancelada')),
  competencia DATE NOT NULL,
  data_emissao TIMESTAMPTZ,
  valor_servico NUMERIC(10,2) NOT NULL,
  aliquota_iss NUMERIC(5,2),
  valor_iss NUMERIC(10,2),
  tomador_documento VARCHAR(14) NOT NULL,
  tomador_nome TEXT NOT NULL,
  descricao TEXT,
  erros JSONB,
  xml_dps TEXT,
  xml_nfse TEXT,
  xml_evento_cancelamento TEXT,
  pdf_path TEXT,
  motivo_cancelamento TEXT,
  emitido_por UUID,
  cancelado_por UUID,
  cancelado_em TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT now(),
  updated_at TIMESTAMPTZ DEFAULT now(),
  UNIQUE (ambiente, serie, numero_dps)
);

CREATE INDEX IF NOT EXISTS idx_nfses_fatura_id ON nfses(fatura_id);
CREATE INDEX IF NOT EXISTS idx_nfses_cliente_id ON nfses(cliente_id);
CREATE INDEX IF NOT EXISTS idx_nfses_competencia ON nfses(competencia);
CREATE INDEX IF NOT EXISTS idx_nfses_data_emissao ON nfses(data_emissao);
CREATE INDEX IF NOT EXISTS idx_nfses_situacao ON nfses(situacao);
CREATE UNIQUE INDEX IF NOT EXISTS uq_nfses_ambiente_id_dps ON nfses(ambiente, id_dps);

-- Idempotência: só uma nota ativa por fatura/ambiente
CREATE UNIQUE INDEX IF NOT EXISTS uq_nfse_fatura_ativa
  ON nfses(fatura_id, ambiente)
  WHERE situacao IN ('processando','emitida');

-- Triggers de updated_at (função criada em supabase-schema.sql)
DROP TRIGGER IF EXISTS update_nfses_updated_at ON nfses;
CREATE TRIGGER update_nfses_updated_at BEFORE UPDATE ON nfses
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

DROP TRIGGER IF EXISTS update_nfse_servicos_updated_at ON nfse_servicos;
CREATE TRIGGER update_nfse_servicos_updated_at BEFORE UPDATE ON nfse_servicos
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

-- 6) Vínculo com os envios de WhatsApp
ALTER TABLE whatsapp_logs ADD COLUMN IF NOT EXISTS nfse_id UUID REFERENCES nfses(id) ON DELETE SET NULL;

-- 7) Reserva atômica do número da DPS
CREATE OR REPLACE FUNCTION nfse_reservar_numero()
RETURNS TABLE(serie VARCHAR, numero BIGINT)
LANGUAGE sql
AS $$
  UPDATE nfse_config
     SET proximo_numero_dps = proximo_numero_dps + 1,
         updated_at = now()
   WHERE id = 1
  RETURNING serie_dps::varchar, (proximo_numero_dps - 1)::bigint;
$$;

REVOKE EXECUTE ON FUNCTION nfse_reservar_numero() FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION nfse_reservar_numero() FROM anon;
REVOKE EXECUTE ON FUNCTION nfse_reservar_numero() FROM authenticated;

-- 8) RLS
ALTER TABLE nfses ENABLE ROW LEVEL SECURITY;
ALTER TABLE nfse_config ENABLE ROW LEVEL SECURITY;
ALTER TABLE nfse_servicos ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Usuarios autenticados podem ver nfses" ON nfses;
CREATE POLICY "Usuarios autenticados podem ver nfses"
  ON nfses FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS "Usuarios autenticados podem ver nfse_config" ON nfse_config;
CREATE POLICY "Usuarios autenticados podem ver nfse_config"
  ON nfse_config FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS "Usuarios autenticados podem ver nfse_servicos" ON nfse_servicos;
DROP POLICY IF EXISTS "Usuarios autenticados podem inserir nfse_servicos" ON nfse_servicos;
DROP POLICY IF EXISTS "Usuarios autenticados podem atualizar nfse_servicos" ON nfse_servicos;
DROP POLICY IF EXISTS "Usuarios autenticados podem excluir nfse_servicos" ON nfse_servicos;
CREATE POLICY "Usuarios autenticados podem ver nfse_servicos"
  ON nfse_servicos FOR SELECT TO authenticated USING (true);
CREATE POLICY "Usuarios autenticados podem inserir nfse_servicos"
  ON nfse_servicos FOR INSERT TO authenticated WITH CHECK (true);
CREATE POLICY "Usuarios autenticados podem atualizar nfse_servicos"
  ON nfse_servicos FOR UPDATE TO authenticated USING (true) WITH CHECK (true);
CREATE POLICY "Usuarios autenticados podem excluir nfse_servicos"
  ON nfse_servicos FOR DELETE TO authenticated USING (true);

-- 9) Storage: bucket privado (sem policies -> só service role / URL assinada)
INSERT INTO storage.buckets (id, name, public)
VALUES ('nfse', 'nfse', false)
ON CONFLICT (id) DO NOTHING;
