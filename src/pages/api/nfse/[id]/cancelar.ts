import type { NextApiRequest, NextApiResponse } from 'next'
import { requireUser } from '@/lib/apiAuth'
import { cancelarNfse } from '@/lib/nfse/emissao'
import { responderErro } from '@/lib/nfse/respostaApi'

export const config = { maxDuration: 60 }

/** POST /api/nfse/{id}/cancelar { codigoMotivo: 1|2|9, justificativa (15-255) } */
export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  const user = await requireUser(req, res)
  if (!user) return
  res.setHeader('Cache-Control', 'no-store')
  if (req.method !== 'POST') return res.status(405).end()

  const { codigoMotivo, justificativa } = req.body || {}
  if (typeof justificativa !== 'string') return res.status(400).json({ error: 'Informe a justificativa.' })
  try {
    const nota = await cancelarNfse(String(req.query.id), Number(codigoMotivo), justificativa, user.id)
    return res.status(200).json({ situacao: 'cancelada', nota })
  } catch (e) {
    return responderErro(res, e)
  }
}
