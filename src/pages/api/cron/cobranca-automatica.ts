import type { NextApiRequest, NextApiResponse } from 'next'
import { timingSafeEqual } from 'crypto'
import { zapiService } from '@/services/zapiService'
import {
  supabaseAdmin,
  enviarMensagemFatura,
  hojeBrasil,
  horaBrasil,
  janelasDoDia,
  regraDaConfig,
  limiteDiarioDaConfig,
  enviosAutomaticosHoje,
  segundosDesdeUltimoEnvio,
  aleatorio,
  esperar,
  INTERVALO_MINIMO_ENTRE_CLIENTES_S,
  Intervalo,
  TipoCobranca,
} from '@/lib/cobranca'

/**
 * Cobrança automática — chamada pelo pg_cron do Supabase a cada 1 min, 08:00–12:00 (Brasília).
 * Proteção do número (ritmo humano): cada chamada envia NO MÁXIMO 1 cliente, depois de uma espera
 * aleatória (0–15 s); nunca envia se o último envio (qualquer origem) foi há menos de 40 s; respeita
 * o limite diário (automacao_config.limite_diario). Resultado: ~1 cliente/min em intervalos
 * irregulares, até ~240/dia. Com o agendamento antigo (a cada 2 min) a capacidade cai para ~120/dia.
 *
 * Ordem: 1) cobrança (vence em até N dias; N = automacao_config.dias_antes_cobranca, 0 = no dia)
 *        2) recobrança (venceu há dias_recobranca dias, padrão 4)
 * Retomada: o que não saiu no dia (limite diário, WhatsApp desconectado, domingo) é tentado nos
 * dias seguintes — cobrança até a véspera da recobrança; recobrança por mais 3 dias.
 * Domingo: nada é enviado. Ver janelasDoDia em lib/cobranca.ts e supabase-cron-cobranca-automatica.sql
 */

export const config = { maxDuration: 60 }

const HORA_INICIO = 8
const HORA_FIM = 12 // exclusivo: último envio até 11:59
const MAX_TENTATIVAS = 3
const STATUS_EM_ABERTO = ['pendente', 'atrasado']
/** Espera aleatória no início de cada execução: quebra o ritmo de "minuto exato" do agendamento. */
const ESPERA_INICIAL_MAX_MS = 15_000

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
  faixa: Intervalo
}

type Resultado =
  | { acao: TipoCobranca; fatura: string; cliente: string }
  | { acao: 'erro'; tipo: TipoCobranca; fatura: string; cliente: string; tentativa: number; erro?: string }
  | { acao: 'nenhuma'; motivo: string }

