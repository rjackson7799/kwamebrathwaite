'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { PageHeader } from '@/components/admin/PageHeader'
import { DataTable, type Column } from '@/components/admin/DataTable'
import { StatusBadge } from '@/components/admin/StatusBadge'
import { NewsletterTabs } from '@/components/admin/newsletter/NewsletterTabs'
import { api, errorText, inputClass, primaryButton } from '@/components/admin/newsletter/api'
import type { NewsletterTemplate } from '@/lib/newsletter/types'

interface IssueRow {
  id: string
  subject: string
  status: string
  scheduled_for: string | null
  sent_at: string | null
  confirmed_count: number | null
  updated_at: string
  [key: string]: unknown
}

const formatDate = (d: string | null) =>
  d ? new Date(d).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' }) : '—'

export default function NewsletterIssuesPage() {
  const router = useRouter()
  const [issues, setIssues] = useState<IssueRow[]>([])
  const [loading, setLoading] = useState(true)
  const [subject, setSubject] = useState('')
  const [templates, setTemplates] = useState<NewsletterTemplate[]>([])
  const [startFrom, setStartFrom] = useState('')
  const [creating, setCreating] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    api<IssueRow[]>('newsletter/issues').then(setIssues).catch((e) => setError(errorText(e))).finally(() => setLoading(false))
    api<NewsletterTemplate[]>('newsletter/templates').then(setTemplates).catch((e) => setError(errorText(e)))
  }, [])

  async function create(e: React.FormEvent) {
    e.preventDefault()
    setCreating(true)
    setError(null)
    try {
      const [type, sourceId] = startFrom.split(':')
      const { id } = await api<{ id: string }>('newsletter/issues', 'POST', {
        subject, ...(sourceId ? { copy_from: { type, id: sourceId } } : {}),
      })
      router.push(`/admin/newsletter/issues/${id}`)
    } catch (err) {
      setError(errorText(err))
      setCreating(false)
    }
  }

  const columns: Column<IssueRow>[] = [
    { key: 'subject', label: 'Subject', render: (r) => <span className="font-medium text-gray-900">{r.subject || 'No subject'}</span> },
    { key: 'status', label: 'Status', render: (r) => <StatusBadge status={r.status} /> },
    {
      key: 'when', label: 'Sent or scheduled',
      render: (r) => <span className="text-sm text-gray-600">{formatDate(r.status === 'scheduled' ? r.scheduled_for : r.sent_at)}</span>,
    },
    {
      key: 'confirmed_count', label: 'Recipients',
      render: (r) => <span className="text-sm text-gray-600">{r.status === 'draft' ? '—' : r.confirmed_count ?? '—'}</span>,
    },
    { key: 'updated_at', label: 'Last change', render: (r) => <span className="text-sm text-gray-600">{formatDate(r.updated_at)}</span> },
  ]

  return (
    <>
      <PageHeader
        title="Newsletter issues"
        description="Write, test and send newsletters."
        breadcrumbs={[{ label: 'Admin', href: '/admin' }, { label: 'Newsletter' }]}
      />
      <NewsletterTabs />
      <div className="p-8">
        <form onSubmit={create} className="mb-6 flex flex-wrap items-end gap-3">
          <label className="block w-full max-w-md">
            <span className="block text-xs font-medium text-gray-600 mb-1">Subject of the new issue</span>
            <input value={subject} onChange={(e) => setSubject(e.target.value)} maxLength={200} required className={inputClass} />
          </label>
          <label className="block w-full max-w-xs">
            <span className="block text-xs font-medium text-gray-600 mb-1">Start from</span>
            <select value={startFrom} onChange={(e) => setStartFrom(e.target.value)} className={`${inputClass} bg-white`}>
              <option value="">Blank issue</option>
              {templates.length > 0 && (
                <optgroup label="Templates">
                  {templates.map((t) => <option key={t.id} value={`template:${t.id}`}>{t.name}</option>)}
                </optgroup>
              )}
              {issues.length > 0 && (
                <optgroup label="Earlier issues">
                  {issues.map((i) => <option key={i.id} value={`issue:${i.id}`}>{i.subject || 'No subject'}</option>)}
                </optgroup>
              )}
            </select>
          </label>
          <button type="submit" disabled={creating || !subject.trim()} className={primaryButton}>
            {creating ? 'Creating…' : 'Start new issue'}
          </button>
        </form>
        {error && <p role="alert" className="mb-4 text-sm text-red-700">{error}</p>}
        <DataTable
          data={issues} columns={columns} keyField="id" loading={loading}
          emptyMessage="No issues yet. Enter a subject above to start one."
          onRowClick={(r) => router.push(`/admin/newsletter/issues/${r.id}`)}
        />
      </div>
    </>
  )
}
