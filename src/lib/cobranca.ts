import { createClient } from '@supabase/supabase-js'
import { zapiService } from '@/services/zapiService'
import { generateBillingMessage, generateOverdueMessage, PixMensagem } from '@/utils/formatters'
import { pixDaFatura } from '@/lib/pix'

// Cliente com service role — uso exclusivo no servidor (rotas /api)
export const supabaseAdmin = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
  { auth: { persistSession: false, autoRefreshToken: false } }
)

export const TIMEZONE = 'America/Sao_Paulo'
export const CNPJ_PIX = '63.061.943/0001-44'

/** Data de hoje (YYYY-MM-DD) no horário de Brasília */
export function hojeBrasil(now: Date = new Date()): string {
  return now.toLocaleDateString('en-CA', { timeZone: TIMEZONE })
}

/** Hora atual (0-23) no horário de Brasília */
export function horaBrasil(now: Date = new Date()): number {
  return Number(
    new Intl.DateTimeFormat('en-US', { timeZone: TIMEZONE, hour: 'numeric', hourCycle: 'h23' }).format(now)
  )
}

/** Soma dias a uma data YYYY-MM-DD */
export function somarDias(data: string, dias: number): string {
  const d = new Date(`${data}T12:00:00Z`)
  d.setUTCDate(d.getUTCDate() + dias)
  return d.toISOString().slice(0, 10)
}

/** Dia da semana de uma data YYYY-MM-DD (0 = domingo ... 6 = sábado) */
export function diaDaSemana(data: string): number {
  return new Date(`${data}T12:00:00Z`).getUTCDay()
}

/**
 * Datas de vencimento que devem ser processadas hoje para um atraso de N dias.
 * Domingo: retorna [] (nada é enviado).
 * Segunda: inclui também o vencimento que cairia no domingo.
 *   ex.: atraso 0 numa segunda 11/01 -> ['2027-01-11', '2027-01-10']
 */
export function vencimentosDoDia(hoje: string, atraso: number): string[] {
  const semana = diaDaSemana(hoje)
  if (semana === 0) return []
  const base = somarDias(hoje, -atraso)
  return semana === 1 ? [base, somarDias(base, -1)] : [base]
}

// ---------------------------------------------------------------------------
// Ritmo de envio (proteção do número de WhatsApp contra bloqueio)
// ---------------------------------------------------------------------------

/** Intervalo mínimo garantido entre envios de cobrança para clientes diferentes (qualquer origem). */
export const INTERVALO_MINIMO_ENTRE_CLIENTES_S = 40
/** Limite diário padrão de clientes na cobrança automática (automacao_config.limite_diario). */
export const LIMITE_DIARIO_PADRAO = 250

/** Inteiro aleatório entre min e max (inclusive). */
export function aleatorio(min: number, max: number): number {
  return min + Math.floor(Math.random() * (max - min + 1))
}

export const esperar = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))

/** Recobrança que não saiu no dia (WhatsApp fora, limite diário, domingo) é tentada por mais estes dias. */
export const RETOMADA_RECOBRANCA_DIAS = 3

export interface RegraCobranca {
  /** Cobrança: quantos dias ANTES do vencimento (0 = no dia do vencimento). */
  diasAntes: number
  /** Recobrança: quantos dias DEPOIS do vencimento. */
  diasRecobranca: number
}

export interface Intervalo {
  /** vencimento mínimo (YYYY-MM-DD, inclusive) */
  de: string
  /** vencimento máximo (YYYY-MM-DD, inclusive) */
  ate: string
}

/**
 * Faixas de VENCIMENTO elegíveis hoje para cada mensagem (domingo: null, nada é enviado).
 * - Cobrança: vence até hoje + diasAntes; e, como retomada, inclui o que não saiu nos dias
 *   anteriores até a véspera da recobrança (vencimento > hoje - diasRecobranca).
 * - Recobrança: venceu há diasRecobranca dias; retomada por RETOMADA_RECOBRANCA_DIAS dias.
 * Ex.: diasAntes 2, recobrança 4, hoje 08/01 -> cobrança vencimentos 05/01..10/01; recobrança 01/01..04/01.
 */
export function janelasDoDia(hoje: string, regra: RegraCobranca): { cobranca: Intervalo; recobranca: Intervalo } | null {
  if (diaDaSemana(hoje) === 0) return null
  const recAte = somarDias(hoje, -regra.diasRecobranca)
  return {
    cobranca: { de: somarDias(recAte, 1), ate: somarDias(hoje, regra.diasAntes) },
    recobranca: { de: somarDias(recAte, -RETOMADA_RECOBRANCA_DIAS), ate: recAte },
  }
}

/** Lê a regra da linha de automacao_config (colunas novas podem não existir antes da migration). */
export function regraDaConfig(config: { dias_antes_cobranca?: number | null; dias_recobranca?: number | null }): RegraCobranca {
  const diasAntes = Number(config.dias_antes_cobranca ?? 0)
  const diasRecobranca = Number(config.dias_recobranca ?? 4)
  return {
    diasAntes: Number.isInteger(diasAntes) && diasAntes >= 0 ? diasAntes : 0,
    diasRecobranca: Number.isInteger(diasRecobranca) && diasRecobranca > 0 ? diasRecobranca : 4,
  }
}

