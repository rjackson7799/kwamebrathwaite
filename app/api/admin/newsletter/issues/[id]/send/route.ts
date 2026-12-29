import { z } from 'zod'
import { errorResponse, successResponse } from '@/lib/api/response'
import { logActivity } from '@/lib/api/admin'
import { findIssueProblems } from '@/lib/newsletter/blocks'
import { findSendBlockers } from '@/lib/newsletter/config'
import { newsletterDb, newsletterRpc } from '@/lib/newsletter/db'
import { adminRoute, readJson, UserError } from '@/lib/newsletter/http'
import { audienceSchema, findPhotoProblems, loadIssue } from '@/lib/newsletter/issues'
import { startIssue } from '@/lib/newsletter/send'
import type { AudienceSummary } from '@/lib/newsletter/types'

export const maxDuration = 60

const bodySchema = z.object({
  /** What the final screen showed. Any difference stops the send. */
  revision: z.number().int(),
  count: z.number().int().positive(),
  audience: audienceSchema,
  scheduled_for: z.string().datetime({ offset: true }).optional(),
})

const MESSAGES: Record<string, string> = {
  ALREADY_STARTED: 'This issue is already being sent.',
  CHANGED: 'The issue changed since you opened this screen. Reload and check it again.',
  NOT_TESTED: 'Send a test of the current version first.',
  COUNT_CHANGED: 'The number of recipients changed. Check the new count and confirm again.',
  EMPTY: 'Nobody is in this audience.',
}

// POST /api/admin/newsletter/issues/:id/send - send now, or schedule
export const POST = adminRoute(async (request, { user, params }) => {
  const parsed = bodySchema.safeParse(await readJson(request))
  if (!parsed.success) throw new UserError('Reload the page and try again.')
  const { revision, count, audience, scheduled_for } = parsed.data

  const issue = await loadIssue(params.id)
  let problems = [...findSendBlockers(), ...findIssueProblems(issue)]
  if (problems.length === 0) problems = await findPhotoProblems(issue)
  if (problems.length > 0) throw new UserError(problems.join(' '))

  const sameAudience = issue.audience.subscribers === audience.subscribers &&
    [...issue.audience.list_ids].sort().join() === [...audience.list_ids].sort().join()
  if (issue.status !== 'draft') return errorResponse('ALREADY_STARTED', MESSAGES.ALREADY_STARTED, 409)
  if (issue.revision !== revision || !sameAudience) return errorResponse('CHANGED', MESSAGES.CHANGED, 409)

  if (scheduled_for) {
    const when = new Date(scheduled_for)
    if (when.getTime() < Date.now() + 60_000) throw new UserError('Choose a time in the future.')
    if (issue.tested_revision !== issue.revision) return errorResponse('NOT_TESTED', MESSAGES.NOT_TESTED, 409)
    const summary = await newsletterRpc<AudienceSummary>('newsletter_audience_summary', { p_audience: issue.audience })
    if (summary.total !== count) return errorResponse('COUNT_CHANGED', MESSAGES.COUNT_CHANGED, 409)
    const { data, error } = await newsletterDb()
      .from('newsletter_issues')
      .update({ status: 'scheduled', scheduled_for: when.toISOString(), confirmed_count: count, attention_reason: null })
      .eq('id', issue.id).eq('status', 'draft').eq('revision', revision).select('id')
    if (error) throw new Error(error.message)
    if (!data?.length) return errorResponse('CHANGED', MESSAGES.CHANGED, 409)
  } else {
    const result = await startIssue(issue, { scheduled: false, actorId: user.id, expectedCount: count })
    if (!result.ok) return errorResponse(result.code, MESSAGES[result.code] ?? 'The send could not start.', 409)
  }

  if (user.email) {
    await logActivity(user.email, 'status_change', 'newsletter_issue', issue.id, issue.subject, {
      action: scheduled_for ? 'scheduled' : 'send_started', recipients: count,
      ...(scheduled_for ? { scheduled_for } : {}),
    })
  }
  return successResponse({ status: scheduled_for ? 'scheduled' : 'sending' })
})
