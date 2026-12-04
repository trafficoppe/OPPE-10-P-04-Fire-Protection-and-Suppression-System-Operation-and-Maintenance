'use strict';
// P-04 additive private queue importer. No HTTP handlers or existing-file edits.
const P04_IMP_REG_ = 'ทะเบียนโคมไฟฉุกเฉิน';
const P04_IMP_HIST_ = 'ประวัติตรวจโคมไฟฉุกเฉินรายตัว';
const P04_IMP_REG_H_ = ['รหัสโคมไฟ','เวลาที่ระบบรับ','หน่วยงาน','ตัวที่','จุดติดตั้ง','รหัสรายการ','ลายนิ้วมือข้อมูล'];
const P04_IMP_HIST_H_ = ['รหัสรายการ','เวลาที่ระบบรับ','หน่วยงาน','วันที่ตรวจ','จุดติดตั้ง','ชั้น','ทดสอบการทำงาน','สถานะแบตเตอรี่','ผู้ตรวจสอบ','หมายเหตุ','ลายนิ้วมือข้อมูล','รหัสโคมไฟ','ตัวที่'];
const P04_IMP_ACTIONS_ = ['ปกติ','ไม่ปกติ'];
const P04_IMP_REPLIES_ = {
 unauthorized:'บัญชีนี้ยังไม่มีสิทธิ์ใช้งานทะเบียนโคมไฟฉุกเฉินของหน่วยงานที่เลือก',
 unavailable:'ยังไม่สามารถเข้าถึงแหล่งข้อมูลทะเบียนโคมไฟฉุกเฉิน',
 invalid:'ข้อมูลที่ระบุไม่ถูกต้องหรือไม่ครบ',
 duplicate_asset:'มีโคมไฟตัวที่นี้ในหน่วยงานแล้ว',
 invalid_asset:'ไม่พบโคมไฟในทะเบียนของหน่วยงานนี้',
 request_conflict:'รหัสคำขอนี้ถูกใช้กับข้อมูลอื่นแล้ว',
 busy:'ระบบกำลังบันทึกรายการอื่น โปรดลองใหม่ด้วยรหัสเดิม'
};
const P04_IMP_SLUGS_ = Object.freeze({"traffic":"งานจราจรและความปลอดภัย","mlc":"ศูนย์การเรียนรู้มหิดล","sitthakarn":"มหิดลสิทธาคาร","siriwittaya":"อาคารสิริวิทยา","salaya":"อาคารศาลายา กองกายภาพฯ","substation":"สถานีไฟฟ้าย่อยมหิดล","wastewater":"อาคารบำบัดน้ำเสีย"});

function p04ImpFail_(status){return {status,message:P04_IMP_REPLIES_[status]};}

function p04ImpText_(v,max,required,multiline=false){
 if(v==null&&!required)return '';
 if(typeof v!=='string')throw Error('invalid');
 const s=(multiline?v.replace(/\r\n?/g,'\n'):v).normalize('NFC').trim();
 const controls=multiline?/[\u0000-\u0009\u000B-\u001F\u007F]/:/[\u0000-\u001F\u007F]/;
 if((required&&!s)||s.length>max||controls.test(s))throw Error('invalid');
 return s;
}

function p04ImpBook_(){
 const id=String(PropertiesService.getScriptProperties().getProperty('P04_IMPORT_TARGET_ID')||'').trim();
 if(!/^[A-Za-z0-9_-]{20,100}$/.test(id))throw Error('unavailable');
 return SpreadsheetApp.openById(id);
}

function p04ImpRows_(ss,name,headers,headerOnly=false){
 // Production Traffic workbook: verify the exact two pre-created tabs and their ids. Never create a fallback tab.
 const setting=name===P04_IMP_REG_?'P04_IMPORT_REGISTER_GID':name===P04_IMP_HIST_?'P04_IMPORT_HISTORY_GID':'';
 const gid=setting?PropertiesService.getScriptProperties().getProperty(setting):'';
 const sh=gid&&/^\d{1,12}$/.test(gid)?ss.getSheetByName(name):null;
 if(!sh||String(sh.getSheetId())!==gid||sh.getLastRow()<1)throw Error('unavailable');
 if(sh.getLastColumn()!==headers.length)throw Error('unavailable');
 const range=sh.getRange(1,1,headerOnly?1:sh.getLastRow(),headers.length);
 const all=range.getValues();
 if(!headers.every((v,i)=>v===all[0][i]))throw Error('unavailable');
 return {sh,rows:all.slice(1)};
}

