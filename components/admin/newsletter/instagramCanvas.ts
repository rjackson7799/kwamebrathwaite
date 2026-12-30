import type { Look, Slide } from '@/lib/newsletter/instagram'

export const WIDTH = 1080
export const HEIGHT = 1350
const MARGIN = 90
const CONTENT = WIDTH - MARGIN * 2

const THEMES: Record<Look['theme'], { bg: string; fg: string; soft: string }> = {
  black: { bg: '#000000', fg: '#ffffff', soft: '#c4c4c4' },
  white: { bg: '#ffffff', fg: '#000000', soft: '#555555' },
  sand: { bg: '#f2ece1', fg: '#1a1a1a', soft: '#5a5449' },
  gold: { bg: '#b8945f', fg: '#000000', soft: '#1a1a1a' },
}

const images = new Map<string, Promise<HTMLImageElement>>()

function loadImage(url: string): Promise<HTMLImageElement> {
  let found = images.get(url)
  if (!found) {
    found = new Promise((resolve, reject) => {
      const img = new Image()
      // Without this the browser refuses to export the finished slide.
      img.crossOrigin = 'anonymous'
      img.onload = () => resolve(img)
      img.onerror = () => {
        images.delete(url)
        reject(new Error('A photo could not be loaded.'))
      }
      img.src = url
    })
    images.set(url, found)
  }
  return found
}

interface Line {
  text: string
  font: string
  color: string
  height: number
}

function wrap(ctx: CanvasRenderingContext2D, text: string, font: string): string[] {
  ctx.font = font
  const lines: string[] = []
  let line = ''
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const next = line ? `${line} ${word}` : word
    if (line && ctx.measureText(next).width > CONTENT) {
      lines.push(line)
      line = word
    } else {
      line = next
    }
  }
  return line ? [...lines, line] : lines
}

/** Draws one slide. Returns false when the words do not fit even at the smallest size. */
export async function drawSlide(canvas: HTMLCanvasElement, slide: Slide, look: Look): Promise<boolean> {
  const css = getComputedStyle(document.documentElement)
  const sans = `${css.getPropertyValue('--font-sans') || 'Barlow'}, sans-serif`
  const headingFamily = look.font === 'serif' ? `${css.getPropertyValue('--font-serif') || 'Georgia'}, serif` : sans
  const headingWeight = look.font === 'serif' ? 400 : 500
  const [image] = await Promise.all([
    // A font that cannot load (Android has no Arial, the named fallback) must not stop the slide.
    slide.photo ? loadImage(slide.photo) : null,
    ...[`${headingWeight} 40px ${headingFamily}`, `400 40px ${sans}`, `600 40px ${sans}`].map((f) => document.fonts.load(f).catch(() => [])),
  ])

  // Drawn off screen first, so an older, slower drawing never shows half done.
  const buffer = document.createElement('canvas')
  buffer.width = WIDTH
  buffer.height = HEIGHT
  const ctx = buffer.getContext('2d')
  if (!ctx) throw new Error('This browser cannot draw the slides.')
  const color = THEMES[look.theme]
  ctx.fillStyle = color.bg
  ctx.fillRect(0, 0, WIDTH, HEIGHT)

  const layOut = (scale: number): Line[] => {
    const lines: Line[] = []
    const add = (text: string, font: string, size: number, spacing: number, fill: string) =>
      wrap(ctx, text, font).forEach((t) => lines.push({ text: t, font, color: fill, height: size * spacing }))
    const gap = (height: number) => lines.push({ text: '', font: '', color: '', height })

    if (slide.heading.trim()) {
      const size = Math.round((slide.kind === 'cover' || slide.kind === 'closing' ? 82 : 74) * scale)
      add(slide.heading, `${headingWeight} ${size}px ${headingFamily}`, size, 1.18, color.fg)
    }
    if (slide.body.trim()) {
      if (lines.length) gap(36 * scale)
      const size = Math.round((slide.kind === 'photo' ? 32 : slide.kind === 'list' ? 36 : 50) * scale)
      let first = true
      for (const paragraph of slide.body.split('\n')) {
        if (!paragraph.trim()) {
          gap(size * 0.7)
          first = true
          continue
        }
        const bold = slide.kind === 'list' && first
        add(paragraph, `${bold ? 600 : 400} ${size}px ${sans}`, size, 1.4,
          slide.kind === 'photo' || (slide.kind === 'list' && !first) ? color.soft : color.fg)
        first = false
      }
    }
    return lines
  }

  const heightOf = (lines: Line[]) => lines.reduce((sum, line) => sum + line.height, 0)
  const room = image ? HEIGHT * 0.42 : HEIGHT - MARGIN * 2 - 70
  let scale = 1
  let lines = layOut(scale)
  while (heightOf(lines) > room && scale > 0.6) {
    scale -= 0.05
    lines = layOut(scale)
  }
  const textHeight = heightOf(lines)

  let y: number
  if (image) {
    // The whole photograph always shows. Nothing is cropped or covered with text.
    const textArea = lines.length ? textHeight + MARGIN * 1.4 : 0
    const fit = Math.min(WIDTH / image.naturalWidth, (HEIGHT - textArea) / image.naturalHeight)
    const w = image.naturalWidth * fit
    const h = image.naturalHeight * fit
    const spare = HEIGHT - h - textHeight
    const top = look.photoAt === 'top'
    // With no words the photo is centered; otherwise it sits against one edge.
    ctx.drawImage(image, (WIDTH - w) / 2, !lines.length ? (HEIGHT - h) / 2 : top ? 0 : HEIGHT - h, w, h)
    y = top ? h + spare / 2 : spare / 2
  } else {
    ctx.font = `600 24px ${sans}`
    ctx.fillStyle = color.soft
    ctx.textAlign = look.align
    ctx.textBaseline = 'top'
    ctx.fillText('KWAME BRATHWAITE ARCHIVE', look.align === 'center' ? WIDTH / 2 : MARGIN, MARGIN)
    y = MARGIN + 70 + Math.max(0, (room - textHeight) / 2)
  }

  ctx.textAlign = look.align
  ctx.textBaseline = 'middle'
  for (const line of lines) {
    if (line.text) {
      ctx.font = line.font
      ctx.fillStyle = line.color
      ctx.fillText(line.text, look.align === 'center' ? WIDTH / 2 : MARGIN, y + line.height / 2)
    }
    y += line.height
  }

  canvas.width = WIDTH
  canvas.height = HEIGHT
  canvas.getContext('2d')?.drawImage(buffer, 0, 0)
  return textHeight <= room
}

export async function slideToJpeg(slide: Slide, look: Look): Promise<Blob> {
  const canvas = document.createElement('canvas')
  await drawSlide(canvas, slide, look)
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('The slide could not be saved as a photo.'))), 'image/jpeg', 0.93)
  })
}
