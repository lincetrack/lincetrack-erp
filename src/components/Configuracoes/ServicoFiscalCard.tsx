import { FormEvent, useCallback, useEffect, useState } from 'react'
import FiscalCard, { BotaoSalvar, Campo, Feedback, inputCls, pctParaTexto, textoParaPct, useSalvar } from './FiscalCard'
import { listarServicos, salvarConfig, salvarServico } from '@/services/nfseService'
import type { NfseServico } from '@/types'

interface Props {
  servicoPadraoId: string | null
  onAtualizar: () => void | Promise<void>
}

const NOVO = '__novo__'

interface Form {
  nome: string
  ctrib_nac: string
  item_lc116: string
  ctrib_mun: string
  nbs: string
  aliquota_iss: string
  iss_retido: boolean
  descricao_padrao: string
  ativo: boolean
}

const FORM_VAZIO: Form = {
  nome: '',
  ctrib_nac: '',
  item_lc116: '',
  ctrib_mun: '',
  nbs: '',
  aliquota_iss: '',
  iss_retido: false,
  descricao_padrao: '',
  ativo: true,
}

function paraForm(s: NfseServico): Form {
  return {
    nome: s.nome,
    ctrib_nac: s.ctrib_nac,
    item_lc116: s.item_lc116 ?? '',
    ctrib_mun: s.ctrib_mun ?? '',
    nbs: s.nbs ?? '',
    aliquota_iss: pctParaTexto(s.aliquota_iss),
    iss_retido: s.iss_retido,
    descricao_padrao: s.descricao_padrao ?? '',
    ativo: s.ativo,
  }
}