function p04ImpStore_(ss,bucket,name,headers,row){
 const sh=bucket.sh;
 if(!sh||sh.getLastRow()<1)throw Error('unavailable');
 // Mark all new cells plain text. Preserve leading zeroes on numbers and block formulas.
 sh.getRange(sh.getLastRow()+1,1,1,row.length).setNumberFormat('@').setValues([row]);
 SpreadsheetApp.flush();
}

function p04ImpSafe_(s){return /^[=+@'\-]/.test(s)?"'"+s:s;}

function p04ImpKey_(parts){
 return Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,JSON.stringify(parts),Utilities.Charset.UTF_8));
}

function p04ImpReq_(s){
 if(typeof s!=='string'||!/^[A-Za-z0-9][A-Za-z0-9-]{15,79}$/.test(s))throw Error('invalid');
 return s;
}

function p04ImpAssetReq_(s){
 if(typeof s!=='string'||!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(s))throw Error('invalid');
 return s;
}

function p04ImpDate_(s,now){
 if(typeof s!=='string'||!/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(s)||s.slice(0,4)==='0000')throw Error('invalid');
 const d=new Date(s+'T00:00:00Z');
 if(!Number.isFinite(d.getTime())||d.toISOString().slice(0,10)!==s||s>Utilities.formatDate(now,'Asia/Bangkok','yyyy-MM-dd'))throw Error('invalid');
 return s;
}

function p04ImpStamp_(now){return Utilities.formatDate(now,'Asia/Bangkok','yyyy-MM-dd HH:mm:ss');}

function p04ImpDisplayDate_(x,ss){return x instanceof Date?Utilities.formatDate(x,ss.getSpreadsheetTimeZone(),'yyyy-MM-dd'):String(x||'');}

function p04ImpAsset_(rows,dept,id){
 const found=rows.filter(r=>r[2]===dept&&r[0]===id);
 if(found.length!==1)throw Error(found.length?'unavailable':'invalid_asset');
 return found[0];
}

function p04ImpAssetView_(row){return {assetId:String(row[0]),assetNo:String(row[3]),location:String(row[4])};}

function p04ImpIsRecord_(x){return x&&typeof x==='object'&&!Array.isArray(x);}

function p04ImpFieldSet_(x,allowed){return p04ImpIsRecord_(x)&&Object.keys(x).every(k=>allowed.includes(k));}

function p04ImpAddCore_(department,asset,requestId,actor){
 {
  if(!p04ImpFieldSet_(asset,['assetNo','location']))throw Error('invalid');
  const req=p04ImpReq_(requestId);
  const assetNo=p04ImpText_(asset.assetNo,40,true),location=p04ImpText_(asset.location,200,true);
  const digest=(actor==='p04-immediate-public-v1'?'web:':'')+p04ImpKey_([department,actor,assetNo,location]);
  const ss=p04ImpBook_(), b=p04ImpRows_(ss,P04_IMP_REG_,P04_IMP_REG_H_);
  p04ImpRows_(ss,P04_IMP_HIST_,P04_IMP_HIST_H_,true);
  const same=b.rows.filter(r=>r[2]===department&&r[5]===req);
  if(same.length>1)throw Error('unavailable');
  if(same.length){
   if(same[0][6]!==digest)throw Error('request_conflict');
   return {status:'success',requestId:req,duplicate:true,...p04ImpAssetView_(same[0])};
  }
  const labelKey=s=>String(s).normalize('NFKC').toLowerCase();
  if(b.rows.some(r=>r[2]===department&&labelKey(r[3])===labelKey(assetNo)))throw Error('duplicate_asset');
  const assetId=Utilities.getUuid();
  p04ImpStore_(ss,b,P04_IMP_REG_,P04_IMP_REG_H_,[assetId,p04ImpStamp_(new Date()),department,p04ImpSafe_(assetNo),p04ImpSafe_(location),req,digest]);
  return {status:'success',requestId:req,assetId,assetNo,location};
 }
}

