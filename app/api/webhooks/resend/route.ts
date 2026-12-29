/**
 * Resend webhook: delivery results, bounces and spam reports.
 *
 * Any failure returns a non-200 so Resend retries. The event ID is saved in the
 * same transaction as its effects, so a retry after a crash is not mistaken for
 * a repeat.
 */

import { NextRequest, NextResponse } from 'next/server'
import { resend, EMAIL_CONFIG } from '@/lib/email/client'
import { newsletterConfig } from '@/lib/newsletter/config'
import { newsletterRpc } from '@/lib/newsletter/db'
import { interpretEvent, type ResendEvent } from '@/lib/newsletter/webhook'

export async function POST(request: NextRequest) {
  const secret = process.env.RESEND_WEBHOOK_SECRET
  if (!secret) {
    console.error('Resend webhook: RESEND_WEBHOOK_SECRET is not configured')
    return NextResponse.json({ error: 'Not configured' }, { status: 500 })
  }

  const id = request.headers.get('svix-id') ?? ''
  // The signature covers the exact bytes, so read text, not JSON.
  const payload = await request.text()
  let event: ResendEvent
  try {
    event = resend.webhooks.verify({
      payload,
      headers: {
        id,
        timestamp: request.headers.get('svix-timestamp') ?? '',
        signature: request.headers.get('svix-signature') ?? '',
      },
      webhookSecret: secret,
    }) as unknown as ResendEvent
  } catch {
    return NextResponse.json({ error: 'Invalid signature' }, { status: 401 })
  }

  const args = interpretEvent(event, [EMAIL_CONFIG.from, newsletterConfig().from])
  if (!args) return NextResponse.json({ ok: true, ignored: event.type })

  try {
    const result = await newsletterRpc<string>('newsletter_webhook', { p_svix_id: id, ...args })
    return NextResponse.json({ ok: true, result })
  } catch (error) {
    console.error('Resend webhook failed:', error)
    return NextResponse.json({ error: 'Processing failed' }, { status: 500 })
  }
}
