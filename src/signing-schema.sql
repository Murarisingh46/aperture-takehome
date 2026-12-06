CREATE TABLE IF NOT EXISTS claris_frontdesk.signed_reports (
  order_id integer NOT NULL,
  version integer NOT NULL CHECK (version > 0),
  draft_revision integer NOT NULL,
  signed_by integer NOT NULL REFERENCES claris_frontdesk.staff(id),
  signed_at timestamptz NOT NULL,
  snapshot jsonb NOT NULL,
  pdf bytea NOT NULL CHECK (octet_length(pdf) > 0),
  PRIMARY KEY(order_id,version),
  UNIQUE(order_id,draft_revision),
  FOREIGN KEY(order_id,draft_revision) REFERENCES claris_frontdesk.draft_versions(order_id,revision)
);
CREATE OR REPLACE FUNCTION claris_frontdesk.preserve_signed_report() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Signed report versions are immutable.';
END;
$$;
CREATE OR REPLACE TRIGGER preserve_signed_report BEFORE UPDATE OR DELETE ON claris_frontdesk.signed_reports
FOR EACH ROW EXECUTE FUNCTION claris_frontdesk.preserve_signed_report();
