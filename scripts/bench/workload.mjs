import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {orderId,patientId} from './seed.mjs';

const operations=['search','book','draft','report'];
const limits={search:200,book:100,draft:100,report:100};
const expectedPdf=Buffer.from('%PDF-');
const activeCentres=Array.from({length:20},(_,i)=>1+i*25);
const percentile=(sorted,p)=>sorted[Math.ceil(sorted.length*p)-1];
export async function workload(base,pool,password){
  const sessions=new Map(),revisions=new Map(),pdfs=new Map();
  for(const c of activeCentres){
    const access={};
    for(const role of ['desk','doctor']){
      const res=await fetch(base+'/login',{method:'POST',redirect:'manual',body:new URLSearchParams({login:role+'-'+c,password})});
      assert.equal(res.status,303);
      access[role]=res.headers.get('set-cookie').split(';')[0];
      await res.arrayBuffer();
    }
    sessions.set(c,access);
    const {rows:[s]}=await pool.query('SELECT pdf FROM signed_reports WHERE order_id=$1 AND version=1',[orderId(c,0)]);
    pdfs.set(c,s.pdf);
  }
  const times=Object.fromEntries(operations.map(k=>[k,[]]));
  const writeOnly=[];
  // All four clients stay active. Each rotates over five disjoint centres and
  // cycles through all four operations; there are no deliberate write conflicts.
  async function phase(steps,measured){
    const run=async lane=>{
      for(let step=0;step<steps;step++){
        const cycle=Math.floor(step/4);
        const c=activeCentres[lane*5+cycle%5],credentials=sessions.get(c);
        const op=operations[(step+lane)%4];
        let path,body,role='desk',headers={},expectedSearch;
        const draftId=orderId(c,8),ref='ST-'+(orderId(c,37+cycle)+10000);
        if(op==='search'){
          const queries=[ref,'B'+c+'-P'+(37+cycle),'River','MRI knee','zz-no-such-patient'];
          const index=(cycle+Math.floor(cycle/5)+lane)%5;
          expectedSearch=index!==4;
          path='/?q='+encodeURIComponent(queries[index]); headers['HX-Request']='true';
        }else if(op==='book'){
          path='/orders';body={bookingKey:randomUUID(),patient:String(patientId(c,cycle)),study:'CT brain'};
        }else if(op==='draft'){
          role='doctor';path='/doctor/studies/'+draftId+'/draft';
          const revision=revisions.get(draftId)||0;
          body={template_key:'ct-brain-v1',findings:'Benchmark revision '+(revision+1),impression:'Synthetic draft',revision:String(revision),base_version:'0'};
        }else{
          role='doctor';path='/doctor/studies/'+orderId(c,0)+'/versions/1/pdf';
        }
        headers.cookie=credentials[role];
        const options={headers,redirect:'manual',signal:AbortSignal.timeout(30000)};
        if(body){options.method='POST';options.body=new URLSearchParams(body);}
        const start=performance.now();
        const res=await fetch(base+path,options);
        let bytes=Buffer.from(await res.arrayBuffer()),end=performance.now();
        if(op==='draft'){
          assert.equal(res.status,303);assert.equal(res.headers.get('location'),'/doctor/studies/'+draftId);
          if(measured)writeOnly.push(end-start);
          const editor=await fetch(base+res.headers.get('location'),{headers:{cookie:credentials.doctor},redirect:'manual',signal:AbortSignal.timeout(30000)});
          bytes=Buffer.from(await editor.arrayBuffer());end=performance.now();
          assert.equal(editor.status,200);
          assert(bytes.toString().includes(body.findings+'</textarea>'));
          revisions.set(draftId,Number(body.revision)+1);
        }else if(op==='search'){
          assert.equal(res.status,200);
          const html=bytes.toString();assert(html.includes('<table'));assert.equal(html.includes('<tr id="row-'),expectedSearch);
        }else if(op==='book'){
          assert.equal(res.status,204);assert.equal(JSON.parse(res.headers.get('hx-trigger')).worklistChanged.kind,'book');
        }else{
          assert.equal(res.status,200);assert.match(res.headers.get('content-type'),/application\/pdf/);
          assert(bytes.subarray(0,5).equals(expectedPdf) && bytes.equals(pdfs.get(c)));
        }
        if(measured)times[op].push(end-start);
      }
    };
    const workers=await Promise.allSettled([0,1,2,3].map(run));
    for(const worker of workers)if(worker.status==='rejected')throw worker.reason;
  }
  console.log('Warming all four routes (20 requests per operation)...');
  await phase(20,false);
  console.log('Measuring 200 requests per operation with four concurrent clients...');
  await phase(200,true);
  const count=await pool.query('SELECT count(*)::int AS n FROM orders');
  assert.equal(count.rows[0].n,1000220);
  const results=operations.map(op=>{
    const sorted=times[op].sort((a,b)=>a-b),p95=percentile(sorted,.95);
    return {operation:op,n:sorted.length,p50_ms:+percentile(sorted,.5).toFixed(2),p95_ms:+p95.toFixed(2),target_ms:limits[op],pass:p95<limits[op]};
  });
  console.table(results);
  console.log('Draft POST alone, before redirected editor GET, p95:',percentile(writeOnly.sort((a,b)=>a-b),.95).toFixed(2),'ms');
  console.log('Final orders:',count.rows[0].n,'· All timed responses validated.');
}
