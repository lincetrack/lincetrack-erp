import type { AmbienteNfse } from '@/types'

/**
 * Montagem da DPS (Declaração de Prestação de Serviço) — leiautes 1.01 e 1.02 (NT004 + NT007 + NT009).
 * Funções PURAS: recebem dados prontos e devolvem XML. Sem banco, sem rede.
 * Ordem dos elementos segue os XSDs oficiais em docs/nfse/xsd/v1.01 e v1.02 (a ordem importa).
 */

/**
 * Leiaute por ambiente (dez/2026): a Produção Restrita roda a SEFIN 1.8 e só aceita 1.02 (NT 009);
 * a Produção roda a SEFIN 1.6 e só aceita 1.01. Diferenças da 1.02: finNFSe, indDest e cNBS antes
 * de xDescServ. Se a SEFIN recusar a versão (E1235 em TVerNFSe), a emissão reenvia na outra.
 */
export type VersaoLeiaute = '1.01' | '1.02'
export const LEIAUTE_POR_AMBIENTE: Record<AmbienteNfse, VersaoLeiaute> = {
  producao: '1.01',
  producao_restrita: '1.02',
}
export const versaoLeiaute = (ambiente: AmbienteNfse): VersaoLeiaute => LEIAUTE_POR_AMBIENTE[ambiente]
/** Versão a usar: a escolhida em Configurações › Fiscal, ou a padrão do ambiente quando 'auto'/vazio. */
export function leiauteConfigurado(
  ambiente: AmbienteNfse,
  config: { leiaute_producao?: string | null; leiaute_restrita?: string | null }
): VersaoLeiaute {
  const escolha = ambiente === 'producao' ? config.leiaute_producao : config.leiaute_restrita
  return escolha === '1.01' || escolha === '1.02' ? escolha : versaoLeiaute(ambiente)
}
export const outraVersao = (v: VersaoLeiaute): VersaoLeiaute => (v === '1.01' ? '1.02' : '1.01')
/** Rejeição da SEFIN por versão de leiaute não suportada no ambiente. */
export const erroDeVersao = (erros: { codigo?: string; descricao?: string; complemento?: string }[]) =>
  erros.some(e => String(e.codigo).trim() === 'E1235' && /versao|TVerNFSe/i.test(`${e.complemento ?? ''} ${e.descricao ?? ''}`))
export const VERSAO_APLICATIVO = 'LinceTrack-1.0'
export const NAMESPACE_NFSE = 'http://www.sped.fazenda.gov.br/nfse'

export interface EnderecoNacional {
  cep: string
  codigoIbge: string
  logradouro: string
  numero: string
  complemento?: string | null
  bairro: string
}

export interface DadosDps {
  ambiente: AmbienteNfse
  /** Leiaute; padrão = o do ambiente (LEIAUTE_POR_AMBIENTE). */
  versao?: VersaoLeiaute
  dhEmi: Date
  serie: string
  numero: number
  /** YYYY-MM-DD */
  dataCompetencia: string
  municipioEmissor: string
  prestador: {
    cnpj: string
    inscricaoMunicipal?: string | null
    telefone?: string | null
    email?: string | null
    opSimpNac: number
    regApTribSN?: number | null
    regEspTrib: number
  }
  tomador: {
    documento: string
    nome: string
    endereco?: EnderecoNacional | null
    telefone?: string | null
    email?: string | null
  }
  servico: {
    municipioPrestacao: string
    codigoTributacaoNacional: string
    codigoTributacaoMunicipal?: string | null
    descricao: string
    nbs?: string | null
  }
  valores: {
    valorServico: number
    issRetido: boolean
    /** Percentual ISS (ex.: 2.5). Omitido se null. */
    aliquotaIss?: number | null
    /** Percentual efetivo do Simples Nacional (pTotTribSN) */
    percentualSimplesNacional?: number | null
    /** Percentuais aproximados (pTotTrib). Usados só se não houver pTotTribSN. */
    percentuaisAproximados?: { federal: number; estadual: number; municipal: number } | null
  }
}

// ---------------------------------------------------------------------------

export function escaparXml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
}

/** Remove quebras/espaços extras e caracteres de controle; corta no tamanho máximo do campo. */
export function texto(s: string | null | undefined, max: number): string {
  const limpo = String(s ?? '')
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  return escaparXml(limpo.slice(0, max))
}

const digitos = (s: string | null | undefined) => String(s ?? '').replace(/\D/g, '')

/** Decimal com 2 casas no formato do XSD (TSDec15V2: "0", "0.50", "150.00"). */
export function decimal2(v: number): string {
  if (!Number.isFinite(v) || v < 0) throw new Error(`Valor inválido: ${v}`)
  return v.toFixed(2)
}

