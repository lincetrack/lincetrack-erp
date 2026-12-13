import { supabase } from '@/lib/supabase'
import { apiFetch } from '@/lib/apiFetch'
import type { AmbienteNfse, NfseConfig, NfseServico } from '@/types'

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
