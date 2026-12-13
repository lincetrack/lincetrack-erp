import { Fragment, useState, useEffect, useCallback } from 'react'
import Link from 'next/link'
import MainLayout from '@/components/Layout/MainLayout'
import EmissaoLoteModal from '@/components/NotasFiscais/EmissaoLoteModal'
import CancelarNotaModal from '@/components/NotasFiscais/CancelarNotaModal'
import {
  baixarXml,
  enviarNotaWhatsapp,
  emitirNota,
  exportarNotas,
  getConfig,
  listarNotas,
  obterUrlPdf,
  reconciliarNota,
  referenciaNota,
  NfseApiError,
  NfseLista,
  ResultadoEmissao,
} from '@/services/nfseService'
import type { AmbienteNfse, SituacaoNfse } from '@/types'
import { formatCurrency, formatDate } from '@/utils/formatters'
import { formatarDocumento } from '@/utils/documento'

const BADGES: Record<SituacaoNfse, { label: string; cls: string }> = {
  emitida: { label: 'Emitida', cls: 'bg-green-100 text-green-700' },
  processando: { label: 'Processando', cls: 'bg-blue-100 text-blue-700' },
  rejeitada: { label: 'Rejeitada', cls: 'bg-red-100 text-red-700' },
  cancelada: { label: 'Cancelada', cls: 'bg-gray-200 text-gray-700' },
}

