/**
 * O Supabase (PostgREST) devolve no máximo 1000 linhas por consulta, sem avisar.
 * Este helper busca página a página até acabar. A consulta deve ter ordenação estável
 * (inclua .order('id') como desempate) para não repetir/pular linhas entre páginas.
 */
export const TAMANHO_PAGINA = 1000

export async function buscarTodasPaginas<T>(
  pagina: (de: number, ate: number) => PromiseLike<{ data: T[] | null; error: unknown }>,
  tamanho = TAMANHO_PAGINA
): Promise<T[]> {
  const todos: T[] = []
  for (let de = 0; ; de += tamanho) {
    const { data, error } = await pagina(de, de + tamanho - 1)
    if (error) throw error
    const lote = data ?? []
    todos.push(...lote)
    if (lote.length < tamanho) return todos
  }
}
