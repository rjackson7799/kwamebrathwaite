import { z } from 'zod'
import { successResponse } from '@/lib/api/response'
import { logActivity } from '@/lib/api/admin'
import { newsletterDb, newsletterRpc } from '@/lib/newsletter/db'
import { adminRoute, readJson, UserError } from '@/lib/newsletter/http'

// GET /api/admin/newsletter/suppressions?q= - the do-not-email record
export const GET = adminRoute(async (request) => {
  const q = (request.nextUrl.searchParams.get('q') ?? '').trim().toLowerCase().replace(/[%_\\]/g, '\\$&')
  let query = newsletterDb().from('newsletter_suppressions')
    .select('*', { count: 'exact' }).order('created_at', { ascending: false }).limit(100)
  if (q) query = query.ilike('email', `%${q}%`)
  const { data, count, error } = await query
  if (error) throw new Error(error.message)
  return successResponse(data, { total: count ?? 0 })
})

const emailBody = z.object({ email: z.string().trim().toLowerCase().email().max(255) })

// POST - someone asked, outside the site, not to be emailed
export const POST = adminRoute(async (request, { user }) => {
  const parsed = emailBody.safeParse(await readJson(request))
  if (!parsed.success) throw new UserError('Enter a valid email address.')
  await newsletterRpc('newsletter_suppress', { p_email: parsed.data.email, p_reason: 'removed_by_admin' })
  if (user.email) await logActivity(user.email, 'create', 'newsletter_suppression', undefined, parsed.data.email)
  return successResponse({ added: true }, undefined, 201)
})

// DELETE - only for spam reports, which people cannot clear by signing up
// again. This does not subscribe them; they still have to sign up and confirm.
export const DELETE = adminRoute(async (request, { user }) => {
  const parsed = emailBody.safeParse(await readJson(request))
  if (!parsed.success) throw new UserError('Enter a valid email address.')
  const { data, error } = await newsletterDb().from('newsletter_suppressions')
    .update({ reason: 'removed_by_admin' })
    .eq('email', parsed.data.email).eq('reason', 'complained').select('email')
  if (error) throw new Error(error.message)
  if (!data?.length) throw new UserError('Only spam reports can be cleared here.', 409)
  if (user.email) await logActivity(user.email, 'update', 'newsletter_suppression', undefined, parsed.data.email)
  return successResponse({ cleared: true })
})
