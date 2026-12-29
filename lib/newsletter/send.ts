import { resend } from '@/lib/email/client'
import { sendAdminEmail } from '@/lib/email/send'
import { PlainMessageEmail } from '@/lib/email/templates/PlainMessageEmail'
import { blocksSchema, findIssueProblems } from './blocks'
import { findSendBlockers, newsletterConfig } from './config'
import { newsletterDb, newsletterRpc } from './db'
import { renderIssue, UNSUBSCRIBE_PLACEHOLDER } from './render'
import type { IssueSnapshot, NewsletterIssue } from './types'

/** Resend allows 10 requests a second across the account; the site's other email needs some of it. */
const PER_SECOND = 4
const SEND_TIMEOUT_MS = 20_000
const LATE_AFTER_MS = 3 * 60 * 60 * 1000

export type Outcome =
  | { kind: 'sent'; id: string }
  /** Resend clearly refused this one message, so it was not sent. */
  | { kind: 'rejected'; error: string }
  /** It may have gone out. Only ever retried with the same key. */
  | { kind: 'unknown'; error: string }
  /** Slow down and try again. Not sent. */
  | { kind: 'wait'; error: string }
  /** Every message would fail the same way, so stop the whole send. Not sent. */
  | { kind: 'halt'; error: string }

interface ResendResult {
  data: { id: string } | null
  error: { name: string; message: string; statusCode: number | null } | null
}

export function classifyResult({ data, error }: ResendResult): Outcome {
  if (data?.id) return { kind: 'sent', id: data.id }
  if (!error) return { kind: 'unknown', error: 'Resend returned no answer' }
  const detail = `${error.name}: ${error.message}`
  const code = error.statusCode
  if (['daily_quota_exceeded', 'monthly_quota_exceeded', 'invalid_from_address'].includes(error.name)) {
    return { kind: 'halt', error: detail }
  }
  if (code === 429) return { kind: 'wait', error: detail }
  if (code === 401 || code === 403) return { kind: 'halt', error: detail }
  // 409 means this key was already used, so an earlier attempt did reach Resend.
  if (code === null || code === undefined || code >= 500 || code === 409 || code === 408) {
    return { kind: 'unknown', error: detail }
  }
  return { kind: 'rejected', error: detail }
}

export function buildMessage(
  snapshot: IssueSnapshot,
  delivery: { id: string; email: string; unsubscribe_token: string }
) {
  const pageUrl = `${snapshot.siteUrl}/newsletter/unsubscribe?token=${delivery.unsubscribe_token}`
  return {
    from: snapshot.from,
    to: delivery.email,
    replyTo: snapshot.replyTo,
    subject: snapshot.subject,
    html: snapshot.html.replaceAll(UNSUBSCRIBE_PLACEHOLDER, pageUrl),
    text: snapshot.text.replaceAll(UNSUBSCRIBE_PLACEHOLDER, pageUrl),
    headers: {
      'List-Unsubscribe': `<${snapshot.siteUrl}/api/newsletter/one-click/${delivery.unsubscribe_token}>`,
      'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
    },
    tags: [{ name: 'delivery_id', value: delivery.id }],
  }
}

export async function buildSnapshot(issue: NewsletterIssue): Promise<IssueSnapshot> {
  const config = newsletterConfig()
  const blocks = blocksSchema.parse(issue.blocks)
  const { html, text } = await renderIssue({
    subject: issue.subject,
    previewText: issue.preview_text,
    blocks,
    viewUrl: `${config.siteUrl}/newsletter/issues/${issue.slug}`,
    unsubscribeUrl: UNSUBSCRIBE_PLACEHOLDER,
    postalAddress: config.postalAddress,
    siteUrl: config.siteUrl,
  })
  if (!html.includes(UNSUBSCRIBE_PLACEHOLDER) || !text.includes(UNSUBSCRIBE_PLACEHOLDER)) {
    throw new Error('The unsubscribe link is missing from the rendered email')
  }
  return {
    subject: issue.subject, previewText: issue.preview_text, blocks,
    from: config.from, replyTo: config.replyTo, siteUrl: config.siteUrl, html, text,
  }
}

interface ClaimedDelivery {
  id: string
  email: string
  unsubscribe_token: string
  idempotency_key: string
  lease_token: string
}

async function deliver(snapshot: IssueSnapshot, d: ClaimedDelivery): Promise<Outcome> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const timeout = new Promise<Outcome>((resolve) => {
    timer = setTimeout(() => resolve({ kind: 'unknown', error: 'Resend did not answer in time' }), SEND_TIMEOUT_MS)
  })
  const attempt = resend.emails
    .send(buildMessage(snapshot, d), { idempotencyKey: d.idempotency_key })
    .then((result) => classifyResult(result as ResendResult))
    .catch((e): Outcome => ({ kind: 'unknown', error: e instanceof Error ? e.message : String(e) }))
  const outcome = await Promise.race([attempt, timeout])
  clearTimeout(timer)
  return outcome
}

export type SendState = 'sent' | 'sending' | 'stalled' | 'unchanged'

