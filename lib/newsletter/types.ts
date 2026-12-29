import type { NewsletterBlock } from './blocks'

export type IssueStatus = 'draft' | 'scheduled' | 'sending' | 'sent' | 'needs_attention'

export interface NewsletterAudience {
  subscribers: boolean
  list_ids: string[]
}

/** Everything needed to rebuild the exact same email on a retry. */
export interface IssueSnapshot {
  subject: string
  previewText: string
  blocks: NewsletterBlock[]
  from: string
  replyTo: string
  siteUrl: string
  /** Rendered once; UNSUBSCRIBE_PLACEHOLDER is replaced per recipient. */
  html: string
  text: string
}

export interface NewsletterIssue {
  id: string
  slug: string
  subject: string
  preview_text: string
  blocks: NewsletterBlock[]
  status: IssueStatus
  attention_reason: string | null
  revision: number
  tested_revision: number | null
  audience: NewsletterAudience
  confirmed_count: number | null
  scheduled_for: string | null
  sent_snapshot: IssueSnapshot | null
  send_started_at: string | null
  last_progress_at: string | null
  sent_at: string | null
  created_at: string
  updated_at: string
}

export interface NewsletterTemplate {
  id: string
  name: string
  subject: string
  created_at: string
}

export interface NewsletterList {
  id: string
  name: string
  source_note: string
  consent_note: string
  attested_at: string
  archived_at: string | null
  contact_count?: number
}

export interface AudienceSummary {
  total: number
  subscribers: number
  unverified_subscribers: number
}

export type IssueResults = Partial<Record<
  'queued' | 'sending' | 'sent' | 'delivered' | 'bounced' | 'complained' |
  'failed' | 'suppressed' | 'skipped' | 'unknown', number
>> & { total: number; unsubscribed: number }

/** What GET /api/admin/newsletter/issues/:id returns. */
export interface IssueDetail {
  issue: Omit<NewsletterIssue, 'sent_snapshot'>
  audience: AudienceSummary
  results: IssueResults | null
  exceptions: { email: string; status: string; error: string | null }[]
  problems: string[]
  blockers: string[]
}
