'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { ConfirmDialog } from '@/components/admin/ConfirmDialog'
import { MediaBrowserModal } from '@/components/admin/MediaBrowserModal'
import {
  buildPost, frameOf, MAX_CAPTION, MAX_SLIDES, MAX_ZOOM, MIN_ZOOM, remixPost, tidyFrame, upgradePost,
  type InstagramPost, type Look, type PhotoFrame, type Slide,
} from '@/lib/newsletter/instagram'
import { FONTS } from '@/lib/newsletter/fonts'
import type { IssueDetail } from '@/lib/newsletter/types'
import { createZip } from '@/lib/utils/zip'
import { Select } from './BlockEditor'
import { api, cardClass, errorText, inputClass, plural, primaryButton, secondaryButton } from './api'
import { PhotoHandles } from './PhotoHandles'
import { drawSlide, HEIGHT, slideToJpeg, WIDTH, type Drawing, type Fit } from './instagramCanvas'

const KIND_NAMES: Record<Slide['kind'], string> = {
  cover: 'Cover', text: 'Text', photo: 'Photo', list: 'List', closing: 'Closing',
}

function save(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = name
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}

export function InstagramEditor({ issue }: { issue: IssueDetail['issue'] }) {
  const storageKey = `newsletter-instagram:${issue.id}`
  const [post, setPost] = useState<InstagramPost>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(storageKey) ?? 'null')
      if (Array.isArray(saved?.slides) && saved.slides.length > 0) return upgradePost(saved)
    } catch {
      // Unreadable or blocked storage: start from the newsletter.
    }
    return buildPost(issue.subject, issue.blocks)
  })
  const [selected, setSelected] = useState(post.slides[0].id)
  const [beforeRemix, setBeforeRemix] = useState<InstagramPost | null>(null)
  const [fits, setFits] = useState<Record<string, Fit>>({})
  /** The large slide as last drawn, and the photo's place while it is being dragged. */
  const [drawing, setDrawing] = useState<{ id: string; photo: Drawing['photo'] } | null>(null)
  const [dragged, setDragged] = useState<{ id: string; frame: PhotoFrame } | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [message, setMessage] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null)
  const [picking, setPicking] = useState(false)
  const [confirmReset, setConfirmReset] = useState(false)
  const [canShare, setCanShare] = useState(false)
  const files = useRef<{ post: InstagramPost; files: File[] } | null>(null)

  useEffect(() => {
    const sample = new File(['x'], 'x.jpg', { type: 'image/jpeg' })
    setCanShare(matchMedia('(pointer: coarse)').matches && !!navigator.canShare?.({ files: [sample] }))
  }, [])

  function change(next: InstagramPost, undo: InstagramPost | null = null) {
    setPost(next)
    setBeforeRemix(undo)
    setMessage(null)
    try {
      localStorage.setItem(storageKey, JSON.stringify(next))
    } catch {
      setMessage({ kind: 'error', text: 'Your edits cannot be saved in this browser. Download before you leave.' })
    }
  }

  const index = Math.max(0, post.slides.findIndex((s) => s.id === selected))
  const slide = post.slides[index]
  const setSlides = (slides: Slide[]) => change({ ...post, slides })
  const edit = (patch: Partial<Slide>) => setSlides(post.slides.map((s) => (s === slide ? { ...s, ...patch } : s)))
  const placed = drawing?.id === slide.id ? drawing.photo : null
  const liveFrame = dragged?.id === slide.id ? dragged.frame : slide.frame
  // Read back from the drawing, so an edit always starts from what is on screen.
  const frame: PhotoFrame = liveFrame?.free || !placed
    ? liveFrame ?? { zoom: 1, x: 0, y: 0 }
    : frameOf(placed.box, placed.area)
  const setFrame = (patch: Partial<PhotoFrame>) => edit({ frame: tidyFrame({ ...frame, ...patch }) })
  const shownSlide = useMemo(
    () => (dragged?.id === slide.id ? { ...slide, frame: dragged.frame } : slide), [slide, dragged])
  const setLook = (patch: Partial<Look>) => change({ ...post, look: { ...post.look, ...patch } })

  function move(by: number) {
    const slides = post.slides.filter((s) => s !== slide)
    slides.splice(index + by, 0, slide)
    setSlides(slides)
  }

  function add() {
    const added: Slide = { id: crypto.randomUUID(), kind: 'text', heading: '', body: '', photo: '' }
    setSlides([...post.slides.slice(0, index + 1), added, ...post.slides.slice(index + 1)])
    setSelected(added.id)
  }

  function remove() {
    const slides = post.slides.filter((s) => s !== slide)
    setSlides(slides)
    setSelected(slides[Math.min(index, slides.length - 1)].id)
  }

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

  async function makeFiles() {
    if (files.current?.post === post) return files.current.files
    const made: File[] = []
    for (const s of post.slides) {
      const name = `${String(made.length + 1).padStart(2, '0')}.jpg`
      made.push(new File([await slideToJpeg(s, post.look)], name, { type: 'image/jpeg' }))
    }
    files.current = { post, files: made }
    return made
  }

  const downloadAll = () => run('download', async () => {
    const made = await makeFiles()
    const entries = await Promise.all(made.map(async (f) => ({ name: f.name, data: new Uint8Array(await f.arrayBuffer()) })))
    entries.push({ name: 'caption.txt', data: new TextEncoder().encode(post.caption) })
    save(new Blob([createZip(entries)], { type: 'application/zip' }), `instagram-${issue.slug}.zip`)
    return `Downloaded ${plural(made.length, 'slide')} and the caption.`
  })

  const share = () => run('share', async () => {
    const made = await makeFiles()
    try {
      await navigator.share({ files: made })
    } catch (e) {
      if (e instanceof DOMException && e.name === 'AbortError') return
      // Phones only allow this right after a tap, and drawing can take too long.
      if (e instanceof DOMException && e.name === 'NotAllowedError') return 'The slides are ready. Tap the button once more.'
      throw e
    }
  })

  const pickPhoto = (url: string) => {
    setPicking(false)
    run('photo', async () => {
      // Archive originals are very large, so use a smaller copy.
      const small = await api<{ url: string }>('newsletter/images', 'POST', { url })
      change({
        ...post,
        photos: [...post.photos, { url: small.url, caption: '' }],
        slides: post.slides.map((s) => (s === slide ? { ...s, photo: small.url, frame: undefined } : s)),
      })
    })
  }

  const longSlides = post.slides.flatMap((s, i) => (fits[s.id] === 'over' ? [i + 1] : []))

  return (
    <div className="space-y-6">
      <div className={`${cardClass} space-y-4`}>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" className={primaryButton} disabled={!!busy}
            onClick={() => change(remixPost(post), post)}>
            Remix
          </button>
          {beforeRemix && (
            <button type="button" className={secondaryButton} disabled={!!busy} onClick={() => change(beforeRemix)}>
              Undo remix
            </button>
          )}
          <button type="button" className={secondaryButton} disabled={!!busy} onClick={downloadAll}>
            {busy === 'download' ? 'Preparing…' : 'Download all'}
          </button>
          {canShare && (
            <button type="button" className={secondaryButton} disabled={!!busy} onClick={share}>
              {busy === 'share' ? 'Preparing…' : 'Share from this phone'}
            </button>
          )}
          <button type="button" className="ml-auto text-sm text-gray-600 hover:underline" disabled={!!busy} onClick={() => setConfirmReset(true)}>
            Start over from the newsletter
          </button>
        </div>
        <p className="text-sm text-gray-600">
          These settings apply to every slide. Remix changes the look and the cover photo, and keeps your words and sizes. Edits are saved in this browser only.
        </p>
        <div className="grid gap-x-6 gap-y-3 sm:grid-cols-3">
          <Select label="Color" value={post.look.theme} onChange={(theme) => setLook({ theme })}
            options={{ black: 'Black', white: 'White', sand: 'Sand', gold: 'Gold' }} />
          <Select label="Photo placement" value={post.look.photoAt} onChange={(photoAt) => setLook({ photoAt })}
            options={{ top: 'Above the words', bottom: 'Below the words' }} />
          <Select label="Text position" value={post.look.align} onChange={(align) => setLook({ align })}
            options={{ left: 'Left', center: 'Center' }} />
        </div>
        <div className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
          <Select label="Heading font" value={post.look.headingFont} onChange={(headingFont) => setLook({ headingFont })} options={FONTS} />
          <Select label="Text font" value={post.look.textFont} onChange={(textFont) => setLook({ textFont })} options={FONTS} />
          <Slider label="Heading size" value={post.look.headingSize} min={0.6} max={1.6} onChange={(headingSize) => setLook({ headingSize })} />
          <Slider label="Text size" value={post.look.textSize} min={0.6} max={1.6} onChange={(textSize) => setLook({ textSize })} />
        </div>
        <button type="button" className={secondaryButton} disabled={post.look.textFont === post.look.headingFont}
          onClick={() => setLook({ textFont: post.look.headingFont })}>
          {post.look.textFont === post.look.headingFont ? 'Fonts match' : 'Match text to heading font'}
        </button>
        {longSlides.length > 0 && (
          <p role="status" className="text-sm text-amber-800">
            Too much text to fit on slide {longSlides.join(', ')}. Shorten it before you post.
          </p>
        )}
        {message && (
          <p role={message.kind === 'error' ? 'alert' : 'status'}
            className={`text-sm ${message.kind === 'error' ? 'text-red-700' : 'text-green-700'}`}>
            {message.text}
          </p>
        )}
      </div>

      <div className="flex gap-3 overflow-x-auto pb-3" role="group" aria-label="Slides">
        {post.slides.map((s, i) => (
          <button
            key={s.id} type="button" aria-pressed={s === slide} onClick={() => setSelected(s.id)}
            aria-label={`Slide ${i + 1}, ${KIND_NAMES[s.kind]}`}
            className={`w-28 shrink-0 rounded border-2 p-0.5 ${s === slide ? 'border-black' : 'border-transparent hover:border-gray-300'}`}
          >
            <SlideCanvas slide={s} look={post.look} label=""
              onDraw={({ fit }) => setFits((all) => (all[s.id] === fit ? all : { ...all, [s.id]: fit }))} />
            <span className="block mt-1 text-xs text-gray-600">{i + 1}. {KIND_NAMES[s.kind]}</span>
          </button>
        ))}
      </div>

      <div className="grid gap-8 lg:grid-cols-[minmax(0,420px)_minmax(0,1fr)]">
        <div className="self-start border border-gray-200 lg:sticky lg:top-4">
          <div className="relative">
            <SlideCanvas slide={shownSlide} look={post.look} label={`Slide ${index + 1}: ${slide.heading || slide.body || 'photo'}`}
              onDraw={({ photo }) => setDrawing({ id: slide.id, photo })} />
            {slide.photo && placed && (
              <PhotoHandles
                key={slide.id} box={placed.box} area={placed.area} frame={frame}
                onDrag={(next) => setDragged({ id: slide.id, frame: next })}
                onDrop={(next) => { setDragged(null); if (next) edit({ frame: next }) }}
              />
            )}
          </div>
          {slide.photo && (
            <p className="border-t border-gray-200 p-2 text-xs text-gray-600">Drag the photo to move it. Drag a corner to resize it.</p>
          )}
        </div>

        <div className="space-y-6">
          <section aria-label={`Edit slide ${index + 1}`} className={`${cardClass} space-y-4`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-medium text-gray-900">Slide {index + 1} of {post.slides.length}</h2>
              <div className="flex flex-wrap gap-1">
                <SmallButton disabled={index === 0} onClick={() => move(-1)}>Move earlier</SmallButton>
                <SmallButton disabled={index === post.slides.length - 1} onClick={() => move(1)}>Move later</SmallButton>
                <SmallButton disabled={post.slides.length >= MAX_SLIDES} onClick={add}>Add slide after</SmallButton>
                <SmallButton disabled={post.slides.length === 1} onClick={remove}>Remove</SmallButton>
              </div>
            </div>
            <label className="block">
              <span className="block text-xs font-medium text-gray-600 mb-1">Heading</span>
              <textarea rows={2} className={inputClass} value={slide.heading} onChange={(e) => edit({ heading: e.target.value })} />
            </label>
            <label className="block">
              <span className="block text-xs font-medium text-gray-600 mb-1">
                {slide.kind === 'list' ? 'Text (leave a blank line between entries)' : 'Text'}
              </span>
              <textarea rows={slide.kind === 'list' ? 10 : 5} className={inputClass} value={slide.body} onChange={(e) => edit({ body: e.target.value })} />
            </label>
            <Slider label="Lettering size on this slide" value={slide.size ?? 1} min={0.6} max={1.6} onChange={(size) => edit({ size })} />
            {fits[slide.id] === 'smaller' && (
              <p className="text-xs text-gray-600">
                This slide is full, so its lettering was made smaller to fit. Shorten the text to make it bigger.
              </p>
            )}
            <div role="group" aria-label="Photo">
              <span className="block text-xs font-medium text-gray-600 mb-1">Photo</span>
              <div className="flex flex-wrap items-center gap-2">
                <button type="button" aria-pressed={!slide.photo} onClick={() => edit({ photo: '', frame: undefined })}
                  className={`h-16 w-16 border-2 text-xs text-gray-600 ${slide.photo ? 'border-gray-200' : 'border-black'}`}>
                  None
                </button>
                {post.photos.map((photo, i) => (
                  <button key={photo.url} type="button" aria-label={`Use photo ${i + 1}`} aria-pressed={slide.photo === photo.url}
                    onClick={() => edit({ photo: photo.url, frame: undefined })}
                    className={`h-16 w-16 border-2 ${slide.photo === photo.url ? 'border-black' : 'border-gray-200'}`}>
                    {/* Same request mode as the slides, so the cached copy can be drawn. */}
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={photo.url} alt="" crossOrigin="anonymous" className="h-full w-full object-contain" />
                  </button>
                ))}
                <button type="button" className={secondaryButton} disabled={!!busy} onClick={() => setPicking(true)}>
                  {busy === 'photo' ? 'Adding…' : 'Choose from media'}
                </button>
              </div>
            </div>
            {slide.photo && (
              <div role="group" aria-label="Photo size and position" className="space-y-3">
                <div className="grid gap-x-6 gap-y-3 sm:grid-cols-3">
                  <Slider label="Photo size" value={frame.zoom} min={MIN_ZOOM} max={MAX_ZOOM} onChange={(zoom) => setFrame({ zoom })} />
                  <Slider label="Move left or right" value={frame.x} min={-1} max={1} onChange={(x) => setFrame({ x })} />
                  <Slider label="Move up or down" value={frame.y} min={-1} max={1} onChange={(y) => setFrame({ y })} />
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button type="button" className={secondaryButton} onClick={() => setFrame({ x: 0, y: 0 })}>Center photo</button>
                  <button type="button" className={secondaryButton} disabled={!slide.frame} onClick={() => edit({ frame: undefined })}>
                    Reset photo
                  </button>
                </div>
                <p className="text-xs text-gray-600">Any part of the photograph that goes past its space is cut off.</p>
              </div>
            )}
            <button type="button" className={secondaryButton} disabled={!!busy}
              onClick={() => run('one', async () => {
                save(await slideToJpeg(slide, post.look), `instagram-${issue.slug}-${String(index + 1).padStart(2, '0')}.jpg`)
              })}>
              Download this slide
            </button>
          </section>

          <section aria-label="Caption" className={`${cardClass} space-y-3`}>
            <label className="block">
              <span className="block text-sm font-medium text-gray-900 mb-2">Caption</span>
              <textarea rows={12} className={inputClass} value={post.caption} onChange={(e) => change({ ...post, caption: e.target.value })} />
            </label>
            <div className="flex flex-wrap items-center gap-3">
              <button type="button" className={secondaryButton} disabled={!!busy}
                onClick={() => run('copy', async () => {
                  await navigator.clipboard.writeText(post.caption)
                  return 'Caption copied.'
                })}>
                Copy caption
              </button>
              <span className={`text-sm ${post.caption.length > MAX_CAPTION ? 'text-red-700' : 'text-gray-600'}`}>
                {post.caption.length.toLocaleString('en-US')} of {MAX_CAPTION.toLocaleString('en-US')} characters
              </span>
            </div>
            <p className="text-xs text-gray-600">Links in a caption cannot be tapped on Instagram. Put them in the profile bio.</p>
          </section>
        </div>
      </div>

      {picking && <MediaBrowserModal open onClose={() => setPicking(false)} onSelect={pickPhoto} />}
      <ConfirmDialog
        open={confirmReset} onClose={() => setConfirmReset(false)} variant="danger"
        title="Start over?" description="Your edits to these slides and the caption will be lost." confirmLabel="Start over"
        onConfirm={() => {
          const fresh = buildPost(issue.subject, issue.blocks)
          change(fresh)
          setSelected(fresh.slides[0].id)
          setConfirmReset(false)
        }}
      />
    </div>
  )
}

