-- ============================================================================
-- Newsletter module: issues, lists, do-not-email record, deliveries, webhooks
-- ============================================================================
-- Design: docs/superpowers/specs/2026-12-29-newsletter-module-design.md
--
-- Run via: Supabase SQL editor, BEFORE deploying the module's code. The code
-- that is live today keeps working after this runs.
--
-- Depends on: newsletter_subscribers (+ 2026-04-09 and 2026-05-21 migrations),
--             admins + is_admin(uuid), update_updated_at_column().
--
-- Every function here is callable by service_role only. Supabase exposes public
-- functions over REST, so without the REVOKEs anyone could start a send.
-- lib/supabase/types.ts is not regenerated (it holds hand-written types).
-- ============================================================================

BEGIN;

-- ---------------------------------------------------------------------------
-- 1. Tables
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS newsletter_issues (
  id               uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
  slug             text NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  subject          text NOT NULL,
  preview_text     text NOT NULL DEFAULT '',
  blocks           jsonb NOT NULL DEFAULT '[]'::jsonb,
  status           text NOT NULL DEFAULT 'draft'
                   CHECK (status IN ('draft','scheduled','sending','sent','needs_attention')),
  attention_reason text,
  revision         integer NOT NULL DEFAULT 1,
  tested_revision  integer,
  audience         jsonb NOT NULL DEFAULT '{"subscribers": true, "list_ids": []}'::jsonb,
  confirmed_count  integer,
  scheduled_for    timestamptz,
  sent_snapshot    jsonb,
  send_started_at  timestamptz,
  last_progress_at timestamptz,
  sent_at          timestamptz,
  created_by       uuid REFERENCES admins(user_id) ON DELETE SET NULL,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now()
);

