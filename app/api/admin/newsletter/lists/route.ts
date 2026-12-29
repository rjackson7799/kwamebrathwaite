import { z } from 'zod'
import { successResponse } from '@/lib/api/response'
import { logActivity } from '@/lib/api/admin'
import { MAX_CSV_BYTES, parseContacts, type ParsedContacts } from '@/lib/newsletter/csv'
import { newsletterDb } from '@/lib/newsletter/db'
import { adminRoute, readJson, UserError } from '@/lib/newsletter/http'

export const maxDuration = 60

// GET /api/admin/newsletter/lists
export const GET = adminRoute(async () => {
  const { data, error } = await newsletterDb()
    .from('newsletter_lists')
    .select('*, newsletter_list_contacts(count)')
    .is('archived_at', null)
    .order('created_at', { ascending: false })
  if (error) throw new Error(error.message)
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return successResponse(data.map(({ newsletter_list_contacts: c, ...list }: any) => ({
    ...list, contact_count: c?.[0]?.count ?? 0,
  })))
})

const uploadSchema = z.object({
  csv: z.string().min(1, 'Choose a CSV file.').max(MAX_CSV_BYTES, 'The file is larger than 1 MB.'),
  /** true: only report what would be imported. */
  preview: z.boolean(),
  name: z.string().trim().max(200).default(''),
  source_note: z.string().trim().max(2000).default(''),
  consent_note: z.string().trim().max(2000).default(''),
  attested: z.boolean().default(false),
})

// POST /api/admin/newsletter/lists - check a CSV, then import it as a new list
export const POST = adminRoute(async (request, { user }) => {
  const parsed = uploadSchema.safeParse(await readJson(request))
  if (!parsed.success) throw new UserError(parsed.error.issues[0]?.message ?? 'Invalid upload')
  const input = parsed.data

  let result: ParsedContacts
  try {
    result = parseContacts(input.csv)
  } catch (e) {
    throw new UserError(e instanceof Error ? e.message : 'The file could not be read.')
  }

  if (input.preview) {
    return successResponse({
      valid: result.contacts.length,
      invalid: result.invalid.length,
      invalid_examples: result.invalid.slice(0, 10),
      duplicates: result.duplicates,
      no_consent: result.noConsent,
      has_consent_column: result.hasConsentColumn,
      do_not_email: await countSuppressed(result.contacts.map((c) => c.email)),
    })
  }

  if (!input.name || !input.source_note || !input.consent_note) {
    throw new UserError('Fill in the list name, where it came from, and how people agreed.')
  }
  if (!input.attested) throw new UserError('Confirm that everyone in the file agreed to receive news.')
  if (result.contacts.length === 0) throw new UserError('There are no contacts to import.')

  const db = newsletterDb()
  const { data: list, error } = await db.from('newsletter_lists').insert({
    name: input.name, source_note: input.source_note, consent_note: input.consent_note, attested_by: user.id,
  }).select('id').single()
  if (error) throw new Error(error.message)

  for (let i = 0; i < result.contacts.length; i += 500) {
    const { error: insertError } = await db.from('newsletter_list_contacts')
      .insert(result.contacts.slice(i, i + 500).map((c) => ({ ...c, list_id: list.id })))
    if (insertError) {
      // All or nothing: a half-imported list would look complete.
      await db.from('newsletter_lists').delete().eq('id', list.id)
      throw new Error(insertError.message)
    }
  }
  if (user.email) {
    await logActivity(user.email, 'create', 'newsletter_list', list.id, input.name, {
      contacts: result.contacts.length, source_note: input.source_note, consent_note: input.consent_note,
    })
  }
  return successResponse({ id: list.id, imported: result.contacts.length }, undefined, 201)
})

async function countSuppressed(emails: string[]): Promise<number> {
  let total = 0
  for (let i = 0; i < emails.length; i += 100) {
    const { count, error } = await newsletterDb().from('newsletter_suppressions')
      .select('email', { count: 'exact', head: true }).in('email', emails.slice(i, i + 100))
    if (error) throw new Error(error.message)
    total += count ?? 0
  }
  return total
}
