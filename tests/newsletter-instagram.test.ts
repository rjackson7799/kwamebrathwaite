import { describe, expect, it } from 'vitest'
import type { NewsletterBlock } from '@/lib/newsletter/blocks'
import { buildPost, firstSentences, frameOf, placePhoto, tidyFrame, htmlToText, LOOKS, MAX_CAPTION, remixPost, upgradePost } from '@/lib/newsletter/instagram'
import { createZip } from '@/lib/utils/zip'

const photo = (n: number) => ({ url: `https://x.test/${n}.jpg`, alt: `Photo ${n}`, caption: `Caption ${n}`, link: '' })
const show = (n: number) => ({ title: `Show ${n}`, venue: 'SFMOMA', city: 'San Francisco', dates: '2027', note: '', link: '' })
const blocks: NewsletterBlock[] = [
  { id: '1', type: 'heading', text: 'A Year in Review' },
  { id: '2', type: 'photos', photos: [photo(1), photo(2), photo(3)] },
  { id: '3', type: 'text', html: '<p>Hello &amp; welcome.</p><p>Second line.</p>' },
  { id: '4', type: 'heading', text: 'The Documentary' },
  { id: '5', type: 'text', html: '<p><em>Black Is Beautiful</em> is streaming.</p>' },
  { id: '6', type: 'button', label: 'Donate', url: 'https://x.test' },
  { id: '7', type: 'exhibitions', title: 'On View', items: [1, 2, 3, 4, 5].map(show) },
]

describe('newsletter to Instagram', () => {
  const post = buildPost('Subject', blocks)

  it('makes a slide for every part, with photos spread between the text', () => {
    expect(post.slides.map((s) => s.kind)).toEqual(['cover', 'text', 'photo', 'text', 'photo', 'list', 'list', 'closing'])
    expect(post.slides[0]).toMatchObject({ heading: 'A Year in Review', photo: photo(1).url })
    expect(post.slides[1]).toMatchObject({ heading: '', body: 'Hello & welcome. Second line.' })
    expect(post.slides[2]).toMatchObject({ photo: photo(2).url, body: 'Caption 2' })
    expect(post.slides[3].heading).toBe('The Documentary')
    expect(post.slides[6].body).toBe('Show 5\nSFMOMA, San Francisco\n2027')
    expect(new Set(post.slides.map((s) => s.id)).size).toBe(8)
  })

  it('works from an empty or half-finished draft', () => {
    expect(buildPost('Subject', []).slides.map((s) => s.heading)).toEqual(['Subject', 'Link in bio'])
    expect(() => buildPost('', [{ id: '1', type: 'photos' }, { id: '2', type: 'exhibitions' }] as NewsletterBlock[])).not.toThrow()
  })

  it('keeps the caption within the limit without losing its ending', () => {
    const long = buildPost('S', [{ id: '1', type: 'exhibitions', title: '', items: Array.from({ length: 50 }, (_, i) => ({ ...show(i), title: 'Long title '.repeat(8) })) }])
    expect(long.caption.length).toBeLessThanOrEqual(MAX_CAPTION)
    expect(long.caption).toContain('#KwameBrathwaite')
  })

  it('shortens text by whole sentences', () => {
    expect(firstSentences('One is here. Two is here. Three is here.', 26)).toBe('One is here. Two is here.')
    expect(firstSentences('No full stop in this very long line', 12)).toBe('No full…')
    expect(htmlToText('<p>A&nbsp;&lt;b&gt;</p><p>C</p>')).toBe('A <b> C')
  })

  it('opens posts saved before fonts and sizes could be chosen', () => {
    const old = { ...post, look: { theme: 'gold', photoAt: 'bottom', font: 'sans', align: 'center' } } as unknown as typeof post
    expect(upgradePost(old).look).toEqual({
      theme: 'gold', photoAt: 'bottom', align: 'center', headingFont: 'barlow', textFont: 'barlow', headingSize: 1, textSize: 1,
    })
    expect(upgradePost(post)).toEqual(post)
  })

  it('remix keeps lettering sizes, and drops framing made for another photo', () => {
    const edited = {
      ...post,
      look: { ...post.look, headingSize: 1.4 },
      slides: post.slides.map((s) => ({ ...s, size: 1.2, ...(s.photo ? { frame: { zoom: 2, x: 1, y: 0 } } : {}) })),
    }
    const next = remixPost(edited)
    expect(next.look.headingSize).toBe(1.4)
    expect(next.slides.every((s) => s.size === 1.2)).toBe(true)
    next.slides.forEach((s, i) => expect(s.frame).toEqual(s.photo === edited.slides[i].photo ? edited.slides[i].frame : undefined))
  })

  it('remix changes the look and cover, and never the words on text slides', () => {
    const words = (p: typeof post) => p.slides.filter((s) => s.kind !== 'photo').map((s) => [s.heading, s.body])
    const covers = new Set<string>()
    let next = post
    for (let i = 0; i < LOOKS.length; i++) {
      const before = next
      next = remixPost(next)
      expect(next.look).not.toEqual(before.look)
      expect(next.slides[0].photo).not.toBe(before.slides[0].photo)
      expect(words(next)).toEqual(words(post))
      // Every photo still appears once, with its own caption.
      expect(next.slides.map((s) => s.photo).filter(Boolean).sort()).toEqual([1, 2, 3].map((n) => photo(n).url))
      for (const s of next.slides.filter((x) => x.kind === 'photo')) expect(s.body).toBe(`Caption ${s.photo.match(/(\d)\.jpg/)![1]}`)
      covers.add(next.slides[0].photo)
    }
    expect(covers.size).toBe(3)
  })
})

it('writes a ZIP with the standard checksum', () => {
  const zip = createZip([{ name: 'a.txt', data: new TextEncoder().encode('123456789') }])
  const view = new DataView(zip.buffer)
  expect(view.getUint32(0, true)).toBe(0x04034b50)
  expect(view.getUint32(14, true)).toBe(0xcbf43926)
  expect(view.getUint32(zip.length - 22, true)).toBe(0x06054b50)
})

describe('placing a photo', () => {
  const area = { x: 0, y: 100, w: 1000, h: 800 }
  const photo = { w: 500, h: 500 }

  it('keeps photos saved before dragging exactly where they were', () => {
    expect(placePhoto(photo, area, { zoom: 1, x: 1, y: -1 })).toEqual({ x: 200, y: 100, w: 800, h: 800 })
  })
  it('reads the same place back, so the first drag does not jump', () => {
    for (const frame of [{ zoom: 1, x: 1, y: -1 }, { zoom: 2, x: -0.5, y: 0.4 }, { zoom: 0.4, x: 0, y: 1 }]) {
      const box = placePhoto(photo, area, frame)
      const again = placePhoto(photo, area, frameOf(box, area))
      for (const key of ['x', 'y', 'w', 'h'] as const) expect(again[key]).toBeCloseTo(box[key])
    }
  })
  it('never lets a photo leave the slide, and snaps to the middle', () => {
    expect(tidyFrame({ zoom: 99, x: -5, y: 0.01 })).toEqual({ zoom: 3, x: -1, y: 0, free: true })
  })
})
