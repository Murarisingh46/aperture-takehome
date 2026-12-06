import {managePatientLinks} from './patient-links.js';
import {Router} from 'express';
import type pg from 'pg';
import {renderReport,type SignedSnapshot} from './report-pdf.js';

import {studyTemplate} from './templates.js';
const ownedStudy=`SELECT o.id,o.study,o.modality,p.name AS patient,p.ref AS patient_ref,
  ('ST-' || (10000+o.id)::text) AS ref FROM orders o
  JOIN patients p ON (p.centre_id,p.id)=(o.centre_id,o.patient_id)
  WHERE o.centre_id=$1 AND o.radiologist_id=$2 AND o.id=$3`;
const latestDraft='SELECT * FROM draft_versions WHERE order_id=$1 ORDER BY revision DESC LIMIT 1';
const historyColumns="version,draft_revision,signed_at,snapshot->>'signer' AS signer";
const historyQuery='SELECT '+historyColumns+' FROM signed_reports WHERE order_id=$1 ORDER BY version DESC';
const emptyDraft={template_key:'',findings:'',impression:'',revision:0,saved_at:null};
const numeric=(s:unknown)=>typeof s==='string' && /^\d{1,9}$/.test(s);

export function doctorRouter(pool:pg.Pool) {
  const router=Router();
  router.use((_req,res,next)=>{
    if(res.locals.staff.radiologist_id==null){res.status(404).send('Study unavailable.');return;}
    next();
  });
  router.use(managePatientLinks(pool));
  router.get('/',async(_req,res)=>{
    const staff=res.locals.staff;
    const {rows}=await pool.query(`SELECT o.id,o.study,p.name AS patient,p.ref AS patient_ref,
      'ST-' || (10000+o.id)::text AS ref,d.saved_at,d.revision,s.version,s.draft_revision,s.signed_at
      FROM orders o JOIN patients p ON (p.centre_id,p.id)=(o.centre_id,o.patient_id)
      LEFT JOIN LATERAL (SELECT saved_at,revision FROM draft_versions WHERE order_id=o.id ORDER BY revision DESC LIMIT 1) d ON true
      LEFT JOIN LATERAL (SELECT version,draft_revision,signed_at FROM signed_reports WHERE order_id=o.id ORDER BY version DESC LIMIT 1) s ON true
      WHERE o.centre_id=$1 AND o.radiologist_id=$2 ORDER BY o.booked_at DESC,o.id DESC`,[staff.centre_id,staff.radiologist_id]);
    res.render('doctor-list',{rows});
  });
  router.use('/studies/:id',(req,res,next)=>{
    if(!/^[1-9]\d{0,8}$/.test(req.params.id)){res.status(404).send('Study unavailable.');return;}
    next();
  });
  router.get('/studies/:id',async(req,res)=>{
    const staff=res.locals.staff;
    const {rows}=await pool.query(`WITH owned AS (${ownedStudy}) SELECT owned.*,d.template_key,d.findings,
      d.impression,d.revision,d.saved_at,h.history FROM owned LEFT JOIN LATERAL (
        SELECT * FROM draft_versions WHERE order_id=owned.id ORDER BY revision DESC LIMIT 1
      ) d ON true CROSS JOIN LATERAL (
        SELECT coalesce(json_agg(item ORDER BY item.version DESC),'[]') AS history FROM
          (SELECT ${historyColumns} FROM signed_reports WHERE order_id=owned.id) item
      ) h`,[staff.centre_id,staff.radiologist_id,req.params.id]);
    if(!rows.length){res.status(404).send('Study unavailable.');return;}
    const study=rows[0], history=study.history;
    const template=await studyTemplate(pool,staff.centre_id,study.study);
    const starting=template && req.query.template===template.key;
    const draft=study.revision?study:starting?{...emptyDraft,template_key:template.key,findings:template.findings,impression:template.impression}:emptyDraft;
    const locked=history.length && history[0].draft_revision===draft.revision && req.query.amend!=='1';
    res.render('draft',{study,draft,history,locked,template,message:'',conflict:false});
  });

  router.get('/studies/:id/versions/:version/pdf',async(req,res)=>{
    const staff=res.locals.staff;
    if(!numeric(req.params.version)){res.status(404).send('Report unavailable.');return;}
    const {rows}=await pool.query(`WITH owned AS (${ownedStudy})
      SELECT s.pdf,owned.ref,s.version FROM owned JOIN signed_reports s ON s.order_id=owned.id WHERE s.version=$4`,
      [staff.centre_id,staff.radiologist_id,req.params.id,req.params.version]);
    if(!rows.length){res.status(404).send('Report unavailable.');return;}
    const report=rows[0];
    res.set('Content-Disposition','inline; filename="'+report.ref+'-v'+report.version+'.pdf"').type('application/pdf').send(report.pdf);
  });

  router.post(['/studies/:id/draft','/studies/:id/sign'],async(req,res)=>{
    const staff=res.locals.staff, signing=req.path.endsWith('/sign');
    const {template_key,findings,impression,revision}=req.body;
    const base=req.body.base_version ?? '0';
    const db=await pool.connect();
    try {
      await db.query('BEGIN');
      const owned=await db.query(ownedStudy+' FOR UPDATE OF o',[staff.centre_id,staff.radiologist_id,req.params.id]);
      if(!owned.rowCount){await db.query('ROLLBACK');res.status(404).send('Study unavailable.');return;}
      const study=owned.rows[0];
      const latest=(await db.query(latestDraft,[study.id])).rows[0] || emptyDraft;
      const history=(await db.query(historyQuery,[study.id])).rows;
      const version=history[0]?.version ?? 0;
      const template=await studyTemplate(db,staff.centre_id,study.study);
      const valid=template && template_key===template.key &&
        numeric(revision) && numeric(base) &&
        typeof findings==='string' && findings.length<=12000 && typeof impression==='string' && impression.length<=12000;
      if(!valid){await db.query('ROLLBACK');res.status(400).send('Invalid template or report fields.');return;}
      const editor='/doctor/studies/'+study.id;
      const rejectEdit=async(status:number,message:string)=>{
        await db.query('ROLLBACK');
        res.status(status).render('draft',{study,history,locked:false,template,
          draft:{...latest,template_key,findings,impression,revision:Number(revision)},
          message,conflict:status===409});
      };
      if(Number(base)!==version || Number(revision)!==latest.revision) {
        // A retried Sign for the same author, input and base already succeeded.
        if(signing && Number(base)+1===version) {
          const replay=await db.query(`SELECT 1 FROM signed_reports WHERE order_id=$1 AND version=$2 AND signed_by=$3
            AND snapshot->>'fromRevision'=$4 AND snapshot->>'findings'=$5 AND snapshot->>'impression'=$6`,
            [study.id,version,staff.id,revision,findings,impression]);
          if(replay.rowCount){await db.query('ROLLBACK');res.redirect(303,editor);return;}
        }
        await rejectEdit(409,'A newer draft or signature was saved in another tab. Your edits are still below. Open the saved version to compare.');return;
      }
      const changed=latest.template_key!==template_key || latest.findings!==findings || latest.impression!==impression;
      if(signing && !findings.trim() && !impression.trim()){
        await rejectEdit(422,'Enter report text before signing.');return;
      }
      if(version){
        const same=await db.query(`SELECT 1 FROM signed_reports WHERE order_id=$1 AND version=$2
          AND snapshot->>'findings'=$3 AND snapshot->>'impression'=$4 AND snapshot->>'template'=$5`,
          [study.id,version,findings,impression,template_key]);
        if(same.rowCount && (signing || latest.revision===history[0].draft_revision)){
          await rejectEdit(422,'Change the report text before saving or signing an amendment.');return;
        }
      }
      let draftRevision=latest.revision;
      if(changed || !draftRevision){
        draftRevision++;
        await db.query(`INSERT INTO draft_versions(order_id,revision,template_key,findings,impression,saved_by)
          VALUES($1,$2,$3,$4,$5,$6)`,[study.id,draftRevision,template_key,findings,impression,staff.id]);
      }
      if(signing){
        const signedAt=new Date().toISOString();
        const snapshot:SignedSnapshot={ref:study.ref,study:study.study,patient:study.patient,patientRef:study.patient_ref,
          centre:staff.centre,signer:staff.name,version:version+1,signedAt,template:template_key,findings,impression,fromRevision:Number(revision)};
        const pdf=await renderReport(snapshot);
        await db.query(`INSERT INTO signed_reports(order_id,version,draft_revision,signed_by,signed_at,snapshot,pdf)
          VALUES($1,$2,$3,$4,$5,$6,$7)`,[study.id,version+1,draftRevision,staff.id,signedAt,snapshot,pdf]);
      }
      await db.query('COMMIT');
      res.redirect(303,editor);
    } catch(e){await db.query('ROLLBACK');throw e;} finally {db.release();}
  });
  return router;
}
