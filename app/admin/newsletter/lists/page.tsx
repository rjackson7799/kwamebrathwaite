'use client'

import { useCallback, useEffect, useState } from 'react'
import { PageHeader } from '@/components/admin/PageHeader'
import { ConfirmDialog } from '@/components/admin/ConfirmDialog'
import { NewsletterTabs } from '@/components/admin/newsletter/NewsletterTabs'
import { api, cardClass, errorText, inputClass, plural, primaryButton } from '@/components/admin/newsletter/api'
import type { NewsletterList } from '@/lib/newsletter/types'

interface UploadCheck {
  valid: number
  invalid: number
  invalid_examples: string[]
  duplicates: number
  no_consent: number
  has_consent_column: boolean
  do_not_email: number
}

const EMPTY = { name: '', source_note: '', consent_note: '', attested: false }

export default function NewsletterListsPage() {
  const [lists, setLists] = useState<NewsletterList[]>([])
  const [csv, setCsv] = useState<string | null>(null)
  const [check, setCheck] = useState<UploadCheck | null>(null)
  const [form, setForm] = useState(EMPTY)
  const [fileKey, setFileKey] = useState(0)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState<string | null>(null)
  const [deleting, setDeleting] = useState<NewsletterList | null>(null)

  const load = useCallback(async () => {
    try { setLists(await api('newsletter/lists')) } catch (e) { setError(errorText(e)) }
  }, [])
  useEffect(() => { load() }, [load])

  async function attempt(action: () => Promise<void>) {
    setBusy(true); setError(null); setDone(null)
    try { await action() } catch (e) { setError(errorText(e)) } finally { setBusy(false) }
  }

  const choose = (file: File | undefined) => {
    setCsv(null); setCheck(null)
    if (!file) return
    attempt(async () => {
      if (file.size > 1024 * 1024) throw new Error('The file is larger than 1 MB.')
      const text = await file.text()
      setCheck(await api('newsletter/lists', 'POST', { csv: text, preview: true }))
      setCsv(text)
    })
  }

  const upload = (e: React.FormEvent) => {
    e.preventDefault()
    attempt(async () => {
      const { imported } = await api<{ imported: number }>('newsletter/lists', 'POST', { ...form, csv, preview: false })
      setDone(`Added ${plural(imported, 'contact')}.`)
      setForm(EMPTY); setCsv(null); setCheck(null); setFileKey((k) => k + 1)
      await load()
    })
  }

  return (
    <>
      <PageHeader
        title="Uploaded lists" description="People who agreed to get news but did not sign up on the site."
        breadcrumbs={[{ label: 'Admin', href: '/admin' }, { label: 'Newsletter' }]}
      />
      <NewsletterTabs />
      <div className="p-8 max-w-3xl space-y-8">
        <form onSubmit={upload} className={`${cardClass} space-y-4`}>
          <h2 className="text-base font-medium text-gray-900">Add a list</h2>
          <p className="text-sm text-gray-700">
            Include only people who agreed to get news from the archive. Being a past customer or business partner is not
            enough. Resend can close the account over spam reports, which would also stop contact form emails and
            Founder&rsquo;s Circle login links.
          </p>
          <label className="block">
            <span className="block text-xs font-medium text-gray-600 mb-1">
              CSV file with an &ldquo;email&rdquo; column. &ldquo;Name&rdquo; and &ldquo;agreed&rdquo; (yes or no) are optional.
            </span>
            <input key={fileKey} type="file" accept=".csv,text/csv" onChange={(e) => choose(e.target.files?.[0])} className="text-sm" />
          </label>
          {check && (
            <ul className="text-sm text-gray-800 bg-gray-50 border border-gray-200 rounded p-4 space-y-1">
              <li><strong>{plural(check.valid, 'contact')}</strong> to add</li>
              {check.has_consent_column && <li>{check.no_consent} left out because they are not marked as agreed</li>}
              {check.duplicates > 0 && <li>{plural(check.duplicates, 'duplicate')} left out</li>}
              {check.invalid > 0 && <li>{plural(check.invalid, 'invalid address', 'invalid addresses')} left out: {check.invalid_examples.join(', ')}</li>}
              {check.do_not_email > 0 && <li>{check.do_not_email} on the do-not-email list, so they will never be emailed</li>}
            </ul>
          )}
          {csv && (
            <>
              <Labelled label="List name">
                <input required value={form.name} maxLength={200} className={inputClass} onChange={(e) => setForm({ ...form, name: e.target.value })} />
              </Labelled>
              <Labelled label="Where did these contacts come from?">
                <textarea required value={form.source_note} rows={2} className={inputClass} onChange={(e) => setForm({ ...form, source_note: e.target.value })} />
              </Labelled>
              <Labelled label="How and when did they agree to get news?">
                <textarea required value={form.consent_note} rows={2} className={inputClass} onChange={(e) => setForm({ ...form, consent_note: e.target.value })} />
              </Labelled>
              <label className="flex items-start gap-2 text-sm text-gray-800">
                <input type="checkbox" required checked={form.attested} className="mt-1" onChange={(e) => setForm({ ...form, attested: e.target.checked })} />
                Everyone being added agreed to get news from the Kwame Brathwaite Archive.
              </label>
              <button type="submit" className={primaryButton} disabled={busy || !check?.valid}>
                {busy ? 'Adding…' : `Add ${plural(check?.valid ?? 0, 'contact')}`}
              </button>
            </>
          )}
          {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
          {done && <p role="status" className="text-sm text-green-700">{done}</p>}
        </form>

        <section>
          <h2 className="text-base font-medium text-gray-900 mb-3">Lists</h2>
          {lists.length === 0 && <p className="text-sm text-gray-600">No lists yet.</p>}
          <ul className="space-y-3">
            {lists.map((list) => (
              <li key={list.id} className={cardClass}>
                <div className="flex justify-between gap-4">
                  <h3 className="font-medium text-gray-900">{list.name}</h3>
                  <button type="button" className="text-sm text-red-700 hover:underline" onClick={() => setDeleting(list)}>Delete</button>
                </div>
                <p className="text-sm text-gray-600 mt-1">
                  {plural(list.contact_count ?? 0, 'contact')}, added {new Date(list.attested_at).toLocaleDateString('en-US', { dateStyle: 'medium' })}
                </p>
                <p className="text-sm text-gray-700 mt-3"><span className="font-medium">Source:</span> {list.source_note}</p>
                <p className="text-sm text-gray-700 mt-1"><span className="font-medium">Agreement:</span> {list.consent_note}</p>
              </li>
            ))}
          </ul>
        </section>
      </div>
      <ConfirmDialog
        open={!!deleting} onClose={() => setDeleting(null)} variant="danger" loading={busy} confirmLabel="Delete"
        title={`Delete "${deleting?.name}"?`}
        description="Its contacts are removed. Past results and the do-not-email list are kept."
        onConfirm={() => attempt(async () => {
          try { await api(`newsletter/lists/${deleting!.id}`, 'DELETE') } finally { setDeleting(null) }
          await load()
        })}
      />
    </>
  )
}

function Labelled({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="block text-xs font-medium text-gray-600 mb-1">{label}</span>
      {children}
    </label>
  )
}