function p04ImpInspectCore_(department,inspection,requestId,actor){
 {
  if(!p04ImpFieldSet_(inspection,['assetId','inspectionDate','testStatus','batteryStatus','inspectorName','note','floor']))throw Error('invalid');
  const req=p04ImpReq_(requestId), assetId=p04ImpAssetReq_(inspection.assetId), now=new Date(), inspectionDate=p04ImpDate_(inspection.inspectionDate,now);
  const t=inspection.testStatus,b=inspection.batteryStatus;
  if(!P04_IMP_ACTIONS_.includes(t)||!P04_IMP_ACTIONS_.includes(b))throw Error('invalid');
  const floor=p04ImpText_(inspection.floor,50,false), name=p04ImpText_(inspection.inspectorName,150,true),note=p04ImpText_(inspection.note,2000,false,true);
  const ss=p04ImpBook_(), assets=p04ImpRows_(ss,P04_IMP_REG_,P04_IMP_REG_H_),asset=p04ImpAsset_(assets.rows,department,assetId);
  const log=p04ImpRows_(ss,P04_IMP_HIST_,P04_IMP_HIST_H_);
  const direct=actor==='p04-immediate-public-v1';
  const digest=(direct?'web:':'')+p04ImpKey_([department,actor,assetId,inspectionDate,t,b,floor,name,note]);
  const same=log.rows.filter(r=>r[2]===department&&r[0]===req);
  if(same.length>1)throw Error('unavailable');
  if(same.length){
   if(same[0][10]!==digest)throw Error('request_conflict');
   return {status:'success',requestId:req,assetId,inspectionDate,duplicate:true};
  }
  p04ImpStore_(ss,log,P04_IMP_HIST_,P04_IMP_HIST_H_,[req,p04ImpStamp_(now),department,inspectionDate,p04ImpSafe_(String(asset[4])),p04ImpSafe_(floor),t,b,p04ImpSafe_(name),p04ImpSafe_(direct?'[บันทึกจากเว็บ ไม่ยืนยันตัวตน] '+note:note),digest,assetId,p04ImpSafe_(String(asset[3]))]);
  return {status:'success',requestId:req,assetId,inspectionDate};
 }
}

/* Direct Fire Pages connection. Department slugs identify records, not accounts. */
const P04_IMPQ_SHEET_ = 'คิวรอตรวจรับ';
const P04_IMPQ_HEAD_ = ['เลขอ้างอิง','เวลาที่ระบบรับ','ประเภท','หน่วยงาน','รหัสโคมไฟ','ตัวที่','จุดติดตั้ง','วันที่ตรวจ','ทดสอบการทำงาน','สถานะแบตเตอรี่','ผู้ตรวจสอบ (ที่กรอก)','หมายเหตุ','รหัสคำขอ','ลายนิ้วมือข้อมูล','สถานะ','ผู้ตรวจรับ','เวลาตรวจรับ','ผลการนำเข้า'];
const P04_IMPQ_C_ = Object.freeze({ref:0,time:1,kind:2,dept:3,assetId:4,assetNo:5,location:6,date:7,test:8,battery:9,inspector:10,note:11,req:12,digest:13,status:14,reviewer:15,reviewedAt:16,result:17});
const P04_IMPQ_KIND_ = Object.freeze({add:'เพิ่มโคมไฟ', inspect:'ผลตรวจ'});
const P04_IMPQ_ST_ = Object.freeze({pending:'รอตรวจสอบ', approve:'อนุมัติ', reject:'ไม่อนุมัติ', done:'นำเข้าแล้ว', fail:'นำเข้าไม่สำเร็จ'});

