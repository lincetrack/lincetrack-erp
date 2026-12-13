-- =====================================================================
-- Agendamento da cobrança automática (pg_cron + pg_net do Supabase)
-- Rodar no Supabase: SQL Editor, DEPOIS de supabase-migration-cobranca-automatica.sql
--
-- Substitua antes de executar:
--   <DOMINIO_PRODUCAO>  -> domínio do sistema na Vercel (ex.: gestao.lincetrack.com.br)
--   <CRON_SECRET>       -> mesmo valor da variável CRON_SECRET configurada na Vercel
--
-- Horário: pg_cron usa UTC. Brasília = UTC-3 (sem horário de verão).
--   '*/2 11-14 * * *'  =>  a cada 2 min, das 08:00 às 11:58 (Brasília), todos os dias
-- =====================================================================

CREATE EXTENSION IF NOT EXISTS pg_cron;
CREATE EXTENSION IF NOT EXISTS pg_net;

-- Remove agendamento anterior com o mesmo nome (se existir)
SELECT cron.unschedule(jobid) FROM cron.job WHERE jobname = 'cobranca-automatica';

SELECT cron.schedule(
  'cobranca-automatica',
  '*/2 11-14 * * *',
  $$
  SELECT net.http_post(
    url := 'https://<DOMINIO_PRODUCAO>/api/cron/cobranca-automatica',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer <CRON_SECRET>'
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 30000
  );
  $$
);

-- ---------------------------------------------------------------------
-- Consultas úteis
-- ---------------------------------------------------------------------
-- Ver o agendamento:
--   SELECT jobid, jobname, schedule, active FROM cron.job;
-- Últimas execuções:
--   SELECT start_time, status, return_message FROM cron.job_run_details ORDER BY start_time DESC LIMIT 20;
-- Respostas da rota (guardadas por algumas horas):
--   SELECT created, status_code, content FROM net._http_response ORDER BY created DESC LIMIT 20;
-- Pausar sem apagar:   use o botão "Pausar automação" em Configurações
-- Remover de vez:
--   SELECT cron.unschedule('cobranca-automatica');
