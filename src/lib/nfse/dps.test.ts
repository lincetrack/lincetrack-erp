import forge from 'node-forge'
import { describe, expect, it } from 'vitest'
import { dataHoraBrasilia, descricaoServico, montarDps, montarIdDps } from './dps'
import { assinarXml, verificarAssinatura } from './assinatura'
import { montarPedidoCancelamento } from './evento'
import { lerPfx } from './certificado'
import { dadosExemplo } from './fixtures'
import { dataCompetencia, enderecoDoCliente, validarFatura, validarTomador } from './validacao'
import { compactarXml, dadosDoXmlNfse, descompactarXml, extrairErros } from './sefinClient'


function gerarCertificado() {
  const keys = forge.pki.rsa.generateKeyPair(1024)
  const cert = forge.pki.createCertificate()
  cert.publicKey = keys.publicKey
  cert.serialNumber = '01'
  cert.validity.notBefore = new Date(Date.now() - 86_400_000)
  cert.validity.notAfter = new Date(Date.now() + 365 * 86_400_000)
  const attrs = [{ shortName: 'CN', value: 'LINCE TRACK:63061943000144' }]
  cert.setSubject(attrs)
  cert.setIssuer(attrs)
  cert.sign(keys.privateKey, forge.md.sha256.create())
  const p12 = forge.pkcs12.toPkcs12Asn1(keys.privateKey, [cert], 's', { algorithm: '3des' })
  return lerPfx(Buffer.from(forge.asn1.toDer(p12).getBytes(), 'binary'), 's')
}

describe('DPS', () => {
  it('monta o Id de 45 posições (CNPJ e CPF)', () => {
    expect(montarIdDps('4115200', '63061943000144', '900', 1)).toBe('DPS411520026306194300014400900000000000000001')
    expect(montarIdDps('4115200', '52998224725', '1', 42)).toBe('DPS411520010005299822472500001000000000000042')
  })

  it('formata data/hora no fuso de Brasília', () => {
    expect(dataHoraBrasilia(new Date('2026-12-13T15:30:05Z'))).toBe('2026-12-13T12:30:05-03:00')
  })

  it('gera XML na ordem do leiaute, com escape e campos do Simples', () => {
    const { id, xml } = montarDps(dadosExemplo())
    expect(xml).toMatch(/^<DPS xmlns="http:\/\/www\.sped\.fazenda\.gov\.br\/nfse" versao="1\.02"><infDPS Id="DPS\d{42}">/)
    expect(xml).toContain(`Id="${id}"`)
    const ordem = ['tpAmb', 'dhEmi', 'verAplic', 'serie', 'nDPS', 'dCompet', 'tpEmit', 'cLocEmi', 'prest', 'toma', 'serv', 'valores']
    const pos = ordem.map(t => xml.indexOf(`<${t}>`))
    expect(pos).toEqual([...pos].sort((a, b) => a - b))
    expect(xml).toContain('<tpAmb>2</tpAmb>')
    expect(xml).toContain('<CPF>52998224725</CPF>')
    expect(xml).toContain('<xNome>João &amp; Maria &lt;Teste&gt;</xNome>')
    expect(xml).toContain('<cNBS>118023000</cNBS>')
    expect(xml).toContain('<vServ>89.90</vServ>')
    expect(xml).not.toContain('<pAliq>') // E0625: SN ME/EPP sem retenção não informa alíquota
    expect(xml).toContain('<pTotTribSN>6.00</pTotTribSN>')
    expect(xml).toContain('<regApTribSN>1</regApTribSN>')
    expect(xml).not.toMatch(/<prest>(?:(?!<\/prest>).)*<xNome>/) // prestador emitente não informa nome
  })

  it('omite opcionais quando não configurados', () => {
    const { xml } = montarDps(
      dadosExemplo({
        tomador: { documento: '11222333000181', nome: 'Empresa' },
        servico: { municipioPrestacao: '4115200', codigoTributacaoNacional: '110501', descricao: 'x', nbs: null },
        valores: { valorServico: 100, issRetido: false },
      })
    )
    expect(xml).toContain('<CNPJ>11222333000181</CNPJ><xNome>Empresa</xNome></toma>')
    expect(xml).not.toContain('<cNBS>')
    expect(xml).not.toContain('<pAliq>')
    expect(xml).toContain('<indTotTrib>0</indTotTrib>')
  })

  it('preenche o modelo de descrição', () => {
    expect(
      descricaoServico('Rastreamento {competencia} - {qtd_veiculos} veic - Fat {numero_fatura} - {cliente}', {
        competencia: '11/2026',
        qtd_veiculos: 2,
        numero_fatura: 123,
        cliente: 'Ana',
      })
    ).toBe('Rastreamento 11/2026 - 2 veic - Fat 123 - Ana')
  })
})

