import { randomBytes, scryptSync } from 'node:crypto';
import { readFileSync,writeFileSync,mkdirSync,existsSync } from 'node:fs';
import pg from 'pg';

export const studies = [
  {name:'CT brain', modality:'CT'}, {name:'MRI lumbar spine', modality:'MRI'},
  {name:'X-ray chest', modality:'XR'}, {name:'Ultrasound abdomen', modality:'US'},
  {name:'CT chest', modality:'CT'}, {name:'MRI knee', modality:'MRI'},
  {name:'X-ray wrist', modality:'XR'}, {name:'Ultrasound pelvis', modality:'US'}
];
export function passwordHash(password:string, salt:string) {
  return scryptSync(password, salt, 32).toString('hex');
}
const centres = [
  {name:'Northbank Imaging', code:'NB', staff:'Mira Shah', login:'northbank',
   patients:['Maya Rao','Arjun Mehta','Leela Nair','Dev Malhotra','Anika Patel','Kabir Sethi','Nisha Kapoor','Rohan Shah','Tara Iyer','Aarav Bose','Sana Mirza','Ishaan Das','Priya Sen','Vikram Joshi','Meera Bhat','Samir Vora'],
   readers:['Dr Ananya Iyer','Dr Neil Dutta','Dr Isha Menon']},
  {name:'Lakeside Imaging', code:'LK', staff:'Ravi Sen', login:'lakeside',
   patients:['Nora Thomas','Vivaan Paul','Diya Roy','Neha Jain','Ajay Suri','Asha Balan','Rahul Dev','Pia Verma','Alia Das','Aman Pillai','Hari Kale','Anu Lal','Zoya Ahuja','Milan Grover','Nila Kaur','Yash Khanna'],
   readers:['Dr Aditi Gill','Dr Kiran Roy','Dr Zain Ali']}
];

export function localDemoPassword(login:string){
  const dir=new URL('../.local/',import.meta.url);
  mkdirSync(dir,{recursive:true,mode:0o700});
  const file=new URL(login+'-password',dir);
  if(!existsSync(file)) writeFileSync(file,randomBytes(18).toString('base64url'),{flag:'wx',mode:0o600});
  return readFileSync(file,'utf8').trim();
}

export async function initialize(pool:pg.Pool,demoPassword?:string) {
  const db=await pool.connect();
  try {
    await db.query('BEGIN');
    await db.query('SELECT pg_advisory_xact_lock(8730414)');
    await db.query('CREATE SCHEMA IF NOT EXISTS claris_frontdesk');
    await db.query(readFileSync(new URL('./schema.sql',import.meta.url),'utf8'));
    await db.query(readFileSync(new URL('./doctor-schema.sql',import.meta.url),'utf8'));
    await db.query(readFileSync(new URL('./signing-schema.sql',import.meta.url),'utf8'));
    await db.query(readFileSync(new URL('./patient-links-schema.sql',import.meta.url),'utf8'));
    await db.query(readFileSync(new URL('./invites-schema.sql',import.meta.url),'utf8'));
    for (const c of centres) {
      const ins=await db.query('INSERT INTO centres(name,code) VALUES($1,$2) ON CONFLICT(code) DO NOTHING RETURNING id',[c.name,c.code]);
      if (!ins.rowCount) continue;
      const centre=ins.rows[0].id, salt=randomBytes(16).toString('hex');
      await db.query('INSERT INTO staff(centre_id,name,login,salt,password_hash) VALUES($1,$2,$3,$4,$5)',[centre,c.staff,c.login,salt,passwordHash(demoPassword ?? localDemoPassword(c.login),salt)]);
      const patients:number[]=[], readers:number[]=[];
      for (const [i,name] of c.patients.entries()) {
        const {rows}=await db.query('INSERT INTO patients(centre_id,name,ref) VALUES($1,$2,$3) RETURNING id',[centre,name,c.code+'-P'+(1001+i)]);
        patients.push(rows[0].id);
      }
      for (const name of c.readers) {
        const {rows}=await db.query('INSERT INTO radiologists(centre_id,name) VALUES($1,$2) RETURNING id',[centre,name]);
        readers.push(rows[0].id);
      }
      for(let i=0;i<48;i++) {
        const study=studies[(i+Math.floor(i/8))%studies.length];
        const owner=i%5<2 ? null : readers[i%readers.length];
        await db.query(`INSERT INTO orders(centre_id,patient_id,study,modality,radiologist_id,booked_at)
          VALUES($1,$2,$3,$4,$5,now()-$6::int*interval '1 minute')`,
          [centre,patients[i%patients.length],study.name,study.modality,owner,3+i*11]);
      }
    }
    await db.query(readFileSync(new URL('./templates-schema.sql',import.meta.url),'utf8'));
    await db.query('COMMIT');
  } catch(e) {await db.query('ROLLBACK');throw e;} finally {db.release();}
}
