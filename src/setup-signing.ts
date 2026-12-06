import {readFileSync} from 'node:fs';
import {createInterface} from 'node:readline/promises';
import {createPool,displayTarget,personalTarget} from './connection.js';

async function migrate(){
  const migrations=new Map([
    ['signing',['signed report','./signing-schema.sql']],
    ['patient-links',['patient link','./patient-links-schema.sql']],
    ['templates',['report template','./templates-schema.sql']],
    ['invites',['staff invite','./invites-schema.sql']]
  ]);
  const migration=migrations.get(process.argv[2] || 'signing');
  if(!migration) throw new Error('Unknown migration.');
  const [label,file]=migration;
  const target=personalTarget();
  displayTarget(target);
  if(!process.stdin.isTTY) throw new Error('Interactive target check required.');
  const prompt=createInterface({input:process.stdin,output:process.stdout});
  try { if(await prompt.question('Type CONFIRM to add '+label+' storage: ')!=='CONFIRM') return; }
  finally {prompt.close();}
  const pool=createPool(target);
  try {
    await pool.query(readFileSync(new URL(file,import.meta.url),'utf8'));
    console.log('Storage ready.');
  } finally {await pool.end();}
}
migrate().catch(()=>{console.error('Storage migration did not complete.');process.exitCode=1;});