const mesAtual = () => {
  const now = new Date()
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`
}

const competenciaMMAAAA = (c: string) => {
  const [a, m] = c.split('-')
  return m && a ? `${m}/${a}` : c
}

function resumoErros(n: NfseLista): string {
  const erros = n.erros ?? []
  if (!erros.length) return 'Sem detalhes do erro.'
  return erros.map(e => `${e.codigo ? e.codigo + ': ' : ''}${e.descricao ?? ''}`).join('\n')
}

export default function NotasFiscaisPage() {
  const [mes, setMes] = useState(mesAtual())
  const [situacao, setSituacao] = useState<string>('todas')
  const [busca, setBusca] = useState('')
  const [referencia, setReferencia] = useState<'todas' | 'mes' | 'anteriores'>('todas')
  const [todasNotas, setNotas] = useState<NfseLista[]>([])
  const [ambiente, setAmbiente] = useState<AmbienteNfse | null>(null)
  /** Filtro da lista (independe do ambiente de emissão da configuração). Padrão: produção real. */
  const [ambienteFiltro, setAmbienteFiltro] = useState<AmbienteNfse>('producao')
  const [pronto, setPronto] = useState(true)
  const [loading, setLoading] = useState(true)
  const [erro, setErro] = useState<string | null>(null)
  const [ocupada, setOcupada] = useState<string | null>(null)
  const [expandida, setExpandida] = useState<string | null>(null)
  const [notification, setNotification] = useState<string | null>(null)
  const [notificationType, setNotificationType] = useState<'success' | 'error'>('success')
  const [showLote, setShowLote] = useState(false)
  const [showExport, setShowExport] = useState(false)
  const [cancelando, setCancelando] = useState<NfseLista | null>(null)
  const [exportMes, setExportMes] = useState(mesAtual())
  const [exportBase, setExportBase] = useState<'emissao' | 'competencia'>('emissao')
  const [exportando, setExportando] = useState(false)

  const showNotification = (message: string, type: 'success' | 'error' = 'success') => {
    setNotificationType(type)
    setNotification(message)
    setTimeout(() => setNotification(null), 5000)
  }

  const carregar = useCallback(async () => {
    setLoading(true)
    setErro(null)
    try {
      const cfg = await getConfig()
      setAmbiente(cfg.config.ambiente)
      setPronto(cfg.prontoParaEmitir)
      setNotas(
        await listarNotas({
          mes,
          situacao: situacao as SituacaoNfse | 'todas',
          clienteBusca: busca,
          ambiente: ambienteFiltro,
        })
      )
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Erro ao carregar notas')
    } finally {
      setLoading(false)
    }
  }, [mes, situacao, busca, ambienteFiltro])

  useEffect(() => {
    // pequeno debounce para a busca por cliente
    const t = setTimeout(carregar, 250)
    return () => clearTimeout(t)
  }, [carregar])

  const notas = todasNotas.filter(n => {
    if (referencia === 'todas') return true
    const anterior = referenciaNota(n).anterior
    return referencia === 'anteriores' ? anterior : !anterior
  })
  const emitidas = notas.filter(n => n.situacao === 'emitida')
  const anterioresEmitidas = todasNotas.filter(n => n.situacao === 'emitida' && referenciaNota(n).anterior)
  const valorAnteriores = anterioresEmitidas.reduce((s, n) => s + Number(n.valor_servico || 0), 0)
  const valorEmitido = emitidas.reduce((s, n) => s + Number(n.valor_servico || 0), 0)
  const issTotal = emitidas.reduce((s, n) => s + Number(n.valor_iss || 0), 0)
  const canceladas = notas.filter(n => n.situacao === 'cancelada').length
  const rejeitadas = notas.filter(n => n.situacao === 'rejeitada').length

  const executar = async (id: string, fn: () => Promise<void>) => {
    setOcupada(id)
    try {
      await fn()
    } catch (e) {
      const det = e instanceof NfseApiError && e.detalhes.length ? ` (${e.detalhes.join('; ')})` : ''
      showNotification((e instanceof Error ? e.message : 'Erro') + det, 'error')
    } finally {
      setOcupada(null)
    }
  }

  const tratarResultado = async (r: ResultadoEmissao) => {
    if (r.situacao === 'emitida') showNotification(`NFS-e nº ${r.nota.numero_nfse} emitida!`)
    else if (r.situacao === 'rejeitada') {
      showNotification(
        'Nota rejeitada: ' + r.erros.map(e => `${e.codigo ?? ''} ${e.descricao ?? ''}`.trim()).join('; '),
        'error'
      )
    } else showNotification(r.mensagem || 'Nota ainda em processamento.')
    await carregar()
  }

  const handlePdf = (n: NfseLista) =>
    executar(n.id, async () => {
      // abre a aba no clique para não ser bloqueada
      const aba = window.open('', '_blank')
      try {
        const url = await obterUrlPdf(n.id)
        if (aba) aba.location.href = url
        else window.open(url, '_blank')
      } catch (e) {
        aba?.close()
        throw e
      }
    })

  const handleXml = (n: NfseLista) => executar(n.id, () => baixarXml(n.id, 'nfse'))

  const handleWhatsapp = (n: NfseLista) => {
    if (!confirm(`Enviar a NFS-e nº ${n.numero_nfse} por WhatsApp para ${n.tomador_nome}?`)) return
    executar(n.id, async () => {
      await enviarNotaWhatsapp(n.id)
      showNotification(`NFS-e enviada para ${n.tomador_nome}!`)
    })
  }

  const handleVerificar = (n: NfseLista) =>
    executar(n.id, async () => tratarResultado(await reconciliarNota(n.id)))

  const handleReemitir = (n: NfseLista) => {
    if (!confirm(`Reemitir a NFS-e de ${n.tomador_nome} (${formatCurrency(n.valor_servico)})?`)) return
    executar(n.id, async () => tratarResultado(await emitirNota(n.fatura_id)))
  }

  const handleExportar = async () => {
    setExportando(true)
    try {
      await exportarNotas(exportMes, exportBase)
      setShowExport(false)
      showNotification('Exportação gerada!')
    } catch (e) {
      showNotification(e instanceof Error ? e.message : 'Erro ao exportar', 'error')
    } finally {
      setExportando(false)
    }
  }

  const btnAcao = 'p-2 rounded text-white transition-colors disabled:opacity-50'

  return (
    <MainLayout>
      <div className="space-y-6">
        {notification && (
          <div className={`fixed top-4 right-4 text-white px-4 py-3 rounded-lg shadow-lg z-[60] max-w-md ${
            notificationType === 'error' ? 'bg-red-600' : 'bg-green-600'
          }`}>
            {notificationType === 'error' ? '⚠️' : '✓'} {notification}
          </div>
        )}

        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
          <h1 className="text-3xl font-bold text-gray-800">Notas Fiscais (NFS-e)</h1>
          <div className="flex flex-col sm:flex-row gap-3 w-full sm:w-auto">
            <button
              onClick={() => setShowExport(true)}
              className="bg-blue-600 hover:bg-blue-700 text-white px-4 py-2 rounded-lg transition-colors"
            >
              📦 Exportar para contabilidade
            </button>
            <button
              onClick={() => setShowLote(true)}
              disabled={!pronto}
              className="bg-primary-600 hover:bg-primary-700 disabled:bg-primary-300 text-white px-4 py-2 rounded-lg transition-colors"
            >
              🧾 Emitir notas do mês
            </button>
          </div>
        </div>

        {ambiente === 'producao_restrita' && (
          <div className="px-4 py-3 rounded-lg border border-yellow-300 bg-yellow-50 text-sm font-semibold text-yellow-800">
            Emissão configurada para HOMOLOGAÇÃO (produção restrita) — notas emitidas agora não têm valor fiscal
          </div>
        )}
        {ambiente === 'producao' && (
          <div className="px-4 py-3 rounded-lg border border-red-300 bg-green-50 border-l-4 border-l-red-500 text-sm font-semibold text-green-800">
            Emissão configurada para PRODUÇÃO — notas com valor fiscal
          </div>
        )}
        {ambiente && ambiente !== ambienteFiltro && (
          <div className="px-4 py-2 rounded-lg border border-blue-200 bg-blue-50 text-sm text-blue-800">
            A lista abaixo mostra notas de <strong>{ambienteFiltro === 'producao' ? 'produção' : 'homologação'}</strong>, mas novas emissões vão para{' '}
            <strong>{ambiente === 'producao' ? 'produção' : 'homologação'}</strong>.{' '}
            <button onClick={() => setAmbienteFiltro(ambiente)} className="underline font-medium">Ver notas de {ambiente === 'producao' ? 'produção' : 'homologação'}</button>
          </div>
        )}
        {!loading && !pronto && (
          <div className="px-4 py-3 rounded-lg border border-red-200 bg-red-50 text-sm text-red-700">
            A configuração fiscal está incompleta, então não é possível emitir notas.{' '}
            <Link href="/configuracoes/fiscal" className="underline font-medium">Abrir configuração fiscal</Link>
          </div>
        )}

        {/* Filtros */}
        <div className="bg-white rounded-lg shadow-md p-4">
          <div className="grid grid-cols-1 md:grid-cols-5 gap-4">
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-2">Ambiente</label>
              <select
                value={ambienteFiltro}
                onChange={(e) => setAmbienteFiltro(e.target.value as AmbienteNfse)}
                className={`w-full px-4 py-2 border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary-500 ${
                  ambienteFiltro === 'producao' ? 'border-gray-300 bg-white' : 'border-yellow-400 bg-yellow-50'
                }`}
              >
                <option value="producao">Produção (valor fiscal)</option>
                <option value="producao_restrita">Homologação (produção restrita)</option>
              </select>
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-2">Mês</label>
              <input
                type="month"
                value={mes}
                onChange={(e) => e.target.value && setMes(e.target.value)}
                className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-primary-500"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-2">Situação</label>
              <select
                value={situacao}
                onChange={(e) => setSituacao(e.target.value)}
                className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-primary-500 bg-white"
              >
                <option value="todas">Todas</option>
                <option value="emitida">Emitidas</option>
                <option value="processando">Processando</option>
                <option value="rejeitada">Rejeitadas</option>
                <option value="cancelada">Canceladas</option>
              </select>
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-2">Referência</label>
              <select
                value={referencia}
                onChange={(e) => setReferencia(e.target.value as typeof referencia)}
                className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-primary-500 bg-white"
                title="Compara o mês da fatura (vencimento) com o mês em que a nota foi emitida"
              >
                <option value="todas">Todas</option>
                <option value="mes">Faturas do próprio mês</option>
                <option value="anteriores">Faturas de meses anteriores</option>
              </select>
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-2">Buscar por Cliente</label>
              <input
                type="text"
                placeholder="Digite o nome do cliente..."
                value={busca}
                onChange={(e) => setBusca(e.target.value)}
                className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-primary-500"
              />
            </div>
          </div>
        </div>

        {/* Resumo */}
        <div className="grid grid-cols-2 md:grid-cols-5 gap-4">
          <div className="bg-white rounded-lg shadow-md p-4">
            <p className="text-sm text-gray-500">Emitidas</p>
            <p className="text-2xl font-bold text-green-600">{emitidas.length}</p>
          </div>
          <div className="bg-white rounded-lg shadow-md p-4">
            <p className="text-sm text-gray-500">Valor emitido</p>
            <p className="text-2xl font-bold text-primary-600">{formatCurrency(valorEmitido)}</p>
          </div>
          <div className="bg-white rounded-lg shadow-md p-4">
            <p className="text-sm text-gray-500">ISS total</p>
            <p className="text-2xl font-bold text-gray-800">{formatCurrency(issTotal)}</p>
          </div>
          <div className="bg-white rounded-lg shadow-md p-4">
            <p className="text-sm text-gray-500">Canceladas / Rejeitadas</p>
            <p className="text-2xl font-bold text-red-600">{canceladas} / {rejeitadas}</p>
          </div>
          <button
            type="button"
            onClick={() => setReferencia(referencia === 'anteriores' ? 'todas' : 'anteriores')}
            className={`text-left rounded-lg shadow-md p-4 transition-colors ${referencia === 'anteriores' ? 'bg-orange-50 ring-2 ring-orange-300' : 'bg-white hover:bg-orange-50'}`}
            title="Notas emitidas neste mês para faturas de meses anteriores (pagamentos em atraso). Clique para filtrar."
          >
            <p className="text-sm text-gray-500">De meses anteriores</p>
            <p className="text-2xl font-bold text-orange-600">{anterioresEmitidas.length}</p>
            <p className="text-xs text-gray-500">{formatCurrency(valorAnteriores)}</p>
          </button>
        </div>

        {erro && (
          <div className="p-4 bg-red-50 border border-red-200 rounded-lg text-sm text-red-700">
            {erro}
            <button onClick={carregar} className="ml-3 underline">Tentar novamente</button>
          </div>
        )}

        {/* Tabela */}
        <div className="bg-white rounded-lg shadow-md overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead className="bg-gray-50">
                <tr>
                  <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase">Nº NFS-e</th>
                  <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase">DPS</th>
                  <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase">Tomador</th>
                  <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase">Referente a</th>
                  <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase">Emissão</th>
                  <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase">Valor</th>
                  <th className="px-4 py-3 text-center text-xs font-medium text-gray-500 uppercase">Situação</th>
                  <th className="px-4 py-3 text-center text-xs font-medium text-gray-500 uppercase">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-200">
                {loading ? (
                  <tr>
                    <td colSpan={8} className="px-4 py-8 text-center text-gray-500">
                      <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-teal-600 mx-auto" />
                    </td>
                  </tr>
                ) : notas.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="px-4 py-8 text-center text-gray-500">
                      Nenhuma nota encontrada para este período.
                    </td>
                  </tr>
                ) : (
                  notas.map(n => {
                    const badge = BADGES[n.situacao]
                    const busy = ocupada === n.id
                    return (
                      <Fragment key={n.id}>
                        <tr className={`hover:bg-gray-50 ${n.situacao === 'rejeitada' ? 'bg-red-50' : ''}`}>
                          <td className="px-4 py-3 text-sm text-gray-900 font-medium whitespace-nowrap">{n.numero_nfse || '-'}</td>
                          <td className="px-4 py-3 text-sm text-gray-700 font-mono whitespace-nowrap">{n.serie}/{n.numero_dps}</td>
                          <td className="px-4 py-3 text-sm text-gray-900">
                            <div className="font-medium">{n.tomador_nome}</div>
                            <div className="text-xs text-gray-500">{formatarDocumento(n.tomador_documento)}</div>
                          </td>
                          <td className="px-4 py-3 text-sm text-gray-700 whitespace-nowrap">
                            {(() => {
                              const ref = referenciaNota(n)
                              return (
                                <>
                                  <div>
                                    {n.fatura ? <>Fatura nº {n.fatura.numero_fatura}</> : <>Competência</>}
                                    {' · '}
                                    <span className="font-medium">{ref.mesFatura ? competenciaMMAAAA(ref.mesFatura) : competenciaMMAAAA(n.competencia)}</span>
                                  </div>
                                  {ref.anterior && (
                                    <span
                                      className="inline-block mt-1 px-2 py-0.5 rounded-full text-xs font-semibold bg-orange-100 text-orange-700"
                                      title={`Fatura de ${competenciaMMAAAA(ref.mesFatura!)} faturada em ${competenciaMMAAAA(ref.mesEmissao)}${n.fatura?.data_pagamento ? ` (paga em ${formatDate(n.fatura.data_pagamento)})` : ''}`}
                                    >
                                      ↺ Pago em atraso · {ref.mesesAtraso} {ref.mesesAtraso === 1 ? 'mês' : 'meses'}
                                    </span>
                                  )}
                                  {n.fatura?.data_pagamento && (
                                    <div className="text-xs text-gray-500">Pago em {formatDate(n.fatura.data_pagamento)}</div>
                                  )}
                                </>
                              )
                            })()}
                          </td>
                          <td className="px-4 py-3 text-sm text-gray-700 whitespace-nowrap">
                            {n.data_emissao ? formatDate(n.data_emissao.slice(0, 10)) : '-'}
                          </td>
                          <td className="px-4 py-3 text-sm text-gray-900 font-bold whitespace-nowrap">{formatCurrency(n.valor_servico)}</td>
                          <td className="px-4 py-3 text-center">
                            {n.situacao === 'rejeitada' ? (
                              <button
                                onClick={() => setExpandida(expandida === n.id ? null : n.id)}
                                title={resumoErros(n)}
                                className={`px-2 py-1 rounded-full text-xs font-bold ${badge.cls}`}
                              >
                                {badge.label} {expandida === n.id ? '▴' : '▾'}
                              </button>
                            ) : (
                              <span className={`px-2 py-1 rounded-full text-xs font-bold ${badge.cls}`}>{badge.label}</span>
                            )}
                          </td>
                          <td className="px-4 py-3 text-center">
                            <div className="flex justify-center gap-2">
                              {n.situacao === 'emitida' && (
                                <>
                                  <button onClick={() => handlePdf(n)} disabled={busy} className={`${btnAcao} bg-blue-600 hover:bg-blue-700`} title="Abrir PDF (DANFSe)">📄</button>
                                  <button onClick={() => handleXml(n)} disabled={busy} className={`${btnAcao} bg-gray-600 hover:bg-gray-700`} title="Baixar XML">🗎 XML</button>
                                  <button onClick={() => handleWhatsapp(n)} disabled={busy} className={`${btnAcao} bg-green-600 hover:bg-green-700`} title="Enviar por WhatsApp">💬</button>
                                  <button onClick={() => setCancelando(n)} disabled={busy} className={`${btnAcao} bg-red-600 hover:bg-red-700`} title="Cancelar NFS-e">🚫</button>
                                </>
                              )}
                              {n.situacao === 'cancelada' && n.numero_nfse && (
                                <button onClick={() => handleXml(n)} disabled={busy} className={`${btnAcao} bg-gray-600 hover:bg-gray-700`} title="Baixar XML">🗎 XML</button>
                              )}
                              {n.situacao === 'processando' && (
                                <button onClick={() => handleVerificar(n)} disabled={busy} className={`${btnAcao} bg-teal-600 hover:bg-teal-700`} title="Verificar situação no governo">
                                  {busy ? '⏳' : '🔄'} Verificar
                                </button>
                              )}
                              {n.situacao === 'rejeitada' && (
                                <button onClick={() => handleReemitir(n)} disabled={busy} className={`${btnAcao} bg-yellow-600 hover:bg-yellow-700`} title="Emitir novamente">
                                  {busy ? '⏳' : '🔁'} Reemitir
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                        {n.situacao === 'rejeitada' && expandida === n.id && (
                          <tr className="bg-red-50">
                            <td colSpan={8} className="px-4 pb-3 text-sm text-red-700 whitespace-pre-line">
                              {resumoErros(n)}
                            </td>
                          </tr>
                        )}
                      </Fragment>
                    )
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {showLote && ambiente && (
        <EmissaoLoteModal
          ambiente={ambiente}
          mesInicial={mesAtual()}
          onClose={() => setShowLote(false)}
          onConcluido={carregar}
        />
      )}

      {cancelando && (
        <CancelarNotaModal
          nota={cancelando}
          onClose={() => setCancelando(null)}
          onCancelada={() => {
            setCancelando(null)
            showNotification('NFS-e cancelada.')
            carregar()
          }}
        />
      )}

      {showExport && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl shadow-xl w-full max-w-sm p-6">
            <h3 className="text-lg font-bold text-gray-900 mb-4">Exportar para contabilidade</h3>
            <label className="block text-sm font-medium text-gray-700 mb-1">Mês</label>
            <input
              type="month"
              value={exportMes}
              onChange={(e) => e.target.value && setExportMes(e.target.value)}
              className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-primary-500 mb-4"
            />
            <label className="block text-sm font-medium text-gray-700 mb-1">Considerar o mês por</label>
            <select
              value={exportBase}
              onChange={(e) => setExportBase(e.target.value as 'emissao' | 'competencia')}
              className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-primary-500 bg-white"
            >
              <option value="emissao">Data de emissão</option>
              <option value="competencia">Competência</option>
            </select>
            <p className="text-xs text-gray-500 mt-2">Gera um arquivo .zip com os XMLs e o resumo das notas do mês.</p>
            <div className="flex gap-3 mt-6">
              <button
                onClick={() => setShowExport(false)}
                disabled={exportando}
                className="flex-1 px-4 py-2 border border-gray-300 rounded-lg text-gray-700 hover:bg-gray-50 transition-colors"
              >
                Cancelar
              </button>
              <button
                onClick={handleExportar}
                disabled={exportando}
                className="flex-1 px-4 py-2 bg-primary-600 text-white rounded-lg hover:bg-primary-700 disabled:bg-primary-300 transition-colors"
              >
                {exportando ? '⏳ Gerando...' : 'Baixar .zip'}
              </button>
            </div>
          </div>
        </div>
      )}
    </MainLayout>
  )
}
