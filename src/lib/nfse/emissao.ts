import type { Cliente, Fatura, Nfse, NfseErro } from '@/types'
import { dbFiscal } from './db'
import { carregarCertificado, carregarConfigFiscal, pendenciasBloqueantes } from './config'
import {
  VersaoLeiaute,
  dataHoraBrasilia,
  descricaoServico,
  erroDeVersao,
  modeloDescricaoNota,
  montarDps,
  montarIdDps,
  outraVersao,
  leiauteConfigurado,
} from './dps'
import { assinarXml } from './assinatura'
import { CodigoMotivoCancelamento, MOTIVOS_CANCELAMENTO, montarPedidoCancelamento } from './evento'
import {
  ErroSefin,
  SefinErroRede,
  consultarDps,
  consultarNfse,
  dadosDoXmlNfse,
  enviarDps,
  registrarEvento,
} from './sefinClient'
import { dataCompetencia, enderecoDoCliente, mesAno, validarFatura, validarTomador } from './validacao'

/**
 * Orquestração da emissão de NFS-e. Regras de ouro:
 * 1. Uma fatura nunca tem duas notas ativas (índice único uq_nfse_fatura_ativa).
 * 2. Nota em 'processando' (timeout/5xx) NUNCA é reemitida sem reconciliar antes.
 * 3. Nota 'rejeitada' reaproveita o mesmo número de DPS (a SEFIN não a aceitou).
 */

export class ErroEmissao extends Error {
  constructor(
    mensagem: string,
    public readonly status: number,
    public readonly detalhes: string[] = [],
    public readonly nota?: Partial<Nfse>
  ) {
    super(mensagem)
  }
}

export type ResultadoEmissao =
  | { situacao: 'emitida'; nota: Nfse; alertas: ErroSefin[] }
  | { situacao: 'rejeitada'; nota: Nfse; erros: ErroSefin[] }
  | { situacao: 'processando'; nota: Nfse; mensagem: string }

const COLUNAS_LEVES =
  'id, fatura_id, cliente_id, ambiente, serie, numero_dps, id_dps, chave_acesso, numero_nfse, situacao, competencia, data_emissao, valor_servico, aliquota_iss, valor_iss, tomador_documento, tomador_nome, descricao, erros, pdf_path, motivo_cancelamento, cancelado_em, created_at, updated_at'

const hojeBrasilia = () => dataHoraBrasilia(new Date()).slice(0, 10)
const arred2 = (v: number) => Math.round(v * 100) / 100
const paraErrosDb = (e: ErroSefin[]): NfseErro[] => e.map(x => ({ ...x }))
const ehUnicidade = (err: any) => err?.code === '23505'

async function buscarNota(id: string): Promise<Nfse> {
  const { data, error } = await dbFiscal().from('nfses').select(COLUNAS_LEVES).eq('id', id).single()
  if (error || !data) throw new ErroEmissao('NFS-e não encontrada.', 404)
  return data as unknown as Nfse
}

async function atualizarNota(id: string, campos: Record<string, unknown>): Promise<Nfse> {
  const { data, error } = await dbFiscal().from('nfses').update(campos).eq('id', id).select(COLUNAS_LEVES).single()
  if (error || !data) throw new Error(`Falha ao gravar a NFS-e: ${error?.message}`)
  return data as unknown as Nfse
}

// ---------------------------------------------------------------------------
// Pré-validação (prévia do lote)
// ---------------------------------------------------------------------------

export interface PreviaEmissao {
  faturaId: string
  ok: boolean
  bloqueios: string[]
  avisos: string[]
  notaAtiva?: Pick<Nfse, 'id' | 'situacao' | 'numero_nfse'> | null
  tomador?: { nome: string; documento: string }
  valor?: number
}

