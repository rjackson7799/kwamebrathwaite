/** Lettering for newsletters and Instagram posts. Files are in public/fonts/newsletter. */

export const FONTS = {
  playfair: 'Playfair Display (website headings)',
  barlow: 'Barlow (website text)',
  cormorant: 'Cormorant Garamond (elegant)',
  baskerville: 'Libre Baskerville (book)',
  'dm-serif': 'DM Serif Display (magazine)',
  montserrat: 'Montserrat (modern)',
  josefin: 'Josefin Sans (vintage)',
  oswald: 'Oswald (tall and bold)',
  bebas: 'Bebas Neue (poster, all capitals)',
  archivo: 'Archivo Black (heavy)',
  courier: 'Courier Prime (typewriter)',
}
export type FontId = keyof typeof FONTS
export const FONT_IDS = Object.keys(FONTS) as FontId[]

export interface FontPair {
  headingFont: FontId
  textFont: FontId
}
export const DEFAULT_FONTS: FontPair = { headingFont: 'playfair', textFont: 'barlow' }

const SERIF = "Georgia, 'Times New Roman', serif"
const SANS = 'Helvetica, Arial, sans-serif'

interface FontSpec {
  name: string
  /** What readers see where the font cannot load, as in Gmail and Outlook. */
  fallback: string
  heading: number
  text: number
  strong: number
}

/** Every weight named here needs a file called <id>-<weight>.woff2. */
export const FONT_SPECS: Record<FontId, FontSpec> = {
  playfair: { name: 'Playfair Display', fallback: SERIF, heading: 400, text: 400, strong: 700 },
  barlow: { name: 'Barlow', fallback: SANS, heading: 500, text: 400, strong: 600 },
  cormorant: { name: 'Cormorant Garamond', fallback: SERIF, heading: 500, text: 500, strong: 700 },
  baskerville: { name: 'Libre Baskerville', fallback: SERIF, heading: 400, text: 400, strong: 700 },
  'dm-serif': { name: 'DM Serif Display', fallback: SERIF, heading: 400, text: 400, strong: 400 },
  montserrat: { name: 'Montserrat', fallback: SANS, heading: 600, text: 400, strong: 600 },
  josefin: { name: 'Josefin Sans', fallback: SANS, heading: 600, text: 400, strong: 600 },
  oswald: { name: 'Oswald', fallback: SANS, heading: 600, text: 400, strong: 600 },
  bebas: { name: 'Bebas Neue', fallback: SANS, heading: 400, text: 400, strong: 400 },
  archivo: { name: 'Archivo Black', fallback: SANS, heading: 400, text: 400, strong: 400 },
  courier: { name: 'Courier Prime', fallback: "'Courier New', Courier, monospace", heading: 700, text: 400, strong: 700 },
}

export const fontStack = (id: FontId) => `'${FONT_SPECS[id].name}', ${FONT_SPECS[id].fallback}`

/** `siteUrl` must be a full address in emails, and can be empty on the website. */
export function fontFaceCss({ headingFont, textFont }: FontPair, siteUrl = ''): string {
  return Array.from(new Set([headingFont, textFont])).flatMap((id) => {
    const { name, heading, text, strong } = FONT_SPECS[id]
    return Array.from(new Set([heading, text, strong])).map((weight) =>
      `@font-face{font-family:'${name}';font-style:normal;font-weight:${weight};font-display:swap;` +
      `src:url(${siteUrl}/fonts/newsletter/${id}-${weight}.woff2) format('woff2')}`)
  }).join('')
}
