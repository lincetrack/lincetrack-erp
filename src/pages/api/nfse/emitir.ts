import type { NextApiRequest, NextApiResponse } from 'next'
import { requireUser } from '@/lib/apiAuth'
import { emitirNfse } from '@/lib/nfse/emissao'
import { responderErro } from '@/lib/nfse/respostaApi'
import { garantirPdf } from '@/lib/nfse/pdf'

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
    const resultado = await emitirNfse(faturaId, user.id)
    if (resultado.situacao === 'emitida') {
      // PDF é conveniência: falha aqui não afeta a nota (gera de novo sob demanda)
      await garantirPdf(resultado.nota.id).catch(e => console.error('PDF NFS-e:', e?.message))
    }
    return res.status(200).json(resultado)
  } catch (e) {
    return responderErro(res, e)
  }
}
