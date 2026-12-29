'use client'

import { useEffect, useState } from 'react'
import { RichTextEditor } from '@/components/admin/RichTextEditor'
import { ImageUploader } from '@/components/admin/ImageUploader'
import type { ExhibitionItem, NewsletterBlock, NewsletterPhoto } from '@/lib/newsletter/blocks'
import { api, cardClass, errorText, inputClass, secondaryButton } from './api'

const LABELS: Record<NewsletterBlock['type'], string> = {
  heading: 'Heading', text: 'Text', photos: 'Photos', button: 'Button', exhibitions: 'Exhibitions', divider: 'Divider',
}

function createBlock(type: NewsletterBlock['type']): NewsletterBlock {
  const id = crypto.randomUUID()
  switch (type) {
    case 'heading': return { id, type, text: '' }
    case 'text': return { id, type, html: '' }
    case 'photos': return { id, type, photos: [] }
    case 'button': return { id, type, label: '', url: '' }
    case 'exhibitions': return { id, type, title: '', items: [] }
    case 'divider': return { id, type }
  }
}

interface BlockEditorProps {
  blocks: NewsletterBlock[]
  onChange: (blocks: NewsletterBlock[]) => void
}

export function BlockEditor({ blocks, onChange }: BlockEditorProps) {
  const update = (index: number, block: NewsletterBlock) => onChange(blocks.map((b, i) => (i === index ? block : b)))
  const move = (index: number, by: number) => onChange(moveItem(blocks, index, by))

  return (
    <div className="space-y-4">
      {blocks.map((block, index) => (
        <section key={block.id} aria-label={`${LABELS[block.type]}, block ${index + 1}`} className={cardClass}>
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-sm font-medium text-gray-900">{index + 1}. {LABELS[block.type]}</h3>
            <RowActions
              name={`block ${index + 1}`}
              isFirst={index === 0}
              isLast={index === blocks.length - 1}
              onMove={(by) => move(index, by)}
              onRemove={() => onChange(blocks.filter((_, i) => i !== index))}
            />
          </div>
          <BlockFields block={block} onChange={(b) => update(index, b)} />
        </section>
      ))}

      <div className="border-2 border-dashed border-gray-300 rounded-lg p-4 flex flex-wrap items-center gap-2">
        <span className="text-sm text-gray-600 mr-2">Add a block:</span>
        {(Object.keys(LABELS) as NewsletterBlock['type'][]).map((type) => (
          <button
            key={type}
            type="button"
            onClick={() => onChange([...blocks, createBlock(type)])}
            className="px-3 py-1.5 border border-gray-300 rounded-md text-sm bg-white hover:bg-gray-50"
          >
            {LABELS[type]}
          </button>
        ))}
      </div>
    </div>
  )
}

function BlockFields({ block, onChange }: { block: NewsletterBlock; onChange: (b: NewsletterBlock) => void }) {
  switch (block.type) {
    case 'heading':
      return (
        <input
          aria-label="Heading text" value={block.text} maxLength={200} className={inputClass}
          onChange={(e) => onChange({ ...block, text: e.target.value })}
        />
      )
    case 'text':
      return (
        <RichTextEditor
          allowLinks value={block.html}
          // The editor also reports its own loading, which is not an edit.
          onChange={(html) => { if (html !== block.html) onChange({ ...block, html }) }}
        />
      )
    case 'photos':
      return <PhotoFields photos={block.photos} onChange={(photos) => onChange({ ...block, photos })} />
    case 'button':
      return (
        <div className="grid gap-4 md:grid-cols-2">
          <Field label="Button text" value={block.label} onChange={(label) => onChange({ ...block, label })} />
          <Field label="Link" type="url" placeholder="https://" value={block.url} onChange={(url) => onChange({ ...block, url })} />
        </div>
      )
    case 'exhibitions':
      return (
        <ExhibitionFields
          title={block.title} items={block.items}
          onChange={(title, items) => onChange({ ...block, title, items })}
        />
      )
    case 'divider':
      return <hr className="border-gray-300" />
  }
}

