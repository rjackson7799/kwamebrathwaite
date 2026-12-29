/**
 * Vercel Cron: starts scheduled newsletter issues that are due, and carries on
 * any send that was interrupted (for example, the admin closed the page).
 *
 * Vercel calls this with `Authorization: Bearer <CRON_SECRET>`. Schedule lives
 * in vercel.json. Safe to overlap with itself and with the issue page.
 */

import { NextRequest } from 'next/server'
import { successResponse, errorResponse, ErrorCodes } from '@/lib/api/response'
import { newsletterDb } from '@/lib/newsletter/db'
import { runSend, startDueIssues } from '@/lib/newsletter/send'

export const dynamic = 'force-dynamic'
// Without this, Next.js can replay a cached answer from Resend.
export const fetchCache = 'force-no-store'
export const maxDuration = 300

const BUDGET_MS = 240_000

export async function GET(request: NextRequest) {
  const expected = process.env.CRON_SECRET
  if (!expected) {
    return errorResponse(ErrorCodes.INTERNAL_ERROR, 'CRON_SECRET is not configured', 500)
  }
  const auth = request.headers.get('authorization') || ''
  const got = auth.toLowerCase().startsWith('bearer ') ? auth.slice(7).trim() : null
  if (got !== expected) {
    return errorResponse('UNAUTHORIZED', 'Invalid cron secret', 401)
  }

  const deadline = Date.now() + BUDGET_MS
  try {
    const started = await startDueIssues()
    const { data, error } = await newsletterDb()
      .from('newsletter_issues').select('id').eq('status', 'sending').order('send_started_at')
    if (error) throw new Error(error.message)

    const states: Record<string, string> = {}
    for (const { id } of data ?? []) {
      states[id] = await runSend(id, Math.max(0, deadline - Date.now()))
    }
    return successResponse({ started, states })
  } catch (error) {
    console.error('newsletter-send cron failed:', error)
    return errorResponse(ErrorCodes.INTERNAL_ERROR, 'Newsletter send failed', 500)
  }
}