/** Data/hora com fuso de Brasília: AAAA-MM-DDThh:mm:ss-03:00 */
export function dataHoraBrasilia(d: Date): string {
  const partes = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Sao_Paulo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(d)
  const p = (t: string) => partes.find(x => x.type === t)?.value ?? '00'
  return `${p('year')}-${p('month')}-${p('day')}T${p('hour')}:${p('minute')}:${p('second')}-03:00`
}

/**
 * Id da DPS (45 posições): "DPS" + cMun(7) + tipo inscrição(1: 1=CPF, 2=CNPJ)
 * + inscrição(14, CPF com zeros à esquerda) + série(5) + nDPS(15).
 */
export function montarIdDps(municipio: string, inscricao: string, serie: string, numero: number): string {
  const doc = digitos(inscricao)
  const tipo = doc.length === 11 ? '1' : '2'
  const id = `DPS${municipio}${tipo}${doc.padStart(14, '0')}${digitos(serie).padStart(5, '0')}${String(numero).padStart(15, '0')}`
  if (!/^DPS\d{42}$/.test(id)) throw new Error(`Id da DPS inválido: ${id}`)
  return id
}

export interface VariaveisDescricao {
  competencia: string // MM/AAAA
  qtd_veiculos: number | string
  numero_fatura: number | string
  cliente: string
}

export function descricaoServico(modelo: string, vars: VariaveisDescricao): string {
  return modelo.replace(/\{(competencia|qtd_veiculos|numero_fatura|cliente)\}/g, (_, k: keyof VariaveisDescricao) =>
    String(vars[k] ?? '')
  )
}

/** Complemento acrescentado quando a descrição do serviço não usa nenhuma variável. */
export const COMPLEMENTO_DESCRICAO = ' - competência {competencia} - Fatura nº {numero_fatura}'

/**
 * Modelo da descrição da nota: a "Descrição padrão" do SERVIÇO cadastrado tem prioridade;
 * sem ela, vale o modelo geral da configuração fiscal. Se o texto do serviço não usar
 * nenhuma variável, acrescenta competência e nº da fatura (para identificar a nota).
 */
export function modeloDescricaoNota(descricaoServicoCadastrado: string | null | undefined, modeloGeral: string): string {
  const doServico = (descricaoServicoCadastrado || '').trim()
  if (!doServico) return modeloGeral
  return /\{(competencia|qtd_veiculos|numero_fatura|cliente)\}/.test(doServico)
    ? doServico
    : doServico.replace(/[\s.;,-]+$/, '') + COMPLEMENTO_DESCRICAO
}

/**
 * Regra E0625 da SEFIN: ME/EPP do Simples (opSimpNac=3) com ISSQN apurado pelo SN
 * (regApTribSN=1) e SEM retenção NÃO pode informar pAliq — a alíquota vem do Simples.
 * Com retenção (tpRetISSQN=2) a alíquota é informada.
 */
export function informarAliquota(
  p: { opSimpNac: number; regApTribSN?: number | null },
  v: { aliquotaIss?: number | null; issRetido: boolean }
): boolean {
  if (v.aliquotaIss == null) return false
  if (p.opSimpNac === 3 && Number(p.regApTribSN ?? 1) === 1 && !v.issRetido) return false
  return true
}

// ---------------------------------------------------------------------------

function tag(nome: string, valor: string | null | undefined): string {
  return valor === null || valor === undefined || valor === '' ? '' : `<${nome}>${valor}</${nome}>`
}

function enderecoXml(e: EnderecoNacional): string {
  return (
    '<end>' +
    `<endNac><cMun>${digitos(e.codigoIbge)}</cMun><CEP>${digitos(e.cep)}</CEP></endNac>` +
    `<xLgr>${texto(e.logradouro, 255)}</xLgr>` +
    `<nro>${texto(e.numero, 60)}</nro>` +
    tag('xCpl', e.complemento ? texto(e.complemento, 156) : null) +
    `<xBairro>${texto(e.bairro, 60)}</xBairro>` +
    '</end>'
  )
}

function documentoXml(doc: string): string {
  const d = digitos(doc)
  if (d.length === 11) return `<CPF>${d}</CPF>`
  if (d.length === 14) return `<CNPJ>${d}</CNPJ>`
  throw new Error(`CPF/CNPJ inválido: ${doc}`)
}

function telefone(t: string | null | undefined): string | null {
  const d = digitos(t)
  return d.length >= 6 && d.length <= 20 ? d : null
}

function email(e: string | null | undefined): string | null {
  const v = String(e ?? '').trim()
  return v && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v) ? texto(v, 80) : null
}

