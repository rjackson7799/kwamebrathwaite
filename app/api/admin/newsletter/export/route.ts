import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { errorResponse, ErrorCodes } from '@/lib/api/response'
import { requireAuth, logActivity } from '@/lib/api/admin'
import { toCsvCell } from '@/lib/newsletter/csv'
import { inGroup, leftOutReason } from '@/lib/newsletter/subscribers'
import { rateLimit, getClientIP } from '@/lib/api/rate-limit'

// GET /api/admin/newsletter/export?group=eligible|left_out - Export one group as CSV
export async function GET(request: NextRequest) {
  // Check authentication
  const { user, errorResponse: authError } = await requireAuth(request)
  if (authError) return authError

  // Rate limit exports: 5 per hour per authenticated user
  const limitKey = `export:newsletter:${user?.id ?? getClientIP(request)}`
  const limitResult = rateLimit(limitKey, 5, 60 * 60 * 1000)
  if (!limitResult.success) {
    return errorResponse(
      ErrorCodes.RATE_LIMIT,
      'Too many export requests. Please try again later.',
      429
    )
  }

  try {
    const supabase = await createClient()

    // People who get newsletters, unless the left-out group is asked for. That
    // file has a reason column so it is not mistaken for a mailing list.
    const leftOut = request.nextUrl.searchParams.get('group') === 'left_out'
    const { data, error } = await inGroup(
      supabase.from('newsletter_subscribers')
        .select('email, locale, subscribed_at, confirmed_at, unsubscribed_at, confirmation_sent_at'),
      leftOut ? 'left_out' : 'eligible')
      .order('subscribed_at', { ascending: false })

    if (error) {
      console.error('Database error:', error)
      return errorResponse(ErrorCodes.DB_ERROR, 'Failed to fetch subscribers', 500)
    }

    // Build CSV content
    const headers = ['email', 'locale', 'subscribed_at', ...(leftOut ? ['left_out_because'] : [])]
    const csvRows = [headers.join(',')]

    interface Subscriber {
      email: string
      locale: string | null
      subscribed_at: string | null
      confirmed_at: string | null
      unsubscribed_at: string | null
      confirmation_sent_at: string | null
    }

    for (const subscriber of (data as Subscriber[]) || []) {
      const row = [
        toCsvCell(subscriber.email),
        toCsvCell(subscriber.locale || 'en'),
        toCsvCell(subscriber.subscribed_at || ''),
        ...(leftOut ? [toCsvCell(leftOutReason(subscriber) ?? '')] : []),
      ]
      csvRows.push(row.join(','))
    }

    const csvContent = csvRows.join('\n')
    const timestamp = new Date().toISOString().split('T')[0]
    const filename = `newsletter-${leftOut ? 'left-out' : 'subscribers'}-${timestamp}.csv`

    // Audit log the export
    if (user?.email) {
      await logActivity(
        user.email,
        'update',
        'newsletter_subscriber',
        undefined,
        `CSV export (${(data || []).length} ${leftOut ? 'left out' : 'subscribers'})`
      )
    }

    return new NextResponse(csvContent, {
      status: 200,
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="${filename}"`,
      },
    })
  } catch (error) {
    console.error('Error exporting subscribers:', error)
    return errorResponse(ErrorCodes.INTERNAL_ERROR, 'An error occurred', 500)
  }
}
