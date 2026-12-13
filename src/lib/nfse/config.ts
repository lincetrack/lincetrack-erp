import type { NfseConfig, NfseServico } from '@/types'
import { dbFiscal } from './db'
import { CertificadoA1, CertificadoErro, decifrar, diasParaVencer, lerPfx } from './certificado'
import { validarCNPJ } from '@/utils/documento'

export interface ConfigFiscal {
  config: NfseConfig
  servico: NfseServico | null
  temCertificado: boolean
}

export async function carregarConfigFiscal(): Promise<ConfigFiscal> {
  const db = dbFiscal()
  const { data: config, error } = await db.from('nfse_config').select('*').eq('id', 1).single()
  if (error || !config) {
    throw new Error('Configuração fiscal não encontrada. Rode a migration supabase-migration-nfse.sql.')
  }

  let servico: NfseServico | null = null
  if (config.servico_padrao_id) {
    const { data } = await db.from('nfse_servicos').select('*').eq('id', config.servico_padrao_id).single()
    servico = data ?? null
  }

  const { count } = await db.from('nfse_certificado').select('id', { count: 'exact', head: true })

  return { config: config as NfseConfig, servico, temCertificado: (count ?? 0) > 0 }
}

/** Decifra e abre o certificado A1 salvo. Lança CertificadoErro se não houver. */
export async function carregarCertificado(): Promise<CertificadoA1> {
  const { data, error } = await dbFiscal()
    .from('nfse_certificado')
    .select('pfx_cifrado, senha_cifrada')
    .eq('id', 1)
    .maybeSingle()
  if (error) throw new Error(error.message)
  if (!data) throw new CertificadoErro('Nenhum certificado A1 cadastrado. Envie o .pfx em Configurações › Fiscal.')

  const pfx = decifrar(data.pfx_cifrado)
  const senha = decifrar(data.senha_cifrada).toString('utf8')
  return lerPfx(pfx, senha)
}

export interface Pendencia {
  campo: string
  mensagem: string
  /** true = bloqueia apenas a emissão em Produção (ok em Produção Restrita) */
  somenteProducao?: boolean
}

/** Checklist "Pronto para emitir". Lista vazia = pode emitir no ambiente configurado. */
export function pendenciasEmissao({ config, servico, temCertificado }: ConfigFiscal): Pendencia[] {
  const p: Pendencia[] = []

  if (!config.prestador_cnpj || !validarCNPJ(config.prestador_cnpj)) {
    p.push({ campo: 'prestador_cnpj', mensagem: 'CNPJ do prestador ausente ou inválido.' })
  }
  if (!config.prestador_razao_social?.trim()) {
    p.push({ campo: 'prestador_razao_social', mensagem: 'Informe a razão social do prestador.' })
  }
  if (!/^\d{7}$/.test(config.prestador_codigo_ibge || '')) {
    p.push({ campo: 'prestador_codigo_ibge', mensagem: 'Código IBGE do município do prestador inválido.' })
  }

  if (!temCertificado) {
    p.push({ campo: 'certificado', mensagem: 'Envie o certificado digital A1 (.pfx).' })
  } else if (config.cert_validade && diasParaVencer(config.cert_validade) < 0) {
    p.push({ campo: 'certificado', mensagem: 'O certificado A1 está vencido.' })
  } else if (config.cert_cnpj && config.prestador_cnpj && config.cert_cnpj !== config.prestador_cnpj) {
    p.push({ campo: 'certificado', mensagem: 'O CNPJ do certificado é diferente do CNPJ do prestador.' })
  }

  if (!servico) {
    p.push({ campo: 'servico', mensagem: 'Selecione o serviço padrão das notas.' })
  } else {
    if (!/^\d{6}$/.test(servico.ctrib_nac || '')) {
      p.push({ campo: 'servico.ctrib_nac', mensagem: 'Código de tributação nacional deve ter 6 dígitos (ex.: 110501).' })
    }
    if (!servico.nbs) {
      p.push({ campo: 'servico.nbs', mensagem: 'Informe o código NBS do serviço.', somenteProducao: true })
    }
    if (servico.aliquota_iss == null) {
      p.push({ campo: 'servico.aliquota_iss', mensagem: 'Informe a alíquota de ISS do serviço.', somenteProducao: true })
    }
  }

  if (config.aliquota_simples_nacional == null) {
    p.push({
      campo: 'aliquota_simples_nacional',
      mensagem: 'Informe a alíquota efetiva do Simples Nacional.',
      somenteProducao: true,
    })
  }

  return p
}

/** Pendências que bloqueiam a emissão no ambiente atual. */
export function pendenciasBloqueantes(cfg: ConfigFiscal): Pendencia[] {
  const todas = pendenciasEmissao(cfg)
  return cfg.config.ambiente === 'producao' ? todas : todas.filter(p => !p.somenteProducao)
}