function totTribXml(v: DadosDps['valores']): string {
  if (v.percentualSimplesNacional != null) {
    return `<totTrib><pTotTribSN>${decimal2(v.percentualSimplesNacional)}</pTotTribSN></totTrib>`
  }
  if (v.percentuaisAproximados) {
    const p = v.percentuaisAproximados
    return (
      '<totTrib><pTotTrib>' +
      `<pTotTribFed>${decimal2(p.federal)}</pTotTribFed>` +
      `<pTotTribEst>${decimal2(p.estadual)}</pTotTribEst>` +
      `<pTotTribMun>${decimal2(p.municipal)}</pTotTribMun>` +
      '</pTotTrib></totTrib>'
    )
  }
  // 0 = não informar valor estimado de tributos (Decreto 8.264/2014)
  return '<totTrib><indTotTrib>0</indTotTrib></totTrib>'
}

/** Gera o XML da DPS (sem assinatura). */
export function montarDps(d: DadosDps): { id: string; xml: string } {
  const id = montarIdDps(d.municipioEmissor, d.prestador.cnpj, d.serie, d.numero)
  const p = d.prestador
  const t = d.tomador
  const s = d.servico
  const v = d.valores

  // Prestador = emitente (tpEmit=1): nome e endereço vêm do cadastro nacional, não são informados.
  const prest =
    '<prest>' +
    documentoXml(p.cnpj) +
    tag('IM', digitos(p.inscricaoMunicipal) || null) +
    tag('fone', telefone(p.telefone)) +
    tag('email', email(p.email)) +
    '<regTrib>' +
    `<opSimpNac>${p.opSimpNac}</opSimpNac>` +
    (p.opSimpNac === 3 && p.regApTribSN ? `<regApTribSN>${p.regApTribSN}</regApTribSN>` : '') +
    `<regEspTrib>${p.regEspTrib}</regEspTrib>` +
    '</regTrib>' +
    '</prest>'

  const toma =
    '<toma>' +
    documentoXml(t.documento) +
    `<xNome>${texto(t.nome, 300)}</xNome>` +
    (t.endereco ? enderecoXml(t.endereco) : '') +
    tag('fone', telefone(t.telefone)) +
    tag('email', email(t.email)) +
    '</toma>'

  const versao = d.versao ?? versaoLeiaute(d.ambiente)
  const v102 = versao === '1.02'
  const nbs = digitos(s.nbs)
  const cNbs = tag('cNBS', nbs.length === 9 ? nbs : null)
  const serv =
    '<serv>' +
    `<locPrest><cLocPrestacao>${s.municipioPrestacao}</cLocPrestacao></locPrest>` +
    '<cServ>' +
    `<cTribNac>${digitos(s.codigoTributacaoNacional)}</cTribNac>` +
    tag('cTribMun', digitos(s.codigoTributacaoMunicipal) || null) +
    (v102 ? cNbs : '') + // 1.02: cNBS antes de xDescServ
    `<xDescServ>${texto(s.descricao, 2000)}</xDescServ>` +
    (v102 ? '' : cNbs) + // 1.01: cNBS depois de xDescServ
    '</cServ>' +
    '</serv>'

  const valores =
    '<valores>' +
    `<vServPrest><vServ>${decimal2(v.valorServico)}</vServ></vServPrest>` +
    '<trib>' +
    '<tribMun>' +
    '<tribISSQN>1</tribISSQN>' +
    `<tpRetISSQN>${v.issRetido ? 2 : 1}</tpRetISSQN>` +
    (informarAliquota(p, v) ? `<pAliq>${decimal2(v.aliquotaIss!)}</pAliq>` : '') +
    '</tribMun>' +
    totTribXml(v) +
    '</trib>' +
    '</valores>'

  const xml =
    `<DPS xmlns="${NAMESPACE_NFSE}" versao="${versao}">` +
    `<infDPS Id="${id}">` +
    `<tpAmb>${d.ambiente === 'producao' ? 1 : 2}</tpAmb>` +
    `<dhEmi>${dataHoraBrasilia(d.dhEmi)}</dhEmi>` +
    `<verAplic>${VERSAO_APLICATIVO}</verAplic>` +
    `<serie>${Number(digitos(d.serie))}</serie>` +
    `<nDPS>${d.numero}</nDPS>` +
    `<dCompet>${d.dataCompetencia}</dCompet>` +
    '<tpEmit>1</tpEmit>' +
    (v102 ? '<finNFSe>0</finNFSe>' : '') + // 1.02: 0 = NFS-e regular
    `<cLocEmi>${d.municipioEmissor}</cLocEmi>` +
    prest +
    toma +
    (v102 ? '<indDest>0</indDest>' : '') + // 1.02: 0 = destinatário é o próprio tomador
    serv +
    valores +
    '</infDPS>' +
    '</DPS>'

  return { id, xml }
}
