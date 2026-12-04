'use strict';
const {readFileSync}=require('node:fs'),{join}=require('node:path'),{runInNewContext}=require('node:vm'),assert=require('node:assert/strict'),crypto=require('node:crypto');
const importer=readFileSync(join(__dirname,'PrivateImporter.gs'),'utf8'), intake=readFileSync(join(__dirname,'PublicIntake.gs'),'utf8');
assert.doesNotMatch(intake, /function (eliStore_|elqOnEdit|elqSetup|eliAddCore_|eliInspectCore_)/);
assert.doesNotMatch(importer, /function (doGet|doPost)\b/);
const queueId='queueabcdefghijklmnop', target='targetabcdefghijklmnop', pId='same-script-as-legacy', traffic='งานจราจรและความปลอดภัย', reviewer='staff@mahidol.ac.th';
const p={P04_IMPORT_ENABLE:'true',P04_IMPORT_PROJECT_ID:pId,P04_IMPORT_TARGET_ID:target,P04_IMPORT_QUEUE_ID:queueId,P04_IMPORT_QUEUE_GID:'0',P04_IMPORT_REGISTER_GID:'12',P04_IMPORT_HISTORY_GID:'13',P04_IMPORT_REVIEWERS_JSON:JSON.stringify([reviewer])};
let held=false, blocked=false, lockCount=0, officialWrites=0, uuidSeq=2;
const lock={hasLock:()=>held,tryLock(){if(!blocked&&!held){held=true;lockCount++;return true}return false},releaseLock(){assert.equal(held,true);held=false}};
const books={};
function mkBook(id){const tabs={};return books[id]={tabs, getId:()=>id,getSheetByName:n=>tabs[n],getSpreadsheetTimeZone:()=>'Asia/Bangkok'};}
function mkSheet(b,sid,n,data,isOfficial){return b.tabs[n]={data,getName:()=>n,getSheetId:()=>sid,getParent:()=>b,getLastRow:()=>data.length,getLastColumn:()=>data[0].length,getRange(row,col,rs=1,cs=1){return {
  getSheet:()=>b.tabs[n],getRow:()=>row,getColumn:()=>col,getNumRows:()=>rs,getNumColumns:()=>cs,
  getValues:()=>Array.from({length:rs},(_,i)=>Array.from({length:cs},(_,j)=>data[row-1+i]?.[col-1+j]??'')),setNumberFormat(){return this;},
  setValues(values){if(isOfficial){assert.ok(held,'official write outside the legacy lock');officialWrites++} for(let i=0;i<rs;i++){data[row-1+i]??=[];for(let j=0;j<cs;j++)data[row-1+i][col-1+j]=values[i][j];}}
}}};}
const services={PropertiesService:{getScriptProperties:()=>({getProperty:k=>p[k]})},ScriptApp:{getScriptId:()=>pId},SpreadsheetApp:{openById:id=>books[id],flush(){}},LockService:{getScriptLock:()=>lock},
Utilities:{formatDate:(v,_z,f)=>f==='yyMMdd'?v.toISOString().slice(2,10).replaceAll('-',''):v.toISOString().slice(0,f==='yyyy-MM-dd'?10:19).replace('T',' '),
  DigestAlgorithm:{SHA_256:1},Charset:{UTF_8:1},computeDigest:(_,s)=>crypto.createHash('sha256').update(s).digest(),base64EncodeWebSafe:b=>b.toString('base64url'),getUuid:()=> 'aaaaaaaa-0000-4000-8000-'+String(++uuidSeq).padStart(12,'0')},console:{warn(){}}};
