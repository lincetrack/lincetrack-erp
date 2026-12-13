import { supabase } from '@/lib/supabase'
import { Fatura } from '@/types'
import { hojeSaoPaulo } from '@/utils/formatters'
import { buscarTodasPaginas } from '@/lib/paginacao'

export const faturaService = {
  // Buscar todas as faturas
  async getAll(): Promise<Fatura[]> {
    try {
      // em páginas: o Supabase corta em 1000 linhas sem avisar
      return await buscarTodasPaginas<Fatura>((de, ate) =>
        supabase
          .from('faturas')
          .select('*')
          .order('data_vencimento', { ascending: false })
          .order('id')
          .range(de, ate)
      )
    } catch (error) {
      console.error('Erro ao buscar faturas:', error)
      throw error
    }
  },

  /** Chaves "cliente_id|data_vencimento" das faturas com vencimento no período (uma consulta por página). */
  async chavesNoPeriodo(ini: string, fim: string): Promise<Set<string>> {
    const linhas = await buscarTodasPaginas<{ cliente_id: string; data_vencimento: string }>((de, ate) =>
      supabase
        .from('faturas')
        .select('cliente_id, data_vencimento')
        .gte('data_vencimento', ini)
        .lte('data_vencimento', fim)
        .order('id')
        .range(de, ate)
    )
    return new Set(linhas.map(f => `${f.cliente_id}|${f.data_vencimento}`))
  },

  // Buscar uma fatura pelo id (dados atuais do banco)
  async getById(id: string): Promise<Fatura> {
    const { data, error } = await supabase
      .from('faturas')
      .select('*')
      .eq('id', id)
      .single()

    if (error) {
      console.error('Erro ao buscar fatura:', error)
      throw error
    }

    return data
  },

  // Buscar faturas por cliente
  async getByClienteId(clienteId: string): Promise<Fatura[]> {
    const { data, error } = await supabase
      .from('faturas')
      .select('*')
      .eq('cliente_id', clienteId)
      .order('data_vencimento', { ascending: false })

    if (error) {
      console.error('Erro ao buscar faturas do cliente:', error)
      throw error
    }

    return data || []
  },

  // Buscar faturas por mês
  async getByMonth(year: number, month: number): Promise<Fatura[]> {
    const startDate = `${year}-${month.toString().padStart(2, '0')}-01`
    const endDate = `${year}-${month.toString().padStart(2, '0')}-31`

    const { data, error } = await supabase
      .from('faturas')
      .select('*')
      .gte('data_vencimento', startDate)
      .lte('data_vencimento', endDate)
      .order('data_vencimento', { ascending: true })

    if (error) {
      console.error('Erro ao buscar faturas do mês:', error)
      throw error
    }

    return data || []
  },

  // Criar nova fatura
  async create(fatura: Omit<Fatura, 'id' | 'numero_fatura' | 'created_at' | 'updated_at'>): Promise<Fatura> {
    const { data, error } = await supabase
      .from('faturas')
      .insert([fatura])
      .select()
      .single()

    if (error) {
      console.error('Erro ao criar fatura:', error)
      throw error
    }

    return data
  },

  // Criar múltiplas faturas
  async createMany(faturas: Omit<Fatura, 'id' | 'numero_fatura' | 'created_at' | 'updated_at'>[]): Promise<Fatura[]> {
    const { data, error } = await supabase
      .from('faturas')
      .insert(faturas)
      .select()

    if (error) {
      console.error('Erro ao criar faturas:', error)
      throw error
    }

    return data || []
  },

  // Atualizar fatura
  async update(id: string, fatura: Partial<Fatura>): Promise<Fatura> {
    const { data, error } = await supabase
      .from('faturas')
      .update(fatura)
      .eq('id', id)
      .select()
      .single()

    if (error) {
      console.error('Erro ao atualizar fatura:', error)
      throw error
    }

    return data
  },

  // Excluir fatura
  async delete(id: string): Promise<void> {
    const { error } = await supabase
      .from('faturas')
      .delete()
      .eq('id', id)

    if (error) {
      console.error('Erro ao excluir fatura:', error)
      throw error
    }
  },

  // Marcar fatura como paga, registrando a data do pagamento (YYYY-MM-DD)
  async marcarPago(id: string, dataPagamento: string): Promise<Fatura> {
    const { data, error } = await supabase
      .from('faturas')
      .update({ status: 'pago', data_pagamento: dataPagamento })
      .eq('id', id)
      .select()
      .single()

    if (error) {
      console.error('Erro ao marcar fatura como paga:', error)
      throw error
    }

    return data
  },

  // Voltar fatura para pendente (ou atrasado se já vencida). Bloqueia se houver NFS-e ativa.
  async marcarPendente(id: string): Promise<Fatura> {
    const { data: notas, error: notasError } = await supabase
      .from('nfses')
      .select('id')
      .eq('fatura_id', id)
      .in('situacao', ['processando', 'emitida'])
      .limit(1)

    if (notasError) {
      console.error('Erro ao verificar NFS-e da fatura:', notasError)
      throw notasError
    }

    if (notas && notas.length > 0) {
      throw new Error('Esta fatura possui NFS-e emitida. Cancele a nota antes de voltar a fatura para pendente.')
    }

    const { data: fatura, error: fetchError } = await supabase
      .from('faturas')
      .select('data_vencimento')
      .eq('id', id)
      .single()

    if (fetchError) {
      console.error('Erro ao buscar fatura:', fetchError)
      throw fetchError
    }

    const today = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' })
    const novoStatus = fatura.data_vencimento < today ? 'atrasado' : 'pendente'

    const { data, error } = await supabase
      .from('faturas')
      .update({ status: novoStatus, data_pagamento: null })
      .eq('id', id)
      .select()
      .single()

    if (error) {
      console.error('Erro ao voltar fatura para pendente:', error)
      throw error
    }

    return data
  },

  // Sincroniza o status das faturas em aberto com o vencimento (dia de hoje em São Paulo):
  // pendente vencida -> atrasado; atrasada com vencimento hoje ou futuro (data alterada) -> pendente
  async updateOverdue(): Promise<number> {
    const today = hojeSaoPaulo()
    const { data, error } = await supabase
      .from('faturas')
      .update({ status: 'atrasado' })
      .eq('status', 'pendente')
      .lt('data_vencimento', today)
      .select('id')

    if (error) {
      console.error('Erro ao atualizar faturas atrasadas:', error)
      throw error
    }

    const { data: reabertas, error: erroReabrir } = await supabase
      .from('faturas')
      .update({ status: 'pendente' })
      .eq('status', 'atrasado')
      .gte('data_vencimento', today)
      .select('id')

    if (erroReabrir) {
      console.error('Erro ao reabrir faturas com novo vencimento:', erroReabrir)
      throw erroReabrir
    }

    return (data?.length || 0) + (reabertas?.length || 0)
  },

  // Marcar como enviado no WhatsApp
  async markWhatsappSent(id: string): Promise<Fatura> {
    const { data, error } = await supabase
      .from('faturas')
      .update({ enviado_whatsapp: true })
      .eq('id', id)
      .select()
      .single()

    if (error) {
      console.error('Erro ao marcar WhatsApp:', error)
      throw error
    }

    return data
  },

  // Verificar se fatura já existe
  async checkExists(clienteId: string, dataVencimento: string): Promise<boolean> {
    const { data, error } = await supabase
      .from('faturas')
      .select('id')
      .eq('cliente_id', clienteId)
      .eq('data_vencimento', dataVencimento)
      .single()

    if (error && error.code !== 'PGRST116') { // PGRST116 = not found
      console.error('Erro ao verificar fatura:', error)
      throw error
    }

    return !!data
  }
}