/** Limite diário de clientes (coluna pode não existir antes da migration). */
export function limiteDiarioDaConfig(config: { limite_diario?: number | null }): number {
  const n = Number(config.limite_diario ?? LIMITE_DIARIO_PADRAO)
  return Number.isInteger(n) && n > 0 ? n : LIMITE_DIARIO_PADRAO
}

/** Clientes que já receberam cobrança/recobrança automática hoje (envios com sucesso). */
export async function enviosAutomaticosHoje(hoje: string): Promise<number> {
  const { count } = await supabaseAdmin
    .from('whatsapp_logs')
    .select('id', { count: 'exact', head: true })
    .eq('origem', 'automatico')
    .eq('status', 'sucesso')
    .gte('created_at', `${hoje}T00:00:00-03:00`)
  return count ?? 0
}

/** Segundos desde o último envio de WhatsApp registrado (qualquer origem); null se nunca houve. */
export async function segundosDesdeUltimoEnvio(agora = new Date()): Promise<number | null> {
  const { data } = await supabaseAdmin
    .from('whatsapp_logs')
    .select('created_at')
    .order('created_at', { ascending: false })
    .limit(1)
  const ultimo = data?.[0]?.created_at
  return ultimo ? (agora.getTime() - new Date(ultimo).getTime()) / 1000 : null
}

export type TipoCobranca = 'cobranca' | 'recobranca'

export interface FaturaEnvio {
  id: string
  cliente_id: string
  cliente_nome: string
  valor: number
  data_vencimento: string
  status: string
  numero_fatura?: number | null
}

/**
 * Texto da cobrança/recobrança e a 2ª mensagem (Pix Copia e Cola ou, sem valor, a chave CNPJ).
 * Usado pelo envio real e pelo simulador (Configurações), para os dois serem idênticos.
 */
export function montarMensagensCobranca(
  fatura: Pick<FaturaEnvio, 'cliente_nome' | 'valor' | 'data_vencimento' | 'numero_fatura'>,
  tipo: TipoCobranca,
  hoje: string = hojeBrasil()
): { mensagem: string; pix: string } {
  const [year, month] = fatura.data_vencimento.split('-')
  const period = `${month}/${year}`
  // Pix Copia e Cola com o valor da fatura (sem valor > 0, mantém só a chave CNPJ)
  const pixCodigo = Number(fatura.valor) > 0 ? pixDaFatura(fatura) : null
  const pix: PixMensagem | undefined = pixCodigo ? { copiaECola: pixCodigo, modo: 'proxima' } : undefined
  const mensagem =
    tipo === 'recobranca'
      ? generateOverdueMessage(fatura.cliente_nome, period, fatura.valor, pix)
      : // enviada antes do vencimento: a mensagem informa a data
        generateBillingMessage(fatura.cliente_nome, period, fatura.valor, pix, fatura.data_vencimento > hoje ? fatura.data_vencimento : undefined)
  return { mensagem, pix: pixCodigo || CNPJ_PIX }
}

/**
 * Envia a mensagem de cobrança/recobrança + CNPJ e grava em whatsapp_logs.
 * Não altera flags da fatura — quem chama decide o que marcar.
 */
export async function enviarMensagemFatura(
  fatura: FaturaEnvio,
  tipo: TipoCobranca,
  origem: 'manual' | 'automatico'
): Promise<{ success: boolean; error?: string }> {
  const { data: cliente } = await supabaseAdmin
    .from('clientes')
    .select('telefone')
    .eq('id', fatura.cliente_id)
    .single()

  if (!cliente?.telefone) {
    return { success: false, error: 'Telefone do cliente não encontrado' }
  }

  const { mensagem: message, pix: segundaMensagem } = montarMensagensCobranca(fatura, tipo)

  const testNumber = process.env.WHATSAPP_TEST_NUMBER?.trim()
  const destination = testNumber || cliente.telefone

  const result = await zapiService.sendMessage(destination, message)

  const log: Record<string, unknown> = {
    fatura_id: fatura.id,
    cliente_nome: fatura.cliente_nome,
    telefone: destination,
    tipo,
    status: result.success ? 'sucesso' : 'erro',
    erro: result.success ? null : (result.error || 'Erro desconhecido'),
  }
  if (origem === 'automatico') log.origem = 'automatico'
  await supabaseAdmin.from('whatsapp_logs').insert(log)

  if (!result.success) {
    return { success: false, error: result.error || 'Falha ao enviar mensagem' }
  }

  // Segunda mensagem só com o Pix Copia e Cola (ou o CNPJ), para copiar com um toque.
  // Pausa aleatória (3–6 s), como alguém que envia e depois cola o código.
  await esperar(aleatorio(3000, 6000))
  await zapiService.sendMessage(destination, segundaMensagem)

  return { success: true }
}
