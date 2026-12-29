import {
  Html, Head, Preview, Body, Container, Section, Row, Column, Text, Heading, Hr, Link, Img, Button,
} from '@react-email/components'
import { render } from '@react-email/render'
import sanitize from 'sanitize-html'
import type { NewsletterBlock } from './blocks'

/** Swapped for each recipient's own link just before sending. */
export const UNSUBSCRIBE_PLACEHOLDER = 'https://unsubscribe.invalid/recipient-token'

/** Gmail hides the rest of a message above about 102 KB. */
export const HTML_SIZE_WARNING_BYTES = 100 * 1024

const SERIF = '"Playfair Display", Georgia, "Times New Roman", serif'
const SANS = 'Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", Helvetica, Arial, sans-serif'

const TEXT_STYLE = 'margin:0 0 16px;font-size:16px;line-height:26px;color:#1a1a1a;'

/** Email clients ignore stylesheets, so allowed tags get inline styles. */
export function sanitizeEmailHtml(dirty: string): string {
  const styled = (style: string) => (tagName: string) => ({ tagName, attribs: { style } as Record<string, string> })
  return sanitize(dirty, {
    allowedTags: ['p', 'br', 'strong', 'em', 'u', 's', 'a', 'ul', 'ol', 'li', 'h2', 'h3', 'h4', 'blockquote'],
    allowedAttributes: { a: ['href', 'style'], '*': ['style'] },
    allowedSchemes: ['http', 'https', 'mailto'],
    allowProtocolRelative: false,
    transformTags: {
      p: styled(TEXT_STYLE),
      ul: styled('margin:0 0 16px;padding-left:24px;'),
      ol: styled('margin:0 0 16px;padding-left:24px;'),
      li: styled('margin:0 0 8px;font-size:16px;line-height:26px;color:#1a1a1a;'),
      h2: styled(`margin:24px 0 12px;font-family:${SERIF.replace(/"/g, "'")};font-size:22px;line-height:30px;font-weight:400;color:#000000;`),
      h3: styled('margin:20px 0 8px;font-size:18px;line-height:26px;font-weight:600;color:#000000;'),
      h4: styled('margin:16px 0 8px;font-size:16px;line-height:24px;font-weight:600;color:#000000;'),
      blockquote: styled('margin:0 0 16px;padding-left:16px;border-left:2px solid #B8945F;'),
      strong: (tagName) => ({ tagName, attribs: {} as Record<string, string> }),
      em: (tagName) => ({ tagName, attribs: {} as Record<string, string> }),
      u: (tagName) => ({ tagName, attribs: {} as Record<string, string> }),
      s: (tagName) => ({ tagName, attribs: {} as Record<string, string> }),
      a: (tagName, attribs) => ({
        tagName,
        attribs: { ...(attribs.href ? { href: attribs.href } : {}), style: 'color:#000000;text-decoration:underline;' },
      }),
    },
  })
}

function Block({ block }: { block: NewsletterBlock }) {
  switch (block.type) {
    case 'heading':
      return <Heading as="h2" style={s.heading}>{block.text}</Heading>
    case 'text':
      return <div dangerouslySetInnerHTML={{ __html: sanitizeEmailHtml(block.html) }} />
    case 'photos': {
      const width = `${100 / block.photos.length}%`
      return (
        <Section style={{ margin: '8px 0 24px' }}>
          <Row>
            {block.photos.map((photo, i) => {
              const img = <Img src={photo.url} alt={photo.alt} width="100%" style={s.image} />
              return (
                <Column key={i} style={{ width, verticalAlign: 'top', padding: block.photos.length > 1 ? '0 4px' : 0 }}>
                  {photo.link ? <Link href={photo.link}>{img}</Link> : img}
                  {photo.caption ? <Text style={s.caption}>{photo.caption}</Text> : null}
                </Column>
              )
            })}
          </Row>
        </Section>
      )
    }
    case 'button':
      return (
        <Section style={{ margin: '8px 0 32px' }}>
          <Button href={block.url} style={s.button}>{block.label}</Button>
        </Section>
      )
    case 'exhibitions':
      return (
        <Section style={{ margin: '8px 0 24px' }}>
          {block.title ? <Heading as="h2" style={s.heading}>{block.title}</Heading> : null}
          {block.items.map((item, i) => (
            <Section key={i} style={s.exhibition}>
              <Text style={s.exhibitionTitle}>
                {item.link ? <Link href={item.link} style={s.plainLink}>{item.title}</Link> : item.title}
              </Text>
              {item.venue || item.city ? (
                <Text style={s.exhibitionMeta}>{[item.venue, item.city].filter(Boolean).join(', ')}</Text>
              ) : null}
              {item.dates ? <Text style={s.exhibitionDates}>{item.dates}</Text> : null}
              {item.note ? <Text style={s.exhibitionMeta}>{item.note}</Text> : null}
            </Section>
          ))}
        </Section>
      )
    case 'divider':
      return <Hr style={s.hr} />
  }
}

