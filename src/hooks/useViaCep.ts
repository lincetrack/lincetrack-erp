import { useRef, useState } from 'react'
import { Cliente } from '@/types'
import { somenteDigitos } from '@/utils/documento'

type CamposEndereco = Pick<Cliente, 'endereco' | 'bairro' | 'cidade' | 'estado'>

// Consulta o ViaCEP no navegador e preenche os campos de endereço vazios.
// Sempre atualiza o código IBGE do município.
export function useViaCep(
  form: Partial<CamposEndereco>,
  onChange: (patch: Partial<Cliente>) => void
) {
  const [mensagem, setMensagem] = useState<string | null>(null)
  const [buscando, setBuscando] = useState(false)
  const ultimoCep = useRef('')

  const buscar = async (cepBruto: string | undefined) => {
    const cep = somenteDigitos(cepBruto)
    if (cep.length !== 8) {
      setMensagem(null)
      return
    }
    if (cep === ultimoCep.current) return
    ultimoCep.current = cep

    setBuscando(true)
    setMensagem(null)
    try {
      const resp = await fetch(`https://viacep.com.br/ws/${cep}/json/`)
      if (!resp.ok) throw new Error('ViaCEP indisponível')
      const dados = await resp.json()
      if (dados.erro) {
        setMensagem('CEP não encontrado. Preencha o endereço manualmente.')
        return
      }
      const patch: Partial<Cliente> = { codigo_ibge: dados.ibge || null }
      if (!form.endereco && dados.logradouro) patch.endereco = dados.logradouro
      if (!form.bairro && dados.bairro) patch.bairro = dados.bairro
      if (!form.cidade && dados.localidade) patch.cidade = dados.localidade
      if (dados.uf) patch.estado = dados.uf
      onChange(patch)
    } catch {
      ultimoCep.current = ''
      setMensagem('Não foi possível consultar o CEP agora. Preencha o endereço manualmente.')
    } finally {
      setBuscando(false)
    }
  }

  return { buscar, mensagem, buscando }
}