/** Escolhe, reserva e envia UMA fatura (a mais antiga elegível). */
async function processarUma(etapas: Etapa[], dataInicio: string): Promise<Resultado> {
  for (const etapa of etapas) {
    const de = etapa.faixa.de > dataInicio ? etapa.faixa.de : dataInicio
    if (de > etapa.faixa.ate) continue

    let query = supabaseAdmin
      .from('faturas')
      .select('id, numero_fatura, cliente_id, cliente_nome, valor, data_vencimento, status, ' + etapa.colunaTentativas)
      .gte('data_vencimento', de)
      .lte('data_vencimento', etapa.faixa.ate)
      .in('status', STATUS_EM_ABERTO)
      .is(etapa.colunaEm, null)
      .lt(etapa.colunaTentativas, MAX_TENTATIVAS)
      .order('data_vencimento')
      .order('cliente_nome')
      .limit(1)

    // Cobrança: não reenviar se alguém já mandou manualmente
    if (etapa.tipo === 'cobranca') query = query.eq('enviado_whatsapp', false)

    const { data: candidatas, error } = await query
    if (error) throw new Error(error.message)
    const fatura = candidatas?.[0] as any
    if (!fatura) continue

    // Reserva a fatura (evita envio duplicado se duas execuções se sobrepuserem)
    const tentativas = (fatura[etapa.colunaTentativas] ?? 0) + 1
    const { data: reservada } = await supabaseAdmin
      .from('faturas')
      .update({ [etapa.colunaEm]: new Date().toISOString(), [etapa.colunaTentativas]: tentativas })
      .eq('id', fatura.id)
      .is(etapa.colunaEm, null)
      .select('id')

    if (!reservada?.length) return { acao: 'nenhuma', motivo: 'fatura reservada por outra execução' }

    const result = await enviarMensagemFatura(fatura, etapa.tipo, 'automatico')
    if (result.success) {
      await supabaseAdmin.from('faturas').update({ enviado_whatsapp: true }).eq('id', fatura.id)
      return { acao: etapa.tipo, fatura: fatura.id, cliente: fatura.cliente_nome }
    }

    // Falhou: libera a reserva para nova tentativa (até MAX_TENTATIVAS)
    await supabaseAdmin.from('faturas').update({ [etapa.colunaEm]: null }).eq('id', fatura.id)
    return {
      acao: 'erro',
      tipo: etapa.tipo,
      fatura: fatura.id,
      cliente: fatura.cliente_nome,
      tentativa: tentativas,
      erro: result.error,
    }
  }
  return { acao: 'nenhuma', motivo: 'nada pendente para hoje' }
}

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== 'POST' && req.method !== 'GET') return res.status(405).end()
  if (!autorizado(req)) return res.status(401).json({ error: 'Não autorizado' })

  const agora = new Date()
  const hoje = hojeBrasil(agora)
  const hora = horaBrasil(agora)

  // 1) Configuração / chave liga-desliga ('*': dias_antes_cobranca pode não existir antes da migration)
  const { data: cfg, error: configError } = await supabaseAdmin.from('automacao_config').select('*').eq('id', 1).single()

  if (configError || !cfg) {
    return res.status(500).json({ error: 'automacao_config não encontrada — rode a migration' })
  }
  if (!cfg.ativo) return res.status(200).json({ acao: 'nenhuma', motivo: 'automação desativada' })

  // 2) Janela de horário (proteção extra, além do agendamento)
  if (hora < HORA_INICIO || hora >= HORA_FIM) {
    return res.status(200).json({ acao: 'nenhuma', motivo: `fora da janela (${hora}h)` })
  }

  // 3) Domingo não envia (a retomada cobre o domingo na segunda-feira)
  const janelas = janelasDoDia(hoje, regraDaConfig(cfg))
  if (!janelas) return res.status(200).json({ acao: 'nenhuma', motivo: 'domingo — envios ficam para segunda-feira' })

  const etapas: Etapa[] = [
    { tipo: 'cobranca', colunaEm: 'auto_cobranca_em', colunaTentativas: 'auto_cobranca_tentativas', faixa: janelas.cobranca },
    { tipo: 'recobranca', colunaEm: 'auto_recobranca_em', colunaTentativas: 'auto_recobranca_tentativas', faixa: janelas.recobranca },
  ]

  // 4) Limite diário (aquecimento de número novo / teto de segurança); o excedente sai nos dias seguintes
  const limite = limiteDiarioDaConfig(cfg)
  const enviadosHoje = await enviosAutomaticosHoje(hoje)
  if (enviadosHoje >= limite) {
    return res.status(200).json({ acao: 'nenhuma', motivo: `limite diário atingido (${enviadosHoje}/${limite})` })
  }

  // 5) Ritmo humano: espera aleatória e intervalo mínimo desde o último envio (inclusive manual)
  await esperar(aleatorio(0, ESPERA_INICIAL_MAX_MS))
  const desde = await segundosDesdeUltimoEnvio()
  if (desde !== null && desde < INTERVALO_MINIMO_ENTRE_CLIENTES_S) {
    return res.status(200).json({ acao: 'nenhuma', motivo: `último envio há ${Math.round(desde)} s (mínimo ${INTERVALO_MINIMO_ENTRE_CLIENTES_S} s)` })
  }

  // 6) WhatsApp precisa estar conectado — senão não consome tentativa
  const status = await zapiService.checkStatus()
  if (!status.connected) {
    return res.status(200).json({ acao: 'nenhuma', motivo: 'WhatsApp desconectado', detalhe: status.error })
  }

  try {
    return res.status(200).json(await processarUma(etapas, cfg.data_inicio))
  } catch (e: any) {
    return res.status(500).json({ error: e?.message })
  }
}
