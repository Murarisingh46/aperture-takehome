CREATE TABLE IF NOT EXISTS claris_frontdesk.patient_links (
  id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  order_id integer NOT NULL,
  version integer NOT NULL,
  token_hash bytea NOT NULL UNIQUE CHECK(octet_length(token_hash)=32),
  issued_by integer NOT NULL REFERENCES claris_frontdesk.staff(id),
  issued_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL DEFAULT (now()+interval '168 hours'),
  revoked_at timestamptz,
  FOREIGN KEY(order_id,version) REFERENCES claris_frontdesk.signed_reports(order_id,version),
  CHECK(expires_at = issued_at + interval '168 hours')
);
CREATE INDEX IF NOT EXISTS patient_links_by_report ON claris_frontdesk.patient_links(order_id,version,id DESC);
