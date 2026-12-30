import {
  Archivo_Black, Bebas_Neue, Cormorant_Garamond, Courier_Prime, DM_Serif_Display, Josefin_Sans,
  Libre_Baskerville, Montserrat, Oswald,
} from 'next/font/google'
import type { FontId } from '@/lib/newsletter/instagram'

// Not preloaded: each one downloads only when a slide uses it.
const cormorant = Cormorant_Garamond({ subsets: ['latin'], weight: ['500', '700'], preload: false })
const baskerville = Libre_Baskerville({ subsets: ['latin'], weight: ['400', '700'], preload: false })
const dmSerif = DM_Serif_Display({ subsets: ['latin'], weight: '400', preload: false })
const montserrat = Montserrat({ subsets: ['latin'], weight: ['400', '600'], preload: false })
const josefin = Josefin_Sans({ subsets: ['latin'], weight: ['400', '600'], preload: false })
const oswald = Oswald({ subsets: ['latin'], weight: ['400', '600'], preload: false })
const bebas = Bebas_Neue({ subsets: ['latin'], weight: '400', preload: false })
const archivo = Archivo_Black({ subsets: ['latin'], weight: '400', preload: false })
const courier = Courier_Prime({ subsets: ['latin'], weight: ['400', '700'], preload: false })

interface SlideFont {
  family: string
  heading: number
  text: number
  strong: number
}

/** The first two are the website's own fonts, already loaded by the root layout. */
export function getSlideFont(id: FontId): SlideFont {
  const site = (name: string) => getComputedStyle(document.documentElement).getPropertyValue(name)
  switch (id) {
    case 'playfair': return { family: `${site('--font-serif') || 'Georgia'}, serif`, heading: 400, text: 400, strong: 700 }
    case 'barlow': return { family: `${site('--font-sans') || 'Arial'}, sans-serif`, heading: 500, text: 400, strong: 600 }
    case 'cormorant': return { family: cormorant.style.fontFamily, heading: 500, text: 500, strong: 700 }
    case 'baskerville': return { family: baskerville.style.fontFamily, heading: 400, text: 400, strong: 700 }
    case 'dm-serif': return { family: dmSerif.style.fontFamily, heading: 400, text: 400, strong: 400 }
    case 'montserrat': return { family: montserrat.style.fontFamily, heading: 600, text: 400, strong: 600 }
    case 'josefin': return { family: josefin.style.fontFamily, heading: 600, text: 400, strong: 600 }
    case 'oswald': return { family: oswald.style.fontFamily, heading: 600, text: 400, strong: 600 }
    case 'bebas': return { family: bebas.style.fontFamily, heading: 400, text: 400, strong: 400 }
    case 'archivo': return { family: archivo.style.fontFamily, heading: 400, text: 400, strong: 400 }
    case 'courier': return { family: courier.style.fontFamily, heading: 700, text: 400, strong: 700 }
  }
}
