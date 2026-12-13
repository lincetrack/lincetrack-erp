import type { NextApiRequest, NextApiResponse } from 'next'
import { requireUser } from '@/lib/apiAuth'
import { urlAssinadaPdf } from '@/lib/nfse/pdf'

export const config = { maxDuration: 30 }

/** GET /api/nfse/{id}/pdf -> { url } (link assinado do DANFSe, válido por 1 h; gera se faltar). */
export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  const user = await requireUser(req, res)
  if (!user) return
  res.setHeader('Cache-Control', 'no-store')
  if (req.method !== 'GET') return res.status(405).end()
  try {
    return res.status(200).json({ url: await urlAssinadaPdf(String(req.query.id)) })
  } catch (e: any) {
    return res.status(400).json({ error: e?.message || 'Erro ao gerar o PDF.' })
  }
}
