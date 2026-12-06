import {createHash,randomBytes,scrypt} from 'node:crypto';
import {Router, type Response} from 'express';
import type pg from 'pg';

export async function staffPasswordHash(password:string,salt:string){
  return new Promise<string>((resolve,reject)=>scrypt(password,salt,32,(error,key)=>{
    if(error)reject(error);else resolve(key.toString('hex'));
  }));
}
export const inviteDigest=(code:string)=>createHash('sha256').update(code).digest();
const activeInvite=`SELECT i.centre_id,c.name AS centre,i.role FROM staff_invites i
  JOIN centres c ON c.id=i.centre_id
  WHERE i.token_hash=$1 AND i.redeemed_by IS NULL AND i.expires_at>clock_timestamp()`;

export function registrationRouter(pool:pg.Pool){
  const router=Router();
  function inviteForm(res:Response,status=200,error=''){
    res.status(status).render('register',{invite:null,error,code:'',name:'',login:''});
  }
  router.get('/',(_req,res)=>inviteForm(res));
  router.post(['/verify','/'],async(req,res)=>{
    const code=typeof req.body?.code==='string'?req.body.code.trim():'';
    const unavailable=()=>inviteForm(res,400,'This invite is unavailable. Ask the person who invited you for a new code.');
    if(!/^[A-Za-z0-9_-]{43}$/.test(code)){unavailable();return;}
    const hash=inviteDigest(code);
    const {rows:[invite]}=await pool.query(activeInvite,[hash]);
    if(!invite){unavailable();return;}
    const name=typeof req.body.name==='string'?req.body.name.trim():'';
    const login=typeof req.body.login==='string'?req.body.login.trim().toLowerCase():'';
    const form=(status:number,error:string)=>res.status(status).render('register',{invite,code,name,login,error});
    if(req.path==='/verify'){form(200,'');return;}
    const password=req.body.password;
    if(!name || name.length>80 || /[\x00-\x1f\x7f]/.test(name) ||
        !/^[a-z0-9][a-z0-9._-]{2,39}$/.test(login) ||
        typeof password!=='string' || password.length<12 || password.length>128){
      form(400,'Check your name, username and password against the instructions below.');return;
    }
    const salt=randomBytes(16).toString('hex'),passwordHash=await staffPasswordHash(password,salt);
    const db=await pool.connect();
    try {
      await db.query('BEGIN');
      const {rows:[grant]}=await db.query(activeInvite+' FOR UPDATE OF i',[hash]);
      if(!grant){await db.query('ROLLBACK');unavailable();return;}
      let readerId=null;
      if(grant.role==='radiologist'){
        const reader=await db.query('INSERT INTO radiologists(centre_id,name) VALUES($1,$2) RETURNING id',[grant.centre_id,name]);
        readerId=reader.rows[0].id;
      }
      const staff=await db.query(`INSERT INTO staff(centre_id,radiologist_id,name,login,salt,password_hash)
        VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(login) DO NOTHING RETURNING id`,[grant.centre_id,readerId,name,login,salt,passwordHash]);
      if(!staff.rowCount){
        await db.query('ROLLBACK');form(409,'That username is in use. Choose a different one.');return;
      }
      const consumed=await db.query(`UPDATE staff_invites SET redeemed_by=$2,redeemed_at=clock_timestamp()
        WHERE token_hash=$1 AND redeemed_by IS NULL AND expires_at>clock_timestamp()`,[hash,staff.rows[0].id]);
      if(!consumed.rowCount){await db.query('ROLLBACK');unavailable();return;}
      await db.query('COMMIT');
      res.redirect(303,'/login?created=1');
    }catch(error){await db.query('ROLLBACK');throw error;}finally{db.release();}
  });
  return router;
}
