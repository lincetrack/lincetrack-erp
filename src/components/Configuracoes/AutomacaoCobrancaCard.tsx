import { useState, useEffect, useCallback } from 'react'
import { apiFetch } from '@/lib/apiFetch'
import { formatDate } from '@/utils/formatters'

interface AutomacaoConfig {
  instalado: boolean
  ativo?: boolean
  data_inicio?: string
  dias_recobranca?: number
  dias_antes_cobranca?: number
  antecipadaDisponivel?: boolean
  limite_diario?: number
  limiteDisponivel?: boolean
  hoje?: string
  domingo?: boolean
  pendentes?: {
    cobranca: number
    recobranca: number
    faixaCobranca: { de: string; ate: string } | null
    faixaRecobranca: { de: string; ate: string } | null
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

  const [diasAntes, setDiasAntes] = useState('0')
  const [okDias, setOkDias] = useState(false)
  useEffect(() => {
    if (config?.dias_antes_cobranca != null) setDiasAntes(String(config.dias_antes_cobranca))
  }, [config?.dias_antes_cobranca])

  const salvar = async (corpo: Record<string, unknown>) => {
    const res = await apiFetch('/api/automacao/config', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(corpo),
    })
    const data = await res.json()
    if (!res.ok) throw new Error(data.error || 'Erro ao salvar')
    setConfig(data)
  }

  const salvarDiasAntes = async () => {
    const n = Number(diasAntes)
    if (!Number.isInteger(n) || n < 0 || n > 15) {
      setErroDias('Informe de 0 a 15 dias.')
      return
    }
    setSaving(true)
    setErroDias(null)
    setOkDias(false)
    try {
      await salvar({ dias_antes_cobranca: n })
      setOkDias(true)
    } catch (e) {
      setErroDias(e instanceof Error ? e.message : 'Erro ao salvar')
    } finally {
      setSaving(false)
    }
  }
  const [erroDias, setErroDias] = useState<string | null>(null)

  const [limite, setLimite] = useState('250')
  const [okLimite, setOkLimite] = useState(false)
  const [erroLimite, setErroLimite] = useState<string | null>(null)
  useEffect(() => {
    if (config?.limite_diario != null) setLimite(String(config.limite_diario))
  }, [config?.limite_diario])

