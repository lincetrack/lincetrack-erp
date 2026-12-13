import { useState, useEffect } from 'react'
import Link from 'next/link'
import MainLayout from '@/components/Layout/MainLayout'
import { apiFetch } from '@/lib/apiFetch'
import { pixDaFatura } from '@/lib/pix'
import InvoiceModal from '@/components/Faturas/InvoiceModal'
import { Fatura, Cliente } from '@/types'
import { formatCurrency, formatDate, generateWhatsappLink, hojeSaoPaulo, statusPorVencimento } from '@/utils/formatters'
import { faturaService } from '@/services/faturaService'
import { clienteService } from '@/services/clienteService'
import { emitirNota, notasPorFaturas, NfseApiError, NfseLista } from '@/services/nfseService'

export default function FaturasPage() {
  // Helper para obter o mês atual no formato YYYY-MM
  const getCurrentMonth = () => {
    const now = new Date()
    const year = now.getFullYear()
    const month = String(now.getMonth() + 1).padStart(2, '0')
    return `${year}-${month}`
  }

  const [selectedMonth, setSelectedMonth] = useState(getCurrentMonth())
  const [selectedInvoice, setSelectedInvoice] = useState<Fatura | null>(null)
  const [selectedCustomer, setSelectedCustomer] = useState<Cliente | null>(null)
  const [showEditModal, setShowEditModal] = useState(false)
  const [editingFatura, setEditingFatura] = useState<Fatura | null>(null)
  const [showNewModal, setShowNewModal] = useState(false)
  const [newFatura, setNewFatura] = useState<Omit<Fatura, 'id' | 'numero_fatura' | 'created_at' | 'updated_at'>>({
    cliente_id: '',
    cliente_nome: '',
    descricao: 'Loc. Equipamento e Software para Rastreamento Veicular',
    valor: 0,
    quantidade_veiculos: 1,
    data_vencimento: '',
    data_emissao: new Date().toISOString().split('T')[0],
    status: 'pendente',
    enviado_whatsapp: false,
    observacoes: ''
  })
  const [pagamentoFatura, setPagamentoFatura] = useState<Fatura | null>(null)
  const [pagamentoData, setPagamentoData] = useState('')
  const [notification, setNotification] = useState<string | null>(null)
  const [notificationType, setNotificationType] = useState<'success' | 'error'>('success')
  const [loading, setLoading] = useState(true)
  const [sendingApiId, setSendingApiId] = useState<string | null>(null)
  const [batchSending, setBatchSending] = useState(false)
  const [batchProgress, setBatchProgress] = useState<{ current: number; total: number; sent: number; failed: number } | null>(null)

  // Filtros
  const [searchTerm, setSearchTerm] = useState('')
  const [filterStatus, setFilterStatus] = useState<string>('todos')
  const [filterDay, setFilterDay] = useState<string>('todos')

  // Carregar do Supabase
  const [clientes, setClientes] = useState<Cliente[]>([])
  const [faturas, setFaturas] = useState<Fatura[]>([])
  // travas contra duplo clique (gerar/criar/salvar demoram alguns segundos)
  const [gerando, setGerando] = useState(false)
  const [salvandoFatura, setSalvandoFatura] = useState(false)
  const [notasFatura, setNotasFatura] = useState<Record<string, NfseLista>>({})
  const [nfseEmitir, setNfseEmitir] = useState<Fatura | null>(null)
  const [nfseEmitindo, setNfseEmitindo] = useState(false)

  useEffect(() => {
    loadData()
  }, [])

  // NFS-e só das faturas pagas do mês exibido (não do histórico inteiro); falha não impede a página
  useEffect(() => {
    const ids = faturas.filter(f => f.status === 'pago' && f.data_vencimento.startsWith(selectedMonth)).map(f => f.id)
    let vigente = true
    notasPorFaturas(ids)
      .then(n => { if (vigente) setNotasFatura(n) })
      .catch(err => console.error('Erro ao carregar NFS-e das faturas:', err))
    return () => { vigente = false }
  }, [faturas, selectedMonth])

  const loadData = async () => {
    try {
      setLoading(true)
      // Atualiza faturas pendentes vencidas antes de carregar
      await faturaService.updateOverdue()
      const [clientesData, faturasData] = await Promise.all([
        clienteService.getAll(),
        faturaService.getAll()
      ])
      setClientes(clientesData)
      setFaturas(faturasData)
    } catch (error) {
      console.error('Erro ao carregar dados:', error)
      showNotification('Erro ao carregar dados')
    } finally {
      setLoading(false)
    }
  }

  const showNotification = (message: string, type: 'success' | 'error' = 'success') => {
    setNotificationType(type)
    setNotification(message)
    setTimeout(() => setNotification(null), 4000)
  }

  const confirmarEmissaoNfse = async () => {
    if (!nfseEmitir) return
    setNfseEmitindo(true)
    try {
      const r = await emitirNota(nfseEmitir.id)
      if (r.situacao === 'emitida') {
        showNotification(`NFS-e nº ${r.nota.numero_nfse} emitida para ${nfseEmitir.cliente_nome}!`)
      } else if (r.situacao === 'rejeitada') {
        showNotification(
          'Nota rejeitada: ' + r.erros.map(e => `${e.codigo ?? ''} ${e.descricao ?? ''}`.trim()).join('; '),
          'error'
        )
      } else {
        showNotification(r.mensagem || 'Nota em processamento. Verifique em Notas Fiscais.')
      }
      setNfseEmitir(null)
      await loadData()
    } catch (error) {
      const det = error instanceof NfseApiError && error.detalhes.length ? ` (${error.detalhes.join('; ')})` : ''
      showNotification((error instanceof Error ? error.message : 'Erro ao emitir NFS-e') + det, 'error')
    } finally {
      setNfseEmitindo(false)
    }
  }

  const handleSendViaApi = async (fatura: Fatura, tipo: 'cobranca' | 'recobranca') => {
    setSendingApiId(fatura.id)
    try {
      const response = await apiFetch('/api/whatsapp/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ faturaId: fatura.id, tipo }),
      })
      const data = await response.json()
      if (!response.ok) throw new Error(data.error || 'Erro ao enviar')
      await loadData()
      showNotification(`Mensagem enviada para ${fatura.cliente_nome}!`)
    } catch (error) {
      showNotification(
        `Erro: ${error instanceof Error ? error.message : 'Falha no envio'}`,
        'error'
      )
    } finally {
      setSendingApiId(null)
    }
  }

  const handleBatchSendToday = async () => {
    if (!confirm('Disparar cobranças para todas as faturas com vencimento hoje? Para proteger o número de WhatsApp, o envio é feito com intervalos aleatórios de 30 a 60 s entre cada cliente. Mantenha esta página aberta até terminar.')) return

    setBatchSending(true)
    setBatchProgress(null)

    try {
      // Busca faturas pendentes do dia
      const listRes = await apiFetch('/api/whatsapp/batch-today', { method: 'POST' })
      const listData = await listRes.json()
      if (!listRes.ok) throw new Error(listData.error || 'Erro ao buscar faturas')

      const pendentes = listData.faturas as { id: string; cliente_nome: string }[]

      if (pendentes.length === 0) {
        showNotification('Nenhuma fatura pendente para enviar hoje')
        setBatchSending(false)
        return
      }

      const progress = { current: 0, total: pendentes.length, sent: 0, failed: 0 }
      setBatchProgress({ ...progress })

      for (let i = 0; i < pendentes.length; i++) {
        progress.current = i + 1
        setBatchProgress({ ...progress })

        try {
          const enviar = () =>
            apiFetch('/api/whatsapp/send', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ faturaId: pendentes[i].id, tipo: 'cobranca' }),
            })
          let sendRes = await enviar()
          // 429: outro envio (ex.: automação) acabou de sair — espera o indicado e tenta de novo uma vez
          if (sendRes.status === 429) {
            const espera = Number(sendRes.headers.get('Retry-After') || 20) + 5
            await new Promise(resolve => setTimeout(resolve, espera * 1000))
            sendRes = await enviar()
          }

          if (sendRes.ok) {
            progress.sent++
          } else {
            progress.failed++
          }
        } catch {
          progress.failed++
        }

        setBatchProgress({ ...progress })

        // Intervalo aleatório de 30-60 s entre cada cliente (ritmo humano, proteção do número)
        if (i < pendentes.length - 1) {
          const delay = Math.floor(Math.random() * 30001) + 30000
          await new Promise(resolve => setTimeout(resolve, delay))
        }
      }

      await loadData()
      const msg = `${progress.sent} enviada(s)${progress.failed > 0 ? ` | ${progress.failed} com erro` : ''}`
      showNotification(msg, progress.failed > 0 ? 'error' : 'success')
    } catch (error) {
      showNotification(
        `Erro: ${error instanceof Error ? error.message : 'Falha no disparo'}`,
        'error'
      )
    } finally {
      setBatchSending(false)
      setBatchProgress(null)
    }
  }

  const generateInvoices = async () => {
    if (gerando) return
    setGerando(true)
    try {
      const [year, month] = selectedMonth.split('-')
      let count = 0
      const newInvoices: Omit<Fatura, 'id' | 'numero_fatura' | 'created_at' | 'updated_at'>[] = []

      // Uma consulta para o mês inteiro (antes: uma por cliente)
      const ultimoDia = new Date(Number(year), Number(month), 0).getDate()
      const existentes = await faturaService.chavesNoPeriodo(`${year}-${month}-01`, `${year}-${month}-${ultimoDia}`)

      for (const cliente of clientes) {
        if (!cliente.ativo) continue

        // dia 29-31 em mês mais curto vira o último dia do mês (ex.: 30/02 -> 28/02)
        const dia = Math.min(Number(cliente.dia_vencimento) || 1, ultimoDia)
        const dueDate = `${year}-${month}-${String(dia).padStart(2, '0')}`

        const exists = existentes.has(`${cliente.id}|${dueDate}`)

        if (!exists) {
          newInvoices.push({
            cliente_id: cliente.id,
            cliente_nome: cliente.nome,
            descricao: 'Loc. Equipamento e Software para Rastreamento Veicular',
            valor: cliente.valor_mensalidade,
            quantidade_veiculos: cliente.veiculos?.length || 1,
            data_vencimento: dueDate,
            data_emissao: new Date().toISOString().split('T')[0],
            status: 'pendente',
            enviado_whatsapp: false
          })
          count++
        }
      }

      if (count > 0) {
        await faturaService.createMany(newInvoices)
        await loadData()
        showNotification(`${count} fatura(s) gerada(s) com sucesso!`)
      } else {
        showNotification('Todas as faturas deste mês já foram geradas.')
      }
    } catch (error) {
      console.error('Erro ao gerar faturas:', error)
      showNotification('Erro ao gerar faturas')
    } finally {
      setGerando(false)
    }
  }

  // Pagamento: pago -> pergunta a data; demais -> volta para pendente
  const handleStatusClick = async (fatura: Fatura) => {
    if (fatura.status === 'pago') {
      try {
        await faturaService.marcarPendente(fatura.id)
        await loadData()
        showNotification('Fatura voltou para pendente.')
      } catch (error) {
        console.error('Erro ao atualizar status:', error)
        showNotification(
          error instanceof Error && error.message ? error.message : 'Erro ao atualizar status',
          'error'
        )
      }
      return
    }
    setPagamentoData(hojeSaoPaulo())
    setPagamentoFatura(fatura)
  }

  const confirmarPagamento = async () => {
    if (!pagamentoFatura) return
    if (!pagamentoData) {
      showNotification('Informe a data do pagamento', 'error')
      return
    }
    try {
      await faturaService.marcarPago(pagamentoFatura.id, pagamentoData)
      setPagamentoFatura(null)
      await loadData()
      showNotification('Pagamento registrado!')
    } catch (error) {
      console.error('Erro ao registrar pagamento:', error)
      showNotification('Erro ao registrar pagamento', 'error')
    }
  }

  const handlePrintInvoice = (fatura: Fatura) => {
    const cliente = clientes.find(c => c.id === fatura.cliente_id)
    if (cliente) {
      setSelectedInvoice(fatura)
      setSelectedCustomer(cliente)
    }
  }

  const handleSendWhatsapp = async (fatura: Fatura) => {
    const cliente = clientes.find(c => c.id === fatura.cliente_id)
    if (!cliente) return

    // Abre a aba já no clique (senão o navegador bloqueia o pop-up) e preenche o link depois
    const aba = window.open('', '_blank')
    try {
      // Busca a fatura no banco no momento do envio: valor e Pix sempre atualizados
      const atual = await faturaService.getById(fatura.id)
      const pix = Number(atual.valor) > 0 ? pixDaFatura(atual) : undefined
      const link = generateWhatsappLink(cliente.telefone, cliente.nome, atual.data_vencimento, atual.valor, pix)

      if (aba) aba.location.href = link
      else window.open(link, '_blank')

      await faturaService.markWhatsappSent(fatura.id)
      await loadData()
    } catch (error) {
      aba?.close()
      console.error('Erro ao enviar WhatsApp:', error)
      showNotification('Erro ao montar a mensagem de cobrança', 'error')
    }
  }

  const handleEditFatura = (fatura: Fatura) => {
    setEditingFatura(fatura)
    setShowEditModal(true)
  }

  const handleUpdateFatura = async () => {
    if (!editingFatura || salvandoFatura) return
    setSalvandoFatura(true)

    try {
      await faturaService.update(editingFatura.id, {
        ...editingFatura,
        // vencimento alterado: em aberto volta a pendente/atrasado conforme a nova data
        status: statusPorVencimento(editingFatura.data_vencimento, editingFatura.status),
        data_pagamento: editingFatura.status === 'pago' ? (editingFatura.data_pagamento || hojeSaoPaulo()) : null
      })
      await loadData()
      setShowEditModal(false)
      setEditingFatura(null)
      showNotification('Fatura atualizada com sucesso!')
    } catch (error) {
      console.error('Erro ao atualizar fatura:', error)
      showNotification('Erro ao atualizar fatura')
    } finally {
      setSalvandoFatura(false)
    }
  }

  const handleNewFaturaClienteChange = (clienteId: string) => {
    const cliente = clientes.find(c => c.id === clienteId)
    if (!cliente) return
    const [year, month] = selectedMonth.split('-')
    const ultimoDia = new Date(Number(year), Number(month), 0).getDate()
    const dueDate = `${year}-${month}-${String(Math.min(Number(cliente.dia_vencimento) || 1, ultimoDia)).padStart(2, '0')}`
    setNewFatura(prev => ({
      ...prev,
      cliente_id: clienteId,
      cliente_nome: cliente.nome,
      valor: cliente.valor_mensalidade,
      quantidade_veiculos: cliente.veiculos?.length || 1,
      data_vencimento: dueDate
    }))
  }

  const handleCreateFatura = async () => {
    if (!newFatura.cliente_id) {
      showNotification('Selecione um cliente')
      return
    }
    if (!newFatura.data_vencimento) {
      showNotification('Informe a data de vencimento')
      return
    }
    if (!newFatura.valor || newFatura.valor <= 0) {
      showNotification('Informe um valor válido')
      return
    }
    if (salvandoFatura) return
    setSalvandoFatura(true)
    try {
      await faturaService.create({
        ...newFatura,
        status: statusPorVencimento(newFatura.data_vencimento!, newFatura.status!),
        data_pagamento: newFatura.status === 'pago' ? (newFatura.data_pagamento || hojeSaoPaulo()) : null
      })
      await loadData()
      setShowNewModal(false)
      setNewFatura({
        cliente_id: '',
        cliente_nome: '',
        descricao: 'Loc. Equipamento e Software para Rastreamento Veicular',
        valor: 0,
        quantidade_veiculos: 1,
        data_vencimento: '',
        data_emissao: new Date().toISOString().split('T')[0],
        status: 'pendente',
        enviado_whatsapp: false,
        observacoes: ''
      })
      showNotification('Fatura criada com sucesso!')
    } catch (error) {
      console.error('Erro ao criar fatura:', error)
      showNotification('Erro ao criar fatura')
    } finally {
      setSalvandoFatura(false)
    }
  }

  const handleDeleteFatura = async (id: string) => {
    if (confirm('Tem certeza que deseja excluir esta fatura? Esta ação não pode ser desfeita.')) {
      try {
        await faturaService.delete(id)
        await loadData()
        showNotification('Fatura excluída com sucesso!')
      } catch (error) {
        console.error('Erro ao excluir fatura:', error)
        showNotification('Erro ao excluir fatura')
      }
    }
  }

  const handlePrintList = () => {
    window.print()
  }

  // Filtrar faturas por mês, nome do cliente, status e dia de vencimento
  const filteredFaturas = faturas
    .filter(f => f.data_vencimento.startsWith(selectedMonth))
    .filter(f => {
      // Filtro por nome do cliente
      if (searchTerm) {
        return f.cliente_nome.toLowerCase().includes(searchTerm.toLowerCase())
      }
      return true
    })
    .filter(f => {
      // Filtro por status
      if (filterStatus !== 'todos') {
        return f.status === filterStatus
      }
      return true
    })
    .filter(f => {
      // Filtro por dia de vencimento
      if (filterDay !== 'todos') {
        const dia = new Date(f.data_vencimento + 'T00:00:00').getDate()
        return dia.toString() === filterDay
      }
      return true
    })

  const totalPendente = filteredFaturas
    .filter(f => f.status === 'pendente')
    .reduce((acc, f) => acc + f.valor, 0)

  const totalPago = filteredFaturas
    .filter(f => f.status === 'pago')
    .reduce((acc, f) => acc + f.valor, 0)

  const totalAtrasado = filteredFaturas
    .filter(f => f.status === 'atrasado')
    .reduce((acc, f) => acc + f.valor, 0)

  if (loading) {
    return (
      <MainLayout>
        <div className="flex items-center justify-center h-64">
          <div className="text-center">
            <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-primary-600 mx-auto mb-4"></div>
            <p className="text-gray-600">Carregando faturas...</p>
          </div>
        </div>
      </MainLayout>
    )
  }

  return (
    <MainLayout>
      <div className="space-y-6">
        {/* Notificação */}
        {notification && (
          <div className={`fixed top-4 right-4 text-white px-4 py-3 rounded-lg shadow-lg z-50 ${
            notificationType === 'error' ? 'bg-red-600' : 'bg-green-600 animate-bounce'
          }`}>
            {notificationType === 'error' ? '⚠️' : '✓'} {notification}
          </div>
        )}

        {/* Cabeçalho para impressão */}
        <div className="hidden print:block mb-4">
          <h1 className="text-2xl font-bold text-gray-800 mb-2">Relatório de Faturas</h1>
          <p className="text-sm text-gray-600">
            Período: {selectedMonth.split('-')[1]}/{selectedMonth.split('-')[0]}
          </p>
          {searchTerm && <p className="text-sm text-gray-600">Cliente filtrado: {searchTerm}</p>}
          {filterStatus !== 'todos' && <p className="text-sm text-gray-600">Status: {filterStatus === 'pendente' ? 'Pendente' : 'Pago'}</p>}
          {filterDay !== 'todos' && <p className="text-sm text-gray-600">Dia de vencimento: {filterDay}</p>}
        </div>

        {/* Header */}
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 print:hidden">
          <h1 className="text-3xl font-bold text-gray-800">Gestão de Faturas</h1>
          <div className="flex flex-col sm:flex-row gap-3 w-full sm:w-auto print:hidden">
            <input
              type="month"
              value={selectedMonth}
              onChange={(e) => setSelectedMonth(e.target.value)}
              className="px-4 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-primary-500"
            />
            <button
              onClick={handlePrintList}
              className="bg-blue-600 hover:bg-blue-700 text-white px-4 py-2 rounded-lg flex items-center justify-center gap-2 transition-colors"
            >
              🖨️ Imprimir Lista
            </button>
            <button
              onClick={() => setShowNewModal(true)}
              className="bg-primary-600 hover:bg-primary-700 text-white px-4 py-2 rounded-lg flex items-center justify-center gap-2 transition-colors"
            >
              ➕ Nova Fatura
            </button>
            <button
              onClick={generateInvoices}
              disabled={gerando}
              className="bg-green-600 hover:bg-green-700 disabled:bg-green-300 text-white px-4 py-2 rounded-lg flex items-center justify-center gap-2 transition-colors"
            >
              {gerando ? '⏳ Gerando...' : '🔄 Gerar Faturas'}
            </button>
            <button
              onClick={handleBatchSendToday}
              disabled={batchSending}
              className="bg-teal-600 hover:bg-teal-700 disabled:bg-teal-400 text-white px-4 py-2 rounded-lg flex items-center justify-center gap-2 transition-colors"
              title="Envia via WhatsApp para todas as faturas com vencimento hoje ainda não enviadas"
            >
              {batchSending && batchProgress
                ? `⏳ ${batchProgress.current}/${batchProgress.total} (${batchProgress.sent} ok${batchProgress.failed > 0 ? `, ${batchProgress.failed} erro` : ''})`
                : '📲 Disparar Cobranças'}
            </button>
          </div>
        </div>

        {/* Barra de Filtros */}
        <div className="bg-white rounded-lg shadow-md p-4 print:hidden">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-2">
                Buscar por Cliente
              </label>
              <input
                type="text"
                placeholder="Digite o nome do cliente..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-primary-500"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-2">
                Dia de Vencimento
              </label>
              <select
                value={filterDay}
                onChange={(e) => setFilterDay(e.target.value)}
                className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-primary-500 bg-white"
              >
                <option value="todos">Todos os Dias</option>
                {Array.from({ length: 31 }, (_, i) => i + 1).map(day => (
                  <option key={day} value={day.toString()}>Dia {day}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-2">
                Status
              </label>
              <select
                value={filterStatus}
                onChange={(e) => setFilterStatus(e.target.value)}
                className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-primary-500 bg-white"
              >
                <option value="todos">Todos os Status</option>
                <option value="pendente">Pendente</option>
                <option value="pago">Pago</option>
                <option value="atrasado">Atrasado</option>
              </select>
            </div>
          </div>
          {(searchTerm || filterStatus !== 'todos' || filterDay !== 'todos') && (
            <div className="mt-3 flex flex-wrap items-center gap-2 text-sm text-gray-600">
              <span className="font-medium">Filtros ativos:</span>
              {searchTerm && (
                <span className="bg-primary-100 text-primary-700 px-2 py-1 rounded">
                  Cliente: &quot;{searchTerm}&quot;
                </span>
              )}
              {filterDay !== 'todos' && (
                <span className="bg-blue-100 text-blue-700 px-2 py-1 rounded">
                  Dia: {filterDay}
                </span>
              )}
              {filterStatus !== 'todos' && (
                <span className="bg-green-100 text-green-700 px-2 py-1 rounded">
                  Status: {filterStatus}
                </span>
              )}
              <button
                onClick={() => {
                  setSearchTerm('')
                  setFilterStatus('todos')
                  setFilterDay('todos')
                }}
                className="text-red-600 hover:text-red-700 ml-2"
              >
                ✕ Limpar filtros
              </button>
            </div>
          )}
        </div>

        {/* Cards de Resumo */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3 md:gap-6">
          <div className="bg-white rounded-lg shadow-md p-3 md:p-6">
            <h3 className="text-xs md:text-lg font-semibold text-gray-700 mb-1 md:mb-2">Total</h3>
            <p className="text-xl md:text-3xl font-bold text-primary-600">{filteredFaturas.length}</p>
            <p className="text-xs text-gray-600 mt-1">no período</p>
          </div>
          <div className="bg-white rounded-lg shadow-md p-3 md:p-6">
            <h3 className="text-xs md:text-lg font-semibold text-gray-700 mb-1 md:mb-2">Pendentes</h3>
            <p className="text-base md:text-3xl font-bold text-yellow-600">{formatCurrency(totalPendente)}</p>
            <p className="text-xs text-gray-600 mt-1">{filteredFaturas.filter(f => f.status === 'pendente').length} fatura(s)</p>
          </div>
          <div className="bg-white rounded-lg shadow-md p-3 md:p-6 border-l-4 border-red-500">
            <h3 className="text-xs md:text-lg font-semibold text-gray-700 mb-1 md:mb-2">Atrasadas</h3>
            <p className="text-base md:text-3xl font-bold text-red-600">{formatCurrency(totalAtrasado)}</p>
            <p className="text-xs text-gray-600 mt-1">{filteredFaturas.filter(f => f.status === 'atrasado').length} vencida(s)</p>
          </div>
          <div className="bg-white rounded-lg shadow-md p-3 md:p-6">
            <h3 className="text-xs md:text-lg font-semibold text-gray-700 mb-1 md:mb-2">Pagas</h3>
            <p className="text-base md:text-3xl font-bold text-green-600">{formatCurrency(totalPago)}</p>
            <p className="text-xs text-gray-600 mt-1">{filteredFaturas.filter(f => f.status === 'pago').length} fatura(s)</p>
          </div>
        </div>

        {/* Tabela de Faturas */}
        <div className="bg-white rounded-lg shadow-md overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead className="bg-gray-50">
                <tr>
                  <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                    Vencimento
                  </th>
                  <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                    Cliente
                  </th>
                  <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                    Valor
                  </th>
                  <th className="px-6 py-3 text-center text-xs font-medium text-gray-500 uppercase tracking-wider">
                    Status
                  </th>
                  <th className="px-6 py-3 text-center text-xs font-medium text-gray-500 uppercase tracking-wider print:hidden">
                    NFS-e
                  </th>
                  <th className="px-6 py-3 text-center text-xs font-medium text-gray-500 uppercase tracking-wider print:hidden">
                    WhatsApp
                  </th>
                  <th className="px-6 py-3 text-center text-xs font-medium text-gray-500 uppercase tracking-wider print:hidden">
                    Ações
                  </th>
                </tr>
              </thead>
              <tbody className="bg-white divide-y divide-gray-200">
                {filteredFaturas.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-6 py-8 text-center text-gray-500">
                      Nenhuma fatura encontrada para este período. Clique em &quot;Gerar Faturas&quot; para criar.
                    </td>
                  </tr>
                ) : (
                  filteredFaturas.map((fatura) => (
                    <tr key={fatura.id} className="hover:bg-gray-50">
                      <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-900">
                        {formatDate(fatura.data_vencimento)}
                      </td>
                      <td className="px-6 py-4 text-sm text-gray-900 font-medium">
                        {fatura.cliente_nome}
                      </td>
                      <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-900 font-bold">
                        {formatCurrency(fatura.valor)}
                      </td>
                      <td className="px-6 py-4 whitespace-nowrap text-center">
                        <button
                          onClick={() => handleStatusClick(fatura)}
                          className={`px-3 py-1 rounded-full text-xs font-bold border-2 transition-colors ${
                            fatura.status === 'pago'
                              ? 'border-green-500 text-green-600 bg-green-50 hover:bg-green-100'
                              : fatura.status === 'atrasado'
                              ? 'border-red-500 text-red-600 bg-red-50 hover:bg-red-100'
                              : 'border-yellow-500 text-yellow-600 bg-yellow-50 hover:bg-yellow-100'
                          }`}
                          title={fatura.status === 'pago' ? 'Clique para voltar para pendente' : 'Clique para marcar como pago'}
                        >
                          {fatura.status === 'pago' ? '✓ PAGO' : fatura.status === 'atrasado' ? '⚠ ATRASADO' : '⏱ PENDENTE'}
                        </button>
                        {fatura.status === 'pago' && fatura.data_pagamento && (
                          <div className="text-xs text-gray-500 mt-1">{formatDate(fatura.data_pagamento)}</div>
                        )}
                      </td>
                      <td className="px-6 py-4 whitespace-nowrap text-center text-xs print:hidden">
                        {(() => {
                          if (fatura.status !== 'pago') return <span className="text-gray-400">—</span>
                          const nota = notasFatura[fatura.id]
                          if (nota?.situacao === 'emitida') {
                            return (
                              <Link href="/notas-fiscais" className="text-green-600 font-medium hover:underline">
                                nº {nota.numero_nfse} ✓
                              </Link>
                            )
                          }
                          if (nota?.situacao === 'processando') {
                            return (
                              <Link href="/notas-fiscais" className="bg-blue-100 text-blue-700 px-2 py-1 rounded-full font-bold">
                                ⏳ processando
                              </Link>
                            )
                          }
                          return (
                            <div className="flex flex-col items-center gap-1">
                              {nota?.situacao === 'rejeitada' && (
                                <Link href="/notas-fiscais" className="bg-red-100 text-red-700 px-2 py-1 rounded-full font-bold">
                                  ⚠ rejeitada
                                </Link>
                              )}
                              <button
                                onClick={() => setNfseEmitir(fatura)}
                                className="bg-primary-600 hover:bg-primary-700 text-white px-2 py-1 rounded transition-colors"
                              >
                                Emitir
                              </button>
                            </div>
                          )
                        })()}
                      </td>
                      <td className="px-6 py-4 whitespace-nowrap text-center print:hidden">
                        {fatura.enviado_whatsapp ? (
                          <span className="text-green-600 text-xs">✓ Enviado</span>
                        ) : (
                          <span className="text-gray-400 text-xs">Não enviado</span>
                        )}
                      </td>
                      <td className="px-6 py-4 whitespace-nowrap text-center print:hidden">
                        <div className="flex justify-center gap-2">
                          {fatura.status !== 'pago' && (
                            <button
                              onClick={() => handleSendViaApi(fatura, fatura.status === 'atrasado' ? 'recobranca' : 'cobranca')}
                              disabled={sendingApiId === fatura.id}
                              className={`p-2 rounded text-white transition-colors ${
                                fatura.status === 'atrasado'
                                  ? 'bg-orange-500 hover:bg-orange-600 disabled:bg-orange-300'
                                  : 'bg-teal-600 hover:bg-teal-700 disabled:bg-teal-400'
                              }`}
                              title={fatura.status === 'atrasado' ? 'Enviar Recobrança via API' : 'Enviar Cobrança via API'}
                            >
                              {sendingApiId === fatura.id ? '⏳' : '📲'}
                            </button>
                          )}
                          {fatura.status !== 'pago' && (
                            <button
                              onClick={() => handleSendWhatsapp(fatura)}
                              className="bg-green-600 p-2 rounded text-white hover:bg-green-700 transition-colors"
                              title="Abrir WhatsApp manualmente"
                            >
                              💬
                            </button>
                          )}
                          <button
                            onClick={() => handlePrintInvoice(fatura)}
                            className="bg-blue-600 p-2 rounded text-white hover:bg-blue-700 transition-colors"
                            title="Visualizar/Imprimir Fatura"
                          >
                            🖨️
                          </button>
                          <button
                            onClick={() => handleEditFatura(fatura)}
                            className="bg-yellow-600 p-2 rounded text-white hover:bg-yellow-700 transition-colors"
                            title="Editar Fatura"
                          >
                            ✏️
                          </button>
                          <button
                            onClick={() => handleDeleteFatura(fatura.id)}
                            className="bg-red-600 p-2 rounded text-white hover:bg-red-700 transition-colors"
                            title="Excluir Fatura"
                          >
                            🗑️
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Modal de Visualização da Fatura */}
      {selectedInvoice && selectedCustomer && (
        <InvoiceModal
          invoice={selectedInvoice}
          customer={selectedCustomer}
          onClose={() => {
            setSelectedInvoice(null)
            setSelectedCustomer(null)
          }}
        />
      )}

      {/* Modal de Nova Fatura (inserção manual) */}
      {showNewModal && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-lg shadow-xl w-full max-w-md p-6 max-h-[90vh] overflow-y-auto">
            <h2 className="text-2xl font-bold text-gray-800 mb-4">Nova Fatura Manual</h2>

            <div className="space-y-4">
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  Cliente *
                </label>
                <select
                  value={newFatura.cliente_id}
                  onChange={(e) => handleNewFaturaClienteChange(e.target.value)}
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-primary-500 bg-white"
                >
                  <option value="">Selecione um cliente...</option>
                  {clientes
                    .filter(c => c.ativo)
                    .sort((a, b) => a.nome.localeCompare(b.nome))
                    .map(c => (
                      <option key={c.id} value={c.id}>{c.nome}</option>
                    ))
                  }
                </select>
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  Descrição *
                </label>
                <input
                  type="text"
                  value={newFatura.descricao}
                  onChange={(e) => setNewFatura({ ...newFatura, descricao: e.target.value })}
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-primary-500"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">
                    Valor (R$) *
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={newFatura.valor || ''}
                    onChange={(e) => setNewFatura({ ...newFatura, valor: parseFloat(e.target.value) || 0 })}
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-primary-500"
                    placeholder="0,00"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">
                    Qtd. Veículos
                  </label>
                  <input
                    type="number"
                    min="1"
                    value={newFatura.quantidade_veiculos}
                    onChange={(e) => setNewFatura({ ...newFatura, quantidade_veiculos: parseInt(e.target.value) || 1 })}
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-primary-500"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">
                    Data de Vencimento *
                  </label>
                  <input
                    type="date"
                    value={newFatura.data_vencimento}
                    onChange={(e) => setNewFatura({ ...newFatura, data_vencimento: e.target.value })}
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-primary-500"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">
                    Data de Emissão *
                  </label>
                  <input
                    type="date"
                    value={newFatura.data_emissao}
                    onChange={(e) => setNewFatura({ ...newFatura, data_emissao: e.target.value })}
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-primary-500"
                  />
                </div>
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  Status
                </label>
                <select
                  value={newFatura.status}
                  onChange={(e) => setNewFatura({ ...newFatura, status: e.target.value as 'pendente' | 'pago' })}
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-primary-500 bg-white"
                >
                  <option value="pendente">Pendente</option>
                  <option value="pago">Pago</option>
                </select>
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  Observações
                </label>
                <textarea
                  value={newFatura.observacoes || ''}
                  onChange={(e) => setNewFatura({ ...newFatura, observacoes: e.target.value })}
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-primary-500"
                  rows={3}
                  placeholder="Observações adicionais..."
                />
              </div>
            </div>

            <div className="flex gap-3 mt-6">
              <button
                onClick={() => {
                  setShowNewModal(false)
                  setNewFatura({
                    cliente_id: '',
                    cliente_nome: '',
                    descricao: 'Loc. Equipamento e Software para Rastreamento Veicular',
                    valor: 0,
                    quantidade_veiculos: 1,
                    data_vencimento: '',
                    data_emissao: new Date().toISOString().split('T')[0],
                    status: 'pendente',
                    enviado_whatsapp: false,
                    observacoes: ''
                  })
                }}
                className="flex-1 px-4 py-2 border border-gray-300 rounded-lg text-gray-700 hover:bg-gray-50 transition-colors"
              >
                Cancelar
              </button>
              <button
                onClick={handleCreateFatura}
                disabled={salvandoFatura}
                className="flex-1 px-4 py-2 bg-primary-600 text-white rounded-lg hover:bg-primary-700 disabled:bg-primary-300 transition-colors"
              >
                {salvandoFatura ? 'Salvando...' : 'Criar Fatura'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal de Editar Fatura */}
      {showEditModal && editingFatura && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-lg shadow-xl w-full max-w-md p-6">
            <h2 className="text-2xl font-bold text-gray-800 mb-4">Editar Fatura</h2>

            <div className="space-y-4">
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  Cliente
                </label>
                <input
                  type="text"
                  value={editingFatura.cliente_nome}
                  disabled
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg bg-gray-100 cursor-not-allowed"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  Descrição *
                </label>
                <input
                  type="text"
                  value={editingFatura.descricao}
                  onChange={(e) => setEditingFatura({ ...editingFatura, descricao: e.target.value })}
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-primary-500"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  Valor *
                </label>
                <input
                  type="number"
                  step="0.01"
                  value={editingFatura.valor}
                  onChange={(e) => setEditingFatura({ ...editingFatura, valor: parseFloat(e.target.value) })}
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-primary-500"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  Data de Vencimento *
                </label>
                <input
                  type="date"
                  value={editingFatura.data_vencimento}
                  onChange={(e) => setEditingFatura({ ...editingFatura, data_vencimento: e.target.value })}
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-primary-500"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  Data de Emissão *
                </label>
                <input
                  type="date"
                  value={editingFatura.data_emissao}
                  onChange={(e) => setEditingFatura({ ...editingFatura, data_emissao: e.target.value })}
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-primary-500"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  Observações
                </label>
                <textarea
                  value={editingFatura.observacoes || ''}
                  onChange={(e) => setEditingFatura({ ...editingFatura, observacoes: e.target.value })}
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-primary-500"
                  rows={3}
                  placeholder="Observações adicionais..."
                />
              </div>
            </div>

            <div className="flex gap-3 mt-6">
              <button
                onClick={() => {
                  setShowEditModal(false)
                  setEditingFatura(null)
                }}
                className="flex-1 px-4 py-2 border border-gray-300 rounded-lg text-gray-700 hover:bg-gray-50 transition-colors"
              >
                Cancelar
              </button>
              <button
                onClick={handleUpdateFatura}
                disabled={salvandoFatura}
                className="flex-1 px-4 py-2 bg-primary-600 text-white rounded-lg hover:bg-primary-700 disabled:bg-primary-300 transition-colors"
              >
                {salvandoFatura ? 'Salvando...' : 'Salvar Alterações'}
              </button>
            </div>
          </div>
        </div>
      )}

      {nfseEmitir && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-xl shadow-xl w-full max-w-sm p-6">
            <h3 className="text-lg font-bold text-gray-900 mb-3">Emitir NFS-e</h3>
            <div className="text-sm text-gray-700 space-y-1">
              <p><span className="text-gray-500">Cliente:</span> <strong>{nfseEmitir.cliente_nome}</strong></p>
              <p><span className="text-gray-500">Valor:</span> <strong>{formatCurrency(nfseEmitir.valor)}</strong></p>
            </div>
            <p className="text-xs text-gray-500 mt-3">A nota será enviada ao governo (Portal Nacional da NFS-e).</p>
            <div className="flex gap-3 mt-6">
              <button
                onClick={() => setNfseEmitir(null)}
                disabled={nfseEmitindo}
                className="flex-1 px-4 py-2 border border-gray-300 rounded-lg text-gray-700 hover:bg-gray-50 transition-colors"
              >
                Cancelar
              </button>
              <button
                onClick={confirmarEmissaoNfse}
                disabled={nfseEmitindo}
                className="flex-1 px-4 py-2 bg-primary-600 text-white rounded-lg hover:bg-primary-700 disabled:bg-primary-300 transition-colors"
              >
                {nfseEmitindo ? '⏳ Emitindo...' : 'Emitir'}
              </button>
            </div>
          </div>
        </div>
      )}

      {pagamentoFatura && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-xl shadow-xl w-full max-w-sm p-6">
            <h3 className="text-lg font-bold text-gray-900 mb-1">Registrar pagamento</h3>
            <p className="text-sm text-gray-600 mb-4">{pagamentoFatura.cliente_nome}</p>
            <label className="block text-sm font-medium text-gray-700 mb-1">
              Data do pagamento *
            </label>
            <input
              type="date"
              required
              value={pagamentoData}
              onChange={(e) => setPagamentoData(e.target.value)}
              className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-primary-500"
            />
            <div className="flex gap-3 mt-6">
              <button
                onClick={() => setPagamentoFatura(null)}
                className="flex-1 px-4 py-2 border border-gray-300 rounded-lg text-gray-700 hover:bg-gray-50 transition-colors"
              >
                Cancelar
              </button>
              <button
                onClick={confirmarPagamento}
                className="flex-1 px-4 py-2 bg-primary-600 text-white rounded-lg hover:bg-primary-700 transition-colors"
              >
                Confirmar
              </button>
            </div>
          </div>
        </div>
      )}
    </MainLayout>
  )
}
