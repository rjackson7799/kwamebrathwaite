'use client'

import { useCallback, useEffect, useState } from 'react'
import { useParams } from 'next/navigation'
import { PageHeader } from '@/components/admin/PageHeader'
import { StatusBadge } from '@/components/admin/StatusBadge'
import { NewsletterTabs } from '@/components/admin/newsletter/NewsletterTabs'
import { IssueEditor } from '@/components/admin/newsletter/IssueEditor'
import { IssueProgress } from '@/components/admin/newsletter/IssueProgress'
import { api, errorText, secondaryButton } from '@/components/admin/newsletter/api'
import type { IssueDetail } from '@/lib/newsletter/types'

export default function NewsletterIssuePage() {
  const { id } = useParams<{ id: string }>()
  const [detail, setDetail] = useState<IssueDetail | null>(null)
  const [error, setError] = useState<string | null>(null)

  const reload = useCallback(async () => {
    try {
      setDetail(await api<IssueDetail>(`newsletter/issues/${id}`))
      setError(null)
    } catch (e) {
      setError(errorText(e))
    }
  }, [id])

  useEffect(() => { reload() }, [reload])

  return (
    <>
      <PageHeader
        title={detail?.issue.subject || 'Newsletter issue'}
        breadcrumbs={[
          { label: 'Admin', href: '/admin' },
          { label: 'Newsletter issues', href: '/admin/newsletter/issues' },
          { label: 'Issue' },
        ]}
        actions={detail ? (
          <>
            {/* A new tab, so unsaved edits here are not lost. */}
            <a href={`/admin/newsletter/issues/${id}/instagram`} target="_blank" rel="noopener" className={secondaryButton}>
              Make Instagram post
            </a>
            <StatusBadge status={detail.issue.status} size="md" />
          </>
        ) : undefined}
      />
      <NewsletterTabs />
      <div className="p-8">
        {error && <p role="alert" className="mb-4 text-sm text-red-700">{error}</p>}
        {!detail && !error && <p className="text-sm text-gray-600">Loading…</p>}
        {detail && (detail.issue.status === 'draft'
          ? <IssueEditor detail={detail} onReload={reload} />
          : <IssueProgress detail={detail} onReload={reload} />)}
      </div>
    </>
  )
}