export async function preverEmissao(faturaIds: string[]): Promise<{ configBloqueios: string[]; itens: PreviaEmissao[] }> {
  const cfg = await carregarConfigFiscal()
  const configBloqueios = pendenciasBloqueantes(cfg).map(p => p.mensagem)
  const db = dbFiscal()

  const { data: faturas } = await db.from('faturas').select('*').in('id', faturaIds)
  const clienteIds = Array.from(new Set((faturas || []).map((f: Fatura) => f.cliente_id)))
  const { data: clientes } = clienteIds.length
    ? await db.from('clientes').select('*').in('id', clienteIds)
    : { data: [] as Cliente[] }
  const { data: ativas } = await db
    .from('nfses')
    .select('id, fatura_id, situacao, numero_nfse')
    .in('fatura_id', faturaIds)
    .eq('ambiente', cfg.config.ambiente)
    .in('situacao', ['processando', 'emitida'])

  const itens = faturaIds.map(fid => {
    const f = (faturas || []).find((x: Fatura) => x.id === fid) as Fatura | undefined
    if (!f) return { faturaId: fid, ok: false, bloqueios: ['Fatura não encontrada.'], avisos: [] }
    const c = (clientes || []).find((x: Cliente) => x.id === f.cliente_id) as Cliente | undefined
    const vf = validarFatura(f)
    const vt = c ? validarTomador(c) : { bloqueios: ['Cliente da fatura não encontrado.'], avisos: [] }
    const ativa = (ativas || []).find((n: any) => n.fatura_id === fid) || null
    const bloqueios = [...vf.bloqueios, ...vt.bloqueios]
    if (ativa) bloqueios.push(ativa.situacao === 'emitida' ? 'Fatura já possui NFS-e emitida.' : 'Há uma NFS-e em processamento para esta fatura.')
    return {
      faturaId: fid,
      ok: bloqueios.length === 0 && configBloqueios.length === 0,
      bloqueios,
      avisos: vt.avisos,
      notaAtiva: ativa,
      tomador: c ? { nome: c.nome, documento: c.cnpj } : undefined,
      valor: Number(f.valor),
    }
  })

  return { configBloqueios, itens }
}

// ---------------------------------------------------------------------------
// Emissão
// ---------------------------------------------------------------------------

