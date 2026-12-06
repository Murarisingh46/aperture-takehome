import {randomBytes} from 'node:crypto';
import {inviteDigest} from './accounts.js';
import {createPool,personalTarget} from './connection.js';

async function main(){
  const [code,role,...extra]=process.argv.slice(2);
  if(!code || !['desk','radiologist'].includes(role) || extra.length){
    console.error('Usage: npm run invite -- <centre code> <desk|radiologist>');process.exitCode=1;return;
  }
  const pool=createPool(personalTarget());
  try{
    const token=randomBytes(32).toString('base64url');
    const result=await pool.query(`INSERT INTO staff_invites(token_hash,centre_id,role)
      SELECT $1,id,$3 FROM centres WHERE code=$2 RETURNING expires_at`,[inviteDigest(token),code.toUpperCase(),role]);
    if(!result.rowCount){console.error('Centre code not found.');process.exitCode=1;return;}
    console.log('Centre:',code.toUpperCase(),' Role:',role,' Expires:',result.rows[0].expires_at.toISOString());
    console.log('Invite code:',token);
  }finally{await pool.end();}
}
main().catch(()=>{console.error('Invite creation failed. Check the database target and invite migration.');process.exitCode=1;});
