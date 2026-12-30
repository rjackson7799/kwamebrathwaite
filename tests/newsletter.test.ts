import { existsSync } from 'node:fs'
import { describe, it, expect, vi } from 'vitest'
import { blockSchema, blocksSchema, draftBlocksSchema, findIssueProblems, joinBlocks, splitBlocks, type NewsletterBlock } from '@/lib/newsletter/blocks'
import { FONT_IDS, FONT_SPECS, fontFaceCss } from '@/lib/newsletter/fonts'
import { parseContacts, parseCsv, toCsvCell } from '@/lib/newsletter/csv'
import { renderIssue, sanitizeEmailHtml, UNSUBSCRIBE_PLACEHOLDER } from '@/lib/newsletter/render'
import { buildMessage, classifyResult } from '@/lib/newsletter/send'
import { interpretEvent } from '@/lib/newsletter/webhook'
import { newsletterConfig } from '@/lib/newsletter/config'
import { leftOutReason } from '@/lib/newsletter/subscribers'
import { slugify } from '@/lib/newsletter/issues'

// Nothing here sends email; the shared client only needs a key to load.
vi.mock('@/lib/email/client', () => ({ resend: {}, EMAIL_CONFIG: { from: 'a@b.c', adminEmail: 'r@b.c', siteUrl: 'https://kwamebrathwaite.com/' } }))

const blocks: NewsletterBlock[] = [
  { id: '1', type: 'heading', text: 'Black Is Beautiful' },
  { id: '2', type: 'text', html: '<p>Hello <a href="https://example.com/a?x=1&amp;y=2">there</a></p>' },
  { id: '3', type: 'photos', photos: [{ url: 'https://example.com/a.jpg', alt: 'Two women', caption: 'Harlem', link: '' }] },
  { id: '4', type: 'button', label: 'Donate', url: 'https://example.com/donate' },
  {
    id: '5', type: 'exhibitions', title: 'On view',
    items: [{ title: 'Show', venue: 'SFMOMA', city: 'San Francisco', dates: '2027', note: 'With a co-curator', link: '' }],
  },
  { id: '6', type: 'divider' },
]
const options = {
  subject: 'New Year', previewText: 'Preview', blocks, viewUrl: 'https://site.test/newsletter/issues/new-year',
  unsubscribeUrl: UNSUBSCRIBE_PLACEHOLDER, postalAddress: '1 Main St', siteUrl: 'https://site.test',
}

describe('classifyResult', () => {
  const fail = (name: string, statusCode: number | null) =>
    classifyResult({ data: null, error: { name, statusCode, message: 'm' } }).kind

  it('only calls a clear refusal "rejected"', () => {
    expect(fail('validation_error', 422)).toBe('rejected')
    expect(fail('validation_error', 400)).toBe('rejected')
  })
  it('treats anything that may have been accepted as unknown', () => {
    // The SDK reports a dropped connection as an ordinary error with no status.
    expect(fail('application_error', null)).toBe('unknown')
    expect(fail('internal_server_error', 500)).toBe('unknown')
    expect(fail('concurrent_idempotent_requests', 409)).toBe('unknown')
    expect(fail('invalid_idempotent_request', 409)).toBe('unknown')
    expect(classifyResult({ data: null, error: null }).kind).toBe('unknown')
  })
  it('waits when rate limited, but halts when every email would fail', () => {
    expect(fail('rate_limit_exceeded', 429)).toBe('wait')
    expect(fail('monthly_quota_exceeded', 429)).toBe('halt')
    expect(fail('validation_error', 403)).toBe('halt') // sending domain not verified
    expect(fail('invalid_api_key', 401)).toBe('halt')
  })
})

