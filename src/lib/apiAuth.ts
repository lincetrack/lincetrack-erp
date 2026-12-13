import type { NextApiRequest, NextApiResponse } from 'next'
import { createClient, User } from '@supabase/supabase-js'

// Cliente apenas para validar o token do usuário (não usa service role)
const authClient = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
  { auth: { persistSession: false, autoRefreshToken: false } }
)

/**
 * Exige um usuário logado no Supabase para acessar a rota de API.
 * O front envia o access_token em "Authorization: Bearer <token>" (ver lib/apiFetch.ts).
 * Retorna o usuário, ou null após já ter respondido 401.
 */
export async function requireUser(req: NextApiRequest, res: NextApiResponse): Promise<User | null> {
  const header = req.headers.authorization || ''
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : ''

  if (!token) {
    res.status(401).json({ error: 'Não autenticado' })
    return null
  }

  const { data, error } = await authClient.auth.getUser(token)
  if (error || !data?.user) {
    res.status(401).json({ error: 'Sessão inválida ou expirada' })
    return null
  }

  return data.user
}
