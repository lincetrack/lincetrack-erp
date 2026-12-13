import type { NextApiRequest, NextApiResponse } from 'next'
import { createClient } from '@supabase/supabase-js'
import { zapiService } from '@/services/zapiService'
import { generateBillingMessage } from '@/utils/formatters'

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
)

function sleep(ms: number) {
  return new Promise<void>(resolve => setTimeout(resolve, ms))
}

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== 'POST') return res.status(405).end()

  const today = new Date().toISOString().split('T')[0]

  const { data: faturas, error } = await supabase
    .from('faturas')
    .select('*')
    .eq('data_vencimento', today)
    .eq('enviado_whatsapp', false)
    .neq('status', 'pago')

  if (error) return res.status(500).json({ error: error.message })

  if (!faturas || faturas.length === 0) {
    return res.status(200).json({ sent: 0, failed: 0, message: 'Nenhuma fatura pendente para enviar hoje' })
  }

  const results = { sent: 0, failed: 0, errors: [] as string[] }

  for (let i = 0; i < faturas.length; i++) {
    const fatura = faturas[i]

    const { data: cliente } = await supabase
      .from('clientes')
      .select('telefone')
      .eq('id', fatura.cliente_id)
      .single()

    if (!cliente?.telefone) {
      results.failed++
      results.errors.push(`${fatura.cliente_nome}: telefone não encontrado`)
      continue
    }

    const [year, month] = fatura.data_vencimento.split('-')
    const period = `${month}/${year}`
    const message = generateBillingMessage(fatura.cliente_nome, period, fatura.valor)

    const testNumber = process.env.WHATSAPP_TEST_NUMBER?.trim()
    const destination = testNumber || cliente.telefone

    const result = await zapiService.sendMessage(destination, message)

    if (result.success) {
      // Envia segunda mensagem com CNPJ para facilitar o Pix
      await sleep(2000)
      await zapiService.sendMessage(destination, '63.061.943/0001-44')
      await supabase.from('faturas').update({ enviado_whatsapp: true }).eq('id', fatura.id)
      results.sent++
    } else {
      results.failed++
      results.errors.push(`${fatura.cliente_nome}: ${result.error}`)
    }

    // Intervalo aleatório de 22 a 30 segundos entre cada cliente
    if (i < faturas.length - 1) {
      const delay = Math.floor(Math.random() * 9000) + 22000
      await sleep(delay)
    }
  }

  return res.status(200).json(results)
}
