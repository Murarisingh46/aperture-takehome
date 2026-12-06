import {randomBytes} from 'node:crypto';
import {once} from 'node:events';
import {initialize,passwordHash} from '../src/db.ts';
import {fork} from 'node:child_process';

// Keep Ctrl-C in the foreground process. The isolated child can finish closing
// its web server and database before removing its temporary credentials.
if(!process.send){
  const child=fork(new URL(import.meta.url),[],{detached:true,execArgv:['--import','tsx'],stdio:['ignore','inherit','inherit','ipc']});
  const stop=()=>{if(child.connected)child.send('stop');};
  process.on('SIGINT',stop);
  process.on('SIGTERM',stop);
  const [code]=await once(child,'exit');
  process.exitCode=code ?? 1;
} else {
const stop=new Promise(resolve=>{
  process.once('message',resolve);
  process.once('disconnect',resolve);
});
const {isolatedApp}=await import('./isolated-app.mjs');
const demoPassword=randomBytes(15).toString('base64url');
await isolatedApp({
  database:'aperture_review',
  async prepare(pool){
    await initialize(pool,demoPassword);
    const salt=randomBytes(16).toString('hex');
    await pool.query(`INSERT INTO staff(centre_id,radiologist_id,name,login,salt,password_hash)
      SELECT r.centre_id,r.id,r.name,'iyer',$1,$2 FROM radiologists r JOIN centres c ON c.id=r.centre_id
      WHERE c.code='NB' AND r.name='Dr Ananya Iyer'`,[salt,passwordHash(demoPassword,salt)]);
  },
  async run(base,pool,password,stage,app){
    console.log('\nReviewer URL:',base+'/login');
    console.log('Demo usernames: northbank, lakeside, iyer');
    console.log('Password for this run:',demoPassword);
    console.log('Generate a staff invite in a second terminal:');
    console.log('npm --prefix "'+stage+'" run --silent invite -- NB desk');
    console.log('Ctrl-C stops the reviewer instance. Its fictional database is disposable.');
    await Promise.race([stop,once(app,'exit')]);
  }
});
if(process.connected)process.disconnect();
}
