import { useState, useEffect, useRef, useCallback } from 'react'
import Link from 'next/link'
import { supabase } from '@/lib/supabase'
import {
  emitirNota,
  notasPorFaturas,
  validarFaturas,
  ItemValidacao,
  NfseApiError,
} from '@/services/nfseService'
import { formatCurrency } from '@/utils/formatters'
import type { AmbienteNfse } from '@/types'

interface Props {
  ambiente: AmbienteNfse
  mesInicial: string
  onClose: () => void
  /** Chamado ao fechar se alguma emissão foi tentada (para recarregar a lista). */
  onConcluido: () => void
}

interface Linha {
  faturaId: string
  clienteId: string
  clienteNome: string
  valor: number
  item?: ItemValidacao
  selecionada: boolean
  exec: 'aguardando' | 'executando' | 'ok' | 'erro' | 'processando'
  resultado?: string
  /** Fatura que já tem NFS-e ativa (emitida/processando) neste ambiente: aparece, mas não pode ser emitida de novo. */
  existente?: { numero: string | null; situacao: 'emitida' | 'processando' }
  numeroFatura?: number
}

function limitesMes(mes: string) {
  const [a, m] = mes.split('-').map(Number)
  const ultimo = new Date(a, m, 0).getDate()
  return { ini: `${mes}-01`, fim: `${mes}-${String(ultimo).padStart(2, '0')}` }
}

