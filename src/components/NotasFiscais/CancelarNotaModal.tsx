import { useState } from 'react'
import { cancelarNota, NfseApiError, NfseLista } from '@/services/nfseService'
import { formatCurrency } from '@/utils/formatters'

interface Props {
  nota: NfseLista
  onClose: () => void
  onCancelada: (nota: NfseLista) => void
}

const MOTIVOS: { codigo: 1 | 2 | 9; nome: string }[] = [
  { codigo: 1, nome: 'Erro na emissão' },
  { codigo: 2, nome: 'Serviço não prestado' },
  { codigo: 9, nome: 'Outros' },
]

export default function CancelarNotaModal({ nota, onClose, onCancelada }: Props) {
  const [codigo, setCodigo] = useState<1 | 2 | 9>(1)
  const [justificativa, setJustificativa] = useState('')
  const [enviando, setEnviando] = useState(false)
  const [erro, setErro] = useState<string | null>(null)

  const tamanho = justificativa.trim().length
  const valida = tamanho >= 15 && tamanho <= 255

  const confirmar = async () => {
    if (!valida) return
    setEnviando(true)
    setErro(null)
    try {
      const r = await cancelarNota(nota.id, codigo, justificativa.trim())
      onCancelada(r.nota)
    } catch (e) {
      const det = e instanceof NfseApiError && e.detalhes.length ? `: ${e.detalhes.join('; ')}` : ''
      setErro((e instanceof Error ? e.message : 'Erro ao cancelar') + det)
    } finally {
      setEnviando(false)
    }
  }

  return (
    <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
      <div className="bg-white rounded-lg shadow-xl w-full max-w-md p-6 max-h-[90vh] overflow-y-auto">
        <h2 className="text-2xl font-bold text-gray-800 mb-1">Cancelar NFS-e</h2>
        <p className="text-sm text-gray-600 mb-4">
          Nº {nota.numero_nfse} · {nota.tomador_nome} · {formatCurrency(nota.valor_servico)}
        </p>

        <div className="p-3 mb-4 bg-red-50 border border-red-200 rounded-lg text-sm text-red-700">
          ⚠️ O cancelamento é enviado ao governo (Portal Nacional da NFS-e) e é <strong>irreversível</strong>.
          Para emitir novamente será necessária uma nova nota.
        </div>

        <div className="space-y-4">
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Motivo *</label>
            <select
              value={codigo}
              onChange={(e) => setCodigo(Number(e.target.value) as 1 | 2 | 9)}
              className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-primary-500 bg-white"
            >
              {MOTIVOS.map(m => (
                <option key={m.codigo} value={m.codigo}>{m.nome}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Justificativa *</label>
            <textarea
              value={justificativa}
              onChange={(e) => setJustificativa(e.target.value)}
              maxLength={255}
              rows={4}
              className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-primary-500"
              placeholder="Descreva o motivo do cancelamento (mínimo 15 caracteres)..."
            />
            <p className={`text-xs mt-1 ${valida ? 'text-gray-500' : 'text-red-600'}`}>
              {tamanho}/255 caracteres (mínimo 15)
            </p>
          </div>
          {erro && <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-sm text-red-700">{erro}</div>}
        </div>

        <div className="flex gap-3 mt-6">
          <button
            onClick={onClose}
            disabled={enviando}
            className="flex-1 px-4 py-2 border border-gray-300 rounded-lg text-gray-700 hover:bg-gray-50 transition-colors"
          >
            Voltar
          </button>
          <button
            onClick={confirmar}
            disabled={!valida || enviando}
            className="flex-1 px-4 py-2 bg-red-600 text-white rounded-lg hover:bg-red-700 disabled:bg-red-300 transition-colors"
          >
            {enviando ? '⏳ Cancelando...' : 'Cancelar NFS-e'}
          </button>
        </div>
      </div>
    </div>
  )
}
