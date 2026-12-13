import { describe, expect, it } from 'vitest'
import { formatarDocumento, somenteDigitos, tipoDocumento, validarCNPJ, validarCPF } from './documento'

describe('documento', () => {
  it('valida CPF', () => {
    expect(validarCPF('529.982.247-25')).toBe(true)
    expect(validarCPF('52998224726')).toBe(false)
    expect(validarCPF('111.111.111-11')).toBe(false)
    expect(validarCPF('123')).toBe(false)
  })

  it('valida CNPJ', () => {
    expect(validarCNPJ('11.222.333/0001-81')).toBe(true)
    expect(validarCNPJ('63.061.943/0001-44')).toBe(true)
    expect(validarCNPJ('11222333000182')).toBe(false)
    expect(validarCNPJ('00000000000000')).toBe(false)
  })

  it('identifica o tipo pelo tamanho e dígito', () => {
    expect(tipoDocumento('52998224725')).toBe('CPF')
    expect(tipoDocumento('11222333000181')).toBe('CNPJ')
    expect(tipoDocumento('52998224726')).toBeNull()
  })

  it('formata e limpa', () => {
    expect(formatarDocumento('52998224725')).toBe('529.982.247-25')
    expect(formatarDocumento('11222333000181')).toBe('11.222.333/0001-81')
    expect(somenteDigitos(' 11.222-3 ')).toBe('112223')
  })
})

describe('statusPorVencimento', () => {
  it('em aberto segue o vencimento; pago não muda', async () => {
    const { statusPorVencimento } = await import('./formatters')
    expect(statusPorVencimento('2026-12-15', 'atrasado', '2026-12-13')).toBe('pendente')
    expect(statusPorVencimento('2026-12-13', 'atrasado', '2026-12-13')).toBe('pendente')
    expect(statusPorVencimento('2026-12-10', 'pendente', '2026-12-13')).toBe('atrasado')
    expect(statusPorVencimento('2026-12-10', 'pago', '2026-12-13')).toBe('pago')
  })
})