export default function EmissaoLoteModal({ ambiente, mesInicial, onClose, onConcluido }: Props) {
  const [mes, setMes] = useState(mesInicial)
  const [linhas, setLinhas] = useState<Linha[]>([])
  const [configBloqueios, setConfigBloqueios] = useState<string[]>([])
  const [carregando, setCarregando] = useState(true)
  const [erroCarga, setErroCarga] = useState<string | null>(null)
  const [emitindo, setEmitindo] = useState(false)
  const [terminou, setTerminou] = useState(false)
  const [tentou, setTentou] = useState(false)
  const [naoPagas, setNaoPagas] = useState(0)
  const parar = useRef(false)

  const carregar = useCallback(async () => {
    setCarregando(true)
    setErroCarga(null)
    setTerminou(false)
    try {
      // Só as faturas DO MÊS escolhido (pelo vencimento, como na tela de Faturas).
      // Pagamento atrasado de mês anterior: abra aquele mês para emitir.
      const { ini, fim } = limitesMes(mes)
      const { data, error } = await supabase
        .from('faturas')
        .select('id, numero_fatura, cliente_id, cliente_nome, valor, status')
        .gte('data_vencimento', ini)
        .lte('data_vencimento', fim)
        .order('cliente_nome')
      if (error) throw new Error(error.message)
      const doMes = (data ?? []) as { id: string; numero_fatura: number; cliente_id: string; cliente_nome: string; valor: number; status: string }[]
      const faturas = doMes.filter(f => f.status === 'pago')
      setNaoPagas(doMes.length - faturas.length)

      // Anti-duplicidade: fatura com nota emitida/processando neste ambiente nunca é reenviada
      // (o servidor também recusa com 409 e há índice único no banco).
      const notas = await notasPorFaturas(faturas.map(f => f.id), ambiente)
      const ativa = (id: string) => {
        const n = notas[id]
        return n && (n.situacao === 'emitida' || n.situacao === 'processando') ? n : null
      }
      const elegiveis = faturas.filter(f => !ativa(f.id))

      let itens: ItemValidacao[] = []
      let bloq: string[] = []
      if (elegiveis.length) {
        const v = await validarFaturas(elegiveis.map(f => f.id))
        itens = v.itens
        bloq = v.configBloqueios
      }
      setConfigBloqueios(bloq)
      setLinhas(
        faturas
          .map((f): Linha => {
            const n = ativa(f.id)
            const item = itens.find(i => i.faturaId === f.id)
            return {
              faturaId: f.id,
              clienteId: f.cliente_id,
              clienteNome: f.cliente_nome,
              numeroFatura: f.numero_fatura,
              valor: Number(item?.valor ?? f.valor),
              item: n ? undefined : item,
              selecionada: !n && !!item?.ok,
              exec: 'aguardando',
              existente: n ? { numero: n.numero_nfse, situacao: n.situacao as 'emitida' | 'processando' } : undefined,
            }
          })
          // pendentes de emissão primeiro, já emitidas no fim
          .sort((a, b) => Number(!!a.existente) - Number(!!b.existente))
      )
    } catch (e) {
      setErroCarga(e instanceof Error ? e.message : 'Erro ao carregar faturas')
      setLinhas([])
    } finally {
      setCarregando(false)
    }
  }, [mes, ambiente])

  useEffect(() => {
    carregar()
  }, [carregar])

  const atualizar = (faturaId: string, patch: Partial<Linha>) =>
    setLinhas(prev => prev.map(l => (l.faturaId === faturaId ? { ...l, ...patch } : l)))

  const selecionadas = linhas.filter(l => l.selecionada && !l.existente && l.exec === 'aguardando')
  const jaEmitidas = linhas.filter(l => l.existente).length
  const totalSelecionado = selecionadas.reduce((s, l) => s + l.valor, 0)
  const bloqueadoGlobal = configBloqueios.length > 0

  const emitirLista = async (ids: string[]) => {
    parar.current = false
    setEmitindo(true)
    setTerminou(false)
    setTentou(true)
    for (const id of ids) {
      if (parar.current) break
      atualizar(id, { exec: 'executando', resultado: undefined })
      try {
        const r = await emitirNota(id)
        if (r.situacao === 'emitida') {
          atualizar(id, { exec: 'ok', resultado: `Nº ${r.nota.numero_nfse}` })
        } else if (r.situacao === 'rejeitada') {
          const motivo = r.erros?.map(e => `${e.codigo ? e.codigo + ': ' : ''}${e.descricao ?? ''}`).join('; ')
          atualizar(id, { exec: 'erro', resultado: motivo || 'Rejeitada' })
        } else {
          atualizar(id, { exec: 'processando', resultado: r.mensagem || 'Em processamento — verifique depois' })
        }
      } catch (e) {
        const det = e instanceof NfseApiError && e.detalhes.length ? ` (${e.detalhes.join('; ')})` : ''
        atualizar(id, { exec: 'erro', resultado: (e instanceof Error ? e.message : 'Erro') + det })
      }
    }
    setEmitindo(false)
    setTerminou(true)
  }

  const emitirSelecionadas = () => {
    if (!selecionadas.length || bloqueadoGlobal) return
    if (!confirm(`Emitir ${selecionadas.length} nota(s) fiscal(is) no valor total de ${formatCurrency(totalSelecionado)}?`)) return
    emitirLista(selecionadas.map(l => l.faturaId))
  }

  const reprocessar = () => {
    const ids = linhas.filter(l => l.exec === 'erro').map(l => l.faturaId)
    if (ids.length) emitirLista(ids)
  }

  const fechar = () => {
    if (emitindo) return
    if (tentou) onConcluido()
    onClose()
  }

  const ok = linhas.filter(l => l.exec === 'ok').length
  const rej = linhas.filter(l => l.exec === 'erro').length
  const proc = linhas.filter(l => l.exec === 'processando').length
  const jaIniciou = linhas.some(l => l.exec !== 'aguardando')
  const todasSel = linhas.filter(l => l.item?.ok).length > 0 && linhas.filter(l => l.item?.ok).every(l => l.selecionada)

  return (
    <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
      <div className="bg-white rounded-lg shadow-xl w-full max-w-4xl p-6 max-h-[90vh] overflow-y-auto">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
          <h2 className="text-2xl font-bold text-gray-800">Emitir notas do mês</h2>
          <div className="flex items-center gap-2">
            <label className="text-sm text-gray-600">Faturas de</label>
            <input
              type="month"
              value={mes}
              disabled={emitindo}
              onChange={(e) => e.target.value && setMes(e.target.value)}
              className="px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-primary-500"
            />
          </div>
        </div>

        {ambiente === 'producao_restrita' && (
          <div className="px-4 py-2 mb-3 rounded-lg border border-yellow-300 bg-yellow-50 text-sm font-semibold text-yellow-800">
            PRODUÇÃO RESTRITA — notas emitidas aqui não têm valor fiscal
          </div>
        )}

        {bloqueadoGlobal && (
          <div className="p-3 mb-3 bg-red-50 border border-red-200 rounded-lg text-sm text-red-700">
            <p className="font-semibold mb-1">A emissão está bloqueada por pendências de configuração:</p>
            <ul className="list-disc ml-5">
              {configBloqueios.map((b, i) => <li key={i}>{b}</li>)}
            </ul>
            <Link href="/configuracoes/fiscal" className="underline mt-1 inline-block">Abrir configuração fiscal</Link>
          </div>
        )}

        {carregando ? (
          <div className="flex items-center justify-center py-12">
            <div className="animate-spin rounded-full h-10 w-10 border-b-2 border-teal-600" />
          </div>
        ) : erroCarga ? (
          <div className="p-4 bg-red-50 border border-red-200 rounded-lg text-sm text-red-700">
            {erroCarga}
            <button onClick={carregar} className="ml-3 underline">Tentar novamente</button>
          </div>
        ) : linhas.length === 0 ? (
          <p className="py-8 text-center text-gray-500">
            Nenhuma fatura paga com vencimento neste mês.
            {naoPagas > 0 && <> ({naoPagas} ainda não paga{naoPagas === 1 ? '' : 's'})</>}
          </p>
        ) : (
          <>
          <p className="mb-2 text-sm text-gray-600">
            Faturas pagas com vencimento neste mês: <strong>{linhas.length}</strong>
            {jaEmitidas > 0 && <> · <span className="text-green-700">{jaEmitidas} já com nota (não serão emitidas de novo)</span></>}
            {naoPagas > 0 && <> · <span className="text-gray-500">{naoPagas} não paga{naoPagas === 1 ? '' : 's'} (fora da lista)</span></>}
          </p>
          <div className="border border-gray-200 rounded-lg overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full">
                <thead className="bg-gray-50">
                  <tr>
                    <th className="px-4 py-3 w-10">
                      <input
                        type="checkbox"
                        checked={todasSel}
                        disabled={emitindo || bloqueadoGlobal}
                        onChange={(e) =>
                          setLinhas(prev => prev.map(l => (l.item?.ok && l.exec === 'aguardando' ? { ...l, selecionada: e.target.checked } : l)))
                        }
                        title="Selecionar todas as aptas"
                      />
                    </th>
                    <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase">Cliente / Fatura</th>
                    <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase">Valor</th>
                    <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase">Pendências / Resultado</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-200">
                  {linhas.map(l => {
                    const bloqueios = l.item?.bloqueios ?? []
                    const avisos = l.item?.avisos ?? []
                    const desabilitada = !!l.existente || !l.item?.ok || emitindo || bloqueadoGlobal || (l.exec !== 'aguardando' && l.exec !== 'erro')
                    return (
                      <tr key={l.faturaId} className={`${l.existente ? 'bg-gray-50 text-gray-500' : 'hover:bg-gray-50'} ${l.exec === 'erro' ? 'bg-red-50' : ''}`}>
                        <td className="px-4 py-3">
                          <input
                            type="checkbox"
                            checked={l.selecionada}
                            disabled={desabilitada}
                            onChange={(e) => atualizar(l.faturaId, { selecionada: e.target.checked })}
                          />
                        </td>
                        <td className="px-4 py-3 text-sm text-gray-900 font-medium">
                          {l.clienteNome}
                          {l.numeroFatura != null && <span className="block text-xs font-normal text-gray-500">Fatura nº {l.numeroFatura}</span>}
                        </td>
                        <td className="px-4 py-3 text-sm text-gray-900 whitespace-nowrap">{formatCurrency(l.valor)}</td>
                        <td className="px-4 py-3 text-sm">
                          {l.exec === 'executando' && <span className="text-blue-600">⏳ Emitindo...</span>}
                          {l.exec === 'ok' && <span className="text-green-600 font-medium">✓ {l.resultado}</span>}
                          {l.exec === 'erro' && <span className="text-red-600">✗ {l.resultado}</span>}
                          {l.exec === 'processando' && <span className="text-blue-600">⚠ {l.resultado}</span>}
                          {l.existente && l.exec === 'aguardando' && (
                            l.existente.situacao === 'emitida'
                              ? <span className="text-green-700">✓ Já emitida — NFS-e nº {l.existente.numero ?? '?'}</span>
                              : <span className="text-blue-600">⏳ Nota em processamento — verifique em Notas Fiscais</span>
                          )}
                          {!l.existente && l.exec === 'aguardando' && (
                            <>
                              {bloqueios.map((b, i) => <div key={i} className="text-red-600">✗ {b}</div>)}
                              {avisos.map((a, i) => <div key={i} className="text-amber-600">⚠ {a}</div>)}
                              {bloqueios.length > 0 && (
                                <Link href="/clientes" className="text-xs text-teal-600 underline">Editar cliente</Link>
                              )}
                              {!bloqueios.length && !avisos.length && <span className="text-gray-400">Pronta para emitir</span>}
                            </>
                          )}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          </div>
          </>
        )}

        {jaIniciou && terminou && (
          <div className="mt-4 p-3 bg-gray-50 border border-gray-200 rounded-lg text-sm text-gray-700">
            Resumo: <strong className="text-green-700">{ok} emitida(s)</strong>
            {rej > 0 && <>, <strong className="text-red-700">{rej} rejeitada(s)</strong></>}
            {proc > 0 && <>, <strong className="text-blue-700">{proc} em processamento</strong> (verifique em Notas Fiscais)</>}
            {parar.current && <> — interrompido pelo usuário</>}.
          </div>
        )}

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mt-6">
          <p className="text-sm text-gray-600">
            {selecionadas.length} selecionada(s) · Total {formatCurrency(totalSelecionado)}
          </p>
          <div className="flex gap-3">
            <button
              onClick={fechar}
              disabled={emitindo}
              className="px-4 py-2 border border-gray-300 rounded-lg text-gray-700 hover:bg-gray-50 disabled:opacity-50 transition-colors"
            >
              Fechar
            </button>
            {emitindo ? (
              <button
                onClick={() => { parar.current = true }}
                className="px-4 py-2 bg-orange-500 text-white rounded-lg hover:bg-orange-600 transition-colors"
              >
                ⏹ Parar
              </button>
            ) : (
              <>
                {terminou && rej > 0 && (
                  <button
                    onClick={reprocessar}
                    disabled={bloqueadoGlobal}
                    className="px-4 py-2 bg-yellow-600 text-white rounded-lg hover:bg-yellow-700 disabled:opacity-50 transition-colors"
                  >
                    🔁 Reprocessar rejeitadas
                  </button>
                )}
                <button
                  onClick={emitirSelecionadas}
                  disabled={!selecionadas.length || bloqueadoGlobal || carregando}
                  className="px-4 py-2 bg-primary-600 text-white rounded-lg hover:bg-primary-700 disabled:bg-primary-300 transition-colors"
                >
                  Emitir {selecionadas.length} nota{selecionadas.length === 1 ? '' : 's'}
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
