# Newsletter Module: Design

**Date:** 2026-12-29
**Status:** Reviewed adversarially (15 findings, all addressed below). Approved by Ryan 2026-12-29. Built on `feature/newsletter-module`, not live.
**Handoff:** `2026-12-29-newsletter-module-handoff.md`

## Decisions

| Question | Decision |
|---|---|
| Approach | A: write, send and track in the site admin. Resend only delivers. |
| Who can send | Any admin, after a test email and a final confirmation with the recipient count. |
| Language | English only (assumed). Structure leaves room for translations. |
| Public page | Yes, one per issue, used for "view in browser". |
| Client's list | Upload only the people who agreed to receive news (Ryan, 2026-12-29). Everyone else is left out. Being a past customer or partner is not agreement under Resend's rules. |

## What the client can do

1. Write an issue from blocks: heading, text, photo row (1 to 3), button, exhibition list, divider. Add, reorder, remove.
   Start from blank, a saved template, or any earlier issue (added 2026-12-29 at Ryan's request).
2. Preview it at phone and desktop width, and send a test.
3. Choose the audience: site subscribers, uploaded lists, or both.
4. Send now or schedule, after a final screen.
5. See results: delivered, bounced, complained, unsubscribed, failed.
6. Upload a contact list by CSV, stating where it came from and how those people agreed.
7. Share a signup page (`/newsletter`), so people left off the list have somewhere to join. Today signup is only in the footer.

Not in version 1: automatic translation, open or click tracking, audience targeting, drag-and-drop layout, A/B tests.

## Data

One migration in `docs/migrations/`, run by Ryan in Supabase before deploy. RLS on every table: admin read through `is_admin(auth.uid())`, writes through service-role routes only.

**`newsletter_issues`**: `slug` (unique), `subject`, `preview_text`, `blocks` (jsonb, Zod-validated), `status` (`draft`, `scheduled`, `sending`, `sent`, `needs_attention`), `revision` (bumped on every content edit), `tested_revision`, `audience` (jsonb), `confirmed_count`, `scheduled_for`, `sent_snapshot` (frozen blocks, subject, sender, site URL and rendered HTML), `send_started_at`, `sent_at`, `created_by`.

**`newsletter_lists`**: `name`, `source_note` (required), `consent_note` (required), `attested_by`, `attested_at`, `archived_at`.

**`newsletter_list_contacts`**: `list_id`, `email` (trimmed, lowercased), `name`. Unique on (`list_id`, `email`).

**`newsletter_suppressions`**: `email` (primary key), `reason` (`unsubscribed`, `bounced`, `complained`, `removed_by_admin`), `created_at`. This is the single do-not-email record for newsletters.

**`newsletter_deliveries`**: one row per issue and address. `unsubscribe_token` (unique), `status` (`queued`, `sending`, `sent`, `delivered`, `bounced`, `complained`, `failed`, `skipped`, `unknown`), `first_attempt_at`, `lease_token`, `lease_until`, `resend_email_id`, `error`. Unique on (`issue_id`, `email`), so an address cannot be queued twice for one issue. Issues that have been sent, and their deliveries, cannot be deleted, because unsubscribe links depend on them.

**`newsletter_webhook_events`**: `svix_id` (primary key), to ignore repeats.

### Why a separate suppression table

Today an unsubscribe is a column on the subscriber row, and that record can disappear:
- If someone unsubscribes, then starts signing up again without confirming, `subscribe/route.ts` clears `unsubscribed_at`. The cleanup job then deletes the row, usually that same night, because it goes by the original signup date.
- Deleting a subscriber in the admin deletes the record too.

Either way, an uploaded list could then email someone who opted out. The rules:
- One database function, `newsletter_suppress`, writes the suppression and sets `unsubscribed_at` on any matching subscriber, together. The unsubscribe route, one-click endpoint, webhook and admin delete all use it.
- A database trigger on `newsletter_subscribers` also records a suppression whenever `unsubscribed_at` is set or such a row is deleted. This covers the gap between running the migration and deploying, and any rollback.
- The recipient query excludes suppressed addresses and, separately, any address with `unsubscribed_at` set.
- The admin list, CSV export and dashboard count exclude suppressed addresses.
- Only a completed double opt-in clears an `unsubscribed`, `removed_by_admin` or `bounced` entry. A complaint stays until an admin removes it. Subscribe treats a suppressed address as needing confirmation, so people can come back.
- The cleanup job switches to `confirmation_sent_at`, so returning subscribers get the full 7 days to confirm.

### Who counts as a subscriber

Two existing gaps matter once the site sends bulk email:
- **Signups from before double opt-in (May 21, 2026)** were marked confirmed without confirming, and that period had heavy bot signups. They are excluded by default, and the audience screen shows how many there are. Ryan decides what to do with them once we know the count.
- **The database schema lets the public insert subscriber rows directly**, including ones already marked confirmed. The migration removes that policy. The signup form does not use it. Rows marked confirmed with no confirmation email sent are excluded, which covers both cases.

### Access

Every new database function is revoked from `PUBLIC`, `anon` and `authenticated`, and granted to `service_role` only. Otherwise Supabase would expose the send function publicly.

## Sending

**Before sending.** The send is refused unless: the current revision was test-sent; the audience is not empty; every image and link is valid; and `NEWSLETTER_FROM`, `NEWSLETTER_POSTAL_ADDRESS`, `RESEND_API_KEY` and `RESEND_WEBHOOK_SECRET` are set. Real sends only run when `VERCEL_ENV` is `production`; elsewhere only test sends work.

**Starting (one database function, one transaction).**
1. Lock the issue row. Stop unless it is `draft` or `scheduled`.
2. Check the revision matches the one the admin confirmed.
3. Resolve recipients: confirmed active subscribers plus chosen lists, deduplicated, minus suppressions.
4. Stop if the audience is empty. For "send now", also stop if the count differs from the one the admin confirmed, and ask again. Scheduled issues use the rule under Scheduling.
5. Insert deliveries, freeze the content, set `sending`.

A double click or two admins at once cannot start two sends, because the second finds the status already changed.

**Delivering.** One request per recipient, not Resend's batch call. A batch fails entirely if one address is rejected, and it cannot drop someone who unsubscribes between attempts. At 5 per second (Resend allows 10 across the account), 300 recipients take about a minute.
- A worker claims a delivery with a lease, checks suppressions immediately before every attempt, then sends with the idempotency key `newsletter/<delivery id>`. Results are only saved by the worker holding the current lease.
- A clear rejection, such as an invalid address, is `failed`. A timeout, server error or idempotency conflict is `unknown`, because the email may have gone out.
- `unknown` can be retried with the same key and identical content for 23 hours from the first attempt, whether by a button or automatically. Resend forgets keys after 24 hours, so after that it is never resent. A webhook may still settle it.
- Rate-limit responses wait and retry.
- Each run stops before the function time limit. The issue page continues the send while open and shows "X of Y sent, not finished". A **Resume** button does the same later.
- If a send makes no progress for 10 minutes, it becomes `needs_attention` and the admins are emailed. This is checked by the issue page and by cron.

**Scheduling.** A cron job, `/api/cron/newsletter-send`, starts due issues and resumes interrupted sends. We use our own schedule instead of Resend's so unsubscribes are checked at send time.
- Vercel Pro: runs every 5 minutes; admins pick a date and time.
- Vercel Hobby: cron runs once a day, so scheduling is hidden in version 1. The daily run still catches interrupted sends.
- An issue is not sent, becomes `needs_attention`, and the admins are emailed if a check fails, the audience grew by more than 5% since it was confirmed, or it is over 3 hours late. A smaller audience is fine.
- Times are entered and shown in the admin's own time zone, stored in UTC.
- Editing a scheduled issue returns it to draft.

## Unsubscribe

- Every email has a visible link to the existing unsubscribe page and `List-Unsubscribe` plus `List-Unsubscribe-Post` headers.
- One-click posts go to a new endpoint, `/api/newsletter/one-click/[token]`. It has no per-IP limit, because mail providers send many of these from the same addresses. A GET changes nothing and redirects to the page, so link scanners cannot unsubscribe people.
- Both the page and the endpoint look up tokens in `newsletter_deliveries` and `newsletter_subscribers`, so older welcome emails keep working.
- Today an unknown token still shows "you're unsubscribed". It will instead show a message with a contact address, and be logged.
- Test emails carry a clearly labelled link that does nothing.

## Resend webhooks

`/api/webhooks/resend` verifies the signature on the raw body and matches events by a `delivery_id` tag, so an event that arrives before our own record is saved still matches.
- The event ID, status change and suppression are saved in one transaction. Any error returns a failure so Resend tries again. Otherwise a crash could lose a complaint for good.
- A permanent bounce or complaint on **any** site email adds a newsletter suppression by address. Other email types are not blocked by it.
- `failed` and `suppressed` events are recorded as final results.
- Status only moves forward, so a late event cannot turn "bounced" back into "delivered".

## Content and rendering

- One renderer turns blocks into React Email output and is used for preview, test and send, so they match.
- The public page, `/newsletter/issues/[slug]`, is drawn from the frozen snapshot and has no unsubscribe token or recipient data. It is available once sending starts and returns 404 before that.
- Text blocks pass through `sanitizeHtml()`, with a stricter tag list for email.
- Photos are resized to at most 1200px wide JPEG with `sharp` and stored in a new public `newsletter` bucket, because archive originals are too heavy for email. Alt text is required.
- The exhibition block copies title, venue, city and dates from `exhibitions` when added, and all are editable. Later exhibition edits do not change the issue.
- The editor warns above 100 KB of HTML, where Gmail starts cutting off messages.
- Footer: postal address, why the person is receiving it, view in browser, unsubscribe.

## List upload

Preview first, then import: valid, invalid, duplicate and suppressed counts. 5,000 rows and 1 MB maximum. Only people who agreed belong in the file. If it has a consent column, rows not marked yes are skipped and counted. Source and consent notes are required, along with a checkbox confirming everyone in the file agreed to receive news. The screen states that customers and partners do not qualify by relationship alone. Exported CSVs neutralize cells that begin with `=`, `+`, `-` or `@`.

## Risk that remains

Resend can close an account above 0.08% complaints or 4% bounces. At 300 recipients one complaint is 0.33%. A separate sending domain protects the main domain's reputation, not the account, so contact form replies and Founder's Circle links share this risk. Consent is the real protection. The first send can also go to site subscribers alone, with the uploaded list following once results look clean. A separate Resend account for newsletters would isolate it further, if Resend agrees to that.

## Privacy policy

The published policy only covers newsletters people requested on the site. It needs an update in English, French and Japanese before the first upload: contacts supplied by the archive, names, delivery records, and keeping a minimal do-not-email record after an erasure request. The client should approve the wording.

## Build order

1. Migration, types, suppression changes to the existing routes.
2. Blocks, renderer, editor, preview, test send.
3. Lists and upload.
4. Send function, delivery, webhooks, one-click unsubscribe.
5. Public issue page, `/newsletter` signup page and privacy policy draft.
6. Scheduling, if on Pro.

## Testing

- **Unit:** block validation, rendering, recipient resolution, CSV parsing, webhook status ordering, token handling.
- **Database (test project, never production):** two simultaneous sends start one; suppressed addresses are never queued; lease expiry, timeouts and retries create no duplicates; someone who unsubscribes mid-send is skipped; the resubscribe-then-expire case stays suppressed; the public key cannot call the new functions or insert subscribers.
- **Before the first real send:** an end-to-end run with Resend's test addresses for delivered, bounced, complained and suppressed, then inbox checks in Gmail, Outlook and Apple Mail.

## Needed from Ryan or the client

Vercel plan (Pro or Hobby); a decision on pre-May 2026 signups once we have the count; DNS records for the sending domain; postal address; running the migration; setting the environment variables and creating the webhook in Resend; Vol. 1 links and photos.
