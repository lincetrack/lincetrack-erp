const ZAPI_INSTANCE_ID = process.env.ZAPI_INSTANCE_ID || ''
const ZAPI_TOKEN = process.env.ZAPI_TOKEN || ''
const ZAPI_BASE_URL = `https://api.z-api.io/instances/${ZAPI_INSTANCE_ID}/token/${ZAPI_TOKEN}`

export const zapiService = {
  async sendMessage(phone: string, text: string): Promise<{ success: boolean; error?: string }> {
    if (!ZAPI_INSTANCE_ID || !ZAPI_TOKEN) {
      return { success: false, error: 'Z-API não configurado. Defina ZAPI_INSTANCE_ID e ZAPI_TOKEN nas variáveis de ambiente.' }
    }

    const cleanPhone = phone.replace(/\D/g, '')
    const formattedPhone = cleanPhone.startsWith('55') ? cleanPhone : `55${cleanPhone}`

    try {
      const response = await fetch(`${ZAPI_BASE_URL}/send-text`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Client-Token': process.env.ZAPI_CLIENT_TOKEN || '',
        },
        body: JSON.stringify({
          phone: formattedPhone,
          message: text,
        }),
      })

      if (!response.ok) {
        const errorData = await response.text()
        return { success: false, error: `HTTP ${response.status}: ${errorData}` }
      }

      const data = await response.json()
      if (data.zapiMessageId || data.messageId) {
        return { success: true }
      }

      return { success: false, error: data.message || 'Resposta inesperada da Z-API' }
    } catch (error) {
      return { success: false, error: String(error) }
    }
  },

  async checkStatus(): Promise<{ connected: boolean; phone?: string; error?: string }> {
    if (!ZAPI_INSTANCE_ID || !ZAPI_TOKEN) {
      return { connected: false, error: 'Z-API não configurado' }
    }

    try {
      const response = await fetch(`${ZAPI_BASE_URL}/status`, {
        headers: {
          'Client-Token': process.env.ZAPI_CLIENT_TOKEN || '',
        },
      })

      if (!response.ok) {
        return { connected: false, error: 'Z-API indisponível' }
      }

      const data = await response.json()
      const connected = data.connected === true
      return {
        connected,
        phone: data.phone || undefined,
        error: connected ? undefined : 'WhatsApp desconectado',
      }
    } catch {
      return { connected: false, error: 'Z-API offline' }
    }
  },

  async getQrCode(): Promise<{ qrcode?: string; error?: string }> {
    if (!ZAPI_INSTANCE_ID || !ZAPI_TOKEN) {
      return { error: 'Z-API não configurado' }
    }

    try {
      const response = await fetch(`${ZAPI_BASE_URL}/qr-code/image`, {
        headers: {
          'Client-Token': process.env.ZAPI_CLIENT_TOKEN || '',
        },
      })

      if (!response.ok) {
        return { error: 'Não foi possível obter o QR Code' }
      }

      const data = await response.json()
      return { qrcode: data.value || undefined }
    } catch {
      return { error: 'Erro ao buscar QR Code' }
    }
  },

  async disconnect(): Promise<{ success: boolean; error?: string }> {
    if (!ZAPI_INSTANCE_ID || !ZAPI_TOKEN) {
      return { success: false, error: 'Z-API não configurado' }
    }

    try {
      const response = await fetch(`${ZAPI_BASE_URL}/disconnect`, {
        method: 'POST',
        headers: {
          'Client-Token': process.env.ZAPI_CLIENT_TOKEN || '',
        },
      })

      return { success: response.ok }
    } catch (error) {
      return { success: false, error: String(error) }
    }
  },
}