const run=runInNewContext(importer+'\n({onEdit:p04QueueApprove_, header:P04_IMPQ_HEAD_, reg:P04_IMP_REG_, hist:P04_IMP_HIST_, regH:P04_IMP_REG_H_, histH:P04_IMP_HIST_H_})',services);
const q=mkBook(queueId),b=mkBook(target),sh=mkSheet(q,0,'คิวรอตรวจรับ',[run.header],false);
const reg=mkSheet(b,12,run.reg,[run.regH],true), hist=mkSheet(b,13,run.hist,[run.histH],true);
function row(kind,opts={}){return Object.assign(['EL261203-ABC234','',kind,traffic,'','01','จุดจำลอง','','','','','','test-synthetic-request-01','','รอตรวจสอบ','','',''],opts);}
function edit(i,email=reviewer,oldValue='รอตรวจสอบ',source=q,value='อนุมัติ'){
sh.data[i-1][14]=value;run.onEdit({source,range:sh.getRange(i,15),value,oldValue,user:{getEmail:()=>email}});}
let n=0;
function check(label,fn){fn();n++;console.log('ok',label)}
sh.data.push(row('เพิ่มโคมไฟ'));
check('blocked by default',()=>{delete p.P04_IMPORT_ENABLE;edit(2);assert.equal(officialWrites,0);p.P04_IMPORT_ENABLE='true'});
check('wrong project',()=>{p.P04_IMPORT_PROJECT_ID='another';edit(2);assert.equal(officialWrites,0);p.P04_IMPORT_PROJECT_ID=pId});
check('wrong source',()=>{edit(2,reviewer,'รอตรวจสอบ',{getId:()=>target});assert.equal(officialWrites,0)});
check('wrong reviewer',()=>{edit(2,'other@mahidol.ac.th');assert.equal(officialWrites,0)});
check('busy legacy writer cannot collide',()=>{blocked=true;edit(2);assert.equal(officialWrites,0);blocked=false});
check('add approved under shared lock',()=>{edit(2);assert.equal(sh.data[1][14],'นำเข้าแล้ว');assert.equal(reg.data.length,2);assert.equal(reg.data[1][3],'01');assert.ok(lockCount>0)});
check('same request cannot add twice',()=>{edit(2,reviewer,'นำเข้าไม่สำเร็จ');assert.equal(reg.data.length,2);assert.match(sh.data[1][17],/มีอยู่แล้ว/)});
sh.data.push(row('ผลตรวจ',{4:reg.data[1][0],7:'2020-01-01',8:'ปกติ',9:'ไม่ปกติ',10:'ผู้ตรวจจำลอง',12:'test-synthetic-request-02'}));
check('approved check goes to the same light',()=>{edit(3);assert.equal(hist.data.length,2);assert.equal(hist.data[1][11],reg.data[1][0]);assert.equal(sh.data[2][14],'นำเข้าแล้ว')});
sh.data.push(row('เพิ่มโคมไฟ',{5:'02',12:'test-synthetic-request-03'}));
check('reject never writes',()=>{const before=officialWrites;edit(4,reviewer,'รอตรวจสอบ',q,'ไม่อนุมัติ');assert.equal(officialWrites,before)});
sh.data.push(row('เพิ่มโคมไฟ',{3:'นอกขอบเขต'}));
check('other department cannot write',()=>{const before=officialWrites;edit(5);assert.equal(officialWrites,before)});
check('public and private entrypoints separated',()=>assert.equal(officialWrites,2));

