import type { NextApiRequest, NextApiResponse } from 'next'
import { requireUser } from '@/lib/apiAuth'
import { dbFiscal } from '@/lib/nfse/db'
import { CertificadoErro, cifrar, diasParaVencer, lerPfx } from '@/lib/nfse/certificado'

/**
 * POST /api/nfse/certificado  { pfxBase64, senha }
 * Valida o A1 (senha, validade, CNPJ = prestador), grava cifrado e devolve só metadados.
 * O .pfx e a senha nunca são devolvidos nem logados.
 */

export const config = { api: { bodyParser: { sizeLimit: '256kb' } } }

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  const user = await requireUser(req, res)
  if (!user) return
  res.setHeader('Cache-Control', 'no-store')
  if (req.method !== 'POST') return res.status(405).end()

  const { pfxBase64, senha } = (req.body || {}) as { pfxBase64?: string; senha?: string }
  if (!pfxBase64 || typeof pfxBase64 !== 'string') return res.status(400).json({ error: 'Envie o arquivo .pfx.' })
  if (typeof senha !== 'string' || !senha) return res.status(400).json({ error: 'Informe a senha do certificado.' })

  try {
    const pfx = Buffer.from(pfxBase64.replace(/^data:[^,]*,/, ''), 'base64')
    const cert = lerPfx(pfx, senha)

    if (diasParaVencer(cert.validade) < 0) {
      return res.status(400).json({ error: `Certificado vencido em ${cert.validade.toLocaleDateString('pt-BR')}.` })
    }
    if (!cert.cnpj) {
      return res.status(400).json({ error: 'Não foi possível identificar o CNPJ no certificado. Use um e-CNPJ A1.' })
    }

    const db = dbFiscal()
    const { data: cfg, error: cfgErr } = await db
      .from('nfse_config')
      .select('prestador_cnpj')
      .eq('id', 1)
      .single()
    if (cfgErr || !cfg) return res.status(500).json({ error: 'Configuração fiscal não encontrada. Rode a migration.' })

    if (cfg.prestador_cnpj && cfg.prestador_cnpj !== cert.cnpj) {
      return res.status(400).json({
        error: `O certificado é do CNPJ ${cert.cnpj}, diferente do prestador configurado (${cfg.prestador_cnpj}).`,
      })
    }

    const agora = new Date().toISOString()
    const { error: certErr } = await db.from('nfse_certificado').upsert({
      id: 1,
      pfx_cifrado: cifrar(pfx),
      senha_cifrada: cifrar(senha),
      atualizado_por: user.id,
      updated_at: agora,
    })
    if (certErr) return res.status(500).json({ error: certErr.message })

    const { error: upErr } = await db
      .from('nfse_config')
      .update({
        cert_titular: cert.titular,
        cert_cnpj: cert.cnpj,
        cert_validade: cert.validade.toISOString(),
        // Primeiro certificado define o CNPJ do prestador
        ...(cfg.prestador_cnpj ? {} : { prestador_cnpj: cert.cnpj }),
        updated_at: agora,
      })
      .eq('id', 1)
    if (upErr) return res.status(500).json({ error: upErr.message })

    return res.status(200).json({
      titular: cert.titular,
      cnpj: cert.cnpj,
      validade: cert.validade.toISOString(),
      diasParaVencer: diasParaVencer(cert.validade),
    })
  } catch (e: any) {
    if (e instanceof CertificadoErro) return res.status(400).json({ error: e.message })
    console.error('Erro ao salvar certificado NFS-e:', e?.message)
    return res.status(500).json({ error: 'Erro ao processar o certificado.' })
  }
}
