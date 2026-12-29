import { z } from 'zod'
import { successResponse } from '@/lib/api/response'
import { logActivity } from '@/lib/api/admin'
import { findSendBlockers } from '@/lib/newsletter/config'
import { newsletterRpc } from '@/lib/newsletter/db'
import { adminRoute, readJson, UserError } from '@/lib/newsletter/http'
import { loadIssue } from '@/lib/newsletter/issues'

// POST /api/admin/newsletter/issues/:id/resume - continue a stopped send
export const POST = adminRoute(async (request, { user, params }) => {
  const parsed = z.object({ retry_failed: z.boolean().default(false) }).safeParse(await readJson(request))
  if (!parsed.success) throw new UserError('Invalid request')
  const blockers = findSendBlockers()
  if (blockers.length > 0) throw new UserError(blockers.join(' '))
  const issue = await loadIssue(params.id)
  const ok = await newsletterRpc<boolean>('newsletter_resume', {
    p_issue: issue.id, p_retry_failed: parsed.data.retry_failed,
  })
  if (!ok) throw new UserError('This issue has not started sending.', 409)
  if (user.email) {
    await logActivity(user.email, 'status_change', 'newsletter_issue', issue.id, issue.subject, {
      action: 'send_resumed', retry_failed: parsed.data.retry_failed,
    })
  }
  return successResponse({ status: 'sending' })
})
