import { z } from 'zod'
import { newsletterDb } from './db'
import { UserError } from './http'
import type { NewsletterIssue } from './types'

export async function loadIssue(id: string): Promise<NewsletterIssue> {
  if (!z.string().uuid().safeParse(id).success) throw new UserError('Issue not found', 404, 'NOT_FOUND')
  const { data, error } = await newsletterDb().from('newsletter_issues').select('*').eq('id', id).maybeSingle()
  if (error) throw new Error(error.message)
  if (!data) throw new UserError('Issue not found', 404, 'NOT_FOUND')
  return data as NewsletterIssue
}

export function slugify(value: string): string {
  return value.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80).replace(/-+$/, '') || 'issue'
}

export const audienceSchema = z.object({
  subscribers: z.boolean(),
  list_ids: z.array(z.string().uuid()).max(50),
})

/** Every photo must be in our own public storage and actually load. */
export async function findPhotoProblems(issue: NewsletterIssue): Promise<string[]> {
  const base = `${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/`
  const urls = issue.blocks.flatMap((b) => (b.type === 'photos' ? b.photos.map((p) => p.url) : []))
  const results = await Promise.all(urls.map(async (url, i) => {
    if (!url.startsWith(base)) return `Photo ${i + 1} is not in the media library.`
    try {
      const res = await fetch(url, { cache: 'no-store', method: 'HEAD', signal: AbortSignal.timeout(8000) })
      return res.ok ? null : `Photo ${i + 1} could not be loaded.`
    } catch {
      return `Photo ${i + 1} could not be loaded.`
    }
  }))
  return results.filter((r): r is string => r !== null)
}
