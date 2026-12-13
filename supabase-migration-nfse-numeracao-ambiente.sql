-- =====================================================================
-- NFS-e: numeração da DPS separada por ambiente
-- - proximo_numero_dps            -> Produção restrita (homologação), mantém o valor atual
-- - proximo_numero_dps_producao   -> Produção, começa em 1
-- Rodar uma vez no SQL Editor do Supabase. Pode rodar de novo sem efeito colateral.
-- =====================================================================

ALTER TABLE nfse_config
  ADD COLUMN IF NOT EXISTS proximo_numero_dps_producao BIGINT NOT NULL DEFAULT 1
  CHECK (proximo_numero_dps_producao > 0);

COMMENT ON COLUMN nfse_config.proximo_numero_dps IS 'Próximo nº da DPS em Produção restrita (homologação)';
COMMENT ON COLUMN nfse_config.proximo_numero_dps_producao IS 'Próximo nº da DPS em Produção';

-- Reserva atômica do número no contador do ambiente informado
CREATE OR REPLACE FUNCTION nfse_reservar_numero_ambiente(p_ambiente TEXT)
RETURNS TABLE(serie VARCHAR, numero BIGINT)
LANGUAGE plpgsql
AS $$
BEGIN
  IF p_ambiente = 'producao' THEN
    RETURN QUERY
      UPDATE nfse_config
         SET proximo_numero_dps_producao = proximo_numero_dps_producao + 1,
             updated_at = now()
       WHERE id = 1
      RETURNING serie_dps::varchar, (proximo_numero_dps_producao - 1)::bigint;
  ELSIF p_ambiente = 'producao_restrita' THEN
    RETURN QUERY
      UPDATE nfse_config
         SET proximo_numero_dps = proximo_numero_dps + 1,
             updated_at = now()
       WHERE id = 1
      RETURNING serie_dps::varchar, (proximo_numero_dps - 1)::bigint;
  ELSE
    RAISE EXCEPTION 'Ambiente inválido: %', p_ambiente;
  END IF;
END;
$$;

REVOKE EXECUTE ON FUNCTION nfse_reservar_numero_ambiente(TEXT) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION nfse_reservar_numero_ambiente(TEXT) FROM anon;
REVOKE EXECUTE ON FUNCTION nfse_reservar_numero_ambiente(TEXT) FROM authenticated;

-- Conferência
SELECT ambiente, serie_dps,
       proximo_numero_dps          AS proximo_homologacao,
       proximo_numero_dps_producao AS proximo_producao
  FROM nfse_config WHERE id = 1;
