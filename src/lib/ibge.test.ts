import { describe, expect, it } from 'vitest'
import { cepGenerico, normalizarCidade } from './ibge'

describe('ibge', () => {
  it('normaliza nomes de cidade como vêm do cadastro', () => {
    expect(normalizarCidade('Maringá')).toBe('MARINGA')
    expect(normalizarCidade('MARINGA ')).toBe('MARINGA')
    expect(normalizarCidade('Sarandi - PR')).toBe('SARANDI')
    expect(normalizarCidade('Balneário Camboriú')).toBe('BALNEARIO CAMBORIU')
  })
  it('detecta CEP genérico de cidade', () => {
    expect(cepGenerico('87000000')).toBe(true)
    expect(cepGenerico('87111000')).toBe(true)
    expect(cepGenerico('87111210')).toBe(false)
  })
})
