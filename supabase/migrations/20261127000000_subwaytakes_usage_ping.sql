/*
  SubwayTakes: optional, opt-in feature counts. Additive and re-runnable; touches only schema `subwaytakes`.
  The browser (only when the person switched it on in Settings) says WHICH feature was used, e.g. 'poll'. That is all:
  no user id, no prompt, no text, no file, no key. Signed-in users only, from an allow list of event names, and bounded
  (a global per-minute cap and a table size cap) so it cannot be used to flood the database.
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

CREATE OR REPLACE FUNCTION subwaytakes.usage_ping(p_event text) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = subwaytakes, pg_temp AS $$
BEGIN
  IF auth.uid() IS NULL THEN RETURN false; END IF;
  IF p_event IS NULL OR p_event NOT IN ('two_shot', 'cuts', 'solo', 'poll', 'tour', 'narrated', 'recast', 'dub', 'batch', 'export', 'captions', 'screen_record', 'own_voice') THEN
    RAISE EXCEPTION 'bad_event';
  END IF;
  IF (SELECT count(*) FROM (SELECT 1 FROM subwaytakes.usage_events LIMIT 200001) t) > 200000 THEN RETURN false; END IF;
  IF (SELECT count(*) FROM subwaytakes.usage_events WHERE created_at > now() - interval '1 minute') >= 600 THEN RETURN false; END IF;
  INSERT INTO subwaytakes.usage_events (event) VALUES (p_event);
  IF random() < 0.02 THEN DELETE FROM subwaytakes.usage_events WHERE created_at < now() - interval '60 days'; END IF;
  RETURN true;
END $$;
REVOKE EXECUTE ON FUNCTION subwaytakes.usage_ping(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION subwaytakes.usage_ping(text) TO authenticated, service_role;
