import {Router} from 'express';
import type pg from 'pg';

const columns='key,study,name,findings,impression,revision';
export async function studyTemplate(db:pg.Pool|pg.PoolClient,centre:number,study:string){
  const result=await db.query('SELECT '+columns+' FROM report_templates WHERE centre_id=$1 AND study=$2',[centre,study]);
  return result.rows[0];
}

export function templatesRouter(pool:pg.Pool){
  const router=Router();
  router.get('/',async(_req,res)=>{
    const {rows}=await pool.query('SELECT key,study,name,revision FROM report_templates WHERE centre_id=$1 ORDER BY study',[res.locals.staff.centre_id]);
    res.render('templates',{templates:rows});
  });
  router.get('/:key',async(req,res)=>{
    const {rows}=await pool.query('SELECT '+columns+' FROM report_templates WHERE centre_id=$1 AND key=$2',[res.locals.staff.centre_id,req.params.key]);
    if(!rows.length){res.sendStatus(404);return;}
    res.render('template-edit',{template:rows[0],saved:req.query.saved==='1',error:'',conflict:false});
  });
  router.post('/:key',async(req,res)=>{
    const {name,findings,impression,revision}=req.body;
    const centre=res.locals.staff.centre_id,key=req.params.key;
    const valid=typeof name==='string' && name.trim().length>0 && name.length<=100 &&
      typeof findings==='string' && findings.length<=12000 && typeof impression==='string' && impression.length<=12000 &&
      typeof revision==='string' && /^[1-9]\d{0,8}$/.test(revision);
    if(!valid){res.status(400).send('Check the template name and section lengths.');return;}
    const updated=await pool.query(`UPDATE report_templates SET name=$3,findings=$4,impression=$5,revision=revision+1
      WHERE centre_id=$1 AND key=$2 AND revision=$6`,[centre,key,name.trim(),findings,impression,revision]);
    const path='/templates/'+encodeURIComponent(key);
    if(updated.rowCount){res.redirect(303,path+'?saved=1');return;}
    const current=await pool.query('SELECT study FROM report_templates WHERE centre_id=$1 AND key=$2',[centre,key]);
    if(!current.rowCount){res.sendStatus(404);return;}
    res.status(409).render('template-edit',{template:{key,study:current.rows[0].study,name,findings,impression,revision},saved:false,
      error:'Another editor saved a change. Open the latest template to compare it with your edits below.',conflict:true});
  });
  return router;
}
