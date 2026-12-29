import { isDeepStrictEqual } from 'node:util'
import { z } from 'zod'
import { successResponse } from '@/lib/api/response'
import { logActivity } from '@/lib/api/admin'
import { draftBlocksSchema, findIssueProblems } from '@/lib/newsletter/blocks'
import { findSendBlockers } from '@/lib/newsletter/config'
import { newsletterDb, newsletterRpc } from '@/lib/newsletter/db'
import { adminRoute, readJson, UserError } from '@/lib/newsletter/http'
import { audienceSchema, loadIssue } from '@/lib/newsletter/issues'

// GET /api/admin/newsletter/issues/:id - issue, audience count, results
export const GET = adminRoute(async (_request, { params }) => {
  const { sent_snapshot, ...issue } = await loadIssue(params.id)
  const [audience, results, deliveries] = await Promise.all([
    newsletterRpc('newsletter_audience_summary', { p_audience: issue.audience }),
    sent_snapshot ? newsletterRpc('newsletter_results', { p_issue: issue.id }) : null,
    sent_snapshot
      ? newsletterDb().from('newsletter_deliveries').select('email, status, error')
          .eq('issue_id', issue.id)
          .in('status', ['failed', 'unknown', 'bounced', 'complained', 'suppressed', 'skipped'])
          .order('status').limit(200)
      : null,
  ])
  return successResponse({
    issue,
    audience,
    results,
    exceptions: deliveries?.data ?? [],
    problems: findIssueProblems(issue),
    blockers: findSendBlockers(),
  })
})

const patchSchema = z.object({
  /** The revision the editor loaded, so two admins cannot overwrite each other. */
  revision: z.number().int(),
  subject: z.string().trim().max(200).optional(),
  preview_text: z.string().trim().max(300).optional(),
  slug: z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/).max(100).optional(),
  blocks: draftBlocksSchema.optional(),
  audience: audienceSchema.optional(),
})

// PATCH /api/admin/newsletter/issues/:id - save a draft
export const PATCH = adminRoute(async (request, { params }) => {
  const parsed = patchSchema.safeParse(await readJson(request))
  if (!parsed.success) throw new UserError(parsed.error.issues[0]?.message ?? 'Invalid issue')
  const { revision, audience, ...content } = parsed.data
  const current = await loadIssue(params.id)

  const changed = (Object.keys(content) as (keyof typeof content)[])
    .some((k) => !isDeepStrictEqual(content[k], current[k]))
  const { data, error } = await newsletterDb()
    .from('newsletter_issues')
    .update({
      ...content,
      ...(audience ? { audience } : {}),
      // Content changes need a new test. Audience changes do not.
      ...(changed ? { revision: revision + 1 } : {}),
    })
    .eq('id', params.id).eq('revision', revision).eq('status', 'draft')
    .select('revision, tested_revision').maybeSingle()
  if (error?.code === '23505') throw new UserError('Another issue already uses that web address.', 409)
  if (error) throw new Error(error.message)
  if (!data) {
    throw new UserError(
      current.status === 'draft'
        ? 'Someone else changed this issue. Reload to see their version.'
        : 'This issue can no longer be edited.', 409)
  }
  return successResponse(data)
})

// DELETE /api/admin/newsletter/issues/:id - drafts only; sent issues hold unsubscribe links
export const DELETE = adminRoute(async (_request, { user, params }) => {
  const issue = await loadIssue(params.id)
  const { data, error } = await newsletterDb()
    .from('newsletter_issues').delete()
    .eq('id', params.id).eq('status', 'draft').is('send_started_at', null).select('id')
  if (error) throw new Error(error.message)
  if (!data?.length) throw new UserError('Only drafts can be deleted.', 409)
  if (user.email) await logActivity(user.email, 'delete', 'newsletter_issue', issue.id, issue.subject)
  return successResponse({ deleted: true })
})
