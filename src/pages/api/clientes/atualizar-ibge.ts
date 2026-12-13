import type { NextApiRequest, NextApiResponse } from 'next'
import { createClient } from '@supabase/supabase-js'
import { requireUser } from '@/lib/apiAuth'
import { ItemIbge, resolverIbge } from '@/lib/ibge'

export const config = { maxDuration: 60 }

/**
 * POST /api/clientes/atualizar-ibge { todos?: boolean }
 * Preenche clientes.codigo_ibge pelo CEP (ou cidade/UF). Por padrão só os que estão sem código.
 * Retorna o relatório: atualizados, pendentes (para regularizar) e avisos.
 */
export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  const user = await requireUser(req, res)
  if (!user) return
  if (req.method !== 'POST') return res.status(405).end()

  const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
    auth: { persistSession: false },
  })
  const todos = !!req.body?.todos
  let q = db.from('clientes').select('id, nome, cep, cidade, estado, codigo_ibge').order('nome')
  if (!todos) q = q.or('codigo_ibge.is.null,codigo_ibge.eq.')
  const { data, error } = await q
  if (error) return res.status(500).json({ error: error.message })

  const atualizados: ItemIbge[] = []
  const pendentes: ItemIbge[] = []
  for (const c of data || []) {
    const r = await resolverIbge(c)
    if (!r.ibge) {
      pendentes.push(r)
      continue
    }
    if (r.ibge !== c.codigo_ibge) {
      const { error: e } = await db.from('clientes').update({ codigo_ibge: r.ibge }).eq('id', c.id)
      if (e) {
        pendentes.push({ ...r, ibge: null, observacao: 'Erro ao gravar: ' + e.message })
        continue
      }
    }
    atualizados.push(r)
  }
  return res.status(200).json({ verificados: data?.length || 0, atualizados, pendentes })
}
