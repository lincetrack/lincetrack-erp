-- =============================================================================
-- Permite mais de um cadastro de cliente com o mesmo CPF/CNPJ
-- (ex.: a mesma empresa controlada em dois cadastros, com faturas separadas).
--
-- Seguro: faturas, NFS-e, cobrança, veículos e contratos se ligam ao cliente
-- pelo id, nunca pelo CPF/CNPJ. O sistema passa a AVISAR (não bloquear) quando
-- o documento já existe em outro cadastro.
-- Rode uma vez no SQL Editor do Supabase.
-- =============================================================================

DO $$
DECLARE r record;
BEGIN
  FOR r IN
    SELECT con.conname
    FROM pg_constraint con
    JOIN pg_class rel ON rel.oid = con.conrelid
    JOIN pg_attribute att ON att.attrelid = rel.oid AND att.attnum = ANY (con.conkey)
    WHERE rel.relname = 'clientes'
      AND con.contype = 'u'
      AND att.attname = 'cnpj'
      AND array_length(con.conkey, 1) = 1
  LOOP
    EXECUTE format('ALTER TABLE clientes DROP CONSTRAINT %I', r.conname);
    RAISE NOTICE 'Removida a restrição única %', r.conname;
  END LOOP;
END $$;

-- índice comum (não único) para a busca por documento continuar rápida
CREATE INDEX IF NOT EXISTS idx_clientes_cnpj ON clientes(cnpj);

-- conferência: deve retornar 0 linhas
SELECT conname FROM pg_constraint
WHERE conrelid = 'clientes'::regclass AND contype = 'u'
  AND conkey = ARRAY[(SELECT attnum FROM pg_attribute WHERE attrelid = 'clientes'::regclass AND attname = 'cnpj')];