describe('rendering', () => {
  it('gives each recipient only their own unsubscribe link, identically on every attempt', async () => {
    const { html, text } = await renderIssue(options)
    const snapshot = {
      ...options, from: 'a@b.c', replyTo: 'r@b.c', html, text,
    }
    const delivery = { id: 'd1', email: 'x@y.z', unsubscribe_token: 'tok' }
    const message = buildMessage(snapshot, delivery)
    expect(message.html).toContain('https://site.test/newsletter/unsubscribe?token=tok')
    expect(message.text).toContain('https://site.test/newsletter/unsubscribe?token=tok')
    expect(message.html + message.text).not.toContain('unsubscribe.invalid')
    expect(message.headers['List-Unsubscribe']).toBe('<https://site.test/api/newsletter/one-click/tok>')
    expect(buildMessage(snapshot, delivery)).toEqual(message)
  })
  it('includes every block and the postal address', async () => {
    const { html } = await renderIssue(options)
    for (const text of ['Black Is Beautiful', 'Two women', 'Harlem', 'Donate', 'San Francisco', 'With a co-curator', '1 Main St']) {
      expect(html).toContain(text)
    }
  })
  it('strips scripts, handlers and unsafe links', () => {
    const out = sanitizeEmailHtml('<p onclick="x()" style="position:fixed">a</p><script>x</script><a href="javascript:x">b</a><img src=x onerror=y>')
    expect(out).not.toMatch(/script|onclick|onerror|javascript|<img|position/)
  })
})

describe('fonts and photo placement', () => {
  it('uses the chosen fonts, loads them from our own site, and keeps a fallback for Outlook', async () => {
    const styled = joinBlocks({ headingFont: 'oswald', textFont: 'courier' }, splitBlocks(blocks).content)
    expect(blocksSchema.parse(styled)).toEqual(styled)
    expect(draftBlocksSchema.parse(styled)).toEqual(styled)
    const { html, text } = await renderIssue({ ...options, blocks: styled })
    expect(html).toContain('https://site.test/fonts/newsletter/oswald-600.woff2')
    expect(html).toContain('https://site.test/fonts/newsletter/courier-400.woff2')
    expect(html).toMatch(/<h2[^>]*font-family:[^>]*Oswald/)
    expect(html).toMatch(/<!--\[if mso\]><style>[^<]*Courier New/)
    expect(html).not.toContain('playfair')
    expect(text).not.toContain('font')
  })
  it('uses the website fonts for issues made before fonts could be chosen', async () => {
    const { html } = await renderIssue(options)
    expect(html).toContain('/playfair-400.woff2')
    expect(html).toContain('/barlow-400.woff2')
  })
  it('has a file for every font it names', () => {
    for (const id of FONT_IDS) {
      const files = fontFaceCss({ headingFont: id, textFont: id }).match(/\/fonts[^)]+/g) ?? []
      expect(files.length).toBe(new Set([FONT_SPECS[id].heading, FONT_SPECS[id].text, FONT_SPECS[id].strong]).size)
      for (const file of files) expect(existsSync(`public${file}`), file).toBe(true)
    }
  })
  it('does not count the fonts as a block', () => {
    const onlyFonts = joinBlocks({ headingFont: 'barlow', textFont: 'barlow' }, [])
    expect(findIssueProblems({ subject: 'S', blocks: onlyFonts })).toEqual(['Add at least one block.'])
    const [problem] = findIssueProblems({ subject: 'S', blocks: [...onlyFonts, { id: '1', type: 'text', html: '' }] })
    expect(problem).toContain('block 1')
  })
  it('sizes and places a photo with attributes every email app understands', async () => {
    const photos = { ...blocks[2], size: 'small', align: 'right' } as NewsletterBlock
    const { html } = await renderIssue({ ...options, blocks: [photos] })
    expect(html).toMatch(/<td[^>]*align="right"/)
    expect(html).toMatch(/<table[^>]*width="50%"/)
    expect(html).toMatch(/<img[^>]*width="280"/)
  })
})

describe('issue checks', () => {
  it('accepts a complete issue and names what is missing in a broken one', () => {
    expect(findIssueProblems({ subject: 'S', blocks })).toEqual([])
    expect(findIssueProblems({ subject: ' ', blocks: [] })).toHaveLength(2)
    expect(findIssueProblems({ subject: 'S', blocks: [{ id: '1', type: 'text', html: '<p></p>' }] })[0]).toContain('empty')
    expect(findIssueProblems({ subject: 'S', blocks: [{ ...blocks[2], photos: [{ url: 'https://a.b/c', alt: '' }] }] })[0])
      .toContain('Describe the photo')
  })
  it('refuses links that are not web addresses', () => {
    expect(blockSchema.safeParse({ id: '1', type: 'button', label: 'x', url: 'javascript:alert(1)' }).success).toBe(false)
    expect(blockSchema.safeParse({ id: '1', type: 'button', label: 'x', url: 'example.com' }).success).toBe(false)
  })
  it('makes safe slugs', () => {
    expect(slugify("  L'été à Paris! ")).toBe('l-ete-a-paris')
    expect(slugify('日本')).toBe('issue')
  })
})

