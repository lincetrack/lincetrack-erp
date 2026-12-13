/** Legenda enviada junto com o PDF da NFS-e no WhatsApp (mesma mensagem do documento). */
export function legendaNfse(nomeCliente: string, numeroNfse: string | number | null, competencia: string): string {
  const [ano, mes] = String(competencia).split('-')
  const primeiroNome = String(nomeCliente || '').trim().split(/\s+/)[0] || 'cliente'
  const numero = numeroNfse ? ` nº ${numeroNfse}` : ''
  return (
    `Olá, ${primeiroNome}! 👋\n\n` +
    `Segue a sua Nota Fiscal de Serviço Eletrônica (NFS-e)${numero} referente aos serviços de monitoramento e rastreamento prestados em ${mes}/${ano}.\n\n` +
    `Qualquer dúvida, estamos à disposição.\n` +
    `*Lince Track* agradece a confiança! 🚗📡`
  )
}

/** Nome do arquivo (sem extensão) do PDF enviado. */
export function nomeArquivoNfse(numeroNfse: string | number | null, competencia: string): string {
  const [ano, mes] = String(competencia).split('-')
  return `NFS-e ${numeroNfse || ''} - ${mes}-${ano}`.replace(/\s+/g, ' ').trim()
}