const qi=mkBook('intakequeueabcdefghijklmnop'), qsh=mkSheet(qi,0,'คิวรอตรวจรับ',[run.header],false);
const pubProps={EMERGENCY_LIGHT_QUEUE_BOOK_ID:qi.getId(),
EMERGENCY_LIGHT_QUEUE_OPEN_DEPTS_JSON:JSON.stringify([traffic]),EMERGENCY_LIGHT_NATIVE_WORKBOOK_ID:target,
EMERGENCY_LIGHT_NATIVE_REGISTER_SHEET_ID:'12',EMERGENCY_LIGHT_NATIVE_ITEM_LOG_SHEET_ID:'13'};
const pub=runInNewContext(intake+'\n({get:doGet,post:doPost})',{...services,
PropertiesService:{getScriptProperties:()=>({getProperty:k=>pubProps[k]})},
CacheService:{getScriptCache:()=>({get:()=>null,put(){}})},
ContentService:{MimeType:{JSON:'json'},createTextOutput:data=>({setMimeType(){return JSON.parse(data)}})}});
const list=(dept='traffic')=>pub.get({parameter:{action:'emergency_light_list_public',dept},parameters:{action:['emergency_light_list_public'],dept:[dept]}});
const add=()=>pub.post({postData:{contents:JSON.stringify({action:'emergency_light_add_public',dept:'traffic',requestId:'p04-intake-test-request-01',payload:{assetNo:'TEST',location:'จำลอง'}})}});
check('intake reads target and filters department',()=>{assert.equal(list().status,'success');assert.equal(list().items.length,1);assert.notEqual(list('another').status,'success');});
check('paused intake writes nothing',()=>{pubProps.EMERGENCY_LIGHT_QUEUE_OPEN_DEPTS_JSON='[]';assert.equal(add().status,'queue_closed');assert.equal(qsh.data.length,1);pubProps.EMERGENCY_LIGHT_QUEUE_OPEN_DEPTS_JSON=JSON.stringify([traffic]);});
check('intake adds to its private queue only',()=>{const before=officialWrites;const r=add();assert.equal(r.status,'received');assert.equal(qsh.data.length,2);assert.equal(qsh.data[1][14],'รอตรวจสอบ');assert.equal(officialWrites,before);});
const call=(action,payload,requestId)=>pub.post({postData:{contents:JSON.stringify({action,dept:'traffic',requestId,payload})}});
function approveNewQueue(i){
  qsh.data[i-1][14]='อนุมัติ';
  run.onEdit({source:qi,range:qsh.getRange(i,15),value:'อนุมัติ',oldValue:'รอตรวจสอบ',user:{getEmail:()=>reviewer}});
}
check('split path: unsigned add -> same private queue -> authorized import -> public inventory',()=>{
  p.P04_IMPORT_QUEUE_ID=qi.getId();
  approveNewQueue(2);
  assert.equal(qsh.data[1][14],'นำเข้าแล้ว');
  assert.equal(list().items.filter(o=>o.assetNo==='TEST').length,1);
});
check('split path: unsigned inspection -> authorized import -> masked history for correct light',()=>{
  const assetId=list().items.find(o=>o.assetNo==='TEST').assetId;
  assert.equal(call('emergency_light_inspect_public',{assetId,inspectionDate:'2020-02-01',testStatus:'ปกติ',batteryStatus:'ไม่ปกติ',inspectorName:'ชื่อจำลอง',note:'หมายเหตุทดสอบ',floor:''},'test-split-full-inspect-01').status,'received');
  const before=hist.data.length; approveNewQueue(3);
  assert.equal(qsh.data[2][14],'นำเข้าแล้ว'); assert.equal(hist.data.length,before+1);
  const action='emergency_light_history_public', dept='traffic';
  const h=pub.get({parameter:{action,dept,assetId},parameters:{action:[action],dept:[dept],assetId:[assetId]}});
  assert.equal(h.status,'success');assert.equal(h.rows.length,1);
  assert.deepEqual(Object.keys(h.rows[0]).sort(),['batteryStatus','inspectionDate','testStatus']);
  assert.equal(h.rows[0].inspectionDate,'2020-02-01');
});

