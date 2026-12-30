import { z } from 'zod'
import { DEFAULT_FONTS, FONT_IDS, type FontPair } from './fonts'

const webUrl = z.string().trim().max(2000)
  .refine((v) => {
    try {
      return ['http:', 'https:'].includes(new URL(v).protocol)
    } catch {
      return false
    }
  }, 'Enter a full web address starting with https://')

const id = z.string().min(1).max(64)

export const photoSchema = z.object({
  url: webUrl,
  alt: z.string().trim().min(1, 'Describe the photo for people who cannot see it').max(300),
  caption: z.string().trim().max(300).default(''),
  link: z.union([webUrl, z.literal('')]).default(''),
})

export const exhibitionItemSchema = z.object({
  title: z.string().trim().min(1, 'Exhibition title is required').max(300),
  venue: z.string().trim().max(300).default(''),
  city: z.string().trim().max(200).default(''),
  dates: z.string().trim().max(200).default(''),
  note: z.string().trim().max(500).default(''),
  link: z.union([webUrl, z.literal('')]).default(''),
})

export const blockSchema = z.discriminatedUnion('type', [
  z.object({ id, type: z.literal('heading'), text: z.string().trim().min(1, 'Heading is empty').max(200) }),
  z.object({ id, type: z.literal('text'), html: z.string().max(50_000) }),
  z.object({
    id,
    type: z.literal('photos'),
    photos: z.array(photoSchema).min(1, 'Add a photo').max(3),
    // Missing on issues made before these could be chosen: full width.
    size: z.enum(['small', 'medium', 'full']).optional(),
    align: z.enum(['left', 'center', 'right']).optional(),
  }),
  z.object({
    id,
    type: z.literal('button'),
    label: z.string().trim().min(1, 'Button text is empty').max(80),
    url: webUrl,
  }),
  z.object({
    id,
    type: z.literal('exhibitions'),
    title: z.string().trim().max(200).default(''),
    items: z.array(exhibitionItemSchema).min(1, 'Add an exhibition').max(50),
  }),
  z.object({ id, type: z.literal('divider') }),
  // Not a visible block: the issue's fonts. Kept with the blocks so that copies,
  // templates and the "needs a new test" check cover it.
  z.object({
    id,
    type: z.literal('style'),
    headingFont: z.enum(FONT_IDS).catch(DEFAULT_FONTS.headingFont),
    textFont: z.enum(FONT_IDS).catch(DEFAULT_FONTS.textFont),
  }),
])

export type NewsletterBlock = z.infer<typeof blockSchema>
export type ContentBlock = Exclude<NewsletterBlock, { type: 'style' }>
export type PhotosBlock = Extract<NewsletterBlock, { type: 'photos' }>
export type NewsletterPhoto = z.infer<typeof photoSchema>
export type ExhibitionItem = z.infer<typeof exhibitionItemSchema>

export const blocksSchema = z.array(blockSchema).max(100)

export const PHOTO_WIDTHS = { small: 0.5, medium: 0.75, full: 1 }

/** Separates an issue's fonts from the blocks people see. */
export function splitBlocks(blocks: NewsletterBlock[]): { fonts: FontPair; content: ContentBlock[] } {
  const style = blocks.find((b) => b.type === 'style')
  return {
    fonts: style ? { headingFont: style.headingFont, textFont: style.textFont } : DEFAULT_FONTS,
    content: blocks.filter((b): b is ContentBlock => b.type !== 'style'),
  }
}

export function joinBlocks(fonts: FontPair, content: ContentBlock[]): NewsletterBlock[] {
  return [{ id: 'style', type: 'style', ...fonts }, ...content]
}

/** Drafts may be incomplete; only the overall shape is enforced on save. */
export const draftBlocksSchema = z.array(
  z.looseObject({
    id,
    type: z.enum(['heading', 'text', 'photos', 'button', 'exhibitions', 'divider', 'style']),
  })
).max(100)

const BLOCK_NAMES: Record<string, string> = {
  heading: 'Heading', text: 'Text', photos: 'Photos', button: 'Button',
  exhibitions: 'Exhibitions', divider: 'Divider',
}

/** Problems that stop an issue from being tested or sent, in plain words. */
export function findIssueProblems(issue: { subject: string; blocks: unknown }): string[] {
  const problems: string[] = []
  if (!issue.subject.trim()) problems.push('Add a subject line.')
  const blocks = Array.isArray(issue.blocks) ? issue.blocks.filter((b) => b?.type !== 'style') : []
  if (blocks.length === 0) problems.push('Add at least one block.')
  blocks.forEach((block, index) => {
    const parsed = blockSchema.safeParse(block)
    if (!parsed.success) {
      const name = BLOCK_NAMES[(block as { type?: string })?.type ?? ''] ?? 'Block'
      problems.push(`${name} (block ${index + 1}): ${parsed.error.issues[0]?.message ?? 'incomplete'}`)
    } else if (parsed.data.type === 'text' && !parsed.data.html.replace(/<[^>]*>|&nbsp;/g, '').trim()) {
      problems.push(`Text (block ${index + 1}): it is empty.`)
    }
  })
  return problems
}