describe('contact upload', () => {
  it('reads quotes, line breaks inside quotes, and Windows files', () => {
    expect(parseCsv('\uFEFFa,b\r\n"x, ""y""","1\n2"\r\n')).toEqual([['a', 'b'], ['x, "y"', '1\n2']])
  })
  it('lowercases, removes duplicates, and leaves out anyone who did not agree', () => {
    const r = parseContacts('Name,Email,Agreed\nA,A@x.com,Yes\nB,a@X.com,yes\nC,c@x.com,no\nD,d@x.com,\nE,nope,yes')
    expect(r.contacts).toEqual([{ email: 'a@x.com', name: 'A' }])
    expect(r).toMatchObject({ duplicates: 1, noConsent: 2, invalid: ['nope'], hasConsentColumn: true })
  })
  it('handles Excel semicolons, first and last names, and no header', () => {
    expect(parseContacts('First Name;Last Name;E-mail\nAda;Lee;ada@x.com').contacts).toEqual([{ email: 'ada@x.com', name: 'Ada Lee' }])
    expect(parseContacts('a@x.com\nb@x.com').contacts).toHaveLength(2)
    expect(() => parseContacts('foo,bar\n1,2')).toThrow(/No email column/)
  })
  it('neutralizes spreadsheet formulas on export', () => {
    expect(toCsvCell('=1+1')).toBe("'=1+1")
    expect(toCsvCell('a,"b"')).toBe('"a,""b"""')
  })
})

describe('left out of newsletters', () => {
  it('gives a reason for everyone who is skipped, and none for people who get it', () => {
    const date = '2026-06-01T00:00:00Z'
    const ok = { confirmed_at: date, unsubscribed_at: null, confirmation_sent_at: date }
    expect(leftOutReason(ok)).toBeNull()
    expect(leftOutReason({ ...ok, unsubscribed_at: date })).toMatch(/Unsubscribed/)
    expect(leftOutReason({ ...ok, confirmed_at: null })).toMatch(/confirmation link/)
    expect(leftOutReason({ ...ok, confirmation_sent_at: null })).toMatch(/before email confirmation/)
  })
})

describe('Resend events', () => {
  const id = '7b1c1f5e-6d0f-4a57-9a55-0d6a1c0f3a11'
  const event = (type: string, data = {}) =>
    interpretEvent({ type, data: { email_id: 'e', from: 'KB <n@news.kb.com>', to: ['A <a@x.com>'], tags: { delivery_id: id }, ...data } }, ['KB <hi@kb.com>', 'KB <n@news.kb.com>'])

  it('suppresses on permanent bounces and complaints, not temporary ones', () => {
    expect(event('email.bounced', { bounce: { type: 'Permanent' } })).toMatchObject({ p_suppress_email: 'a@x.com', p_suppress_reason: 'bounced', p_delivery: id })
    expect(event('email.bounced', { bounce: { type: 'Transient' } })).toMatchObject({ p_status: 'bounced', p_suppress_email: null })
    expect(event('email.complained')).toMatchObject({ p_suppress_reason: 'complained' })
  })
  it('never guesses which of several recipients bounced', () => {
    expect(event('email.bounced', { to: ['a@x.com', 'b@x.com'], bounce: { type: 'Permanent' } })).toMatchObject({ p_suppress_email: null })
  })
  it('ignores mail from other businesses on the same Resend account', () => {
    const bounce = { tags: undefined, bounce: { type: 'Permanent' } }
    expect(event('email.bounced', { ...bounce, from: 'Shop <hi@other.com>' })).toBeNull()
    expect(event('email.bounced', { ...bounce, from: undefined })).toBeNull()
    expect(event('email.bounced', { ...bounce, from: 'KB <hi@KB.com>' })).toMatchObject({ p_suppress_email: 'a@x.com' })
  })
  it('ignores other events and malformed tags', () => {
    expect(event('email.opened')).toBeNull()
    expect(event('email.delivered', { tags: { delivery_id: 'x' } })?.p_delivery).toBeNull()
  })
})

it('links to www, because one-click unsubscribe must not redirect', () => {
  expect(newsletterConfig().siteUrl).toBe('https://www.kwamebrathwaite.com')
})
