import { supabase } from '@/lib/supabase'
import { apiFetch } from '@/lib/apiFetch'
import type { AmbienteNfse, Nfse, NfseConfig, NfseServico, SituacaoNfse } from '@/types'

export interface CertificadoInfo {
  instalado: boolean
  titular: string | null
  cnpj: string | null
  validade: string | null
  diasParaVencer: number | null
}

export interface PendenciaFiscal {
  campo: string
  mensagem: string
  somenteProducao?: boolean
}

export interface ConfigFiscalResposta {
  config: NfseConfig
  servico: NfseServico | null
  certificado: CertificadoInfo
  pendencias: PendenciaFiscal[]
  prontoParaEmitir: boolean
}

export type ConfigFiscalParcial = Partial<
  Pick<
    NfseConfig,
    | 'prestador_razao_social'
    | 'prestador_im'
    | 'prestador_telefone'
    | 'prestador_email'
    | 'prestador_codigo_ibge'
    | 'op_simples_nacional'
    | 'reg_apuracao_sn'
    | 'reg_especial_trib'
    | 'aliquota_simples_nacional'
    | 'trib_aprox_federal'
    | 'trib_aprox_estadual'
    | 'trib_aprox_municipal'
    | 'serie_dps'
    | 'proximo_numero_dps'
    | 'proximo_numero_dps_producao'
    | 'leiaute_producao'
    | 'leiaute_restrita'
    | 'servico_padrao_id'
    | 'modelo_descricao'
    | 'competencia_base'
    | 'ambiente'
  >
> & { prestador_cnpj?: string | null; confirmarProducao?: boolean }

export interface DiagnosticoResposta {
  ok: boolean
  ambiente: AmbienteNfse
  url: string
  status: number | null
  duracaoMs: number
  regiao: string | null
  mensagem: string
  resposta?: unknown
  timeout?: boolean
}

export type ServicoInput = Omit<NfseServico, 'id' | 'created_at' | 'updated_at'> & { id?: string }

async function lerJson<T>(res: Response, fallback: string): Promise<T> {
  let data: any = null
  try {
    data = await res.json()
  } catch {
    // corpo não-JSON
  }
  if (!res.ok) throw new Error(data?.error || fallback)
  return data as T
}

export async function getConfig(): Promise<ConfigFiscalResposta> {
  const res = await apiFetch('/api/nfse/config')
  return lerJson<ConfigFiscalResposta>(res, 'Erro ao carregar configuração fiscal')
}

export async function salvarConfig(parcial: ConfigFiscalParcial): Promise<ConfigFiscalResposta> {
  const res = await apiFetch('/api/nfse/config', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(parcial),
  })
  return lerJson<ConfigFiscalResposta>(res, 'Erro ao salvar configuração fiscal')
}

async function arquivoParaBase64(file: File): Promise<string> {
  const buf = await file.arrayBuffer()
  const bytes = new Uint8Array(buf)
  let bin = ''
  const chunk = 0x8000
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode.apply(null, Array.from(bytes.subarray(i, i + chunk)))
  }
  return btoa(bin)
}

export async function enviarCertificado(file: File, senha: string): Promise<Omit<CertificadoInfo, 'instalado'>> {
  const pfxBase64 = await arquivoParaBase64(file)
  const res = await apiFetch('/api/nfse/certificado', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ pfxBase64, senha }),
  })
  return lerJson(res, 'Erro ao enviar certificado')
}

export async function testarConexao(ambiente?: AmbienteNfse): Promise<DiagnosticoResposta> {
  const res = await apiFetch('/api/nfse/diagnostico', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(ambiente ? { ambiente } : {}),
  })
  return lerJson<DiagnosticoResposta>(res, 'Erro ao testar conexão')
}

export async function listarServicos(): Promise<NfseServico[]> {
  const { data, error } = await supabase.from('nfse_servicos').select('*').order('nome')
  if (error) throw new Error(error.message)
  return (data ?? []) as NfseServico[]
}

export async function salvarServico(servico: ServicoInput): Promise<NfseServico> {
  const { id, ...campos } = servico
  const payload = { ...campos, updated_at: new Date().toISOString() }
  const query = id
    ? supabase.from('nfse_servicos').update(payload).eq('id', id)
    : supabase.from('nfse_servicos').insert(campos)
  const { data, error } = await query.select().single()
  if (error) throw new Error(error.message)
  return data as NfseServico
}

export async function excluirServico(id: string): Promise<void> {
  const { error } = await supabase.from('nfse_servicos').delete().eq('id', id)
  if (error) throw new Error(error.message)
}

// ---------------------------------------------------------------------------
// Operação de notas
// ---------------------------------------------------------------------------

/** Colunas de lista: nunca traz xml_* (pesados). */
const COLUNAS_LISTA =
  'id, fatura_id, cliente_id, servico_id, ambiente, serie, numero_dps, id_dps, chave_acesso, numero_nfse, situacao, competencia, data_emissao, valor_servico, aliquota_iss, valor_iss, tomador_documento, tomador_nome, descricao, erros, pdf_path, motivo_cancelamento, emitido_por, cancelado_por, cancelado_em, created_at, updated_at, fatura:faturas(numero_fatura, data_vencimento, data_pagamento)'

