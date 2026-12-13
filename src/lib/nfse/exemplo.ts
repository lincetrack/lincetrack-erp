import { dataHoraBrasilia, descricaoServico, escaparXml, modeloDescricaoNota, montarDps, NAMESPACE_NFSE } from './dps'
import type { NfseServico } from '@/types'
import { dadosExemplo } from './fixtures'

/**
 * NFS-e FICTÍCIA para o simulador de WhatsApp: tomador e números inventados,
 * ambiente de homologação (o DANFSe sai com "SEM VALIDADE JURÍDICA").
 */
export function nfseExemploXml(
  agora = new Date(),
  servico?: Pick<NfseServico, 'nome' | 'ctrib_nac' | 'ctrib_mun' | 'nbs' | 'descricao_padrao' | 'aliquota_iss'> | null,
  modeloGeral = 'Rastreamento veicular - competência {competencia} - {qtd_veiculos} veículo(s) - Fatura nº {numero_fatura}'
): { xml: string; numero: string; competencia: string; tomador: string } {
  const competencia = agora.toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' }).slice(0, 8) + '01'
  const [ano, mes] = competencia.split('-')
  const tomador = 'Cliente Teste da Silva'
  const { xml: dps } = montarDps(
    dadosExemplo({
      dhEmi: new Date(agora.getTime() - 60_000),
      dataCompetencia: competencia,
      tomador: {
        documento: '529.982.247-25',
        nome: tomador,
        endereco: { cep: '87013000', codigoIbge: '4115200', logradouro: 'Av. Brasil', numero: '100', bairro: 'Centro' },
        telefone: null,
        email: null,
      },
      servico: {
        municipioPrestacao: '4115200',
        codigoTributacaoNacional: servico?.ctrib_nac || '110501',
        codigoTributacaoMunicipal: servico?.ctrib_mun || null,
        descricao:
          descricaoServico(modeloDescricaoNota(servico?.descricao_padrao, modeloGeral), {
            competencia: `${mes}/${ano}`,
            qtd_veiculos: 1,
            numero_fatura: 9999,
            cliente: tomador,
          }) + ' (EXEMPLO)',
        nbs: servico ? servico.nbs : '118023000',
      },
      valores: {
        valorServico: 0.01,
        issRetido: false,
        aliquotaIss: servico?.aliquota_iss != null ? Number(servico.aliquota_iss) : 2,
        percentualSimplesNacional: 6,
      },
    })
  )
  const numero = '999'
  const chave = ('41152002' + '63061943000144' + '0'.repeat(50)).slice(0, 50)
  const dhProc = dataHoraBrasilia(agora)
  const xml =
    `<NFSe xmlns="${NAMESPACE_NFSE}" versao="1.02"><infNFSe Id="NFS${chave}">` +
    `<xLocEmi>Maringá</xLocEmi><xLocPrestacao>Maringá</xLocPrestacao><nNFSe>${numero}</nNFSe>` +
    `<cLocIncid>4115200</cLocIncid><xLocIncid>Maringá</xLocIncid>` +
    // na nota real esse nome vem da SEFIN (lista nacional); no exemplo usamos o nome do serviço cadastrado
    `<xTribNac>${escaparXml(servico?.nome || 'Serviços relacionados ao monitoramento e rastreamento a distância de veículos')}</xTribNac>` +
    `<verAplic>SIMULADOR</verAplic><ambGer>2</ambGer><tpEmis>1</tpEmis><cStat>100</cStat><dhProc>${dhProc}</dhProc>` +
    `<emit><CNPJ>63061943000144</CNPJ><xNome>LINCE TRACK (EXEMPLO)</xNome><enderNac><xLgr>Endereço de exemplo</xLgr><nro>0</nro><xBairro>Centro</xBairro><cMun>4115200</cMun><UF>PR</UF><CEP>87000000</CEP></enderNac></emit>` +
    `<valores><vBC>0.01</vBC><pAliqAplic>2.00</pAliqAplic><vISSQN>0.00</vISSQN><vTotalRet>0.00</vTotalRet><vLiq>0.01</vLiq></valores>` +
    dps +
    `</infNFSe></NFSe>`
  return { xml, numero, competencia, tomador }
}
