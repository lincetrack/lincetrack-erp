import type { NextApiRequest, NextApiResponse } from 'next'
import { requireUser } from '@/lib/apiAuth'
import { dbFiscal } from '@/lib/nfse/db'
import { carregarConfigFiscal, pendenciasBloqueantes, pendenciasEmissao } from '@/lib/nfse/config'
import { diasParaVencer } from '@/lib/nfse/certificado'
import { somenteDigitos, validarCNPJ } from '@/utils/documento'

/**
 * GET  /api/nfse/config  -> configuração fiscal + serviço padrão + situação do certificado + pendências
 * PUT  /api/nfse/config  -> atualiza campos permitidos da configuração
 *
 * Os serviços (nfse_servicos) são editados direto pelo Supabase client (RLS permite).
 * Troca para ambiente 'producao' exige { confirmarProducao: true }.
 */

const NUMERICOS_PERCENTUAIS = [
  'aliquota_simples_nacional',
  'trib_aprox_federal',
  'trib_aprox_estadual',
  'trib_aprox_municipal',
] as const

function validarPut(body: any): { campos: Record<string, any>; erro?: string } {
  const campos: Record<string, any> = {}

  if (body.prestador_cnpj !== undefined) {
    const cnpj = somenteDigitos(String(body.prestador_cnpj || ''))
    if (cnpj && !validarCNPJ(cnpj)) return { campos, erro: 'CNPJ do prestador inválido.' }
    campos.prestador_cnpj = cnpj || null
  }
  for (const k of ['prestador_razao_social', 'prestador_im', 'prestador_email', 'modelo_descricao'] as const) {
    if (body[k] !== undefined) campos[k] = body[k] === null ? null : String(body[k]).trim() || null
  }
  if (body.prestador_telefone !== undefined) {
    campos.prestador_telefone = somenteDigitos(String(body.prestador_telefone || '')) || null
  }
  if (body.prestador_im !== undefined && campos.prestador_im) {
    campos.prestador_im = somenteDigitos(campos.prestador_im) || null
  }
  if (body.prestador_codigo_ibge !== undefined) {
    const ibge = somenteDigitos(String(body.prestador_codigo_ibge || ''))
    if (!/^\d{7}$/.test(ibge)) return { campos, erro: 'Código IBGE do município deve ter 7 dígitos.' }
    campos.prestador_codigo_ibge = ibge
  }
  if (body.modelo_descricao !== undefined && !campos.modelo_descricao) {
    return { campos, erro: 'O modelo da descrição não pode ficar vazio.' }
  }

  for (const k of ['op_simples_nacional', 'reg_apuracao_sn', 'reg_especial_trib'] as const) {
    if (body[k] !== undefined) {
      const n = Number(body[k])
      if (!Number.isInteger(n) || n < 0 || n > 9) return { campos, erro: `Valor inválido para ${k}.` }
      campos[k] = n
    }
  }
  for (const k of NUMERICOS_PERCENTUAIS) {
    if (body[k] !== undefined) {
      if (body[k] === null || body[k] === '') {
        campos[k] = null
      } else {
        const n = Number(String(body[k]).replace(',', '.'))
        if (!Number.isFinite(n) || n < 0 || n > 100) return { campos, erro: `Percentual inválido em ${k} (0 a 100).` }
        campos[k] = Math.round(n * 100) / 100
      }
    }
  }

  if (body.serie_dps !== undefined) {
    const serie = String(body.serie_dps).trim()
    if (!/^\d{1,5}$/.test(serie)) return { campos, erro: 'Série da DPS deve ter de 1 a 5 dígitos.' }
    campos.serie_dps = serie
  }
  if (body.proximo_numero_dps !== undefined) {
    const n = Number(body.proximo_numero_dps)
    if (!Number.isSafeInteger(n) || n < 1 || String(n).length > 15) {
      return { campos, erro: 'Próximo número da DPS inválido.' }
    }
    campos.proximo_numero_dps = n
  }
  if (body.proximo_numero_dps_producao !== undefined) {
    const n = Number(body.proximo_numero_dps_producao)
    if (!Number.isSafeInteger(n) || n < 1 || String(n).length > 15) {
      return { campos, erro: 'Próximo número da DPS de produção inválido.' }
    }
    campos.proximo_numero_dps_producao = n
  }
  for (const k of ['leiaute_producao', 'leiaute_restrita'] as const) {
    if (body[k] === undefined) continue
    if (!['auto', '1.01', '1.02'].includes(body[k])) return { campos, erro: 'Versão do leiaute inválida (auto, 1.01 ou 1.02).' }
    campos[k] = body[k]
  }
  if (body.servico_padrao_id !== undefined) campos.servico_padrao_id = body.servico_padrao_id || null
  if (body.competencia_base !== undefined) {
    if (!['vencimento', 'pagamento'].includes(body.competencia_base)) {
      return { campos, erro: 'Base da competência inválida.' }
    }
    campos.competencia_base = body.competencia_base
  }
  if (body.ambiente !== undefined) {
    if (!['producao_restrita', 'producao'].includes(body.ambiente)) return { campos, erro: 'Ambiente inválido.' }
    if (body.ambiente === 'producao' && body.confirmarProducao !== true) {
      return { campos, erro: 'Confirme explicitamente a troca para o ambiente de Produção.' }
    }
    campos.ambiente = body.ambiente
  }

  return { campos }
}

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  const user = await requireUser(req, res)
  if (!user) return
  res.setHeader('Cache-Control', 'no-store')

  try {
    if (req.method === 'PUT') {
      const { campos, erro } = validarPut(req.body || {})
      if (erro) return res.status(400).json({ error: erro })
      if (Object.keys(campos).length) {
        // Não deixar o número da DPS voltar para trás de uma nota já registrada (cada ambiente tem o seu contador)
        const contadores: [string, 'producao_restrita' | 'producao', string][] = [
          ['proximo_numero_dps', 'producao_restrita', 'homologação'],
          ['proximo_numero_dps_producao', 'producao', 'produção'],
        ]
        for (const [campo, ambiente, nome] of contadores) {
          if (campos[campo] === undefined) continue
          const atual = await carregarConfigFiscal()
          const serie = campos.serie_dps ?? atual.config.serie_dps
          const { data: ultima } = await dbFiscal()
            .from('nfses')
            .select('numero_dps')
            .eq('ambiente', ambiente)
            .eq('serie', serie)
            .order('numero_dps', { ascending: false })
            .limit(1)
            .maybeSingle()
          if (ultima && campos[campo] <= Number(ultima.numero_dps)) {
            return res.status(400).json({
              error: `Já existe DPS nº ${ultima.numero_dps} na série ${serie} em ${nome}. O próximo número deve ser maior.`,
            })
          }
        }

        const { error } = await dbFiscal()
          .from('nfse_config')
          .update({ ...campos, updated_at: new Date().toISOString() })
          .eq('id', 1)
        if (error) return res.status(500).json({ error: error.message })
      }
    } else if (req.method !== 'GET') {
      return res.status(405).end()
    }

    const cfg = await carregarConfigFiscal()
    const validade = cfg.config.cert_validade
    return res.status(200).json({
      config: cfg.config,
      servico: cfg.servico,
      certificado: {
        instalado: cfg.temCertificado,
        titular: cfg.config.cert_titular,
        cnpj: cfg.config.cert_cnpj,
        validade,
        diasParaVencer: validade ? diasParaVencer(validade) : null,
      },
      pendencias: pendenciasEmissao(cfg),
      prontoParaEmitir: pendenciasBloqueantes(cfg).length === 0,
    })
  } catch (e: any) {
    return res.status(500).json({ error: e?.message || 'Erro ao carregar configuração fiscal' })
  }
}