export interface RenderIssueOptions {
  subject: string
  previewText: string
  blocks: NewsletterBlock[]
  viewUrl: string
  unsubscribeUrl: string
  postalAddress: string
  siteUrl: string
  /** Shown at the top of test emails. */
  isTest?: boolean
}

export function NewsletterIssueEmail(props: RenderIssueOptions) {
  return (
    <Html lang="en">
      <Head><title>{props.subject}</title></Head>
      <Preview>{props.previewText || props.subject}</Preview>
      <Body style={s.body}>
        <Container style={s.container}>
          {props.isTest ? (
            <Text style={s.test}>
              Test email. The unsubscribe and &ldquo;view in browser&rdquo; links do nothing until the issue is sent.
            </Text>
          ) : null}
          <Section style={s.header}>
            <Link href={props.siteUrl} style={s.headerText}>Kwame Brathwaite Archive</Link>
          </Section>
          {props.blocks.map((block) => <Block key={block.id} block={block} />)}
          <Hr style={s.hr} />
          <Section style={{ textAlign: 'center' }}>
            <Text style={s.footer}>
              You are receiving this because you agreed to get news from the Kwame Brathwaite Archive.
            </Text>
            <Text style={s.footer}>Kwame Brathwaite Archive, {props.postalAddress || '[postal address not set]'}</Text>
            <Text style={s.footer}>
              <Link href={props.viewUrl} style={s.footerLink}>View in browser</Link>
              {' | '}
              <Link href={props.unsubscribeUrl} style={s.footerLink}>
                {props.isTest ? 'Unsubscribe (inactive in tests)' : 'Unsubscribe'}
              </Link>
              {' | '}
              <Link href={`${props.siteUrl}/privacy`} style={s.footerLink}>Privacy policy</Link>
            </Text>
          </Section>
        </Container>
      </Body>
    </Html>
  )
}

export async function renderIssue(options: RenderIssueOptions): Promise<{ html: string; text: string }> {
  const element = <NewsletterIssueEmail {...options} />
  return { html: await render(element), text: await render(element, { plainText: true }) }
}

const s = {
  body: { backgroundColor: '#ffffff', fontFamily: SANS, margin: 0 },
  container: { margin: '0 auto', padding: '32px 20px', maxWidth: '600px' },
  test: { fontSize: '13px', backgroundColor: '#FFF4D6', color: '#5C4400', padding: '10px 12px', margin: '0 0 24px' },
  header: { borderBottom: '2px solid #000000', paddingBottom: '16px', marginBottom: '32px' },
  headerText: { fontSize: '24px', color: '#000000', fontFamily: SERIF, textDecoration: 'none' },
  heading: { fontFamily: SERIF, fontSize: '26px', lineHeight: '34px', fontWeight: 400, color: '#000000', margin: '24px 0 16px' },
  image: { width: '100%', height: 'auto', display: 'block' },
  caption: { fontSize: '13px', lineHeight: '18px', color: '#6B6B6B', margin: '8px 0 0' },
  button: {
    backgroundColor: '#000000', color: '#ffffff', fontSize: '15px', padding: '14px 28px', textDecoration: 'none',
  },
  exhibition: { borderBottom: '1px solid #E5E5E5', padding: '12px 0' },
  exhibitionTitle: { fontSize: '17px', lineHeight: '24px', color: '#000000', fontWeight: 600, margin: 0 },
  exhibitionMeta: { fontSize: '15px', lineHeight: '22px', color: '#4A4A4A', margin: '2px 0 0' },
  exhibitionDates: { fontSize: '14px', lineHeight: '20px', color: '#7A5C2E', margin: '2px 0 0' },
  plainLink: { color: '#000000', textDecoration: 'underline' },
  hr: { borderColor: '#E5E5E5', margin: '32px 0' },
  footer: { fontSize: '12px', lineHeight: '18px', color: '#6B6B6B', margin: '4px 0' },
  footerLink: { color: '#000000', textDecoration: 'underline' },
} satisfies Record<string, React.CSSProperties>
