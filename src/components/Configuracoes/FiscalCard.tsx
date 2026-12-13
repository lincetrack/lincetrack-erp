import { ReactNode, useState } from 'react'

export const inputCls =
  'w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-teal-500 disabled:bg-gray-50 disabled:text-gray-500'

export function Campo({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="block text-sm">
      <span className="block text-gray-700 font-medium mb-1">{label}</span>
      {children}
      {hint && <span className="block text-xs text-gray-500 mt-1">{hint}</span>}
    </label>
  )
}

/** Percentual com vírgula decimal: número -> texto e texto -> número (vazio = null). */
export function pctParaTexto(n: number | null | undefined): string {
  return n === null || n === undefined ? '' : String(n).replace('.', ',')
}
export function textoParaPct(s: string): number | null {
  const t = s.trim().replace(',', '.')
  if (!t) return null
  const n = Number(t)
  return Number.isFinite(n) ? n : NaN
}

/** Controla estado de salvamento + feedback de um card. */
export function useSalvar() {
  const [saving, setSaving] = useState(false)
  const [erro, setErro] = useState<string | null>(null)
  const [ok, setOk] = useState<string | null>(null)

  const executar = async (fn: () => Promise<void>, msgOk = 'Salvo com sucesso.') => {
    setSaving(true)
    setErro(null)
    setOk(null)
    try {
      await fn()
      setOk(msgOk)
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Erro ao salvar')
    } finally {
      setSaving(false)
    }
  }
  return { saving, erro, ok, executar, setErro, setOk }
}

export function Feedback({ erro, ok }: { erro: string | null; ok: string | null }) {
  if (erro) {
    return <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-sm text-red-700">{erro}</div>
  }
  if (ok) {
    return <div className="p-3 bg-green-50 border border-green-200 rounded-lg text-sm text-green-700">{ok}</div>
  }
  return null
}

interface FiscalCardProps {
  icone: string
  titulo: string
  subtitulo?: string
  badge?: ReactNode
  children: ReactNode
}

export default function FiscalCard({ icone, titulo, subtitulo, badge, children }: FiscalCardProps) {
  return (
    <div className="bg-white rounded-lg shadow-md overflow-hidden">
      <div className="px-6 py-4 border-b border-gray-100 flex items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <span className="text-2xl">{icone}</span>
          <div>
            <h2 className="text-lg font-semibold text-gray-800">{titulo}</h2>
            {subtitulo && <p className="text-sm text-gray-500">{subtitulo}</p>}
          </div>
        </div>
        {badge}
      </div>
      <div className="p-6 space-y-4">{children}</div>
    </div>
  )
}

export function BotaoSalvar({ saving, label = 'Salvar' }: { saving: boolean; label?: string }) {
  return (
    <button
      type="submit"
      disabled={saving}
      className="px-4 py-2 bg-teal-600 text-white rounded-lg hover:bg-teal-700 transition-colors text-sm disabled:opacity-50"
    >
      {saving ? 'Salvando...' : label}
    </button>
  )
}