/** Sends as much of an issue as fits in the time budget. Safe to run twice at once. */
export async function runSend(issueId: string, budgetMs: number): Promise<SendState> {
  const deadline = Date.now() + budgetMs
  const { data: issue, error } = await newsletterDb()
    .from('newsletter_issues').select('subject, status, sent_snapshot').eq('id', issueId).single()
  if (error) throw new Error(error.message)
  if (issue.status !== 'sending') return 'unchanged'
  // Another environment sharing this database must not send.
  if (findSendBlockers().length > 0) return 'unchanged'
  const snapshot = issue.sent_snapshot as IssueSnapshot

  while (Date.now() < deadline) {
    const started = Date.now()
    const claimed = await newsletterRpc<ClaimedDelivery[]>('newsletter_claim', {
      p_issue: issueId, p_limit: PER_SECOND,
    })
    if (claimed.length === 0) break

    const outcomes = await Promise.all(claimed.map(async (d) => {
      const outcome = await deliver(snapshot, d)
      await newsletterRpc('newsletter_finish', {
        p_id: d.id,
        p_lease: d.lease_token,
        p_outcome: outcome.kind === 'halt' ? 'wait' : outcome.kind,
        p_resend_id: outcome.kind === 'sent' ? outcome.id : null,
        p_error: outcome.kind === 'sent' ? null : outcome.error,
      })
      return outcome
    }))

    const halt = outcomes.find((o) => o.kind === 'halt')
    if (halt && halt.kind === 'halt') {
      await flagIssue(issueId, 'sending', `Resend refused to send. ${halt.error}`)
      return 'stalled'
    }
    const pause = outcomes.some((o) => o.kind === 'wait') ? 3000 : 1000 - (Date.now() - started)
    if (pause > 0) await new Promise((r) => setTimeout(r, pause))
  }

  const state = await newsletterRpc<SendState>('newsletter_settle', { p_issue: issueId })
  if (state === 'stalled') {
    await alertAdmins(issueId, issue.subject, 'Sending stopped before everyone was reached.')
  }
  return state
}

/** Moves an issue to needs_attention and emails admins, once. */
async function flagIssue(issueId: string, fromStatus: 'sending' | 'scheduled', reason: string) {
  const { data } = await newsletterDb()
    .from('newsletter_issues')
    .update({ status: 'needs_attention', attention_reason: reason.slice(0, 500) })
    .eq('id', issueId).eq('status', fromStatus)
    .select('subject')
  if (data?.length) await alertAdmins(issueId, data[0].subject, reason)
}

async function alertAdmins(issueId: string, subject: string, reason: string) {
  const { siteUrl } = newsletterConfig()
  await sendAdminEmail(
    `Newsletter needs attention: ${subject}`,
    PlainMessageEmail({
      body: `${reason}\n\nOpen the issue to see what happened and continue: ${siteUrl}/admin/newsletter/issues/${issueId}`,
      previewText: reason,
    })
  )
}

export interface StartResult {
  ok: boolean
  code: string
  count?: number
}

export async function startIssue(
  issue: NewsletterIssue,
  options: { scheduled: true } | { scheduled: false; actorId: string; expectedCount: number }
): Promise<StartResult> {
  return newsletterRpc<StartResult>('newsletter_start_send', {
    p_issue: issue.id,
    p_revision: issue.revision,
    p_audience: issue.audience,
    p_expected_count: options.scheduled ? null : options.expectedCount,
    p_actor: options.scheduled ? null : options.actorId,
    p_snapshot: await buildSnapshot(issue),
    p_scheduled: options.scheduled,
  })
}

const START_FAILURES: Record<string, string> = {
  EMPTY: 'Nobody is left in the audience.',
  COUNT_CHANGED: 'The audience has grown since this issue was scheduled. Check it and schedule again.',
  NOT_TESTED: 'The current version has not been sent as a test.',
  CHANGED: 'The issue changed while it was being started.',
}

/** Cron: start due issues, or flag them if anything is off. */
export async function startDueIssues(): Promise<number> {
  // Preview and local builds must not touch the shared database's schedule.
  if (process.env.VERCEL_ENV !== 'production') return 0
  const { data, error } = await newsletterDb()
    .from('newsletter_issues').select('*')
    .eq('status', 'scheduled').lte('scheduled_for', new Date().toISOString())
  if (error) throw new Error(error.message)

  let started = 0
  for (const issue of (data ?? []) as NewsletterIssue[]) {
    const problems = [...findSendBlockers(), ...findIssueProblems(issue)]
    if (Date.now() - new Date(issue.scheduled_for!).getTime() > LATE_AFTER_MS) {
      problems.unshift('This issue was not sent because it was more than 3 hours late.')
    }
    if (problems.length > 0) {
      await flagIssue(issue.id, 'scheduled', problems.join(' '))
      continue
    }
    try {
      const result = await startIssue(issue, { scheduled: true })
      if (result.ok) started++
      else if (result.code !== 'NOT_DUE') {
        await flagIssue(issue.id, 'scheduled', START_FAILURES[result.code] ?? `Could not start (${result.code}).`)
      }
    } catch (e) {
      console.error('newsletter: scheduled start failed', e)
      await flagIssue(issue.id, 'scheduled', 'Starting the send failed. Check the issue and schedule it again.')
    }
  }
  return started
}
