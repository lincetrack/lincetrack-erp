-- Habilita RLS na tabela propostas_comerciais.
-- Antes desta migration a tabela era acessível sem login usando a anon key
-- (que é pública, vai no JavaScript do navegador).
-- Rodar no Supabase: SQL Editor -> colar e executar.

ALTER TABLE propostas_comerciais ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Usuarios autenticados podem ver propostas" ON propostas_comerciais;
DROP POLICY IF EXISTS "Usuarios autenticados podem inserir propostas" ON propostas_comerciais;
DROP POLICY IF EXISTS "Usuarios autenticados podem atualizar propostas" ON propostas_comerciais;
DROP POLICY IF EXISTS "Usuarios autenticados podem excluir propostas" ON propostas_comerciais;

CREATE POLICY "Usuarios autenticados podem ver propostas"
  ON propostas_comerciais FOR SELECT TO authenticated USING (true);

CREATE POLICY "Usuarios autenticados podem inserir propostas"
  ON propostas_comerciais FOR INSERT TO authenticated WITH CHECK (true);

CREATE POLICY "Usuarios autenticados podem atualizar propostas"
  ON propostas_comerciais FOR UPDATE TO authenticated USING (true) WITH CHECK (true);

CREATE POLICY "Usuarios autenticados podem excluir propostas"
  ON propostas_comerciais FOR DELETE TO authenticated USING (true);
