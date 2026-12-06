import express, {type Request, type Response, type NextFunction} from 'express';
import {createHash, randomBytes, randomUUID, timingSafeEqual} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {registrationRouter,staffPasswordHash} from './accounts.js';
import {studies} from './db.js';
import {patientRouter} from './patient-links.js';
import {templatesRouter} from './templates.js';
import {doctorRouter} from './doctor.js';
import {createPool, personalTarget} from './connection.js';

const target = (() => {
  try { return personalTarget(); }
  catch (error) {console.error((error as Error).message);process.exit(1);}
})();
const pool=createPool(target);
try {await pool.query('SELECT id FROM claris_frontdesk.centres LIMIT 1');}
catch {console.error('Could not open the front-desk schema. Check the confirmed personal target, TLS, and setup.');await pool.end();process.exit(1);}
pool.on('error',()=>console.error('A database connection closed unexpectedly.'));
const app=express(), port=Number(process.env.PORT || 4385);
app.disable('x-powered-by');
app.locals.localOrigin='http://127.0.0.1:'+port;
app.set('view engine','ejs');
app.set('views',resolve('views'));
app.use(express.urlencoded({extended:false,limit:'320kb'}));
app.use((_req,res,next)=>{
  res.set({'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'same-origin',
    'Content-Security-Policy':"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; form-action 'self'; base-uri 'none'"});
  next();
});
app.use('/assets',express.static(resolve('public')));
app.get('/assets/htmx.js',(_req,res)=>res.sendFile(resolve('node_modules/htmx.org/dist/htmx.min.js')));
app.get('/assets/inter.woff2',(_req,res)=>res.sendFile(resolve('node_modules/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2')));
const icons=new Map<string,string>();
app.locals.icon=(name:string)=>{
  if(!icons.has(name)) icons.set(name,readFileSync(resolve('node_modules/lucide-static/icons',name+'.svg'),'utf8').replace('<svg ','<svg aria-hidden="true" '));
  return icons.get(name);
};
app.locals.initials=(name:string)=>name.replace(/^Dr /,'').split(' ').map(s=>s[0]).slice(0,2).join('');
app.locals.studies=studies;
const dateFormat=(options:Intl.DateTimeFormatOptions)=>new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Kolkata',...options});
app.locals.time=(date:Date)=>dateFormat({hour:'2-digit',minute:'2-digit',hour12:false}).format(date);
app.locals.day=(date:Date)=>dateFormat({day:'2-digit',month:'short'}).format(date);
app.locals.fullDate=()=>dateFormat({weekday:'short',day:'numeric',month:'short',year:'numeric'}).format(new Date());
app.locals.stamp=(date:Date)=>dateFormat({day:'2-digit',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false}).format(date)+' IST';
const digest=(s:string)=>createHash('sha256').update(s).digest('hex');
const cookie=(req:Request)=>req.headers.cookie?.match(/(?:^|;\s*)aperture=([a-f0-9]{64})(?:;|$)/)?.[1] || '';
app.use((req,res,next)=>{
  if(req.method==='POST' && (req.get('Sec-Fetch-Site')==='cross-site' || (req.get('Origin') && req.get('Origin')!=='http://'+req.get('Host')))) {
    res.status(403).send('This request must originate from this worklist.');return;
  }
  next();
});
app.use('/patient',patientRouter(pool));
app.use('/register',registrationRouter(pool));
app.get('/login',(req,res)=>res.render('login',{error:'',login:'',created:req.query.created==='1'}));
app.post('/login',async(req,res)=>{
  const login=String(req.body.login || '').trim().toLowerCase();
  const {rows}=await pool.query('SELECT * FROM staff WHERE login=$1',[login]);
  const user=rows[0];
  const actual=await staffPasswordHash(String(req.body.password || ''),user?.salt || 'invalid-login');
  if(!user || !timingSafeEqual(Buffer.from(user.password_hash),Buffer.from(actual))) {
    res.status(401).render('login',{login,created:false,error:'Check your username and password, then try again.'});return;
  }
  const token=randomBytes(32).toString('hex');
  await pool.query("INSERT INTO sessions VALUES($1,$2,now()+interval '12 hours')",[digest(token),user.id]);
  res.cookie('aperture',token,{httpOnly:true,sameSite:'strict',maxAge:12*3600*1000}).redirect(303,'/');
});
app.use(async(req,res,next)=>{
  const {rows}=await pool.query(`SELECT s.name,s.id,s.radiologist_id,c.id AS centre_id,c.name AS centre,c.code
    FROM sessions t JOIN staff s ON s.id=t.staff_id JOIN centres c ON c.id=s.centre_id
    WHERE token_hash=$1 AND expires_at>now()`,[digest(cookie(req))]);
  if(!rows.length) {
    if(req.get('HX-Request')) res.set('HX-Redirect','/login').status(401).end();
    else res.redirect(303,'/login');
    return;
  }
  res.locals.staff=rows[0];next();
});
app.post('/logout',async(req,res)=>{
  await pool.query('DELETE FROM sessions WHERE token_hash=$1',[digest(cookie(req))]);
  res.clearCookie('aperture').redirect(303,'/login');
});
app.use('/doctor',doctorRouter(pool));
app.use((req,res,next)=>{
  if(res.locals.staff.radiologist_id!=null) {
    if(req.method==='GET' && req.path==='/') res.redirect(303,'/doctor');
    else res.status(404).send('Study unavailable.');
    return;
  }
  next();
});
app.use('/templates',templatesRouter(pool));
const reportState="CASE WHEN s.version>1 THEN 'amended' WHEN s.version=1 THEN 'signed' WHEN d.revision IS NOT NULL THEN 'draft' ELSE 'none' END";
app.locals.reportLabels={amended:'Amended',signed:'Signed',draft:'Draft',none:'Not started'};
const refSql="('ST-' || (10000+o.id)::text)";
const orderSelect=`SELECT o.*,p.name AS patient,p.ref AS patient_ref,r.name AS owner,${refSql} AS ref,s.version AS report_version,${reportState} AS report_state
  FROM orders o JOIN patients p ON (p.centre_id,p.id)=(o.centre_id,o.patient_id)
  LEFT JOIN radiologists r ON (r.centre_id,r.id)=(o.centre_id,o.radiologist_id)
  LEFT JOIN LATERAL (SELECT version FROM signed_reports WHERE order_id=o.id ORDER BY version DESC LIMIT 1) s ON true
  LEFT JOIN LATERAL (SELECT revision FROM draft_versions WHERE order_id=o.id ORDER BY revision DESC LIMIT 1) d ON true`;
