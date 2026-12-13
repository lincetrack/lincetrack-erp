import type { NextApiRequest, NextApiResponse } from 'next'
import { requireUser } from '@/lib/apiAuth'
import { montarMensagensCobranca } from '@/lib/cobranca'
import { gerarDanfse } from '@/lib/nfse/danfse'
import { nfseExemploXml } from '@/lib/nfse/exemplo'
import { carregarConfigFiscal } from '@/lib/nfse/config'
import { legendaNfse, nomeArquivoNfse } from '@/lib/nfse/mensagem'
import { zapiService } from '@/services/zapiService'

export const config = { maxDuration: 60 }

type Cenario = 'cobranca' | 'recobranca' | 'nfse'

/**
 * POST /api/whatsapp/simulador { cenario, telefone }
 * Envia mensagens de TESTE com dados fictícios (Pix de R$ 0,01) para o número informado.
 * Não toca em faturas nem grava whatsapp_logs; ignora WHATSAPP_TEST_NUMBER (o destino é explícito).
 */
export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  const user = await requireUser(req, res)
  if (!user) return
  res.setHeader('Cache-Control', 'no-store')
  if (req.method !== 'POST') return res.status(405).end()

  const { cenario, telefone } = (req.body || {}) as { cenario?: Cenario; telefone?: string }
  const fone = String(telefone || '').replace(/\D/g, '')
  if (fone.length < 10 || fone.length > 13) return res.status(400).json({ error: 'Informe um WhatsApp válido com DDD.' })
  if (!['cobranca', 'recobranca', 'nfse'].includes(String(cenario))) return res.status(400).json({ error: 'Cenário inválido.' })

  const hoje = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' })
  const enviadas: string[] = []

  try {
    if (cenario === 'cobranca' || cenario === 'recobranca') {
      const fatura = { cliente_nome: 'Cliente Teste', valor: 0.01, data_vencimento: hoje, numero_fatura: 9999 }
      const { mensagem, pix } = montarMensagensCobranca(fatura, cenario)
      const r1 = await zapiService.sendMessage(fone, mensagem)
      if (!r1.success) return res.status(502).json({ error: r1.error || 'Falha ao enviar a mensagem.' })
      enviadas.push('Mensagem de ' + (cenario === 'cobranca' ? 'cobrança' : 'recobrança'))
      await new Promise(r => setTimeout(r, 2000))
      const r2 = await zapiService.sendMessage(fone, pix)
      if (!r2.success) return res.status(502).json({ error: 'A 1ª mensagem foi, mas o Pix falhou: ' + (r2.error || ''), enviadas })
      enviadas.push('Pix Copia e Cola de R$ 0,01')
    } else {
      // usa o serviço padrão cadastrado (código, NBS, alíquota e descrição), como na emissão real
      const { config: cfg, servico } = await carregarConfigFiscal().catch(() => ({ config: null, servico: null }) as any)
      const ex = nfseExemploXml(new Date(), servico, cfg?.modelo_descricao || undefined)
      const pdf = await gerarDanfse(ex.xml)
      const r = await zapiService.sendDocument(fone, {
        base64: pdf.toString('base64'),
        nome: nomeArquivoNfse(ex.numero, ex.competencia) + ' (EXEMPLO)',
        legenda: legendaNfse(ex.tomador, ex.numero, ex.competencia),
      })
      if (!r.success) return res.status(502).json({ error: r.error || 'Falha ao enviar o PDF.' })
      enviadas.push('PDF da NFS-e de exemplo com a mensagem na legenda')
    }
    return res.status(200).json({ ok: true, enviadas })
  } catch (e: any) {
    return res.status(500).json({ error: e?.message || 'Erro no simulador.', enviadas })
  }
}
