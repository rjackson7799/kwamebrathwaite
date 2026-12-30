'use client'

import { useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { ConfirmDialog } from '@/components/admin/ConfirmDialog'
import { joinBlocks, splitBlocks } from '@/lib/newsletter/blocks'
import { FONTS } from '@/lib/newsletter/fonts'
import type { IssueDetail, NewsletterAudience, NewsletterList } from '@/lib/newsletter/types'
import { BlockEditor, Field, Select } from './BlockEditor'
import { api, cardClass, errorText, inputClass, plural, primaryButton, secondaryButton } from './api'

interface Props {
  detail: IssueDetail
  onReload: () => Promise<void>
}

export function IssueEditor({ detail, onReload }: Props) {
  const router = useRouter()
  const { issue } = detail
  const [content, setContent] = useState({
    subject: issue.subject, preview_text: issue.preview_text, blocks: issue.blocks,
  })
  const [dirty, setDirty] = useState(false)
  const [busy, setBusy] = useState<string | null>(null)
  const [message, setMessage] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null)
  const [preview, setPreview] = useState<{ html: string; bytes: number; skipped: number } | null>(null)
  const [previewWidth, setPreviewWidth] = useState<'phone' | 'desktop'>('phone')
  const [testTo, setTestTo] = useState('')
  const [confirmSend, setConfirmSend] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [templateName, setTemplateName] = useState('')
  const [scheduleAt, setScheduleAt] = useState('')
  const [lists, setLists] = useState<NewsletterList[]>([])
  const latest = useRef(content)
  latest.current = content
  const revision = useRef(issue.revision)
  revision.current = issue.revision

  useEffect(() => {
    api<NewsletterList[]>('newsletter/lists').then(setLists).catch(() => undefined)
  }, [])

  useEffect(() => {
    if (!dirty) return
    const warn = (e: BeforeUnloadEvent) => e.preventDefault()
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty])

  const edit = (patch: Partial<typeof content>) => {
    setContent((c) => ({ ...c, ...patch }))
    setDirty(true)
  }

  const { fonts, content: visible } = splitBlocks(content.blocks)
  const setFonts = (patch: Partial<typeof fonts>) => edit({ blocks: joinBlocks({ ...fonts, ...patch }, visible) })

  async function run(name: string, action: () => Promise<string | void>) {
    setBusy(name)
    setMessage(null)
    try {
      const text = await action()
      if (text) setMessage({ kind: 'ok', text })
    } catch (e) {
      setMessage({ kind: 'error', text: errorText(e) })
    } finally {
      setBusy(null)
    }
  }

  async function save() {
    if (!dirty) return
    await api(`newsletter/issues/${issue.id}`, 'PATCH', { revision: revision.current, ...content })
    // Keep the Save button on if something was typed while saving.
    if (latest.current === content) setDirty(false)
    await onReload()
  }

  const saveAudience = (audience: NewsletterAudience) => run('audience', async () => {
    // Saved apart from the content, so changing it does not need a new test.
    await api(`newsletter/issues/${issue.id}`, 'PATCH', { revision: revision.current, audience })
    await onReload()
  })

  const tested = !dirty && issue.tested_revision === issue.revision
  const total = detail.audience.total
  const notReady = [
    ...detail.blockers,
    ...(dirty ? ['Save your changes.'] : detail.problems),
    ...(tested ? [] : ['Send a test of the current version.']),
    ...(total === 0 ? ['Choose an audience with at least one person.'] : []),
  ]
  const when = scheduleAt ? new Date(scheduleAt) : null
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone
  const whenText = when?.toLocaleString('en-US', { dateStyle: 'full', timeStyle: 'short' })

  const send = () => run('send', async () => {
    try {
      await api(`newsletter/issues/${issue.id}/send`, 'POST', {
        revision: issue.revision, count: total, audience: issue.audience,
        ...(when ? { scheduled_for: when.toISOString() } : {}),
      })
    } finally {
      setConfirmSend(false)
      await onReload()
    }
  })

  return (
    <div className="grid gap-8 xl:grid-cols-[minmax(0,1fr)_380px]">
      <div className="space-y-6">
        <div className={`${cardClass} space-y-4`}>
          <Field label="Subject" value={content.subject} onChange={(subject) => edit({ subject })} />
          <Field
            label="Preview text (shown after the subject in most inboxes)" value={content.preview_text}
            onChange={(preview_text) => edit({ preview_text })}
          />
        </div>
        <div className={`${cardClass} space-y-4`}>
          <h2 className="text-sm font-medium text-gray-900">Fonts</h2>
          <div className="grid gap-4 sm:grid-cols-2">
            <Select label="Heading font" value={fonts.headingFont} options={FONTS} onChange={(headingFont) => setFonts({ headingFont })} />
            <Select label="Text font" value={fonts.textFont} options={FONTS} onChange={(textFont) => setFonts({ textFont })} />
          </div>
          <button type="button" className={secondaryButton} disabled={fonts.textFont === fonts.headingFont}
            onClick={() => setFonts({ textFont: fonts.headingFont })}>
            {fonts.textFont === fonts.headingFont ? 'Fonts match' : 'Match text to heading font'}
          </button>
          <p className="text-xs text-gray-600">
            Apple Mail and the &ldquo;view in browser&rdquo; page show these fonts. Gmail, Yahoo and Outlook show a similar standard font.
          </p>
        </div>
        <BlockEditor blocks={visible} onChange={(blocks) => edit({ blocks: joinBlocks(fonts, blocks) })} />
      </div>

      <aside className="space-y-6">
        <div className={`${cardClass} space-y-3 xl:sticky xl:top-4 z-10`}>
          <div className="flex flex-wrap gap-2">
            <button type="button" className={primaryButton} disabled={!dirty || !!busy}
              onClick={() => run('save', async () => { await save(); return 'Saved.' })}>
              {busy === 'save' ? 'Saving…' : dirty ? 'Save' : 'Saved'}
            </button>
            <button type="button" className={secondaryButton} disabled={!!busy}
              onClick={() => run('preview', async () => {
                await save()
                setPreview(await api(`newsletter/issues/${issue.id}/preview`))
              })}>
              {busy === 'preview' ? 'Loading…' : 'Save and preview'}
            </button>
          </div>
          {message && (
            <p role={message.kind === 'error' ? 'alert' : 'status'}
              className={`text-sm ${message.kind === 'error' ? 'text-red-700' : 'text-green-700'}`}>
              {message.text}
            </p>
          )}
        </div>

        <form className={`${cardClass} space-y-3`} onSubmit={(e) => {
          e.preventDefault()
          run('test', async () => {
            await save()
            await api(`newsletter/issues/${issue.id}/test`, 'POST', { to: testTo })
            await onReload()
            return `Test sent to ${testTo}.`
          })
        }}>
          <h2 className="text-sm font-medium text-gray-900">1. Send a test</h2>
          <p className="text-sm text-gray-600">
            {tested ? 'This version has been tested.' : 'Required before sending. Any later edit needs a new test.'}
          </p>
          <input type="email" required aria-label="Send the test to" placeholder="you@example.com" value={testTo}
            onChange={(e) => setTestTo(e.target.value)} className={inputClass} />
          <button type="submit" className={secondaryButton} disabled={!!busy}>
            {busy === 'test' ? 'Sending…' : 'Send test'}
          </button>
        </form>

        <fieldset className={`${cardClass} space-y-3`} disabled={!!busy}>
          <legend className="sr-only">Audience</legend>
          <h2 className="text-sm font-medium text-gray-900">2. Choose who gets it</h2>
          <Check
            label={`Site subscribers (${detail.audience.subscribers})`} checked={issue.audience.subscribers}
            onChange={(subscribers) => saveAudience({ ...issue.audience, subscribers })}
          />
          {lists.map((list) => (
            <Check
              key={list.id} label={`${list.name} (${list.contact_count ?? 0})`}
              checked={issue.audience.list_ids.includes(list.id)}
              onChange={(on) => saveAudience({
                ...issue.audience,
                list_ids: on ? [...issue.audience.list_ids, list.id] : issue.audience.list_ids.filter((x) => x !== list.id),
              })}
            />
          ))}
          <p className="text-sm text-gray-900 font-medium">{plural(total, 'person', 'people')} will get this issue.</p>
          <p className="text-xs text-gray-600">Duplicates and anyone on the do-not-email list are left out.</p>
          {detail.audience.unverified_subscribers > 0 && (
            <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded p-2">
              {plural(detail.audience.unverified_subscribers, 'older signup')} left out. They were added
              before signups had to be confirmed by email, so we cannot tell which are real.
            </p>
          )}
        </fieldset>

        <div className={`${cardClass} space-y-3`}>
          <h2 className="text-sm font-medium text-gray-900">3. Send</h2>
          <label className="block">
            <span className="block text-xs font-medium text-gray-600 mb-1">
              Send later (optional, {zone.replace(/_/g, ' ')} time)
            </span>
            <input type="datetime-local" value={scheduleAt} onChange={(e) => setScheduleAt(e.target.value)} className={inputClass} />
          </label>
          {notReady.length > 0 && (
            <ul className="text-sm text-gray-700 list-disc pl-5 space-y-1">
              {notReady.map((item) => <li key={item}>{item}</li>)}
            </ul>
          )}
          <button type="button" className={primaryButton} disabled={notReady.length > 0 || !!busy} onClick={() => setConfirmSend(true)}>
            {when ? 'Review and schedule' : 'Review and send'}
          </button>
        </div>

        <form className={`${cardClass} space-y-3`} onSubmit={(e) => {
          e.preventDefault()
          run('template', async () => {
            await save()
            await api('newsletter/templates', 'POST', { name: templateName, issue_id: issue.id })
            setTemplateName('')
            return 'Saved as a template.'
          })
        }}>
          <h2 className="text-sm font-medium text-gray-900">Save as template</h2>
          <p className="text-sm text-gray-600">Keeps this layout and text to start later issues from.</p>
          <input required aria-label="Template name" placeholder="Template name" maxLength={200} value={templateName}
            onChange={(e) => setTemplateName(e.target.value)} className={inputClass} />
          <button type="submit" className={secondaryButton} disabled={!!busy}>
            {busy === 'template' ? 'Saving…' : 'Save as template'}
          </button>
        </form>

        <button type="button" className="text-sm text-red-700 hover:underline" onClick={() => setConfirmDelete(true)}>
          Delete this draft
        </button>
      </aside>

      {preview && (
        <div className="fixed inset-0 z-50 bg-black/60 flex flex-col" role="dialog" aria-modal="true" aria-label="Email preview">
          <div className="bg-white px-6 py-3 flex flex-wrap items-center gap-3">
            <button type="button" className={previewWidth === 'phone' ? primaryButton : secondaryButton} onClick={() => setPreviewWidth('phone')}>Phone</button>
            <button type="button" className={previewWidth === 'desktop' ? primaryButton : secondaryButton} onClick={() => setPreviewWidth('desktop')}>Desktop</button>
            <span className="text-sm text-gray-600">
              {Math.round(preview.bytes / 1024)} KB
              {preview.bytes > 100 * 1024 ? '. Gmail may cut this off. Shorten the text or split the issue.' : ''}
              {preview.skipped > 0 ? ` ${plural(preview.skipped, 'unfinished block')} not shown.` : ''}
            </span>
            <button type="button" autoFocus className={`${secondaryButton} ml-auto`} onClick={() => setPreview(null)}>Close</button>
          </div>
          <div className="flex-1 overflow-auto p-6 flex justify-center">
            {/* No scripts can run in here. */}
            <iframe title="Email preview" sandbox="" srcDoc={preview.html} className="bg-white h-full"
              style={{ width: previewWidth === 'phone' ? 375 : 760 }} />
          </div>
        </div>
      )}

      <ConfirmDialog
        open={confirmSend} onClose={() => setConfirmSend(false)} onConfirm={send} loading={busy === 'send'}
        title={when ? `Schedule for ${plural(total, 'person', 'people')}?` : `Send to ${plural(total, 'person', 'people')} now?`}
        description={when
          ? `"${issue.subject}" will go out on ${whenText} (${zone.replace(/_/g, ' ')} time). You can cancel until then.`
          : `"${issue.subject}" starts sending right away. Emails cannot be taken back once sent.`}
        confirmLabel={when ? 'Schedule' : `Send to ${total}`}
      />
      <ConfirmDialog
        open={confirmDelete} onClose={() => setConfirmDelete(false)} variant="danger" loading={busy === 'delete'}
        title="Delete this draft?" description="This cannot be undone." confirmLabel="Delete"
        onConfirm={() => run('delete', async () => {
          setConfirmDelete(false)
          await api(`newsletter/issues/${issue.id}`, 'DELETE')
          setDirty(false)
          router.push('/admin/newsletter/issues')
        })}
      />
    </div>
  )
}

function Check({ label, checked, onChange }: { label: string; checked: boolean; onChange: (on: boolean) => void }) {
  return (
    <label className="flex items-start gap-2 text-sm text-gray-800">
      <input type="checkbox" className="mt-1" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      {label}
    </label>
  )
}
