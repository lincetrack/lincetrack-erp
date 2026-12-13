import type { NextApiRequest, NextApiResponse } from 'next'
import { requireUser } from '@/lib/apiAuth'
import { supabaseAdmin as supabase, hojeBrasil } from '@/lib/cobranca'

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  const user = await requireUser(req, res)
  if (!user) return

  if (req.method !== 'POST') return res.status(405).end()

  const today = hojeBrasil()

  const { data: faturas, error } = await supabase
    .from('faturas')
    .select('id, cliente_nome')
    .eq('data_vencimento', today)
    .eq('enviado_whatsapp', false)
    .neq('status', 'pago')

  if (error) return res.status(500).json({ error: error.message })

  return res.status(200).json({ faturas: faturas || [] })
}
