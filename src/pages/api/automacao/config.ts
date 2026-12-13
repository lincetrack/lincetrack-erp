import type { NextApiRequest, NextApiResponse } from 'next'
import { requireUser } from '@/lib/apiAuth'
import { supabaseAdmin, hojeBrasil, janelasDoDia, regraDaConfig, limiteDiarioDaConfig } from '@/lib/cobranca'

/** Limite do parâmetro "enviar cobrança N dias antes do vencimento". */
const MAX_DIAS_ANTES = 15

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  const user = await requireUser(req, res)
  if (!user) return

  res.setHeader('Cache-Control', 'no-store')

  if (req.method === 'PUT') {
    const { ativo, dias_antes_cobranca, limite_diario } = req.body as {
      ativo?: boolean
      dias_antes_cobranca?: number
      limite_diario?: number
    }
    const campos: Record<string, unknown> = {}
    if (ativo !== undefined) {
      if (typeof ativo !== 'boolean') return res.status(400).json({ error: 'Informe ativo (true/false)' })
      campos.ativo = ativo
    }
    if (dias_antes_cobranca !== undefined) {
      const n = Number(dias_antes_cobranca)
      if (!Number.isInteger(n) || n < 0 || n > MAX_DIAS_ANTES) {
        return res.status(400).json({ error: `Dias antes do vencimento: de 0 a ${MAX_DIAS_ANTES}.` })
      }
      campos.dias_antes_cobranca = n
    }
    if (limite_diario !== undefined) {
      const n = Number(limite_diario)
      if (!Number.isInteger(n) || n < 1 || n > 1000) return res.status(400).json({ error: 'Limite diário: de 1 a 1000 clientes.' })
      campos.limite_diario = n
    }
    if (!Object.keys(campos).length) return res.status(400).json({ error: 'Nada para salvar' })

    const { error } = await supabaseAdmin
      .from('automacao_config')
      .update({ ...campos, updated_at: new Date().toISOString() })
      .eq('id', 1)
    if (error) {
      const migration = /limite_diario/.test(error.message)
        ? 'supabase-migration-whatsapp-limite-diario.sql'
        : /dias_antes_cobranca/.test(error.message)
          ? 'supabase-migration-cobranca-antecipada.sql'
          : null
      return res.status(migration ? 400 : 500).json({
        error: migration ? `Rode a migration ${migration} no Supabase.` : error.message,
      })
    }
  } else if (req.method !== 'GET') {
    return res.status(405).end()
  }

  // '*': dias_antes_cobranca só existe depois da migration
  const { data: config, error } = await supabaseAdmin.from('automacao_config').select('*').eq('id', 1).single()

  if (error || !config) {
    return res.status(200).json({ instalado: false })
  }

  const hoje = hojeBrasil()
  const regra = regraDaConfig(config)
  const janelas = janelasDoDia(hoje, regra)

  const contar = async (tipo: 'cobranca' | 'recobranca') => {
    if (!janelas) return 0
    const faixa = janelas[tipo]
    const de = faixa.de > config.data_inicio ? faixa.de : config.data_inicio
    if (de > faixa.ate) return 0
    let q = supabaseAdmin
      .from('faturas')
      .select('id', { count: 'exact', head: true })
      .gte('data_vencimento', de)
      .lte('data_vencimento', faixa.ate)
      .in('status', ['pendente', 'atrasado'])
      .is(tipo === 'cobranca' ? 'auto_cobranca_em' : 'auto_recobranca_em', null)
    if (tipo === 'cobranca') q = q.eq('enviado_whatsapp', false)
    const { count } = await q
    return count ?? 0
  }

  const [cobranca, recobranca, enviadosHoje] = await Promise.all([
    contar('cobranca'),
    contar('recobranca'),
    supabaseAdmin
      .from('whatsapp_logs')
      .select('id', { count: 'exact', head: true })
      .eq('origem', 'automatico')
      .gte('created_at', `${hoje}T00:00:00-03:00`),
  ])

  return res.status(200).json({
    instalado: true,
    ativo: config.ativo,
    data_inicio: config.data_inicio,
    dias_recobranca: regra.diasRecobranca,
    dias_antes_cobranca: regra.diasAntes,
    /** false enquanto a migration supabase-migration-cobranca-antecipada.sql não rodar */
    antecipadaDisponivel: 'dias_antes_cobranca' in config,
    limite_diario: limiteDiarioDaConfig(config),
    /** false enquanto a migration supabase-migration-whatsapp-limite-diario.sql não rodar */
    limiteDisponivel: 'limite_diario' in config,
    updated_at: config.updated_at,
    hoje,
    domingo: !janelas,
    pendentes: {
      cobranca,
      recobranca,
      faixaCobranca: janelas?.cobranca ?? null,
      faixaRecobranca: janelas?.recobranca ?? null,
    },
    enviadosHoje: enviadosHoje.count ?? 0,
  })
}