describe('assinatura', () => {
  const cert = gerarCertificado()

  it('assina a DPS e a assinatura confere', () => {
    const { xml } = montarDps(dadosExemplo())
    const assinado = assinarXml(xml, 'infDPS', cert)
    expect(assinado.startsWith('<?xml version="1.0" encoding="UTF-8"?><DPS ')).toBe(true)
    expect(assinado).toMatch(/<\/infDPS><Signature xmlns="http:\/\/www\.w3\.org\/2000\/09\/xmldsig#">/)
    expect(assinado).toMatch(/<Reference URI="#DPS\d{42}">/)
    expect(assinado).toContain('<X509Certificate>')
    expect(verificarAssinatura(assinado, cert.certPem)).toBe(true)
    expect(verificarAssinatura(assinado.replace('<vServ>89.90', '<vServ>1.00'), cert.certPem)).toBe(false)
  })

  it('assina o pedido de cancelamento', () => {
    const chave = '4'.repeat(50)
    const { id, xml } = montarPedidoCancelamento({
      ambiente: 'producao_restrita',
      dhEvento: new Date(),
      cnpjAutor: '63061943000144',
      chaveAcesso: chave,
      codigoMotivo: 1,
      justificativa: 'Erro no valor informado na nota',
    })
    expect(id).toBe(`PRE${chave}101101`)
    expect(id).toHaveLength(59)
    const assinado = assinarXml(xml, 'infPedReg', cert)
    expect(verificarAssinatura(assinado, cert.certPem)).toBe(true)
  })

  it('recusa justificativa curta', () => {
    expect(() =>
      montarPedidoCancelamento({
        ambiente: 'producao',
        dhEvento: new Date(),
        cnpjAutor: '63061943000144',
        chaveAcesso: '1'.repeat(50),
        codigoMotivo: 9,
        justificativa: 'curta',
      })
    ).toThrow(/15 e 255/)
  })
})

