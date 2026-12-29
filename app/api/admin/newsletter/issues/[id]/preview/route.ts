import { successResponse } from '@/lib/api/response'
import { blockSchema, type NewsletterBlock } from '@/lib/newsletter/blocks'
import { newsletterConfig } from '@/lib/newsletter/config'
import { adminRoute } from '@/lib/newsletter/http'
import { loadIssue } from '@/lib/newsletter/issues'
import { renderIssue } from '@/lib/newsletter/render'

// GET /api/admin/newsletter/issues/:id/preview - the email as it will look
export const GET = adminRoute(async (_request, { params }) => {
  const issue = await loadIssue(params.id)
  const config = newsletterConfig()
  // Half-finished blocks are left out instead of breaking the preview.
  const blocks = issue.blocks
    .map((b) => blockSchema.safeParse(b))
    .flatMap((r): NewsletterBlock[] => (r.success ? [r.data] : []))
  const { html } = await renderIssue({
    subject: issue.subject, previewText: issue.preview_text, blocks,
    viewUrl: '#', unsubscribeUrl: '#', postalAddress: config.postalAddress, siteUrl: config.siteUrl,
  })
  return successResponse({ html, bytes: Buffer.byteLength(html), skipped: issue.blocks.length - blocks.length })
})
