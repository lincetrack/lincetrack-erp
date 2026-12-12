import type { NextApiRequest, NextApiResponse } from 'next'
import { zapiService } from '@/services/zapiService'

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method === 'GET') {
    const status = await zapiService.checkStatus()

    if (!status.connected) {
      const qr = await zapiService.getQrCode()
      return res.status(200).json({
        connected: false,
        connectionStatus: status.error === 'Z-API não configurado' ? 'not_configured' : 'disconnected',
        number: null,
        qrcode: qr.qrcode || null,
        error: status.error,
      })
    }

    return res.status(200).json({
      connected: true,
      connectionStatus: 'open',
      number: status.phone || null,
      qrcode: null,
    })
  }

  if (req.method === 'DELETE') {
    const result = await zapiService.disconnect()
    return res.status(result.success ? 200 : 500).json(result)
  }

  return res.status(405).end()
}
