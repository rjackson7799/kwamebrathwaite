import type { NewsletterBlock } from './blocks'
import type { FontId } from './fonts'

/** Turns a newsletter into an Instagram carousel. Pure: drawing is in the browser. */

export interface Slide {
  id: string
  /** In a list, blank lines separate entries and the first line of each is bold. */
  kind: 'cover' | 'text' | 'photo' | 'list' | 'closing'
  heading: string
  body: string
  photo: string
  /** Missing means the whole photo, placed by the layout. */
  frame?: PhotoFrame
  /** Lettering on this slide compared with the rest of the post. */
  size?: number
}

export interface PhotoFrame {
  /** 1 fits the whole photo. Below shrinks it; above crops its edges. */
  zoom: number
  /** Where the photo's center is in its area: -1 (left or top edge), 0 (center), 1 (right or bottom edge). */
  x: number
  y: number
  /** Missing on frames saved before dragging, when -1 and 1 meant the photo's edge touching the area's edge. */
  free?: true
}

export interface Box {
  x: number
  y: number
  w: number
  h: number
}

export const MIN_ZOOM = 0.3
export const MAX_ZOOM = 3

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value))

/** Keeps the photo's center in its area, so it can never be lost off the slide. Close to the middle snaps to it. */
export function tidyFrame({ zoom, x, y }: PhotoFrame): PhotoFrame {
  const place = (v: number) => (Math.abs(v) < 0.03 ? 0 : clamp(v, -1, 1))
  return { zoom: clamp(zoom, MIN_ZOOM, MAX_ZOOM), x: place(x), y: place(y), free: true }
}

/** Where to draw a photo of this shape, before the area cuts it off. */
export function placePhoto(photo: { w: number; h: number }, area: Box, frame: PhotoFrame): Box {
  const fit = Math.min(area.w / photo.w, area.h / photo.h) * frame.zoom
  const w = photo.w * fit
  const h = photo.h * fit
  const [reachX, reachY] = frame.free ? [area.w, area.h] : [Math.abs(area.w - w), Math.abs(area.h - h)]
  return {
    x: area.x + (area.w - w) / 2 + (reachX / 2) * frame.x,
    y: area.y + (area.h - h) / 2 + (reachY / 2) * frame.y,
    w, h,
  }
}

/** The frame that gives a photo's current place, so an edit starts from what is on screen. */
export function frameOf(photo: Box, area: Box): PhotoFrame {
  return {
    zoom: Math.max(photo.w / area.w, photo.h / area.h),
    x: (photo.x + photo.w / 2 - area.x - area.w / 2) / (area.w / 2),
    y: (photo.y + photo.h / 2 - area.y - area.h / 2) / (area.h / 2),
    free: true,
  }
}

export interface Look {
  theme: 'black' | 'white' | 'sand' | 'gold'
  photoAt: 'top' | 'bottom'
  headingFont: FontId
  textFont: FontId
  align: 'left' | 'center'
  headingSize: number
  textSize: number
}

export interface PostPhoto {
  url: string
  caption: string
}

export interface InstagramPost {
  slides: Slide[]
  photos: PostPhoto[]
  caption: string
  look: Look
}

/** Meta's publishing tools stop at 10; the phone app allows 20. */
export const MAX_SLIDES = 20
export const MAX_CAPTION = 2200

const EXHIBITIONS_PER_SLIDE = 4
const HASHTAGS = '#KwameBrathwaite #BlackIsBeautiful #Photography'

type RemixLook = Omit<Look, 'headingSize' | 'textSize'>

export const LOOKS: RemixLook[] = [
  { theme: 'black', photoAt: 'top', headingFont: 'playfair', textFont: 'barlow', align: 'left' },
  { theme: 'white', photoAt: 'bottom', headingFont: 'barlow', textFont: 'barlow', align: 'left' },
  { theme: 'sand', photoAt: 'top', headingFont: 'cormorant', textFont: 'cormorant', align: 'center' },
  { theme: 'black', photoAt: 'bottom', headingFont: 'bebas', textFont: 'montserrat', align: 'center' },
  { theme: 'gold', photoAt: 'top', headingFont: 'archivo', textFont: 'barlow', align: 'left' },
  { theme: 'white', photoAt: 'top', headingFont: 'dm-serif', textFont: 'baskerville', align: 'center' },
  { theme: 'sand', photoAt: 'bottom', headingFont: 'josefin', textFont: 'josefin', align: 'left' },
]

