/*
  SubwayTakes: optional, opt-in feature counts. Additive and re-runnable; touches only schema `subwaytakes`.
  The browser (only when the person switched it on in Settings) says WHICH feature was used, e.g. 'poll'. That is all:
  no user id, no prompt, no text, no file, no key. Signed-in users only, from an allow list of event names, and bounded
  (a per-user cap of 60 a minute, a global per-minute cap and a table size cap) so it cannot be used to flood the database or to starve other users.
*/

CREATE TABLE IF NOT EXISTS subwaytakes.usage_events (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  event text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS usage_events_created_idx ON subwaytakes.usage_events (created_at DESC);
COMMENT ON TABLE subwaytakes.usage_events IS '[app: subwaytakes] Opt-in feature counts: an event name and a time, nothing else (no user id). Server only.';
ALTER TABLE subwaytakes.usage_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON subwaytakes.usage_events FROM PUBLIC, anon, authenticated;
GRANT ALL ON subwaytakes.usage_events TO service_role;

-- Per-user limiter: user ids live ONLY here, with a time and nothing else (no event name), and are pruned within the hour. It stops one client
-- from using up the shared per-minute cap, while usage_events itself keeps no user id.
CREATE TABLE IF NOT EXISTS subwaytakes.usage_user_hits (
  user_id uuid NOT NULL,
  at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS usage_user_hits_user_at_idx ON subwaytakes.usage_user_hits (user_id, at DESC);
COMMENT ON TABLE subwaytakes.usage_user_hits IS '[app: subwaytakes] Per-user rate limiting for usage_ping: a user id and a time, no event name, pruned hourly. Server only.';
ALTER TABLE subwaytakes.usage_user_hits ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON subwaytakes.usage_user_hits FROM PUBLIC, anon, authenticated;
GRANT ALL ON subwaytakes.usage_user_hits TO service_role;

CREATE OR REPLACE FUNCTION subwaytakes.usage_ping(p_event text) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = subwaytakes, pg_temp AS $$
DECLARE uid uuid := auth.uid();
BEGIN
  IF uid IS NULL THEN RETURN false; END IF;
  IF p_event IS NULL OR p_event NOT IN ('two_shot', 'cuts', 'solo', 'poll', 'tour', 'narrated', 'recast', 'dub', 'batch', 'export', 'captions', 'screen_record', 'own_voice') THEN
    RAISE EXCEPTION 'bad_event';
  END IF;
  -- cheap size check: the planner's row estimate (no table scan); it is refreshed by autovacuum, and the hourly prune keeps the table small
  IF (SELECT reltuples FROM pg_class WHERE oid = 'subwaytakes.usage_events'::regclass) > 200000 THEN RETURN false; END IF;
  IF (SELECT count(*) FROM subwaytakes.usage_events WHERE created_at > now() - interval '1 minute') >= 600 THEN RETURN false; END IF;
  -- one caller at a time per user, then at most 60 counts a minute from any one user
  PERFORM pg_advisory_xact_lock(hashtextextended('usage:' || uid::text, 0));
  IF (SELECT count(*) FROM subwaytakes.usage_user_hits WHERE user_id = uid AND at > now() - interval '1 minute') >= 60 THEN RETURN false; END IF;
  INSERT INTO subwaytakes.usage_user_hits (user_id) VALUES (uid);
  IF random() < 0.02 THEN DELETE FROM subwaytakes.usage_user_hits WHERE at < now() - interval '1 hour'; END IF;
  INSERT INTO subwaytakes.usage_events (event) VALUES (p_event);
  IF random() < 0.02 THEN DELETE FROM subwaytakes.usage_events WHERE created_at < now() - interval '60 days'; END IF;
  RETURN true;
END $$;
REVOKE EXECUTE ON FUNCTION subwaytakes.usage_ping(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION subwaytakes.usage_ping(text) TO authenticated, service_role;
