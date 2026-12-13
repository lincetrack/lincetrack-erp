// Utilitários de CPF/CNPJ (funções puras, sem dependências)

export function somenteDigitos(s: string | null | undefined): string {
  return (s ?? '').replace(/\D/g, '')
}

function todosIguais(d: string): boolean {
  return /^(\d)\1+$/.test(d)
}

export function validarCPF(cpf: string): boolean {
  const d = somenteDigitos(cpf)
  if (d.length !== 11 || todosIguais(d)) return false
  for (const t of [9, 10]) {
    let soma = 0
    for (let i = 0; i < t; i++) soma += Number(d[i]) * (t + 1 - i)
    const dv = ((soma * 10) % 11) % 10
    if (dv !== Number(d[t])) return false
  }
  return true
}

export function validarCNPJ(cnpj: string): boolean {
  const d = somenteDigitos(cnpj)
  if (d.length !== 14 || todosIguais(d)) return false
  for (const t of [12, 13]) {
    let soma = 0
    let peso = t - 7
    for (let i = 0; i < t; i++) {
      soma += Number(d[i]) * peso--
      if (peso < 2) peso = 9
    }
    const r = soma % 11
    const dv = r < 2 ? 0 : 11 - r
    if (dv !== Number(d[t])) return false
  }
  return true
}

export function tipoDocumento(doc: string): 'CPF' | 'CNPJ' | null {
  const d = somenteDigitos(doc)
  if (d.length === 11 && validarCPF(d)) return 'CPF'
  if (d.length === 14 && validarCNPJ(d)) return 'CNPJ'
  return null
}

export function formatarDocumento(doc: string): string {
  const d = somenteDigitos(doc)
  if (d.length === 11) return d.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, '$1.$2.$3-$4')
  if (d.length === 14) return d.replace(/(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})/, '$1.$2.$3/$4-$5')
  return doc
}
