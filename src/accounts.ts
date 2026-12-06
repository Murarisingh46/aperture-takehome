import {scrypt} from 'node:crypto';

export async function staffPasswordHash(password:string,salt:string){
  return new Promise<string>((resolve,reject)=>scrypt(password,salt,32,(error,key)=>{
    if(error)reject(error);else resolve(key.toString('hex'));
  }));
}
