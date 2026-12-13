-- =====================================================================
-- NFS-e: o Id da DPS (município + CNPJ + série + número) é o mesmo nos dois
-- ambientes. A unicidade passa a ser por (ambiente, id_dps), senão a DPS nº 1
-- de produção colide com a nº 1 de homologação.
-- Também devolve o contador de produção para 1 se nenhuma nota de produção existir
-- (as tentativas que falharam por essa colisão consumiram números sem enviar nada).
-- Rodar uma vez no SQL Editor do Supabase. Pode rodar de novo sem efeito colateral.
-- =====================================================================

DO $$
DECLARE r RECORD;
BEGIN
  -- remove qualquer UNIQUE apenas em id_dps (constraint e/ou índice)
  FOR r IN
    SELECT con.conname
      FROM pg_constraint con
      JOIN pg_class t ON t.oid = con.conrelid
     WHERE t.relname = 'nfses' AND con.contype = 'u'
       AND array_length(con.conkey, 1) = 1
       AND (SELECT attname FROM pg_attribute WHERE attrelid = t.oid AND attnum = con.conkey[1]) = 'id_dps'
  LOOP
    EXECUTE format('ALTER TABLE nfses DROP CONSTRAINT %I', r.conname);
  END LOOP;
  FOR r IN
    SELECT i.relname AS idx
      FROM pg_index x
      JOIN pg_class i ON i.oid = x.indexrelid
      JOIN pg_class t ON t.oid = x.indrelid
     WHERE t.relname = 'nfses' AND x.indisunique AND NOT x.indisprimary
       AND x.indnatts = 1
       AND (SELECT attname FROM pg_attribute WHERE attrelid = t.oid AND attnum = x.indkey[0]) = 'id_dps'
  LOOP
    EXECUTE format('DROP INDEX IF EXISTS %I', r.idx);
  END LOOP;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS uq_nfses_ambiente_id_dps ON nfses(ambiente, id_dps);

UPDATE nfse_config
   SET proximo_numero_dps_producao = 1, updated_at = now()
 WHERE id = 1
   AND NOT EXISTS (SELECT 1 FROM nfses WHERE ambiente = 'producao');

-- Conferência: deve listar uq_nfses_ambiente_id_dps e o contador de produção
SELECT indexname, indexdef FROM pg_indexes WHERE tablename = 'nfses' AND indexdef ILIKE '%id_dps%';
SELECT ambiente, proximo_numero_dps AS proximo_homologacao, proximo_numero_dps_producao AS proximo_producao
  FROM nfse_config WHERE id = 1;
