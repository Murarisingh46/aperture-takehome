// Disposable loopback cluster. Never load local project configuration.
import EmbeddedPostgres from 'embedded-postgres';
import pg from 'pg';
import {mkdtemp,cp,symlink,mkdir,readFile,writeFile,rm,chmod} from 'node:fs/promises';
import {tmpdir,cpus} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawn,execFileSync} from 'node:child_process';
import {createServer} from 'node:net';
import {once} from 'node:events';
import {randomBytes} from 'node:crypto';

const root=fileURLToPath(new URL('../',import.meta.url));
const host='127.0.0.1',user='aperture_local';
process.umask(0o077);
for(const key of Object.keys(process.env)){
  if(key.startsWith('PG') || ['DATABASE_URL','CLARIS_DATABASE_URL'].includes(key))delete process.env[key];
}
async function freePort(){
  const probe=createServer();
  probe.listen(0,host);await once(probe,'listening');
  const {port}=probe.address();await new Promise(resolve=>probe.close(resolve));return port;
}
export async function isolatedApp({database,prepare,run,httpPort:requestedPort}){
if(!['aperture_review','aperture_benchmark'].includes(database))throw Error('Unknown disposable database');
const temp=await mkdtemp(join(tmpdir(),'aperture-local-'));
const stage=join(temp,'app'),data=join(temp,'data');
const port=await freePort();
const password=randomBytes(32).toString('hex');
const cluster=new EmbeddedPostgres({databaseDir:data,user,password,port,persistent:true,authMethod:'scram-sha-256',
  initdbFlags:['--encoding=UTF8','--locale=C'],autoRehydrateSymlinks:true,
  postgresFlags:['-c','listen_addresses='+host,'-c','unix_socket_directories=','-c','ssl=on'],
  onLog:msg=>{if(/FATAL|PANIC/.test(msg))console.error(msg.trim());}});
let running=false,pool,app;
try{
  console.log('Hostname:',host);console.log('Database:',database);console.log('Database user:',user);
  await cluster.initialise();
  const sslConfig=join(temp,'tls.conf');
  await writeFile(sslConfig,'[req]\ndistinguished_name=dn\nprompt=no\nx509_extensions=ext\n[dn]\nCN=localhost\n[ext]\nsubjectAltName=IP:127.0.0.1\nbasicConstraints=CA:TRUE\n');
  execFileSync('openssl',['req','-newkey','rsa:2048','-nodes','-x509','-days','1','-config',sslConfig,
    '-keyout',join(data,'server.key'),'-out',join(data,'server.crt')],{stdio:'ignore'});
  await chmod(join(data,'server.key'),0o600);
  await cluster.start();running=true;
  const config={host,port,user,password,ssl:{ca:await readFile(join(data,'server.crt'),'utf8'),rejectUnauthorized:true}};
  const admin=new pg.Client({...config,database:'postgres'});
  await admin.connect();
  try{await admin.query('CREATE DATABASE '+database);}finally{await admin.end();}
  pool=new pg.Pool({...config,database,options:'-c search_path=claris_frontdesk'});
  console.log('PostgreSQL',(await pool.query('SHOW server_version')).rows[0].server_version,'· Node',process.version,'·',cpus()[0]?.model);
  await prepare(pool,password);

  // Only these inputs are staged. In particular, the personal .env and .local are never copied.
  await mkdir(stage);
  for(const file of ['src','views','public','package.json','tsconfig.json']){
    await cp(join(root,file),join(stage,file),{recursive:true});
  }
  await symlink(join(root,'node_modules'),join(stage,'node_modules'),'dir');
  await mkdir(join(stage,'.local'));
  await cp(join(data,'server.crt'),join(stage,'.local','supabase-ca.crt'));
  const httpPort=requestedPort ?? await freePort();
  const url='postgresql://'+user+':'+password+'@'+host+':'+port+'/'+database;
  await writeFile(join(stage,'.env'),'CLARIS_DATABASE_URL='+url+'\n',{mode:0o600});
  app=spawn(process.execPath,['--import','tsx','src/server.ts'],{cwd:stage,
    env:{PATH:process.env.PATH,HOME:process.env.HOME,NODE_ENV:'development',PORT:String(httpPort),
      CLARIS_DATABASE_URL:url,APERTURE_REVIEW_MODE:database==='aperture_review'?'1':'0'},
    stdio:['ignore','pipe','inherit']});
  await new Promise((resolve,reject)=>{
    const timeout=setTimeout(()=>reject(Error('Isolated app startup timed out')),20000);
    app.stdout.on('data',chunk=>{if(chunk.toString().includes('Aperture is running')){clearTimeout(timeout);resolve();}});
    app.once('exit',code=>{clearTimeout(timeout);reject(Error('Isolated app exited: '+code));});
    app.once('error',reject);
  });
  await run('http://'+host+':'+httpPort,pool,password,stage,app);
} finally {
  if(app && app.exitCode===null && app.signalCode===null){const done=once(app,'exit');app.kill('SIGTERM');await done;}
  await pool?.end();
  if(running)await cluster.stop();
  await rm(temp,{recursive:true,force:true});
}
}
