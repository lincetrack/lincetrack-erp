import { dbFiscal } from './db'
import { gerarDanfse, VERSAO_LAYOUT_DANFSE } from './danfse'

/**
 * PDF (DANFSe) das notas: gerado a partir do xml_nfse e guardado no bucket
 * privado "nfse". Nota cancelada ganha um PDF próprio com a marca CANCELADA.
 */

const BUCKET = 'nfse'

interface NotaPdf {
  id: string
  ambiente: string
  situacao: string
  chave_acesso: string | null
  competencia: string
  xml_nfse: string | null
  pdf_path: string | null
  cliente?: { cidade: string | null; estado: string | null } | null
}

function caminhoPdf(n: NotaPdf): string {
  const sufixo = n.situacao === 'cancelada' ? '-cancelada' : ''
  // a versão do layout no nome força regerar PDFs feitos com o layout anterior
  return `${n.ambiente}/${n.competencia.slice(0, 7)}/${n.chave_acesso || n.id}${sufixo}-${VERSAO_LAYOUT_DANFSE}.pdf`
}

async function carregarNota(id: string): Promise<NotaPdf> {
  const { data, error } = await dbFiscal()
    .from('nfses')
    .select('id, ambiente, situacao, chave_acesso, competencia, xml_nfse, pdf_path, cliente:clientes(cidade, estado)')
    .eq('id', id)
    .single()
  if (error || !data) throw new Error('NFS-e não encontrada.')
  return data as unknown as NotaPdf
}

/** Gera o PDF em memória (sem gravar). */
export async function gerarPdfDaNota(n: Pick<NotaPdf, 'situacao' | 'xml_nfse' | 'cliente'>): Promise<Buffer> {
  if (!n.xml_nfse) throw new Error('XML da NFS-e não disponível para gerar o PDF.')
  if (n.situacao !== 'emitida' && n.situacao !== 'cancelada') throw new Error('Só notas emitidas têm PDF.')
  const cliente = Array.isArray(n.cliente) ? n.cliente[0] : n.cliente
  const cidade = cliente?.cidade?.trim()
  const uf = cliente?.estado?.trim().toUpperCase()
  return gerarDanfse(n.xml_nfse, {
    cancelada: n.situacao === 'cancelada',
    municipioTomador: cidade ? `${cidade}${uf ? ` - ${uf}` : ''}` : undefined,
  })
}

/** Garante o PDF no Storage (gera se faltar ou se a situação mudou) e devolve o caminho. */
export async function garantirPdf(nfseId: string): Promise<{ caminho: string; pdf?: Buffer }> {
  const nota = await carregarNota(nfseId)
  const caminho = caminhoPdf(nota)
  if (nota.pdf_path === caminho) return { caminho }

  const pdf = await gerarPdfDaNota(nota)
  const db = dbFiscal()
  const { error } = await db.storage.from(BUCKET).upload(caminho, pdf, { contentType: 'application/pdf', upsert: true })
  if (error) throw new Error(`Falha ao salvar o PDF: ${error.message}`)
  await db.from('nfses').update({ pdf_path: caminho }).eq('id', nfseId)
  return { caminho, pdf }
}

export async function urlAssinadaPdf(nfseId: string, segundos = 3600): Promise<string> {
  const { caminho } = await garantirPdf(nfseId)
  const { data, error } = await dbFiscal().storage.from(BUCKET).createSignedUrl(caminho, segundos)
  if (error || !data?.signedUrl) throw new Error(`Falha ao gerar o link do PDF: ${error?.message}`)
  return data.signedUrl
}

export async function baixarPdf(nfseId: string): Promise<Buffer> {
  const { caminho, pdf } = await garantirPdf(nfseId)
  if (pdf) return pdf
  const { data, error } = await dbFiscal().storage.from(BUCKET).download(caminho)
  if (error || !data) throw new Error(`Falha ao baixar o PDF: ${error?.message}`)
  return Buffer.from(await data.arrayBuffer())
}
