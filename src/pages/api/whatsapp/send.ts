import type { NextApiRequest, NextApiResponse } from 'next'
import { requireUser } from '@/lib/apiAuth'
import { supabaseAdmin, enviarMensagemFatura, segundosDesdeUltimoEnvio } from '@/lib/cobranca'

/** Proteção do número: intervalo mínimo entre envios manuais (e com a automação). */
const INTERVALO_MINIMO_MANUAL_S = 20

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  const user = await requireUser(req, res)
  if (!user) return

  if (req.method !== 'POST') return res.status(405).end()

  const { faturaId, tipo } = req.body as { faturaId: string; tipo: 'cobranca' | 'recobranca' }

  if (!faturaId) return res.status(400).json({ error: 'faturaId obrigatório' })

  const { data: fatura, error: faturaError } = await supabaseAdmin
    .from('faturas')
    .select('*')
    .eq('id', faturaId)
    .single()

  if (faturaError || !fatura) return res.status(404).json({ error: 'Fatura não encontrada' })

  if (fatura.status === 'pago') {
    return res.status(400).json({ error: 'Fatura já está paga. Envio cancelado.' })
  }

  const desde = await segundosDesdeUltimoEnvio()
  if (desde !== null && desde < INTERVALO_MINIMO_MANUAL_S) {
    const aguardar = Math.ceil(INTERVALO_MINIMO_MANUAL_S - desde)
    res.setHeader('Retry-After', String(aguardar))
    return res.status(429).json({
      error: `Aguarde ${aguardar} s antes do próximo envio (proteção do número de WhatsApp).`,
      aguardar,
    })
  }

  const result = await enviarMensagemFatura(fatura, tipo === 'recobranca' ? 'recobranca' : 'cobranca', 'manual')

  if (!result.success) {
    const status = result.error === 'Telefone do cliente não encontrado' ? 404 : 500
    return res.status(status).json({ error: result.error })
  }

  await supabaseAdmin
    .from('faturas')
    .update({ enviado_whatsapp: true })
    .eq('id', faturaId)

  return res.status(200).json({ success: true })
}
