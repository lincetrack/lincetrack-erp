import type { NextApiRequest, NextApiResponse } from 'next'
import { requireUser } from '@/lib/apiAuth'
import { emitirNfse } from '@/lib/nfse/emissao'
import { responderErro } from '@/lib/nfse/respostaApi'

export const config = { maxDuration: 60 }

/**
 * POST /api/nfse/emitir { faturaId } -> emite UMA NFS-e.
 * O lote é feito pela tela chamando esta rota em sequência.
 * 200 { situacao: 'emitida'|'rejeitada'|'processando', nota, ... }
 */
export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  const user = await requireUser(req, res)
  if (!user) return
  res.setHeader('Cache-Control', 'no-store')
  if (req.method !== 'POST') return res.status(405).end()

  const { faturaId } = req.body || {}
  if (!faturaId || typeof faturaId !== 'string') return res.status(400).json({ error: 'Informe faturaId.' })
  try {
    return res.status(200).json(await emitirNfse(faturaId, user.id))
  } catch (e) {
    return responderErro(res, e)
  }
}
