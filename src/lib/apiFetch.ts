import { supabase } from '@/lib/supabase'

/**
 * fetch para as rotas /api/* que envia o token do usuário logado.
 * As rotas validam o token com requireUser (lib/apiAuth.ts).
 */
export async function apiFetch(input: string, init: RequestInit = {}): Promise<Response> {
  const { data } = await supabase.auth.getSession()
  const token = data.session?.access_token

  const headers = new Headers(init.headers)
  if (token) headers.set('Authorization', `Bearer ${token}`)

  return fetch(input, { ...init, headers })
}
