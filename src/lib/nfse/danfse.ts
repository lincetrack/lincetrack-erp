import { DOMParser } from '@xmldom/xmldom'
import { jsPDF } from 'jspdf'
import QRCode from 'qrcode'

/**
 * DANFSe (Documento Auxiliar da NFS-e) gerado a partir do XML autorizado.
 * Desde 03/08/2026 a API oficial de DANFSe está suspensa: o contribuinte gera
 * o PDF (NT 008 SE/CGNFS-e, DANFSe v2.1). Layout simplificado e fiel à NT:
 * página única A4, blocos na ordem da nota técnica, QR Code de consulta pública.
 */

export const URL_CONSULTA_PUBLICA = 'https://www.nfse.gov.br/ConsultaPublica/?tpc=1&chave='

type El = Element | null | undefined

function filho(el: El, nome: string): Element | null {
  if (!el) return null
  const lista = el.getElementsByTagNameNS('*', nome)
  return lista.length ? (lista[0] as Element) : null
}

/** Texto de um elemento seguindo um caminho de nomes (ex.: 'emit/enderNac/xLgr'). */
function txt(el: El, caminho: string): string {
  let atual: El = el
  for (const parte of caminho.split('/')) atual = filho(atual, parte)
  return atual?.textContent?.trim() ?? ''
}

const moeda = (v: string | number) =>
  v === '' || v == null ? '-' : Number(v).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
const pct = (v: string) => (v ? `${Number(v).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}%` : '-')
const doc = (v: string) =>
  v.length === 14
    ? v.replace(/(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})/, '$1.$2.$3/$4-$5')
    : v.length === 11
      ? v.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, '$1.$2.$3-$4')
      : v || '-'
const dataHora = (v: string) => {
  if (!v) return '-'
  const m = v.match(/^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}):(\d{2}))?/)
  return m ? `${m[3]}/${m[2]}/${m[1]}${m[4] ? ` ${m[4]}:${m[5]}:${m[6]}` : ''}` : v
}
const cep = (v: string) => (v.length === 8 ? `${v.slice(0, 5)}-${v.slice(5)}` : v || '-')

const OP_SIMPLES: Record<string, string> = {
  '1': 'Não Optante',
  '2': 'Optante - Microempreendedor Individual (MEI)',
  '3': 'Optante - Microempresa ou Empresa de Pequeno Porte (ME/EPP)',
}
const REG_AP_SN: Record<string, string> = {
  '1': 'Tributos federais e municipal apurados pelo SN',
  '2': 'Federais pelo SN e ISSQN fora do SN',
  '3': 'Federais e municipal fora do SN',
}
const TRIB_ISSQN: Record<string, string> = {
  '1': 'Operação Tributável',
  '2': 'Imunidade',
  '3': 'Exportação de Serviço',
  '4': 'Não Incidência',
}
const RET_ISSQN: Record<string, string> = { '1': 'Não Retido', '2': 'Retido pelo Tomador', '3': 'Retido pelo Intermediário' }

export interface OpcoesDanfse {
  cancelada?: boolean
}