describe('validação e utilitários', () => {
  it('valida tomador e endereço', () => {
    const base = { nome: 'Ana', cnpj: '52998224725', cep: '87013-000', codigo_ibge: '4115200', endereco: 'Rua A', numero: '', complemento: null, bairro: 'Centro' }
    expect(validarTomador(base)).toEqual({ bloqueios: [], avisos: [] })
    expect(enderecoDoCliente(base)?.numero).toBe('S/N')
    expect(validarTomador({ ...base, codigo_ibge: null }).avisos).toHaveLength(1)
    expect(validarTomador({ ...base, cnpj: '123' }).bloqueios).toHaveLength(1)
  })

  it('valida fatura paga', () => {
    expect(validarFatura({ status: 'pago', valor: 10, data_pagamento: '2026-12-01' }).bloqueios).toEqual([])
    expect(validarFatura({ status: 'pendente', valor: 10, data_pagamento: null }).bloqueios).toHaveLength(2)
  })

  it('competência nunca no futuro', () => {
    const f = { data_vencimento: '2026-12-20', data_pagamento: '2026-12-05' }
    expect(dataCompetencia(f, 'vencimento', '2026-12-13')).toBe('2026-12-13')
    expect(dataCompetencia(f, 'pagamento', '2026-12-13')).toBe('2026-12-05')
    expect(dataCompetencia({ ...f, data_vencimento: '2026-11-10' }, 'vencimento', '2026-12-13')).toBe('2026-11-10')
  })

  it('gzip/base64 ida e volta', () => {
    const xml = '<a>ção</a>'
    expect(descompactarXml(compactarXml(xml))).toBe(xml)
  })

  it('normaliza erros da SEFIN', () => {
    expect(extrairErros({ erros: [{ Codigo: 'E0001', Descricao: 'Falhou', Complemento: 'x' }] })).toEqual([
      { codigo: 'E0001', descricao: 'Falhou', complemento: 'x' },
    ])
    expect(extrairErros({ message: 'Forbidden' })[0].descricao).toBe('Forbidden')
  })

  it('lê dados do XML da NFS-e', () => {
    const chave = '1'.repeat(50)
    const xml = `<NFSe xmlns="x"><infNFSe Id="NFS${chave}"><nNFSe>17</nNFSe><dhProc>2026-12-13T10:00:00-03:00</dhProc></infNFSe></NFSe>`
    expect(dadosDoXmlNfse(xml)).toEqual({ chaveAcesso: chave, numeroNfse: '17', dataProcessamento: '2026-12-13T10:00:00-03:00' })
  })
})

// Gera amostras para validação externa contra o XSD (scripts/validar-xsd.py)
if (process.env.NFSE_GERAR_AMOSTRAS) {
  const cert = gerarCertificado()
  const fs = require('fs') as typeof import('fs')
  const dir = process.env.NFSE_GERAR_AMOSTRAS
  fs.writeFileSync(`${dir}/dps.xml`, assinarXml(montarDps(dadosExemplo()).xml, 'infDPS', cert))
  fs.writeFileSync(
    `${dir}/dps-minima.xml`,
    assinarXml(
      montarDps(
        dadosExemplo({
          tomador: { documento: '11222333000181', nome: 'Empresa' },
          valores: { valorServico: 100, issRetido: false },
        })
      ).xml,
      'infDPS',
      cert
    )
  )
  const ev = montarPedidoCancelamento({
    ambiente: 'producao_restrita',
    dhEvento: new Date(),
    cnpjAutor: '63061943000144',
    chaveAcesso: '4'.repeat(50),
    codigoMotivo: 1,
    justificativa: 'Erro no valor informado na nota',
  })
  fs.writeFileSync(`${dir}/cancelamento.xml`, assinarXml(ev.xml, 'infPedReg', cert))

  // Leiaute 1.01 (produção): validar com `python scripts/validar-xsd.py <dir>/v1.01 v1.01`
  fs.mkdirSync(`${dir}/v1.01`, { recursive: true })
  fs.writeFileSync(`${dir}/v1.01/dps.xml`, assinarXml(montarDps(dadosExemplo({ ambiente: 'producao' })).xml, 'infDPS', cert))
  const ev101 = montarPedidoCancelamento({
    ambiente: 'producao',
    dhEvento: new Date(),
    cnpjAutor: '63061943000144',
    chaveAcesso: '4'.repeat(50),
    codigoMotivo: 1,
    justificativa: 'Erro no valor informado na nota',
  })
  fs.writeFileSync(`${dir}/v1.01/cancelamento.xml`, assinarXml(ev101.xml, 'infPedReg', cert))
}