function PhotoFields({ photos, onChange }: { photos: NewsletterPhoto[]; onChange: (p: NewsletterPhoto[]) => void }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // Archive originals are too heavy for email, so every pick becomes a smaller copy.
  async function prepare(url: string | null, index?: number) {
    setError(null)
    if (!url) return
    setBusy(true)
    try {
      const small = await api<{ url: string }>('newsletter/images', 'POST', { url })
      onChange(index === undefined
        ? [...photos, { url: small.url, alt: '', caption: '', link: '' }]
        : photos.map((p, i) => (i === index ? { ...p, url: small.url } : p)))
    } catch (e) {
      setError(errorText(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div>
      <div className="grid gap-4 md:grid-cols-3">
        {photos.map((photo, i) => {
          const set = (patch: Partial<NewsletterPhoto>) => onChange(photos.map((p, j) => (j === i ? { ...p, ...patch } : p)))
          return (
            <div key={photo.url} className="space-y-3">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={photo.url} alt="" className="w-full h-auto border border-gray-200 rounded" />
              <Field label="Description (required)" value={photo.alt} onChange={(alt) => set({ alt })} />
              <Field label="Caption" value={photo.caption} onChange={(caption) => set({ caption })} />
              <Field label="Link" type="url" placeholder="https://" value={photo.link} onChange={(link) => set({ link })} />
              <RowActions
                name={`photo ${i + 1}`} isFirst={i === 0} isLast={i === photos.length - 1}
                onMove={(by) => onChange(moveItem(photos, i, by))}
                onRemove={() => onChange(photos.filter((_, j) => j !== i))}
              />
            </div>
          )
        })}
        {photos.length < 3 && !busy && (
          <ImageUploader bucket="newsletter" value={null} aspectRatio="4/3" maxSizeMB={50} onChange={(url) => prepare(url)} />
        )}
      </div>
      {busy && <p role="status" className="mt-3 text-sm text-gray-600">Preparing the photo for email…</p>}
      {error && <p role="alert" className="mt-3 text-sm text-red-700">{error}</p>}
    </div>
  )
}

interface ExhibitionRow {
  id: string
  slug: string
  title: string
  venue: string | null
  city: string | null
  start_date: string | null
  end_date: string | null
}

function formatDates(start: string | null, end: string | null): string {
  // Dates have no time; read them as UTC so they do not shift a day.
  const format = (d: string) => new Date(`${d.slice(0, 10)}T00:00:00Z`).toLocaleDateString('en-US', {
    month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC',
  })
  if (start && end) return start === end ? format(start) : `${format(start)} to ${format(end)}`
  if (start) return `From ${format(start)}`
  return end ? `Until ${format(end)}` : ''
}

function ExhibitionFields({ title, items, onChange }: {
  title: string
  items: ExhibitionItem[]
  onChange: (title: string, items: ExhibitionItem[]) => void
}) {
  const [picking, setPicking] = useState(false)
  const [rows, setRows] = useState<ExhibitionRow[]>([])
  const [query, setQuery] = useState('')
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!picking) return
    let current = true
    const timer = setTimeout(async () => {
      try {
        const params = new URLSearchParams({ limit: '20', status: 'published', sort: 'start_date', order: 'desc' })
        if (query) params.set('q', query)
        const data = await api<ExhibitionRow[]>(`exhibitions?${params}`)
        if (current) { setRows(data); setError(null) }
      } catch (e) {
        if (current) setError(errorText(e))
      }
    }, 250)
    return () => { current = false; clearTimeout(timer) }
  }, [picking, query])

  const add = (item: ExhibitionItem) => onChange(title, [...items, item])

  return (
    <div className="space-y-4">
      <Field label="Section title" value={title} placeholder="On view now" onChange={(t) => onChange(t, items)} />
      {items.map((item, i) => {
        const set = (patch: Partial<ExhibitionItem>) => onChange(title, items.map((x, j) => (j === i ? { ...x, ...patch } : x)))
        return (
          <div key={i} className="border border-gray-200 rounded-md p-4">
            <div className="grid gap-3 md:grid-cols-2">
              <Field label="Title" value={item.title} onChange={(v) => set({ title: v })} />
              <Field label="Dates" value={item.dates} onChange={(dates) => set({ dates })} />
              <Field label="Venue" value={item.venue} onChange={(venue) => set({ venue })} />
              <Field label="City" value={item.city} onChange={(city) => set({ city })} />
              <Field label="Note, such as co-curators" value={item.note} onChange={(note) => set({ note })} />
              <Field label="Link" type="url" placeholder="https://" value={item.link} onChange={(link) => set({ link })} />
            </div>
            <div className="mt-3">
              <RowActions
                name={`exhibition ${i + 1}`} isFirst={i === 0} isLast={i === items.length - 1}
                onMove={(by) => onChange(title, moveItem(items, i, by))}
                onRemove={() => onChange(title, items.filter((_, j) => j !== i))}
              />
            </div>
          </div>
        )
      })}
      <div className="flex flex-wrap gap-2">
        <button type="button" className={secondaryButton} onClick={() => setPicking(!picking)}>
          {picking ? 'Close site exhibitions' : 'Add from site exhibitions'}
        </button>
        <button
          type="button" className={secondaryButton}
          onClick={() => add({ title: '', venue: '', city: '', dates: '', note: '', link: '' })}
        >
          Add by hand
        </button>
      </div>
      {picking && (
        <div className="border border-gray-200 rounded-md p-4">
          <input
            aria-label="Search exhibitions" placeholder="Search by title or venue" value={query}
            onChange={(e) => setQuery(e.target.value)} className={inputClass}
          />
          {error && <p role="alert" className="mt-2 text-sm text-red-700">{error}</p>}
          <ul className="mt-2 max-h-72 overflow-y-auto divide-y divide-gray-100">
            {rows.map((row) => (
              <li key={row.id} className="flex items-center justify-between gap-4 py-2">
                <div className="text-sm">
                  <p className="font-medium text-gray-900">{row.title}</p>
                  <p className="text-gray-500">
                    {[row.venue, row.city, formatDates(row.start_date, row.end_date)].filter(Boolean).join(', ')}
                  </p>
                </div>
                <button
                  type="button" aria-label={`Add ${row.title}`} className="px-3 py-1 border border-gray-300 rounded text-sm hover:bg-gray-50"
                  onClick={() => add({
                    title: row.title, venue: row.venue ?? '', city: row.city ?? '',
                    dates: formatDates(row.start_date, row.end_date), note: '',
                    link: `${process.env.NEXT_PUBLIC_SITE_URL || 'https://kwamebrathwaite.com'}/exhibitions/${row.slug}`,
                  })}
                >
                  Add
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  )
}

export function Field({ label, value, onChange, type = 'text', placeholder }: {
  label: string
  value: string
  onChange: (value: string) => void
  type?: string
  placeholder?: string
}) {
  return (
    <label className="block">
      <span className="block text-xs font-medium text-gray-600 mb-1">{label}</span>
      <input type={type} value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} className={inputClass} />
    </label>
  )
}

function RowActions({ name, isFirst, isLast, onMove, onRemove }: {
  name: string
  isFirst: boolean
  isLast: boolean
  onMove: (by: number) => void
  onRemove: () => void
}) {
  const button = 'px-2 py-1 text-sm text-gray-600 rounded hover:bg-gray-100 disabled:opacity-30'
  return (
    <div className="flex gap-1">
      <button type="button" className={button} disabled={isFirst} onClick={() => onMove(-1)} aria-label={`Move ${name} up`}>Up</button>
      <button type="button" className={button} disabled={isLast} onClick={() => onMove(1)} aria-label={`Move ${name} down`}>Down</button>
      <button type="button" className={`${button} text-red-700`} onClick={onRemove} aria-label={`Remove ${name}`}>Remove</button>
    </div>
  )
}

function moveItem<T>(items: T[], index: number, by: number): T[] {
  const next = [...items]
  const [item] = next.splice(index, 1)
  next.splice(index + by, 0, item)
  return next
}
