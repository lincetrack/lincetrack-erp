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
  tipo: TipoCobranca
): { mensagem: string; pix: string } {
  const [year, month] = fatura.data_vencimento.split('-')
  const period = `${month}/${year}`
  // Pix Copia e Cola com o valor da fatura (sem valor > 0, mantém só a chave CNPJ)
  const pixCodigo = Number(fatura.valor) > 0 ? pixDaFatura(fatura) : null
  const pix: PixMensagem | undefined = pixCodigo ? { copiaECola: pixCodigo, modo: 'proxima' } : undefined
  const mensagem =
    tipo === 'recobranca'
      ? generateOverdueMessage(fatura.cliente_nome, period, fatura.valor, pix)
      : generateBillingMessage(fatura.cliente_nome, period, fatura.valor, pix)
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

  // Segunda mensagem só com o Pix Copia e Cola (ou o CNPJ), para copiar com um toque
  await new Promise(resolve => setTimeout(resolve, 2000))
  await zapiService.sendMessage(destination, segundaMensagem)

  return { success: true }
}
