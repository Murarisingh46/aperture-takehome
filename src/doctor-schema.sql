ALTER TABLE claris_frontdesk.staff ADD COLUMN IF NOT EXISTS radiologist_id integer;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='staff_reader_at_centre' AND conrelid='claris_frontdesk.staff'::regclass) THEN
    ALTER TABLE claris_frontdesk.staff ADD CONSTRAINT staff_reader_at_centre
      FOREIGN KEY (centre_id,radiologist_id) REFERENCES claris_frontdesk.radiologists(centre_id,id);
  END IF;
END $$;
CREATE UNIQUE INDEX IF NOT EXISTS staff_reader_account ON claris_frontdesk.staff(radiologist_id)
  WHERE radiologist_id IS NOT NULL;
CREATE TABLE IF NOT EXISTS claris_frontdesk.draft_versions (
  order_id integer NOT NULL REFERENCES claris_frontdesk.orders(id),
  revision integer NOT NULL CHECK(revision>0),
  template_key text NOT NULL,
  findings text NOT NULL,
  impression text NOT NULL,
  saved_by integer NOT NULL REFERENCES claris_frontdesk.staff(id),
  saved_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY(order_id,revision)
);
