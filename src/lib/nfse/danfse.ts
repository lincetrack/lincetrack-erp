import { DOMParser } from '@xmldom/xmldom'
import { jsPDF } from 'jspdf'
import QRCode from 'qrcode'

/**
 * DANFSe (Documento Auxiliar da NFS-e) gerado a partir do XML autorizado.
 * Desde 03/08/2026 a API oficial de DANFSe está suspensa: o contribuinte gera o PDF.
 * Layout espelhado no DANFSe v2.0 do Emissor Nacional (portal): página A4 com moldura,
 * grade de 4 colunas, título de cada bloco em caixa cinza na 1ª coluna, QR Code de
 * consulta pública e canhoto no rodapé.
 */

export const URL_CONSULTA_PUBLICA = 'https://www.nfse.gov.br/ConsultaPublica/?tpc=1&chave='

/** Versão do layout: entra no nome do arquivo guardado, para regenerar PDFs antigos. */
export const VERSAO_LAYOUT_DANFSE = 'v2'

type El = Element | null | undefined

function filho(el: El, nome: string): Element | null {
  if (!el) return null
  const lista = el.getElementsByTagNameNS('*', nome)
  return lista.length ? (lista[0] as Element) : null
}

/** Só filhos diretos (infNFSe e infDPS têm blocos com o mesmo nome, ex.: valores, IBSCBS). */
function filhoDireto(el: El, nome: string): Element | null {
  if (!el) return null
  for (let n = el.firstChild; n; n = n.nextSibling) {
    if (n.nodeType === 1 && ((n as Element).localName || (n as Element).nodeName) === nome) return n as Element
  }
  return null
}

/** Texto de um elemento seguindo um caminho de nomes (ex.: 'emit/enderNac/xLgr'). */
function txt(el: El, caminho: string): string {
  let atual: El = el
  for (const parte of caminho.split('/')) atual = filho(atual, parte)
  return atual?.textContent?.trim() ?? ''
}

// ---------------------------------------------------------------------------
// Formatação
// ---------------------------------------------------------------------------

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
/** 010501 -> 01.05.01 */
export const codigoTribNacional = (v: string) => (/^\d{6}$/.test(v) ? v.replace(/(\d{2})(\d{2})(\d{2})/, '$1.$2.$3') : v)
/** 111032200 -> 1.1103.22.00 */
export const codigoNbs = (v: string) => (/^\d{9}$/.test(v) ? v.replace(/(\d)(\d{4})(\d{2})(\d{2})/, '$1.$2.$3.$4') : v)
const ou = (...v: string[]) => v.find(Boolean) || '-'

const OP_SIMPLES: Record<string, string> = {
  '1': 'Não Optante',
  '2': 'Optante - Microempreendedor Individual (MEI)',
  '3': 'Optante - Microempresa ou Empresa de Pequeno Porte (ME/EPP)',
}
const REG_AP_SN: Record<string, string> = {
  '1': 'Regime de apuração dos tributos federais e municipal pelo SN',
  '2': 'Regime de apuração dos tributos federais pelo SN e o ISSQN pela NFS-e conforme legislação municipal',
  '3': 'Regime de apuração dos tributos federais e municipal pela NFS-e conforme legislações federal e municipal',
}
const REG_ESP: Record<string, string> = {
  '0': 'Nenhum',
  '1': 'Ato Cooperado (Cooperativa)',
  '2': 'Estimativa',
  '3': 'Microempresa Municipal',
  '4': 'Notário ou Registrador',
  '5': 'Profissional Autônomo',
  '6': 'Sociedade de Profissionais',
  '9': 'Outros',
}
const TRIB_ISSQN: Record<string, string> = {
  '1': 'Operação Tributável',
  '2': 'Imunidade',
  '3': 'Exportação de Serviço',
  '4': 'Não Incidência',
}
const RET_ISSQN: Record<string, string> = { '1': 'Não Retido', '2': 'Retido pelo Tomador', '3': 'Retido pelo Intermediário' }
const EMITENTE: Record<string, string> = { '1': 'Prestador do Serviço', '2': 'Tomador do Serviço', '3': 'Intermediário do Serviço' }
const AMB_GERADOR: Record<string, string> = { '1': 'Prefeitura', '2': 'SEFIN Nacional' }
const RET_PIS_COFINS: Record<string, string> = {
  '0': '0 - PIS/COFINS/CSLL Não Retidos',
  '1': '1 - PIS/COFINS Retidos',
  '2': '2 - PIS/COFINS Não Retidos',
}

