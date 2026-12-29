'use client'

import { useCallback, useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { ConfirmDialog } from '@/components/admin/ConfirmDialog'
import { PageHeader } from '@/components/admin/PageHeader'
import { NewsletterTabs } from '@/components/admin/newsletter/NewsletterTabs'
import { api, errorText, secondaryButton } from '@/components/admin/newsletter/api'
import type { NewsletterTemplate } from '@/lib/newsletter/types'

export default function NewsletterTemplatesPage() {
  const router = useRouter()
  const [templates, setTemplates] = useState<NewsletterTemplate[] | null>(null)
  const [removing, setRemoving] = useState<NewsletterTemplate | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    try {
      setTemplates(await api<NewsletterTemplate[]>('newsletter/templates'))
    } catch (e) {
      setError(errorText(e))
    }
  }, [])
  useEffect(() => { load() }, [load])

  async function act(action: () => Promise<void>) {
    setBusy(true)
    setError(null)
    try {
      await action()
    } catch (e) {
      setError(errorText(e))
    } finally {
      setBusy(false)
      setRemoving(null)
    }
  }

  const start = (t: NewsletterTemplate) => act(async () => {
    const { id } = await api<{ id: string }>('newsletter/issues', 'POST', {
      subject: t.subject || t.name, copy_from: { type: 'template', id: t.id },
    })
    router.push(`/admin/newsletter/issues/${id}`)
  })

  return (
    <>
      <PageHeader
        title="Templates"
        description="Saved layouts and text to start a new issue from."
        breadcrumbs={[{ label: 'Admin', href: '/admin' }, { label: 'Newsletter' }]}
      />
      <NewsletterTabs />
      <div className="p-8 max-w-3xl">
        {error && <p role="alert" className="mb-4 text-sm text-red-700">{error}</p>}
        {templates?.length === 0 && (
          <p className="text-sm text-gray-600">No templates yet. Open an issue and choose “Save as template”.</p>
        )}
        {!templates && !error && <p className="text-sm text-gray-600">Loading…</p>}
        {!!templates?.length && (
          <ul className="bg-white border border-gray-200 rounded-lg divide-y divide-gray-200">
            {templates.map((t) => (
              <li key={t.id} className="p-4 flex flex-wrap items-center gap-3">
                <div className="flex-1 min-w-[200px]">
                  <p className="text-sm font-medium text-gray-900">{t.name}</p>
                  <p className="text-sm text-gray-600">
                    Saved {new Date(t.created_at).toLocaleDateString('en-US', { dateStyle: 'medium' })}
                  </p>
                </div>
                <button type="button" className={secondaryButton} disabled={busy} onClick={() => start(t)}>Start an issue</button>
                <button
                  type="button" className="px-2 py-2 text-sm text-red-700 hover:underline" disabled={busy}
                  aria-label={`Delete ${t.name}`} onClick={() => setRemoving(t)}
                >
                  Delete
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      <ConfirmDialog
        open={!!removing} onClose={() => setRemoving(null)} variant="danger" loading={busy} confirmLabel="Delete"
        title={`Delete “${removing?.name}”?`} description="Issues already made from it are not affected."
        onConfirm={() => act(async () => {
          await api(`newsletter/templates/${removing!.id}`, 'DELETE')
          await load()
        })}
      />
    </>
  )
}
