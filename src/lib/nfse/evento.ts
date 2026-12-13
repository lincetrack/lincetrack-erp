import type { AmbienteNfse } from '@/types'
import { NAMESPACE_NFSE, VERSAO_APLICATIVO, VersaoLeiaute, dataHoraBrasilia, texto, versaoLeiaute } from './dps'

/**
 * Pedido de Registro de Evento — Cancelamento de NFS-e (e101101), leiaute 1.02.
 * Id = "PRE" + chave de acesso (50) + código do evento (6) = 59 posições.
 */

export const MOTIVOS_CANCELAMENTO = {
  1: 'Erro na emissão',
  2: 'Serviço não prestado',
  9: 'Outros',
} as const

export type CodigoMotivoCancelamento = keyof typeof MOTIVOS_CANCELAMENTO

export interface DadosCancelamento {
  ambiente: AmbienteNfse
  dhEvento: Date
  cnpjAutor: string
  chaveAcesso: string
  codigoMotivo: CodigoMotivoCancelamento
  justificativa: string
  /** Leiaute; padrão = o do ambiente. */
  versao?: VersaoLeiaute
}

export function montarPedidoCancelamento(d: DadosCancelamento): { id: string; xml: string } {
  if (!/^[0-9]{9}[0-9A-Z]{14}[0-9]{22}[0-9A-Z]{4}[0-9]$/.test(d.chaveAcesso)) throw new Error('Chave de acesso da NFS-e inválida.')
  const just = d.justificativa.replace(/\s+/g, ' ').trim()
  if (just.length < 15 || just.length > 255) {
    throw new Error('A justificativa do cancelamento deve ter entre 15 e 255 caracteres.')
  }
  if (!(d.codigoMotivo in MOTIVOS_CANCELAMENTO)) throw new Error('Motivo de cancelamento inválido.')

  const id = `PRE${d.chaveAcesso}101101`
  const xml =
    `<pedRegEvento xmlns="${NAMESPACE_NFSE}" versao="${d.versao ?? versaoLeiaute(d.ambiente)}">` +
    `<infPedReg Id="${id}">` +
    `<tpAmb>${d.ambiente === 'producao' ? 1 : 2}</tpAmb>` +
    `<verAplic>${VERSAO_APLICATIVO}</verAplic>` +
    `<dhEvento>${dataHoraBrasilia(d.dhEvento)}</dhEvento>` +
    `<CNPJAutor>${d.cnpjAutor.replace(/\D/g, '')}</CNPJAutor>` +
    `<chNFSe>${d.chaveAcesso}</chNFSe>` +
    '<e101101>' +
    '<xDesc>Cancelamento de NFS-e</xDesc>' +
    `<cMotivo>${d.codigoMotivo}</cMotivo>` +
    `<xMotivo>${texto(just, 255)}</xMotivo>` +
    '</e101101>' +
    '</infPedReg>' +
    '</pedRegEvento>'

  return { id, xml }
}
