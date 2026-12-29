/** Turns a verified Resend event into arguments for newsletter_webhook(). */

export interface ResendEvent {
  type: string
  data: {
    email_id?: string
    from?: string
    to?: string[]
    tags?: Record<string, string> | { name: string; value: string }[]
    bounce?: { type?: string; subType?: string; message?: string }
    failed?: { reason?: string }
    suppressed?: { message?: string }
  }
}

const STATUS: Record<string, string> = {
  'email.sent': 'sent',
  'email.delivered': 'delivered',
  'email.bounced': 'bounced',
  'email.complained': 'complained',
  'email.failed': 'failed',
  'email.suppressed': 'suppressed',
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/**
 * `ourSenders` are this site's From addresses. The Resend account is shared
 * with other businesses and a webhook receives events for all of them, so mail
 * from any other domain must never reach this archive's do-not-email list.
 */
export function interpretEvent(event: ResendEvent, ourSenders: string[]) {
  const status = STATUS[event.type]
  if (!status) return null
  const { data } = event

  const tags = data.tags
  const tag = Array.isArray(tags) ? tags.find((t) => t.name === 'delivery_id')?.value : tags?.delivery_id
  const deliveryId = tag && UUID.test(tag) ? tag : null

  const domain = domainOf(data.from)
  if (!deliveryId && !(domain && ourSenders.some((sender) => domainOf(sender) === domain))) return null

  const permanentBounce = status === 'bounced' && data.bounce?.type?.toLowerCase() === 'permanent'
  const reason = status === 'complained' ? 'complained'
    : permanentBounce || status === 'suppressed' ? 'bounced' : null
  // Admin notices go to several people at once, and the event does not say
  // which one bounced, so only single-recipient mail identifies an address.
  const address = reason && data.to?.length === 1 ? extractAddress(data.to[0]) : null

  return {
    p_type: event.type,
    p_delivery: deliveryId,
    p_resend_id: data.email_id ?? null,
    p_status: status,
    p_suppress_email: address,
    p_suppress_reason: address ? reason : null,
    p_detail: data.bounce?.message ?? data.failed?.reason ?? data.suppressed?.message ?? null,
  }
}

function extractAddress(value: string): string {
  return (value.match(/<([^>]+)>/)?.[1] ?? value).trim().toLowerCase()
}

const domainOf = (value = '') => extractAddress(value).split('@')[1] ?? ''
