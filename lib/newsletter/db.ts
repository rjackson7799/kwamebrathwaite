import { createClient } from '@supabase/supabase-js'

/**
 * Service-role client for newsletter tables. They are not in the generated
 * types (lib/supabase/types.ts must not be regenerated), hence the `any`.
 *
 * Next.js 14 can cache fetch calls in GET routes, even POSTs. A cached claim
 * would hand out the same recipients forever, so caching is always off here.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function newsletterDb(): any {
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
    auth: { persistSession: false },
    global: { fetch: (input, init) => fetch(input, { ...init, cache: 'no-store' }) },
  })
}

/** Calls a newsletter_* database function, throwing on error. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function newsletterRpc<T = any>(name: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await newsletterDb().rpc(name, args)
  if (error) throw new Error(`${name}: ${error.message}`)
  return data as T
}
