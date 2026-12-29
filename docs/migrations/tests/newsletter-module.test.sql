-- Behaviour probe for 2026-12-29-newsletter-module.sql.
-- For a THROWAWAY database only, never production. Runs in one transaction and
-- rolls back. Expects admin 00000000-0000-0000-0000-000000000001 and subscribers
-- good1, good2 (confirmed), legacy (confirmed, never emailed), gone (unsubscribed
-- before the migration) and pending, all @x.com.
BEGIN;
CREATE TEMP TABLE v(k text PRIMARY KEY, id uuid);

DO $$
DECLARE
  adm uuid := '00000000-0000-0000-0000-000000000001';
  aud jsonb; lst uuid; iss uuid; r jsonb; c record; n int; tok uuid; ok boolean; txt text; d uuid;
BEGIN
  ASSERT (SELECT reason FROM newsletter_suppressions WHERE email='gone@x.com') = 'unsubscribed', 'backfill';

  INSERT INTO newsletter_lists(name, source_note, consent_note) VALUES ('L','s','c') RETURNING id INTO lst;
  INSERT INTO newsletter_list_contacts(list_id,email) VALUES (lst,'good1@x.com'),(lst,'gone@x.com'),(lst,'new@x.com'),(lst,'late@x.com');
  aud := jsonb_build_object('subscribers', true, 'list_ids', jsonb_build_array(lst));
  ASSERT (SELECT array_agg(email ORDER BY email) FROM newsletter_audience(aud))
       = ARRAY['good1@x.com','good2@x.com','late@x.com','new@x.com'], 'audience dedupes, skips opted-out, legacy, pending';

  -- Resubscribe without confirming, then cleanup deletes the row: still suppressed.
  UPDATE newsletter_subscribers SET unsubscribed_at=NULL, confirmed_at=NULL WHERE email='gone@x.com';
  DELETE FROM newsletter_subscribers WHERE email='gone@x.com';
  ASSERT NOT EXISTS (SELECT 1 FROM newsletter_audience(aud) WHERE email='gone@x.com'), 'resubscribe-then-expire';

  -- Old code path: writes only the column.
  UPDATE newsletter_subscribers SET unsubscribed_at=now() WHERE email='good2@x.com';
  ASSERT EXISTS (SELECT 1 FROM newsletter_suppressions WHERE email='good2@x.com'), 'trigger';
  -- Double opt-in brings them back.
  UPDATE newsletter_subscribers SET unsubscribed_at=NULL, confirmed_at=NULL WHERE email='good2@x.com' RETURNING confirmation_token INTO tok;
  ASSERT (SELECT count(*) FROM newsletter_confirm(tok)) = 1, 'confirm';
  ASSERT EXISTS (SELECT 1 FROM newsletter_audience(aud) WHERE email='good2@x.com'), 'confirm clears';
  ASSERT (SELECT count(*) FROM newsletter_confirm(tok)) = 0, 'confirm once';

  -- Start guards.
  INSERT INTO newsletter_issues(slug,subject,audience) VALUES ('t-1','T',aud) RETURNING id INTO iss;
  r := newsletter_start_send(iss,1,aud,4,adm,'{}',false); ASSERT r->>'code'='NOT_TESTED', r::text;
  UPDATE newsletter_issues SET tested_revision=1 WHERE id=iss;
  r := newsletter_start_send(iss,1,aud,4,NULL,'{}',false); ASSERT r->>'code'='NOT_ADMIN', r::text;
  r := newsletter_start_send(iss,2,aud,4,adm,'{}',false); ASSERT r->>'code'='CHANGED', r::text;
  r := newsletter_start_send(iss,1,aud,3,adm,'{}',false); ASSERT r->>'code'='COUNT_CHANGED', r::text;
  ASSERT (SELECT count(*) FROM newsletter_deliveries WHERE issue_id=iss)=0, 'no leftovers';
  r := newsletter_start_send(iss,1,aud,4,adm,'{}',false); ASSERT (r->>'ok')::boolean, r::text;
  r := newsletter_start_send(iss,1,aud,4,adm,'{}',false); ASSERT r->>'code'='ALREADY_STARTED', r::text;

  -- Unsubscribes after the send starts are skipped.
  PERFORM newsletter_suppress('late@x.com','unsubscribed');
  SELECT count(*) INTO n FROM newsletter_claim(iss,1); ASSERT n=1, 'claim';
  ASSERT (SELECT status FROM newsletter_deliveries WHERE issue_id=iss AND email='late@x.com')='skipped', 'skip';

  -- Dead worker: becomes unknown, retried with the same key.
  SELECT id INTO d FROM newsletter_deliveries WHERE issue_id=iss AND status='sending';
  UPDATE newsletter_deliveries SET lease_until=now()-interval '1 min' WHERE id=d;
  SELECT * INTO c FROM newsletter_claim(iss,10) q WHERE q.id=d;
  ASSERT c.idempotency_key='newsletter/'||d||'/1', 'same key';
  PERFORM newsletter_finish(d, gen_random_uuid(), 'rejected', NULL, 'stale worker');
  ASSERT (SELECT status FROM newsletter_deliveries WHERE id=d)='sending', 'stale lease ignored';
  PERFORM newsletter_finish(d, c.lease_token, 'rejected', NULL, 'x');
  ASSERT (SELECT status FROM newsletter_deliveries WHERE id=d)='unknown', 'maybe-sent never becomes failed';
  -- Past 23h it is never handed out, even after Resume.
  UPDATE newsletter_deliveries SET first_attempt_at=now()-interval '24 hours' WHERE id=d;
  PERFORM newsletter_resume(iss,true);
  ASSERT NOT EXISTS (SELECT 1 FROM newsletter_claim(iss,10) q WHERE q.id=d), '23h cutoff';

  -- The other two: one sent, one rejected then retried under a new key.
  SELECT id INTO d FROM newsletter_deliveries WHERE issue_id=iss AND status='sending' LIMIT 1;
  PERFORM newsletter_finish(d,(SELECT lease_token FROM newsletter_deliveries WHERE id=d),'sent','re_1',NULL);
  INSERT INTO v VALUES ('sent', d);
  SELECT id INTO d FROM newsletter_deliveries WHERE issue_id=iss AND status='sending';
  PERFORM newsletter_finish(d,(SELECT lease_token FROM newsletter_deliveries WHERE id=d),'rejected',NULL,'bad');
  ASSERT newsletter_settle(iss)='sent', 'settles';
  PERFORM newsletter_resume(iss,true);
  SELECT * INTO c FROM newsletter_claim(iss,10); ASSERT c.idempotency_key='newsletter/'||d||'/2', 'new key after rejection';
  ASSERT (SELECT count(*) FROM newsletter_claim(iss,10))=0, 'nothing double-claimed';
  PERFORM newsletter_finish(c.id,c.lease_token,'wait',NULL,'429');
  ASSERT (SELECT status||attempts||(first_attempt_at IS NULL) FROM newsletter_deliveries WHERE id=c.id)='queued0true', 'wait is free';

  -- Stall flagged once.
  UPDATE newsletter_issues SET last_progress_at=now()-interval '11 min' WHERE id=iss;
  ASSERT newsletter_settle(iss)='stalled' AND newsletter_settle(iss)='unchanged', 'stall once';

  -- Webhooks: repeats ignored, status only moves forward, complaint suppresses.
  SELECT id INTO d FROM v WHERE k='sent';
  ASSERT newsletter_webhook('m1','email.complained',d,'re_1','complained',(SELECT email FROM newsletter_deliveries WHERE id=d),'complained',NULL)='processed', 'wh';
  ASSERT newsletter_webhook('m1','email.complained',d,'re_1','complained',NULL,NULL,NULL)='duplicate', 'dup';
  PERFORM newsletter_webhook('m2','email.delivered',d,'re_1','delivered',NULL,NULL,NULL);
  ASSERT (SELECT status FROM newsletter_deliveries WHERE id=d)='complained', 'forward only';
  SELECT email INTO txt FROM newsletter_deliveries WHERE id=d;
  ASSERT (SELECT reason FROM newsletter_suppressions WHERE email=txt)='complained', 'complaint suppressed';
  PERFORM newsletter_suppress(txt,'unsubscribed');
  ASSERT (SELECT reason FROM newsletter_suppressions WHERE email=txt)='complained', 'complaint kept';
  INSERT INTO newsletter_subscribers(email,confirmation_sent_at) VALUES (txt,now())
    ON CONFLICT (email) DO UPDATE SET confirmed_at=NULL, unsubscribed_at=NULL RETURNING confirmation_token INTO tok;
  ASSERT (SELECT count(*) FROM newsletter_confirm(tok))=0, 'opt-in does not clear a complaint';

  -- Unsubscribe from an issue token (list contact with no subscriber row).
  SELECT unsubscribe_token INTO tok FROM newsletter_deliveries WHERE issue_id=iss AND email='new@x.com';
  ASSERT newsletter_unsubscribe(tok) AND NOT newsletter_unsubscribe(gen_random_uuid()), 'unsubscribe';
  ASSERT EXISTS (SELECT 1 FROM newsletter_suppressions WHERE email='new@x.com'), 'unsub suppressed';

  -- Scheduled: refuses if the audience grew past 5%.
  INSERT INTO newsletter_issues(slug,subject,audience,status,scheduled_for,tested_revision,confirmed_count)
    VALUES ('t-2','T','{"subscribers":true}','scheduled',now()-interval '1 min',1,0) RETURNING id INTO iss;
  INSERT INTO newsletter_subscribers(email,confirmed_at,confirmation_sent_at) VALUES ('more@x.com',now(),now());
  r := newsletter_start_send(iss,1,'{"subscribers":true}',NULL,NULL,'{}',true);
  ASSERT r->>'code'='COUNT_CHANGED', r::text;
  RAISE NOTICE 'ALL NEWSLETTER CHECKS PASSED';
END $$;

-- The public key can neither insert subscribers nor call the functions.
DO $$
DECLARE role_name text;
BEGIN
  FOREACH role_name IN ARRAY ARRAY['anon','authenticated'] LOOP
    ASSERT NOT has_table_privilege(role_name,'newsletter_subscribers','INSERT'), role_name || ' insert';
    ASSERT NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.proname LIKE 'newsletter\_%'
      AND has_function_privilege(role_name, p.oid, 'EXECUTE')), role_name || ' execute';
  END LOOP;
  RAISE NOTICE 'ACCESS CHECKS PASSED';
END $$;
ROLLBACK;
