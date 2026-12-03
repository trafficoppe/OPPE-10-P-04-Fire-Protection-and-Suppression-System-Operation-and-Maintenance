'use strict';

// Add only to the separate domain-restricted Apps Script companion, not public doGet/doPost.
const ELI_DEPTS_ = ['งานจราจรและความปลอดภัย','ศูนย์การเรียนรู้มหิดล','มหิดลสิทธาคาร','อาคารสิริวิทยา','อาคารศาลายา กองกายภาพฯ','สถานีไฟฟ้าย่อยมหิดล','อาคารบำบัดน้ำเสีย'];
const ELI_REG_ = 'ทะเบียนโคมไฟฉุกเฉิน';
const ELI_HIST_ = 'ประวัติตรวจโคมไฟฉุกเฉินรายตัว';
const ELI_REG_H_ = ['รหัสโคมไฟ','เวลาที่ระบบรับ','หน่วยงาน','ตัวที่','จุดติดตั้ง','รหัสรายการ','ลายนิ้วมือข้อมูล'];
const ELI_HIST_H_ = ['รหัสรายการ','เวลาที่ระบบรับ','หน่วยงาน','วันที่ตรวจ','จุดติดตั้ง','ชั้น','ทดสอบการทำงาน','สถานะแบตเตอรี่','ผู้ตรวจสอบ','หมายเหตุ','ลายนิ้วมือข้อมูล','รหัสโคมไฟ','ตัวที่'];
const ELI_ACTIONS_ = ['ปกติ','ไม่ปกติ'];
const ELI_REPLIES_ = {
 unauthorized:'บัญชีนี้ยังไม่มีสิทธิ์ใช้งานทะเบียนโคมไฟฉุกเฉินของหน่วยงานที่เลือก',
 unavailable:'ยังไม่สามารถเข้าถึงแหล่งข้อมูลทะเบียนโคมไฟฉุกเฉิน',
 invalid:'ข้อมูลที่ระบุไม่ถูกต้องหรือไม่ครบ',
 duplicate_asset:'มีโคมไฟตัวที่นี้ในหน่วยงานแล้ว',
 invalid_asset:'ไม่พบโคมไฟในทะเบียนของหน่วยงานนี้',
 request_conflict:'รหัสคำขอนี้ถูกใช้กับข้อมูลอื่นแล้ว',
 busy:'ระบบกำลังบันทึกรายการอื่น โปรดลองใหม่ด้วยรหัสเดิม'
};
function eliFail_(status){return {status,message:ELI_REPLIES_[status]};}
function eliText_(v,max,required,multiline=false){
 if(v==null&&!required)return '';
 if(typeof v!=='string')throw Error('invalid');
 const s=(multiline?v.replace(/\r\n?/g,'\n'):v).normalize('NFC').trim();
 const controls=multiline?/[\u0000-\u0009\u000B-\u001F\u007F]/:/[\u0000-\u001F\u007F]/;
 if((required&&!s)||s.length>max||controls.test(s))throw Error('invalid');
 return s;
}
function eliActor_(dept){
 if(typeof dept!=='string'||!ELI_DEPTS_.includes(dept))return null;
 try{
  const email=String(Session.getActiveUser().getEmail()||'').trim().toLowerCase();
  if(!/^[^@\s]+@mahidol\.ac\.th$/.test(email))return null;
  const raw=PropertiesService.getScriptProperties().getProperty('EMERGENCY_LIGHT_NATIVE_ASSET_OPERATORS_JSON');
  const config=JSON.parse(raw||'{}');
  if(!config||Array.isArray(config)||!Object.prototype.hasOwnProperty.call(config,dept))return null;
  const users=config[dept];
  if(!Array.isArray(users)||!users.some(v=>typeof v==='string'&&v.trim().toLowerCase()===email))return null;
  return email;
 }catch(_){return null;}
}
function eliRun_(dept,fn,write){
 const actor=eliActor_(dept);
 if(!actor)return eliFail_('unauthorized');
 return eliRunAs_(actor,fn,write);
}
// Runs fn for an actor whose identity AND department permission were already verified by the caller.
function eliRunAs_(actor,fn,write){
 if(typeof actor!=='string'||!actor)return eliFail_('unauthorized');
 let lock;
 try{
  if(write){
   lock=LockService.getScriptLock();
   if(!lock.tryLock(12000))return eliFail_('busy');
  }
  return fn(actor);
 }catch(e){
  return eliFail_(Object.prototype.hasOwnProperty.call(ELI_REPLIES_,e.message)?e.message:'unavailable');
 }finally{if(lock&&lock.hasLock())lock.releaseLock();}
}
function eliBook_(){
 const id=String(PropertiesService.getScriptProperties().getProperty('EMERGENCY_LIGHT_NATIVE_WORKBOOK_ID')||'').trim();
 if(!/^[A-Za-z0-9_-]{20,100}$/.test(id))throw Error('unavailable');
 return SpreadsheetApp.openById(id);
}
function eliRows_(ss,name,headers,headerOnly=false){
 // Production Traffic workbook: verify the exact two pre-created tabs and their ids. Never create a fallback tab.
 const setting=name===ELI_REG_?'EMERGENCY_LIGHT_NATIVE_REGISTER_SHEET_ID':name===ELI_HIST_?'EMERGENCY_LIGHT_NATIVE_ITEM_LOG_SHEET_ID':'';
 const gid=setting?PropertiesService.getScriptProperties().getProperty(setting):'';
 const sh=gid&&/^\d{1,12}$/.test(gid)?ss.getSheetByName(name):null;
 if(!sh||String(sh.getSheetId())!==gid||sh.getLastRow()<1)throw Error('unavailable');
 if(sh.getLastColumn()!==headers.length)throw Error('unavailable');
 const range=sh.getRange(1,1,headerOnly?1:sh.getLastRow(),headers.length);
 const all=range.getValues();
 if(!headers.every((v,i)=>v===all[0][i]))throw Error('unavailable');
 return {sh,rows:all.slice(1)};
}
function eliStore_(ss,bucket,name,headers,row){
 const sh=bucket.sh;
 if(!sh||sh.getLastRow()<1)throw Error('unavailable');
 // Mark all new cells plain text. Preserve leading zeroes on numbers and block formulas.
 sh.getRange(sh.getLastRow()+1,1,1,row.length).setNumberFormat('@').setValues([row]);
 SpreadsheetApp.flush();
}
function eliSafe_(s){return /^[=+@'\-]/.test(s)?"'"+s:s;}
function eliKey_(parts){
 return Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,JSON.stringify(parts),Utilities.Charset.UTF_8));
}
function eliReq_(s){
 if(typeof s!=='string'||!/^[A-Za-z0-9][A-Za-z0-9-]{15,79}$/.test(s))throw Error('invalid');
 return s;
}
function eliAssetReq_(s){
 if(typeof s!=='string'||!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(s))throw Error('invalid');
 return s;
}
function eliDate_(s,now){
 if(typeof s!=='string'||!/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(s)||s.slice(0,4)==='0000')throw Error('invalid');
 const d=new Date(s+'T00:00:00Z');
 if(!Number.isFinite(d.getTime())||d.toISOString().slice(0,10)!==s||s>Utilities.formatDate(now,'Asia/Bangkok','yyyy-MM-dd'))throw Error('invalid');
 return s;
}
function eliStamp_(now){return Utilities.formatDate(now,'Asia/Bangkok','yyyy-MM-dd HH:mm:ss');}
function eliDisplayDate_(x,ss){return x instanceof Date?Utilities.formatDate(x,ss.getSpreadsheetTimeZone(),'yyyy-MM-dd'):String(x||'');}
function eliAsset_(rows,dept,id){
 const found=rows.filter(r=>r[2]===dept&&r[0]===id);
 if(found.length!==1)throw Error(found.length?'unavailable':'invalid_asset');
 return found[0];
}
function eliAssetView_(row){return {assetId:String(row[0]),assetNo:String(row[3]),location:String(row[4])};}
function eliHistoryView_(r,ss){return {inspectionDate:eliDisplayDate_(r[3],ss),testStatus:String(r[6]||''),batteryStatus:String(r[7]||''),inspectorName:String(r[8]??''),note:String(r[9]??''),floor:String(r[5]??'')};}
function eliIsRecord_(x){return x&&typeof x==='object'&&!Array.isArray(x);}
function eliFieldSet_(x,allowed){return eliIsRecord_(x)&&Object.keys(x).every(k=>allowed.includes(k));}

