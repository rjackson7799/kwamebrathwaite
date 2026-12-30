import { z } from 'zod'
import { successResponse } from '@/lib/api/response'
import { logActivity } from '@/lib/api/admin'
import { splitBlocks } from '@/lib/newsletter/blocks'
import { newsletterDb } from '@/lib/newsletter/db'
import { adminRoute, readJson, UserError } from '@/lib/newsletter/http'
import { loadIssue } from '@/lib/newsletter/issues'

// GET /api/admin/newsletter/templates
export const GET = adminRoute(async () => {
  const { data, error } = await newsletterDb()
    .from('newsletter_templates').select('id, name, subject, created_at').order('name')
  if (error) throw new Error(error.message)
  return successResponse(data)
})

// POST /api/admin/newsletter/templates - save an issue's content as a template
export const POST = adminRoute(async (request, { user }) => {
  const parsed = z.object({ name: z.string().trim().min(1).max(200), issue_id: z.string() })
    .safeParse(await readJson(request))
  if (!parsed.success) throw new UserError('Enter a template name of up to 200 characters.')
  const { name, issue_id } = parsed.data
  const issue = await loadIssue(issue_id)
  if (splitBlocks(issue.blocks).content.length === 0) throw new UserError('Add at least one block before saving a template.')

  const { data, error } = await newsletterDb().from('newsletter_templates').insert({
    name, subject: issue.subject, preview_text: issue.preview_text, blocks: issue.blocks, created_by: user.id,
  }).select('id').single()
  if (error?.code === '23505') throw new UserError('A template already has that name. Choose another.', 409)
  if (error) throw new Error(error.message)
  if (user.email) await logActivity(user.email, 'create', 'newsletter_template', data.id, name)
  return successResponse(data, undefined, 201)
})