  const salvarLimite = async () => {
    const n = Number(limite)
    if (!Number.isInteger(n) || n < 1 || n > 1000) {
      setErroLimite('Informe de 1 a 1000 clientes.')
      return
    }
    setSaving(true)
    setErroLimite(null)
    setOkLimite(false)
    try {
      await salvar({ limite_diario: n })
      setOkLimite(true)
    } catch (e) {
      setErroLimite(e instanceof Error ? e.message : 'Erro ao salvar')
    } finally {
      setSaving(false)
    }
  }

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
      await salvar({ ativo: novo })
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Erro ao salvar')
    } finally {
      setSaving(false)
    }
  }

  const dias = config?.dias_recobranca ?? 4
  const antes = config?.dias_antes_cobranca ?? 0
  const faixa = (f?: { de: string; ate: string } | null) =>
    f ? (f.de === f.ate ? formatDate(f.de) : `${formatDate(f.de)} a ${formatDate(f.ate)}`) : ''

  return (
    <div className="bg-white rounded-lg shadow-md overflow-hidden">
      <div className="px-6 py-4 border-b border-gray-100 flex items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <span className="text-2xl">⏰</span>
          <div>
            <h2 className="text-lg font-semibold text-gray-800">Cobrança Automática</h2>
            <p className="text-sm text-gray-500">Envio diário via WhatsApp, das 08:00 às 12:00, em ritmo humano</p>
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
                <li>
                  {antes > 0 ? (
                    <><strong>{antes} dia{antes > 1 ? 's' : ''} antes do vencimento:</strong> mensagem de cobrança (com a data de vencimento no texto)</>
                  ) : (
                    <><strong>No dia do vencimento:</strong> mensagem de cobrança</>
                  )}
                </li>
                <li><strong>{dias} dias depois</strong> do vencimento, se não estiver paga: mensagem de recobrança</li>
                <li>Domingo não envia nada: o que cairia no domingo vai na segunda-feira</li>
                <li>
                  Se uma mensagem não sair no dia (WhatsApp desconectado, muitos clientes no mesmo dia), ela é
                  enviada nos dias seguintes: a cobrança até a véspera da recobrança; a recobrança por mais 3 dias
                </li>
                <li>Depois disso a cobrança fica com o financeiro</li>
                <li>
                  Ritmo humano para proteger o número: 1 cliente por vez, com intervalos aleatórios (nunca menos de 40 s
                  entre clientes), até ~240 por dia e no máximo <strong>{config.limite_diario ?? 250}</strong> por dia
                </li>
                <li>Faturas pagas não recebem mensagem</li>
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

            <div className="p-4 border rounded-lg space-y-2">
              <label className="block text-sm font-medium text-gray-700" htmlFor="dias-antes">
                Enviar a cobrança quantos dias antes do vencimento?
              </label>
              <div className="flex flex-wrap items-center gap-3">
                <input
                  id="dias-antes"
                  type="number"
                  min={0}
                  max={15}
                  value={diasAntes}
                  disabled={!config.antecipadaDisponivel || saving}
                  onChange={e => { setDiasAntes(e.target.value.replace(/\D/g, '')); setOkDias(false) }}
                  className="w-24 px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-500 disabled:bg-gray-100"
                />
                <span className="text-sm text-gray-600">dia(s) — 0 = no dia do vencimento</span>
                <button
                  onClick={salvarDiasAntes}
                  disabled={!config.antecipadaDisponivel || saving || Number(diasAntes) === antes}
                  className="px-3 py-2 rounded-lg text-sm bg-teal-600 text-white hover:bg-teal-700 disabled:opacity-50"
                >
                  {saving ? 'Salvando...' : 'Salvar'}
                </button>
                {okDias && <span className="text-sm text-green-700">✓ Salvo</span>}
              </div>
              <p className="text-xs text-gray-500">
                Ex.: com 2, a fatura que vence no dia 10 recebe a cobrança no dia 08. A recobrança continua {dias} dias
                depois do vencimento.
              </p>
              {!config.antecipadaDisponivel && (
                <p className="text-xs text-yellow-700">
                  Para habilitar, rode <code>supabase-migration-cobranca-antecipada.sql</code> no SQL Editor do Supabase.
                </p>
              )}
              {erroDias && <p className="text-sm text-red-600">{erroDias}</p>}
            </div>

            <div className="p-4 border rounded-lg space-y-2">
              <label className="block text-sm font-medium text-gray-700" htmlFor="limite-diario">
                Limite diário de clientes (proteção do número)
              </label>
              <div className="flex flex-wrap items-center gap-3">
                <input
                  id="limite-diario"
                  type="number"
                  min={1}
                  max={1000}
                  value={limite}
                  disabled={!config.limiteDisponivel || saving}
                  onChange={e => { setLimite(e.target.value.replace(/\D/g, '')); setOkLimite(false) }}
                  className="w-28 px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-500 disabled:bg-gray-100"
                />
                <span className="text-sm text-gray-600">clientes por dia</span>
                <button
                  onClick={salvarLimite}
                  disabled={!config.limiteDisponivel || saving || Number(limite) === config.limite_diario}
                  className="px-3 py-2 rounded-lg text-sm bg-teal-600 text-white hover:bg-teal-700 disabled:opacity-50"
                >
                  {saving ? 'Salvando...' : 'Salvar'}
                </button>
                {okLimite && <span className="text-sm text-green-700">✓ Salvo</span>}
              </div>
              <p className="text-xs text-gray-500">
                Número novo: comece com ~30 por dia e aumente aos poucos ao longo de algumas semanas. Número antigo, que já
                conversa com os clientes: 250 é seguro. O que passar do limite sai nos dias seguintes.
              </p>
              {!config.limiteDisponivel && (
                <p className="text-xs text-yellow-700">
                  Para habilitar, rode <code>supabase-migration-whatsapp-limite-diario.sql</code> no SQL Editor do Supabase.
                </p>
              )}
              {erroLimite && <p className="text-sm text-red-600">{erroLimite}</p>}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-sm">
              <div className="p-3 bg-gray-50 border rounded-lg">
                <p className="text-gray-500 text-xs uppercase tracking-wider">Cobranças a enviar hoje</p>
                <p className="text-2xl font-semibold text-gray-800 mt-1">{config.pendentes?.cobranca ?? 0}</p>
                {!!config.pendentes?.faixaCobranca && (
                  <p className="text-xs text-gray-500 mt-1">vencimentos {faixa(config.pendentes.faixaCobranca)}</p>
                )}
              </div>
              <div className="p-3 bg-gray-50 border rounded-lg">
                <p className="text-gray-500 text-xs uppercase tracking-wider">Recobranças a enviar hoje</p>
                <p className="text-2xl font-semibold text-gray-800 mt-1">{config.pendentes?.recobranca ?? 0}</p>
                {!!config.pendentes?.faixaRecobranca && (
                  <p className="text-xs text-gray-500 mt-1">vencidas em {faixa(config.pendentes.faixaRecobranca)}</p>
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
