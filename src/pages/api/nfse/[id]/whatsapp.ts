import type { NextApiRequest, NextApiResponse } from 'next'
import { requireUser } from '@/lib/apiAuth'
import { dbFiscal } from '@/lib/nfse/db'
import { baixarPdf } from '@/lib/nfse/pdf'
import { zapiService } from '@/services/zapiService'
import { legendaNfse, nomeArquivoNfse } from '@/lib/nfse/mensagem'
import { segundosDesdeUltimoEnvio } from '@/lib/cobranca'

/** Proteção do número: intervalo mínimo entre envios de WhatsApp. */
const INTERVALO_MINIMO_S = 20

export const config = { maxDuration: 60 }

/**
 * POST /api/nfse/{id}/whatsapp -> envia o PDF da NFS-e ao telefone do cliente.
 * Respeita WHATSAPP_TEST_NUMBER (modo teste) e registra em whatsapp_logs (tipo 'nfse').
 */
export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  const user = await requireUser(req, res)
  if (!user) return
  res.setHeader('Cache-Control', 'no-store')
  if (req.method !== 'POST') return res.status(405).end()

  const db = dbFiscal()
  const { data: nota } = await db
    .from('nfses')
    .select('id, fatura_id, cliente_id, situacao, numero_nfse, competencia, tomador_nome')
    .eq('id', String(req.query.id))
    .single()
  if (!nota) return res.status(404).json({ error: 'NFS-e não encontrada.' })
  if (nota.situacao !== 'emitida') return res.status(409).json({ error: 'Só é possível enviar notas emitidas.' })

  const { data: cliente } = await db.from('clientes').select('nome, telefone').eq('id', nota.cliente_id).single()
  const destino = process.env.WHATSAPP_TEST_NUMBER?.trim() || cliente?.telefone
  if (!destino) return res.status(422).json({ error: 'Cliente sem telefone cadastrado.' })

  const desde = await segundosDesdeUltimoEnvio()
  if (desde !== null && desde < INTERVALO_MINIMO_S) {
    const aguardar = Math.ceil(INTERVALO_MINIMO_S - desde)
    res.setHeader('Retry-After', String(aguardar))
    return res.status(429).json({ error: `Aguarde ${aguardar} s antes do próximo envio (proteção do número de WhatsApp).` })
  }

  let pdf: Buffer
  try {
    pdf = await baixarPdf(nota.id)
  } catch (e: any) {
    return res.status(400).json({ error: e?.message || 'Erro ao gerar o PDF.' })
  }

  const result = await zapiService.sendDocument(destino, {
    base64: pdf.toString('base64'),
    nome: nomeArquivoNfse(nota.numero_nfse, nota.competencia),
    legenda: legendaNfse(cliente?.nome || nota.tomador_nome, nota.numero_nfse, nota.competencia),
  })

  await db.from('whatsapp_logs').insert({
    fatura_id: nota.fatura_id,
    nfse_id: nota.id,
    cliente_nome: cliente?.nome || nota.tomador_nome,
    telefone: destino,
    tipo: 'nfse',
    status: result.success ? 'sucesso' : 'erro',
    erro: result.success ? null : result.error || 'Erro desconhecido',
  })

  if (!result.success) return res.status(502).json({ error: result.error || 'Falha ao enviar pelo WhatsApp.' })
  return res.status(200).json({ ok: true })
}
