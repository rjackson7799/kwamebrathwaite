import { z } from 'zod'
import { successResponse } from '@/lib/api/response'
import { rateLimit } from '@/lib/api/rate-limit'
import { EMAIL_CONFIG, resend } from '@/lib/email/client'
import { blocksSchema, findIssueProblems } from '@/lib/newsletter/blocks'
import { newsletterConfig } from '@/lib/newsletter/config'
import { newsletterDb } from '@/lib/newsletter/db'
import { adminRoute, readJson, UserError } from '@/lib/newsletter/http'
import { findPhotoProblems, loadIssue } from '@/lib/newsletter/issues'
import { renderIssue } from '@/lib/newsletter/render'

export const maxDuration = 60

// POST /api/admin/newsletter/issues/:id/test - email this version to one address
export const POST = adminRoute(async (request, { user, params }) => {
  const parsed = z.object({ to: z.string().trim().email().max(255) }).safeParse(await readJson(request))
  if (!parsed.success) throw new UserError('Enter a valid email address.')
  if (!rateLimit(`newsletter-test:${user.id}`, 20, 10 * 60_000).success) {
    throw new UserError('Too many test emails. Wait a few minutes.', 429)
  }

  const issue = await loadIssue(params.id)
  let problems = findIssueProblems(issue)
  if (problems.length === 0) problems = await findPhotoProblems(issue)
  if (problems.length > 0) throw new UserError(problems.join(' '))
  if (!process.env.RESEND_API_KEY) throw new UserError('RESEND_API_KEY is not set, so no email can be sent.')

  const config = newsletterConfig()
  const { html, text } = await renderIssue({
    subject: issue.subject, previewText: issue.preview_text, blocks: blocksSchema.parse(issue.blocks),
    viewUrl: config.siteUrl, unsubscribeUrl: config.siteUrl, isTest: true,
    postalAddress: config.postalAddress, siteUrl: config.siteUrl,
  })
  const { error } = await resend.emails.send({
    from: config.from || EMAIL_CONFIG.from,
    to: parsed.data.to,
    replyTo: config.replyTo,
    subject: `[Test] ${issue.subject}`,
    html,
    text,
  })
  if (error) throw new UserError(`Resend did not accept the test: ${error.message}`, 502)

  // Counts only for the version that was sent, in case it was edited meanwhile.
  const { error: dbError } = await newsletterDb()
    .from('newsletter_issues').update({ tested_revision: issue.revision })
    .eq('id', issue.id).eq('revision', issue.revision)
  if (dbError) throw new Error(dbError.message)
  return successResponse({ tested_revision: issue.revision })
})
