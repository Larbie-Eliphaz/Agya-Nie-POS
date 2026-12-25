-- Up Migration
CREATE TABLE login_history (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash text NOT NULL,
  login_at timestamptz NOT NULL DEFAULT now(),
  logout_at timestamptz,
  last_active timestamptz
);
CREATE INDEX ON login_history (user_id, login_at DESC);

-- Triggers record every way a session starts or ends, so no code path can forget to.
CREATE FUNCTION record_session() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    INSERT INTO login_history (user_id, token_hash) VALUES (NEW.user_id, NEW.token_hash);
  ELSE
    UPDATE login_history SET last_active = OLD.last_seen_at,
      logout_at = CASE WHEN OLD.expires_at > now() AND OLD.last_seen_at > now() - interval '30 minutes' THEN now() END
    WHERE token_hash = OLD.token_hash;
  END IF;
  RETURN NULL;
END $$;
CREATE TRIGGER session_history AFTER INSERT OR DELETE ON sessions FOR EACH ROW EXECUTE FUNCTION record_session();
GRANT SELECT, INSERT, UPDATE ON login_history TO pos_app;

-- Down Migration
DROP TRIGGER session_history ON sessions;
DROP FUNCTION record_session();
DROP TABLE login_history;
