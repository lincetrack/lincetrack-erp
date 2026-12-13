import type { NextApiRequest, NextApiResponse } from 'next'
import { requireUser } from '@/lib/apiAuth'
import { carregarCertificado, carregarConfigFiscal } from '@/lib/nfse/config'
import { CertificadoErro } from '@/lib/nfse/certificado'
import { SEFIN_BASE_URL, SefinErroRede, testarConexao } from '@/lib/nfse/sefinClient'
import type { AmbienteNfse } from '@/types'

/**
 * POST /api/nfse/diagnostico  { ambiente? }
 * "Testar conexão": mTLS com a SEFIN usando o A1 salvo + consulta do convênio do município.
 * Informa também a região da Vercel (para diagnosticar bloqueio de IP fora do Brasil).
 */
export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  const user = await requireUser(req, res)
  if (!user) return
  res.setHeader('Cache-Control', 'no-store')
  if (req.method !== 'POST') return res.status(405).end()

  const regiao = process.env.VERCEL_REGION || 'local'

  try {
    const { config } = await carregarConfigFiscal()
    const pedido = (req.body || {}).ambiente
    const ambiente: AmbienteNfse =
      pedido === 'producao' || pedido === 'producao_restrita' ? pedido : config.ambiente

    const cert = await carregarCertificado()
    const r = await testarConexao(ambiente, cert, config.prestador_codigo_ibge)

    const resumo = typeof r.corpo === 'string' ? r.corpo.slice(0, 500) : r.corpo
    let mensagem: string
    if (r.ok) mensagem = 'Conexão com a SEFIN OK: certificado aceito e convênio do município consultado.'
    else if (r.status === 401 || r.status === 403)
      mensagem = 'A SEFIN recusou o acesso (certificado não aceito ou IP bloqueado).'
    else if (r.status === 404) mensagem = 'Conectou, mas o município não foi encontrado/conveniado nesta consulta.'
    else mensagem = `A SEFIN respondeu com HTTP ${r.status}.`

    return res.status(200).json({
      ok: r.ok,
      ambiente,
      url: SEFIN_BASE_URL[ambiente],
      status: r.status,
      duracaoMs: r.duracaoMs,
      regiao,
      mensagem,
      resposta: resumo,
    })
  } catch (e: any) {
    const status = e instanceof CertificadoErro ? 400 : 200
    return res.status(status).json({
      ok: false,
      regiao,
      timeout: e instanceof SefinErroRede ? e.timeout : false,
      mensagem: e?.message || 'Erro ao testar a conexão.',
    })
  }
}
