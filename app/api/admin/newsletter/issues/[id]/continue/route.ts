import { successResponse } from '@/lib/api/response'
import { newsletterRpc } from '@/lib/newsletter/db'
import { adminRoute } from '@/lib/newsletter/http'
import { loadIssue } from '@/lib/newsletter/issues'
import { runSend } from '@/lib/newsletter/send'

export const maxDuration = 60

// POST /api/admin/newsletter/issues/:id/continue
// The issue page calls this repeatedly while a send is running. If the page is
// closed, the cron job carries on.
export const POST = adminRoute(async (_request, { params }) => {
  const issue = await loadIssue(params.id)
  const state = await runSend(issue.id, 8_000)
  const results = await newsletterRpc('newsletter_results', { p_issue: issue.id })
  return successResponse({ state, results })
})
