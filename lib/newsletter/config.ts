import { EMAIL_CONFIG } from '@/lib/email/client'

export const newsletterConfig = () => ({
  from: process.env.NEWSLETTER_FROM || '',
  postalAddress: process.env.NEWSLETTER_POSTAL_ADDRESS || '',
  replyTo: process.env.NEWSLETTER_REPLY_TO || EMAIL_CONFIG.adminEmail,
  // The bare domain redirects to www. Mail providers do not follow redirects
  // for one-click unsubscribe, so emails must link to www directly.
  siteUrl: EMAIL_CONFIG.siteUrl.replace(/\/$/, '').replace('://kwamebrathwaite.com', '://www.kwamebrathwaite.com'),
})

/** Why a real send is not allowed here. Empty means it is. */
export function findSendBlockers(): string[] {
  const missing = [
    'NEWSLETTER_FROM', 'NEWSLETTER_POSTAL_ADDRESS', 'RESEND_API_KEY', 'RESEND_WEBHOOK_SECRET',
  ].filter((name) => !process.env[name])
  const blockers = missing.map((name) => `${name} is not set.`)
  // Preview and local builds can share the production database.
  if (process.env.VERCEL_ENV !== 'production') {
    blockers.push('Real sends only work on the live site. Test emails work here.')
  }
  return blockers
}
