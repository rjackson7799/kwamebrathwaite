import { z } from 'zod'
import { successResponse } from '@/lib/api/response'
import { logActivity } from '@/lib/api/admin'
import { newsletterDb } from '@/lib/newsletter/db'
import { adminRoute, readJson, UserError } from '@/lib/newsletter/http'
import { slugify } from '@/lib/newsletter/issues'

// GET /api/admin/newsletter/issues - every issue, newest first
export const GET = adminRoute(async () => {
  const { data, error } = await newsletterDb()
    .from('newsletter_issues')
    .select('id, slug, subject, status, scheduled_for, sent_at, confirmed_count, created_at, updated_at')
    .order('created_at', { ascending: false })
    .limit(200)
  if (error) throw new Error(error.message)
  return successResponse(data)
})

const createSchema = z.object({
  subject: z.string().trim().min(1).max(200),
  /** Start with the content of a template or an earlier issue. */
  copy_from: z.object({ type: z.enum(['template', 'issue']), id: z.string().uuid() }).optional(),
})

// POST /api/admin/newsletter/issues - start a draft
export const POST = adminRoute(async (request, { user }) => {
  const parsed = createSchema.safeParse(await readJson(request))
  if (!parsed.success) throw new UserError('Enter a subject line of up to 200 characters.')
  const { subject, copy_from } = parsed.data

  let content = {}
  if (copy_from) {
    const { data, error } = await newsletterDb()
      .from(copy_from.type === 'template' ? 'newsletter_templates' : 'newsletter_issues')
      .select('preview_text, blocks').eq('id', copy_from.id).maybeSingle()
    if (error) throw new Error(error.message)
    if (!data) throw new UserError('That starting point no longer exists. Reload and choose another.', 404)
    // Only the content. A copy needs its own test and its own audience.
    content = data
  }

  const base = slugify(subject)
  for (const slug of [base, `${base}-${Math.random().toString(36).slice(2, 7)}`]) {
    const { data, error } = await newsletterDb()
      .from('newsletter_issues').insert({ ...content, subject, slug, created_by: user.id }).select('id').single()
    if (!error) {
      if (user.email) await logActivity(user.email, 'create', 'newsletter_issue', data.id, subject)
      return successResponse(data, undefined, 201)
    }
    if (error.code !== '23505') throw new Error(error.message)
  }
  throw new UserError('Could not create the issue. Please try again.', 409)
})
