import JSZip from 'jszip'
import { dbFiscal } from './db'
import { gerarPdfDaNota } from './pdf'

/**
 * Pacote mensal para a contabilidade: xml/, pdf/ e resumo.csv.
 * base 'emissao' filtra pela data de emissão da NFS-e; 'competencia' pela competência.
 * Inclui emitidas e canceladas (com o XML do evento) do ambiente informado.
 */

const csv = (v: unknown) => {
  const s = String(v ?? '')
  return /[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}
const mesEmissao = (n: { data_emissao: string | null; created_at: string }) =>
  new Date(n.data_emissao || n.created_at).toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' }).slice(0, 7)
const nomeArquivo = (s: string) =>
  s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\w-]+/g, '_').slice(0, 40)

export async function gerarZipMensal(mes: string, base: 'emissao' | 'competencia', ambiente: string) {
  if (!/^\d{4}-\d{2}$/.test(mes)) throw new Error('Mês inválido (use AAAA-MM).')
  const [a, m] = mes.split('-').map(Number)
  const inicio = `${mes}-01`
  const fim = new Date(Date.UTC(a, m, 1)).toISOString().slice(0, 10) // 1º dia do mês seguinte

  let q = dbFiscal()
    .from('nfses')
    .select('id, numero_nfse, numero_dps, serie, chave_acesso, situacao, competencia, data_emissao, tomador_nome, tomador_documento, valor_servico, valor_iss, motivo_cancelamento, xml_nfse, xml_evento_cancelamento, created_at, fatura:faturas(numero_fatura, data_vencimento, data_pagamento)')
    .eq('ambiente', ambiente)
    .in('situacao', ['emitida', 'cancelada'])
  q =
    base === 'competencia'
      ? q.gte('competencia', inicio).lt('competencia', fim)
      : q.gte('data_emissao', `${inicio}T00:00:00-03:00`).lt('data_emissao', `${fim}T00:00:00-03:00`)
  const { data: notas, error } = await q.order('numero_nfse', { ascending: true })
  if (error) throw new Error(error.message)

  const zip = new JSZip()
  const linhas = [
    ['numero_nfse', 'serie_dps', 'numero_dps', 'data_emissao', 'competencia', 'tomador', 'cpf_cnpj', 'valor', 'iss', 'situacao', 'chave_acesso', 'motivo_cancelamento', 'numero_fatura', 'vencimento_fatura', 'pagamento_fatura', 'fatura_mes_anterior'].join(';'),
  ]
  let total = 0
  for (const n of notas || []) {
    const nome = `${n.numero_nfse || `DPS${n.numero_dps}`}_${nomeArquivo(n.tomador_nome)}`
    if (n.xml_nfse) zip.file(`xml/${nome}.xml`, n.xml_nfse)
    if (n.xml_evento_cancelamento) zip.file(`xml/${nome}_cancelamento.xml`, n.xml_evento_cancelamento)
    if (n.xml_nfse) zip.file(`pdf/${nome}.pdf`, await gerarPdfDaNota(n))
    if (n.situacao === 'emitida') total += Number(n.valor_servico)
    const fat = (Array.isArray(n.fatura) ? n.fatura[0] : n.fatura) as { numero_fatura: number; data_vencimento: string; data_pagamento: string | null } | null
    linhas.push(
      [
        n.numero_nfse, n.serie, n.numero_dps, n.data_emissao ? String(n.data_emissao).slice(0, 10) : '', n.competencia,
        n.tomador_nome, n.tomador_documento, Number(n.valor_servico).toFixed(2).replace('.', ','),
        n.valor_iss != null ? Number(n.valor_iss).toFixed(2).replace('.', ',') : '', n.situacao, n.chave_acesso,
        n.motivo_cancelamento,
        fat?.numero_fatura, fat?.data_vencimento, fat?.data_pagamento,
        fat && fat.data_vencimento.slice(0, 7) < mesEmissao(n) ? 'sim' : 'nao',
      ].map(csv).join(';')
    )
  }
  // BOM para o Excel abrir com acentos corretos
  zip.file('resumo.csv', '\uFEFF' + linhas.join('\r\n'))

  const buffer = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' })
  return { buffer, quantidade: notas?.length || 0, totalEmitido: total, nome: `NFS-e_${mes}_${base}.zip` }
}
