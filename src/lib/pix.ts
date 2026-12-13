/**
 * Geração de "Pix Copia e Cola" (BR Code estático) — padrão EMV do Banco Central.
 * Não depende de API de banco: o pagamento cai direto na conta dona da chave (Nubank PJ).
 * Referência: Manual de Padrões para Iniciação do Pix (BCB), "BR Code".
 */

// Dados do recebedor (Lince Track)
export const PIX_RECEBEDOR = {
  chave: '63061943000144', // CNPJ 63.061.943/0001-44 — chave cadastrada no Nubank PJ
  nome: 'LINCETRACK', // máx. 25 caracteres
  cidade: 'MARINGA', // máx. 15 caracteres
}

function campo(id: string, valor: string): string {
  return `${id}${valor.length.toString().padStart(2, '0')}${valor}`
}

/** Remove acentos/caracteres especiais e limita o tamanho (o padrão aceita apenas ASCII simples) */
function limpar(texto: string, max: number): string {
  return texto
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^A-Za-z0-9 ]/g, '')
    .trim()
    .toUpperCase()
    .slice(0, max)
}

/** CRC16-CCITT (polinômio 0x1021, valor inicial 0xFFFF), exigido no campo 63 */
export function crc16(payload: string): string {
  let crc = 0xffff
  for (let i = 0; i < payload.length; i++) {
    crc ^= payload.charCodeAt(i) << 8
    for (let b = 0; b < 8; b++) {
      crc = crc & 0x8000 ? (crc << 1) ^ 0x1021 : crc << 1
      crc &= 0xffff
    }
  }
  return crc.toString(16).toUpperCase().padStart(4, '0')
}

export interface PixParams {
  valor?: number // em reais; omitido/0 = cliente digita o valor
  txid?: string // identificador (até 25 caracteres alfanuméricos)
  chave?: string
  nome?: string
  cidade?: string
}

/** Monta o código Pix Copia e Cola */
export function gerarPixCopiaECola(params: PixParams = {}): string {
  const chave = params.chave ?? PIX_RECEBEDOR.chave
  const nome = limpar(params.nome ?? PIX_RECEBEDOR.nome, 25)
  const cidade = limpar(params.cidade ?? PIX_RECEBEDOR.cidade, 15)
  const txid = (params.txid ?? '').replace(/[^A-Za-z0-9]/g, '').slice(0, 25) || '***'

  let payload =
    campo('00', '01') +
    campo('26', campo('00', 'br.gov.bcb.pix') + campo('01', chave)) +
    campo('52', '0000') +
    campo('53', '986')

  if (params.valor && params.valor > 0) {
    payload += campo('54', params.valor.toFixed(2))
  }

  payload +=
    campo('58', 'BR') +
    campo('59', nome) +
    campo('60', cidade) +
    campo('62', campo('05', txid)) +
    '6304'

  return payload + crc16(payload)
}

/** Pix da fatura: valor da fatura + identificador "FAT<numero>" */
export function pixDaFatura(fatura: { valor: number; numero_fatura?: number | null }): string {
  return gerarPixCopiaECola({
    valor: Number(fatura.valor),
    txid: fatura.numero_fatura ? `FAT${fatura.numero_fatura}` : undefined,
  })
}
