-- =====================================================================
-- NFS-e: versão do leiaute da DPS configurável por ambiente
--   'auto' = padrão do sistema (hoje: produção 1.01, homologação 1.02)
--   '1.01' / '1.02' = força a versão
-- Em qualquer opção, se a SEFIN recusar a versão (E1235), o sistema reenvia na outra.
-- Rodar uma vez no SQL Editor do Supabase. Pode rodar de novo sem efeito colateral.
-- =====================================================================

ALTER TABLE nfse_config
  ADD COLUMN IF NOT EXISTS leiaute_producao TEXT NOT NULL DEFAULT 'auto'
    CHECK (leiaute_producao IN ('auto', '1.01', '1.02')),
  ADD COLUMN IF NOT EXISTS leiaute_restrita TEXT NOT NULL DEFAULT 'auto'
    CHECK (leiaute_restrita IN ('auto', '1.01', '1.02'));

COMMENT ON COLUMN nfse_config.leiaute_producao IS 'Leiaute da DPS em Produção: auto | 1.01 | 1.02';
COMMENT ON COLUMN nfse_config.leiaute_restrita IS 'Leiaute da DPS em Produção restrita: auto | 1.01 | 1.02';

SELECT ambiente, leiaute_producao, leiaute_restrita FROM nfse_config WHERE id = 1;
