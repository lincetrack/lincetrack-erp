import type { NextApiRequest, NextApiResponse } from 'next'
import { requireUser } from '@/lib/apiAuth'
import { preverEmissao } from '@/lib/nfse/emissao'
import { responderErro } from '@/lib/nfse/respostaApi'

/** POST /api/nfse/validar { faturaIds: string[] } -> prévia/pendências por fatura (não emite nada). */
export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  const user = await requireUser(req, res)
  if (!user) return
  res.setHeader('Cache-Control', 'no-store')
  if (req.method !== 'POST') return res.status(405).end()

  const ids = (req.body || {}).faturaIds
  if (!Array.isArray(ids) || !ids.length || ids.length > 200 || !ids.every(i => typeof i === 'string')) {
    return res.status(400).json({ error: 'Informe faturaIds (1 a 200).' })
  }
  try {
    return res.status(200).json(await preverEmissao(ids))
  } catch (e) {
    return responderErro(res, e)
  }
}
