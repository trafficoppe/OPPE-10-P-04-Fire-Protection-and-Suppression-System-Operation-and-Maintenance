'use strict';
// Isolated P-04 API. No access to the extinguisher or alarm handlers.
function doGet(e) {
  return fireLightPublicGet_(e);
}
function doPost(e) {
  let lock;
  try {
    const raw = e && e.postData && e.postData.contents;
    if (typeof raw !== 'string' || raw.length > 16000) return fireLightPublicError_(Error('invalid'));
    let body;
    try { body = JSON.parse(raw); } catch (_) { return fireLightPublicError_(Error('invalid')); }
    const mode = fireLightPublicMode_(body && body.action);
    if ((mode !== 'add' && mode !== 'inspect')) return fireLightPublicError_(Error('invalid'));
    const immediate=PropertiesService.getScriptProperties().getProperty('P04_IMMEDIATE_PUBLIC_ENABLE')==='true';
    if (immediate && body.protocol!=='immediate-v1') return fireLightPublicReply_({status:'upgrade_required'});
    if (body.protocol!==undefined && body.protocol!=='immediate-v1') return fireLightPublicError_(Error('invalid'));
    lock = LockService.getScriptLock();
    if (!lock.tryLock(12000)) return fireLightPublicError_(Error('busy'));
    if (immediate) return eliImmediate_(mode,body);
    const {protocol, ...legacy}=body;
    return elqReceiveLocked_(legacy);
  } catch(e) { return fireLightPublicError_(e); } finally {
    if (lock && lock.hasLock()) lock.releaseLock();
  }
}
function eliImmediate_(mode, body) {
  if (!eliFieldSet_(body,['action','dept','requestId','payload','protocol'])) throw Error('invalid');
  const dept=fireLightPublicDepartment_(body.dept), requestId=eliReq_(body.requestId);
  if (!elqDeptOpen_(dept)) return fireLightPublicReply_({status:'queue_closed'});
  if (!elqRateOk_(dept,new Date(),mode==='add')) return fireLightPublicReply_({status:'rate_limited'});
  if (typeof P04DirectWriter==='undefined') return fireLightPublicError_(Error('unavailable'));
  const out=P04DirectWriter.p04SaveImmediate(mode,dept,requestId,body.payload);
  if (!out||typeof out.status!=='string') return fireLightPublicError_(Error('unavailable'));
  return fireLightPublicReply_(out);
}
// Read only. Run from the project editor after entering the three dedicated workbook settings.
function p04CheckTarget() {
  const ss = eliBook_();
  const items = eliRows_(ss, ELI_REG_, ELI_REG_H_).rows.filter(r => r[2] === ELI_SLUGS_.traffic).length;
  eliRows_(ss, ELI_HIST_, ELI_HIST_H_, true);
  console.log('Both headers and IDs verified. Traffic register rows: ' + items);
}

'use strict';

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
const ELI_SLUGS_ = Object.freeze({"traffic":"งานจราจรและความปลอดภัย","mlc":"ศูนย์การเรียนรู้มหิดล","sitthakarn":"มหิดลสิทธาคาร","siriwittaya":"อาคารสิริวิทยา","salaya":"อาคารศาลายา กองกายภาพฯ","substation":"สถานีไฟฟ้าย่อยมหิดล","wastewater":"อาคารบำบัดน้ำเสีย"});

function eliFail_(status){return {status,message:ELI_REPLIES_[status]};}

