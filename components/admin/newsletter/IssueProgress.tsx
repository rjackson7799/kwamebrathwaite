'use client'

import { useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import type { IssueDetail, IssueResults } from '@/lib/newsletter/types'
import { api, cardClass, errorText, plural, primaryButton, secondaryButton } from './api'

interface Props {
  detail: IssueDetail
  onReload: () => Promise<void>
}

const STATS: { label: string; of: (r: IssueResults) => number }[] = [
  { label: 'Accepted for delivery', of: (r) => (r.sent ?? 0) + (r.delivered ?? 0) + (r.bounced ?? 0) + (r.complained ?? 0) },
  { label: 'Delivered', of: (r) => (r.delivered ?? 0) + (r.complained ?? 0) },
  { label: 'Bounced', of: (r) => r.bounced ?? 0 },
  { label: 'Marked as spam', of: (r) => r.complained ?? 0 },
  { label: 'Unsubscribed', of: (r) => r.unsubscribed },
  { label: 'Not sent', of: (r) => (r.failed ?? 0) + (r.suppressed ?? 0) + (r.skipped ?? 0) },
]

const EXCEPTION_LABELS: Record<string, string> = {
  failed: 'Not sent', unknown: 'Not confirmed', bounced: 'Bounced',
  complained: 'Marked as spam', suppressed: 'Blocked by Resend', skipped: 'Skipped',
}

export function IssueProgress({ detail, onReload }: Props) {
  const { issue } = detail
  const router = useRouter()
  const [results, setResults] = useState(detail.results)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const reload = useRef(onReload)
  reload.current = onReload

  useEffect(() => setResults(detail.results), [detail.results])

  // While this page is open it drives the send. The cron job is the backup.
  useEffect(() => {
    if (issue.status !== 'sending') return
    let active = true
    ;(async () => {
      while (active) {
        try {
          const next = await api<{ state: string; results: IssueResults }>(`newsletter/issues/${issue.id}/continue`, 'POST')
          if (!active) return
          setResults(next.results)
          setError(null)
          if (next.state !== 'sending') return void (await reload.current())
          await new Promise((r) => setTimeout(r, 2000))
        } catch (e) {
          if (!active) return
          setError(errorText(e))
          await new Promise((r) => setTimeout(r, 10_000))
        }
      }
    })()
    return () => { active = false }
  }, [issue.id, issue.status])

  async function act(path: string, body: unknown = {}) {
    setBusy(true)
    setError(null)
    try {
      await api(`newsletter/issues/${issue.id}/${path}`, 'POST', body)
      await onReload()
    } catch (e) {
      setError(errorText(e))
    } finally {
      setBusy(false)
    }
  }

  async function startCopy() {
    setBusy(true)
    setError(null)
    try {
      const { id } = await api<{ id: string }>('newsletter/issues', 'POST', {
        subject: issue.subject, copy_from: { type: 'issue', id: issue.id },
      })
      router.push(`/admin/newsletter/issues/${id}`)
    } catch (e) {
      setError(errorText(e))
      setBusy(false)
    }
  }

  const started = issue.send_started_at !== null
  // While sending, an unclear answer from Resend is still being retried.
  const retrying = issue.status === 'sending' ? results?.unknown ?? 0 : 0
  const waiting = results ? (results.queued ?? 0) + (results.sending ?? 0) + retrying : 0
  const done = results ? results.total - waiting : 0

  return (
    <div className="max-w-3xl space-y-6">
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}

      {issue.status === 'scheduled' && (
        <div className={`${cardClass} space-y-3`}>
          <p className="text-gray-900">
            Scheduled for {new Date(issue.scheduled_for!).toLocaleString('en-US', { dateStyle: 'full', timeStyle: 'short', })},
            {' '}your time, to {plural(issue.confirmed_count ?? 0, 'person', 'people')}.
          </p>
          <button type="button" className={secondaryButton} disabled={busy} onClick={() => act('draft')}>
            Cancel and go back to draft
          </button>
        </div>
      )}

      {issue.status === 'needs_attention' && (
        <div role="alert" className="border border-red-200 bg-red-50 rounded-lg p-6 space-y-3">
          <p className="text-red-900">{issue.attention_reason ?? 'This issue stopped.'}</p>
          {started ? (
            <button type="button" className={primaryButton} disabled={busy} onClick={() => act('resume')}>Continue sending</button>
          ) : (
            <button type="button" className={primaryButton} disabled={busy} onClick={() => act('draft')}>Go back to draft</button>
          )}
        </div>
      )}

      {results && (
        <div className={`${cardClass} space-y-4`}>
          {issue.status === 'sending' && (
            <div role="status">
              <p className="text-gray-900 mb-2">
                {done} of {results.total} handled. {retrying > 0 ? `Checking ${plural(retrying, 'email')} again. ` : 'Still sending. '}You can close this page and it will continue.
              </p>
              <div className="h-2 bg-gray-100 rounded overflow-hidden">
                <div className="h-full bg-black" style={{ width: `${results.total ? (done / results.total) * 100 : 0}%` }} />
              </div>
            </div>
          )}
          {issue.status === 'sent' && issue.sent_at && (
            <p className="text-gray-900">
              Finished {new Date(issue.sent_at).toLocaleString('en-US', { dateStyle: 'full', timeStyle: 'short' })}.
              {' '}Delivery results can keep arriving for a day or so.
            </p>
          )}
          <dl className="grid grid-cols-2 sm:grid-cols-3 gap-4">
            {STATS.map(({ label, of }) => (
              <div key={label}>
                <dt className="text-xs text-gray-600">{label}</dt>
                <dd className="text-2xl font-semibold text-gray-900">{of(results)}</dd>
              </div>
            ))}
          </dl>
          {(results.unknown ?? 0) > 0 && issue.status !== 'sending' && (
            <p className="text-sm text-gray-700">
              {plural(results.unknown!, 'email')} could not be confirmed either way. We do not send these again,
              because the person may already have it.
            </p>
          )}
          <div className="flex flex-wrap gap-3">
            <button type="button" className={secondaryButton} disabled={busy} onClick={onReload}>Refresh</button>
            {(results.failed ?? 0) > 0 && issue.status === 'sent' && (
              <button type="button" className={secondaryButton} disabled={busy} onClick={() => act('resume', { retry_failed: true })}>
                Try the {plural(results.failed!, 'unsent email')} again
              </button>
            )}
            <a href={`/newsletter/issues/${issue.slug}`} target="_blank" rel="noopener noreferrer" className={secondaryButton}>
              View public page
            </a>
            <button type="button" className={secondaryButton} disabled={busy} onClick={startCopy}>
              Start a new issue from this
            </button>
          </div>
        </div>
      )}

      {detail.exceptions.length > 0 && (
        <div className={cardClass}>
          <h2 className="text-sm font-medium text-gray-900 mb-3">Addresses with a problem</h2>
          <ul className="divide-y divide-gray-100 text-sm">
            {detail.exceptions.map((x) => (
              <li key={x.email} className="py-2 flex flex-wrap justify-between gap-x-4">
                <span className="text-gray-900 break-all">{x.email}</span>
                <span className="text-gray-600">{EXCEPTION_LABELS[x.status] ?? x.status}{x.error ? `: ${x.error}` : ''}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  )
}
