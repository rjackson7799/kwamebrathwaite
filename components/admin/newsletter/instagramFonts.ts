import { FONT_SPECS, fontStack, type FontId } from '@/lib/newsletter/fonts'

const loading = new Map<FontId, Promise<unknown>>()

/** Loads a font for drawing. After a failure the fallback is drawn, and the next drawing tries again. */
export function loadSlideFont(id: FontId): Promise<unknown> {
  let found = loading.get(id)
  if (!found) {
    const { name, heading, text, strong } = FONT_SPECS[id]
    found = Promise.all(Array.from(new Set([heading, text, strong])).map(async (weight) => {
      const face = new FontFace(name, `url(/fonts/newsletter/${id}-${weight}.woff2)`, { weight: String(weight) })
      document.fonts.add(await face.load())
    })).catch(() => loading.delete(id))
    loading.set(id, found)
  }
  return found
}

export const getSlideFont = (id: FontId) => ({ family: fontStack(id), ...FONT_SPECS[id] })