function listEmergencyLightAssets(department){
 return eliRun_(department,()=>eliListCore_(department),false);
}
function eliListCore_(department){
  const ss=eliBook_(),rows=eliRows_(ss,ELI_REG_,ELI_REG_H_).rows;
  eliRows_(ss,ELI_HIST_,ELI_HIST_H_,true); // Verify both tabs before the form presents itself as connected.
  const items=rows.filter(r=>r[2]===department).map(eliAssetView_).sort((a,b)=>a.assetNo.localeCompare(b.assetNo,'th',{numeric:true}));
  return {status:'success',items};
}
function addEmergencyLightAsset(department,asset,requestId){
 return eliRun_(department,actor=>eliAddCore_(department,asset,requestId,actor),true);
}
function eliAddCore_(department,asset,requestId,actor){
 {
  if(!eliFieldSet_(asset,['assetNo','location']))throw Error('invalid');
  const req=eliReq_(requestId);
  const assetNo=eliText_(asset.assetNo,40,true),location=eliText_(asset.location,200,true);
  const digest=eliKey_([department,actor,assetNo,location]);
  const ss=eliBook_(), b=eliRows_(ss,ELI_REG_,ELI_REG_H_);
  eliRows_(ss,ELI_HIST_,ELI_HIST_H_,true);
  const same=b.rows.filter(r=>r[2]===department&&r[5]===req);
  if(same.length>1)throw Error('unavailable');
  if(same.length){
   if(same[0][6]!==digest)throw Error('request_conflict');
   return {status:'success',requestId:req,duplicate:true,...eliAssetView_(same[0])};
  }
  const labelKey=s=>String(s).normalize('NFKC').toLowerCase();
  if(b.rows.some(r=>r[2]===department&&labelKey(r[3])===labelKey(assetNo)))throw Error('duplicate_asset');
  const assetId=Utilities.getUuid();
  eliStore_(ss,b,ELI_REG_,ELI_REG_H_,[assetId,eliStamp_(new Date()),department,eliSafe_(assetNo),eliSafe_(location),req,digest]);
  return {status:'success',requestId:req,assetId,assetNo,location};
 }
}
function inspectEmergencyLightAsset(department,inspection,requestId){
 return eliRun_(department,actor=>eliInspectCore_(department,inspection,requestId,actor),true);
}
function eliInspectCore_(department,inspection,requestId,actor){
 {
  if(!eliFieldSet_(inspection,['assetId','inspectionDate','testStatus','batteryStatus','inspectorName','note','floor']))throw Error('invalid');
  const req=eliReq_(requestId), assetId=eliAssetReq_(inspection.assetId), now=new Date(), inspectionDate=eliDate_(inspection.inspectionDate,now);
  const t=inspection.testStatus,b=inspection.batteryStatus;
  if(!ELI_ACTIONS_.includes(t)||!ELI_ACTIONS_.includes(b))throw Error('invalid');
  const floor=eliText_(inspection.floor,50,false), name=eliText_(inspection.inspectorName,150,true),note=eliText_(inspection.note,2000,false,true);
  const ss=eliBook_(), assets=eliRows_(ss,ELI_REG_,ELI_REG_H_),asset=eliAsset_(assets.rows,department,assetId);
  const log=eliRows_(ss,ELI_HIST_,ELI_HIST_H_);
  const digest=eliKey_([department,actor,assetId,inspectionDate,t,b,floor,name,note]);
  const same=log.rows.filter(r=>r[2]===department&&r[0]===req);
  if(same.length>1)throw Error('unavailable');
  if(same.length){
   if(same[0][10]!==digest)throw Error('request_conflict');
   return {status:'success',requestId:req,assetId,inspectionDate,duplicate:true};
  }
  eliStore_(ss,log,ELI_HIST_,ELI_HIST_H_,[req,eliStamp_(now),department,inspectionDate,eliSafe_(String(asset[4])),eliSafe_(floor),t,b,eliSafe_(name),eliSafe_(note),digest,assetId,eliSafe_(String(asset[3]))]);
  return {status:'success',requestId:req,assetId,inspectionDate};
 }
}
function listEmergencyLightAssetHistory(department,assetId){
 return eliRun_(department,()=>eliHistoryCore_(department,assetId),false);
}
function eliHistoryCore_(department,assetId){
 {
  const id=eliAssetReq_(assetId), ss=eliBook_();
  eliAsset_(eliRows_(ss,ELI_REG_,ELI_REG_H_).rows,department,id);
  const rows=eliRows_(ss,ELI_HIST_,ELI_HIST_H_).rows.filter(r=>r[2]===department&&r[11]===id)
    .sort((a,b)=>eliDisplayDate_(b[3],ss).localeCompare(eliDisplayDate_(a[3],ss))||String(b[1]).localeCompare(String(a[1])))
    .map(r=>eliHistoryView_(r,ss));
  return {status:'success',rows};
 }
}


