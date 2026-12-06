import {createHash, randomBytes} from 'node:crypto';
import {Router} from 'express';
import type pg from 'pg';

const digest=(token:string)=>createHash('sha256').update(token).digest();

export function patientRouter(pool:pg.Pool) {
  const router=Router();
  router.use((_req,res,next)=>{
    res.set({'Referrer-Policy':'no-referrer','Cache-Control':'private, no-store','X-Robots-Tag':'noindex, nofollow'});
    next();
  });
  router.get(['/:token','/:token/download'],async(req,res)=>{
    const download=req.path.endsWith('/download');
    const unavailable=()=>res.status(404).render('patient',{report:null});
    const token=req.params.token;
    if(typeof token!=='string' || !/^[A-Za-z0-9_-]{43}$/.test(token)){unavailable();return;}
    // Both requests check the grant and select the exact immutable signed version.
    const {rows}=await pool.query(`SELECT s.version,s.signed_at,s.snapshot->>'study' AS study,
        s.snapshot->>'patient' AS patient,s.snapshot->>'ref' AS ref,s.snapshot->>'centre' AS centre,
        s.snapshot->>'signer' AS signer,l.expires_at ${download?',s.pdf':''}
      FROM patient_links l JOIN signed_reports s USING(order_id,version)
      WHERE l.token_hash=$1 AND l.revoked_at IS NULL AND l.expires_at>statement_timestamp()
        AND NOT EXISTS(SELECT 1 FROM signed_reports newer WHERE newer.order_id=s.order_id AND newer.version>s.version)`,
      [digest(token)]);
    const report=rows[0];
    if(!report){unavailable();return;}
    if(download){
      res.attachment(report.ref+'-v'+report.version+'.pdf').type('application/pdf').send(report.pdf);
    } else res.render('patient',{report,downloadPath:'/patient/'+token+'/download'});
  });
  router.use((_req,res)=>res.status(404).render('patient',{report:null}));
  return router;
}

export function managePatientLinks(pool:pg.Pool) {
  const router=Router();
  router.all('/studies/:id/versions/:version/patient-link{/:action}',async(req,res)=>{
    const {id,version,action}=req.params,staff=res.locals.staff;
    const issuing=req.method==='POST' && !action;
    const revoking=req.method==='POST' && action==='revoke';
    if(!((req.method==='GET' && !action)||issuing||revoking) || !/^\d{1,9}$/.test(id) || !/^\d{1,9}$/.test(version)){
      res.sendStatus(404);return;
    }
    const db=await pool.connect();
    try {
      await db.query('BEGIN');
      // Serialize issuing/revoking with reassignment, signing, and other link changes.
      const owned=await db.query(`SELECT id FROM orders WHERE id=$1 AND centre_id=$2 AND radiologist_id=$3
        ${issuing||revoking?'FOR UPDATE':''}`,[id,staff.centre_id,staff.radiologist_id]);
      const signed=owned.rowCount && await db.query(`SELECT version,snapshot->>'ref' AS ref,snapshot->>'patient' AS patient,
          snapshot->>'study' AS study FROM signed_reports WHERE order_id=$1 ORDER BY version DESC LIMIT 1`,[id]);
      const report=signed && signed.rows[0];
      if(!report || report.version!==Number(version)){
        await db.query('ROLLBACK');res.status(404).send('Report unavailable.');return;
      }
      const path='/doctor/studies/'+id+'/versions/'+version+'/patient-link';
      if(revoking) {
        if(!/^\d{1,10}$/.test(String(req.body.link_id))){await db.query('ROLLBACK');res.sendStatus(400);return;}
        await db.query(`UPDATE patient_links SET revoked_at=clock_timestamp()
          WHERE order_id=$1 AND version=$2 AND id::bigint=$3 AND revoked_at IS NULL`,[id,version,req.body.link_id]);
        await db.query('COMMIT');res.redirect(303,path);return;
      }
      const selectLink=`SELECT id,expires_at,revoked_at,revoked_at IS NULL AND expires_at>statement_timestamp() AS active
        FROM patient_links WHERE order_id=$1 AND version=$2 ORDER BY id DESC LIMIT 1`;
      let link=(await db.query(selectLink,[id,version])).rows[0];
      let patientUrl='';
      if(issuing && !link?.active){
        const token=randomBytes(32).toString('base64url');
        const created=await db.query(`INSERT INTO patient_links(order_id,version,token_hash,issued_by)
          VALUES($1,$2,$3,$4) RETURNING id,expires_at,revoked_at,true AS active`,[id,version,digest(token),staff.id]);
        link=created.rows[0];
        patientUrl=res.app.locals.localOrigin+'/patient/'+token;
      }
      await db.query('COMMIT');
      res.render('manage-link',{report,id,path,link,patientUrl});
    } catch(e){await db.query('ROLLBACK');throw e;} finally{db.release();}
  });
  return router;
}
