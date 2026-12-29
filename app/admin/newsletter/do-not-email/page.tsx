'use client'

import { useCallback, useEffect, useState } from 'react'
import { PageHeader } from '@/components/admin/PageHeader'
import { ConfirmDialog } from '@/components/admin/ConfirmDialog'
import { NewsletterTabs } from '@/components/admin/newsletter/NewsletterTabs'
import { api, errorText, inputClass, secondaryButton } from '@/components/admin/newsletter/api'

interface Suppression {
  email: string
  reason: string
  created_at: string
}

const REASONS: Record<string, string> = {
  unsubscribed: 'Unsubscribed', bounced: 'Address does not work',
  complained: 'Marked an email as spam', removed_by_admin: 'Removed by an admin',
}

export default function DoNotEmailPage() {
  const [rows, setRows] = useState<Suppression[]>([])
  const [query, setQuery] = useState('')
  const [email, setEmail] = useState('')
  const [clearing, setClearing] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    try { setRows(await api(`newsletter/suppressions?q=${encodeURIComponent(query)}`)) } catch (e) { setError(errorText(e)) }
  }, [query])
  useEffect(() => {
    const timer = setTimeout(load, 250)
    return () => clearTimeout(timer)
  }, [load])

  async function change(method: 'POST' | 'DELETE', address: string) {
    setError(null)
    try {
      await api('newsletter/suppressions', method, { email: address })
      setEmail('')
      await load()
    } catch (e) {
      setError(errorText(e))
    } finally {
      setClearing(null)
    }
  }

  return (
    <>
      <PageHeader
        title="Do not email" description="These people never get a newsletter, even if they are on an uploaded list."
        breadcrumbs={[{ label: 'Admin', href: '/admin' }, { label: 'Newsletter' }]}
      />
      <NewsletterTabs />
      <div className="p-8 max-w-3xl space-y-6">
        <p className="text-sm text-gray-700">
          People can come back by signing up on the site and confirming by email. Someone who marked an email as spam cannot,
          until you allow it here.
        </p>
        <form className="flex flex-wrap gap-3" onSubmit={(e) => { e.preventDefault(); change('POST', email) }}>
          <input type="email" required aria-label="Email address to add" placeholder="Add an address" value={email}
            onChange={(e) => setEmail(e.target.value)} className={`${inputClass} max-w-sm`} />
          <button type="submit" className={secondaryButton}>Add</button>
        </form>
        <input aria-label="Search" placeholder="Search" value={query} onChange={(e) => setQuery(e.target.value)} className={`${inputClass} max-w-sm`} />
        {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
        {rows.length === 0 ? <p className="text-sm text-gray-600">Nobody found.</p> : (
          <ul className="bg-white border border-gray-200 rounded-lg divide-y divide-gray-100 text-sm">
            {rows.map((r) => (
              <li key={r.email} className="px-4 py-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
                <span className="text-gray-900 break-all">{r.email}</span>
                <span className="text-gray-600">
                  {REASONS[r.reason] ?? r.reason}, {new Date(r.created_at).toLocaleDateString('en-US', { dateStyle: 'medium' })}
                  {r.reason === 'complained' && (
                    <button type="button" className="ml-3 underline" onClick={() => setClearing(r.email)}>Allow them to rejoin</button>
                  )}
                </span>
              </li>
            ))}
          </ul>
        )}
        {rows.length === 100 && <p className="text-xs text-gray-600">Showing the latest 100. Search to find others.</p>}
      </div>
      <ConfirmDialog
        open={!!clearing} onClose={() => setClearing(null)} onConfirm={() => change('DELETE', clearing!)}
        title="Allow this person to rejoin?" confirmLabel="Allow"
        description={`${clearing} still will not get newsletters until they sign up on the site and confirm by email. Only do this if they asked.`}
      />
    </>
  )
}
