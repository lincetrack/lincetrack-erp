import { useState, useEffect, useCallback } from 'react'
import Link from 'next/link'
import MainLayout from '@/components/Layout/MainLayout'
import { apiFetch } from '@/lib/apiFetch'
import AutomacaoCobrancaCard from '@/components/Configuracoes/AutomacaoCobrancaCard'
import SimuladorWhatsappCard from '@/components/Configuracoes/SimuladorWhatsappCard'

interface WhatsAppStatus {
  connected: boolean
  connectionStatus: string
  number?: string | null
  name?: string | null
  qrcode?: string | null
  error?: string | null
}

const STATUS_LABEL: Record<string, string> = {
  open: 'Conectado',
  disconnected: 'Desconectado',
  not_configured: 'Z-API nao configurado',
  error: 'Erro de conexao',
}

const STATUS_COLOR: Record<string, string> = {
  open: 'bg-green-100 text-green-800 border-green-200',
  disconnected: 'bg-red-100 text-red-800 border-red-200',
  not_configured: 'bg-yellow-100 text-yellow-800 border-yellow-200',
  error: 'bg-red-100 text-red-800 border-red-200',
}

const STATUS_DOT: Record<string, string> = {
  open: 'bg-green-500',
  disconnected: 'bg-red-500',
  not_configured: 'bg-yellow-500',
  error: 'bg-red-500',
}

