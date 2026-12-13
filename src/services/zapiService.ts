const ZAPI_CHANNEL_ID = process.env.ZAPI_CHANNEL_ID || ''
const ZAPI_TOKEN = process.env.ZAPI_TOKEN || ''
const ZAPI_BASE_URL = `https://api.omni.z-api.io/v1/channels/${ZAPI_CHANNEL_ID}`

async function safeJson(response: Response): Promise<any> {
  try {
    return await response.json()
  } catch {
    return null
  }
}

// Extrai a mensagem de erro dos formatos da API Omni:
// { message } | { error: "texto" } | { error: { errors: [{ name, description }] } }
function extractError(data: any): string {
  if (!data) return 'sem detalhes'
  const provider = data?.error?.errors?.[0]
  if (provider) return `${provider.name || ''} ${provider.description || provider.message || ''}`.trim()
  return data.message || (typeof data.error === 'string' ? data.error : '') || 'sem detalhes'
}

function getHeaders() {
  return {
    'Content-Type': 'application/json',
    'Authorization': `Bearer ${ZAPI_TOKEN}`,
  }
}

export const zapiService = {
  async sendMessage(phone: string, text: string): Promise<{ success: boolean; error?: string }> {
    if (!ZAPI_CHANNEL_ID || !ZAPI_TOKEN) {
      return { success: false, error: 'Z-API não configurado. Defina ZAPI_CHANNEL_ID e ZAPI_TOKEN nas variáveis de ambiente.' }
    }

    const cleanPhone = phone.replace(/\D/g, '')
    const formattedPhone = cleanPhone.startsWith('55') ? cleanPhone : `55${cleanPhone}`

    try {
      const response = await fetch(`${ZAPI_BASE_URL}/messages`, {
        method: 'POST',
        headers: getHeaders(),
        body: JSON.stringify({
          recipient: {
            identifier: formattedPhone,
          },
          content: {
            type: 'TEXT',
            body: {
              message: text,
            },
          },
        }),
      })

      if (!response.ok) {
        const errorData = await response.text()
        return { success: false, error: `HTTP ${response.status}: ${errorData}` }
      }

      const data = await response.json()
      if (data.messageId || data.id || data.zapiMessageId) {
        return { success: true }
      }

      return { success: false, error: data.message || data.error || 'Resposta inesperada da Z-API' }
    } catch (error) {
      return { success: false, error: String(error) }
    }
  },

  /**
   * Envia um documento (ex.: PDF da NFS-e) pela API Omni.
   * content.type = DOCUMENT; o arquivo vai em attachments[].url como https ou
   * data URI base64 ("data:application/pdf;base64,..."). Nome SEM extensão.
   */
  async sendDocument(
    phone: string,
    arquivo: { base64: string; nome: string; extensao?: string; mime?: string; legenda?: string }
  ): Promise<{ success: boolean; error?: string }> {
    if (!ZAPI_CHANNEL_ID || !ZAPI_TOKEN) {
      return { success: false, error: 'Z-API não configurado. Defina ZAPI_CHANNEL_ID e ZAPI_TOKEN nas variáveis de ambiente.' }
    }
    const cleanPhone = phone.replace(/\D/g, '')
    const formattedPhone = cleanPhone.startsWith('55') ? cleanPhone : `55${cleanPhone}`
    const extensao = arquivo.extensao || 'pdf'
    const mime = arquivo.mime || 'application/pdf'

    try {
      const response = await fetch(`${ZAPI_BASE_URL}/messages`, {
        method: 'POST',
        headers: getHeaders(),
        body: JSON.stringify({
          recipient: { identifier: formattedPhone },
          content: {
            type: 'DOCUMENT',
            attachments: [
              {
                url: `data:${mime};base64,${arquivo.base64}`,
                name: arquivo.nome,
                extension: extensao,
                ...(arquivo.legenda ? { caption: arquivo.legenda.slice(0, 1024) } : {}),
              },
            ],
          },
        }),
      })

      if (!response.ok) {
        const data = await safeJson(response)
        return { success: false, error: `HTTP ${response.status}: ${extractError(data)}` }
      }
      const data = await safeJson(response)
      if (data?.messageId || data?.id || data?.zapiMessageId) return { success: true }
      return { success: false, error: extractError(data) || 'Resposta inesperada da Z-API' }
    } catch (error) {
      return { success: false, error: String(error) }
    }
  },

  /**
   * Status da conexão do canal WhatsApp Web (Z_API_WHATSAPP).
   * GET /v1/channels/{id}/zapi/status -> { connected, session, smartphoneConnected, error }
   * Quando conectado, busca o número em GET /v1/channels/{id}/zapi/device.
   *
   * apiError = true indica falha ao consultar a Z-API (credencial, assinatura, rede),
   * e NÃO que o WhatsApp esteja desconectado.
   */
  async checkStatus(): Promise<{
    connected: boolean
    phone?: string
    name?: string
    smartphoneConnected?: boolean
    apiError?: boolean
    error?: string
  }> {
    if (!ZAPI_CHANNEL_ID || !ZAPI_TOKEN) {
      return { connected: false, error: 'Z-API não configurado' }
    }

    try {
      const response = await fetch(`${ZAPI_BASE_URL}/zapi/status`, {
        headers: getHeaders(),
        cache: 'no-store',
      })
      const data = await safeJson(response)

      if (!response.ok) {
        return { connected: false, apiError: true, error: `Z-API HTTP ${response.status}: ${extractError(data)}` }
      }

      const connected = data?.connected === true
      if (!connected) {
        return { connected: false, error: 'WhatsApp desconectado' }
      }

      // Número/nome do aparelho conectado (opcional — falha aqui não muda o status)
      let phone: string | undefined
      let name: string | undefined
      try {
        const dev = await fetch(`${ZAPI_BASE_URL}/zapi/device`, { headers: getHeaders(), cache: 'no-store' })
        if (dev.ok) {
          const devData = await dev.json()
          phone = devData?.phone || undefined
          name = devData?.name || undefined
        }
      } catch {
        // ignora
      }

      return { connected: true, phone, name, smartphoneConnected: data?.smartphoneConnected }
    } catch (error) {
      return { connected: false, apiError: true, error: `Z-API offline: ${String(error)}` }
    }
  },

  /**
   * QR Code para (re)conectar o número.
   * GET /v1/channels/{id}/zapi/qr-code/image -> { qrcode, connected }
   */
  async getQrCode(): Promise<{ qrcode?: string; connected?: boolean; error?: string }> {
    if (!ZAPI_CHANNEL_ID || !ZAPI_TOKEN) {
      return { error: 'Z-API não configurado' }
    }

    try {
      const response = await fetch(`${ZAPI_BASE_URL}/zapi/qr-code/image`, {
        headers: getHeaders(),
        cache: 'no-store',
      })
      const data = await safeJson(response)

      if (!response.ok) {
        return { error: `Não foi possível obter o QR Code (HTTP ${response.status}): ${extractError(data)}` }
      }

      let qrcode: string | undefined = data?.qrcode || undefined
      if (qrcode && !qrcode.startsWith('data:') && !qrcode.startsWith('http')) {
        qrcode = `data:image/png;base64,${qrcode}`
      }
      return { qrcode, connected: data?.connected === true }
    } catch (error) {
      return { error: `Erro ao buscar QR Code: ${String(error)}` }
    }
  },

  /** POST /v1/channels/{id}/zapi/disconnect */
  async disconnect(): Promise<{ success: boolean; error?: string }> {
    if (!ZAPI_CHANNEL_ID || !ZAPI_TOKEN) {
      return { success: false, error: 'Z-API não configurado' }
    }

    try {
      const response = await fetch(`${ZAPI_BASE_URL}/zapi/disconnect`, {
        method: 'POST',
        headers: getHeaders(),
      })
      if (!response.ok) {
        const data = await safeJson(response)
        return { success: false, error: `HTTP ${response.status}: ${extractError(data)}` }
      }
      return { success: true }
    } catch (error) {
      return { success: false, error: String(error) }
    }
  },
}
