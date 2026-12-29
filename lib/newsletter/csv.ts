import { z } from 'zod'

export const MAX_CSV_BYTES = 1024 * 1024
export const MAX_CSV_ROWS = 5000

/** RFC 4180 parser: quoted fields, escaped quotes, commas and newlines inside quotes. */
export function parseCsv(input: string): string[][] {
  const text = input.replace(/^\uFEFF/, '')
  // Excel in many locales saves "CSV" with semicolons.
  const firstLine = text.split(/\r?\n/, 1)[0] ?? ''
  const delimiter = !firstLine.includes(',') && firstLine.includes(';') ? ';' : ','
  const rows: string[][] = []
  let row: string[] = []
  let field = ''
  let quoted = false
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') { field += '"'; i++ }
      else if (ch === '"') quoted = false
      else field += ch
    } else if (ch === '"' && field === '') quoted = true
    else if (ch === delimiter) { row.push(field); field = '' }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++
      row.push(field); rows.push(row); row = []; field = ''
    } else field += ch
  }
  if (field !== '' || row.length) { row.push(field); rows.push(row) }
  return rows.filter((r) => r.some((c) => c.trim() !== ''))
}

export interface ParsedContacts {
  contacts: { email: string; name: string | null }[]
  invalid: string[]
  duplicates: number
  /** Rows whose consent column does not say yes. */
  noConsent: number
  hasConsentColumn: boolean
}

const EMAIL_HEADERS = ['email', 'e-mail', 'email address', 'e-mail address', 'emailaddress']
const NAME_HEADERS = ['name', 'full name', 'fullname', 'contact', 'contact name']
const CONSENT_HEADERS = ['consent', 'agreed', 'opt in', 'opt-in', 'opted in', 'optin', 'subscribed', 'permission']
const YES = ['yes', 'y', 'true', '1', 'x', 'agreed', 'opted in', 'subscribed']
const emailSchema = z.string().email().max(255)

export function parseContacts(csv: string): ParsedContacts {
  const rows = parseCsv(csv)
  if (rows.length === 0) throw new Error('The file is empty.')

  const header = rows[0].map((h) => h.trim().toLowerCase().replace(/_/g, ' '))
  let emailCol = header.findIndex((h) => EMAIL_HEADERS.includes(h))
  const hasHeader = emailCol !== -1
  if (!hasHeader) {
    emailCol = rows[0].findIndex((c) => emailSchema.safeParse(c.trim().toLowerCase()).success)
    if (emailCol === -1) throw new Error('No email column found. Add a header row with a column named "email".')
  }
  const body = hasHeader ? rows.slice(1) : rows
  if (body.length > MAX_CSV_ROWS) throw new Error(`The file has more than ${MAX_CSV_ROWS} rows.`)

  const col = (names: string[]) => (hasHeader ? header.findIndex((h) => names.includes(h)) : -1)
  const nameCol = col(NAME_HEADERS)
  const firstCol = col(['first name', 'firstname', 'first'])
  const lastCol = col(['last name', 'lastname', 'last', 'surname'])
  const consentCol = col(CONSENT_HEADERS)

  const result: ParsedContacts = {
    contacts: [], invalid: [], duplicates: 0, noConsent: 0, hasConsentColumn: consentCol !== -1,
  }
  const seen = new Set<string>()
  for (const row of body) {
    const email = (row[emailCol] ?? '').trim().toLowerCase()
    if (!emailSchema.safeParse(email).success) { result.invalid.push(email || '(blank)'); continue }
    if (consentCol !== -1 && !YES.includes((row[consentCol] ?? '').trim().toLowerCase())) { result.noConsent++; continue }
    if (seen.has(email)) { result.duplicates++; continue }
    seen.add(email)
    const name = nameCol !== -1
      ? (row[nameCol] ?? '').trim()
      : [firstCol, lastCol].filter((c) => c !== -1).map((c) => (row[c] ?? '').trim()).filter(Boolean).join(' ')
    result.contacts.push({ email, name: name.slice(0, 255) || null })
  }
  return result
}

/** Quotes a value and stops spreadsheet apps from running it as a formula. */
export function toCsvCell(value: string): string {
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe
}