/** Dados da fatura vinculada (para identificar pagamentos de meses anteriores). */
export interface FaturaRef {
  numero_fatura: number
  data_vencimento: string
  data_pagamento: string | null
}

export type NfseLista = Omit<Nfse, 'xml_dps' | 'xml_nfse' | 'xml_evento_cancelamento'> & { fatura?: FaturaRef | null }

/** Mês (AAAA-MM) no fuso de São Paulo. */
export function mesSaoPaulo(iso: string): string {
  return new Date(iso).toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' }).slice(0, 7)
}

/**
 * Referência da nota: a fatura é de um mês anterior ao da emissão?
 * (ex.: fatura de 10/2026 paga e faturada em 12/2026)
 */
export function referenciaNota(n: NfseLista): { mesFatura: string | null; mesEmissao: string; anterior: boolean; mesesAtraso: number } {
  const mesEmissao = mesSaoPaulo(n.data_emissao || n.created_at)
  const mesFatura = n.fatura?.data_vencimento?.slice(0, 7) ?? null
  if (!mesFatura) return { mesFatura, mesEmissao, anterior: false, mesesAtraso: 0 }
  const [af, mf] = mesFatura.split('-').map(Number)
  const [ae, me] = mesEmissao.split('-').map(Number)
  const mesesAtraso = (ae - af) * 12 + (me - mf)
  return { mesFatura, mesEmissao, anterior: mesesAtraso > 0, mesesAtraso }
}

export interface ErroEmissao {
  codigo?: string
  descricao?: string
  complemento?: string
}

export type ResultadoEmissao =
  | { situacao: 'emitida'; nota: NfseLista; alertas?: string[] }
  | { situacao: 'rejeitada'; nota: NfseLista; erros: ErroEmissao[] }
  | { situacao: 'processando'; nota: NfseLista; mensagem?: string }

export interface ItemValidacao {
  faturaId: string
  ok: boolean
  bloqueios: string[]
  avisos: string[]
  notaAtiva?: { id: string; situacao: SituacaoNfse; numero_nfse: string | null } | null
  tomador?: { nome: string; documento: string }
  valor?: number
}

export interface ValidacaoResposta {
  configBloqueios: string[]
  itens: ItemValidacao[]
}

/** Erro de API com a lista de detalhes (ex.: bloqueios 422). */
export class NfseApiError extends Error {
  detalhes: string[]
  status: number
  constructor(message: string, status: number, detalhes: string[] = []) {
    super(message)
    this.status = status
    this.detalhes = detalhes
  }
}

async function lerJsonNfse<T>(res: Response, fallback: string): Promise<T> {
  let data: any = null
  try {
    data = await res.json()
  } catch {
    // corpo não-JSON
  }
  if (!res.ok) {
    throw new NfseApiError(data?.error || fallback, res.status, Array.isArray(data?.detalhes) ? data.detalhes : [])
  }
  return data as T
}

const JSON_HEADERS = { 'Content-Type': 'application/json' }

/** Limite de faturas por chamada de /api/nfse/validar (o servidor recusa acima disso). */
export const LOTE_VALIDACAO = 200

export async function validarFaturas(faturaIds: string[]): Promise<ValidacaoResposta> {
  // Em blocos: o lote do mês pode ter centenas de faturas
  const resposta: ValidacaoResposta = { configBloqueios: [], itens: [] }
  for (let i = 0; i < faturaIds.length; i += LOTE_VALIDACAO) {
    const res = await apiFetch('/api/nfse/validar', {
      method: 'POST',
      headers: JSON_HEADERS,
      body: JSON.stringify({ faturaIds: faturaIds.slice(i, i + LOTE_VALIDACAO) }),
    })
    const parte = (await lerJsonNfse(res, 'Erro ao validar faturas')) as ValidacaoResposta
    if (i === 0) resposta.configBloqueios = parte.configBloqueios // iguais em todos os blocos
    resposta.itens.push(...parte.itens)
  }
  return resposta
}

export async function emitirNota(faturaId: string): Promise<ResultadoEmissao> {
  const res = await apiFetch('/api/nfse/emitir', {
    method: 'POST',
    headers: JSON_HEADERS,
    body: JSON.stringify({ faturaId }),
  })
  return lerJsonNfse(res, 'Erro ao emitir NFS-e')
}

export async function reconciliarNota(id: string): Promise<ResultadoEmissao> {
  const res = await apiFetch(`/api/nfse/${id}/reconciliar`, { method: 'POST' })
  return lerJsonNfse(res, 'Erro ao verificar NFS-e')
}

export async function cancelarNota(
  id: string,
  codigoMotivo: 1 | 2 | 9,
  justificativa: string
): Promise<{ situacao: 'cancelada'; nota: NfseLista }> {
  const res = await apiFetch(`/api/nfse/${id}/cancelar`, {
    method: 'POST',
    headers: JSON_HEADERS,
    body: JSON.stringify({ codigoMotivo, justificativa }),
  })
  return lerJsonNfse(res, 'Erro ao cancelar NFS-e')
}

