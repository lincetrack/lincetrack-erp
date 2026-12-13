/** Legenda enviada junto com o PDF da NFS-e no WhatsApp (mesma mensagem do documento). */
export function legendaNfse(nomeCliente: string, numeroNfse: string | number | null, competencia: string): string {
  const [ano, mes] = String(competencia).split('-')
  const nome = String(nomeCliente || '').trim().split(/\s+/)[0] || 'cliente'
  // cadastros costumam estar em MAIÚSCULAS: "EDUARDO" -> "Eduardo"
  const primeiroNome = nome.charAt(0).toLocaleUpperCase('pt-BR') + nome.slice(1).toLocaleLowerCase('pt-BR')
  const numero = numeroNfse ? ` nº ${numeroNfse}` : ''
  return (
    `Olá, ${primeiroNome}! 👋\n\n` +
    `Segue a sua Nota Fiscal de Serviço Eletrônica (NFS-e)${numero} referente ao serviço de rastreamento veicular prestado em ${mes}/${ano}.\n\n` +
    `Qualquer dúvida, estamos à disposição.\n` +
    `*Lince Track* agradece a confiança! 🚗📡`
  )
}

/** Nome do arquivo (sem extensão) do PDF enviado. */
export function nomeArquivoNfse(numeroNfse: string | number | null, competencia: string): string {
  const [ano, mes] = String(competencia).split('-')
  return `NFS-e ${numeroNfse || ''} - ${mes}-${ano}`.replace(/\s+/g, ' ').trim()
}
