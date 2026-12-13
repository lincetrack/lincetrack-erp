import { describe, expect, it } from 'vitest'

// lib/cobranca cria o cliente Supabase ao ser importado: variáveis fictícias, sem rede
process.env.NEXT_PUBLIC_SUPABASE_URL ||= 'http://localhost:54321'
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||= 'teste'

describe('janelasDoDia (cobrança automática)', () => {
  it('cobrança no dia (0) com retomada até a véspera da recobrança; recobrança D+4 com 3 dias de retomada', async () => {
    const { janelasDoDia } = await import('./cobranca')
    // 2027-01-08 é sexta-feira
    expect(janelasDoDia('2027-01-08', { diasAntes: 0, diasRecobranca: 4 })).toEqual({
      cobranca: { de: '2027-01-05', ate: '2027-01-08' },
      recobranca: { de: '2027-01-01', ate: '2027-01-04' },
    })
  })

  it('cobrança 2 dias antes: fatura que vence dia 10 entra no dia 08', async () => {
    const { janelasDoDia } = await import('./cobranca')
    const j = janelasDoDia('2027-01-08', { diasAntes: 2, diasRecobranca: 4 })!
    expect(j.cobranca.ate).toBe('2027-01-10')
    expect(j.recobranca.ate).toBe('2027-01-04') // recobrança não muda
  })

  it('domingo não envia; segunda cobre o que cairia no domingo (retomada)', async () => {
    const { janelasDoDia } = await import('./cobranca')
    expect(janelasDoDia('2027-01-10', { diasAntes: 0, diasRecobranca: 4 })).toBeNull() // domingo
    const seg = janelasDoDia('2027-01-11', { diasAntes: 0, diasRecobranca: 4 })!
    expect(seg.cobranca.de <= '2027-01-10' && seg.cobranca.ate >= '2027-01-10').toBe(true)
    expect(seg.recobranca.de <= '2027-01-06' && seg.recobranca.ate >= '2027-01-06').toBe(true) // D+4 caiu no domingo
  })

  it('regraDaConfig usa padrões quando a coluna ainda não existe', async () => {
    const { regraDaConfig } = await import('./cobranca')
    expect(regraDaConfig({ dias_recobranca: 4 })).toEqual({ diasAntes: 0, diasRecobranca: 4 })
    expect(regraDaConfig({ dias_antes_cobranca: 2, dias_recobranca: 4 })).toEqual({ diasAntes: 2, diasRecobranca: 4 })
  })

  it('mensagem antecipada informa o vencimento; no dia, não', async () => {
    const { montarMensagensCobranca } = await import('./cobranca')
    const f = { cliente_nome: 'Cliente', valor: 0, data_vencimento: '2027-01-10', numero_fatura: 1 }
    expect(montarMensagensCobranca(f, 'cobranca', '2027-01-08').mensagem).toContain('*Vencimento: 10/01/2027*')
    expect(montarMensagensCobranca(f, 'cobranca', '2027-01-10').mensagem).not.toContain('Vencimento:')
  })
})

describe('ritmo de envio', () => {
  it('aleatorio fica no intervalo e limite diário tem padrão seguro', async () => {
    const { aleatorio, limiteDiarioDaConfig, LIMITE_DIARIO_PADRAO } = await import('./cobranca')
    for (let i = 0; i < 500; i++) {
      const n = aleatorio(3000, 6000)
      expect(n).toBeGreaterThanOrEqual(3000)
      expect(n).toBeLessThanOrEqual(6000)
    }
    expect(limiteDiarioDaConfig({})).toBe(LIMITE_DIARIO_PADRAO)
    expect(limiteDiarioDaConfig({ limite_diario: 30 })).toBe(30)
    expect(limiteDiarioDaConfig({ limite_diario: 0 })).toBe(LIMITE_DIARIO_PADRAO)
  })
})