export async function gerarDanfse(xmlNfse: string, opcoes: OpcoesDanfse = {}): Promise<Buffer> {
  const xml = new DOMParser().parseFromString(xmlNfse, 'text/xml')
  const inf = filho(xml.documentElement as unknown as Element, 'infNFSe')
  if (!inf) throw new Error('XML da NFS-e inválido (infNFSe ausente).')
  const dps = filho(inf, 'infDPS')
  const emit = filho(inf, 'emit')
  const toma = filho(dps, 'toma')
  const valores = filho(inf, 'valores')
  const chave = (inf.getAttribute('Id') || '').replace(/^NFS/, '')
  const homologacao = txt(dps, 'tpAmb') === '2'

  const pdf = new jsPDF({ unit: 'mm', format: 'a4', compress: true })
  const M = 8 // margem
  const W = 210 - M * 2
  let y = M

  // ---------- Cabeçalho ----------
  pdf.setFont('helvetica', 'bold').setFontSize(9)
  pdf.text('DANFSe v2.1', 105, y + 4, { align: 'center' })
  pdf.text('Documento Auxiliar da NFS-e', 105, y + 8, { align: 'center' })
  if (homologacao) {
    pdf.setTextColor(220, 0, 0).text('NFS-e SEM VALIDADE JURÍDICA', 105, y + 12, { align: 'center' }).setTextColor(0)
  }
  pdf.setFont('helvetica', 'bold').setFontSize(11).text('NFS-e', M, y + 6)
  pdf.setFont('helvetica', 'normal').setFontSize(8).text(txt(inf, 'xLocEmi') || '', 210 - M, y + 4, { align: 'right' })
  pdf.setFontSize(6).text(homologacao ? 'Ambiente: Produção Restrita' : 'Ambiente: Produção', 210 - M, y + 8, { align: 'right' })
  y += 15

  // ---------- Helpers de layout ----------
  const bloco = (titulo: string) => {
    pdf.setDrawColor(150).line(M, y, M + W, y)
    pdf.setFont('helvetica', 'bold').setFontSize(7).text(titulo.toUpperCase(), M, y + 3.5)
    y += 5
  }
  /** Linha de campos: cada item ocupa uma fração da largura útil. */
  const linha = (campos: { label: string; valor: string; w?: number }[], larguraUtil = W) => {
    const total = campos.reduce((s, c) => s + (c.w ?? 1), 0)
    let x = M
    let altura = 0
    for (const c of campos) {
      const w = (larguraUtil * (c.w ?? 1)) / total
      pdf.setFont('helvetica', 'bold').setFontSize(6).text(c.label, x, y + 2.5)
      pdf.setFont('helvetica', 'normal').setFontSize(7)
      const linhas = pdf.splitTextToSize(c.valor || '-', w - 2) as string[]
      pdf.text(linhas, x, y + 5.5)
      altura = Math.max(altura, 3 + linhas.length * 3)
      x += w
    }
    y += altura + 1
  }

  // ---------- Identificação + QR Code ----------
  const qrTam = 26
  const larguraId = W - qrTam - 4
  const yId = y
  pdf.setFont('helvetica', 'bold').setFontSize(6).text('CHAVE DE ACESSO DA NFS-e', M, y + 2.5)
  pdf.setFont('courier', 'bold').setFontSize(8).text(chave.replace(/(\d{5})/g, '$1 ').trim(), M, y + 6)
  y += 8
  linha(
    [
      { label: 'Número da NFS-e', valor: txt(inf, 'nNFSe') },
      { label: 'Competência da NFS-e', valor: dataHora(txt(dps, 'dCompet')) },
      { label: 'Data e Hora da emissão da NFS-e', valor: dataHora(txt(inf, 'dhProc')) },
    ],
    larguraId
  )
  linha(
    [
      { label: 'Número da DPS', valor: txt(dps, 'nDPS') },
      { label: 'Série da DPS', valor: txt(dps, 'serie') },
      { label: 'Data e Hora da emissão da DPS', valor: dataHora(txt(dps, 'dhEmi')) },
    ],
    larguraId
  )
  linha(
    [
      { label: 'Emitente da NFS-e', valor: 'Prestador do Serviço' },
      { label: 'Situação da NFS-e', valor: opcoes.cancelada ? 'CANCELADA' : 'Emitida' },
      { label: 'Finalidade', valor: 'NFS-e regular' },
    ],
    larguraId
  )
  if (chave) {
    const qr = await QRCode.toDataURL(URL_CONSULTA_PUBLICA + chave, { margin: 0, width: 200, errorCorrectionLevel: 'M' })
    pdf.addImage(qr, 'PNG', M + W - qrTam, yId, qrTam - 6, qrTam - 6)
    pdf.setFont('helvetica', 'normal').setFontSize(5)
    pdf.text(
      pdf.splitTextToSize(
        'A autenticidade desta NFS-e pode ser verificada pela leitura deste código QR ou pela consulta da chave de acesso no portal nacional da NFS-e',
        qrTam
      ) as string[],
      M + W - qrTam,
      yId + qrTam - 4
    )
  }
  y = Math.max(y, yId + qrTam + 6)

  // ---------- Prestador ----------
  const endEmit = [txt(emit, 'enderNac/xLgr'), txt(emit, 'enderNac/nro'), txt(emit, 'enderNac/xCpl'), txt(emit, 'enderNac/xBairro')]
    .filter(Boolean)
    .join(', ')
  bloco('Prestador / Fornecedor')
  linha([
    { label: 'CNPJ / CPF / NIF', valor: doc(txt(emit, 'CNPJ') || txt(emit, 'CPF')) },
    { label: 'Inscrição Municipal', valor: txt(emit, 'IM') },
    { label: 'Telefone', valor: txt(emit, 'fone') },
  ])
  linha([
    { label: 'Nome / Nome Empresarial', valor: txt(emit, 'xNome'), w: 2 },
    { label: 'E-mail', valor: txt(emit, 'email') },
  ])
  linha([
    { label: 'Endereço', valor: endEmit, w: 2 },
    { label: 'Município / UF', valor: `${txt(inf, 'xLocEmi')} / ${txt(emit, 'enderNac/UF')}` },
    { label: 'Código IBGE / CEP', valor: `${txt(emit, 'enderNac/cMun')} / ${cep(txt(emit, 'enderNac/CEP'))}` },
  ])
  linha([
    { label: 'Simples Nacional na Data de Competência', valor: OP_SIMPLES[txt(dps, 'prest/regTrib/opSimpNac')] || '-' },
    { label: 'Regime de Apuração Tributária pelo SN', valor: REG_AP_SN[txt(dps, 'prest/regTrib/regApTribSN')] || '-' },
  ])

  // ---------- Tomador ----------
  const endToma = [txt(toma, 'end/xLgr'), txt(toma, 'end/nro'), txt(toma, 'end/xCpl'), txt(toma, 'end/xBairro')]
    .filter(Boolean)
    .join(', ')
  bloco('Tomador / Adquirente')
  linha([
    { label: 'CNPJ / CPF / NIF', valor: doc(txt(toma, 'CNPJ') || txt(toma, 'CPF')) },
    { label: 'Inscrição Municipal', valor: txt(toma, 'IM') },
    { label: 'Telefone', valor: txt(toma, 'fone') },
  ])
  linha([
    { label: 'Nome / Nome Empresarial', valor: txt(toma, 'xNome'), w: 2 },
    { label: 'E-mail', valor: txt(toma, 'email') },
  ])
  linha([
    { label: 'Endereço', valor: endToma, w: 2 },
    { label: 'Código IBGE / CEP', valor: `${txt(toma, 'end/endNac/cMun') || '-'} / ${cep(txt(toma, 'end/endNac/CEP'))}` },
  ])

  // ---------- Serviço ----------
  bloco('Serviço Prestado')
  linha([
    { label: 'Código de Tributação Nacional', valor: `${txt(dps, 'cServ/cTribNac')} - ${txt(inf, 'xTribNac')}`, w: 3 },
    { label: 'Código da NBS', valor: txt(dps, 'cServ/cNBS') },
  ])
  linha([
    { label: 'Local da Prestação', valor: txt(inf, 'xLocPrestacao') },
    { label: 'Código de Tributação Municipal', valor: txt(dps, 'cServ/cTribMun') },
  ])
  linha([{ label: 'Descrição do Serviço', valor: txt(dps, 'cServ/xDescServ') }])

  // ---------- Tributação municipal ----------
  bloco('Tributação Municipal (ISSQN)')
  linha([
    { label: 'Tributação do ISSQN', valor: TRIB_ISSQN[txt(dps, 'tribMun/tribISSQN')] || '-' },
    { label: 'Município de Incidência do ISSQN', valor: txt(inf, 'xLocIncid') },
    { label: 'Retenção do ISSQN', valor: RET_ISSQN[txt(dps, 'tribMun/tpRetISSQN')] || '-' },
  ])
  linha([
    { label: 'Base de Cálculo ISSQN', valor: moeda(txt(valores, 'vBC')) },
    { label: 'Alíquota Aplicada', valor: pct(txt(valores, 'pAliqAplic')) },
    { label: 'ISSQN Apurado', valor: moeda(txt(valores, 'vISSQN')) },
  ])

  // ---------- Tributação federal ----------
  bloco('Tributação Federal')
  linha([
    { label: 'IRRF', valor: moeda(txt(dps, 'tribFed/vRetIRRF')) },
    { label: 'Contribuição Previdenciária - Retida', valor: moeda(txt(dps, 'tribFed/vRetCP')) },
    { label: 'Contribuições Sociais - Retidas', valor: moeda(txt(dps, 'tribFed/vRetCSLL')) },
  ])

  // ---------- Valor total ----------
  bloco('Valor Total da NFS-e')
  linha([
    { label: 'Valor do Serviço', valor: moeda(txt(dps, 'vServPrest/vServ')) },
    { label: 'Desconto Incondicionado', valor: moeda(txt(dps, 'vDescIncond')) },
    { label: 'Total das Retenções', valor: moeda(txt(valores, 'vTotalRet')) },
    { label: 'Valor Líquido da NFS-e', valor: moeda(txt(valores, 'vLiq')) },
  ])

  // ---------- Informações complementares ----------
  const pSN = txt(dps, 'totTrib/pTotTribSN')
  const comp = [
    pSN ? `Totais aproximados dos tributos (Simples Nacional): ${pct(pSN)}` : '',
    txt(inf, 'xOutInf'),
  ]
    .filter(Boolean)
    .join('  |  ')
  bloco('Informações Complementares')
  linha([{ label: '', valor: comp || '-' }])

  // ---------- Marca d'água de cancelamento ----------
  if (opcoes.cancelada) {
    pdf.setTextColor(220, 0, 0).setFont('helvetica', 'bold').setFontSize(60)
    pdf.text('CANCELADA', 105, 170, { align: 'center', angle: 30 })
    pdf.setTextColor(0)
  }

  return Buffer.from(pdf.output('arraybuffer'))
}
