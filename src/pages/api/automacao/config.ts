import type { NextApiRequest, NextApiResponse } from 'next'
import { requireUser } from '@/lib/apiAuth'
import { supabaseAdmin, hojeBrasil, somarDias } from '@/lib/cobranca'

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  const user = await requireUser(req, res)
  if (!user) return

  res.setHeader('Cache-Control', 'no-store')

  if (req.method === 'PUT') {
    const { ativo } = req.body as { ativo?: boolean }
    if (typeof ativo !== 'boolean') return res.status(400).json({ error: 'Informe ativo (true/false)' })

    const { error } = await supabaseAdmin
      .from('automacao_config')
      .update({ ativo, updated_at: new Date().toISOString() })
      .eq('id', 1)
    if (error) return res.status(500).json({ error: error.message })
  } else if (req.method !== 'GET') {
    return res.status(405).end()
  }

  const { data: config, error } = await supabaseAdmin
    .from('automacao_config')
    .select('ativo, data_inicio, dias_recobranca, updated_at')
    .eq('id', 1)
    .single()

  if (error || !config) {
    return res.status(200).json({ instalado: false })
  }

  const hoje = hojeBrasil()
  const vencRecobranca = somarDias(hoje, -config.dias_recobranca)

  const [cobrancaHoje, recobrancaHoje, enviadosHoje] = await Promise.all([
    supabaseAdmin
      .from('faturas')
      .select('id', { count: 'exact', head: true })
      .eq('data_vencimento', hoje)
      .in('status', ['pendente', 'atrasado'])
      .eq('enviado_whatsapp', false)
      .is('auto_cobranca_em', null)
      .gte('data_vencimento', config.data_inicio),
    supabaseAdmin
      .from('faturas')
      .select('id', { count: 'exact', head: true })
      .eq('data_vencimento', vencRecobranca)
      .in('status', ['pendente', 'atrasado'])
      .is('auto_recobranca_em', null)
      .gte('data_vencimento', config.data_inicio),
    supabaseAdmin
      .from('whatsapp_logs')
      .select('id', { count: 'exact', head: true })
      .eq('origem', 'automatico')
      .gte('created_at', `${hoje}T00:00:00-03:00`),
  ])

  return res.status(200).json({
    instalado: true,
    ...config,
    hoje,
    pendentes: {
      cobranca: cobrancaHoje.count ?? 0,
      recobranca: recobrancaHoje.count ?? 0,
      vencimentoRecobranca: vencRecobranca,
    },
    enviadosHoje: enviadosHoje.count ?? 0,
  })
}
