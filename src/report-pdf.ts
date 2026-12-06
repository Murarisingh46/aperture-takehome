import PDFDocument from 'pdfkit';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const regular=require.resolve('dejavu-fonts-ttf/ttf/DejaVuSans.ttf');
const bold=require.resolve('dejavu-fonts-ttf/ttf/DejaVuSans-Bold.ttf');

export interface SignedSnapshot {
  ref:string; study:string; patient:string; patientRef:string; centre:string; signer:string;
  template:string; findings:string; impression:string; version:number; signedAt:string; fromRevision:number;
}

export function renderReport(s:SignedSnapshot):Promise<Buffer> {
  return new Promise((resolve,reject)=>{
    const doc=new PDFDocument({size:'A4',margin:48,bufferPages:true,info:{Title:s.ref+' · Signed report v'+s.version,Author:s.signer}});
    const chunks:Buffer[]=[];
    doc.on('data',chunk=>chunks.push(chunk));
    doc.on('error',reject);
    doc.on('end',()=>resolve(Buffer.concat(chunks)));
    doc.registerFont('Regular',regular).registerFont('Bold',bold);
    const ink='#203739',muted='#506969',green='#13695f';
    const signed=new Intl.DateTimeFormat('en-GB',{dateStyle:'medium',timeStyle:'medium',timeZone:'Asia/Kolkata'}).format(new Date(s.signedAt))+' IST';
    doc.font('Bold').fillColor(green).fontSize(12).text(s.centre);
    doc.moveDown(1.2).fillColor(ink).fontSize(23).text(s.study);
    doc.moveDown(.2).font('Regular').fontSize(10).fillColor(muted)
      .text(s.ref+'   /   '+(s.version===1?'Original report':'Amended report')+'   /   Version '+s.version);
    doc.moveDown(1.3).font('Bold').fillColor(ink).fontSize(12).text(s.patient);
    doc.font('Regular').fontSize(10).fillColor(muted).text('Patient ID   '+s.patientRef);
    doc.moveDown(1.1);
    for(const [heading,body] of [['Findings',s.findings],['Impression',s.impression]]) {
      if(doc.y>doc.page.height-130) doc.addPage();
      doc.font('Bold').fontSize(12).fillColor(green).text(heading);
      doc.moveDown(.25).font('Regular').fontSize(11).fillColor(ink).text(body.trim()?body:'—',{lineGap:3});
      doc.moveDown(1.2);
    }
    if(doc.y>doc.page.height-115) doc.addPage();
    doc.font('Bold').fontSize(11).text('Signed by '+s.signer);
    doc.font('Regular').fontSize(10).fillColor(muted).text(signed);
    const {count}=doc.bufferedPageRange();
    for(let i=0;i<count;i++){
      doc.switchToPage(i);
      doc.page.margins.bottom=0;
      doc.font('Regular').fontSize(8).fillColor(muted).text(s.ref+'   ·   v'+s.version+'   |   '+(i+1)+' / '+count,48,doc.page.height-30,{align:'right',width:doc.page.width-96,lineBreak:false});
    }
    doc.end();
  });
}
