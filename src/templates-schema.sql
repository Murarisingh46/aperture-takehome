CREATE TABLE IF NOT EXISTS claris_frontdesk.report_templates (
  centre_id integer NOT NULL REFERENCES claris_frontdesk.centres(id),
  key text NOT NULL,
  study text NOT NULL,
  name text NOT NULL CHECK(length(trim(name)) BETWEEN 1 AND 100),
  findings text NOT NULL CHECK(length(findings)<=12000),
  impression text NOT NULL CHECK(length(impression)<=12000),
  revision integer NOT NULL DEFAULT 1,
  PRIMARY KEY(centre_id,key),
  UNIQUE(centre_id,study)
);

INSERT INTO claris_frontdesk.report_templates(centre_id,key,study,name,findings,impression)
SELECT c.id,t.key,t.study,t.study,t.findings,t.impression
FROM claris_frontdesk.centres c CROSS JOIN (VALUES
  ('ct-brain-v1','CT brain','', ''),
  ('mri-knee-v1','MRI knee',E'Menisci:\nLigaments:\nCartilage:\nBones and soft tissues:', 'Summary:')
) AS t(key,study,findings,impression)
ON CONFLICT DO NOTHING;
