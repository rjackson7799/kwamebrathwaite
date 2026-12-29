import { successResponse } from '@/lib/api/response'
import { logActivity } from '@/lib/api/admin'
import { newsletterDb } from '@/lib/newsletter/db'
import { adminRoute, UserError } from '@/lib/newsletter/http'
import { loadIssue } from '@/lib/newsletter/issues'

// POST /api/admin/newsletter/issues/:id/draft - cancel a schedule and allow edits
export const POST = adminRoute(async (_request, { user, params }) => {
  const issue = await loadIssue(params.id)
  const { data, error } = await newsletterDb()
    .from('newsletter_issues')
    .update({ status: 'draft', scheduled_for: null, attention_reason: null })
    .eq('id', issue.id).in('status', ['scheduled', 'needs_attention']).is('send_started_at', null)
    .select('id')
  if (error) throw new Error(error.message)
  if (!data?.length) throw new UserError('This issue has already started sending.', 409)
  if (user.email) {
    await logActivity(user.email, 'status_change', 'newsletter_issue', issue.id, issue.subject, { action: 'returned_to_draft' })
  }
  return successResponse({ status: 'draft' })
})