export async function emitirNfse(faturaId: string, userId: string): Promise<ResultadoEmissao> {
  const cfg = await carregarConfigFiscal()
  const pend = pendenciasBloqueantes(cfg)
  if (pend.length) throw new ErroEmissao('Configuração fiscal incompleta.', 422, pend.map(p => p.mensagem))
  const { config, servico } = cfg
  if (!servico) throw new ErroEmissao('Serviço padrão não configurado.', 422)

  const db = dbFiscal()
  const { data: fatura } = await db.from('faturas').select('*').eq('id', faturaId).single()
  if (!fatura) throw new ErroEmissao('Fatura não encontrada.', 404)
  const { data: cliente } = await db.from('clientes').select('*').eq('id', fatura.cliente_id).single()
  if (!cliente) throw new ErroEmissao('Cliente da fatura não encontrado.', 404)

  const bloqueios = [...validarFatura(fatura).bloqueios, ...validarTomador(cliente).bloqueios]
  if (bloqueios.length) throw new ErroEmissao('A fatura não pode gerar NFS-e.', 422, bloqueios)

  const ambiente = config.ambiente
  const { data: ativa } = await db
    .from('nfses')
    .select(COLUNAS_LEVES)
    .eq('fatura_id', faturaId)
    .eq('ambiente', ambiente)
    .in('situacao', ['processando', 'emitida'])
    .maybeSingle()
  if (ativa) {
    throw new ErroEmissao(
      (ativa as any).situacao === 'emitida'
        ? 'Esta fatura já possui NFS-e emitida.'
        : 'Já existe uma NFS-e em processamento para esta fatura. Use "Verificar" antes de tentar de novo.',
      409,
      [],
      ativa as any
    )
  }

  // Certificado antes de reservar número: falha cedo sem consumir numeração
  const cert = await carregarCertificado()

  const hoje = hojeBrasilia()
  const competencia = dataCompetencia(fatura, config.competencia_base, hoje)
  const descricao = descricaoServico(modeloDescricaoNota(servico.descricao_padrao, config.modelo_descricao), {
    competencia: mesAno(competencia),
    qtd_veiculos: fatura.quantidade_veiculos ?? '',
    numero_fatura: fatura.numero_fatura ?? '',
    cliente: cliente.nome,
  })
  const valor = arred2(Number(fatura.valor))
  const aliquota = servico.aliquota_iss != null ? Number(servico.aliquota_iss) : null
  const snapshot = {
    cliente_id: cliente.id,
    servico_id: servico.id,
    competencia,
    valor_servico: valor,
    aliquota_iss: aliquota,
    valor_iss: aliquota != null ? arred2((valor * aliquota) / 100) : null,
    tomador_documento: String(cliente.cnpj).replace(/\D/g, ''),
    tomador_nome: cliente.nome,
    descricao,
    erros: null,
    emitido_por: userId,
  }

  // Reaproveita o número de uma tentativa rejeitada desta fatura, se houver
  const { data: rejeitada } = await db
    .from('nfses')
    .select('id, serie, numero_dps, id_dps')
    .eq('fatura_id', faturaId)
    .eq('ambiente', ambiente)
    .eq('situacao', 'rejeitada')
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle()

  let nota: Nfse
  if (rejeitada) {
    const { data, error } = await db
      .from('nfses')
      .update({ ...snapshot, situacao: 'processando' })
      .eq('id', rejeitada.id)
      .eq('situacao', 'rejeitada')
      .select(COLUNAS_LEVES)
      .single()
    if (ehUnicidade(error)) throw new ErroEmissao('Já existe uma NFS-e ativa para esta fatura.', 409)
    if (error || !data) throw new ErroEmissao('Outra emissão desta fatura está em andamento.', 409)
    nota = data as unknown as Nfse
  } else {
    // Cada ambiente tem o seu contador (homologação x produção)
    let { data: reserva, error: rErr } = await db.rpc('nfse_reservar_numero_ambiente', { p_ambiente: ambiente })
    if (rErr && funcaoInexistente(rErr)) {
      if (ambiente === 'producao') {
        throw new ErroEmissao(
          'Numeração de produção não configurada: rode a migration supabase-migration-nfse-numeracao-ambiente.sql no Supabase.',
          500
        )
      }
      ;({ data: reserva, error: rErr } = await db.rpc('nfse_reservar_numero')) // contador antigo (homologação)
    }
    const r = Array.isArray(reserva) ? reserva[0] : reserva
    if (rErr || !r) throw new Error(`Falha ao reservar número da DPS: ${rErr?.message}`)
    const serie = String(r.serie)
    const numero = Number(r.numero)
    const { data, error } = await db
      .from('nfses')
      .insert({
        ...snapshot,
        fatura_id: faturaId,
        ambiente,
        serie,
        numero_dps: numero,
        id_dps: montarIdDps(config.prestador_codigo_ibge, config.prestador_cnpj!, serie, numero),
        situacao: 'processando',
      })
      .select(COLUNAS_LEVES)
      .single()
    if (ehUnicidade(error)) {
      // Unicidade do número/Id da DPS (não da fatura): mensagem própria, o número já foi consumido
      if (/id_dps|numero_dps|serie/i.test(`${error?.message} ${(error as any)?.details}`)) {
        throw new ErroEmissao(
          `O número de DPS ${serie}/${numero} já está em uso (${error?.message}). Nada foi enviado à SEFIN. ` +
            'Se acabou de entrar em produção, rode a migration supabase-migration-nfse-id-dps-ambiente.sql.',
          409
        )
      }
      throw new ErroEmissao('Já existe uma NFS-e ativa para esta fatura.', 409)
    }
    if (error || !data) throw new Error(`Falha ao registrar a NFS-e: ${error?.message}`)
    nota = data as unknown as Nfse
  }

  // Monta, assina e envia
  const percentuais =
    config.trib_aprox_federal != null && config.trib_aprox_estadual != null && config.trib_aprox_municipal != null
      ? {
          federal: Number(config.trib_aprox_federal),
          estadual: Number(config.trib_aprox_estadual),
          municipal: Number(config.trib_aprox_municipal),
        }
      : null

  /** Monta e assina; semEndereco = tomador sem o bloco de endereço (opcional p/ CPF). */
  const montagem: { semEndereco: boolean; versao: VersaoLeiaute } = { semEndereco: false, versao: leiauteConfigurado(ambiente, config) }
  const montarAssinada = () => {
    const semEndereco = montagem.semEndereco
    const { xml } = montarDps({
      ambiente,
      versao: montagem.versao,
      dhEmi: new Date(Date.now() - 60_000), // margem p/ diferença de relógio com a SEFIN
      serie: nota.serie,
      numero: Number(nota.numero_dps),
      dataCompetencia: competencia,
      municipioEmissor: config.prestador_codigo_ibge,
      prestador: {
        cnpj: config.prestador_cnpj!,
        inscricaoMunicipal: config.prestador_im,
        telefone: config.prestador_telefone,
        email: config.prestador_email,
        opSimpNac: config.op_simples_nacional,
        regApTribSN: config.reg_apuracao_sn,
        regEspTrib: config.reg_especial_trib,
      },
      tomador: {
        documento: cliente.cnpj,
        nome: cliente.nome,
        endereco: semEndereco ? null : enderecoDoCliente(cliente),
        telefone: cliente.telefone,
        email: cliente.email,
      },
      servico: {
        municipioPrestacao: config.prestador_codigo_ibge,
        codigoTributacaoNacional: servico.ctrib_nac,
        codigoTributacaoMunicipal: servico.ctrib_mun,
        descricao,
        nbs: servico.nbs,
      },
      valores: {
        valorServico: valor,
        issRetido: servico.iss_retido,
        aliquotaIss: aliquota,
        percentualSimplesNacional:
          config.aliquota_simples_nacional != null ? Number(config.aliquota_simples_nacional) : null,
        percentuaisAproximados: percentuais,
      },
    })
    return assinarXml(xml, 'infDPS', cert)
  }

  let xmlAssinado: string
  try {
    xmlAssinado = montarAssinada()
  } catch (e: any) {
    // Falha local (dados/assinatura): nada foi enviado, libera a fatura
    await atualizarNota(nota.id, {
      situacao: 'rejeitada',
      erros: [{ codigo: 'LOCAL', descricao: `Erro ao montar/assinar a DPS: ${e?.message}` }],
    })
    throw new ErroEmissao(`Erro ao montar/assinar a DPS: ${e?.message}`, 500)
  }

  await atualizarNota(nota.id, { xml_dps: xmlAssinado })

  let envio: Awaited<ReturnType<typeof enviarDps>>
  const avisos: { codigo: string; descricao: string }[] = []
  try {
    envio = await enviarDps(ambiente, cert, xmlAssinado)

    // Correções automáticas (a DPS recusada não foi registrada, então o mesmo número é reenviado):
    // - E1235 de versão: o ambiente usa o outro leiaute (produção 1.01 x restrita 1.02);
    // - E0245 (CPF): cidade do endereço difere da do CPF na Receita; o endereço é opcional p/ PF.
    const cpf = String(cliente.cnpj || '').replace(/\D/g, '').length === 11
    let trocouVersao = false
    for (let i = 0; i < 3 && !envio.ok && envio.status >= 400 && envio.status < 500; i++) {
      if (!trocouVersao && erroDeVersao(envio.erros)) {
        console.warn(`[nfse] leiaute ${montagem.versao} recusado em ${ambiente}; reenviando em ${outraVersao(montagem.versao)}`)
        montagem.versao = outraVersao(montagem.versao)
        trocouVersao = true
      } else if (cpf && !montagem.semEndereco && envio.erros.some(e => String(e.codigo).trim() === 'E0245')) {
        montagem.semEndereco = true
        avisos.push({
          codigo: 'E0245',
          descricao:
            'Endereço do tomador omitido: a cidade do cadastro não confere com a registrada no CPF na Receita Federal.',
        })
      } else break
      xmlAssinado = montarAssinada()
      await atualizarNota(nota.id, { xml_dps: xmlAssinado })
      envio = await enviarDps(ambiente, cert, xmlAssinado)
    }
  } catch (e: any) {
    const mensagem =
      e instanceof SefinErroRede
        ? `${e.message} A nota ficou "em processamento": use "Verificar" para confirmar na SEFIN.`
        : `Erro inesperado no envio: ${e?.message}`
    return { situacao: 'processando', nota: await buscarNota(nota.id), mensagem }
  }

  if (envio.ok && envio.retorno.xmlNfse) {
    const dados = dadosDoXmlNfse(envio.retorno.xmlNfse)
    const emitida = await atualizarNota(nota.id, {
      situacao: 'emitida',
      chave_acesso: envio.retorno.chaveAcesso || dados.chaveAcesso || null,
      numero_nfse: dados.numeroNfse || null,
      xml_nfse: envio.retorno.xmlNfse,
      data_emissao: dados.dataProcessamento || new Date().toISOString(),
      erros: envio.retorno.alertas.length || avisos.length ? paraErrosDb([...avisos, ...envio.retorno.alertas]) : null,
    })
    return { situacao: 'emitida', nota: emitida, alertas: [...avisos, ...envio.retorno.alertas] }
  }

  if (envio.ok || envio.status >= 500 || envio.status === 0) {
    return {
      situacao: 'processando',
      nota: await buscarNota(nota.id),
      mensagem: `A SEFIN respondeu HTTP ${envio.status} sem a NFS-e. Use "Verificar" para confirmar.`,
    }
  }

  // DPS já processada antes (ex.: reenvio após timeout): reconcilia em vez de rejeitar
  // Só pelo código: o texto livre gerava falso positivo (ex.: E0625 contém "seja" e casava com "já")
  const duplicada = envio.erros.some(e => /^E0014$/i.test(String(e.codigo || '').trim()))
  if (duplicada) return reconciliarNfse(nota.id)

  const rejeitadaFinal = await atualizarNota(nota.id, { situacao: 'rejeitada', erros: paraErrosDb(envio.erros) })
  return { situacao: 'rejeitada', nota: rejeitadaFinal, erros: envio.erros }
}

