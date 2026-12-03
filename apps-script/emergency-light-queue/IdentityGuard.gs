/** Additive safety guard. No migration, deletion or rewriting historical rows. */
function fireText_(v) { return String(v == null ? '' : v).trim(); }
function fireRequireUnique_(ss, code, department) {
  return fireExtResolve_(ss, code, department).row;
}
function doPost(e) {
  var lock = LockService.getScriptLock();
  try {
    if (!lock.tryLock(30000)) throw new Error('มีการบันทึกข้อมูลพร้อมกัน กรุณาลองใหม่');
    var data = JSON.parse(e.postData.contents);
    var lightMode = fireLightPublicMode_(data && data.action);
    if (lightMode) {
      if (e.postData.contents.length > 16000) return fireLightPublicError_(Error('invalid'));
      // No-login submissions go to the review queue only (คิวรอตรวจรับโคมไฟฉุกเฉิน.gs), never to the official tabs.
      return elqReceiveLocked_(data);
    }
    var ss = SpreadsheetApp.openById(FIRE_SHEET_ID);
    if (data.action === 'alarm_inspection') return alarmSave_(ss,data);
    if (data.action === 'emergency_light_inspection') return alarmJson_({status:'unauthorized'});
    if (data.action === 'inspection' || data.action === 'refill_chemical' || data.action === 'add_extinguisher') {
      fireExtNormalizeWrite_(ss, data);
    } else throw new Error('ไม่รู้จักคำสั่ง');
    var scopedRequest = Object.assign({}, e, {postData: Object.assign({}, e.postData, {contents: JSON.stringify(data)})});
    return fireOriginalPost_(scopedRequest);
  } catch (error) {
    return ContentService.createTextOutput(JSON.stringify({status:'error', message:error.message || String(error)})).setMimeType(ContentService.MimeType.JSON);
  } finally { if (lock.hasLock()) lock.releaseLock(); }
}

// Alarm workflow v1.11. Append-only, separate sheet, no default inspection results.
var ALARM_SHEET_ = 'บันทึกตรวจระบบแจ้งเหตุเพลิงไหม้';
var ALARM_DEPTS_ = ['งานจราจรและความปลอดภัย','ศูนย์การเรียนรู้มหิดล','มหิดลสิทธาคาร','อาคารสิริวิทยา','อาคารศาลายา กองกายภาพฯ','สถานีไฟฟ้าย่อยมหิดล','อาคารบำบัดน้ำเสีย'];
function alarmJson_(obj){return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);}
function alarmSheet_(ss){var s=ss.getSheetByName(ALARM_SHEET_);if(!s)throw Error('ไม่พบชีทบันทึกตรวจระบบแจ้งเหตุเพลิงไหม้');var h=s.getRange(1,1,1,12).getValues()[0];if(h[0]!=='รหัสรายการ'||h[1]!=='วันเวลาที่ตรวจ'||h[2]!=='หน่วยงาน'||h[3]!=='ผู้ตรวจ'||h[11]!=='หมายเหตุ')throw Error('หัวชีทระบบแจ้งเหตุไม่ตรงกับฟอร์ม');return s;}
function alarmSave_(ss,d){
 if(ALARM_DEPTS_.indexOf(d.department)<0)throw Error('หน่วยงานไม่ถูกต้อง');
 if(!/^[a-zA-Z0-9-]{16,80}$/.test(String(d.requestId||'')))throw Error('รหัสรายการไม่ถูกต้อง');
 var name=fireText_(d.inspectorName),note=fireText_(d.note);
 if(!name||name.length>150||note.length>2000)throw Error('กรุณาตรวจชื่อผู้ตรวจและหมายเหตุ');
 if(!Array.isArray(d.checks)||d.checks.length!==7||d.checks.some(function(v){return v!=='ปกติ'&&v!=='ไม่ปกติ';}))throw Error('กรุณาเลือกผลตรวจให้ครบทั้ง 7 ข้อ');
 var s=alarmSheet_(ss),rows=s.getDataRange().getValues();
 for(var i=1;i<rows.length;i++)if(String(rows[i][0])===d.requestId){
  if(rows[i][2]!==d.department||rows[i][3]!==name||JSON.stringify(rows[i].slice(4,11))!==JSON.stringify(d.checks)||String(rows[i][11]||'')!==note)throw Error('รหัสรายการซ้ำแต่ข้อมูลไม่ตรง กรุณาตรวจประวัติ');
  return alarmJson_({status:'success',requestId:d.requestId,duplicate:true});
 }
 var stamp=Utilities.formatDate(new Date(),'Asia/Bangkok','yyyy-MM-dd HH:mm:ss');
 // setValues with RAW strings escaped against formula injection for free-text fields.
 var safe=function(v){return /^[=+@-]/.test(v)?"'"+v:v;};
 s.appendRow([d.requestId,stamp,d.department,safe(name)].concat(d.checks,[safe(note)]));
 SpreadsheetApp.flush();return alarmJson_({status:'success',requestId:d.requestId,timestamp:stamp});
}
function alarmReport_(e){try{
 var p=e.parameter||{},month=String(p.month||''),dept=String(p.department||'');
 if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(month))throw Error('เดือนรายงานไม่ถูกต้อง');
 if(dept&&ALARM_DEPTS_.indexOf(dept)<0)throw Error('หน่วยงานไม่ถูกต้อง');
 var rows=alarmSheet_(SpreadsheetApp.openById(FIRE_SHEET_ID)).getDataRange().getValues(),latest={};
 for(var i=1;i<rows.length;i++){var r=rows[i],stamp=r[1] instanceof Date?Utilities.formatDate(r[1],'Asia/Bangkok','yyyy-MM-dd HH:mm:ss'):String(r[1]);
  if(stamp.slice(0,7)!==month||ALARM_DEPTS_.indexOf(r[2])<0||(dept&&r[2]!==dept))continue;
  var old=latest[r[2]];if(!old||stamp>old.timestamp||(stamp===old.timestamp&&i>old.row))latest[r[2]]={department:r[2],timestamp:stamp,checks:r.slice(4,11).map(function(v){return v==='ปกติ'||v==='ไม่ปกติ'?v:null;}),requestId:String(r[0]),row:i};
 }
 return alarmJson_({status:'success',month:month,rows:Object.keys(latest).map(function(k){var r=latest[k];delete r.row;return r;})});
 }catch(err){return alarmJson_({status:'error',message:err.message||String(err)});}}

