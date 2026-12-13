import { useEffect, useState } from 'react'
import { apiFetch } from '@/lib/apiFetch'
import { formatPhone } from '@/utils/formatters'

type Cenario = 'cobranca' | 'recobranca' | 'nfse'

const CENARIOS: { id: Cenario; icone: string; titulo: string; descricao: string }[] = [
  {
    id: 'cobranca',
    icone: '💰',
    titulo: 'Cobrança',
    descricao: 'Mensagem de cobrança + Pix Copia e Cola de R$ 0,01 (2 mensagens, igual ao envio real).',
  },
  {
    id: 'recobranca',
    icone: '⚠️',
    titulo: 'Recobrança',
    descricao: 'Mensagem de atraso + Pix Copia e Cola de R$ 0,01 (2 mensagens, igual ao envio real).',
  },
  {
    id: 'nfse',
    icone: '🧾',
    titulo: 'Nota fiscal',
    descricao: 'PDF de uma NFS-e fictícia com a mensagem ao cliente na mesma mensagem (legenda do arquivo).',
  },
]

const CHAVE_TELEFONE = 'simulador-whatsapp-telefone'

interface Resultado {
  ok: boolean
  texto: string
}

/**
 * Simulador de envios do WhatsApp (Z-API): dispara os 3 tipos de mensagem com
 * dados fictícios para um número informado. Não altera faturas nem os logs.
 */
export default function SimuladorWhatsappCard() {
  const [telefone, setTelefone] = useState('')
  const [enviando, setEnviando] = useState<Cenario | null>(null)
  const [resultados, setResultados] = useState<Partial<Record<Cenario, Resultado>>>({})

  useEffect(() => {
    const salvo = localStorage.getItem(CHAVE_TELEFONE)
    if (salvo) setTelefone(salvo)
  }, [])

  const digitos = telefone.replace(/\D/g, '')
  const valido = digitos.length >= 10 && digitos.length <= 13

  const simular = async (cenario: Cenario) => {
    if (!valido || enviando) return
    localStorage.setItem(CHAVE_TELEFONE, telefone)
    setEnviando(cenario)
    setResultados(r => ({ ...r, [cenario]: undefined }))
    try {
      const resp = await apiFetch('/api/whatsapp/simulador', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ cenario, telefone: digitos }),
      })
      const data = await resp.json().catch(() => ({}))
      setResultados(r => ({
        ...r,
        [cenario]: resp.ok
          ? { ok: true, texto: `Enviado: ${(data.enviadas || []).join(' + ')}` }
          : { ok: false, texto: data.error || `Erro HTTP ${resp.status}` },
      }))
    } catch (e) {
      setResultados(r => ({ ...r, [cenario]: { ok: false, texto: e instanceof Error ? e.message : 'Erro de rede' } }))
    } finally {
      setEnviando(null)
    }
  }

  return (
    <div className="bg-white rounded-lg shadow-md overflow-hidden">
      <div className="px-6 py-4 border-b border-gray-100 flex items-center gap-3">
        <span className="text-2xl">🧪</span>
        <div>
          <h2 className="text-lg font-semibold text-gray-800">Simulador de envios do WhatsApp</h2>
          <p className="text-sm text-gray-500">
            Envia mensagens de teste com dados fictícios para validar a Z-API. Não altera faturas nem o histórico de envios.
          </p>
        </div>
      </div>

      <div className="p-6 space-y-5">
        <div className="max-w-sm">
          <label className="block text-sm font-medium text-gray-700 mb-2">WhatsApp que vai receber os testes</label>
          <input
            type="tel"
            inputMode="numeric"
            placeholder="(44) 99999-9999"
            value={telefone}
            onChange={(e) => setTelefone(e.target.value)}
            onBlur={() => valido && setTelefone(formatPhone(digitos))}
            className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-primary-500"
          />
          <p className="mt-1 text-xs text-gray-500">Com DDD. O número fica salvo neste navegador para os próximos testes.</p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {CENARIOS.map(c => {
            const res = resultados[c.id]
            return (
              <div key={c.id} className="border border-gray-200 rounded-lg p-4 flex flex-col gap-3">
                <div>
                  <p className="font-semibold text-gray-800">
                    {c.icone} Cenário: {c.titulo}
                  </p>
                  <p className="text-sm text-gray-500 mt-1">{c.descricao}</p>
                </div>
                <button
                  onClick={() => simular(c.id)}
                  disabled={!valido || !!enviando}
                  className="mt-auto bg-primary-600 hover:bg-primary-700 disabled:bg-primary-300 text-white px-4 py-2 rounded-lg transition-colors"
                >
                  {enviando === c.id ? 'Enviando...' : 'Enviar teste'}
                </button>
                {res && (
                  <p className={`text-sm ${res.ok ? 'text-green-700' : 'text-red-600'}`}>
                    {res.ok ? '✓ ' : '✗ '}
                    {res.texto}
                  </p>
                )}
              </div>
            )
          })}
        </div>

        <p className="text-xs text-gray-500">
          Os Pix de teste são de R$ 0,01 e caem na conta real da empresa se forem pagos. O PDF da nota é fictício e sai
          marcado como &quot;SEM VALIDADE JURÍDICA&quot;.
        </p>
      </div>
    </div>
  )
}
