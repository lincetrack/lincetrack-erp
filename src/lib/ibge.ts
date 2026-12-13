/**
 * Descoberta do código IBGE do município de um cliente (para o endereço da NFS-e).
 * 1º pelo CEP (ViaCEP, reserva BrasilAPI); 2º pela cidade + UF na lista oficial do IBGE.
 * Só servidor/scripts (usa fetch externo).
 */

const UFS = new Set(['AC','AL','AP','AM','BA','CE','DF','ES','GO','MA','MT','MS','MG','PA','PB','PR','PE','PI','RJ','RN','RS','RO','RR','SC','SP','SE','TO'])

export function normalizarCidade(s: string | null | undefined): string {
  return String(s || '')
    .replace(/\s*[-/]\s*[A-Za-z]{2}\s*$/, '') // "Sarandi - PR"
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Za-z ]/g, ' ').replace(/\s+/g, ' ').trim().toUpperCase()
}

/** CEP "de cidade" (ex.: 87000-000) não identifica a rua e o ViaCEP não encontra. */
export function cepGenerico(cep: string): boolean {
  return /^\d{5}000$/.test(cep)
}

export interface ResultadoCep { ibge: string; cidade: string; uf: string; fonte: 'viacep' | 'brasilapi' }

async function getJson(url: string, timeoutMs = 10_000): Promise<any> {
  const ctrl = new AbortController()
  const t = setTimeout(() => ctrl.abort(), timeoutMs)
  try {
    const r = await fetch(url, { signal: ctrl.signal, headers: { Accept: 'application/json' } })
    if (!r.ok) return null
    return await r.json()
  } catch {
    return null
  } finally {
    clearTimeout(t)
  }
}

export async function ibgePorCep(cepBruto: string | null | undefined): Promise<ResultadoCep | null> {
  const cep = String(cepBruto || '').replace(/\D/g, '')
  if (cep.length !== 8 || cepGenerico(cep)) return null
  const v = await getJson(`https://viacep.com.br/ws/${cep}/json/`)
  if (v && !v.erro && /^\d{7}$/.test(v.ibge || '')) return { ibge: v.ibge, cidade: v.localidade, uf: v.uf, fonte: 'viacep' }
  const b = await getJson(`https://brasilapi.com.br/api/cep/v2/${cep}`)
  const ib = b?.ibge?.city
  if (/^\d{7}$/.test(ib || '')) return { ibge: ib, cidade: b.city, uf: b.state, fonte: 'brasilapi' }
  return null
}

const cacheMunicipios = new Map<string, Map<string, string>>()

/** Mapa NOME NORMALIZADO -> código IBGE dos municípios da UF. */
export async function municipiosDaUf(uf: string): Promise<Map<string, string> | null> {
  const u = String(uf || '').toUpperCase()
  if (!UFS.has(u)) return null
  if (cacheMunicipios.has(u)) return cacheMunicipios.get(u)!
  const lista = await getJson(`https://servicodados.ibge.gov.br/api/v1/localidades/estados/${u}/municipios`, 20_000)
  if (!Array.isArray(lista)) return null
  const mapa = new Map<string, string>(lista.map((m: any) => [normalizarCidade(m.nome), String(m.id)]))
  cacheMunicipios.set(u, mapa)
  return mapa
}

export async function ibgePorCidade(cidade: string | null | undefined, uf: string | null | undefined): Promise<string | null> {
  const nome = normalizarCidade(cidade)
  if (!nome) return null
  const mapa = await municipiosDaUf(String(uf || ''))
  return mapa?.get(nome) ?? null
}

export interface ClienteEndereco { id: string; nome: string; cep: string | null; cidade: string | null; estado: string | null; codigo_ibge: string | null }

export interface ItemIbge {
  id: string
  nome: string
  ibge: string | null
  origem: 'cep' | 'cidade' | null
  /** Motivo de não ter encontrado, ou aviso (ex.: cidade do cadastro diferente da do CEP). */
  observacao?: string
}

/** Resolve o código IBGE de um cliente (não grava nada). */
export async function resolverIbge(c: ClienteEndereco): Promise<ItemIbge> {
  const cep = String(c.cep || '').replace(/\D/g, '')
  const porCep = await ibgePorCep(cep)
  if (porCep) {
    const difere =
      normalizarCidade(c.cidade) && normalizarCidade(c.cidade) !== normalizarCidade(porCep.cidade)
        ? `CEP é de ${porCep.cidade}/${porCep.uf}, mas o cadastro diz ${c.cidade}/${c.estado}. Confira.`
        : undefined
    return { id: c.id, nome: c.nome, ibge: porCep.ibge, origem: 'cep', observacao: difere }
  }
  const porCidade = await ibgePorCidade(c.cidade, c.estado)
  const motivoCep = !cep ? 'sem CEP' : cep.length !== 8 ? 'CEP inválido' : cepGenerico(cep) ? 'CEP genérico da cidade' : 'CEP não encontrado'
  if (porCidade) return { id: c.id, nome: c.nome, ibge: porCidade, origem: 'cidade', observacao: `${motivoCep}; código pela cidade` }
  return {
    id: c.id,
    nome: c.nome,
    ibge: null,
    origem: null,
    observacao: `${motivoCep} e a cidade "${c.cidade || ''}/${c.estado || ''}" não foi encontrada no IBGE`,
  }
}
