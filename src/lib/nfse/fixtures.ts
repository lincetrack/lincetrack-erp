import type { DadosDps } from './dps'

/** Dados de exemplo para testes (não usar em produção). */
export function dadosExemplo(over: Partial<DadosDps> = {}): DadosDps {
  return {
    ambiente: 'producao_restrita',
    dhEmi: new Date('2026-12-13T15:30:00Z'),
    serie: '900',
    numero: 1,
    dataCompetencia: '2026-12-10',
    municipioEmissor: '4115200',
    prestador: { cnpj: '63061943000144', opSimpNac: 3, regApTribSN: 1, regEspTrib: 0 },
    tomador: {
      documento: '529.982.247-25',
      nome: 'João & Maria <Teste>',
      endereco: { cep: '87013000', codigoIbge: '4115200', logradouro: 'Av. Brasil', numero: '100', bairro: 'Centro' },
      telefone: '(44) 99999-0000',
      email: 'joao@example.com',
    },
    servico: {
      municipioPrestacao: '4115200',
      codigoTributacaoNacional: '110501',
      descricao: 'Monitoramento veicular - 12/2026',
      nbs: '1.1802.30.00',
    },
    valores: { valorServico: 89.9, issRetido: false, aliquotaIss: 2, percentualSimplesNacional: 6 },
    ...over,
  }
}