// ---------------------------------------------------------------------------
// Reconciliação (nota presa em 'processando')
// ---------------------------------------------------------------------------

function funcaoInexistente(e: { code?: string; message?: string }): boolean {
  return e.code === 'PGRST202' || e.code === '42883' || /nfse_reservar_numero_ambiente/.test(e.message || '')
}

export async function reconciliarNfse(nfseId: string): Promise<ResultadoEmissao> {
  const nota = await buscarNota(nfseId)
  if (nota.situacao !== 'processando') {
    throw new ErroEmissao(`A nota está "${nota.situacao}", não há o que verificar.`, 409)
  }
  const cert = await carregarCertificado()

  let consulta: Awaited<ReturnType<typeof consultarDps>>
  try {
    consulta = await consultarDps(nota.ambiente, cert, nota.id_dps)
  } catch (e: any) {
    return { situacao: 'processando', nota, mensagem: `Não foi possível consultar a SEFIN agora: ${e?.message}` }
  }

  if (consulta.ok && consulta.chaveAcesso) {
    let xmlNfse: string | undefined
    try {
      xmlNfse = (await consultarNfse(nota.ambiente, cert, consulta.chaveAcesso)).xmlNfse
    } catch {
      /* grava a chave mesmo sem o XML; dá para baixar depois */
    }
    const dados = xmlNfse ? dadosDoXmlNfse(xmlNfse) : null
    const emitida = await atualizarNota(nota.id, {
      situacao: 'emitida',
      chave_acesso: consulta.chaveAcesso,
      numero_nfse: dados?.numeroNfse || null,
      xml_nfse: xmlNfse || null,
      data_emissao: dados?.dataProcessamento || new Date().toISOString(),
      erros: null,
    })
    return { situacao: 'emitida', nota: emitida, alertas: [] }
  }

  if (consulta.status === 404) {
    const erros: ErroSefin[] = [
      { codigo: 'NAO_REGISTRADA', descricao: 'A SEFIN não registrou esta DPS. A fatura pode ser emitida novamente.' },
    ]
    const rej = await atualizarNota(nota.id, { situacao: 'rejeitada', erros: paraErrosDb(erros) })
    return { situacao: 'rejeitada', nota: rej, erros }
  }

  return {
    situacao: 'processando',
    nota,
    mensagem: `A SEFIN respondeu HTTP ${consulta.status} na consulta. Tente verificar novamente em instantes.`,
  }
}

