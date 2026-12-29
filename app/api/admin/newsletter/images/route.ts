import sharp from 'sharp'
import { z } from 'zod'
import { successResponse } from '@/lib/api/response'
import { createAdminClient } from '@/lib/supabase/server'
import { adminRoute, readJson, UserError } from '@/lib/newsletter/http'

export const maxDuration = 60

const MAX_SOURCE_BYTES = 60 * 1024 * 1024

// POST /api/admin/newsletter/images - make an email-sized copy of a library photo
export const POST = adminRoute(async (request) => {
  const parsed = z.object({ url: z.string().url() }).safeParse(await readJson(request))
  const base = `${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/`
  // Only our own storage: this route fetches whatever it is given.
  if (!parsed.success || !parsed.data.url.startsWith(base)) {
    throw new UserError('Choose a photo from the media library.')
  }
  const res = await fetch(parsed.data.url, { cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(30_000) })
  if (!res.ok) throw new UserError('That photo could not be loaded.')
  if (Number(res.headers.get('content-length') ?? 0) > MAX_SOURCE_BYTES) throw new UserError('That photo is too large.')

  let output: Buffer
  try {
    output = await sharp(Buffer.from(await res.arrayBuffer()))
      .rotate()
      .resize({ width: 1200, withoutEnlargement: true })
      .flatten({ background: '#ffffff' })
      .jpeg({ quality: 80, mozjpeg: true })
      .toBuffer()
  } catch {
    throw new UserError('That file is not a photo we can use. Try a JPEG or PNG.')
  }

  const storage = createAdminClient().storage.from('newsletter')
  const path = `email-${crypto.randomUUID()}.jpg`
  const { error } = await storage.upload(path, output, { contentType: 'image/jpeg', cacheControl: '31536000' })
  if (error) throw new Error(error.message)
  return successResponse({ url: storage.getPublicUrl(path).data.publicUrl, bytes: output.length })
})