-- Reusable content only. Nothing here can be sent.
CREATE TABLE IF NOT EXISTS newsletter_templates (
  id           uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
  name         text NOT NULL UNIQUE,
  subject      text NOT NULL DEFAULT '',
  preview_text text NOT NULL DEFAULT '',
  blocks       jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_by   uuid REFERENCES admins(user_id) ON DELETE SET NULL,
  created_at   timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS newsletter_lists (
  id           uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
  name         text NOT NULL,
  source_note  text NOT NULL CHECK (length(trim(source_note)) > 0),
  consent_note text NOT NULL CHECK (length(trim(consent_note)) > 0),
  attested_by  uuid REFERENCES admins(user_id) ON DELETE SET NULL,
  attested_at  timestamptz NOT NULL DEFAULT now(),
  archived_at  timestamptz,
  created_at   timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS newsletter_list_contacts (
  id         uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
  list_id    uuid NOT NULL REFERENCES newsletter_lists(id) ON DELETE CASCADE,
  email      text NOT NULL CHECK (email = lower(trim(email))),
  name       text,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (list_id, email)
);
CREATE INDEX IF NOT EXISTS newsletter_list_contacts_email_idx ON newsletter_list_contacts(email);

CREATE TABLE IF NOT EXISTS newsletter_suppressions (
  email      text PRIMARY KEY CHECK (email = lower(trim(email))),
  reason     text NOT NULL CHECK (reason IN ('unsubscribed','bounced','complained','removed_by_admin')),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS newsletter_deliveries (
  id                uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
  issue_id          uuid NOT NULL REFERENCES newsletter_issues(id) ON DELETE RESTRICT,
  email             text NOT NULL,
  unsubscribe_token uuid NOT NULL UNIQUE DEFAULT gen_random_uuid(),
  status            text NOT NULL DEFAULT 'queued'
                    CHECK (status IN ('queued','sending','sent','delivered','bounced','complained',
                                      'failed','suppressed','skipped','unknown')),
  -- True once an attempt ended without a clear answer. The email may have gone
  -- out, so this row may only be retried with the SAME idempotency key.
  maybe_sent        boolean NOT NULL DEFAULT false,
  key_generation    integer NOT NULL DEFAULT 1,
  attempts          integer NOT NULL DEFAULT 0,
  first_attempt_at  timestamptz,
  next_attempt_at   timestamptz NOT NULL DEFAULT now(),
  lease_token       uuid,
  lease_until       timestamptz,
  resend_email_id   text,
  error             text,
  unsubscribed_at   timestamptz,
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now(),
  UNIQUE (issue_id, email)
);
CREATE INDEX IF NOT EXISTS newsletter_deliveries_issue_status_idx ON newsletter_deliveries(issue_id, status);
CREATE INDEX IF NOT EXISTS newsletter_deliveries_resend_idx ON newsletter_deliveries(resend_email_id);

CREATE TABLE IF NOT EXISTS newsletter_webhook_events (
  svix_id     text PRIMARY KEY,
  event_type  text NOT NULL,
  received_at timestamptz NOT NULL DEFAULT now()
);

DROP TRIGGER IF EXISTS update_newsletter_issues_updated_at ON newsletter_issues;
CREATE TRIGGER update_newsletter_issues_updated_at BEFORE UPDATE ON newsletter_issues
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
DROP TRIGGER IF EXISTS update_newsletter_deliveries_updated_at ON newsletter_deliveries;
CREATE TRIGGER update_newsletter_deliveries_updated_at BEFORE UPDATE ON newsletter_deliveries
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

-- RLS: admins read; all writes go through service-role routes.
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['newsletter_issues','newsletter_templates','newsletter_lists','newsletter_list_contacts',
                           'newsletter_suppressions','newsletter_deliveries','newsletter_webhook_events']
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL ON public.%I FROM anon, authenticated', t);
    EXECUTE format('GRANT SELECT ON public.%I TO authenticated', t);
    EXECUTE format('GRANT ALL ON public.%I TO service_role', t);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', t || '_admin_select', t);
    EXECUTE format('CREATE POLICY %I ON public.%I FOR SELECT USING (public.is_admin(auth.uid()))',
                   t || '_admin_select', t);
  END LOOP;
END $$;

-- ---------------------------------------------------------------------------
-- 2. Close direct public writes to newsletter_subscribers
-- ---------------------------------------------------------------------------
-- The public key could insert rows already marked confirmed, bypassing double
-- opt-in. Every site route writes with the service role, so nothing needs this.

DROP POLICY IF EXISTS "Public can subscribe to newsletter" ON newsletter_subscribers;
REVOKE INSERT, UPDATE, DELETE ON newsletter_subscribers FROM anon, authenticated;

-- ---------------------------------------------------------------------------
-- 3. Do-not-email record
-- ---------------------------------------------------------------------------

-- Safety net: catches unsubscribes written by code that does not know about
-- newsletter_suppressions (the gap before deploy, or a rollback).
CREATE OR REPLACE FUNCTION public.newsletter_record_unsubscribe()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.unsubscribed_at IS NOT NULL THEN
      INSERT INTO newsletter_suppressions(email, reason)
      VALUES (lower(trim(OLD.email)), 'unsubscribed') ON CONFLICT DO NOTHING;
    END IF;
    RETURN OLD;
  END IF;
  IF NEW.unsubscribed_at IS NOT NULL THEN
    INSERT INTO newsletter_suppressions(email, reason)
    VALUES (lower(trim(NEW.email)), 'unsubscribed') ON CONFLICT DO NOTHING;
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS newsletter_subscribers_record_unsubscribe ON newsletter_subscribers;
CREATE TRIGGER newsletter_subscribers_record_unsubscribe
  AFTER INSERT OR DELETE OR UPDATE OF unsubscribed_at ON newsletter_subscribers
  FOR EACH ROW EXECUTE FUNCTION public.newsletter_record_unsubscribe();

INSERT INTO newsletter_suppressions(email, reason, created_at)
SELECT lower(trim(email)), 'unsubscribed', min(unsubscribed_at)
  FROM newsletter_subscribers WHERE unsubscribed_at IS NOT NULL
 GROUP BY 1
ON CONFLICT DO NOTHING;

CREATE OR REPLACE FUNCTION public.newsletter_suppress(p_email text, p_reason text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_email text := lower(trim(p_email));
BEGIN
  INSERT INTO newsletter_suppressions(email, reason) VALUES (v_email, p_reason)
  ON CONFLICT (email) DO UPDATE SET reason = EXCLUDED.reason
    WHERE EXCLUDED.reason = 'complained';   -- a complaint outranks everything
  UPDATE newsletter_subscribers SET unsubscribed_at = now()
   WHERE lower(trim(email)) = v_email AND unsubscribed_at IS NULL;
END $$;

-- Works for tokens in issues and in older welcome emails.
CREATE OR REPLACE FUNCTION public.newsletter_unsubscribe(p_token uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_email text;
BEGIN
  UPDATE newsletter_deliveries SET unsubscribed_at = COALESCE(unsubscribed_at, now())
   WHERE unsubscribe_token = p_token RETURNING email INTO v_email;
  IF v_email IS NULL THEN
    SELECT email INTO v_email FROM newsletter_subscribers WHERE unsubscribe_token = p_token;
  END IF;
  IF v_email IS NULL THEN RETURN false; END IF;
  PERFORM newsletter_suppress(v_email, 'unsubscribed');
  RETURN true;
END $$;

-- Completing double opt-in is the only self-service way off the do-not-email
-- record, and never clears a spam complaint.
CREATE OR REPLACE FUNCTION public.newsletter_confirm(p_token uuid)
RETURNS TABLE (id uuid, email text, locale text, unsubscribe_token uuid)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
#variable_conflict use_column
DECLARE v_email text;
BEGIN
  SELECT lower(trim(s.email)) INTO v_email FROM newsletter_subscribers s
   WHERE s.confirmation_token = p_token AND s.confirmed_at IS NULL FOR UPDATE;
  IF v_email IS NULL OR EXISTS (
    SELECT 1 FROM newsletter_suppressions x WHERE x.email = v_email AND x.reason = 'complained'
  ) THEN RETURN; END IF;

  DELETE FROM newsletter_suppressions x WHERE x.email = v_email;
  RETURN QUERY
    UPDATE newsletter_subscribers s SET confirmed_at = now(), unsubscribed_at = NULL
     WHERE s.confirmation_token = p_token
    RETURNING s.id, s.email::text, s.locale::text, s.unsubscribe_token;
END $$;

-- ---------------------------------------------------------------------------
-- 4. Audience
-- ---------------------------------------------------------------------------

-- confirmation_sent_at IS NOT NULL leaves out rows marked confirmed without a
-- confirmation email: signups from before double opt-in (2026-05-21).
CREATE OR REPLACE FUNCTION public.newsletter_audience(p_audience jsonb)
RETURNS TABLE (email text) LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  WITH candidates AS (
    SELECT lower(trim(s.email)) AS email FROM newsletter_subscribers s
     WHERE COALESCE((p_audience->>'subscribers')::boolean, false)
       AND s.confirmed_at IS NOT NULL AND s.unsubscribed_at IS NULL
       AND s.confirmation_sent_at IS NOT NULL
    UNION
    SELECT c.email FROM newsletter_list_contacts c
      JOIN newsletter_lists l ON l.id = c.list_id AND l.archived_at IS NULL
     WHERE l.id::text IN (SELECT jsonb_array_elements_text(COALESCE(p_audience->'list_ids', '[]'::jsonb)))
  )
  SELECT c.email FROM candidates c
   WHERE NOT EXISTS (SELECT 1 FROM newsletter_suppressions x WHERE x.email = c.email)
     AND NOT EXISTS (SELECT 1 FROM newsletter_subscribers u
                      WHERE lower(trim(u.email)) = c.email AND u.unsubscribed_at IS NOT NULL);
$$;

CREATE OR REPLACE FUNCTION public.newsletter_audience_summary(p_audience jsonb)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT jsonb_build_object(
    'total', (SELECT count(*) FROM newsletter_audience(p_audience)),
    'subscribers', (SELECT count(*) FROM newsletter_audience('{"subscribers": true}'::jsonb)),
    'unverified_subscribers', (SELECT count(*) FROM newsletter_subscribers
       WHERE confirmed_at IS NOT NULL AND unsubscribed_at IS NULL AND confirmation_sent_at IS NULL)
  );
$$;

-- ---------------------------------------------------------------------------
-- 5. Sending
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.newsletter_start_send(
  p_issue uuid, p_revision integer, p_audience jsonb, p_expected_count integer,
  p_actor uuid, p_snapshot jsonb, p_scheduled boolean
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_issue newsletter_issues%ROWTYPE; v_count integer;
BEGIN
  SELECT * INTO v_issue FROM newsletter_issues WHERE id = p_issue FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'code', 'NOT_FOUND'); END IF;

  IF p_scheduled THEN
    IF v_issue.status <> 'scheduled' OR v_issue.scheduled_for > now() THEN
      RETURN jsonb_build_object('ok', false, 'code', 'NOT_DUE');
    END IF;
  ELSE
    IF v_issue.status <> 'draft' THEN
      RETURN jsonb_build_object('ok', false, 'code', 'ALREADY_STARTED');
    END IF;
    IF NOT COALESCE(is_admin(p_actor), false) THEN
      RETURN jsonb_build_object('ok', false, 'code', 'NOT_ADMIN');
    END IF;
  END IF;

  IF v_issue.revision <> p_revision OR v_issue.audience IS DISTINCT FROM p_audience THEN
    RETURN jsonb_build_object('ok', false, 'code', 'CHANGED');
  END IF;
  IF v_issue.tested_revision IS DISTINCT FROM v_issue.revision THEN
    RETURN jsonb_build_object('ok', false, 'code', 'NOT_TESTED');
  END IF;

  INSERT INTO newsletter_deliveries(issue_id, email)
  SELECT p_issue, a.email FROM newsletter_audience(v_issue.audience) a;
  GET DIAGNOSTICS v_count = ROW_COUNT;

  IF v_count = 0
     OR (NOT p_scheduled AND v_count IS DISTINCT FROM p_expected_count)
     OR (p_scheduled AND v_count > ceil(COALESCE(v_issue.confirmed_count, 0) * 1.05)) THEN
    DELETE FROM newsletter_deliveries WHERE issue_id = p_issue;
    RETURN jsonb_build_object('ok', false, 'count', v_count,
      'code', CASE WHEN v_count = 0 THEN 'EMPTY' ELSE 'COUNT_CHANGED' END);
  END IF;

  UPDATE newsletter_issues
     SET status = 'sending', sent_snapshot = p_snapshot, send_started_at = now(),
         last_progress_at = now(), confirmed_count = v_count, attention_reason = NULL
   WHERE id = p_issue;
  RETURN jsonb_build_object('ok', true, 'code', 'STARTED', 'count', v_count);
END $$;

-- Hands out a few deliveries at a time, re-checking the do-not-email record
-- each time. Resend forgets idempotency keys after 24h, so anything that may
-- have gone out is never handed out again 23h after its first attempt.
CREATE OR REPLACE FUNCTION public.newsletter_claim(p_issue uuid, p_limit integer)
RETURNS TABLE (id uuid, email text, unsubscribe_token uuid, idempotency_key text, lease_token uuid)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
#variable_conflict use_column
BEGIN
  PERFORM 1 FROM newsletter_issues i WHERE i.id = p_issue AND i.status = 'sending';
  IF NOT FOUND THEN RETURN; END IF;

  -- A worker died mid-send: the email may have gone out.
  UPDATE newsletter_deliveries d SET status = 'unknown', maybe_sent = true, lease_token = NULL,
         error = COALESCE(d.error, 'Interrupted while sending')
   WHERE d.issue_id = p_issue AND d.status = 'sending' AND d.lease_until < now();

  UPDATE newsletter_deliveries d SET status = 'skipped', error = 'On the do-not-email list'
   WHERE d.issue_id = p_issue AND d.status = 'queued'
     AND EXISTS (SELECT 1 FROM newsletter_suppressions x WHERE x.email = d.email);

  RETURN QUERY
  WITH picked AS (
    SELECT d.id FROM newsletter_deliveries d
     WHERE d.issue_id = p_issue AND d.next_attempt_at <= now() AND d.attempts < 8
       AND (d.status = 'queued'
            OR (d.status = 'unknown' AND d.first_attempt_at > now() - interval '23 hours'))
       AND NOT EXISTS (SELECT 1 FROM newsletter_suppressions x WHERE x.email = d.email)
     ORDER BY d.created_at, d.id
     LIMIT p_limit FOR UPDATE SKIP LOCKED
  )
  UPDATE newsletter_deliveries d
     SET status = 'sending', attempts = d.attempts + 1,
         first_attempt_at = COALESCE(d.first_attempt_at, now()),
         lease_token = gen_random_uuid(), lease_until = now() + interval '2 minutes'
    FROM picked WHERE d.id = picked.id
  RETURNING d.id, d.email, d.unsubscribe_token,
            'newsletter/' || d.id || '/' || d.key_generation, d.lease_token;
END $$;

-- p_outcome: sent | rejected (definitely not sent) | unknown | wait (rate
-- limited or paused: definitely not sent this time, try later).
CREATE OR REPLACE FUNCTION public.newsletter_finish(
  p_id uuid, p_lease uuid, p_outcome text, p_resend_id text, p_error text
) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE d newsletter_deliveries%ROWTYPE;
BEGIN
  SELECT * INTO d FROM newsletter_deliveries WHERE id = p_id FOR UPDATE;
  IF NOT FOUND OR d.lease_token IS DISTINCT FROM p_lease THEN RETURN; END IF;

  UPDATE newsletter_deliveries SET
    lease_token = NULL, lease_until = NULL,
    resend_email_id = COALESCE(p_resend_id, d.resend_email_id),
    error = CASE WHEN p_outcome = 'sent' THEN NULL ELSE left(p_error, 500) END,
    maybe_sent = d.maybe_sent OR p_outcome = 'unknown',
    -- A webhook can beat us here; never move a final status backwards.
    status = CASE
      WHEN d.status <> 'sending' THEN d.status
      WHEN p_outcome = 'sent' THEN 'sent'
      WHEN p_outcome = 'unknown' OR d.maybe_sent THEN 'unknown'
      WHEN p_outcome = 'rejected' THEN 'failed'
      ELSE 'queued' END,
    first_attempt_at = CASE WHEN p_outcome = 'wait' AND NOT d.maybe_sent THEN NULL ELSE d.first_attempt_at END,
    attempts = CASE WHEN p_outcome = 'wait' THEN greatest(d.attempts - 1, 0) ELSE d.attempts END,
    next_attempt_at = CASE
      WHEN p_outcome = 'wait' THEN now() + interval '2 seconds'
      ELSE now() + make_interval(secs => 30 * power(2, least(d.attempts, 7))) END
  WHERE id = p_id;

  IF p_outcome IN ('sent', 'rejected') THEN
    UPDATE newsletter_issues SET last_progress_at = now() WHERE id = d.issue_id;
  END IF;
END $$;

-- Marks a finished send as sent, and a stalled one as needing attention.
-- Returns what changed so the caller alerts admins exactly once.
CREATE OR REPLACE FUNCTION public.newsletter_settle(p_issue uuid)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE i newsletter_issues%ROWTYPE; v_open integer;
BEGIN
  SELECT * INTO i FROM newsletter_issues WHERE id = p_issue FOR UPDATE;
  IF NOT FOUND OR i.status <> 'sending' THEN RETURN 'unchanged'; END IF;

  SELECT count(*) INTO v_open FROM newsletter_deliveries d
   WHERE d.issue_id = p_issue AND (
     d.status IN ('queued', 'sending')
     OR (d.status = 'unknown' AND d.attempts < 8
         AND d.first_attempt_at > now() - interval '23 hours'
         AND NOT EXISTS (SELECT 1 FROM newsletter_suppressions x WHERE x.email = d.email)));

  IF v_open = 0 THEN
    UPDATE newsletter_issues SET status = 'sent', sent_at = now() WHERE id = p_issue;
    RETURN 'sent';
  END IF;
  IF i.last_progress_at < now() - interval '10 minutes' THEN
    UPDATE newsletter_issues SET status = 'needs_attention',
           attention_reason = 'Sending stopped before everyone was reached.' WHERE id = p_issue;
    RETURN 'stalled';
  END IF;
  RETURN 'sending';
END $$;

-- Resumes a stopped send. With p_retry_failed, also requeues clear rejections
-- under a new key: they were never accepted, so this cannot duplicate.
CREATE OR REPLACE FUNCTION public.newsletter_resume(p_issue uuid, p_retry_failed boolean)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  PERFORM 1 FROM newsletter_issues
    WHERE id = p_issue AND send_started_at IS NOT NULL
      AND status IN ('sending', 'needs_attention', 'sent') FOR UPDATE;
  IF NOT FOUND THEN RETURN false; END IF;
  IF p_retry_failed THEN
    UPDATE newsletter_deliveries
       SET status = 'queued', key_generation = key_generation + 1, attempts = 0,
           first_attempt_at = NULL, next_attempt_at = now(), error = NULL
     WHERE issue_id = p_issue AND status = 'failed' AND NOT maybe_sent AND resend_email_id IS NULL;
  END IF;
  UPDATE newsletter_deliveries SET next_attempt_at = now()
   WHERE issue_id = p_issue AND status IN ('queued', 'unknown');
  UPDATE newsletter_issues SET status = 'sending', attention_reason = NULL, last_progress_at = now()
   WHERE id = p_issue;
  RETURN true;
END $$;

-- ---------------------------------------------------------------------------
-- 6. Resend webhooks
-- ---------------------------------------------------------------------------
-- The event ID, status and suppression commit together: if any of it fails,
-- the ID is not recorded and Resend's retry is processed normally.

CREATE OR REPLACE FUNCTION public.newsletter_webhook(
  p_svix_id text, p_type text, p_delivery uuid, p_resend_id text,
  p_status text, p_suppress_email text, p_suppress_reason text, p_detail text
) RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_rank jsonb := '{"sent":1,"delivered":2,"failed":3,"suppressed":3,"bounced":3,"complained":4}';
BEGIN
  INSERT INTO newsletter_webhook_events(svix_id, event_type) VALUES (p_svix_id, p_type)
  ON CONFLICT DO NOTHING;
  IF NOT FOUND THEN RETURN 'duplicate'; END IF;

  IF p_status IS NOT NULL THEN
    UPDATE newsletter_deliveries d
       SET status = p_status, resend_email_id = COALESCE(d.resend_email_id, p_resend_id),
           error = COALESCE(left(p_detail, 500), CASE WHEN p_status IN ('sent','delivered') THEN NULL ELSE d.error END)
     WHERE (d.id = p_delivery OR (p_delivery IS NULL AND d.resend_email_id = p_resend_id))
       AND (v_rank->>p_status)::int > COALESCE((v_rank->>d.status)::int, 0);
  END IF;
  IF p_suppress_email IS NOT NULL THEN
    PERFORM newsletter_suppress(p_suppress_email, p_suppress_reason);
  END IF;
  RETURN 'processed';
END $$;

-- ---------------------------------------------------------------------------
-- 7. Results, grants, image bucket
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.newsletter_results(p_issue uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT COALESCE(jsonb_object_agg(status, n), '{}'::jsonb)
         || jsonb_build_object(
              'total', (SELECT count(*) FROM newsletter_deliveries WHERE issue_id = p_issue),
              'unsubscribed', (SELECT count(*) FROM newsletter_deliveries
                                WHERE issue_id = p_issue AND unsubscribed_at IS NOT NULL))
    FROM (SELECT status, count(*) AS n FROM newsletter_deliveries
           WHERE issue_id = p_issue GROUP BY status) s;
$$;

DO $$
DECLARE f regprocedure;
BEGIN
  FOR f IN SELECT p.oid::regprocedure FROM pg_proc p
            WHERE p.pronamespace = 'public'::regnamespace
              AND p.proname IN ('newsletter_record_unsubscribe','newsletter_suppress','newsletter_unsubscribe',
                'newsletter_confirm','newsletter_audience','newsletter_audience_summary','newsletter_start_send',
                'newsletter_claim','newsletter_finish','newsletter_settle','newsletter_resume',
                'newsletter_webhook','newsletter_results')
  LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', f);
  END LOOP;
END $$;

DO $$ BEGIN
  IF to_regclass('storage.buckets') IS NOT NULL THEN
    INSERT INTO storage.buckets(id, name, public) VALUES ('newsletter', 'newsletter', true)
    ON CONFLICT (id) DO NOTHING;
  END IF;
END $$;

COMMIT;

-- ---------------------------------------------------------------------------
-- 8. POST-APPLY CHECK: run this and read the output
-- ---------------------------------------------------------------------------
-- "unverified" subscribers are left out of sends. Tell Claude that number.
-- "public insert policies" must be 0.

SELECT
  count(*) FILTER (WHERE confirmed_at IS NOT NULL AND unsubscribed_at IS NULL AND confirmation_sent_at IS NOT NULL) AS mailable,
  count(*) FILTER (WHERE confirmed_at IS NOT NULL AND unsubscribed_at IS NULL AND confirmation_sent_at IS NULL)     AS unverified,
  count(*) FILTER (WHERE unsubscribed_at IS NOT NULL) AS unsubscribed,
  (SELECT count(*) FROM newsletter_suppressions) AS do_not_email,
  (SELECT count(*) FROM pg_policies WHERE tablename = 'newsletter_subscribers' AND cmd = 'INSERT') AS "public insert policies"
FROM newsletter_subscribers;
