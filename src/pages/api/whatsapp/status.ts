import type { NextApiRequest, NextApiResponse } from 'next'
import { requireUser } from '@/lib/apiAuth'
import { zapiService } from '@/services/zapiService'

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  const user = await requireUser(req, res)
  if (!user) return

  res.setHeader('Cache-Control', 'no-store')

  if (req.method === 'GET') {
    const status = await zapiService.checkStatus()

    if (status.connected) {
      return res.status(200).json({
        connected: true,
        connectionStatus: 'open',
        number: status.phone || null,
        name: status.name || null,
        smartphoneConnected: status.smartphoneConnected ?? null,
        qrcode: null,
      })
    }

    if (status.error === 'Z-API não configurado') {
      return res.status(200).json({
        connected: false,
        connectionStatus: 'not_configured',
        number: null,
        qrcode: null,
        error: status.error,
      })
    }

    // Falha ao consultar a Z-API: não afirmar que está desconectado
    if (status.apiError) {
      return res.status(200).json({
        connected: false,
        connectionStatus: 'error',
        number: null,
        qrcode: null,
        error: status.error,
      })
    }

    // Realmente desconectado: busca QR Code para reconexão
    const qr = await zapiService.getQrCode()
    if (qr.connected) {
      // Conectou entre a consulta de status e a do QR Code
      return res.status(200).json({ connected: true, connectionStatus: 'open', number: null, qrcode: null })
    }
    return res.status(200).json({
      connected: false,
      connectionStatus: 'disconnected',
      number: null,
      qrcode: qr.qrcode || null,
      error: qr.error || null,
    })
  }

  if (req.method === 'DELETE') {
    const result = await zapiService.disconnect()
    return res.status(result.success ? 200 : 500).json(result)
  }

  return res.status(405).end()
}
