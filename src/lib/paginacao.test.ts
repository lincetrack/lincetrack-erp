import { describe, expect, it } from 'vitest'
import { buscarTodasPaginas } from './paginacao'

describe('buscarTodasPaginas', () => {
  const tabela = Array.from({ length: 2345 }, (_, i) => i)
  const pagina = async (de: number, ate: number) => ({ data: tabela.slice(de, ate + 1), error: null })

  it('junta todas as páginas além do limite de 1000', async () => {
    expect(await buscarTodasPaginas(pagina)).toEqual(tabela)
  })
  it('para na página vazia quando o total é múltiplo do tamanho', async () => {
    const t = Array.from({ length: 2000 }, (_, i) => i)
    let chamadas = 0
    const r = await buscarTodasPaginas(async (de, ate) => (chamadas++, { data: t.slice(de, ate + 1), error: null }))
    expect(r.length).toBe(2000)
    expect(chamadas).toBe(3)
  })
  it('propaga o erro', async () => {
    await expect(buscarTodasPaginas(async () => ({ data: null, error: new Error('falhou') }))).rejects.toThrow('falhou')
  })
})
