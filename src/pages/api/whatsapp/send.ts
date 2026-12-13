import type { NextApiRequest, NextApiResponse } from 'next'
import { requireUser } from '@/lib/apiAuth'
import { createClient } from '@supabase/supabase-js'
import { zapiService } from '@/services/zapiService'
import { generateBillingMessage, generateOverdueMessage } from '@/utils/formatters'

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
)

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  const user = await requireUser(req, res)
  if (!user) return

  if (req.method !== 'POST') return res.status(405).end()

  const { faturaId, tipo } = req.body as { faturaId: string; tipo: 'cobranca' | 'recobranca' }

  if (!faturaId) return res.status(400).json({ error: 'faturaId obrigatório' })

  const { data: fatura, error: faturaError } = await supabase
    .from('faturas')
    .select('*')
    .eq('id', faturaId)
    .single()

  if (faturaError || !fatura) return res.status(404).json({ error: 'Fatura não encontrada' })

  if (fatura.status === 'pago') {
    return res.status(400).json({ error: 'Fatura já está paga. Envio cancelado.' })
  }

  const { data: cliente } = await supabase
    .from('clientes')
    .select('telefone')
    .eq('id', fatura.cliente_id)
    .single()

  if (!cliente?.telefone) return res.status(404).json({ error: 'Telefone do cliente não encontrado' })

  const [year, month] = fatura.data_vencimento.split('-')
  const period = `${month}/${year}`

  const message =
    tipo === 'recobranca'
      ? generateOverdueMessage(fatura.cliente_nome, period, fatura.valor)
      : generateBillingMessage(fatura.cliente_nome, period, fatura.valor)

  const testNumber = process.env.WHATSAPP_TEST_NUMBER?.trim()
  const destination = testNumber || cliente.telefone

  const result = await zapiService.sendMessage(destination, message)

  // Grava log no banco
  await supabase.from('whatsapp_logs').insert({
    fatura_id: faturaId,
    cliente_nome: fatura.cliente_nome,
    telefone: destination,
    tipo: tipo || 'cobranca',
    status: result.success ? 'sucesso' : 'erro',
    erro: result.success ? null : (result.error || 'Erro desconhecido'),
  })

  if (!result.success) {
    return res.status(500).json({ error: result.error || 'Falha ao enviar mensagem' })
  }

  // Envia segunda mensagem com CNPJ para facilitar o Pix
  await new Promise(resolve => setTimeout(resolve, 2000))
  await zapiService.sendMessage(destination, '63.061.943/0001-44')

  await supabase
    .from('faturas')
    .update({ enviado_whatsapp: true })
    .eq('id', faturaId)

  return res.status(200).json({ success: true })
}
