-- Tabela de logs de envio WhatsApp
CREATE TABLE IF NOT EXISTS whatsapp_logs (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  fatura_id UUID REFERENCES faturas(id) ON DELETE SET NULL,
  cliente_nome TEXT NOT NULL,
  telefone TEXT NOT NULL,
  tipo TEXT NOT NULL CHECK (tipo IN ('cobranca', 'recobranca')),
  status TEXT NOT NULL CHECK (status IN ('sucesso', 'erro')),
  erro TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Index para consultas por data
CREATE INDEX idx_whatsapp_logs_created_at ON whatsapp_logs(created_at DESC);

-- RLS
ALTER TABLE whatsapp_logs ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Authenticated users can read whatsapp_logs"
  ON whatsapp_logs FOR SELECT
  TO authenticated
  USING (true);

CREATE POLICY "Authenticated users can insert whatsapp_logs"
  ON whatsapp_logs FOR INSERT
  TO authenticated
  WITH CHECK (true);

-- Service role (API routes) também precisa de acesso
CREATE POLICY "Service role full access whatsapp_logs"
  ON whatsapp_logs FOR ALL
  TO service_role
  USING (true)
  WITH CHECK (true);