// ---------------------------------------------------------------------------
// Cancelamento
// ---------------------------------------------------------------------------

export async function cancelarNfse(
  nfseId: string,
  codigoMotivo: number,
  justificativa: string,
  userId: string
): Promise<Nfse> {
  if (!(codigoMotivo in MOTIVOS_CANCELAMENTO)) throw new ErroEmissao('Motivo de cancelamento inválido.', 400)
  const nota = await buscarNota(nfseId)
  if (nota.situacao !== 'emitida' || !nota.chave_acesso) {
    throw new ErroEmissao('Só é possível cancelar uma NFS-e emitida.', 409)
  }

  const { config } = await carregarConfigFiscal()
  const cert = await carregarCertificado()

  let pedido: string
  try {
    const { xml } = montarPedidoCancelamento({
      ambiente: nota.ambiente,
      versao: leiauteConfigurado(nota.ambiente, config),
      dhEvento: new Date(Date.now() - 60_000),
      cnpjAutor: config.prestador_cnpj!,
      chaveAcesso: nota.chave_acesso,
      codigoMotivo: codigoMotivo as CodigoMotivoCancelamento,
      justificativa,
    })
    pedido = assinarXml(xml, 'infPedReg', cert)
  } catch (e: any) {
    throw new ErroEmissao(e?.message || 'Erro ao montar o pedido de cancelamento.', 400)
  }

  let r: Awaited<ReturnType<typeof registrarEvento>>
  try {
    r = await registrarEvento(nota.ambiente, cert, nota.chave_acesso, pedido)
    if (!r.ok && erroDeVersao(r.erros)) {
      // o ambiente usa o outro leiaute (produção 1.01 x restrita 1.02)
      const { xml } = montarPedidoCancelamento({
        ambiente: nota.ambiente,
        versao: outraVersao(leiauteConfigurado(nota.ambiente, config)),
        dhEvento: new Date(Date.now() - 60_000),
        cnpjAutor: config.prestador_cnpj!,
        chaveAcesso: nota.chave_acesso,
        codigoMotivo: codigoMotivo as CodigoMotivoCancelamento,
        justificativa,
      })
      r = await registrarEvento(nota.ambiente, cert, nota.chave_acesso, assinarXml(xml, 'infPedReg', cert))
    }
  } catch (e: any) {
    throw new ErroEmissao(
      `${e?.message} Não foi possível confirmar o cancelamento; confira no Emissor Nacional antes de tentar de novo.`,
      504
    )
  }

  if (!r.ok) {
    throw new ErroEmissao(
      'A SEFIN recusou o cancelamento.',
      r.status >= 500 ? 502 : 422,
      r.erros.map(e => [e.codigo, e.descricao, e.complemento].filter(Boolean).join(' - '))
    )
  }

  return atualizarNota(nota.id, {
    situacao: 'cancelada',
    xml_evento_cancelamento: r.xmlEvento || pedido,
    motivo_cancelamento: `${MOTIVOS_CANCELAMENTO[codigoMotivo as CodigoMotivoCancelamento]}: ${justificativa.trim()}`,
    cancelado_por: userId,
    cancelado_em: new Date().toISOString(),
  })
}