function eliText_(v,max,required,multiline=false){
 if(v==null&&!required)return '';
 if(typeof v!=='string')throw Error('invalid');
 const s=(multiline?v.replace(/\r\n?/g,'\n'):v).normalize('NFC').trim();
 const controls=multiline?/[\u0000-\u0009\u000B-\u001F\u007F]/:/[\u0000-\u001F\u007F]/;
 if((required&&!s)||s.length>max||controls.test(s))throw Error('invalid');
 return s;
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

function eliIsRecord_(x){return x&&typeof x==='object'&&!Array.isArray(x);}

function eliFieldSet_(x,allowed){return eliIsRecord_(x)&&Object.keys(x).every(k=>allowed.includes(k));}

const FIRE_LIGHT_PUBLIC_API_ = 'fire-light-public-v1';
const FIRE_LIGHT_PUBLIC_ACTIONS_ = Object.freeze({
  emergency_light_list_public:'list',
  emergency_light_history_public:'history',
  emergency_light_add_public:'add',
  emergency_light_inspect_public:'inspect'
});
function fireLightPublicMode_(action) {
  return typeof action==='string'&&Object.prototype.hasOwnProperty.call(FIRE_LIGHT_PUBLIC_ACTIONS_,action)?
    FIRE_LIGHT_PUBLIC_ACTIONS_[action]:'';
}
function fireLightPublicDepartment_(slug) {
  if (typeof slug!=='string'||!Object.prototype.hasOwnProperty.call(ELI_SLUGS_,slug)) throw Error('invalid');
  return ELI_SLUGS_[slug];
}
function fireLightPublicReply_(obj) {
  return ContentService.createTextOutput(JSON.stringify(Object.assign({api:FIRE_LIGHT_PUBLIC_API_},obj))).setMimeType(ContentService.MimeType.JSON);
}
function fireLightPublicError_(e) {
  const key=e&&typeof e.message==='string'&&Object.prototype.hasOwnProperty.call(ELI_REPLIES_,e.message)?
    e.message:'unavailable';
  return fireLightPublicReply_(eliFail_(key));
}
function fireLightPublicValidateParams_(event,keys) {
  const params=event&&event.parameter;
  if(!params||!eliFieldSet_(params,keys))throw Error('invalid');
  const multiple=event.parameters||{};
  keys.forEach(k=>{
    if(params[k]==null||(multiple[k]&&multiple[k].length!==1))throw Error('invalid');
  });
  return params;
}
function fireLightPublicGet_(event) {
  const mode=fireLightPublicMode_(event&&event.parameter&&event.parameter.action);
  if(mode!=='list'&&mode!=='history')return fireLightPublicError_(Error('invalid'));
  try{
    const params=fireLightPublicValidateParams_(event,mode==='list'?['action','dept']:['action','dept','assetId']);
    const dept=fireLightPublicDepartment_(params.dept);
    if (params.dept!=='traffic' && !elqDeptOpen_(dept)) return fireLightPublicReply_({status:'queue_closed'});
    const id=mode==='history'?eliAssetReq_(params.assetId):null;
    const ss=eliBook_(), registry=eliRows_(ss,ELI_REG_,ELI_REG_H_);
    if(mode==='list'){
      eliRows_(ss,ELI_HIST_,ELI_HIST_H_,true);
      const items=registry.rows.filter(r=>r[2]===dept).map(eliAssetView_)
        .sort((a,b)=>a.assetNo.localeCompare(b.assetNo,'th',{numeric:true}));
      return fireLightPublicReply_({status:'success',items:items});
    }
    eliAsset_(registry.rows,dept,id);
    const history=eliRows_(ss,ELI_HIST_,ELI_HIST_H_).rows;
    const rows=history.filter(r=>r[2]===dept&&r[11]===id)
      .sort((a,b)=>eliDisplayDate_(b[3],ss).localeCompare(eliDisplayDate_(a[3],ss))||String(b[1]).localeCompare(String(a[1])))
            .map(r=>elqPublicHistoryRow_(r,ss)); // approved columns only; no inspector names/notes

    return fireLightPublicReply_({status:'success',rows:rows});
  }catch(e){return fireLightPublicError_(e);}
}

'use strict';
/*
 * Emergency-light public submissions WITHOUT login go to a separate review queue, never to the official
 * register/history. Staff approve rows in the queue spreadsheet; only then are they imported into the
 * official tabs (same validated writers as before). Pending rows never change the official inspection status.
 *
 * Script properties:
 *   EMERGENCY_LIGHT_QUEUE_BOOK_ID           queue spreadsheet (created by elqSetup, owned by the deploying account)
 *   EMERGENCY_LIGHT_QUEUE_OPEN_DEPTS_JSON   ["<หน่วยงาน>",...]  departments whose queue is open. Missing/empty = closed for all
 *                                           (fail closed). Set to [] to pause new submissions; queued rows stay and can be reviewed.
 *   EMERGENCY_LIGHT_QUEUE_REVIEWERS_JSON    {"<หน่วยงาน>":["reviewer@mahidol.ac.th",...]}  the ONLY accounts that may approve
 *   EMERGENCY_LIGHT_PUBLIC_LIMITS_JSON      optional {"globalPer10Min":120,"deptPer10Min":40,"deptPerDay":400}
 */
const ELQ_SHEET_ = 'คิวรอตรวจรับ';
const ELQ_HEAD_ = ['เลขอ้างอิง','เวลาที่ระบบรับ','ประเภท','หน่วยงาน','รหัสโคมไฟ','ตัวที่','จุดติดตั้ง','วันที่ตรวจ','ทดสอบการทำงาน','สถานะแบตเตอรี่','ผู้ตรวจสอบ (ที่กรอก)','หมายเหตุ','รหัสคำขอ','ลายนิ้วมือข้อมูล','สถานะ','ผู้ตรวจรับ','เวลาตรวจรับ','ผลการนำเข้า'];
const ELQ_C_ = Object.freeze({ref:0,time:1,kind:2,dept:3,assetId:4,assetNo:5,location:6,date:7,test:8,battery:9,inspector:10,note:11,req:12,digest:13,status:14,reviewer:15,reviewedAt:16,result:17});
const ELQ_KIND_ = Object.freeze({add:'เพิ่มโคมไฟ', inspect:'ผลตรวจ'});
const ELQ_ST_ = Object.freeze({pending:'รอตรวจสอบ', approve:'อนุมัติ', reject:'ไม่อนุมัติ', done:'นำเข้าแล้ว', fail:'นำเข้าไม่สำเร็จ'});
const ELQ_DEFAULT_LIMITS_ = Object.freeze({globalPer10Min:120, deptPer10Min:40, deptPerDay:400});
// Fields that may ever leave the system without login. Names, notes, floor, photos and ids of people are never public.
const ELQ_PUBLIC_HISTORY_FIELDS_ = Object.freeze(['inspectionDate','testStatus','batteryStatus']);
/** Pilot switch: only listed departments may send to the queue. Unset, empty or unreadable = closed. */
function elqDeptOpen_(dept) {
  try {
    const open = JSON.parse(PropertiesService.getScriptProperties().getProperty('EMERGENCY_LIGHT_QUEUE_OPEN_DEPTS_JSON') || '[]');
    return Array.isArray(open) && open.includes(dept);
  } catch (_) { return false; }
}

function elqBook_() {
  const id = String(PropertiesService.getScriptProperties().getProperty('EMERGENCY_LIGHT_QUEUE_BOOK_ID') || '').trim();
  if (!/^[A-Za-z0-9_-]{20,100}$/.test(id)) throw Error('unavailable');
  const sh = SpreadsheetApp.openById(id).getSheetByName(ELQ_SHEET_);
  if (!sh || sh.getLastColumn() !== ELQ_HEAD_.length) throw Error('unavailable');
  const head = sh.getRange(1, 1, 1, ELQ_HEAD_.length).getValues()[0];
  if (!ELQ_HEAD_.every((h, i) => h === head[i])) throw Error('unavailable');
  return sh;
}
function elqRows_(sh) {
  const n = sh.getLastRow();
  return n < 2 ? [] : sh.getRange(2, 1, n - 1, ELQ_HEAD_.length).getValues();
}
function elqLimits_() {
  try {
    const raw = JSON.parse(PropertiesService.getScriptProperties().getProperty('EMERGENCY_LIGHT_PUBLIC_LIMITS_JSON') || '{}');
    const out = Object.assign({}, ELQ_DEFAULT_LIMITS_);
    Object.keys(out).forEach(k => { if (Number.isInteger(raw[k]) && raw[k] > 0 && raw[k] <= 10000) out[k] = raw[k]; });
    return out;
  } catch (_) { return Object.assign({}, ELQ_DEFAULT_LIMITS_); }
}
/** Fixed-window counters (script cache). Called inside doPost's script lock, so increments do not race. */
function elqRateOk_(dept, now, isRegisterAdd=false) {
  const c = CacheService.getScriptCache();
  // Small independent budget for new assets so inspections cannot lock the register.
  const lim = isRegisterAdd ? {globalPer10Min:30,deptPer10Min:12,deptPerDay:40} : elqLimits_();
  const w10 = Math.floor(now.getTime() / 600000), day = Utilities.formatDate(now, 'Asia/Bangkok', 'yyyyMMdd');
  const d = eliKey_([dept]).slice(0, 16);
  const keys = [['elq:g:' + w10, lim.globalPer10Min, 660], ['elq:d:' + d + ':' + w10, lim.deptPer10Min, 660], ['elq:day:' + d + ':' + day, lim.deptPerDay, 21600 /* cache max; day key also changes daily */]];
  if (isRegisterAdd) keys.forEach(entry => { entry[0] = 'elq:add:' + entry[0]; });
  const counts = keys.map(([k]) => Number(c.get(k) || 0));
  if (keys.some(([, max], i) => counts[i] >= max)) return false;
  keys.forEach(([k, , ttl], i) => c.put(k, String(counts[i] + 1), ttl));
  return true;
}
function elqNewRef_(rows, now) {
  const used = new Set(rows.map(r => String(r[ELQ_C_.ref])));
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  for (let i = 0; i < 20; i++) {
    const bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, Utilities.getUuid(), Utilities.Charset.UTF_8);
    let s = '';
    for (let j = 0; j < 6; j++) s += alphabet[(bytes[j] + 256) % alphabet.length];
    const ref = 'EL' + Utilities.formatDate(now, 'Asia/Bangkok', 'yyMMdd') + '-' + s;
    if (!used.has(ref)) return ref;
  }
  throw Error('unavailable');
}
/**
 * Replaces the old direct write. Called ONLY inside doPost's existing script lock.
 * Validates everything server-side, deduplicates, rate-limits, and appends to the review queue only.
 */
