const ZAPI_CHANNEL_ID = process.env.ZAPI_CHANNEL_ID || ''
const ZAPI_TOKEN = process.env.ZAPI_TOKEN || ''
const ZAPI_BASE_URL = `https://api.omni.z-api.io/v1/channels/${ZAPI_CHANNEL_ID}`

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

  async checkStatus(): Promise<{ connected: boolean; phone?: string; error?: string }> {
    if (!ZAPI_CHANNEL_ID || !ZAPI_TOKEN) {
      return { connected: false, error: 'Z-API não configurado' }
    }

    try {
      const response = await fetch(`${ZAPI_BASE_URL}`, {
        headers: getHeaders(),
      })

      if (!response.ok) {
        return { connected: false, error: 'Z-API indisponível' }
      }

      const data = await response.json()
      const connected = data.status === 'active' || data.connected === true
      return {
        connected,
        phone: data.phone || data.number || undefined,
        error: connected ? undefined : 'WhatsApp desconectado',
      }
    } catch {
      return { connected: false, error: 'Z-API offline' }
    }
  },

  async getQrCode(): Promise<{ qrcode?: string; error?: string }> {
    if (!ZAPI_CHANNEL_ID || !ZAPI_TOKEN) {
      return { error: 'Z-API não configurado' }
    }

    try {
      const response = await fetch(`${ZAPI_BASE_URL}/qr-code`, {
        headers: getHeaders(),
      })

      if (!response.ok) {
        return { error: 'Não foi possível obter o QR Code' }
      }

      const data = await response.json()
      return { qrcode: data.value || data.qrcode || data.base64 || undefined }
    } catch {
      return { error: 'Erro ao buscar QR Code' }
    }
  },

  async disconnect(): Promise<{ success: boolean; error?: string }> {
    if (!ZAPI_CHANNEL_ID || !ZAPI_TOKEN) {
      return { success: false, error: 'Z-API não configurado' }
    }

    try {
      const response = await fetch(`${ZAPI_BASE_URL}/disconnect`, {
        method: 'POST',
        headers: getHeaders(),
      })

      return { success: response.ok }
    } catch (error) {
      return { success: false, error: String(error) }
    }
  },
}
