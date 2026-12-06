import {randomBytes} from 'node:crypto';
import {existsSync, mkdirSync, readFileSync, writeFileSync} from 'node:fs';
import {createInterface} from 'node:readline/promises';
import {createPool,displayTarget,personalTarget} from './connection.js';
import {passwordHash} from './db.js';

async function migrate() {
  const target=personalTarget();
  displayTarget(target);
  if(!process.stdin.isTTY) throw new Error('Interactive confirmation required.');
  const prompt=createInterface({input:process.stdin,output:process.stdout});
  try {
    if(await prompt.question('Type CONFIRM to apply the doctor/draft migration: ')!=='CONFIRM') return;
  } finally {prompt.close();}
  const pool=createPool(target);
  try {
    const db=await pool.connect();
    try {
      await db.query('BEGIN');
      await db.query('SELECT pg_advisory_xact_lock(8730414)');
      await db.query(readFileSync(new URL('./doctor-schema.sql',import.meta.url),'utf8'));
      const reader=await db.query(`SELECT r.id,r.centre_id,r.name FROM claris_frontdesk.radiologists r
        JOIN claris_frontdesk.centres c ON c.id=r.centre_id WHERE c.code='NB' AND r.name='Dr Ananya Iyer'`);
      if(reader.rowCount!==1) throw new Error('Reader identity unavailable.');
      const doctor=reader.rows[0];
      const existing=await db.query('SELECT radiologist_id FROM claris_frontdesk.staff WHERE login=$1',['iyer']);
      if(existing.rowCount) {
        if(existing.rows[0].radiologist_id!==doctor.id) throw new Error('Login already in use.');
      } else {
        const dir=new URL('../.local/',import.meta.url);
        const file=new URL('iyer-password',dir);
        mkdirSync(dir,{recursive:true,mode:0o700});
        if(!existsSync(file)) writeFileSync(file,randomBytes(20).toString('base64url'),{flag:'wx',mode:0o600});
        const salt=randomBytes(16).toString('hex');
        const hash=passwordHash(readFileSync(file,'utf8').trim(),salt);
        await db.query(`INSERT INTO claris_frontdesk.staff(name,centre_id,radiologist_id,login,salt,password_hash)
          VALUES($1,$2,$3,'iyer',$4,$5)`,[doctor.name,doctor.centre_id,doctor.id,salt,hash]);
      }
      await db.query('COMMIT');
      console.log('Doctor account and draft storage ready.');
    } catch {await db.query('ROLLBACK');throw new Error('Doctor migration failed. Check the schema and reader identity.');}
    finally {db.release();}
  } finally {await pool.end();}
}
migrate().catch(()=>{console.error('Doctor migration did not complete.');process.exitCode=1;});
