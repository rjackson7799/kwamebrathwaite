/** Who on the signup list gets newsletters. Must match newsletter_audience() in the database. */
export type SubscriberGroup = 'eligible' | 'left_out'

interface SubscriberDates {
  confirmed_at: string | null
  unsubscribed_at: string | null
  confirmation_sent_at: string | null
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function inGroup(query: any, group: SubscriberGroup): any {
  return group === 'left_out'
    ? query.or('confirmed_at.is.null,unsubscribed_at.not.is.null,confirmation_sent_at.is.null')
    : query.not('confirmed_at', 'is', null).is('unsubscribed_at', null).not('confirmation_sent_at', 'is', null)
}

/** Why someone is left out, or null if they get newsletters. */
export function leftOutReason(s: SubscriberDates): string | null {
  if (s.unsubscribed_at) return 'Unsubscribed, removed or bounced'
  if (!s.confirmed_at) return 'Has not clicked the confirmation link'
  if (!s.confirmation_sent_at) return 'Signed up before email confirmation existed'
  return null
}
