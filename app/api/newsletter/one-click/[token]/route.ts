/**
 * RFC 8058 one-click unsubscribe, used by the Unsubscribe button in Gmail,
 * Apple Mail and others. They POST to the URL in the List-Unsubscribe header.
 *
 * No per-IP rate limit: providers send many people's requests from the same
 * addresses, and a refused unsubscribe turns into a spam report.
 */

import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { newsletterRpc } from '@/lib/newsletter/db'

interface RouteContext {
  params: Promise<{ token: string }>
}

export async function POST(_request: NextRequest, { params }: RouteContext) {
  const { token } = await params
  if (!z.string().uuid().safeParse(token).success) return new NextResponse(null, { status: 404 })
  try {
    const found = await newsletterRpc<boolean>('newsletter_unsubscribe', { p_token: token })
    if (!found) console.warn('One-click unsubscribe: unknown token')
    return new NextResponse(null, { status: found ? 200 : 404 })
  } catch (error) {
    console.error('One-click unsubscribe failed:', error)
    return new NextResponse(null, { status: 500 })
  }
}

// Link scanners open every URL, so GET changes nothing.
export async function GET(request: NextRequest, { params }: RouteContext) {
  const { token } = await params
  const siteUrl = process.env.NEXT_PUBLIC_SITE_URL || new URL(request.url).origin
  return NextResponse.redirect(`${siteUrl}/newsletter/unsubscribe?token=${encodeURIComponent(token)}`, 303)
}
