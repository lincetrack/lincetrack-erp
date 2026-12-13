import type { NextApiRequest, NextApiResponse } from 'next'
import { timingSafeEqual } from 'crypto'
import { zapiService } from '@/services/zapiService'
import {
  supabaseAdmin,
  enviarMensagemFatura,
  hojeBrasil,
  horaBrasil,
  somarDias,
  diaDaSemana,
  vencimentosDoDia,
  TipoCobranca,
} from '@/lib/cobranca'

/**
 * Cobrança automática — chamada pelo pg_cron do Supabase a cada 2 min, 08:00–12:00 (Brasília).
 * Cada chamada envia NO MÁXIMO UMA fatura, para respeitar o intervalo entre clientes
 * e o limite de duração das funções da Vercel.
 *
 * Ordem: 1) cobrança D+0 (vence hoje)  2) recobrança D+N (venceu há N dias, padrão 4)
 * Domingo: nada é enviado. Segunda-feira envia também o que seria de domingo
 * (cobrança de quem venceu no domingo e recobrança cujo D+N caiu no domingo).
 * Ver supabase-migration-cobranca-automatica.sql e supabase-cron-cobranca-automatica.sql
 */

const HORA_INICIO = 8
const HORA_FIM = 12 // exclusivo: último envio até 11:59
const MAX_TENTATIVAS = 3
const STATUS_EM_ABERTO = ['pendente', 'atrasado']

function autorizado(req: NextApiRequest): boolean {
  const secret = process.env.CRON_SECRET
  if (!secret) return false
  const recebido = Buffer.from(req.headers.authorization || '')
  const esperado = Buffer.from(`Bearer ${secret}`)
  return recebido.length === esperado.length && timingSafeEqual(recebido, esperado)
}

type Etapa = {
  tipo: TipoCobranca
  colunaEm: 'auto_cobranca_em' | 'auto_recobranca_em'
  colunaTentativas: 'auto_cobranca_tentativas' | 'auto_recobranca_tentativas'
  vencimentos: string[]
}

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== 'POST' && req.method !== 'GET') return res.status(405).end()
  if (!autorizado(req)) return res.status(401).json({ error: 'Não autorizado' })

  const agora = new Date()
  const hoje = hojeBrasil(agora)
  const hora = horaBrasil(agora)

  // 1) Configuração / chave liga-desliga
  const { data: config, error: configError } = await supabaseAdmin
    .from('automacao_config')
    .select('ativo, data_inicio, dias_recobranca')
    .eq('id', 1)
    .single()

  if (configError || !config) {
    return res.status(500).json({ error: 'automacao_config não encontrada — rode a migration' })
  }
  if (!config.ativo) return res.status(200).json({ acao: 'nenhuma', motivo: 'automação desativada' })

  // 2) Janela de horário (proteção extra, além do agendamento)
  if (hora < HORA_INICIO || hora >= HORA_FIM) {
    return res.status(200).json({ acao: 'nenhuma', motivo: `fora da janela (${hora}h)` })
  }

  // 3) Domingo não envia; segunda-feira recupera o que seria de domingo
  if (diaDaSemana(hoje) === 0) {
    return res.status(200).json({ acao: 'nenhuma', motivo: 'domingo — envios ficam para segunda-feira' })
  }
  const dias = config.dias_recobranca ?? 4
  const alvos = (atraso: number) => vencimentosDoDia(hoje, atraso)

  const etapas: Etapa[] = [
    {
      tipo: 'cobranca',
      colunaEm: 'auto_cobranca_em',
      colunaTentativas: 'auto_cobranca_tentativas',
      vencimentos: alvos(0),
    },
    {
      tipo: 'recobranca',
      colunaEm: 'auto_recobranca_em',
      colunaTentativas: 'auto_recobranca_tentativas',
      vencimentos: alvos(dias),
    },
  ]

  for (const etapa of etapas) {
    // Só faturas a partir da data de início configurada
    const vencimentos = etapa.vencimentos.filter(v => v >= config.data_inicio)
    if (!vencimentos.length) continue

    let query = supabaseAdmin
      .from('faturas')
      .select('id, numero_fatura, cliente_id, cliente_nome, valor, data_vencimento, status, ' + etapa.colunaTentativas)
      .in('data_vencimento', vencimentos)
      .in('status', STATUS_EM_ABERTO)
      .is(etapa.colunaEm, null)
      .lt(etapa.colunaTentativas, MAX_TENTATIVAS)
      .order('data_vencimento')
      .order('cliente_nome')
      .limit(1)

    // Cobrança D+0: não reenviar se alguém já mandou manualmente
    if (etapa.tipo === 'cobranca') query = query.eq('enviado_whatsapp', false)

    const { data: candidatas, error } = await query
    if (error) return res.status(500).json({ error: error.message })
    const fatura = candidatas?.[0] as any
    if (!fatura) continue

    // WhatsApp precisa estar conectado — senão não consome tentativa
    const status = await zapiService.checkStatus()
    if (!status.connected) {
      return res.status(200).json({ acao: 'nenhuma', motivo: 'WhatsApp desconectado', detalhe: status.error })
    }

    // 3) Reserva a fatura (evita envio duplicado se duas execuções se sobrepuserem)
    const tentativas = (fatura[etapa.colunaTentativas] ?? 0) + 1
    const { data: reservada } = await supabaseAdmin
      .from('faturas')
      .update({ [etapa.colunaEm]: new Date().toISOString(), [etapa.colunaTentativas]: tentativas })
      .eq('id', fatura.id)
      .is(etapa.colunaEm, null)
      .select('id')

    if (!reservada?.length) {
      return res.status(200).json({ acao: 'nenhuma', motivo: 'fatura reservada por outra execução' })
    }

    // 4) Envia
    const result = await enviarMensagemFatura(fatura, etapa.tipo, 'automatico')

    if (result.success) {
      await supabaseAdmin.from('faturas').update({ enviado_whatsapp: true }).eq('id', fatura.id)
      return res.status(200).json({ acao: etapa.tipo, fatura: fatura.id, cliente: fatura.cliente_nome })
    }

    // Falhou: libera a reserva para nova tentativa (até MAX_TENTATIVAS)
    await supabaseAdmin.from('faturas').update({ [etapa.colunaEm]: null }).eq('id', fatura.id)
    return res.status(200).json({
      acao: 'erro',
      tipo: etapa.tipo,
      fatura: fatura.id,
      cliente: fatura.cliente_nome,
      tentativa: tentativas,
      erro: result.error,
    })
  }

  return res.status(200).json({ acao: 'nenhuma', motivo: 'nada pendente para hoje' })
}
