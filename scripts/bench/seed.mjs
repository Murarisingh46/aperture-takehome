import {readFile} from 'node:fs/promises';
import {passwordHash} from '../../src/db.ts';
import {renderReport} from '../../src/report-pdf.ts';

// Centre c owns the IDs 1000000+c+500*k, for k=0..1999.
export const orderId=(centre,k)=>1000000+centre+500*k;
export const patientId=(centre,k)=>(centre-1)*1000+(k%1000)+1;
export async function seed(pool,password){
  const ddl=async name=>pool.query(await readFile(new URL('../../src/'+name+'.sql',import.meta.url),'utf8'));
  await pool.query('CREATE SCHEMA claris_frontdesk');
  for(const table of ['schema','doctor-schema','signing-schema','patient-links-schema'])await ddl(table);
  await pool.query(`INSERT INTO centres (id,code,name)
    SELECT c,'B'||c,'Benchmark Centre '||c FROM generate_series(1,500) c;
    INSERT INTO radiologists(id,centre_id,name)
    SELECT c,c,'Dr Example '||c FROM generate_series(1,500) c;`);
  await ddl('templates-schema');
  const salt='benchmark-only';
  await pool.query(`INSERT INTO staff (id,centre_id,name,login,salt,password_hash,radiologist_id)
    SELECT 2*c-n,c,'Benchmark staff '||c,CASE n WHEN 0 THEN 'doctor-' ELSE 'desk-' END||c,
      $1,$2,CASE n WHEN 0 THEN c END FROM generate_series(1,500)c CROSS JOIN generate_series(0,1)n`,[salt,passwordHash(password,salt)]);
  await pool.query(`INSERT INTO patients(id,centre_id,name,ref)
    SELECT (c-1)*1000+j,c,(ARRAY['River','Quinn','Alex','Sam','Kim','Robin','Eli','Morgan'])[1+j%8]||' Sample '||j,
      'B'||c||'-P'||j FROM generate_series(1,500)c CROSS JOIN generate_series(1,1000)j;
    INSERT INTO orders(id,centre_id,patient_id,study,modality,booked_at,radiologist_id)
    SELECT 1000000+k*500+c,c,(c-1)*1000+k%1000+1,
      (ARRAY['CT brain','MRI knee','X-ray chest','CT chest'])[1+k%4],
      (ARRAY['CT','MRI','XR','CT'])[1+k%4],
      timestamptz '2026-12-01 00:00:00+00' - k*interval '30 minutes',
      CASE WHEN k%7<>6 THEN c END FROM generate_series(0,1999)k CROSS JOIN generate_series(1,500)c;
    SELECT setval(pg_get_serial_sequence('orders','id'),max(id)) FROM orders;
    INSERT INTO draft_versions(order_id,revision,template_key,findings,impression,saved_by)
    SELECT id,1,'ct-brain-v1','Synthetic findings','Benchmark only',2*centre_id
      FROM orders WHERE ((id-1000001)/500)%8=4 AND radiologist_id IS NOT NULL;`);
  for(let c=1;c<=500;c++){
    const id=orderId(c,0),snapshot={ref:'ST-'+(id+10000),study:'CT brain',patient:'Quinn Sample 1',
      patientRef:'B'+c+'-P1',centre:'Benchmark Centre '+c,signer:'Dr Example '+c,template:'ct-brain-v1',
      findings:'Synthetic findings.',impression:'Benchmark only.',version:1,signedAt:'2026-12-01T12:00:00Z',fromRevision:1};
    const pdf=await renderReport(snapshot);
    await pool.query(`WITH d AS (INSERT INTO draft_versions(order_id,revision,template_key,findings,impression,saved_by)
      VALUES ($1,1,$2,$3,$4,$5) RETURNING order_id)
      INSERT INTO signed_reports(order_id,version,draft_revision,signed_by,signed_at,snapshot,pdf)
      SELECT order_id,1,1,$5,$6,$7,$8 FROM d`,[id,snapshot.template,snapshot.findings,snapshot.impression,c*2,snapshot.signedAt,snapshot,pdf]);
  }
  await pool.query('ANALYZE');
  const {rows:[v]}=await pool.query(`SELECT count(*)::int AS centres,sum(n)::int AS orders,min(n)::int AS smallest,max(n)::int AS largest
    FROM (SELECT centre_id,count(*) AS n FROM orders GROUP BY centre_id) counts`);
  if(v.centres!==500 || v.orders!==1000000 || v.smallest!==2000 || v.largest!==2000)throw Error('Invalid starting population');
  console.log('Verified starting population:',v);
}
