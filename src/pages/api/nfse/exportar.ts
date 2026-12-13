import type { NextApiRequest, NextApiResponse } from 'next'
import { requireUser } from '@/lib/apiAuth'
import { carregarConfigFiscal } from '@/lib/nfse/config'
import { gerarZipMensal } from '@/lib/nfse/exportacao'

export const config = { maxDuration: 60 }

/** GET /api/nfse/exportar?mes=AAAA-MM&base=emissao|competencia -> ZIP (xml/, pdf/, resumo.csv). */
export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  const user = await requireUser(req, res)
  if (!user) return
  if (req.method !== 'GET') return res.status(405).end()

  const base = req.query.base === 'competencia' ? 'competencia' : 'emissao'
  try {
    const { config: cfg } = await carregarConfigFiscal()
    const { buffer, nome } = await gerarZipMensal(String(req.query.mes || ''), base, cfg.ambiente)
    res.setHeader('Content-Type', 'application/zip')
    res.setHeader('Content-Disposition', `attachment; filename="${nome}"`)
    res.setHeader('Cache-Control', 'no-store')
    return res.status(200).send(buffer)
  } catch (e: any) {
    return res.status(400).json({ error: e?.message || 'Erro ao exportar.' })
  }
}