function stringParam(value:unknown){return typeof value==='string'? value.trim().slice(0,100):'';}
async function counts(centre:number){
  return (await pool.query(`SELECT count(*)::int AS total,count(radiologist_id)::int AS assigned,
    count(*) FILTER(WHERE radiologist_id IS NULL)::int AS pending FROM orders WHERE centre_id=$1`,[centre])).rows[0];
}
app.get('/counts',async(_req,res)=>res.render('counts',{counts:await counts(res.locals.staff.centre_id)}));
app.get('/',async(req,res)=>{
  const centre=res.locals.staff.centre_id;
  const q=stringParam(req.query.q), mode=stringParam(req.query.mode);
  const queue=['pending','assigned'].includes(String(req.query.queue))?String(req.query.queue):'all';
  const report=Object.hasOwn(app.locals.reportLabels,String(req.query.report)) || req.query.report==='final' ? String(req.query.report) : '';
  const page=Math.max(1,Math.min(1000000,parseInt(String(req.query.page),10)||1));
  const filters=['o.centre_id=$1'], values:(string|number)[]=[centre];
  if(report==='final') filters.push('s.version IS NOT NULL');
  else if(report){values.push(report);filters.push(reportState+'=$'+values.length);}
  if(queue==='pending') filters.push('o.radiologist_id IS NULL');
  if(queue==='assigned') filters.push('o.radiologist_id IS NOT NULL');
  if(mode && studies.some(s=>s.modality===mode)) {values.push(mode);filters.push('o.modality=$'+values.length);}
  if(q) {
    values.push('%'+q.replace(/[\\%_]/g,'\\$&')+'%');
    const slot='$'+values.length;
    filters.push('('+['p.name','p.ref','o.study',refSql,'r.name'].map(field=>field+' ILIKE '+slot).join(' OR ')+')');
  }
  const size=50;
  const {rows}=await pool.query(orderSelect+' WHERE '+filters.join(' AND ')+
    ' ORDER BY o.booked_at DESC,o.id DESC LIMIT '+(size+1)+' OFFSET '+((page-1)*size),values);
  const model={q,mode,queue,report,page,size,rows:rows.slice(0,size),hasNext:rows.length>size};
  if(req.get('HX-Request')) {res.set('Vary','HX-Request').render('results',model);return;}
  res.render('index',{...model,counts:await counts(centre)});
});
app.get('/booking',async(_req,res)=>{
  const {rows}=await pool.query('SELECT id,name,ref FROM patients WHERE centre_id=$1 ORDER BY name',[res.locals.staff.centre_id]);
  res.render('booking',{patients:rows,bookingKey:randomUUID()});
});
function fail(res:Response,status:number,message:string){res.status(status).type('text/plain').send(message);}
function changed(res:Response,data:Record<string,unknown>){
  res.set('HX-Trigger',JSON.stringify({worklistChanged:data})).status(204).end();
}
const validId=(v:unknown)=>typeof v==='string' && /^\d{1,9}$/.test(v);
app.post('/orders',async(req,res)=>{
  const {patient,study,bookingKey}=req.body, centre=res.locals.staff.centre_id;
  const scan=studies.find(s=>s.name===study);
  if(!scan || !validId(patient) || typeof bookingKey!=='string' || !/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(bookingKey)) {
    fail(res,400,'Choose a registered patient and a scan.');return;
  }
  const {rows}=await pool.query(`INSERT INTO orders(centre_id,patient_id,study,modality,booking_key)
    SELECT centre_id,id,$3,$4,$5 FROM patients WHERE centre_id=$1 AND id=$2
    ON CONFLICT(centre_id,booking_key) DO UPDATE SET booking_key=excluded.booking_key RETURNING id`,
    [centre,patient,scan.name,scan.modality,bookingKey]);
  if(!rows.length){fail(res,404,'This patient is unavailable at your centre.');return;}
  changed(res,{kind:'book',ref:'ST-'+(10000+rows[0].id)});
});
app.get('/orders/:id',async(req,res)=>{
  if(!validId(req.params.id)){fail(res,404,'Study unavailable.');return;}
  const centre=res.locals.staff.centre_id;
  const {rows}=await pool.query(orderSelect+' WHERE o.centre_id=$1 AND o.id=$2',[centre,req.params.id]);
  if(!rows.length){fail(res,404,'Study unavailable.');return;}
  const readers=await pool.query('SELECT id,name FROM radiologists WHERE centre_id=$1 ORDER BY name',[centre]);
  res.render('assignment',{row:rows[0],readers:readers.rows});
});
app.post('/orders/:id/assignment',async(req,res)=>{
  const centre=res.locals.staff.centre_id, {reader,revision}=req.body;
  if(!validId(req.params.id) || !validId(reader) || !validId(revision)){
    fail(res,400,'Choose a radiologist and reopen the study if necessary.');return;
  }
  const result=await pool.query(`UPDATE orders o SET radiologist_id=r.id, revision=o.revision+1
    FROM radiologists r WHERE o.id=$1 AND o.centre_id=$2 AND r.centre_id=o.centre_id AND r.id=$3
      AND o.revision=$4 RETURNING o.id`,[req.params.id,centre,reader,revision]);
  if(!result.rowCount) {
    const own=await pool.query('SELECT 1 FROM orders WHERE id=$1 AND centre_id=$2',[req.params.id,centre]);
    if(!own.rowCount){fail(res,404,'Study unavailable.');return;}
    const allowed=await pool.query('SELECT 1 FROM radiologists WHERE id=$1 AND centre_id=$2',[reader,centre]);
    if(!allowed.rowCount){fail(res,422,'Choose a radiologist at your centre.');return;}
    fail(res,409,'Another staff member updated this study. Close and reopen it to review the current owner.');return;
  }
  changed(res,{kind:'assign',id:result.rows[0].id,ref:'ST-'+(10000+result.rows[0].id)});
});
app.use((err:Error,_req:Request,res:Response,_next:NextFunction)=>{
  console.error("The worklist request failed.");fail(res,500,'The change could not be confirmed. Refresh the worklist before retrying.');
});
const server=app.listen(port,'127.0.0.1',()=>console.log('Aperture is running at http://127.0.0.1:'+port));
let stopping=false;
async function shutdown(){
  if(stopping)return;
  stopping=true;
  server.close(async()=>{await pool.end();process.exit(0);});
}
process.on('SIGINT',shutdown);
process.on('SIGTERM',shutdown);
