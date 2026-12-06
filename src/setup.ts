import {createInterface} from 'node:readline/promises';
import {createPool, displayTarget, personalTarget} from './connection.js';
import {initialize} from './db.js';

async function setup() {
  const target=personalTarget();
  displayTarget(target);
  if(!process.stdin.isTTY) throw new Error('Setup requires interactive target confirmation. Stopped before connecting.');
  const prompt=createInterface({input:process.stdin,output:process.stdout});
  let answer:string;
  try {answer=await prompt.question('After checking your personal dashboard, type CONFIRM to create the schema and seed fictional records: ');}
  finally {prompt.close();}
  if(answer!=='CONFIRM') throw new Error('Stopped before connecting.');
  const pool=createPool(target);
  try {await initialize(pool);console.log('Front-desk schema and fictional centres are ready.');}
  catch {throw new Error('Database setup failed. Check TLS, database access, and schema permissions on the confirmed target.');}
  finally {await pool.end();}
}
setup().catch(error=>{console.error(error.message);process.exitCode=1;});
