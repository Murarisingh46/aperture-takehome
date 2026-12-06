import pg from 'pg';
import {existsSync,readFileSync} from 'node:fs';
import {parseEnv} from 'node:util';

const envFile=new URL('../.env',import.meta.url);
const certificate=new URL('../.local/supabase-ca.crt',import.meta.url);

export function personalTarget() {
  const raw = existsSync(envFile) ? parseEnv(readFileSync(envFile,'utf8')).CLARIS_DATABASE_URL : process.env.CLARIS_DATABASE_URL;
  if (!raw) throw new Error('CLARIS_DATABASE_URL is missing. Stopped before connecting.');
  // Parse offline. Do not pass the raw URL or its query overrides to the driver.
  // URL parser exceptions can contain the input, so only surface our own errors.
  try {
    const url = new URL(raw);
    const host = url.hostname.replace(/^\[|\]$/g, '');
    const database = decodeURIComponent(url.pathname.slice(1));
    const user = decodeURIComponent(url.username);
    const password = decodeURIComponent(url.password);
    if (!['postgres:', 'postgresql:'].includes(url.protocol) || !host || !database || !user || !password ||
        /[\x00-\x1f\x7f]/.test(host + database + user) || url.hash) throw new Error();
    const allowed = new Set(['sslmode','pgbouncer','channel_binding']);
    for (const key of url.searchParams.keys()) if (!allowed.has(key)) throw new Error();
    const sslmode = url.searchParams.get('sslmode') || 'verify-full';
    if (!['require','verify-full','verify-ca'].includes(sslmode)) throw new Error();
    return {host, database, user, password, port:Number(url.port || 5432)};
  } catch {
    throw new Error('Check CLARIS_DATABASE_URL. Use a PostgreSQL URI with an explicit hostname, database, user, and password, and TLS enabled.');
  }
}
export function displayTarget(target:ReturnType<typeof personalTarget>) {
  console.log('Hostname: ' + target.host);
  console.log('Database: ' + target.database);
  console.log('Database user: ' + target.user);
}
export function createPool(target:ReturnType<typeof personalTarget>) {
  return new pg.Pool({...target, ssl:{rejectUnauthorized:true,...(existsSync(certificate)?{ca:readFileSync(certificate,'utf8')}:{})}, application_name:'claris_frontdesk',
    options:'-c search_path=claris_frontdesk', connectionTimeoutMillis:10000});
}
