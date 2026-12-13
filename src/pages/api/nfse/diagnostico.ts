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
    const t = await testarConexao(ambiente, cert, config.prestador_codigo_ibge)

    const ok = t.convenio.ok && t.sefinOk && t.aderenteEmissorNacional !== false
    let mensagem: string
    if (ok) {
      mensagem = 'Conexão OK: certificado aceito, município conveniado ao Emissor Nacional e SEFIN respondendo.'
    } else if ([t.convenio.status, t.sefin.status].some(s => s === 401 || s === 403 || s === 495 || s === 496)) {
      mensagem = 'O governo recusou o acesso (certificado não aceito ou IP bloqueado).'
    } else if (t.convenio.ok && t.aderenteEmissorNacional === false) {
      mensagem = 'Conectou, mas o município não está aderente ao Emissor Nacional nesta consulta.'
    } else if (!t.convenio.ok) {
      mensagem = `A consulta do convênio do município respondeu HTTP ${t.convenio.status}.`
    } else {
      mensagem = `A SEFIN respondeu HTTP ${t.sefin.status} de forma inesperada.`
    }

    return res.status(200).json({
      ok,
      ambiente,
      url: SEFIN_BASE_URL[ambiente],
      status: ok ? 200 : (t.convenio.ok ? t.sefin.status : t.convenio.status),
      duracaoMs: t.duracaoMs,
      regiao,
      mensagem,
      resposta: {
        convenio: typeof t.convenio.corpo === 'string' ? t.convenio.corpo.slice(0, 300) : t.convenio.corpo,
        sefin: typeof t.sefin.corpo === 'string' ? t.sefin.corpo.slice(0, 300) : t.sefin.corpo,
      },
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
