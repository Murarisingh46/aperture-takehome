CREATE TABLE IF NOT EXISTS claris_frontdesk.staff_invites (
  token_hash bytea PRIMARY KEY CHECK(octet_length(token_hash)=32),
  centre_id integer NOT NULL REFERENCES claris_frontdesk.centres(id),
  role text NOT NULL CHECK(role IN ('desk','radiologist')),
  expires_at timestamptz NOT NULL DEFAULT (now() + interval '24 hours'),
  redeemed_by integer UNIQUE REFERENCES claris_frontdesk.staff(id),
  redeemed_at timestamptz,
  CHECK((redeemed_by IS NULL) = (redeemed_at IS NULL))
);
