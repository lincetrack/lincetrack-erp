import type { NextApiRequest, NextApiResponse } from 'next'
import { requireUser } from '@/lib/apiAuth'
import { dbFiscal } from '@/lib/nfse/db'

/** GET /api/nfse/{id}/xml?tipo=nfse|dps|cancelamento -> download do XML guardado. */
export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  const user = await requireUser(req, res)
  if (!user) return
  if (req.method !== 'GET') return res.status(405).end()

  const tipo = String(req.query.tipo || 'nfse')
  const coluna = ({ nfse: 'xml_nfse', dps: 'xml_dps', cancelamento: 'xml_evento_cancelamento' } as const)[
    tipo as 'nfse' | 'dps' | 'cancelamento'
  ]
  if (!coluna) return res.status(400).json({ error: 'tipo inválido (nfse, dps ou cancelamento).' })

  const { data, error } = await dbFiscal()
    .from('nfses')
    .select(`id, numero_nfse, numero_dps, chave_acesso, ${coluna}`)
    .eq('id', String(req.query.id))
    .single()
  if (error || !data) return res.status(404).json({ error: 'NFS-e não encontrada.' })
  const xml = (data as any)[coluna] as string | null
  if (!xml) return res.status(404).json({ error: 'XML não disponível para esta nota.' })

  const nome = `${tipo === 'nfse' ? 'NFSe' : tipo === 'dps' ? 'DPS' : 'Cancelamento'}_${data.numero_nfse || data.numero_dps}.xml`
  res.setHeader('Content-Type', 'application/xml; charset=utf-8')
  res.setHeader('Content-Disposition', `attachment; filename="${nome}"`)
  res.setHeader('Cache-Control', 'no-store')
  return res.status(200).send(xml)
}
