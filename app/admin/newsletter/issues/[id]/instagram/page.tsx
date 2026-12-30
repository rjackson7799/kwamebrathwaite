'use client'

import { useEffect, useState } from 'react'
import { useParams } from 'next/navigation'
import { PageHeader } from '@/components/admin/PageHeader'
import { NewsletterTabs } from '@/components/admin/newsletter/NewsletterTabs'
import { InstagramEditor } from '@/components/admin/newsletter/InstagramEditor'
import { api, errorText } from '@/components/admin/newsletter/api'
import type { IssueDetail } from '@/lib/newsletter/types'

export default function NewsletterInstagramPage() {
  const { id } = useParams<{ id: string }>()
  const [issue, setIssue] = useState<IssueDetail['issue'] | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    api<IssueDetail>(`newsletter/issues/${id}`).then((d) => setIssue(d.issue)).catch((e) => setError(errorText(e)))
  }, [id])

  return (
    <>
      <PageHeader
        title="Instagram post"
        description={issue ? `Made from “${issue.subject || 'No subject'}”. Nothing is posted from here.` : undefined}
        breadcrumbs={[
          { label: 'Admin', href: '/admin' },
          { label: 'Newsletter issues', href: '/admin/newsletter/issues' },
          { label: 'Issue', href: `/admin/newsletter/issues/${id}` },
          { label: 'Instagram' },
        ]}
      />
      <NewsletterTabs />
      <div className="p-8">
        {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
        {!issue && !error && <p className="text-sm text-gray-600">Loading…</p>}
        {issue && <InstagramEditor issue={issue} />}
      </div>
    </>
  )
}
