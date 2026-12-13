import type { Cliente, Fatura } from '@/types'
import { somenteDigitos, tipoDocumento } from '@/utils/documento'
import type { EnderecoNacional } from './dps'

/**
 * Validações de negócio antes de chamar a SEFIN (funções puras).
 * Bloqueios impedem a emissão; avisos apenas informam.
 */

export interface ResultadoValidacao {
  bloqueios: string[]
  avisos: string[]
}

/** Endereço só vai na DPS se estiver completo (é opcional no leiaute para o tomador). */
export function enderecoDoCliente(c: Pick<Cliente, 'cep' | 'codigo_ibge' | 'endereco' | 'numero' | 'complemento' | 'bairro'>): EnderecoNacional | null {
  const cep = somenteDigitos(c.cep)
  const ibge = somenteDigitos(c.codigo_ibge)
  if (cep.length !== 8 || ibge.length !== 7 || !c.endereco?.trim() || !c.bairro?.trim()) return null
  return {
    cep,
    codigoIbge: ibge,
    logradouro: c.endereco.trim(),
    numero: c.numero?.trim() || 'S/N',
    complemento: c.complemento?.trim() || null,
    bairro: c.bairro.trim(),
  }
}

export function validarTomador(c: Pick<Cliente, 'nome' | 'cnpj' | 'cep' | 'codigo_ibge' | 'endereco' | 'numero' | 'complemento' | 'bairro'>): ResultadoValidacao {
  const r: ResultadoValidacao = { bloqueios: [], avisos: [] }
  if (!tipoDocumento(c.cnpj || '')) r.bloqueios.push('CPF/CNPJ do cliente ausente ou inválido.')
  if (!c.nome?.trim()) r.bloqueios.push('Nome do cliente não informado.')
  if (!enderecoDoCliente(c)) {
    r.avisos.push('Endereço incompleto (CEP, código IBGE, logradouro ou bairro): a nota sairá sem endereço do tomador.')
  }
  return r
}

export function validarFatura(f: Pick<Fatura, 'status' | 'valor' | 'data_pagamento'>): ResultadoValidacao {
  const r: ResultadoValidacao = { bloqueios: [], avisos: [] }
  if (f.status !== 'pago') r.bloqueios.push('A fatura ainda não está paga.')
  if (!f.data_pagamento) r.bloqueios.push('A fatura não tem data de pagamento registrada.')
  if (!(Number(f.valor) > 0)) r.bloqueios.push('Valor da fatura deve ser maior que zero.')
  return r
}

/**
 * Data de competência (dCompet). Usa vencimento ou pagamento conforme a
 * configuração, nunca depois de hoje (a SEFIN não aceita competência futura).
 */
export function dataCompetencia(
  f: Pick<Fatura, 'data_vencimento' | 'data_pagamento'>,
  base: 'vencimento' | 'pagamento',
  hoje: string
): string {
  const escolhida = (base === 'pagamento' ? f.data_pagamento : f.data_vencimento) || f.data_pagamento || hoje
  return escolhida > hoje ? hoje : escolhida
}

/** "2026-11-15" -> "11/2026" */
export function mesAno(data: string): string {
  const [a, m] = data.split('-')
  return `${m}/${a}`
}
