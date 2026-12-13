import { useState, useEffect, useCallback } from 'react'
import { apiFetch } from '@/lib/apiFetch'
import { formatDate } from '@/utils/formatters'

interface AutomacaoConfig {
  instalado: boolean
  ativo?: boolean
  data_inicio?: string
  dias_recobranca?: number
  hoje?: string
  domingo?: boolean
  pendentes?: {
    cobranca: number
    recobranca: number
    vencimentosCobranca: string[]
    vencimentosRecobranca: string[]
  }
  enviadosHoje?: number
}

export default function AutomacaoCobrancaCard() {
  const [config, setConfig] = useState<AutomacaoConfig | null>(null)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [erro, setErro] = useState<string | null>(null)

  const carregar = useCallback(async () => {
    setLoading(true)
    setErro(null)
    try {
      const res = await apiFetch('/api/automacao/config')
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'Erro ao carregar')
      setConfig(data)
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Erro ao carregar')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    carregar()
  }, [carregar])

  const alternar = async () => {
    if (!config) return
    const novo = !config.ativo
    const msg = novo
      ? 'Ativar a cobrança automática via WhatsApp?'
      : 'Pausar a cobrança automática? Nenhuma mensagem automática será enviada até reativar.'
    if (!confirm(msg)) return

    setSaving(true)
    setErro(null)
    try {
      const res = await apiFetch('/api/automacao/config', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ativo: novo }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'Erro ao salvar')
      setConfig(data)
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Erro ao salvar')
    } finally {
      setSaving(false)
    }
  }

  const dias = config?.dias_recobranca ?? 4

  return (
    <div className="bg-white rounded-lg shadow-md overflow-hidden">
      <div className="px-6 py-4 border-b border-gray-100 flex items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <span className="text-2xl">⏰</span>
          <div>
            <h2 className="text-lg font-semibold text-gray-800">Cobrança Automática</h2>
            <p className="text-sm text-gray-500">Envio diário via WhatsApp, das 08:00 às 12:00</p>
          </div>
        </div>
        {!loading && config?.instalado && (
          <span
            className={`flex items-center gap-2 px-3 py-1 rounded-full border text-sm font-medium ${
              config.ativo
                ? 'bg-green-100 text-green-800 border-green-200'
                : 'bg-gray-100 text-gray-700 border-gray-200'
            }`}
          >
            <span className={`w-2 h-2 rounded-full ${config.ativo ? 'bg-green-500' : 'bg-gray-400'}`} />
            {config.ativo ? 'Ativa' : 'Pausada'}
          </span>
        )}
      </div>

      <div className="p-6 space-y-5">
        {loading ? (
          <div className="flex items-center justify-center py-8">
            <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-teal-600" />
          </div>
        ) : erro ? (
          <div className="p-4 bg-red-50 border border-red-200 rounded-lg text-sm text-red-700">
            {erro}
            <button onClick={carregar} className="ml-3 underline">Tentar novamente</button>
          </div>
        ) : !config?.instalado ? (
          <div className="p-4 bg-yellow-50 border border-yellow-200 rounded-lg text-sm text-yellow-800">
            Automação ainda não instalada no banco. Execute <code>supabase-migration-cobranca-automatica.sql</code> no
            SQL Editor do Supabase.
          </div>
        ) : (
          <>
            <div className="bg-blue-50 border border-blue-100 rounded-lg p-4 text-sm text-blue-800">
              <p className="font-medium mb-1">Como funciona</p>
              <ul className="space-y-1 text-blue-700 list-disc list-inside">
                <li><strong>No dia do vencimento:</strong> mensagem de cobrança</li>
                <li>Vencimento no <strong>domingo</strong>: a cobrança vai na segunda-feira (domingo não envia nada)</li>
                <li><strong>{dias} dias depois</strong>, se não estiver paga: mensagem de recobrança</li>
                <li>Depois disso a cobrança fica com o financeiro</li>
                <li>Um cliente a cada ~2 minutos; faturas pagas não recebem mensagem</li>
                <li>
                  Vale para faturas com vencimento a partir de{' '}
                  <strong>{config.data_inicio ? formatDate(config.data_inicio) : '-'}</strong>
                </li>
              </ul>
            </div>

            {config.domingo && (
              <div className="p-3 bg-gray-50 border rounded-lg text-sm text-gray-600">
                Hoje é domingo — nenhuma mensagem automática é enviada. Os envios de hoje vão na segunda-feira.
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-sm">
              <div className="p-3 bg-gray-50 border rounded-lg">
                <p className="text-gray-500 text-xs uppercase tracking-wider">Cobranças a enviar hoje</p>
                <p className="text-2xl font-semibold text-gray-800 mt-1">{config.pendentes?.cobranca ?? 0}</p>
              </div>
              <div className="p-3 bg-gray-50 border rounded-lg">
                <p className="text-gray-500 text-xs uppercase tracking-wider">Recobranças a enviar hoje</p>
                <p className="text-2xl font-semibold text-gray-800 mt-1">{config.pendentes?.recobranca ?? 0}</p>
                {!!config.pendentes?.vencimentosRecobranca?.length && (
                  <p className="text-xs text-gray-500 mt-1">
                    vencidas em {config.pendentes.vencimentosRecobranca.map(formatDate).join(' e ')}
                  </p>
                )}
              </div>
              <div className="p-3 bg-gray-50 border rounded-lg">
                <p className="text-gray-500 text-xs uppercase tracking-wider">Enviadas hoje (automático)</p>
                <p className="text-2xl font-semibold text-gray-800 mt-1">{config.enviadosHoje ?? 0}</p>
              </div>
            </div>

            <div className="flex items-center gap-3">
              <button
                onClick={alternar}
                disabled={saving}
                className={`px-4 py-2 rounded-lg text-sm transition-colors disabled:opacity-50 ${
                  config.ativo
                    ? 'border border-red-300 text-red-600 hover:bg-red-50'
                    : 'bg-teal-600 text-white hover:bg-teal-700'
                }`}
              >
                {saving ? 'Salvando...' : config.ativo ? '⏸ Pausar automação' : '▶ Ativar automação'}
              </button>
              <button onClick={carregar} className="text-sm text-teal-600 hover:text-teal-700 underline">
                Atualizar
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  )
}