const ELI_SLUGS_ = Object.freeze({
 traffic:'งานจราจรและความปลอดภัย',
 mlc:'ศูนย์การเรียนรู้มหิดล',
 sitthakarn:'มหิดลสิทธาคาร',
 siriwittaya:'อาคารสิริวิทยา',
 salaya:'อาคารศาลายา กองกายภาพฯ',
 substation:'สถานีไฟฟ้าย่อยมหิดล',
 wastewater:'อาคารบำบัดน้ำเสีย'
});
function emergencyLightInventoryPage_(e){
 const slug=e&&e.parameter&&e.parameter.dept;
 const repeated=e&&e.parameters&&e.parameters.dept&&e.parameters.dept.length!==1;
 if(repeated||typeof slug!=='string'||!Object.prototype.hasOwnProperty.call(ELI_SLUGS_,slug)||!eliActor_(ELI_SLUGS_[slug])){
  return HtmlService.createHtmlOutput('<!doctype html><html lang="th"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><h1>ไม่ได้รับสิทธิ์เปิดทะเบียนโคมไฟฉุกเฉิน</h1><p>กรุณาใช้บัญชีมหิดลที่ได้รับอนุญาตและเปิดจากหน่วยงานของคุณ</p></html>').setTitle('ทะเบียนโคมไฟฉุกเฉิน');
 }
 return HtmlService.createHtmlOutputFromFile('EmergencyLightInventory').setTitle('ทะเบียนโคมไฟฉุกเฉิน');
}



/** Called by the existing fire doGet only; unrelated requests continue unchanged. */
function fireEmergencyProtectedPage_(e){
 const view=e&&e.parameter&&e.parameter.view;
 if(view==='emergency-light-bridge')return fireEmergencyBridgePage_(e);
 if(view==='emergency-light'||view==='emergency-light-monthly')return HtmlService.createHtmlOutput('');
 return null; // Preserve all unrelated existing doGet behavior.
}