const departments={"traffic":"งานจราจรและความปลอดภัย","mlc":"ศูนย์การเรียนรู้มหิดล","sitthakarn":"มหิดลสิทธาคาร","siriwittaya":"อาคารสิริวิทยา","salaya":"อาคารศาลายา กองกายภาพฯ","substation":"สถานีไฟฟ้าย่อยมหิดล","wastewater":"อาคารบำบัดน้ำเสีย"};
const setOpen=ds=>{pubProps.EMERGENCY_LIGHT_QUEUE_OPEN_DEPTS_JSON=JSON.stringify(ds);};
const readHistory=(dept,assetId)=>{const action='emergency_light_history_public'; return pub.get({parameter:{action,dept,assetId},parameters:{action:[action],dept:[dept],assetId:[assetId]}});};
const submit=(dept,action,requestId,payload)=>pub.post({postData:{contents:JSON.stringify({action,dept,requestId,payload})}});
const testReviewers={};
function approveDept(i,email) {
  qsh.data[i-1][14]='อนุมัติ';
  run.onEdit({source:qi,range:qsh.getRange(i,15),value:'อนุมัติ',oldValue:'รอตรวจสอบ',user:{getEmail:()=>email}});
}
check('new departments stay closed until enabled and show no official records',()=>{
  for(const slug of Object.keys(departments).filter(s=>s!=='traffic')){
    assert.equal(list(slug).status,'queue_closed');
    assert.equal(submit(slug,'emergency_light_add_public','test-closed-queue-'+slug,{assetNo:'01',location:'Mock'}).status,'queue_closed');
  }
});
for(const [slug,label] of Object.entries(departments)) {
  check(slug+': no login, add and inspect through queue, correct old tabs and no public names/notes',()=>{
    setOpen(Object.values(departments));
    const account=slug+'@mahidol.ac.th';testReviewers[label]=[account];
    p.P04_IMPORT_REVIEWERS_JSON=JSON.stringify(testReviewers);
    const before=officialWrites;
    assert.equal(submit(slug,'emergency_light_add_public','test-seven-add-01-'+slug,{assetNo:'99',location:'Mock '+slug}).status,'received');
    assert.equal(officialWrites,before);
    if(slug!=='traffic'){
      approveDept(qsh.data.length,'traffic@mahidol.ac.th');
      assert.equal(officialWrites,before);
    }
    approveDept(qsh.data.length,account);
    assert.equal(officialWrites,before+1);
    const asset=list(slug).items.find(o=>o.assetNo==='99');
    assert.equal(asset.location,'Mock '+slug);
    if(slug!=='traffic'){
      assert.equal(readHistory('traffic',asset.assetId).status,'invalid_asset');
      assert.equal(submit('traffic','emergency_light_inspect_public','test-cross-dept-'+slug,{assetId:asset.assetId,inspectionDate:'2020-01-01',testStatus:'ปกติ',batteryStatus:'ปกติ',inspectorName:'Private Name'}).status,'invalid_asset');
    }
    const result=submit(slug,'emergency_light_inspect_public','test-seven-inspect-'+slug,{assetId:asset.assetId,inspectionDate:'2020-01-01',testStatus:'ปกติ',batteryStatus:'ปกติ',inspectorName:'Private Name',note:'Private note'});
    assert.equal(result.status,'received');
    approveDept(qsh.data.length,account);
    assert.equal(officialWrites,before+2);
    const h=readHistory(slug,asset.assetId);
    assert.equal(h.status,'success'); assert.equal(h.rows.length,1);
    assert.deepEqual(Object.keys(h.rows[0]).sort(),['batteryStatus','inspectionDate','testStatus']);
  });
}

console.log(n+'/'+n+' checks passed on mock sheets; no production access.');

const directSource=readFileSync(join(__dirname,'DirectWriter.gs'),'utf8');
const appId='separate-public-test-project';
const writer=runInNewContext(importer+'\n'+directSource+'\np04SaveImmediate',{...services,ScriptApp:{getScriptId:()=>appId}});
const locks=new Set();
const lockFor=k=>({tryLock(){if(locks.has(k))return false;locks.add(k);return true},hasLock(){return locks.has(k)},releaseLock(){locks.delete(k)}});
const direct=runInNewContext(intake+'\n({get:doGet,post:doPost})',{...services,
 PropertiesService:{getScriptProperties:()=>({getProperty:k=>pubProps[k]})},
 LockService:{getScriptLock:()=>lockFor('public')},
 P04DirectWriter:{p04SaveImmediate:writer},
 CacheService:{getScriptCache:()=>({get:()=>null,put(){}})},
 ContentService:{MimeType:{JSON:'json'},createTextOutput:data=>({setMimeType(){return JSON.parse(data)}})}});
