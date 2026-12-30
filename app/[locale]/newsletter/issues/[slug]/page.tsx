import { cache } from 'react'
import { notFound } from 'next/navigation'
import { getLocale, getTranslations } from 'next-intl/server'
import Link from 'next/link'
import type { Metadata } from 'next'
import { PHOTO_WIDTHS, splitBlocks, type ContentBlock } from '@/lib/newsletter/blocks'
import { newsletterConfig } from '@/lib/newsletter/config'
import { newsletterDb } from '@/lib/newsletter/db'
import { FONT_SPECS, fontFaceCss, fontStack } from '@/lib/newsletter/fonts'
import type { IssueSnapshot } from '@/lib/newsletter/types'
import { sanitizeHtml } from '@/lib/utils/sanitize-html'

export const dynamic = 'force-dynamic'

type Props = { params: Promise<{ slug: string }> }

/**
 * Only the frozen snapshot is read, which exists once sending starts, so a
 * draft can never be opened here. Nothing about recipients is loaded.
 */
const loadIssue = cache(async (slug: string) => {
  const { data, error } = await newsletterDb()
    .from('newsletter_issues').select('sent_snapshot, send_started_at')
    .eq('slug', slug).not('send_started_at', 'is', null).maybeSingle()
  if (error) throw new Error(error.message)
  if (!data?.sent_snapshot) return null
  const { subject, previewText, blocks } = data.sent_snapshot as IssueSnapshot
  return { subject, previewText, blocks, date: data.send_started_at as string }
})

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params
  const issue = await loadIssue(slug)
  if (!issue) return { robots: { index: false } }
  const image = issue.blocks.flatMap((b) => (b.type === 'photos' ? b.photos : []))[0]?.url
  return {
    title: issue.subject,
    description: issue.previewText || undefined,
    // Issues are English only, so every locale points at one address.
    alternates: { canonical: `${newsletterConfig().siteUrl}/newsletter/issues/${slug}` },
    openGraph: {
      title: issue.subject, description: issue.previewText || undefined, type: 'article',
      ...(image ? { images: [image] } : {}),
    },
  }
}

export default async function NewsletterIssuePage({ params }: Props) {
  const { slug } = await params
  const issue = await loadIssue(slug)
  if (!issue) notFound()
  const locale = await getLocale()
  const t = await getTranslations('newsletterIssue')
  const { fonts, content } = splitBlocks(issue.blocks)
  const heading = { fontFamily: fontStack(fonts.headingFont), fontWeight: FONT_SPECS[fonts.headingFont].heading }

  return (
    <div className="container-page section-spacing">
      <article lang="en" className="max-w-2xl mx-auto py-12 md:py-20" style={{ fontFamily: fontStack(fonts.textFont) }}>
        <style dangerouslySetInnerHTML={{ __html: fontFaceCss(fonts) }} />
        <p className="text-sm text-gray-meta mb-4">
          <time dateTime={issue.date}>
            {new Date(issue.date).toLocaleDateString('en-US', { dateStyle: 'long', timeZone: 'America/New_York' })}
          </time>
        </p>
        <h1 style={heading} className="text-4xl md:text-5xl leading-tight mb-10 text-black dark:text-[#F0F0F0]">
          {issue.subject}
        </h1>
        <div className="space-y-8">
          {content.map((block) => <PublicBlock key={block.id} block={block} heading={heading} />)}
        </div>
        <p className="mt-16 pt-8 border-t border-gray-light dark:border-[#333333]" lang={locale}>
          <Link href={locale === 'en' ? '/newsletter' : `/${locale}/newsletter`} className="underline underline-offset-4 text-black dark:text-[#F0F0F0]">
            {t('subscribe')}
          </Link>
        </p>
      </article>
    </div>
  )
}

const HEADING = 'text-2xl md:text-3xl text-black dark:text-[#F0F0F0]'

function PublicBlock({ block, heading }: { block: ContentBlock; heading: React.CSSProperties }) {
  switch (block.type) {
    case 'heading':
      return <h2 style={heading} className={HEADING}>{block.text}</h2>
    case 'text':
      return (
        <div
          className="space-y-4 text-lg leading-[1.8] text-gray-body dark:text-[#C0C0C0] [&_a]:underline [&_ul]:list-disc [&_ul]:pl-6 [&_ol]:list-decimal [&_ol]:pl-6"
          dangerouslySetInnerHTML={{ __html: sanitizeHtml(block.html) }}
        />
      )
    case 'photos':
      return (
        <div
          className={`grid gap-4 ${['', '', 'sm:grid-cols-2', 'sm:grid-cols-3'][block.photos.length]} ${
            { left: 'mr-auto', center: 'mx-auto', right: 'ml-auto' }[block.align ?? 'center']}`}
          style={{ width: `${PHOTO_WIDTHS[block.size ?? 'full'] * 100}%` }}
        >
          {block.photos.map((photo) => {
            // Already resized for email, so it does not need the image optimizer.
            // eslint-disable-next-line @next/next/no-img-element
            const img = <img src={photo.url} alt={photo.alt} className="w-full h-auto" />
            return (
              <figure key={photo.url}>
                {photo.link ? <a href={photo.link}>{img}</a> : img}
                {photo.caption && <figcaption className="mt-2 text-sm text-gray-meta">{photo.caption}</figcaption>}
              </figure>
            )
          })}
        </div>
      )
    case 'button':
      return (
        <a href={block.url} className="inline-block bg-black text-white dark:bg-[#F0F0F0] dark:text-black px-8 py-3 hover:opacity-80">
          {block.label}
        </a>
      )
    case 'exhibitions':
      return (
        <section>
          {block.title && <h2 style={heading} className={`${HEADING} mb-4`}>{block.title}</h2>}
          <ul className="divide-y divide-gray-light dark:divide-[#333333]">
            {block.items.map((item, i) => (
              <li key={i} className="py-4 text-gray-body dark:text-[#C0C0C0]">
                <p className="text-lg text-black dark:text-[#F0F0F0]">
                  {item.link ? <a href={item.link} className="underline underline-offset-4">{item.title}</a> : item.title}
                </p>
                {(item.venue || item.city) && <p>{[item.venue, item.city].filter(Boolean).join(', ')}</p>}
                {item.dates && <p>{item.dates}</p>}
                {item.note && <p>{item.note}</p>}
              </li>
            ))}
          </ul>
        </section>
      )
    case 'divider':
      return <hr className="border-gray-light dark:border-[#333333]" />
  }
}
