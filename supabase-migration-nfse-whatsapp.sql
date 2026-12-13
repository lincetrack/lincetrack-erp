-- =====================================================================
-- NFS-e: permite registrar envios de PDF da nota no whatsapp_logs
-- Rodar no Supabase: SQL Editor -> colar e executar (idempotente).
-- Depende de supabase-migration-nfse.sql (coluna whatsapp_logs.nfse_id).
-- =====================================================================

ALTER TABLE whatsapp_logs DROP CONSTRAINT IF EXISTS whatsapp_logs_tipo_check;
ALTER TABLE whatsapp_logs ADD CONSTRAINT whatsapp_logs_tipo_check
  CHECK (tipo IN ('cobranca', 'recobranca', 'nfse'));
