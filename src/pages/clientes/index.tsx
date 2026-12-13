import { useState, useEffect } from 'react'
import MainLayout from '@/components/Layout/MainLayout'
import { Cliente, Veiculo } from '@/types'
import { formatCurrency, formatPhone, formatCNPJ } from '@/utils/formatters'
import { clienteService } from '@/services/clienteService'
import { veiculoService } from '@/services/veiculoService'
import { useViaCep } from '@/hooks/useViaCep'
import { apiFetch } from '@/lib/apiFetch'
import { CamposEnderecoNfse, AvisoDocumento } from '@/components/Clientes/CamposEnderecoNfse'

export default function ClientesPage() {
  const [clientes, setClientes] = useState<Cliente[]>([])
  const [loading, setLoading] = useState(true)
  const [showAddModal, setShowAddModal] = useState(false)
  const [showEditModal, setShowEditModal] = useState(false)
  const [editingCliente, setEditingCliente] = useState<Cliente | null>(null)
  const [notification, setNotification] = useState<string | null>(null)
  const [searchTerm, setSearchTerm] = useState('')

  const [newCliente, setNewCliente] = useState<Partial<Cliente>>({
    nome: '',
    cnpj: '',
    telefone: '',
    email: '',
    endereco: '',
    bairro: '',
    cidade: '',
    estado: 'PR',
    cep: '',
    valor_mensalidade: 39.90,
    dia_vencimento: '10',
    login_plataforma: '',
    possui_assistencia: false,
    veiculos: [],
    ativo: true
  })

  const [ibgeRodando, setIbgeRodando] = useState(false)
  // trava contra duplo clique: salvar demora (veículos são gravados um a um) e cada clique
  // extra recriava os veículos novos (ids temporários) — foi o que duplicou a frota da PASM
  const [salvando, setSalvando] = useState(false)

  /** Placas repetidas na própria lista do formulário (ignora traço/espaço). */
  const placasRepetidas = (veiculos?: Veiculo[]): string[] => {
    const vistos = new Map<string, number>()
    for (const v of veiculos || []) {
      const p = (v.placa || '').toUpperCase().replace(/[^A-Z0-9]/g, '')
      if (p) vistos.set(p, (vistos.get(p) || 0) + 1)
    }
    return Array.from(vistos.entries()).filter(([, n]) => n > 1).map(([p]) => p)
  }
  const [relatorioIbge, setRelatorioIbge] = useState<null | {
    verificados: number
    atualizados: { id: string; nome: string; ibge: string; origem: string; observacao?: string }[]
    pendentes: { id: string; nome: string; observacao?: string }[]
  }>(null)

  const atualizarIbge = async () => {
    setIbgeRodando(true)
    try {
      const r = await apiFetch('/api/clientes/atualizar-ibge', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ todos: false }),
      })
      const data = await r.json()
      if (!r.ok) throw new Error(data.error || `HTTP ${r.status}`)
      setRelatorioIbge(data)
      await loadClientes()
    } catch (e) {
      showNotification('Erro ao atualizar códigos IBGE: ' + (e instanceof Error ? e.message : ''))
    } finally {
      setIbgeRodando(false)
    }
  }

  const cepEdicao = useViaCep(editingCliente || {}, (patch) =>
    setEditingCliente((prev) => (prev ? { ...prev, ...patch } : prev))
  )
  const cepNovo = useViaCep(newCliente, (patch) =>
    setNewCliente((prev) => ({ ...prev, ...patch }))
  )

  const estados = [
    'AC', 'AL', 'AP', 'AM', 'BA', 'CE', 'DF', 'ES', 'GO', 'MA',
    'MT', 'MS', 'MG', 'PA', 'PB', 'PR', 'PE', 'PI', 'RJ', 'RN',
    'RS', 'RO', 'RR', 'SC', 'SP', 'SE', 'TO'
  ]

  // Carregar clientes do Supabase
  useEffect(() => {
    loadClientes()
  }, [])

  const loadClientes = async () => {
    try {
      setLoading(true)
      const data = await clienteService.getAll()
      setClientes(data)
    } catch (error) {
      console.error('Erro ao carregar clientes:', error)
      showNotification('Erro ao carregar clientes')
    } finally {
      setLoading(false)
    }
  }

  const showNotification = (message: string) => {
    setNotification(message)
    setTimeout(() => setNotification(null), 3000)
  }

  /** Nomes de OUTROS cadastros com o mesmo CPF/CNPJ (compara só os dígitos). */
  const outrosComMesmoDocumento = (documento?: string, excluirId?: string): string[] => {
    const d = (documento || '').replace(/\D/g, '')
    if (d.length < 11) return []
    return clientes.filter(c => c.id !== excluirId && (c.cnpj || '').replace(/\D/g, '') === d).map(c => c.nome)
  }

  const confirmarDocumentoRepetido = (documento?: string, excluirId?: string): boolean => {
    const outros = outrosComMesmoDocumento(documento, excluirId)
    if (!outros.length) return true
    return window.confirm(
      `Este CPF/CNPJ já está cadastrado em: ${outros.join(', ')}.\n\n` +
        'Deseja salvar mesmo assim, como um cadastro separado (faturas, cobranças e notas independentes)?'
    )
  }

  const mensagemErroSalvar = (error: any, padrao: string) =>
    error?.code === '23505' || /duplicate key|clientes_cnpj_key/i.test(String(error?.message))
      ? 'Este CPF/CNPJ já existe e o banco ainda bloqueia repetição. Rode supabase-migration-clientes-cnpj-repetido.sql no Supabase.'
      : padrao

  const handleAddCliente = async () => {
    if (!newCliente.nome || !newCliente.cnpj || !newCliente.telefone) {
      showNotification('Preencha todos os campos obrigatórios!')
      return
    }
    if (!confirmarDocumentoRepetido(newCliente.cnpj)) return
    const repetidasNovo = placasRepetidas(newCliente.veiculos)
    if (repetidasNovo.length) {
      showNotification(`Placa repetida na lista: ${repetidasNovo.join(', ')}`)
      return
    }
    if (salvando) return
    setSalvando(true)

    try {
      const { veiculos, ...clienteData } = newCliente
      const clienteCriado = await clienteService.create(clienteData as any)

      // Se há veículos, criar cada um
      if (veiculos && veiculos.length > 0) {
        for (const veiculo of veiculos) {
          const { id, ...veiculoData } = veiculo
          await veiculoService.create({
            ...veiculoData,
            cliente_id: clienteCriado.id
          })
        }
      }

      await loadClientes()
      setShowAddModal(false)
      setNewCliente({
        nome: '',
        cnpj: '',
        telefone: '',
        email: '',
        endereco: '',
        bairro: '',
        cidade: '',
        estado: 'PR',
        cep: '',
        valor_mensalidade: 39.90,
        dia_vencimento: '10',
        login_plataforma: '',
        possui_assistencia: false,
        veiculos: [],
        ativo: true
      })
      showNotification('Cliente adicionado com sucesso!')
    } catch (error) {
      console.error('Erro ao adicionar cliente:', error)
      showNotification(mensagemErroSalvar(error, 'Erro ao adicionar cliente'))
    } finally {
      setSalvando(false)
    }
  }

  const toggleAtivo = async (id: string) => {
    try {
      await clienteService.toggleAtivo(id)
      await loadClientes()
      showNotification('Status atualizado!')
    } catch (error) {
      console.error('Erro ao atualizar status:', error)
      showNotification('Erro ao atualizar status')
    }
  }

  const handleEditCliente = (cliente: Cliente) => {
    setEditingCliente(cliente)
    setShowEditModal(true)
    // cadastro antigo com CEP mas sem código IBGE: consulta na hora de abrir
    if (cliente.cep && !cliente.codigo_ibge) cepEdicao.buscar(cliente.cep)
  }

  const handleUpdateCliente = async () => {
    if (!editingCliente) return
    if (!confirmarDocumentoRepetido(editingCliente.cnpj, editingCliente.id)) return
    const repetidasEdicao = placasRepetidas(editingCliente.veiculos)
    if (repetidasEdicao.length) {
      showNotification(`Placa repetida na lista: ${repetidasEdicao.join(', ')}`)
      return
    }
    if (salvando) return
    setSalvando(true)

    try {
      const { veiculos, ...clienteData } = editingCliente
      await clienteService.update(editingCliente.id, clienteData)

      // Buscar veículos existentes
      const veiculosExistentes = await veiculoService.getByClienteId(editingCliente.id)

      // Remover veículos que não estão mais na lista
      for (const veiculoExistente of veiculosExistentes) {
        const aindaExists = veiculos?.find(v => v.id === veiculoExistente.id)
        if (!aindaExists) {
          await veiculoService.delete(veiculoExistente.id)
        }
      }

      // Atualizar ou criar veículos
      if (veiculos && veiculos.length > 0) {
        for (const veiculo of veiculos) {
          if (veiculo.id && veiculo.id.toString().length > 20) {
            // UUID do Supabase - atualizar
            const { id, ...veiculoData } = veiculo
            await veiculoService.update(id, veiculoData)
          } else {
            // ID temporário - criar novo
            const { id, ...veiculoData } = veiculo
            await veiculoService.create({
              ...veiculoData,
              cliente_id: editingCliente.id
            })
          }
        }
      }

      await loadClientes()
      setShowEditModal(false)
      setEditingCliente(null)
      showNotification('Cliente atualizado com sucesso!')
    } catch (error) {
      console.error('Erro ao atualizar cliente:', error)
      showNotification(mensagemErroSalvar(error, 'Erro ao atualizar cliente'))
    } finally {
      setSalvando(false)
    }
  }

  const handleDeleteCliente = async (id: string) => {
    if (confirm('Tem certeza que deseja excluir este cliente? Esta ação não pode ser desfeita.')) {
      try {
        await clienteService.delete(id)
        await loadClientes()
        showNotification('Cliente excluído com sucesso!')
      } catch (error) {
        console.error('Erro ao excluir cliente:', error)
        showNotification('Erro ao excluir cliente')
      }
    }
  }

  const filteredClientes = clientes.filter(c =>
    c.nome.toLowerCase().includes(searchTerm.toLowerCase()) ||
    c.cnpj.includes(searchTerm) ||
    c.telefone.includes(searchTerm)
  )

  const clientesAtivos = clientes.filter(c => c.ativo).length
  const receitaMensal = clientes
    .filter(c => c.ativo)
    .reduce((acc, c) => acc + c.valor_mensalidade, 0)

  if (loading) {
    return (
      <MainLayout>
        <div className="flex items-center justify-center h-64">
          <div className="text-center">
            <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-primary-600 mx-auto mb-4"></div>
            <p className="text-gray-600">Carregando clientes...</p>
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
          <div className="fixed top-4 right-4 bg-green-600 text-white px-4 py-3 rounded-lg shadow-lg z-50 animate-bounce">
            ✓ {notification}
          </div>
        )}

        {/* Header */}
        <div className="flex justify-between items-center">
          <h1 className="text-3xl font-bold text-gray-800">Gestão de Clientes</h1>
          <div className="flex gap-2">
            <button
              onClick={atualizarIbge}
              disabled={ibgeRodando}
              title="Preenche o código IBGE do município (NFS-e) pelo CEP ou pela cidade, para quem ainda não tem"
              className="border border-gray-300 hover:bg-gray-50 disabled:opacity-50 text-gray-700 px-4 py-2 rounded-lg flex items-center gap-2 transition-colors"
            >
              {ibgeRodando ? '⏳ Atualizando...' : '🗺️ Atualizar códigos IBGE'}
            </button>
            <button
              onClick={() => setShowAddModal(true)}
              className="bg-primary-600 hover:bg-primary-700 text-white px-4 py-2 rounded-lg flex items-center gap-2 transition-colors"
            >
              ➕ Novo Cliente
            </button>
          </div>
        </div>

        {relatorioIbge && (
          <div className="bg-white rounded-lg shadow-md p-4 text-sm">
            <div className="flex justify-between items-start gap-4">
              <p className="text-gray-700">
                <strong>Códigos IBGE:</strong> {relatorioIbge.verificados} cliente(s) sem código verificados ·{' '}
                <span className="text-green-700">{relatorioIbge.atualizados.length} atualizado(s)</span>
                {relatorioIbge.pendentes.length > 0 && (
                  <> · <span className="text-red-600">{relatorioIbge.pendentes.length} para regularizar</span></>
                )}
              </p>
              <button onClick={() => setRelatorioIbge(null)} className="text-gray-400 hover:text-gray-600">✕</button>
            </div>
            {relatorioIbge.pendentes.length > 0 && (
              <ul className="mt-2 space-y-1">
                {relatorioIbge.pendentes.map(p => {
                  const c = clientes.find(x => x.id === p.id)
                  return (
                    <li key={p.id} className="text-red-700">
                      ✗ <button className="underline font-medium" onClick={() => c && handleEditCliente(c)}>{p.nome}</button> — {p.observacao}
                    </li>
                  )
                })}
              </ul>
            )}
            {relatorioIbge.atualizados.some(a => a.observacao) && (
              <ul className="mt-2 space-y-1">
                {relatorioIbge.atualizados.filter(a => a.observacao).map(a => (
                  <li key={a.id} className="text-amber-700">⚠ {a.nome} — {a.observacao}</li>
                ))}
              </ul>
            )}
          </div>
        )}

        {/* Cards de Resumo */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 md:gap-6">
          <div className="bg-white rounded-lg shadow-md p-4 md:p-6">
            <h3 className="text-sm md:text-lg font-semibold text-gray-700 mb-1 md:mb-2">Total de Clientes</h3>
            <p className="text-2xl md:text-3xl font-bold text-primary-600">{clientes.length}</p>
            <p className="text-xs text-gray-600 mt-1 md:mt-2">cadastrados no sistema</p>
          </div>
          <div className="bg-white rounded-lg shadow-md p-4 md:p-6">
            <h3 className="text-sm md:text-lg font-semibold text-gray-700 mb-1 md:mb-2">Clientes Ativos</h3>
            <p className="text-2xl md:text-3xl font-bold text-green-600">{clientesAtivos}</p>
            <p className="text-xs text-gray-600 mt-1 md:mt-2">com contrato ativo</p>
          </div>
          <div className="bg-white rounded-lg shadow-md p-4 md:p-6">
            <h3 className="text-sm md:text-lg font-semibold text-gray-700 mb-1 md:mb-2">Receita Recorrente</h3>
            <p className="text-2xl md:text-3xl font-bold text-blue-600">{formatCurrency(receitaMensal)}</p>
            <p className="text-xs text-gray-600 mt-1 md:mt-2">de clientes ativos</p>
          </div>
        </div>

        {/* Barra de Busca */}
        <div className="bg-white rounded-lg shadow-md p-4">
          <input
            type="text"
            placeholder="Buscar por nome, CNPJ ou telefone..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-primary-500"
          />
        </div>

        {/* Grid de Clientes */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {filteredClientes.length === 0 ? (
            <div className="col-span-2 bg-white rounded-lg shadow-md p-8 text-center text-gray-500">
              Nenhum cliente encontrado.
            </div>
          ) : (
            filteredClientes.map((cliente) => (
              <div key={cliente.id} className="bg-white rounded-lg shadow-md p-6 hover:shadow-lg transition-shadow">
                <div className="flex justify-between items-start mb-4">
                  <div>
                    <h3 className="text-lg font-bold text-gray-800">{cliente.nome}</h3>
                    <p className="text-sm text-gray-600">CNPJ: {formatCNPJ(cliente.cnpj)}</p>
                  </div>
                  <div className="flex flex-col items-end gap-1">
                    <button
                      onClick={() => toggleAtivo(cliente.id)}
                      className={`px-3 py-1 rounded-full text-xs font-bold ${
                        cliente.ativo
                          ? 'bg-green-100 text-green-700'
                          : 'bg-red-100 text-red-700'
                      }`}
                    >
                      {cliente.ativo ? '✓ ATIVO' : '✕ INATIVO'}
                    </button>
                    {cliente.possui_assistencia && (
                      <span className="px-2 py-0.5 rounded-full text-xs font-semibold bg-blue-100 text-blue-700">
                        🛡️ Assistência
                      </span>
                    )}
                  </div>
                </div>

                <div className="space-y-2 text-sm text-gray-600 mb-4">
                  <p>📞 {formatPhone(cliente.telefone)}</p>
                  {cliente.email && <p>✉️ {cliente.email}</p>}
                  <p>📍 {cliente.endereco}, {cliente.bairro}</p>
                  <p className="ml-4">{cliente.cidade} - {cliente.estado} {cliente.cep && `| CEP: ${cliente.cep}`}</p>
                </div>

                <div className="pt-4 border-t border-gray-200 space-y-3">
                  <div className="flex justify-between items-center">
                    <div>
                      <p className="text-xs text-gray-500">Mensalidade</p>
                      <p className="text-lg font-bold text-green-600">{formatCurrency(cliente.valor_mensalidade)}</p>
                    </div>
                    <div className="text-right">
                      <p className="text-xs text-gray-500">Vencimento</p>
                      <p className="text-lg font-bold text-blue-600">Dia {cliente.dia_vencimento}</p>
                    </div>
                  </div>
                  <div className="flex gap-2">
                    <button
                      onClick={() => handleEditCliente(cliente)}
                      className="flex-1 bg-blue-600 hover:bg-blue-700 text-white px-3 py-2 rounded-lg text-sm transition-colors"
                    >
                      ✏️ Editar
                    </button>
                    <button
                      onClick={() => handleDeleteCliente(cliente.id)}
                      className="flex-1 bg-red-600 hover:bg-red-700 text-white px-3 py-2 rounded-lg text-sm transition-colors"
                    >
                      🗑️ Excluir
                    </button>
                  </div>
                </div>
              </div>
            ))
          )}
        </div>
      </div>

      {/* Modal de Editar Cliente */}
      {showEditModal && editingCliente && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-2 sm:p-4 overflow-y-auto">
          <div className="bg-white rounded-lg shadow-xl w-full max-w-4xl max-h-[95vh] overflow-y-auto my-4 sm:my-8">
            <div className="sticky top-0 bg-white border-b border-gray-200 p-4 sm:p-6 flex justify-between items-center">
              <h2 className="text-xl sm:text-2xl font-bold text-gray-800">Editar Cliente</h2>
              <button
                onClick={() => {
                  setShowEditModal(false)
                  setEditingCliente(null)
                }}
                className="text-gray-500 hover:text-gray-700 text-2xl"
              >
                ✕
              </button>
            </div>

            <div className="p-4 sm:p-6">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4">
                <div className="sm:col-span-2">
                  <label className="block text-sm font-medium text-gray-700 mb-1">
                    Nome / Razão Social *
                  </label>
                  <input
                    type="text"
                    value={editingCliente.nome}
                    onChange={(e) => setEditingCliente({ ...editingCliente, nome: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-primary-500"
                  />
                </div>

                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">
                    CPF / CNPJ *
                  </label>
                  <input
                    type="text"
                    value={editingCliente.cnpj}
                    onChange={(e) => setEditingCliente({ ...editingCliente, cnpj: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-primary-500"
                    placeholder="000.000.000-00 ou 00.000.000/0000-00"
                  />
                  <AvisoDocumento documento={editingCliente.cnpj} outrosCadastros={outrosComMesmoDocumento(editingCliente.cnpj, editingCliente.id)} />
                </div>

                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">
                    Inscrição Estadual / RG
                  </label>
                  <input
                    type="text"
                    value={editingCliente.inscricao_estadual || ''}
                    onChange={(e) => setEditingCliente({ ...editingCliente, inscricao_estadual: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-primary-500"
                    placeholder="IE ou RG"
                  />
                </div>

                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">
                    Data de Nascimento
                  </label>
                  <input
                    type="date"
                    value={editingCliente.data_nascimento || ''}
                    onChange={(e) => setEditingCliente({ ...editingCliente, data_nascimento: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-primary-500"
                  />
                </div>

                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">
                    Telefone *
                  </label>
                  <input
                    type="text"
                    value={editingCliente.telefone}
                    onChange={(e) => setEditingCliente({ ...editingCliente, telefone: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-primary-500"
                    placeholder="44999999999"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-sm font-medium text-gray-700 mb-1">
                    Email
                  </label>
                  <input
                    type="email"
                    value={editingCliente.email || ''}
                    onChange={(e) => setEditingCliente({ ...editingCliente, email: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-primary-500"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-sm font-medium text-gray-700 mb-1">
                    Login da Plataforma
                  </label>
                  <input
                    type="text"
                    value={editingCliente.login_plataforma || ''}
                    onChange={(e) => setEditingCliente({ ...editingCliente, login_plataforma: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-primary-500"
                    placeholder="usuario.plataforma"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="flex items-center cursor-pointer gap-3 p-3 border border-blue-200 rounded-lg bg-blue-50 hover:bg-blue-100 transition-colors">
                    <input
                      type="checkbox"
                      checked={editingCliente.possui_assistencia || false}
                      onChange={(e) => setEditingCliente({ ...editingCliente, possui_assistencia: e.target.checked })}
                      className="w-5 h-5 text-blue-600 border-gray-300 rounded focus:ring-blue-500"
                    />
                    <div>
                      <span className="text-sm font-semibold text-blue-800">🛡️ Possui Assistência Veicular</span>
                      <p className="text-xs text-blue-600">Marque se este cliente possui o serviço de Assistência Veicular</p>
                    </div>
                  </label>
                </div>

                {editingCliente.possui_assistencia && (
                  <div>
                    <label className="block text-sm font-medium text-blue-800 mb-1">
                      💰 Valor da Assistência (R$)
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      value={editingCliente.valor_assistencia || ''}
                      onChange={(e) => setEditingCliente({ ...editingCliente, valor_assistencia: parseFloat(e.target.value) || 0 })}
                      className="w-full px-3 py-2 text-sm border border-blue-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 bg-blue-50"
                      placeholder="0,00"
                    />
                    <p className="text-xs text-blue-600 mt-1">Valor de repasse para assistência veicular</p>
                  </div>
                )}

                <div className="sm:col-span-2">
                  <label className="block text-sm font-medium text-gray-700 mb-1">
                    Endereço *
                  </label>
                  <input
                    type="text"
                    value={editingCliente.endereco}
                    onChange={(e) => setEditingCliente({ ...editingCliente, endereco: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-primary-500"
                  />
                </div>

                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">
                    Bairro *
                  </label>
                  <input
                    type="text"
                    value={editingCliente.bairro}
                    onChange={(e) => setEditingCliente({ ...editingCliente, bairro: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-primary-500"
                  />
                </div>

                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">
                    CEP
                  </label>
                  <input
                    type="text"
                    value={editingCliente.cep || ''}
                    onChange={(e) => {
                    setEditingCliente({ ...editingCliente, cep: e.target.value })
                    cepEdicao.buscar(e.target.value)
                  }}
                  onBlur={(e) => cepEdicao.buscar(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-primary-500"
                    placeholder="00000-000"
                  />
                </div>

                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">
                    Cidade *
                  </label>
                  <input
                    type="text"
                    value={editingCliente.cidade}
                    onChange={(e) => setEditingCliente({ ...editingCliente, cidade: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-primary-500"
                  />
                </div>

                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">
                    Estado *
                  </label>
                  <select
                    value={editingCliente.estado}
                    onChange={(e) => setEditingCliente({ ...editingCliente, estado: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-primary-500"
                  >
                    {estados.map(uf => (
                      <option key={uf} value={uf}>{uf}</option>
                    ))}
                  </select>
                </div>

              <CamposEnderecoNfse
                form={editingCliente}
                onChange={(patch) => setEditingCliente((prev: any) => ({ ...prev, ...patch }))}
                mensagemCep={cepEdicao.mensagem}
                buscandoCep={cepEdicao.buscando}
              />

                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">
                    Valor Mensalidade *
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    value={editingCliente.valor_mensalidade}
                    onChange={(e) => setEditingCliente({ ...editingCliente, valor_mensalidade: parseFloat(e.target.value) })}
                    className="w-full px-3 py-2 text-sm border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-primary-500"
                  />
                </div>

                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">
                    Dia Vencimento *
                  </label>
                  <input
                    type="number"
                    min="1"
                    max="31"
                    value={editingCliente.dia_vencimento}
                    onChange={(e) => setEditingCliente({ ...editingCliente, dia_vencimento: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-primary-500"
                  />
                </div>
              </div>

            {/* Seção de Veículos */}
            <div className="mt-6 border-t pt-4">
              <div className="flex justify-between items-center mb-4">
                <h3 className="text-lg font-semibold text-gray-800">Veículos / Equipamentos</h3>
                <button
                  type="button"
                  onClick={() => {
                    const novoVeiculo = {
                      id: `temp-${Date.now()}`,
                      veiculo: '',
                      placa: '',
                      tipo_rastreador: 'LV-12 4G USB',
                      imei: '',
                      com_bloqueio: false,
                      numero_chip: '',
                      local_ocultacao: ''
                    }
                    setEditingCliente({
                      ...editingCliente,
                      veiculos: [...(editingCliente.veiculos || []), novoVeiculo]
                    })
                  }}
                  className="bg-green-600 hover:bg-green-700 text-white px-3 py-1 rounded text-sm transition-colors"
                >
                  + Adicionar Veículo
                </button>
              </div>

              {editingCliente.veiculos && editingCliente.veiculos.length > 0 ? (
                <div className="space-y-4 max-h-60 overflow-y-auto">
                  {editingCliente.veiculos.map((veiculo, index) => (
                    <div key={veiculo.id} className="border border-gray-200 rounded-lg p-4 bg-gray-50">
                      <div className="flex justify-between items-center mb-3">
                        <span className="font-medium text-gray-700">Veículo {index + 1}</span>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingCliente({
                              ...editingCliente,
                              veiculos: editingCliente.veiculos.filter(v => v.id !== veiculo.id)
                            })
                          }}
                          className="text-red-600 hover:text-red-700 text-sm"
                        >
                          🗑️ Remover
                        </button>
                      </div>
                      <div className="grid grid-cols-2 gap-3">
                        <div>
                          <label className="block text-xs text-gray-600 mb-1">Veículo/Modelo *</label>
                          <input
                            type="text"
                            value={veiculo.veiculo}
                            onChange={(e) => {
                              const novosVeiculos = [...editingCliente.veiculos]
                              novosVeiculos[index] = { ...veiculo, veiculo: e.target.value }
                              setEditingCliente({ ...editingCliente, veiculos: novosVeiculos })
                            }}
                            className="w-full px-2 py-1 border border-gray-300 rounded text-sm"
                            placeholder="Ex: Fiat Strada"
                          />
                        </div>
                        <div>
                          <label className="block text-xs text-gray-600 mb-1">Placa *</label>
                          <input
                            type="text"
                            value={veiculo.placa}
                            onChange={(e) => {
                              const novosVeiculos = [...editingCliente.veiculos]
                              novosVeiculos[index] = { ...veiculo, placa: e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 7) }
                              setEditingCliente({ ...editingCliente, veiculos: novosVeiculos })
                            }}
                            className="w-full px-2 py-1 border border-gray-300 rounded text-sm uppercase"
                            placeholder="ABC1D23"
                            maxLength={9}
                          />
                        </div>
                        <div>
                          <label className="block text-xs text-gray-600 mb-1">Tipo Rastreador *</label>
                          <input
                            type="text"
                            value={veiculo.tipo_rastreador}
                            onChange={(e) => {
                              const novosVeiculos = [...editingCliente.veiculos]
                              novosVeiculos[index] = { ...veiculo, tipo_rastreador: e.target.value }
                              setEditingCliente({ ...editingCliente, veiculos: novosVeiculos })
                            }}
                            className="w-full px-2 py-1 border border-gray-300 rounded text-sm"
                            placeholder="Ex: GT06N, ST940, Coban"
                          />
                        </div>
                        <div>
                          <label className="block text-xs text-gray-600 mb-1">IMEI *</label>
                          <input
                            type="text"
                            value={veiculo.imei}
                            onChange={(e) => {
                              const novosVeiculos = [...editingCliente.veiculos]
                              novosVeiculos[index] = { ...veiculo, imei: e.target.value }
                              setEditingCliente({ ...editingCliente, veiculos: novosVeiculos })
                            }}
                            className="w-full px-2 py-1 border border-gray-300 rounded text-sm"
                            placeholder="123456789012345"
                            maxLength={15}
                          />
                        </div>
                        <div>
                          <label className="block text-xs text-gray-600 mb-1">Número do Chip</label>
                          <input
                            type="text"
                            value={veiculo.numero_chip}
                            onChange={(e) => {
                              const novosVeiculos = [...editingCliente.veiculos]
                              novosVeiculos[index] = { ...veiculo, numero_chip: e.target.value }
                              setEditingCliente({ ...editingCliente, veiculos: novosVeiculos })
                            }}
                            className="w-full px-2 py-1 border border-gray-300 rounded text-sm"
                            placeholder="11999999999"
                          />
                        </div>
                        <div className="flex items-center pt-5">
                          <label className="flex items-center cursor-pointer">
                            <input
                              type="checkbox"
                              checked={veiculo.com_bloqueio}
                              onChange={(e) => {
                                const novosVeiculos = [...editingCliente.veiculos]
                                novosVeiculos[index] = { ...veiculo, com_bloqueio: e.target.checked }
                                setEditingCliente({ ...editingCliente, veiculos: novosVeiculos })
                              }}
                              className="mr-2"
                            />
                            <span className="text-xs text-gray-700">Com Bloqueio?</span>
                          </label>
                        </div>
                        <div className="col-span-2">
                          <label className="block text-xs text-gray-600 mb-1">Local de Ocultação</label>
                          <input
                            type="text"
                            value={veiculo.local_ocultacao || ''}
                            onChange={(e) => {
                              const novosVeiculos = [...editingCliente.veiculos]
                              novosVeiculos[index] = { ...veiculo, local_ocultacao: e.target.value }
                              setEditingCliente({ ...editingCliente, veiculos: novosVeiculos })
                            }}
                            className="w-full px-2 py-1 border border-gray-300 rounded text-sm"
                            placeholder="Ex: Sob o painel lado motorista"
                          />
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-sm text-gray-500 text-center py-4">Nenhum veículo cadastrado</p>
              )}
            </div>

              <div className="sticky bottom-0 bg-white border-t border-gray-200 p-4 sm:p-6 flex flex-col sm:flex-row gap-3 mt-6">
                <button
                  onClick={() => {
                    setShowEditModal(false)
                    setEditingCliente(null)
                  }}
                  className="flex-1 px-4 py-2 text-sm border border-gray-300 rounded-lg text-gray-700 hover:bg-gray-50 transition-colors"
                >
                  Cancelar
                </button>
                <button
                  onClick={handleUpdateCliente}
                  disabled={salvando}
                  className="flex-1 px-4 py-2 text-sm bg-primary-600 text-white rounded-lg hover:bg-primary-700 disabled:bg-primary-300 transition-colors"
                >
                  {salvando ? 'Salvando...' : 'Salvar Alterações'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Modal de Adicionar Cliente */}
      {showAddModal && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-2 sm:p-4 overflow-y-auto">
          <div className="bg-white rounded-lg shadow-xl w-full max-w-4xl max-h-[95vh] overflow-y-auto my-4 sm:my-8">
            <div className="sticky top-0 bg-white border-b border-gray-200 p-4 sm:p-6 flex justify-between items-center">
              <h2 className="text-xl sm:text-2xl font-bold text-gray-800">Novo Cliente</h2>
              <button
                onClick={() => setShowAddModal(false)}
                className="text-gray-500 hover:text-gray-700 text-2xl"
              >
                ✕
              </button>
            </div>

            <div className="p-4 sm:p-6">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4">
                <div className="sm:col-span-2">
                  <label className="block text-sm font-medium text-gray-700 mb-1">
                    Nome / Razão Social *
                  </label>
                  <input
                    type="text"
                    value={newCliente.nome}
                    onChange={(e) => setNewCliente({ ...newCliente, nome: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-primary-500"
                  />
                </div>

                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">
                    CPF / CNPJ *
                  </label>
                  <input
                    type="text"
                    value={newCliente.cnpj}
                    onChange={(e) => setNewCliente({ ...newCliente, cnpj: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-primary-500"
                    placeholder="000.000.000-00 ou 00.000.000/0000-00"
                  />
                  <AvisoDocumento documento={newCliente.cnpj} outrosCadastros={outrosComMesmoDocumento(newCliente.cnpj)} />
                </div>

                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">
                    Inscrição Estadual / RG
                  </label>
                  <input
                    type="text"
                    value={newCliente.inscricao_estadual || ''}
                    onChange={(e) => setNewCliente({ ...newCliente, inscricao_estadual: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-primary-500"
                    placeholder="IE ou RG"
                  />
                </div>

                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">
                    Data de Nascimento
                  </label>
                  <input
                    type="date"
                    value={newCliente.data_nascimento || ''}
                    onChange={(e) => setNewCliente({ ...newCliente, data_nascimento: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-primary-500"
                  />
                </div>

                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">
                    Telefone *
                  </label>
                  <input
                    type="text"
                    value={newCliente.telefone}
                    onChange={(e) => setNewCliente({ ...newCliente, telefone: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-primary-500"
                    placeholder="44999999999"
                  />
                </div>

              <div className="sm:col-span-2">
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  Email
                </label>
                <input
                  type="email"
                  value={newCliente.email}
                  onChange={(e) => setNewCliente({ ...newCliente, email: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-primary-500"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  Login da Plataforma
                </label>
                <input
                  type="text"
                  value={newCliente.login_plataforma || ''}
                  onChange={(e) => setNewCliente({ ...newCliente, login_plataforma: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-primary-500"
                  placeholder="usuario.plataforma"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="flex items-center cursor-pointer gap-3 p-3 border border-blue-200 rounded-lg bg-blue-50 hover:bg-blue-100 transition-colors">
                  <input
                    type="checkbox"
                    checked={newCliente.possui_assistencia || false}
                    onChange={(e) => setNewCliente({ ...newCliente, possui_assistencia: e.target.checked })}
                    className="w-5 h-5 text-blue-600 border-gray-300 rounded focus:ring-blue-500"
                  />
                  <div>
                    <span className="text-sm font-semibold text-blue-800">🛡️ Possui Assistência Veicular</span>
                    <p className="text-xs text-blue-600">Marque se este cliente possui o serviço de Assistência Veicular</p>
                  </div>
                </label>
              </div>

              {newCliente.possui_assistencia && (
                <div>
                  <label className="block text-sm font-medium text-blue-800 mb-1">
                    💰 Valor da Assistência (R$)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={newCliente.valor_assistencia || ''}
                    onChange={(e) => setNewCliente({ ...newCliente, valor_assistencia: parseFloat(e.target.value) || 0 })}
                    className="w-full px-3 py-2 text-sm border border-blue-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 bg-blue-50"
                    placeholder="0,00"
                  />
                  <p className="text-xs text-blue-600 mt-1">Valor de repasse para assistência veicular</p>
                </div>
              )}

              <div className="sm:col-span-2">
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  Endereço *
                </label>
                <input
                  type="text"
                  value={newCliente.endereco}
                  onChange={(e) => setNewCliente({ ...newCliente, endereco: e.target.value })}
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-primary-500"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  Bairro *
                </label>
                <input
                  type="text"
                  value={newCliente.bairro}
                  onChange={(e) => setNewCliente({ ...newCliente, bairro: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-primary-500"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  CEP
                </label>
                <input
                  type="text"
                  value={newCliente.cep}
                  onChange={(e) => {
                    setNewCliente({ ...newCliente, cep: e.target.value })
                    cepNovo.buscar(e.target.value)
                  }}
                  onBlur={(e) => cepNovo.buscar(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-primary-500"
                  placeholder="00000-000"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  Cidade *
                </label>
                <input
                  type="text"
                  value={newCliente.cidade}
                  onChange={(e) => setNewCliente({ ...newCliente, cidade: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-primary-500"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  Estado *
                </label>
                <select
                  value={newCliente.estado}
                  onChange={(e) => setNewCliente({ ...newCliente, estado: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-primary-500"
                >
                  {estados.map(uf => (
                    <option key={uf} value={uf}>{uf}</option>
                  ))}
                </select>
              </div>

              <CamposEnderecoNfse
                form={newCliente}
                onChange={(patch) => setNewCliente((prev: any) => ({ ...prev, ...patch }))}
                mensagemCep={cepNovo.mensagem}
                buscandoCep={cepNovo.buscando}
              />

              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  Valor Mensalidade *
                </label>
                <input
                  type="number"
                  step="0.01"
                  value={newCliente.valor_mensalidade}
                  onChange={(e) => setNewCliente({ ...newCliente, valor_mensalidade: parseFloat(e.target.value) })}
                  className="w-full px-3 py-2 text-sm border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-primary-500"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  Dia Vencimento *
                </label>
                <input
                  type="number"
                  min="1"
                  max="31"
                  value={newCliente.dia_vencimento}
                  onChange={(e) => setNewCliente({ ...newCliente, dia_vencimento: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-primary-500"
                />
              </div>
            </div>

            {/* Seção de Veículos - Mesmo código do modal de edição */}
            <div className="mt-6 border-t pt-4">
              <div className="flex justify-between items-center mb-4">
                <h3 className="text-lg font-semibold text-gray-800">Veículos / Equipamentos</h3>
                <button
                  type="button"
                  onClick={() => {
                    const novoVeiculo = {
                      id: `temp-${Date.now()}`,
                      veiculo: '',
                      placa: '',
                      tipo_rastreador: 'LV-12 4G USB',
                      imei: '',
                      com_bloqueio: false,
                      numero_chip: '',
                      local_ocultacao: ''
                    }
                    setNewCliente({
                      ...newCliente,
                      veiculos: [...(newCliente.veiculos || []), novoVeiculo]
                    })
                  }}
                  className="bg-green-600 hover:bg-green-700 text-white px-3 py-1 rounded text-sm transition-colors"
                >
                  + Adicionar Veículo
                </button>
              </div>

              {newCliente.veiculos && newCliente.veiculos.length > 0 ? (
                <div className="space-y-4 max-h-60 overflow-y-auto">
                  {newCliente.veiculos.map((veiculo, index) => (
                    <div key={veiculo.id} className="border border-gray-200 rounded-lg p-4 bg-gray-50">
                      <div className="flex justify-between items-center mb-3">
                        <span className="font-medium text-gray-700">Veículo {index + 1}</span>
                        <button
                          type="button"
                          onClick={() => {
                            setNewCliente({
                              ...newCliente,
                              veiculos: (newCliente.veiculos || []).filter(v => v.id !== veiculo.id)
                            })
                          }}
                          className="text-red-600 hover:text-red-700 text-sm"
                        >
                          🗑️ Remover
                        </button>
                      </div>
                      <div className="grid grid-cols-2 gap-3">
                        <div>
                          <label className="block text-xs text-gray-600 mb-1">Veículo/Modelo *</label>
                          <input
                            type="text"
                            value={veiculo.veiculo}
                            onChange={(e) => {
                              const novosVeiculos = [...(newCliente.veiculos || [])]
                              novosVeiculos[index] = { ...veiculo, veiculo: e.target.value }
                              setNewCliente({ ...newCliente, veiculos: novosVeiculos })
                            }}
                            className="w-full px-2 py-1 border border-gray-300 rounded text-sm"
                            placeholder="Ex: Fiat Strada"
                          />
                        </div>
                        <div>
                          <label className="block text-xs text-gray-600 mb-1">Placa *</label>
                          <input
                            type="text"
                            value={veiculo.placa}
                            onChange={(e) => {
                              const novosVeiculos = [...(newCliente.veiculos || [])]
                              novosVeiculos[index] = { ...veiculo, placa: e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 7) }
                              setNewCliente({ ...newCliente, veiculos: novosVeiculos })
                            }}
                            className="w-full px-2 py-1 border border-gray-300 rounded text-sm uppercase"
                            placeholder="ABC1D23"
                            maxLength={9}
                          />
                        </div>
                        <div>
                          <label className="block text-xs text-gray-600 mb-1">Tipo Rastreador *</label>
                          <input
                            type="text"
                            value={veiculo.tipo_rastreador}
                            onChange={(e) => {
                              const novosVeiculos = [...(newCliente.veiculos || [])]
                              novosVeiculos[index] = { ...veiculo, tipo_rastreador: e.target.value }
                              setNewCliente({ ...newCliente, veiculos: novosVeiculos })
                            }}
                            className="w-full px-2 py-1 border border-gray-300 rounded text-sm"
                            placeholder="Ex: GT06N, ST940, Coban"
                          />
                        </div>
                        <div>
                          <label className="block text-xs text-gray-600 mb-1">IMEI *</label>
                          <input
                            type="text"
                            value={veiculo.imei}
                            onChange={(e) => {
                              const novosVeiculos = [...(newCliente.veiculos || [])]
                              novosVeiculos[index] = { ...veiculo, imei: e.target.value }
                              setNewCliente({ ...newCliente, veiculos: novosVeiculos })
                            }}
                            className="w-full px-2 py-1 border border-gray-300 rounded text-sm"
                            placeholder="123456789012345"
                            maxLength={15}
                          />
                        </div>
                        <div>
                          <label className="block text-xs text-gray-600 mb-1">Número do Chip</label>
                          <input
                            type="text"
                            value={veiculo.numero_chip}
                            onChange={(e) => {
                              const novosVeiculos = [...(newCliente.veiculos || [])]
                              novosVeiculos[index] = { ...veiculo, numero_chip: e.target.value }
                              setNewCliente({ ...newCliente, veiculos: novosVeiculos })
                            }}
                            className="w-full px-2 py-1 border border-gray-300 rounded text-sm"
                            placeholder="11999999999"
                          />
                        </div>
                        <div className="flex items-center pt-5">
                          <label className="flex items-center cursor-pointer">
                            <input
                              type="checkbox"
                              checked={veiculo.com_bloqueio}
                              onChange={(e) => {
                                const novosVeiculos = [...(newCliente.veiculos || [])]
                                novosVeiculos[index] = { ...veiculo, com_bloqueio: e.target.checked }
                                setNewCliente({ ...newCliente, veiculos: novosVeiculos })
                              }}
                              className="mr-2"
                            />
                            <span className="text-xs text-gray-700">Com Bloqueio?</span>
                          </label>
                        </div>
                        <div className="col-span-2">
                          <label className="block text-xs text-gray-600 mb-1">Local de Ocultação</label>
                          <input
                            type="text"
                            value={veiculo.local_ocultacao || ''}
                            onChange={(e) => {
                              const novosVeiculos = [...(newCliente.veiculos || [])]
                              novosVeiculos[index] = { ...veiculo, local_ocultacao: e.target.value }
                              setNewCliente({ ...newCliente, veiculos: novosVeiculos })
                            }}
                            className="w-full px-2 py-1 border border-gray-300 rounded text-sm"
                            placeholder="Ex: Sob o painel lado motorista"
                          />
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-sm text-gray-500 text-center py-4">Nenhum veículo cadastrado</p>
              )}
              </div>

              <div className="sticky bottom-0 bg-white border-t border-gray-200 p-4 sm:p-6 flex flex-col sm:flex-row gap-3 mt-6">
                <button
                  onClick={() => setShowAddModal(false)}
                  className="flex-1 px-4 py-2 text-sm border border-gray-300 rounded-lg text-gray-700 hover:bg-gray-50 transition-colors"
                >
                  Cancelar
                </button>
                <button
                  onClick={handleAddCliente}
                  disabled={salvando}
                  className="flex-1 px-4 py-2 text-sm bg-primary-600 text-white rounded-lg hover:bg-primary-700 disabled:bg-primary-300 transition-colors"
                >
                  {salvando ? 'Salvando...' : 'Adicionar Cliente'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </MainLayout>
  )
}
