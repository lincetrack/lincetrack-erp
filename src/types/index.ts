export interface Veiculo {
  id: string
  cliente_id?: string
  veiculo: string
  placa: string
  tipo_rastreador: string
  imei: string
  com_bloqueio: boolean
  numero_chip: string
  local_ocultacao?: string
  created_at?: string
  updated_at?: string
}

export interface Cliente {
  id: string
  nome: string
  cnpj: string
  inscricao_estadual?: string
  data_nascimento?: string
  telefone: string
  email?: string
  endereco: string
  bairro: string
  cidade: string
  estado: string
  cep?: string
  numero?: string | null
  complemento?: string | null
  codigo_ibge?: string | null
  valor_mensalidade: number
  dia_vencimento: string
  ativo: boolean
  login_plataforma?: string
  possui_assistencia: boolean
  valor_assistencia?: number
  veiculos: Veiculo[]
  created_at: string
  updated_at: string
}

export interface Fatura {
  id: string
  numero_fatura: number
  cliente_id: string
  cliente_nome: string
  descricao: string
  valor: number
  quantidade_veiculos: number
  data_vencimento: string
  data_emissao: string
  data_pagamento?: string | null
  status: 'pendente' | 'pago' | 'atrasado'
  enviado_whatsapp: boolean
  observacoes?: string
  created_at: string
  updated_at: string
}

export interface Despesa {
  id: string
  descricao: string
  categoria: string
  valor: number
  data_vencimento: string
  data_pagamento?: string
  status: 'pendente' | 'pago' | 'atrasado'
  fornecedor?: string
  observacoes?: string
  created_at: string
  updated_at: string
}

export interface Usuario {
  id: string
  email: string
  nome: string
  role: 'admin' | 'financeiro' | 'operacional'
  created_at: string
}

export interface Contrato {
  id: string
  numero_contrato: number
  cliente_id?: string
  cliente_nome: string
  cliente_cnpj: string
  cliente_endereco?: string
  cliente_bairro?: string
  cliente_cidade: string
  cliente_estado: string
  valor_mensalidade: number
  qtd_veiculos: number
  valor_assistencia?: number
  qtd_veiculos_assistencia?: number
  data_contrato: string
  data_vencimento: string
  status: 'ativo' | 'vencido' | 'rescindido'
  assinado: boolean
  created_at: string
  updated_at: string
}

export interface PropostaComercial {
  id: string
  numero_proposta: number

  // Dados do Prospect
  tipo_pessoa: 'fisica' | 'juridica'
  prospect_nome: string
  prospect_contato: string
  prospect_email: string
  prospect_telefone: string
  prospect_documento: string // CPF ou CNPJ
  prospect_cidade: string
  prospect_estado: string

  // Dados da Proposta
  tipo_equipamento: string
  plano: string
  valor_mensal: number
  quantidade_veiculos: number
  instalacao_gratuita: boolean
  valor_instalacao?: number
  prazo_permanencia: number // em meses

  // Informações adicionais
  observacoes?: string
  status: 'pendente' | 'enviada' | 'aprovada' | 'recusada'
  data_validade: string

  created_at: string
  updated_at: string
}

// =====================================================
// NFS-e
// =====================================================
export type AmbienteNfse = 'producao_restrita' | 'producao'
export type SituacaoNfse = 'processando' | 'emitida' | 'rejeitada' | 'cancelada'

export interface NfseServico {
  id: string
  nome: string
  ctrib_nac: string
  item_lc116: string | null
  ctrib_mun: string | null
  nbs: string | null
  descricao_padrao: string | null
  aliquota_iss: number | null
  iss_retido: boolean
  ativo: boolean
  created_at: string
  updated_at: string
}

export interface NfseConfig {
  id: number
  ambiente: AmbienteNfse
  prestador_cnpj: string | null
  prestador_razao_social: string | null
  prestador_im: string | null
  prestador_codigo_ibge: string
  prestador_telefone: string | null
  prestador_email: string | null
  op_simples_nacional: number
  reg_apuracao_sn: number
  reg_especial_trib: number
  aliquota_simples_nacional: number | null
  trib_aprox_federal: number | null
  trib_aprox_estadual: number | null
  trib_aprox_municipal: number | null
  serie_dps: string
  /** Próximo nº da DPS em Produção restrita (homologação) */
  proximo_numero_dps: number
  /** Próximo nº da DPS em Produção (migration supabase-migration-nfse-numeracao-ambiente.sql) */
  proximo_numero_dps_producao?: number
  /** Leiaute da DPS: auto | 1.01 | 1.02 (migration supabase-migration-nfse-leiaute.sql) */
  leiaute_producao?: 'auto' | '1.01' | '1.02'
  leiaute_restrita?: 'auto' | '1.01' | '1.02'
  servico_padrao_id: string | null
  modelo_descricao: string
  competencia_base: 'vencimento' | 'pagamento'
  cert_titular: string | null
  cert_cnpj: string | null
  cert_validade: string | null
  updated_at: string
}

export interface NfseErro {
  codigo?: string
  descricao?: string
  [key: string]: unknown
}

export interface Nfse {
  id: string
  fatura_id: string
  cliente_id: string
  servico_id: string | null
  ambiente: AmbienteNfse
  serie: string
  numero_dps: number
  id_dps: string
  chave_acesso: string | null
  numero_nfse: string | null
  situacao: SituacaoNfse
  competencia: string
  data_emissao: string | null
  valor_servico: number
  aliquota_iss: number | null
  valor_iss: number | null
  tomador_documento: string
  tomador_nome: string
  descricao: string | null
  erros: NfseErro[] | null
  xml_dps: string | null
  xml_nfse: string | null
  xml_evento_cancelamento: string | null
  pdf_path: string | null
  motivo_cancelamento: string | null
  emitido_por: string | null
  cancelado_por: string | null
  cancelado_em: string | null
  created_at: string
  updated_at: string
}