describe('leiaute por ambiente', () => {
  it('produção usa 1.01 (sem finNFSe/indDest, cNBS depois de xDescServ); restrita usa 1.02', async () => {
    const { erroDeVersao, versaoLeiaute } = await import('./dps')
    expect(versaoLeiaute('producao')).toBe('1.01')
    expect(versaoLeiaute('producao_restrita')).toBe('1.02')
    const p = montarDps(dadosExemplo({ ambiente: 'producao' })).xml
    expect(p).toContain('versao="1.01"')
    expect(p).not.toContain('<finNFSe>')
    expect(p).not.toContain('<indDest>')
    expect(p.indexOf('<cNBS>')).toBeGreaterThan(p.indexOf('</xDescServ>'))
    const r = montarDps(dadosExemplo({ ambiente: 'producao_restrita' })).xml
    expect(r).toContain('versao="1.02"')
    expect(r).toContain('<finNFSe>0</finNFSe>')
    expect(r.indexOf('<cNBS>')).toBeLessThan(r.indexOf('<xDescServ>'))
    expect(montarDps(dadosExemplo({ ambiente: 'producao', versao: '1.02' })).xml).toContain('versao="1.02"')
    const complemento = "The 'versao' attribute is invalid - The value '1.02' is invalid according to its datatype 'TVerNFSe'"
    expect(erroDeVersao([{ codigo: 'E1235', descricao: 'Falha no esquema XML do DF-e.', complemento }])).toBe(true)
    expect(erroDeVersao([{ codigo: 'E1235', descricao: 'Falha no esquema XML do DF-e.', complemento: 'cMun inválido' }])).toBe(false)
  })
})

describe('modeloDescricaoNota', () => {
  it('usa a descrição do serviço com prioridade e acrescenta competência/fatura quando não tem variáveis', async () => {
    const { modeloDescricaoNota, descricaoServico } = await import('./dps')
    const geral = 'Geral {competencia}'
    expect(modeloDescricaoNota(null, geral)).toBe(geral)
    expect(modeloDescricaoNota('   ', geral)).toBe(geral)
    const m = modeloDescricaoNota('LICENCIAMENTO DO USO SOFTWARE LINCETRACK PARA RASTREAMENTO VEICULAR.', geral)
    expect(descricaoServico(m, { competencia: '12/2026', qtd_veiculos: 1, numero_fatura: 411, cliente: 'X' }))
      .toBe('LICENCIAMENTO DO USO SOFTWARE LINCETRACK PARA RASTREAMENTO VEICULAR - competência 12/2026 - Fatura nº 411')
    expect(modeloDescricaoNota('Serviço {competencia}', geral)).toBe('Serviço {competencia}')
  })
})

describe('informarAliquota (E0625)', () => {
  it('omite pAliq para ME/EPP do SN sem retenção; informa com retenção ou fora do SN', async () => {
    const { informarAliquota } = await import('./dps')
    expect(informarAliquota({ opSimpNac: 3, regApTribSN: 1 }, { aliquotaIss: 2, issRetido: false })).toBe(false)
    expect(informarAliquota({ opSimpNac: 3, regApTribSN: 1 }, { aliquotaIss: 2, issRetido: true })).toBe(true)
    expect(informarAliquota({ opSimpNac: 3, regApTribSN: 2 }, { aliquotaIss: 2, issRetido: false })).toBe(true)
    expect(informarAliquota({ opSimpNac: 1 }, { aliquotaIss: 2, issRetido: false })).toBe(true)
    expect(informarAliquota({ opSimpNac: 1 }, { aliquotaIss: null, issRetido: false })).toBe(false)
  })
})

describe('leiauteConfigurado', () => {
  it('respeita a escolha das configurações e usa o padrão do ambiente em auto/ausente', async () => {
    const { leiauteConfigurado } = await import('./dps')
    expect(leiauteConfigurado('producao', {})).toBe('1.01')
    expect(leiauteConfigurado('producao', { leiaute_producao: 'auto' })).toBe('1.01')
    expect(leiauteConfigurado('producao', { leiaute_producao: '1.02' })).toBe('1.02')
    expect(leiauteConfigurado('producao_restrita', { leiaute_producao: '1.01' })).toBe('1.02')
    expect(leiauteConfigurado('producao_restrita', { leiaute_restrita: '1.01' })).toBe('1.01')
  })
})