async function baixarBlob(res: Response, fallbackNome: string): Promise<void> {
  if (!res.ok) {
    let msg = 'Erro ao baixar arquivo'
    try {
      msg = (await res.json())?.error || msg
    } catch {
      // ignora
    }
    throw new Error(msg)
  }
  const cd = res.headers.get('Content-Disposition') || ''
  const m = /filename\*?=(?:UTF-8'')?"?([^";]+)"?/i.exec(cd)
  const nome = m ? decodeURIComponent(m[1]) : fallbackNome
  const blob = await res.blob()
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = nome
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 10000)
}

export async function baixarXml(id: string, tipo: 'nfse' | 'dps' | 'cancelamento' = 'nfse'): Promise<void> {
  const res = await apiFetch(`/api/nfse/${id}/xml?tipo=${tipo}`)
  await baixarBlob(res, `nfse-${tipo}-${id}.xml`)
}

export async function obterUrlPdf(id: string): Promise<string> {
  const res = await apiFetch(`/api/nfse/${id}/pdf`)
  const data = await lerJsonNfse<{ url: string }>(res, 'Erro ao gerar PDF da NFS-e')
  return data.url
}

export async function enviarNotaWhatsapp(id: string): Promise<void> {
  const res = await apiFetch(`/api/nfse/${id}/whatsapp`, { method: 'POST' })
  await lerJsonNfse(res, 'Erro ao enviar NFS-e por WhatsApp')
}

export async function exportarNotas(mes: string, base: 'emissao' | 'competencia'): Promise<void> {
  const res = await apiFetch(`/api/nfse/exportar?mes=${mes}&base=${base}`)
  await baixarBlob(res, `nfse-${mes}.zip`)
}

/** Limites do mês (America/Sao_Paulo, UTC-3) em ISO. mes = YYYY-MM. */
function limitesDoMes(mes: string): { ini: string; fim: string } {
  const [a, m] = mes.split('-').map(Number)
  const prox = m === 12 ? `${a + 1}-01` : `${a}-${String(m + 1).padStart(2, '0')}`
  return { ini: `${mes}-01T00:00:00-03:00`, fim: `${prox}-01T00:00:00-03:00` }
}

export async function ambienteAtual(): Promise<AmbienteNfse> {
  return (await getConfig()).config.ambiente
}

/**
 * Lista notas do ambiente informado. Filtro de mês: pela data_emissao quando existir
 * (nota emitida/cancelada); senão (processando/rejeitada, sem data_emissao) pela created_at.
 * Nunca seleciona xml_*.
 */
export async function listarNotas(filtros: {
  mes?: string
  situacao?: SituacaoNfse | 'todas'
  clienteId?: string
  clienteBusca?: string
  ambiente: AmbienteNfse
}): Promise<NfseLista[]> {
  let q = supabase.from('nfses').select(COLUNAS_LISTA).eq('ambiente', filtros.ambiente)
  if (filtros.mes) {
    const { ini, fim } = limitesDoMes(filtros.mes)
    q = q.or(
      `and(data_emissao.gte.${ini},data_emissao.lt.${fim}),and(data_emissao.is.null,created_at.gte.${ini},created_at.lt.${fim})`
    )
  }
  if (filtros.situacao && filtros.situacao !== 'todas') q = q.eq('situacao', filtros.situacao)
  if (filtros.clienteId) q = q.eq('cliente_id', filtros.clienteId)
  if (filtros.clienteBusca?.trim()) q = q.ilike('tomador_nome', `%${filtros.clienteBusca.trim()}%`)
  const { data, error } = await q.order('created_at', { ascending: false }).limit(1000)
  if (error) throw new Error(error.message)
  return (data ?? []) as unknown as NfseLista[]
}

/**
 * Nota mais relevante por fatura no ambiente atual: emitida/processando (ativas) têm prioridade;
 * senão a mais recente (rejeitada/cancelada).
 */
export async function notasPorFaturas(
  faturaIds: string[],
  ambiente?: AmbienteNfse
): Promise<Record<string, NfseLista>> {
  if (!faturaIds.length) return {}
  const amb = ambiente ?? (await ambienteAtual())
  const resultado: Record<string, NfseLista> = {}
  const ativa = (n: NfseLista) => n.situacao === 'emitida' || n.situacao === 'processando'
  for (let i = 0; i < faturaIds.length; i += 200) {
    const { data, error } = await supabase
      .from('nfses')
      .select(COLUNAS_LISTA)
      .eq('ambiente', amb)
      .in('fatura_id', faturaIds.slice(i, i + 200))
      .order('created_at', { ascending: false })
    if (error) throw new Error(error.message)
    for (const n of (data ?? []) as unknown as NfseLista[]) {
      const atual = resultado[n.fatura_id]
      if (!atual || (!ativa(atual) && ativa(n))) resultado[n.fatura_id] = n
    }
  }
  return resultado
}