function SlideCanvas({ slide, look, label, onDraw }: { slide: Slide; look: Look; label: string; onDraw?: (drawing: Drawing) => void }) {
  const ref = useRef<HTMLCanvasElement>(null)
  const [error, setError] = useState<string | null>(null)
  const report = useRef(onDraw)
  report.current = onDraw

  useEffect(() => {
    let current = true
    const target = document.createElement('canvas')
    drawSlide(target, slide, look).then((result) => {
      const canvas = ref.current
      if (!current || !canvas) return
      canvas.width = WIDTH
      canvas.height = HEIGHT
      canvas.getContext('2d')?.drawImage(target, 0, 0)
      setError(null)
      report.current?.(result)
    }).catch((e) => { if (current) setError(errorText(e)) })
    return () => { current = false }
  }, [slide, look])

  return (
    <>
      <canvas ref={ref} width={WIDTH} height={HEIGHT} className="block w-full h-auto bg-gray-100"
        {...(label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': true })} />
      {error && <span className="block p-1 text-xs text-red-700">{error}</span>}
    </>
  )
}

function Slider({ label, value, min, max, onChange }: {
  label: string
  value: number
  min: number
  max: number
  onChange: (value: number) => void
}) {
  const percent = `${Math.round(value * 100)}%`
  return (
    <label className="block">
      <span className="flex justify-between text-xs font-medium text-gray-600 mb-1">
        {label}<span aria-hidden="true">{percent}</span>
      </span>
      <input type="range" min={min} max={max} step={0.05} value={value} aria-valuetext={percent}
        onChange={(e) => onChange(Number(e.target.value))} className="w-full accent-black" />
    </label>
  )
}

function SmallButton({ children, ...props }: React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button type="button" className="px-2 py-1 text-sm text-gray-600 rounded hover:bg-gray-100 disabled:opacity-30" {...props}>
      {children}
    </button>
  )
}