// OPPE-10-F-03-01: แยกข้อมูลโคมไฟฉุกเฉินจากชีทระบบแจ้งเหตุเดิม
const EMERGENCY_LIGHT_SHEET_='บันทึกตรวจโคมไฟฉุกเฉิน';
const EMERGENCY_LIGHT_HEADERS_=['รหัสรายการ','เวลาที่ระบบรับ','หน่วยงาน','วันที่ตรวจ','จุดติดตั้ง','ชั้น','ทดสอบการทำงาน','สถานะแบตเตอรี่','ผู้ตรวจสอบ','หมายเหตุ','ลายนิ้วมือข้อมูล'];
function emergencyLightDate_(value,today){
  const s=String(value||'');
  if(!/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(s)||s.slice(0,4)==='0000')throw Error('วันที่ตรวจไม่ถูกต้อง');
  const d=new Date(s+'T00:00:00Z');
  if(!Number.isFinite(d.getTime())||d.toISOString().slice(0,10)!==s)throw Error('วันที่ตรวจไม่ถูกต้อง');
  if(s>today)throw Error('วันที่ตรวจต้องไม่เกินวันนี้');
  return s;
}
function emergencyLightSheet_(ss,create){
  let sheet=ss.getSheetByName(EMERGENCY_LIGHT_SHEET_);
  if(!sheet&&!create)return null;
  if(!sheet)sheet=ss.insertSheet(EMERGENCY_LIGHT_SHEET_);
  if(sheet.getLastRow()===0&&create)sheet.appendRow(EMERGENCY_LIGHT_HEADERS_);
  if(sheet.getLastRow()===0)return null;
  const h=sheet.getRange(1,1,1,EMERGENCY_LIGHT_HEADERS_.length).getValues()[0];
  if(!EMERGENCY_LIGHT_HEADERS_.every((key,i)=>h[i]===key))throw Error('หัวตารางโคมไฟฉุกเฉินไม่ตรง ไม่ได้บันทึกทับข้อมูลเดิม');
  return sheet;
}
function emergencyLightSave_(ss,data){
  const requestId=String(data.requestId||'');
  if(!/^[a-zA-Z0-9-]{16,80}$/.test(requestId))throw Error('รหัสรายการไม่ถูกต้อง');
  const department=fireText_(data.department);
  if(ALARM_DEPTS_.indexOf(department)<0)throw Error('ไม่พบหน่วยงานในแบบฟอร์ม');
  const now=new Date();
  const inspectionDate=emergencyLightDate_(data.inspectionDate,Utilities.formatDate(now,'Asia/Bangkok','yyyy-MM-dd'));
  const testStatus=data.testStatus,batteryStatus=data.batteryStatus;
  const answers=['ปกติ','ไม่ปกติ'];
  if(!answers.includes(testStatus)||!answers.includes(batteryStatus))throw Error('กรุณาเลือกผลทดสอบและสถานะแบตเตอรี่');
  const location=fireText_(data.location),floor=fireText_(data.floor),name=fireText_(data.inspectorName),note=fireText_(data.note);
  if(!location||location.length>200||!floor||floor.length>50||!name||name.length>150||note.length>2000)throw Error('กรุณาตรวจจุดติดตั้ง ชั้น ชื่อผู้ตรวจสอบ และหมายเหตุ');
  const key=Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,JSON.stringify([department,inspectionDate,location,floor,testStatus,batteryStatus,name,note]),Utilities.Charset.UTF_8));
  const sheet=emergencyLightSheet_(ss,true); // doPost ล็อกให้ก่อนเรียก
  const rows=sheet.getDataRange().getValues();
  for(let i=1;i<rows.length;i++)if(String(rows[i][0])===requestId){
    if(rows[i][10]!==key)throw Error('รหัสรายการซ้ำแต่ข้อมูลไม่ตรง');
    return alarmJson_({status:'success',requestId,duplicate:true});
  }
  const safe=s=>/^[=+\-@\t\r]/.test(s)?"'"+s:s; // ไม่ให้ข้อความกลายเป็นสูตรในชีท
  const stamp=Utilities.formatDate(now,'Asia/Bangkok','yyyy-MM-dd HH:mm:ss');
  sheet.appendRow([requestId,stamp,department,inspectionDate,safe(location),safe(floor),testStatus,batteryStatus,safe(name),safe(note),key]);
  SpreadsheetApp.flush();
  return alarmJson_({status:'success',requestId,inspectionDate});
}
function emergencyLightViewerAllowed_(){
  // ห้ามใช้บัญชีเจ้าของที่เป็น getEffectiveUser แทนผู้ดูเว็บที่ไม่ได้เข้าสู่ระบบ
  const viewer=fireText_(Session.getActiveUser().getEmail()).toLowerCase();
  if(!/^[^@\s]+@mahidol\.ac\.th$/.test(viewer))return false;
  const list=fireText_(PropertiesService.getScriptProperties().getProperty('EMERGENCY_LIGHT_REPORT_ALLOWED_EMAILS')).toLowerCase().split(/[\s,;]+/);
  return list.includes(viewer);
}
function emergencyLightReport_(e){
  try{
    if(!emergencyLightViewerAllowed_())return alarmJson_({status:'unauthorized'});
    const p=e.parameter||{},month=fireText_(p.month),scope=fireText_(p.scope);
    if(!/^[0-9]{4}-(0[1-9]|1[0-2])$/.test(month))throw Error('เดือนรายงานไม่ถูกต้อง');
    const utilityScope='งานสาธารณูปโภคและระบบอาคาร',pairScope='ศูนย์การเรียนรู้มหิดลและอาคารสิริวิทยา';
    const allowed=scope===utilityScope?['อาคารบำบัดน้ำเสีย','สถานีไฟฟ้าย่อยมหิดล','อาคารสิริวิทยา','อาคารศาลายา กองกายภาพฯ']:scope===pairScope?['ศูนย์การเรียนรู้มหิดล','อาคารสิริวิทยา']:scope==='อาคารมหิดลสิทธาคาร'?['มหิดลสิทธาคาร']:scope&&ALARM_DEPTS_.includes(scope)?[scope]:scope?null:ALARM_DEPTS_;
    if(!allowed)throw Error('หน่วยงานรายงานไม่ถูกต้อง');
    const ss=SpreadsheetApp.openById(FIRE_SHEET_ID),sheet=emergencyLightSheet_(ss,false);
    if(!sheet)return alarmJson_({status:'success',rows:[]});
    const rows=sheet.getDataRange().getValues().slice(1).flatMap(r=>{
      const inspectionDate=r[3] instanceof Date?Utilities.formatDate(r[3],ss.getSpreadsheetTimeZone(),'yyyy-MM-dd'):fireText_(r[3]);
      if(inspectionDate.slice(0,7)!==month||!allowed.includes(r[2]))return [];
      return [{inspectionDate,department:r[2],location:String(r[4]??''),floor:String(r[5]??''),testStatus:r[6],batteryStatus:r[7],inspectorName:String(r[8]??''),note:String(r[9]??'')}];
    }).sort((a,b)=>a.inspectionDate.localeCompare(b.inspectionDate)||a.department.localeCompare(b.department));
    return alarmJson_({status:'success',rows});
  }catch(error){
    return alarmJson_({status:'error',message:'ยังอ่านผลตรวจโคมไฟฉุกเฉินไม่ได้'});
  }
}
