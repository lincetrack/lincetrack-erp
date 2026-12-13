export const formatCurrency = (value: number): string => {
  return new Intl.NumberFormat('pt-BR', {
    style: 'currency',
    currency: 'BRL'
  }).format(value);
};

export const formatDate = (dateString: string): string => {
  if (!dateString) return '';
  const [year, month, day] = dateString.split('-');
  return `${day}/${month}/${year}`;
};

export const formatPhone = (phone: string): string => {
  const cleaned = phone.replace(/\D/g, '');
  if (cleaned.length === 11) {
    return `(${cleaned.slice(0, 2)}) ${cleaned.slice(2, 7)}-${cleaned.slice(7)}`;
  }
  return phone;
};

export const formatCNPJ = (cnpj: string): string => {
  const cleaned = cnpj.replace(/\D/g, '');
  if (cleaned.length === 14) {
    return `${cleaned.slice(0, 2)}.${cleaned.slice(2, 5)}.${cleaned.slice(5, 8)}/${cleaned.slice(8, 12)}-${cleaned.slice(12)}`;
  }
  return cnpj;
};

/**
 * Opções do Pix na mensagem:
 *  - copiaECola: código Pix Copia e Cola da fatura
 *  - modo 'proxima': o código vai em uma mensagem separada logo depois (envio pela Z-API)
 *  - modo 'inline': o código vai no corpo da própria mensagem (link wa.me, mensagem única)
 */
export interface PixMensagem {
  copiaECola: string;
  modo: 'proxima' | 'inline';
}

const blocoPix = (pix?: PixMensagem): string => {
  const chave = '*CHAVE PIX CNPJ: 63.061.943/0001-44*';
  if (!pix) {
    return `Para facilitar, estou enviando a nossa chave Pix.

${chave}`;
  }
  if (pix.modo === 'proxima') {
    return `Para facilitar, estou enviando a nossa chave Pix e, logo abaixo, o *Pix Copia e Cola* já com o valor desta mensalidade.

${chave}`;
  }
  return `Para facilitar, estou enviando a nossa chave Pix e o *Pix Copia e Cola* já com o valor desta mensalidade.

${chave}

*Pix Copia e Cola:*
${pix.copiaECola}`;
};

export const generateWhatsappLink = (
  phone: string,
  customerName: string,
  dueDate: string,
  valor: number,
  pixCopiaECola?: string
): string => {
  const [year, month] = dueDate.split('-');
  const period = `${month}/${year}`;
  const message = generateBillingMessage(
    customerName,
    period,
    valor,
    pixCopiaECola ? { copiaECola: pixCopiaECola, modo: 'inline' } : undefined
  );
  const cleanPhone = phone.replace(/\D/g, '');
  return `https://wa.me/55${cleanPhone}?text=${encodeURIComponent(message)}`;
};

/**
 * Mensagem de cobrança. `vencimento` (YYYY-MM-DD) é informado quando a cobrança sai ANTES
 * do vencimento (envio antecipado): o texto ganha a linha com a data.
 */
export const generateBillingMessage = (
  customerName: string,
  period: string,
  valor: number,
  pix?: PixMensagem,
  vencimento?: string
): string => {
  const valorFormatado = formatCurrency(valor);
  const linhaVencimento = vencimento ? `\n*Vencimento: ${formatDate(vencimento)}*` : '';
  return `Olá, ${customerName}! Tudo bem? 😊

Passando para lembrar, que a mensalidade do serviço de rastreamento veicular da Lince Track referente ao período [${period}] está disponível para pagamento.

*Valor: ${valorFormatado}*${linhaVencimento}

${blocoPix(pix)}

Caso necessite de boleto por gentileza nos solicitar o envio.

Se o pagamento já foi realizado, pedimos a gentileza de nos encaminhar o comprovante.

Se precisar de qualquer ajuda ou tiver alguma dúvida, estamos à disposição!

Agradecemos pela parceria e confiança em nossos serviços.
Atenciosamente,
*Equipe Lince Track*`;
};

export const generateOverdueMessage = (customerName: string, period: string, valor: number, pix?: PixMensagem): string => {
  const valorFormatado = formatCurrency(valor);
  return `Olá, ${customerName}! Consta em aberto a mensalidade do serviço de rastreamento veicular da Lince Track referente ao período [${period}].

*Valor: ${valorFormatado}*

${blocoPix(pix)}

Caso necessite de boleto por gentileza nos solicitar o envio.

Se o pagamento já foi realizado, pedimos a gentileza de nos encaminhar o comprovante.

Se precisar de qualquer ajuda ou tiver alguma dúvida, estamos à disposição!

Agradecemos pela parceria e confiança em nossos serviços.
Atenciosamente,
*Equipe Lince Track*`;
};

// Data de hoje (YYYY-MM-DD) no fuso America/Sao_Paulo
export function hojeSaoPaulo(): string {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' })
}

/**
 * Status de uma fatura em aberto segue o vencimento: vencida (antes de hoje) = atrasado,
 * senão pendente. Fatura paga não muda. Usado ao criar/editar e na rotina diária.
 */
export function statusPorVencimento<S extends string>(dataVencimento: string, statusAtual: S, hoje = hojeSaoPaulo()): S | 'pendente' | 'atrasado' {
  if (statusAtual === 'pago') return statusAtual
  return dataVencimento < hoje ? 'atrasado' : 'pendente'
}
