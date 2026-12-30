import type { Look, Slide } from '@/lib/newsletter/instagram'
import { getSlideFont } from './instagramFonts'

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

/** "smaller": the lettering was reduced to fit. "over": it does not fit even then. */
export type Fit = 'ok' | 'smaller' | 'over'

/** Draws one slide and reports how its words fit. */
export async function drawSlide(canvas: HTMLCanvasElement, slide: Slide, look: Look): Promise<Fit> {
  const headingFont = getSlideFont(look.headingFont)
  const textFont = getSlideFont(look.textFont)
  const [image] = await Promise.all([
    slide.photo ? loadImage(slide.photo) : null,
    // Only the first name in the list: the rest are fallbacks some devices do not have,
    // and one missing fallback would end the wait before the real font arrives.
    ...([[headingFont.heading, headingFont], [textFont.text, textFont], [textFont.strong, textFont]] as const)
      .map(([weight, font]) => document.fonts.load(`${weight} 40px ${font.family.split(',')[0]}`).catch(() => [])),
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

  const headingScale = look.headingSize * (slide.size ?? 1)
  const textScale = look.textSize * (slide.size ?? 1)
  const layOut = (scale: number): Line[] => {
    const lines: Line[] = []
    const add = (text: string, font: string, size: number, spacing: number, fill: string) =>
      wrap(ctx, text, font).forEach((t) => lines.push({ text: t, font, color: fill, height: size * spacing }))
    const gap = (height: number) => lines.push({ text: '', font: '', color: '', height })

    if (slide.heading.trim()) {
      const size = Math.round((slide.kind === 'cover' || slide.kind === 'closing' ? 82 : 74) * headingScale * scale)
      add(slide.heading, `${headingFont.heading} ${size}px ${headingFont.family}`, size, 1.18, color.fg)
    }
    if (slide.body.trim()) {
      if (lines.length) gap(36 * scale)
      const size = Math.round((slide.kind === 'photo' ? 32 : slide.kind === 'list' ? 36 : 50) * textScale * scale)
      let first = true
      for (const paragraph of slide.body.split('\n')) {
        if (!paragraph.trim()) {
          gap(size * 0.7)
          first = true
          continue
        }
        const bold = slide.kind === 'list' && first
        add(paragraph, `${bold ? textFont.strong : textFont.text} ${size}px ${textFont.family}`, size, 1.4,
          slide.kind === 'photo' || (slide.kind === 'list' && !first) ? color.soft : color.fg)
        first = false
      }
    }
    return lines
  }

  const heightOf = (lines: Line[]) => lines.reduce((sum, line) => sum + line.height, 0)
  // Bigger lettering may take space from the photo, up to a point.
  const room = image ? HEIGHT * (Math.max(headingScale, textScale) > 1 ? 0.6 : 0.42) : HEIGHT - MARGIN * 2 - 70
  let scale = 1
  let lines = layOut(scale)
  while (heightOf(lines) > room && scale > 0.6) {
    scale -= 0.05
    lines = layOut(scale)
  }
  const textHeight = heightOf(lines)

  let y: number
  if (image) {
    // The photo has its own area, so words never cover it. All of it shows unless someone enlarges it.
    const top = look.photoAt === 'top'
    const areaHeight = Math.round(HEIGHT - (lines.length ? textHeight + MARGIN * 1.4 : 0))
    const areaTop = top ? 0 : HEIGHT - areaHeight
    const { zoom, x, y: down } = slide.frame ?? { zoom: 1, x: 0, y: !lines.length ? 0 : top ? -1 : 1 }
    const fit = Math.min(WIDTH / image.naturalWidth, areaHeight / image.naturalHeight) * zoom
    const w = image.naturalWidth * fit
    const h = image.naturalHeight * fit
    const photoTop = areaTop + (areaHeight - h) / 2 + (Math.abs(areaHeight - h) / 2) * down
    ctx.save()
    ctx.beginPath()
    ctx.rect(0, areaTop, WIDTH, areaHeight)
    ctx.clip()
    ctx.drawImage(image, (WIDTH - w) / 2 + (Math.abs(WIDTH - w) / 2) * x, photoTop, w, h)
    ctx.restore()
    // Center the words in the space the photo leaves.
    y = top
      ? (Math.min(areaHeight, photoTop + h) + HEIGHT - textHeight) / 2
      : (Math.max(areaTop, photoTop) - textHeight) / 2
  } else {
    ctx.font = `${textFont.strong} 24px ${textFont.family}`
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
  return textHeight > room ? 'over' : scale < 1 ? 'smaller' : 'ok'
}

export async function slideToJpeg(slide: Slide, look: Look): Promise<Blob> {
  const canvas = document.createElement('canvas')
  await drawSlide(canvas, slide, look)
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('The slide could not be saved as a photo.'))), 'image/jpeg', 0.93)
  })
}