export default function ConfiguracoesPage() {
  const [whatsapp, setWhatsapp] = useState<WhatsAppStatus | null>(null)
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [disconnecting, setDisconnecting] = useState(false)
  const [countdown, setCountdown] = useState(15)

  const fetchStatus = useCallback(async (silent = false) => {
    if (!silent) setLoading(true)
    setRefreshing(true)
    try {
      const res = await apiFetch('/api/whatsapp/status')
      const data = await res.json()
      setWhatsapp(data)
      setCountdown(15)
    } catch {
      setWhatsapp({ connected: false, connectionStatus: 'error', qrcode: null })
    } finally {
      setLoading(false)
      setRefreshing(false)
    }
  }, [])

  useEffect(() => {
    fetchStatus()
  }, [fetchStatus])

  // Auto-refresh a cada 15s quando desconectado (para atualizar QR Code)
  useEffect(() => {
    if (whatsapp?.connected || !whatsapp) return

    const interval = setInterval(() => {
      fetchStatus(true)
    }, 15000)

    const tick = setInterval(() => {
      setCountdown(prev => (prev <= 1 ? 15 : prev - 1))
    }, 1000)

    return () => {
      clearInterval(interval)
      clearInterval(tick)
    }
  }, [whatsapp, fetchStatus])

  const handleDisconnect = async () => {
    if (!confirm('Deseja desconectar o WhatsApp? Sera necessario escanear o QR Code novamente para reconectar.')) return
    setDisconnecting(true)
    try {
      await apiFetch('/api/whatsapp/status', { method: 'DELETE' })
      await fetchStatus()
    } finally {
      setDisconnecting(false)
    }
  }

  const statusKey = whatsapp?.connectionStatus || 'error'

  return (
    <MainLayout>
      <div className="space-y-6 max-w-3xl">
        <h1 className="text-3xl font-bold text-gray-800">Configuracoes</h1>

        {/* Card WhatsApp */}
        <div className="bg-white rounded-lg shadow-md overflow-hidden">
          <div className="px-6 py-4 border-b border-gray-100 flex items-center justify-between">
            <div className="flex items-center gap-3">
              <span className="text-2xl">📲</span>
              <div>
                <h2 className="text-lg font-semibold text-gray-800">WhatsApp Business</h2>
                <p className="text-sm text-gray-500">Envio de cobranças via Z-API</p>
              </div>
            </div>
            {!loading && (
              <span className={`flex items-center gap-2 px-3 py-1 rounded-full border text-sm font-medium ${STATUS_COLOR[statusKey] || STATUS_COLOR.error}`}>
                <span className={`w-2 h-2 rounded-full ${STATUS_DOT[statusKey] || 'bg-gray-400'}`} />
                {STATUS_LABEL[statusKey] || statusKey}
              </span>
            )}
          </div>

          <div className="p-6">
            {loading ? (
              <div className="flex items-center justify-center py-12">
                <div className="animate-spin rounded-full h-10 w-10 border-b-2 border-teal-600" />
              </div>
            ) : whatsapp?.connected ? (
              /* ===== CONECTADO ===== */
              <div className="space-y-5">
                <div className="flex items-center gap-4 p-4 bg-green-50 rounded-lg border border-green-200">
                  <div className="w-14 h-14 rounded-full bg-green-100 flex items-center justify-center text-3xl">
                    ✅
                  </div>
                  <div>
                    <p className="font-semibold text-green-800 text-lg">
                      WhatsApp conectado
                    </p>
                    {whatsapp.number && (
                      <p className="text-green-700 text-sm mt-1">
                        Numero: +{whatsapp.number}{whatsapp.name ? ` (${whatsapp.name})` : ''}
                      </p>
                    )}
                    <p className="text-green-600 text-xs mt-1">
                      Pronto para enviar cobranças via Z-API
                    </p>
                  </div>
                </div>

                <div className="bg-blue-50 border border-blue-100 rounded-lg p-4 text-sm text-blue-800">
                  <p className="font-medium mb-1">Como funciona</p>
                  <ul className="space-y-1 text-blue-700 list-disc list-inside">
                    <li>Acesse <strong>Faturas</strong> e use o botao <strong>📲</strong> para enviar cobrança individual</li>
                    <li>Faturas atrasadas exibem o botao em laranja para recobrança</li>
                    <li>Use <strong>📲 Disparar Cobranças</strong> para enviar a todos com vencimento hoje</li>
                  </ul>
                </div>

                <button
                  onClick={handleDisconnect}
                  disabled={disconnecting}
                  className="px-4 py-2 border border-red-300 text-red-600 rounded-lg hover:bg-red-50 transition-colors text-sm disabled:opacity-50"
                >
                  {disconnecting ? 'Desconectando...' : '🔌 Desconectar WhatsApp'}
                </button>
              </div>
            ) : statusKey === 'not_configured' ? (
              /* ===== NAO CONFIGURADO ===== */
              <div className="space-y-4">
                <div className="p-4 bg-yellow-50 border border-yellow-200 rounded-lg">
                  <p className="font-semibold text-yellow-800">Z-API nao configurado</p>
                  <p className="text-yellow-700 text-sm mt-2">
                    Para ativar o envio de cobranças via WhatsApp, configure as variaveis de ambiente na Vercel:
                  </p>
                  <div className="mt-3 bg-gray-800 text-green-400 p-3 rounded text-xs font-mono space-y-1">
                    <p>ZAPI_CHANNEL_ID=seu_id_canal</p>
                    <p>ZAPI_TOKEN=seu_token</p>
                  </div>
                  <p className="text-yellow-700 text-sm mt-3">
                    Essas credenciais estao no painel da Z-API apos criar sua instancia.
                  </p>
                </div>
              </div>
            ) : statusKey === 'error' ? (
              /* ===== ERRO AO CONSULTAR Z-API ===== */
              <div className="space-y-4">
                <div className="p-4 bg-red-50 border border-red-200 rounded-lg">
                  <p className="font-semibold text-red-800">Nao foi possivel consultar a Z-API</p>
                  <p className="text-red-700 text-sm mt-2">
                    Isso nao significa que o WhatsApp esteja desconectado. Verifique o ZAPI_TOKEN
                    (Secret Key do painel Omni → Seguranca), o ZAPI_CHANNEL_ID e a assinatura do canal.
                  </p>
                  {whatsapp?.error && (
                    <p className="mt-3 bg-white border border-red-100 rounded p-2 text-xs font-mono text-red-700 break-all">
                      {whatsapp.error}
                    </p>
                  )}
                </div>
                <button
                  onClick={() => fetchStatus()}
                  disabled={refreshing}
                  className="px-4 py-2 bg-teal-600 text-white rounded-lg hover:bg-teal-700 transition-colors text-sm disabled:opacity-50"
                >
                  {refreshing ? 'Verificando...' : '🔄 Tentar novamente'}
                </button>
              </div>
            ) : (
              /* ===== DESCONECTADO ===== */
              <div className="space-y-5">
                <div className="text-sm text-gray-600 bg-gray-50 border border-gray-200 rounded-lg p-4">
                  <p className="font-medium text-gray-700 mb-2">Como conectar</p>
                  <ol className="list-decimal list-inside space-y-1">
                    <li>Abra o <strong>WhatsApp Business</strong> no celular dedicado</li>
                    <li>Toque em <strong>Menu → Aparelhos conectados → Conectar um aparelho</strong></li>
                    <li>Escaneie o QR Code abaixo (ou conecte pelo painel da Z-API)</li>
                  </ol>
                </div>

                {whatsapp?.qrcode ? (
                  <div className="flex flex-col items-center gap-3">
                    <img
                      src={whatsapp.qrcode}
                      alt="QR Code WhatsApp"
                      className="w-56 h-56 border-4 border-gray-200 rounded-xl"
                    />
                    <div className="flex items-center gap-2 text-sm text-gray-500">
                      <div className="w-2 h-2 rounded-full bg-yellow-500 animate-pulse" />
                      Atualizando em {countdown}s
                      <button
                        onClick={() => fetchStatus()}
                        disabled={refreshing}
                        className="ml-2 text-teal-600 hover:text-teal-700 underline disabled:opacity-50"
                      >
                        {refreshing ? 'Atualizando...' : 'Atualizar agora'}
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-col items-center gap-3 py-6">
                    <p className="text-gray-500 text-sm">Conecte o WhatsApp pelo painel da Z-API ou aguarde o QR Code</p>
                    {whatsapp?.error && (
                      <p className="text-xs text-red-600 font-mono break-all text-center">{whatsapp.error}</p>
                    )}
                    <button
                      onClick={() => fetchStatus()}
                      disabled={refreshing}
                      className="px-4 py-2 bg-teal-600 text-white rounded-lg hover:bg-teal-700 transition-colors text-sm disabled:opacity-50"
                    >
                      {refreshing ? 'Carregando...' : '🔄 Atualizar Status'}
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Card Cobranca Automatica */}
        <AutomacaoCobrancaCard />

        {/* Simulador de envios do WhatsApp */}
        <SimuladorWhatsappCard />

        {/* Card Fiscal / NFS-e */}
        <div className="bg-white rounded-lg shadow-md overflow-hidden">
          <div className="px-6 py-4 flex items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <span className="text-2xl">🧾</span>
              <div>
                <h2 className="text-lg font-semibold text-gray-800">Fiscal / NFS-e</h2>
                <p className="text-sm text-gray-500">Prestador, certificado digital, serviço e emissão de notas</p>
              </div>
            </div>
            <Link
              href="/configuracoes/fiscal"
              className="px-4 py-2 bg-teal-600 text-white rounded-lg hover:bg-teal-700 transition-colors text-sm whitespace-nowrap"
            >
              Configurar
            </Link>
          </div>
        </div>

        {/* Card Informacoes do Sistema */}
        <div className="bg-white rounded-lg shadow-md overflow-hidden">
          <div className="px-6 py-4 border-b border-gray-100">
            <h2 className="text-lg font-semibold text-gray-800">Informacoes do Sistema</h2>
          </div>
          <div className="p-6">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
              <div>
                <p className="text-gray-500 text-xs uppercase tracking-wider mb-1">Provedor WhatsApp</p>
                <p className="font-mono text-gray-800 bg-gray-50 px-3 py-2 rounded border text-xs">
                  Z-API
                </p>
              </div>
              <div>
                <p className="text-gray-500 text-xs uppercase tracking-wider mb-1">Status</p>
                <p className="font-mono text-gray-800 bg-gray-50 px-3 py-2 rounded border text-xs">
                  {STATUS_LABEL[statusKey] || statusKey}
                </p>
              </div>
            </div>
            <p className="text-xs text-gray-400 mt-4">
              Configure <code>ZAPI_CHANNEL_ID</code> e <code>ZAPI_TOKEN</code> nas variaveis de ambiente da Vercel.
            </p>
          </div>
        </div>
      </div>
    </MainLayout>
  )
}