export interface OpcoesDanfse {
  cancelada?: boolean
  /** "Cidade - UF" do tomador (a NFS-e só traz o código IBGE). */
  municipioTomador?: string
}

// ---------------------------------------------------------------------------
// Grade
// ---------------------------------------------------------------------------

interface Celula {
  label?: string
  valor?: string
  span?: number
  /** Título do bloco (caixa cinza, negrito). */
  titulo?: string
  /** Fundo cinza claro (ex.: valor líquido final). */
  destaque?: boolean
}

const CINZA_TITULO = 225
const CINZA_DESTAQUE = 235

export async function gerarDanfse(xmlNfse: string, opcoes: OpcoesDanfse = {}): Promise<Buffer> {
  const xml = new DOMParser().parseFromString(xmlNfse, 'text/xml')
  const inf = filho(xml.documentElement as unknown as Element, 'infNFSe')
  if (!inf) throw new Error('XML da NFS-e inválido (infNFSe ausente).')
  const dps = filho(inf, 'infDPS')
  const emit = filhoDireto(inf, 'emit')
  const prest = filho(dps, 'prest')
  const toma = filho(dps, 'toma')
  const interm = filho(dps, 'interm')
  const dest = filho(dps, 'dest')
  const valoresNfse = filhoDireto(inf, 'valores')
  const valoresDps = filhoDireto(dps, 'valores')
  const ibscbsNfse = filhoDireto(inf, 'IBSCBS')
  const ibscbsDps = filhoDireto(dps, 'IBSCBS')
  const chave = (inf.getAttribute('Id') || '').replace(/^NFS/, '')
  const homologacao = txt(dps, 'tpAmb') === '2'
  const ufEmit = txt(emit, 'enderNac/UF')

  const pdf = new jsPDF({ unit: 'mm', format: 'a4', compress: true })
  const M = 7
  const W = 210 - M * 2
  const COL = W / 4
  const ALTURA_CANHOTO = 15
  const yCanhoto = 297 - M - ALTURA_CANHOTO
  let y = M

  // ---------- helpers ----------
  const hline = (yy: number) => pdf.setDrawColor(0).setLineWidth(0.25).line(M, yy, M + W, yy)

  const LBL = 6.2
  const VAL = 7.6
  const PASSO = 3.1

  /** Mede e desenha uma linha da grade; devolve a altura usada. */
  const linha = (cels: Celula[], minAltura = 0) => {
    const medidas = cels.map(c => {
      const w = (c.span ?? 1) * COL
      if (c.titulo) {
        // reduz a fonte até o título caber numa linha (como no portal), mínimo 5,6
        let fs = 7.4
        pdf.setFont('helvetica', 'bold').setFontSize(fs)
        while (fs > 5.6 && pdf.getTextWidth(c.titulo.toUpperCase()) > w - 3) pdf.setFontSize((fs -= 0.1))
        const t = pdf.splitTextToSize(c.titulo.toUpperCase(), w - 3) as string[]
        return { w, t, fs, altura: 1.6 + t.length * 3.2 }
      }
      pdf.setFont('helvetica', 'normal').setFontSize(VAL)
      const v = c.valor === undefined ? [] : (pdf.splitTextToSize(c.valor || '-', w - 3) as string[])
      return { w, t: v, fs: VAL, altura: (c.label ? 3.4 : 0.6) + v.length * PASSO + 0.8 }
    })
    const altura = Math.max(minAltura, ...medidas.map(m => m.altura))
    let x = M
    cels.forEach((c, i) => {
      const { w, t, fs } = medidas[i]
      if (c.titulo) {
        pdf.setFillColor(CINZA_TITULO, CINZA_TITULO, CINZA_TITULO).rect(x, y, w, altura, 'F')
        pdf.setFont('helvetica', 'bold').setFontSize(fs).text(t, x + 1.5, y + 3.6)
      } else {
        if (c.destaque) pdf.setFillColor(CINZA_DESTAQUE, CINZA_DESTAQUE, CINZA_DESTAQUE).rect(x, y, w, altura, 'F')
        let yy = y + 2.7
        if (c.label) {
          pdf.setFont('helvetica', 'bold').setFontSize(LBL).text(c.label, x + 1.5, yy)
          yy += 3.3
        } else yy += 0.6
        if (t.length) pdf.setFont('helvetica', 'normal').setFontSize(VAL).text(t, x + 1.5, yy)
      }
      x += w
    })
    y += altura
    return altura
  }

  /** Bloco: linha no topo, título na 1ª célula da 1ª linha. */
  const bloco = (titulo: string, linhas: Celula[][]) => {
    hline(y)
    linhas.forEach((cels, i) => linha(i === 0 ? [{ titulo }, ...cels] : cels))
  }

  const barra = (texto: string) => {
    hline(y)
    pdf.setFont('helvetica', 'bold').setFontSize(7).text(texto, 105, y + 3.3, { align: 'center' })
    y += 4.8
  }

  // ---------- Cabeçalho ----------
  pdf.setFont('helvetica', 'bold').setFontSize(22)
  pdf.setTextColor(34, 139, 74).text('NFS', M + 2, y + 9)
  const wNfs = pdf.getTextWidth('NFS')
  pdf.setTextColor(0, 92, 169).text('e', M + 2 + wNfs, y + 9)
  const wLogo = wNfs + pdf.getTextWidth('e')
  pdf.setFont('helvetica', 'normal').setFontSize(8).setTextColor(90, 90, 90)
  pdf.text(['Nota Fiscal de', 'Serviço Eletrônica'], M + 4 + wLogo, y + 5.6)
  pdf.setTextColor(0, 0, 0)

  pdf.setFont('helvetica', 'bold').setFontSize(10).text('DANFSe v2.0', 105, y + 4.5, { align: 'center' })
  pdf.setFontSize(9).text('Documento Auxiliar da NFS-e', 105, y + 8.5, { align: 'center' })
  if (homologacao) {
    pdf.setTextColor(210, 0, 0).setFontSize(9).text('NFS-e SEM VALIDADE JURÍDICA', 105, y + 12.5, { align: 'center' }).setTextColor(0)
  }
  const xDir = M + W - 2
  pdf.setFont('helvetica', 'normal').setFontSize(8)
  pdf.text(`Município: ${txt(inf, 'xLocEmi')}${ufEmit ? ` / ${ufEmit}` : ''}`, xDir, y + 4.5, { align: 'right' })
  pdf.setFontSize(6.4)
  pdf.text(`Ambiente Gerador: ${AMB_GERADOR[txt(inf, 'ambGer')] || 'SEFIN Nacional'}`, xDir, y + 8, { align: 'right' })
  pdf.text(`Tipo de Ambiente: ${homologacao ? 'Homologação (Produção Restrita)' : 'Produção'}`, xDir, y + 11, { align: 'right' })
  y += 14.5

  // ---------- Identificação + QR Code ----------
  hline(y)
  const yId = y
  pdf.setFont('helvetica', 'bold').setFontSize(LBL).text('CHAVE DE ACESSO DA NFS-E', M + 1.5, y + 2.7)
  pdf.setFont('helvetica', 'normal').setFontSize(VAL).text(chave || '-', M + 1.5, y + 6)
  y += 6.8
  linha([
    { label: 'Número da NFS-e', valor: txt(inf, 'nNFSe') },
    { label: 'COMPETÊNCIA DA NFS-E', valor: dataHora(txt(dps, 'dCompet')) },
    { label: 'DATA E HORA DA EMISSÃO DA NFS-E', valor: dataHora(txt(inf, 'dhProc')) },
  ])
  linha([
    { label: 'NÚMERO DA DPS', valor: txt(dps, 'nDPS') },
    { label: 'SÉRIE DA DPS', valor: txt(dps, 'serie') },
    { label: 'DATA E HORA DA EMISSÃO DA DPS', valor: dataHora(txt(dps, 'dhEmi')) },
  ])
  const fin = txt(dps, 'finNFSe')
  linha([
    { label: 'EMITENTE DA NFS-e', valor: EMITENTE[txt(dps, 'tpEmit')] || 'Prestador do Serviço' },
    { label: 'SITUAÇÃO DA NFS-E', valor: opcoes.cancelada ? 'NFS-e Cancelada' : 'NFS-e Gerada' },
    { label: 'FINALIDADE', valor: !fin || fin === '0' ? 'Regular' : fin },
  ])
  if (chave) {
    const tam = 17
    const xQr = M + 3 * COL + (COL - tam) / 2
    const qr = await QRCode.toDataURL(URL_CONSULTA_PUBLICA + chave, { margin: 0, width: 220, errorCorrectionLevel: 'M' })
    pdf.addImage(qr, 'PNG', xQr, yId + 1.5, tam, tam)
    pdf.setFont('helvetica', 'normal').setFontSize(5.6)
    pdf.text(
      pdf.splitTextToSize(
        'A autenticidade desta NFS-e pode ser verificada pela leitura deste código QR ou pela consulta da chave de acesso no portal nacional da NFS-e.',
        COL - 2
      ) as string[],
      M + 3 * COL + 1,
      yId + tam + 4
    )
    y = Math.max(y, yId + tam + 12)
  }

  // ---------- Prestador ----------
  const endereco = (el: El, base: string) =>
    [txt(el, `${base}xLgr`), txt(el, `${base}nro`), txt(el, `${base}xCpl`)].filter(Boolean).join(', ') +
    (txt(el, `${base}xBairro`) ? ` - ${txt(el, `${base}xBairro`)}` : '')
  bloco('Prestador / Fornecedor', [
    [
      { label: 'CNPJ / CPF / NIF', valor: doc(txt(emit, 'CNPJ') || txt(emit, 'CPF')) },
      { label: 'Indicador Municipal (Inscrição)', valor: ou(txt(emit, 'IM')) },
      { label: 'Telefone', valor: ou(txt(emit, 'fone')) },
    ],
    [
      { label: 'Nome/Nome Empresarial', valor: ou(txt(emit, 'xNome')), span: 2 },
      { label: 'Município / Sigla UF', valor: `${txt(inf, 'xLocEmi')}${ufEmit ? ` - ${ufEmit}` : ''}` },
      { label: 'Código IBGE / CEP', valor: `${ou(txt(emit, 'enderNac/cMun'))} / ${cep(txt(emit, 'enderNac/CEP'))}` },
    ],
    [
      { label: 'Endereço', valor: ou(endereco(emit, 'enderNac/')), span: 2 },
      { label: 'E-mail', valor: ou(txt(emit, 'email')), span: 2 },
    ],
    [
      { label: 'Simples Nacional na Data de Competência', valor: OP_SIMPLES[txt(prest, 'regTrib/opSimpNac')] || '-' },
      { label: 'Regime de Apuração Tributária pelo SN', valor: REG_AP_SN[txt(prest, 'regTrib/regApTribSN')] || '-', span: 3 },
    ],
  ])

  // ---------- Tomador / destinatário / intermediário ----------
  const pessoa = (titulo: string, el: Element, municipioInformado?: string) => {
    const cMun = txt(el, 'end/endNac/cMun')
    const municipio =
      municipioInformado ||
      (cMun && cMun === txt(emit, 'enderNac/cMun') ? `${txt(inf, 'xLocEmi')} - ${ufEmit}` : '') ||
      (cMun && cMun === txt(inf, 'cLocIncid') ? txt(inf, 'xLocIncid') : '')
    bloco(titulo, [
      [
        { label: 'CNPJ / CPF / NIF', valor: doc(txt(el, 'CNPJ') || txt(el, 'CPF') || txt(el, 'NIF')) },
        { label: 'Indicador Municipal (Inscrição)', valor: ou(txt(el, 'IM')) },
        { label: 'Telefone', valor: ou(txt(el, 'fone')) },
      ],
      [
        { label: 'Nome/Nome Empresarial', valor: ou(txt(el, 'xNome')), span: 2 },
        { label: 'Município', valor: ou(municipio) },
        { label: 'Código IBGE / CEP', valor: `${ou(cMun)} / ${cep(txt(el, 'end/endNac/CEP'))}` },
      ],
      [
        { label: 'Endereço', valor: ou(endereco(el, 'end/')), span: 2 },
        { label: 'E-mail', valor: ou(txt(el, 'email')), span: 2 },
      ],
    ])
  }
  if (toma) pessoa('Tomador / Adquirente', toma, opcoes.municipioTomador)
  else barra('TOMADOR DO SERVIÇO NÃO IDENTIFICADO NA NFS-e')
  if (dest) pessoa('Destinatário da Operação', dest)
  else barra('DESTINATÁRIO DA OPERAÇÃO NÃO IDENTIFICADO NA NFS-e')
  if (interm) pessoa('Intermediário da Operação', interm)
  else barra('INTERMEDIÁRIO DA OPERAÇÃO NÃO IDENTIFICADO NA NFS-e')

  // ---------- Serviço ----------
  const cServ = filho(dps, 'cServ')
  bloco('Serviço Prestado', [
    [
      {
        label: 'Código de Tributação Nacional / Municipal',
        valor: `${codigoTribNacional(txt(cServ, 'cTribNac'))} / ${ou(txt(cServ, 'cTribMun'))}`,
      },
      { label: 'Código da NBS', valor: ou(codigoNbs(txt(cServ, 'cNBS'))) },
      { label: 'Local da Prestação / Sigla UF / País', valor: `${ou(txt(inf, 'xLocPrestacao'))} / ${ufEmit || '-'} / Brasil` },
    ],
    [{ valor: ou(txt(inf, 'xTribNac')), span: 4 }],
  ])
  linha([{ label: 'Descrição do Serviço', valor: ou(txt(cServ, 'xDescServ')), span: 4 }], 16)

  // ---------- Tributação municipal ----------
  const tribMun = filho(valoresDps, 'tribMun')
  bloco('Tributação Municipal (ISSQN)', [
    [
      { label: 'Tipo de Tributação do ISSQN', valor: TRIB_ISSQN[txt(tribMun, 'tribISSQN')] || '-' },
      {
        label: 'Município / Sigla UF / País de Incidência do ISSQN',
        valor: txt(inf, 'xLocIncid') ? `${txt(inf, 'xLocIncid')} / ${ufEmit || '-'} / Brasil` : '-',
        span: 2,
      },
    ],
    [
      { label: 'Regime Especial de Tributação do ISSQN', valor: REG_ESP[txt(prest, 'regTrib/regEspTrib') || '0'] || '-' },
      { label: 'Tipo de Imunidade do ISSQN', valor: ou(txt(tribMun, 'tpImunidade')) },
      { label: 'Suspensão da Exigibilidade do ISSQN', valor: ou(txt(tribMun, 'exigSusp/tpSusp')) },
      { label: 'Número Processo Suspensão', valor: ou(txt(tribMun, 'exigSusp/nProcesso')) },
    ],
    [
      { label: 'Benefício Municipal', valor: ou(txt(tribMun, 'BM/nBM')) },
      { label: 'Cálculo do BM', valor: moeda(txt(valoresNfse, 'vCalcBM')) },
      { label: 'Total Deduções/Reduções', valor: moeda(txt(valoresNfse, 'vCalcDR')) },
      { label: 'Desconto Incondicionado', valor: moeda(txt(valoresDps, 'vDescIncond')) },
    ],
    [
      { label: 'BC ISSQN', valor: moeda(txt(valoresNfse, 'vBC')) },
      { label: 'Alíquota Aplicada', valor: pct(txt(valoresNfse, 'pAliqAplic')) },
      { label: 'Retenção do ISSQN', valor: RET_ISSQN[txt(tribMun, 'tpRetISSQN')] || '-' },
      { label: 'ISSQN Apurado', valor: moeda(txt(valoresNfse, 'vISSQN')) },
    ],
  ])

  // ---------- Tributação federal ----------
  const tribFed = filho(valoresDps, 'tribFed')
  bloco('Tributação Federal (exceto CBS)', [
    [
      { label: 'IRRF', valor: moeda(txt(tribFed, 'vRetIRRF')) },
      { label: 'Contribuição Previdenciária - Retida', valor: moeda(txt(tribFed, 'vRetCP')) },
      { label: 'Contribuições Sociais - Retidas', valor: moeda(txt(tribFed, 'vRetCSLL')) },
    ],
    [
      { label: 'PIS - Débito Apuração Própria', valor: moeda(txt(tribFed, 'piscofins/vPis')) },
      { label: 'COFINS - Débito Apuração Própria', valor: moeda(txt(tribFed, 'piscofins/vCofins')) },
      {
        label: 'Descrição Contrib. Sociais - Retidas',
        valor: RET_PIS_COFINS[txt(tribFed, 'piscofins/tpRetPisCofins')] || '-',
        span: 2,
      },
    ],
  ])

  // ---------- IBS / CBS (só quando a nota traz o grupo) ----------
  let totalIbsCbs = ''
  if (ibscbsNfse) {
    const vIbs = txt(ibscbsNfse, 'totCIBS/gIBS/vIBSTot')
    const vCbs = txt(ibscbsNfse, 'totCIBS/gCBS/vCBS')
    totalIbsCbs = vIbs || vCbs ? String(Number(vIbs || 0) + Number(vCbs || 0)) : ''
    const val = filhoDireto(ibscbsNfse, 'valores')
    bloco('Tributação IBS / CBS', [
      [
        { label: 'CST / cClassTrib', valor: `${ou(txt(ibscbsDps, 'CST'))} / ${ou(txt(ibscbsDps, 'cClassTrib'))}` },
        {
          label: 'Indicador de Operação / Código IBGE incidência / Município Incidência',
          valor: `${ou(txt(ibscbsDps, 'cIndOp'))} / ${ou(txt(ibscbsNfse, 'cLocalidadeIncid'))} / ${ou(txt(ibscbsNfse, 'xLocalidadeIncid'))}`,
          span: 2,
        },
      ],
      [
        { label: 'Exclusões e Reduções da Base de Cálculo', valor: moeda(txt(val, 'vCalcAjusteBCIBSCBS') || '0') },
        { label: 'Base de Cálculo Após Exclusões e Reduções', valor: moeda(txt(val, 'vBC')) },
        { label: 'Red. Alíquota IBS / Red. Alíquota CBS', valor: `${pct(txt(val, 'uf/pRedAliqUF'))} / ${pct(txt(val, 'fed/pRedAliqCBS'))}` },
        { label: 'Alíquota IBS UF / IBS Mun', valor: `${pct(txt(val, 'uf/pIBSUF'))} / ${pct(txt(val, 'mun/pIBSMun'))}` },
      ],
      [
        { label: 'Alíq. Efetiva Municipal - IBS', valor: pct(txt(val, 'mun/pAliqEfetMun')) },
        { label: 'Valor Apurado Municipal - IBS', valor: moeda(txt(ibscbsNfse, 'gIBSMunTot/vIBSMun')) },
        { label: 'Alíq. Efetiva Estadual - IBS', valor: pct(txt(val, 'uf/pAliqEfetUF')) },
        { label: 'Valor Apurado Estadual - IBS', valor: moeda(txt(ibscbsNfse, 'gIBSUFTot/vIBSUF')) },
      ],
      [
        { label: 'Valor Total Apurado - IBS', valor: moeda(vIbs) },
        { label: 'Alíquota CBS', valor: pct(txt(val, 'fed/pCBS')) },
        { label: 'Alíquota Efetiva - CBS', valor: pct(txt(val, 'fed/pAliqEfetCBS')) },
        { label: 'Valor Total Apurado - CBS', valor: moeda(vCbs) },
      ],
    ])
  }

  // ---------- Valor total ----------
  const vLiq = txt(valoresNfse, 'vLiq')
  bloco('Valor Total da NFS-e', [
    [
      { label: 'VALOR DA OPERAÇÃO / SERVIÇO', valor: moeda(txt(valoresDps, 'vServ')) },
      { label: 'Desconto Incondicionado', valor: moeda(txt(valoresDps, 'vDescIncond')) },
      { label: 'Desconto Condicionado', valor: moeda(txt(valoresDps, 'vDescCond')) },
    ],
    [
      { label: 'Total das Retenções (ISSQN/Federais)', valor: moeda(txt(valoresNfse, 'vTotalRet')) },
      { label: 'VALOR LÍQUIDO DA NFS-E', valor: moeda(vLiq) },
      { label: 'Total do IBS/CBS', valor: moeda(totalIbsCbs) },
      {
        label: 'VALOR LÍQUIDO DA NFS-E + IBS/CBS',
        valor: totalIbsCbs ? moeda(txt(ibscbsNfse, 'totCIBS/vTotNF') || Number(vLiq || 0) + Number(totalIbsCbs)) : moeda(vLiq),
        destaque: true,
      },
    ],
  ])

  // ---------- Informações complementares ----------
  const tt = (c: string) => txt(valoresDps, `totTrib/${c}`)
  const pSN = tt('pTotTribSN')
  const totais = pSN
    ? `Simples Nacional: ${pct(pSN)}`
    : tt('vTotTrib/vTotTribFed') || tt('vTotTrib/vTotTribEst') || tt('vTotTrib/vTotTribMun')
      ? `Federais: ${moeda(tt('vTotTrib/vTotTribFed'))}; Estaduais: ${moeda(tt('vTotTrib/vTotTribEst'))}; Municipais: ${moeda(tt('vTotTrib/vTotTribMun'))}`
      : tt('pTotTrib/pTotTribFed') || tt('pTotTrib/pTotTribEst') || tt('pTotTrib/pTotTribMun')
        ? `Federais: ${pct(tt('pTotTrib/pTotTribFed'))}; Estaduais: ${pct(tt('pTotTrib/pTotTribEst'))}; Municipais: ${pct(tt('pTotTrib/pTotTribMun'))}`
        : 'Federais: -; Estaduais: -; Municipais: -'
  const complementar = [
    `Totais Aproximados dos Tributos cfe. Lei nº 12.741/2012: ${totais}`,
    txt(dps, 'infoCompl/xInfComp'),
    txt(inf, 'xOutInf'),
  ].filter(Boolean)
  hline(y)
  linha([{ titulo: 'Informações Complementares' }])
  pdf.setFont('helvetica', 'normal').setFontSize(VAL)
  const linhasComp = pdf.splitTextToSize(complementar.join('\n'), W - 3) as string[]
  pdf.text(linhasComp, M + 1.5, y + 5)
  y += 5 + linhasComp.length * PASSO

  // ---------- Canhoto ----------
  const yC = Math.max(y + 2, yCanhoto)
  const hC = 10
  hline(yC)
  pdf.line(M + COL, yC, M + COL, yC + hC).line(M + 2 * COL, yC, M + 2 * COL, yC + hC)
  hline(yC + hC)
  pdf.setFont('helvetica', 'bold').setFontSize(LBL)
  pdf.text('DATA CIENTIFICAÇÃO:', M + 1.5, yC + 2.7)
  pdf.text('IDENTIFICAÇÃO E ASSINATURA', M + COL + 1.5, yC + 2.7)
  pdf.text('Nº NFS-e / CHAVE NFS-e', M + 2 * COL + 1.5, yC + 2.7)
  pdf.setFont('helvetica', 'normal').setFontSize(VAL).text(`${txt(inf, 'nNFSe')} / ${chave}`, M + 2 * COL + 1.5, yC + 6)

  // Moldura
  pdf.setDrawColor(0).setLineWidth(0.35).rect(M, M, W, yC + ALTURA_CANHOTO - M)

  // ---------- Marca d'água de cancelamento ----------
  if (opcoes.cancelada) {
    pdf.setTextColor(220, 0, 0).setFont('helvetica', 'bold').setFontSize(60)
    pdf.text('CANCELADA', 105, 170, { align: 'center', angle: 30 })
    pdf.setTextColor(0)
  }

  return Buffer.from(pdf.output('arraybuffer'))
}
