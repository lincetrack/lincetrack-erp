import type { NextApiRequest, NextApiResponse } from 'next'
import { requireUser } from '@/lib/apiAuth'
import { reconciliarNfse } from '@/lib/nfse/emissao'
import { responderErro } from '@/lib/nfse/respostaApi'

export const config = { maxDuration: 60 }

/** POST /api/nfse/{id}/reconciliar -> consulta a SEFIN para uma nota presa em "processando". */
export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  const user = await requireUser(req, res)
  if (!user) return
  res.setHeader('Cache-Control', 'no-store')
  if (req.method !== 'POST') return res.status(405).end()
  try {
    return res.status(200).json(await reconciliarNfse(String(req.query.id)))
  } catch (e) {
    return responderErro(res, e)
  }
}