function elqReceiveLocked_(data) {
  try {
    if (!eliFieldSet_(data, ['action','dept','requestId','payload'])) throw Error('invalid');
    const mode = fireLightPublicMode_(data.action);
    if (mode !== 'add' && mode !== 'inspect') throw Error('invalid');
    const dept = fireLightPublicDepartment_(data.dept), req = eliReq_(data.requestId), payload = data.payload, now = new Date();
    if (!elqDeptOpen_(dept)) return fireLightPublicReply_({status: 'queue_closed'});   // nothing written anywhere
    let row, digest;
    const ss = eliBook_(), registry = eliRows_(ss, ELI_REG_, ELI_REG_H_);   // official tabs: READ ONLY here
    if (mode === 'add') {
      if (!eliFieldSet_(payload, ['assetNo','location'])) throw Error('invalid');
      const assetNo = eliText_(payload.assetNo, 40, true), location = eliText_(payload.location, 200, true);
      const labelKey = v => String(v).normalize('NFKC').toLowerCase();
      if (registry.rows.some(r => r[2] === dept && labelKey(r[3]) === labelKey(assetNo))) throw Error('duplicate_asset');
      digest = eliKey_([dept, 'queue-add', labelKey(assetNo), location]);
      row = ['', '', ELQ_KIND_.add, dept, '', eliSafe_(assetNo), eliSafe_(location), '', '', '', '', '', req, digest, ELQ_ST_.pending, '', '', ''];
    } else {
      if (!eliFieldSet_(payload, ['assetId','inspectionDate','testStatus','batteryStatus','inspectorName','note','floor'])) throw Error('invalid');
      const id = eliAssetReq_(payload.assetId), day = eliDate_(payload.inspectionDate, now);
      const test = payload.testStatus, battery = payload.batteryStatus;
      if (!ELI_ACTIONS_.includes(test) || !ELI_ACTIONS_.includes(battery)) throw Error('invalid');
      const name = eliText_(payload.inspectorName, 150, true), note = eliText_(payload.note, 2000, false, true);
      const asset = eliAsset_(registry.rows, dept, id);                    // must be an OFFICIAL asset of this department
      digest = eliKey_([dept, 'queue-inspect', id, day, test, battery, name, note]);
      row = ['', '', ELQ_KIND_.inspect, dept, id, eliSafe_(String(asset[3])), eliSafe_(String(asset[4])), day, test, battery, eliSafe_(name), eliSafe_(note), req, digest, ELQ_ST_.pending, '', '', ''];
    }
    const sh = elqBook_(), rows = elqRows_(sh);
    const same = rows.filter(r => r[ELQ_C_.dept] === dept && r[ELQ_C_.req] === req);
    if (same.length) {                                                   // resend of the same submission
      if (same[0][ELQ_C_.digest] !== digest) throw Error('request_conflict');
      return elqReceipt_(same[0], req, true);
    }
    const twin = rows.find(r => r[ELQ_C_.dept] === dept && r[ELQ_C_.digest] === digest && r[ELQ_C_.status] === ELQ_ST_.pending);
    if (twin) return elqReceipt_(twin, req, true);                       // identical content still waiting: no new row
    if (!elqRateOk_(dept, now)) throw Error('rate_limited');
    row[ELQ_C_.ref] = elqNewRef_(rows, now);
    row[ELQ_C_.time] = eliStamp_(now);
    sh.getRange(sh.getLastRow() + 1, 1, 1, row.length).setNumberFormat('@').setValues([row]);
    SpreadsheetApp.flush();
    return elqReceipt_(row, req, false);
  } catch (e) {
    const code = e && ['rate_limited','request_conflict'].includes(e.message) ? e.message : null;
    return code ? fireLightPublicReply_({status: code}) : fireLightPublicError_(e);
  }
}
function elqReceipt_(row, req, duplicate) {
  return fireLightPublicReply_({status: 'received', reference: String(row[ELQ_C_.ref]), requestId: req,
    assetId: String(row[ELQ_C_.assetId] || ''), reviewStatus: ELQ_ST_.pending, duplicate: !!duplicate});
}
/** Public history: official (already approved) rows only, approved columns only. */
function elqPublicHistoryRow_(r, ss) {
  const full = {inspectionDate: eliDisplayDate_(r[3], ss), testStatus: String(r[6] || ''), batteryStatus: String(r[7] || '')};
  const out = {};
  ELQ_PUBLIC_HISTORY_FIELDS_.forEach(k => { out[k] = full[k]; });
  if (String(r[10]).startsWith('web:')) out.selfReported=true;
  return out;
}