export default function ServicoFiscalCard({ servicoPadraoId, onAtualizar }: Props) {
  const [servicos, setServicos] = useState<NfseServico[]>([])
  const [loading, setLoading] = useState(true)
  const [erroLista, setErroLista] = useState<string | null>(null)
  const [selecionado, setSelecionado] = useState<string>(servicoPadraoId ?? NOVO)
  const [form, setForm] = useState<Form>(FORM_VAZIO)
  const [definirPadrao, setDefinirPadrao] = useState(true)
  const { saving, erro, ok, executar, setErro, setOk } = useSalvar()

  const carregar = useCallback(async () => {
    setLoading(true)
    setErroLista(null)
    try {
      setServicos(await listarServicos())
    } catch (e) {
      setErroLista(e instanceof Error ? e.message : 'Erro ao carregar serviços')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    carregar()
  }, [carregar])

  // Sincroniza o formulário quando a seleção ou a lista muda
  useEffect(() => {
    const s = servicos.find(x => x.id === selecionado)
    setForm(s ? paraForm(s) : FORM_VAZIO)
    setDefinirPadrao(!s || s.id === servicoPadraoId || !servicoPadraoId)
  }, [selecionado, servicos, servicoPadraoId])

  const set = <K extends keyof Form>(k: K, v: Form[K]) => setForm(f => ({ ...f, [k]: v }))

  const trocar = (id: string) => {
    setErro(null)
    setOk(null)
    setSelecionado(id)
  }

  const enviar = (e: FormEvent) => {
    e.preventDefault()
    executar(async () => {
      if (!form.nome.trim()) throw new Error('Informe o nome do serviço.')
      if (!/^\d{6}$/.test(form.ctrib_nac)) throw new Error('O código de tributação nacional deve ter 6 dígitos.')
      const iss = textoParaPct(form.aliquota_iss)
      if (iss !== null && (Number.isNaN(iss) || iss < 0 || iss > 100)) throw new Error('Alíquota de ISS inválida (0 a 100).')

      const salvo = await salvarServico({
        id: selecionado === NOVO ? undefined : selecionado,
        nome: form.nome.trim(),
        ctrib_nac: form.ctrib_nac,
        item_lc116: form.item_lc116.trim() || null,
        ctrib_mun: form.ctrib_mun.trim() || null,
        nbs: form.nbs.trim() || null,
        aliquota_iss: iss,
        iss_retido: form.iss_retido,
        descricao_padrao: form.descricao_padrao.trim() || null,
        ativo: form.ativo,
      })
      if (definirPadrao && salvo.id !== servicoPadraoId) await salvarConfig({ servico_padrao_id: salvo.id })
      await carregar()
      setSelecionado(salvo.id)
      await onAtualizar()
    }, 'Serviço salvo com sucesso.')
  }

  return (
    <FiscalCard icone="🛠️" titulo="Serviço padrão" subtitulo="Serviço usado na emissão das notas de mensalidade">
      {loading ? (
        <div className="flex items-center justify-center py-8">
          <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-teal-600" />
        </div>
      ) : erroLista ? (
        <div className="p-4 bg-red-50 border border-red-200 rounded-lg text-sm text-red-700">
          {erroLista}
          <button onClick={carregar} className="ml-3 underline">Tentar novamente</button>
        </div>
      ) : (
        <form onSubmit={enviar} className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-end gap-3">
            <div className="flex-1">
              <Campo label="Serviço">
                <select className={inputCls} value={selecionado} onChange={e => trocar(e.target.value)}>
                  {servicos.map(s => (
                    <option key={s.id} value={s.id}>
                      {s.nome}
                      {s.id === servicoPadraoId ? ' (padrão)' : ''}
                      {s.ativo ? '' : ' [inativo]'}
                    </option>
                  ))}
                  <option value={NOVO}>+ Novo serviço</option>
                </select>
              </Campo>
            </div>
            <button
              type="button"
              onClick={() => trocar(NOVO)}
              className="px-4 py-2 border border-teal-600 text-teal-700 rounded-lg hover:bg-teal-50 transition-colors text-sm"
            >
              Novo serviço
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Campo label="Nome">
              <input className={inputCls} value={form.nome} onChange={e => set('nome', e.target.value)} />
            </Campo>
            <Campo
              label="Código de tributação nacional (6 dígitos)"
              hint="Sugerido: 110501 — Monitoramento e rastreamento a distância de veículos (LC 116 item 11.05)"
            >
              <input
                className={inputCls}
                value={form.ctrib_nac}
                maxLength={6}
                inputMode="numeric"
                onChange={e => set('ctrib_nac', e.target.value.replace(/\D/g, ''))}
              />
            </Campo>
            <Campo label="Item da LC 116" hint="Ex.: 11.05">
              <input className={inputCls} value={form.item_lc116} onChange={e => set('item_lc116', e.target.value)} />
            </Campo>
            <Campo label="Código de tributação municipal (opcional)">
              <input className={inputCls} value={form.ctrib_mun} onChange={e => set('ctrib_mun', e.target.value)} />
            </Campo>
            <Campo label="NBS">
              <input className={inputCls} value={form.nbs} onChange={e => set('nbs', e.target.value)} />
            </Campo>
            <Campo label="Alíquota de ISS (%)">
              <input className={inputCls} inputMode="decimal" value={form.aliquota_iss} onChange={e => set('aliquota_iss', e.target.value)} />
            </Campo>
          </div>

          <Campo
            label="Descrição padrão (vai na nota)"
            hint="Tem prioridade sobre o modelo geral. Aceita {competencia}, {qtd_veiculos}, {numero_fatura}, {cliente}; sem nenhuma delas, o sistema acrescenta ' - competência MM/AAAA - Fatura nº X'. Vazio = usa o modelo geral."
          >
            <textarea className={inputCls} rows={3} value={form.descricao_padrao} onChange={e => set('descricao_padrao', e.target.value)} />
          </Campo>

          <div className="flex flex-wrap gap-x-6 gap-y-2 text-sm">
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={form.iss_retido} onChange={e => set('iss_retido', e.target.checked)} />
              ISS retido
            </label>
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={form.ativo} onChange={e => set('ativo', e.target.checked)} />
              Ativo
            </label>
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={definirPadrao} onChange={e => setDefinirPadrao(e.target.checked)} />
              Usar como serviço padrão
            </label>
          </div>

          <Feedback erro={erro} ok={ok} />
          <BotaoSalvar saving={saving} />
        </form>
      )}
    </FiscalCard>
  )
}