p.P04_IMMEDIATE_CALLER_ID=appId;
p.P04_IMMEDIATE_WRITER_ENABLE='true';
pubProps.P04_IMMEDIATE_PUBLIC_ENABLE='true';
setOpen(Object.values(departments));
const immediate=(dept,kind,req,payload,protocol='immediate-v1')=>direct.post({postData:{contents:JSON.stringify({
 action:'emergency_light_'+kind+'_public',dept,requestId:req,payload,protocol
})}});
const directHist=(dept,assetId)=>direct.get({parameter:{action:'emergency_light_history_public',dept,assetId}});
const queueCount=qsh.data.length;
const regCount=reg.data.length;
const histCount=hist.data.length;
const addPayload={assetNo:'0009',location:'=ตัวอย่างข้อมูล'};
check('direct: old frontend request does not write',()=>{
 assert.equal(immediate('traffic','add','synthetic-no-write-01',addPayload,null).status,'upgrade_required');
 assert.equal(reg.data.length,regCount);
});
check('direct: shared writer guard fails closed',()=>{
 p.P04_IMMEDIATE_CALLER_ID='different-project';
 assert.equal(immediate('traffic','add','synthetic-no-write-02',addPayload).status,'unauthorized');
 p.P04_IMMEDIATE_CALLER_ID=appId;
 p.P04_IMMEDIATE_WRITER_ENABLE='false';
 assert.equal(immediate('traffic','add','synthetic-no-write-02',addPayload).status,'queue_closed');
 p.P04_IMMEDIATE_WRITER_ENABLE='true';
 assert.equal(reg.data.length,regCount);
});
check('direct: busy legacy lock does not write or queue',()=>{
 blocked=true;
 assert.equal(immediate('traffic','add','synthetic-no-write-03',addPayload).status,'busy');
 blocked=false;
 assert.equal(reg.data.length,regCount);
 assert.equal(qsh.data.length,queueCount);
});
for(const slug of Object.keys(departments)){
 check('direct '+slug+': register and history committed before acknowledgement; retry and privacy',()=>{
  const req='synthetic-add-'+slug+'-01';
  const ir='synthetic-inspect-'+slug+'-01';
  const initialAdd=reg.data.length,initialInspect=hist.data.length;
  const a=immediate(slug,'add',req,addPayload);
  assert.equal(a.status,'success');assert.equal(reg.data.length,initialAdd+1);
  assert.deepEqual(Array.from(reg.data.at(-1).slice(2,5)),[departments[slug],'0009',"'=ตัวอย่างข้อมูล"]);
  assert.equal(immediate(slug,'add',req,addPayload).duplicate,true);
  assert.equal(immediate(slug,'add',req,{...addPayload,location:'เปลี่ยน'}).status,'request_conflict');
  assert.equal(immediate(slug,'add',req+'x',addPayload).status,'duplicate_asset');
  const entry={assetId:a.assetId,inspectionDate:'2020-01-01',testStatus:'ปกติ',batteryStatus:'ไม่ปกติ',inspectorName:'ส่วนตัว',note:'ไม่เผยแพร่',floor:'1'};
  const other=slug==='traffic'?'siriwittaya':'traffic';
  assert.equal(immediate(other,'inspect',ir,entry).status,'invalid_asset');
  assert.equal(immediate(slug,'inspect',ir,entry).status,'success');
  assert.equal(hist.data.length,initialInspect+1);assert.equal(hist.data.at(-1)[11],a.assetId);
  assert.match(hist.data.at(-1)[9],/ไม่ยืนยันตัวตน/);
  assert.equal(immediate(slug,'inspect',ir,entry).duplicate,true);
  assert.equal(immediate(slug,'inspect',ir,{...entry,testStatus:'ไม่ปกติ'}).status,'request_conflict');
  const h=directHist(slug,a.assetId);
  assert.equal(h.status,'success');assert.equal(h.rows.length,1);
  assert.deepEqual(Object.keys(h.rows[0]).sort(),['batteryStatus','inspectionDate','selfReported','testStatus']);
  assert.equal(h.rows[0].selfReported,true);
  assert.equal(qsh.data.length,queueCount);assert.equal(reg.data.length,initialAdd+1);assert.equal(hist.data.length,initialInspect+1);
 });
}
assert.equal(reg.data.length,regCount+7);assert.equal(hist.data.length,histCount+7);
console.log(n+'/34 total checks passed on mock sheets; no production access.');
