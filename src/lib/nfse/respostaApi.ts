import type { NextApiResponse } from 'next'
import { ErroEmissao } from './emissao'
import { CertificadoErro } from './certificado'

/** Converte erros do módulo fiscal em resposta HTTP padronizada { error, detalhes?, nota? }. */
export function responderErro(res: NextApiResponse, e: any) {
  if (e instanceof ErroEmissao) {
    return res.status(e.status).json({ error: e.message, detalhes: e.detalhes, nota: e.nota })
  }
  if (e instanceof CertificadoErro) return res.status(400).json({ error: e.message })
  console.error('Erro NFS-e:', e?.message)
  return res.status(500).json({ error: e?.message || 'Erro inesperado no módulo fiscal.' })
}
