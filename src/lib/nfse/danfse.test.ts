import { describe, expect, it } from 'vitest'
import { gerarDanfse } from './danfse'
import { montarDps } from './dps'
import { dadosExemplo } from './fixtures'

const chave = '4'.repeat(50)
const nfse = (dps: string) =>
  `<NFSe xmlns="http://www.sped.fazenda.gov.br/nfse" versao="1.01"><infNFSe Id="NFS${chave}"><xLocEmi>Maringá</xLocEmi><nNFSe>1</nNFSe><dhProc>2026-12-13T12:00:00-03:00</dhProc><emit><CNPJ>63061943000144</CNPJ><xNome>Lince</xNome><enderNac><xLgr>Rua</xLgr><nro>1</nro><xBairro>B</xBairro><cMun>4115200</cMun><UF>PR</UF><CEP>87000000</CEP></enderNac></emit><valores><vLiq>89.90</vLiq></valores>${dps}</infNFSe></NFSe>`

describe('DANFSe', () => {
  it('gera PDF de uma página a partir do XML da NFS-e', async () => {
    const pdf = await gerarDanfse(nfse(montarDps(dadosExemplo()).xml))
    expect(pdf.subarray(0, 5).toString()).toBe('%PDF-')
    expect(pdf.length).toBeLessThan(100_000)
  })

  it('recusa XML sem infNFSe', async () => {
    await expect(gerarDanfse('<x/>')).rejects.toThrow(/infNFSe/)
  })
})

describe('NFS-e de exemplo (simulador)', () => {
  it('gera PDF fictício e legenda com o primeiro nome', async () => {
    const { nfseExemploXml } = await import('./exemplo')
    const { legendaNfse } = await import('./mensagem')
    const ex = nfseExemploXml(new Date('2026-12-13T15:00:00Z'))
    expect(ex.competencia).toBe('2026-12-01')
    const pdf = await gerarDanfse(ex.xml)
    expect(pdf.subarray(0, 5).toString()).toBe('%PDF-')
    expect(legendaNfse(ex.tomador, ex.numero, ex.competencia)).toMatch(/^Olá, Cliente![\s\S]*nº 999[\s\S]*rastreamento veicular[\s\S]*12\/2026/)
  })
})

describe('DANFSe v2.0 (layout do portal)', () => {
  it('formata código de tributação nacional e NBS como no portal', async () => {
    const { codigoTribNacional, codigoNbs } = await import('./danfse')
    expect(codigoTribNacional('010501')).toBe('01.05.01')
    expect(codigoNbs('111032200')).toBe('1.1103.22.00')
    expect(codigoNbs('')).toBe('')
  })

  it('gera nota cancelada com município do tomador e chave alfanumérica', async () => {
    const xml = nfse(montarDps(dadosExemplo()).xml).replace(`NFS${chave}`, `NFS${'4'.repeat(45)}DRF35`)
    const pdf = await gerarDanfse(xml, { cancelada: true, municipioTomador: 'Sarandi - PR' })
    expect(pdf.subarray(0, 5).toString()).toBe('%PDF-')
    expect(pdf.toString('latin1')).toMatch(/\/Count 1\b/) // página única
  })
})
