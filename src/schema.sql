CREATE TABLE IF NOT EXISTS centres(
  id serial PRIMARY KEY, code text NOT NULL UNIQUE, name text NOT NULL
);
CREATE TABLE IF NOT EXISTS staff(
  id serial PRIMARY KEY, centre_id int NOT NULL REFERENCES centres, name text NOT NULL,
  login text NOT NULL UNIQUE, salt text NOT NULL, password_hash text NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions(
  token_hash text PRIMARY KEY, staff_id int NOT NULL REFERENCES staff, expires_at timestamptz NOT NULL
);
CREATE TABLE IF NOT EXISTS patients(
  id serial PRIMARY KEY, centre_id int NOT NULL REFERENCES centres, name text NOT NULL,
  ref text NOT NULL UNIQUE, UNIQUE(centre_id,id)
);
CREATE TABLE IF NOT EXISTS radiologists(
  id serial PRIMARY KEY, centre_id int NOT NULL REFERENCES centres, name text NOT NULL, UNIQUE(centre_id,id)
);
CREATE TABLE IF NOT EXISTS orders(
  id serial PRIMARY KEY, centre_id int NOT NULL REFERENCES centres, patient_id int NOT NULL,
  study text NOT NULL, modality text NOT NULL, booked_at timestamptz NOT NULL DEFAULT now(),
  radiologist_id int, revision int NOT NULL DEFAULT 0, booking_key uuid,
  UNIQUE(centre_id,booking_key),
  FOREIGN KEY(centre_id,patient_id) REFERENCES patients(centre_id,id),
  FOREIGN KEY(centre_id,radiologist_id) REFERENCES radiologists(centre_id,id)
);
CREATE INDEX IF NOT EXISTS orders_queue ON orders(centre_id,booked_at DESC,id DESC);
