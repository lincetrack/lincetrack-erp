import { Cliente } from '@/types'
import { somenteDigitos, tipoDocumento } from '@/utils/documento'

const inputClass =
  'w-full px-3 py-2 text-sm border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-primary-500'

interface CamposEnderecoNfseProps {
  form: Partial<Cliente>
  onChange: (patch: Partial<Cliente>) => void
  mensagemCep?: string | null
  buscandoCep?: boolean
}

// Número, Complemento e Código IBGE (preenchido automaticamente pelo CEP)
export function CamposEnderecoNfse({ form, onChange, mensagemCep, buscandoCep }: CamposEnderecoNfseProps) {
  return (
    <>
      <div>
        <label className="block text-sm font-medium text-gray-700 mb-1">Número</label>
        <input
          type="text"
          value={form.numero || ''}
          onChange={(e) => onChange({ numero: e.target.value })}
          maxLength={20}
          className={inputClass}
          placeholder="Ex: 123 ou S/N"
        />
      </div>

      <div>
        <label className="block text-sm font-medium text-gray-700 mb-1">Complemento</label>
        <input
          type="text"
          value={form.complemento || ''}
          onChange={(e) => onChange({ complemento: e.target.value })}
          maxLength={100}
          className={inputClass}
        />
      </div>

      <div>
        <label className="block text-sm font-medium text-gray-700 mb-1">Código IBGE</label>
        <input
          type="text"
          value={form.codigo_ibge || ''}
          readOnly
          className={`${inputClass} bg-gray-100 text-gray-600`}
          placeholder={buscandoCep ? 'Buscando...' : 'Preenchido pelo CEP'}
        />
      </div>

      {mensagemCep && (
        <p className="sm:col-span-2 md:col-span-2 text-xs text-amber-600">{mensagemCep}</p>
      )}
    </>
  )
}

// Aviso não bloqueante quando o CPF/CNPJ não é válido
export function AvisoDocumento({ documento, outrosCadastros = [] }: { documento?: string; outrosCadastros?: string[] }) {
  if (!documento || somenteDigitos(documento).length === 0) return null
  return (
    <>
      {!tipoDocumento(documento) && (
        <p className="text-xs text-amber-600 mt-1">
          CPF/CNPJ inválido. A NFS-e não poderá ser emitida até corrigir.
        </p>
      )}
      {outrosCadastros.length > 0 && (
        <p className="text-xs text-blue-700 mt-1">
          ℹ️ Este CPF/CNPJ já está em outro cadastro: <strong>{outrosCadastros.join(', ')}</strong>. É permitido — use um nome
          que diferencie os cadastros (ex.: &quot;Empresa X - Frota 2&quot;).
        </p>
      )}
    </>
  )
}