// Only an installable Sheets edit trigger should call this private function.
// Install in the same project as the legacy writer, never in the HTTP intake project.
function p04QueueApprove_(e) {
  const p=PropertiesService.getScriptProperties(), cfg=k=>String(p.getProperty('P04_IMPORT_'+k)||'').trim();
  const rng=e&&e.range, book=e&&e.source, queueId=cfg('QUEUE_ID');
  if(cfg('ENABLE')!=='true'||!cfg('PROJECT_ID')||ScriptApp.getScriptId()!==cfg('PROJECT_ID')||
      !rng||!book||!queueId||book.getId()!==queueId||queueId===cfg('TARGET_ID'))return;
  const sh=rng.getSheet(), row=rng.getRow(), col=P04_IMPQ_C_.status+1;
  if(sh.getParent().getId()!==queueId||String(sh.getSheetId())!==cfg('QUEUE_GID')||
      sh.getName()!==P04_IMPQ_SHEET_||row<2||rng.getColumn()!==col||
      rng.getNumColumns()!==1||rng.getNumRows()!==1)return;
  const reviewer=String(e.user&&e.user.getEmail&&e.user.getEmail()||'').trim().toLowerCase();
  const value=String(e.value||''), before=String(e.oldValue||'');
  if(value!==P04_IMPQ_ST_.approve&&value!==P04_IMPQ_ST_.reject)return;
  let reviewers;
  try{reviewers=JSON.parse(cfg('REVIEWERS_JSON'));}catch(_){return;}
  if(!/^[^@\s]+@mahidol\.ac\.th$/.test(reviewer)||!reviewers||typeof reviewers!=='object'||
      ![P04_IMPQ_ST_.pending,P04_IMPQ_ST_.fail].includes(before))return;
  const lock=LockService.getScriptLock();
  if(!lock.tryLock(25000)){console.warn('P-04 importer busy; verify queue row before retry');return;}
  try {
    if(sh.getLastColumn()!==P04_IMPQ_HEAD_.length)return;
    const header=sh.getRange(1,1,1,P04_IMPQ_HEAD_.length).getValues()[0];
    if(!P04_IMPQ_HEAD_.every((h,i)=>header[i]===h))return;
    const q=sh.getRange(row,1,1,P04_IMPQ_HEAD_.length).getValues()[0];
    const dept=q[P04_IMPQ_C_.dept];
    if(!Object.values(P04_IMP_SLUGS_).includes(dept)||q[P04_IMPQ_C_.status]!==value||!/^EL\d{6}-[A-Z2-9]{6}$/.test(String(q[P04_IMPQ_C_.ref])))return;
    // Legacy array grants Traffic only; new maps grant explicit named teams.
    const allowed=Array.isArray(reviewers)?(dept===P04_IMP_SLUGS_.traffic?reviewers:[]):(Object.prototype.hasOwnProperty.call(reviewers,dept)?reviewers[dept]:[]);
    if(!Array.isArray(allowed)||!allowed.includes(reviewer))return;
    const finish=(status,note)=>{sh.getRange(row,col,1,4).setValues([[status,reviewer,p04ImpStamp_(new Date()),note]]);SpreadsheetApp.flush();};
    if(value===P04_IMPQ_ST_.reject){finish(P04_IMPQ_ST_.reject,'ไม่นำเข้า');return;}
    // Stable across reviewers, so a retry after a partial failure cannot duplicate a row.
    const req=String(q[P04_IMPQ_C_.req]), actor='review-queue:'+queueId;
    const clean=i=>String(q[i]||'').replace(/^'/,'');
    let out;
    try {
      if(q[P04_IMPQ_C_.kind]===P04_IMPQ_KIND_.add) out=p04ImpAddCore_(dept,{assetNo:clean(P04_IMPQ_C_.assetNo),location:clean(P04_IMPQ_C_.location)},req,actor);
      else if(q[P04_IMPQ_C_.kind]===P04_IMPQ_KIND_.inspect) out=p04ImpInspectCore_(dept,{
        assetId:String(q[P04_IMPQ_C_.assetId]),inspectionDate:p04ImpDisplayDate_(q[P04_IMPQ_C_.date],book),
        testStatus:String(q[P04_IMPQ_C_.test]),batteryStatus:String(q[P04_IMPQ_C_.battery]),
        inspectorName:clean(P04_IMPQ_C_.inspector),note:clean(P04_IMPQ_C_.note)
      },req,actor);
    }catch(err){out=p04ImpFail_(Object.hasOwn(P04_IMP_REPLIES_,err.message)?err.message:'unavailable');}
    if(out&&out.status==='success')finish(P04_IMPQ_ST_.done,'นำเข้าแล้ว'+(out.duplicate?' (มีอยู่แล้ว)':'')+(out.assetId?' รหัสโคมไฟ '+out.assetId:''));
    else finish(P04_IMPQ_ST_.fail,'ไม่สำเร็จ: '+(out&&out.message||'ข้อมูลไม่ถูกต้อง'));
  }finally{lock.releaseLock();}
}