/** Fills in what a post saved by an earlier version of the editor does not have. */
export function upgradePost(saved: InstagramPost): InstagramPost {
  const { font, ...look } = saved.look as Partial<Look> & { font?: string }
  return {
    ...saved,
    look: {
      ...LOOKS[0], headingFont: font === 'sans' ? 'barlow' : 'playfair', headingSize: 1, textSize: 1, ...look,
    },
  }
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'", nbsp: ' ' }

export function htmlToText(html: string): string {
  return html
    .replace(/<\/(p|li|h[1-6]|blockquote)>|<br\s*\/?>/gi, ' ')
    .replace(/<[^>]*>/g, '')
    .replace(/&(amp|lt|gt|quot|#39|nbsp);/g, (_, name: string) => ENTITIES[name])
    .replace(/\s+/g, ' ')
    .trim()
}

/** Whole sentences up to `max` characters, so nothing is reworded. */
export function firstSentences(text: string, max: number): string {
  if (text.length <= max) return text
  const sentences = text.match(/.+?[.!?]+["”’)]*(?=\s|$)\s*|.+$/g) ?? [text]
  let out = ''
  for (const sentence of sentences) {
    if ((out + sentence).trim().length > max) break
    out += sentence
  }
  if (out.trim()) return out.trim()
  return `${text.slice(0, max).replace(/\s+\S*$/, '')}…`
}

export function buildPost(subject: string, blocks: NewsletterBlock[]): InstagramPost {
  const photos: PostPhoto[] = blocks.flatMap((b) =>
    b.type === 'photos' ? (b.photos ?? []).filter((p) => p.url).map((p) => ({ url: p.url, caption: p.caption ?? '' })) : [])

  const opening = blocks.find((b) => b.type === 'heading' || b.type === 'text')
  const title = opening?.type === 'heading' && opening.text ? opening.text : subject
  const slides: Omit<Slide, 'id'>[] = [{ kind: 'cover', heading: title, body: '', photo: photos[0]?.url ?? '' }]

  const waiting: PostPhoto[] = []
  const pushPhoto = () => {
    const next = waiting.shift()
    if (next) slides.push({ kind: 'photo', heading: '', body: next.caption, photo: next.url })
  }
  const actions: string[] = []
  const exhibitions: string[] = []
  let intro = ''
  let heading = ''
  let text = ''
  const endSection = () => {
    if (text) {
      slides.push({ kind: 'text', heading, body: firstSentences(text, 260), photo: '' })
      pushPhoto()
    }
    heading = ''
    text = ''
  }

  for (const block of blocks) {
    if (block.type === 'heading') {
      endSection()
      if (block !== opening) heading = block.text ?? ''
    } else if (block.type === 'text') {
      const plain = htmlToText(block.html ?? '')
      text = `${text} ${plain}`.trim()
      intro ||= firstSentences(plain, 320)
    } else if (block.type === 'photos') {
      waiting.push(...photos.filter((p) => p !== photos[0] && block.photos?.some((x) => x.url === p.url)))
    } else if (block.type === 'button') {
      if (block.label) actions.push(block.label)
    } else if (block.type === 'exhibitions') {
      endSection()
      const items = (block.items ?? []).filter((item) => item.title)
      for (let i = 0; i < items.length; i += EXHIBITIONS_PER_SLIDE) {
        slides.push({
          kind: 'list', heading: block.title || 'On view', photo: '',
          body: items.slice(i, i + EXHIBITIONS_PER_SLIDE)
            .map((x) => [x.title, [x.venue, x.city].filter(Boolean).join(', '), x.dates].filter(Boolean).join('\n'))
            .join('\n\n'),
        })
        pushPhoto()
      }
      exhibitions.push(...items.map((x) =>
        `• ${[x.title, x.venue, x.city].filter(Boolean).join(', ')}${x.dates ? ` (${x.dates})` : ''}`))
    }
  }
  endSection()
  while (waiting.length) pushPhoto()
  slides.push({ kind: 'closing', heading: 'Link in bio', body: actions.join('\n') || 'kwamebrathwaite.com', photo: '' })

  const start = [title, intro].filter(Boolean)
  const end = [actions.length ? `${actions.join(' · ')}: link in bio.` : 'Link in bio.', HASHTAGS]
  // Drop exhibitions from the end rather than cut the closing lines off.
  let shown = exhibitions.length
  const compose = () => [...start, ...(shown ? [`On view:\n${exhibitions.slice(0, shown).join('\n')}`] : []), ...end].join('\n\n')
  while (shown > 0 && compose().length > MAX_CAPTION) shown--

  return {
    slides: slides.slice(0, MAX_SLIDES).map((slide, i) => ({ ...slide, id: `s${i + 1}` })),
    photos,
    caption: compose(),
    look: { ...LOOKS[0], headingSize: 1, textSize: 1 },
  }
}

/** A different look and cover photo. Words, sizes and slide order stay as edited. */
export function remixPost(post: InstagramPost): InstagramPost {
  const at = LOOKS.findIndex((option) =>
    (Object.keys(option) as (keyof RemixLook)[]).every((key) => option[key] === post.look[key]))
  // Lettering sizes are kept, like the words.
  const look = { ...post.look, ...LOOKS[(at + 1) % LOOKS.length] }

  const cover = post.slides.find((s) => s.kind === 'cover' && s.photo)
  const partners = post.slides.filter((s) => s.kind === 'photo' && s.photo && s.photo !== cover?.photo)
  if (!cover || partners.length === 0) return { ...post, look }

  // Take turns, so repeated remixes reach every photo.
  const partner = partners[(at + 1) % partners.length]
  const captionOf = (url: string) => post.photos.find((p) => p.url === url)?.caption ?? ''
  return {
    ...post,
    look,
    slides: post.slides.map((s) => {
      if (s === cover) return { ...s, photo: partner.photo, frame: undefined }
      // A caption belongs to its photo. One rewritten by hand would now describe the wrong picture.
      if (s === partner) return { ...s, photo: cover.photo, frame: undefined, body: captionOf(cover.photo) }
      return s
    }),
  }
}
