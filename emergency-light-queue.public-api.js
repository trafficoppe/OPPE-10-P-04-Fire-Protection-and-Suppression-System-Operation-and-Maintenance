(() => {
 'use strict';
 const PAGE_HOST='https://trafficoppe.github.io';
 const page=window.location;
 const PAGE_PATH='/OPPE-10-P-04-Fire-Protection-and-Suppression-System-Operation-and-Maintenance/';
 const API='fire-light-public-v1';
 const local=page.protocol==='file:'||(['http:','https:'].includes(page.protocol)&&['localhost','127.0.0.1','[::1]'].includes(page.hostname));
 const getMethods=new Map([
  ['listEmergencyLightAssets','emergency_light_list_public'],
  ['listEmergencyLightAssetHistory','emergency_light_history_public']
 ]);
 const postMethods=new Map([
  ['addEmergencyLightAsset','emergency_light_add_public'],
  ['inspectEmergencyLightAsset','emergency_light_inspect_public']
 ]);
 const notAvailable='ยังเชื่อมระบบทะเบียนไม่ได้ กรุณาลองใหม่อีกครั้ง';
 const readError='ยังโหลดข้อมูลไม่ได้ กรุณาลองใหม่อีกครั้ง';
 const writeError='ยังไม่ได้รับคำยืนยันการบันทึก กรุณาตรวจรายการก่อนส่งซ้ำ';
 const QCFG=typeof window.EMERGENCY_LIGHT_QUEUE_CONFIG==='object'?window.EMERGENCY_LIGHT_QUEUE_CONFIG:null;
 // Pilot: only departments listed in emergency-light-queue.config.js use this page.
 const approved=(slug)=>typeof ALARM_DEPTS==='object'&&Object.hasOwn(ALARM_DEPTS,slug)&&!!QCFG&&Array.isArray(QCFG.DEPTS)&&QCFG.DEPTS.includes(slug);
 // Never talk to the shared deployment (v69 still writes straight to the official tabs) or the Mahidol bridge.
 const BLOCKED=['AKfycby6fRJJsptv_n8bh5CN7kn3NOniSjMPdULbBA0wGHBTdyUGgidUtQjIoLRxVoXhNv-y','AKfycbx_FHCpQsn_cqg35ppC2pNZDBZLocSnG2vYHMGpOce7YopdZFh5zcpigf9al6cd4ze_'];
 const sameEndpoint=url=>typeof url==='string'&&/^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]+\/exec$/.test(url)&&!BLOCKED.some(id=>url.includes('/'+id+'/'));
 const trustedResponse=/^https:\/\/(?:script\.google\.com|script\.googleusercontent\.com)\//;
 const isRecord=x=>x&&typeof x==='object'&&!Array.isArray(x);
 const pick=(o,keys)=>isRecord(o)?Object.fromEntries(keys.map(k=>[k,o[k]])):null;
 async function request(url,options,ms,errorText){
  const controller=new AbortController();let timer;
  try{
   return await Promise.race([
    (async()=>{
     const response=await fetch(url, {...options,signal:controller.signal,mode:'cors',credentials:'omit',redirect:'follow',referrerPolicy:'no-referrer',cache:'no-store'});
     if(!response.ok||response.type==='opaque'||response.type==='opaqueredirect'||(response.url&&!trustedResponse.test(response.url)))throw Error(errorText);
     const result=await response.json();
     if(!isRecord(result)||result.api!==API||typeof result.status!=='string')throw Error(errorText);
     return result;
    })(),
    new Promise((_,reject)=>{timer=setTimeout(()=>{controller.abort();reject(Error(errorText));},ms);})
   ]);
  }catch(_){throw Error(errorText);}finally{clearTimeout(timer);}
 }
 function create(slug,readOnly=false){
  const address=QCFG?QCFG.GAS_URL:null;
  const allowedPath=readOnly?[PAGE_PATH+'report/',PAGE_PATH+'report/index.html'].includes(page.pathname):page.pathname===PAGE_PATH+'emergency-light-queue.html';
  if(local||page.origin!==PAGE_HOST||!allowedPath||window.top!==window||!approved(slug)||!sameEndpoint(address)){
   return async()=>{throw Error(notAvailable);};
  }
  return async(method,args)=>{
   const write=postMethods.has(method), action=postMethods.get(method)||getMethods.get(method);
   const history=method==='listEmergencyLightAssetHistory';
   const count=write?3:history?2:1;
   if((readOnly&&write)||!action||!Array.isArray(args)||args.length!==count||args[0]!==ALARM_DEPTS[slug])throw Error('ไม่รองรับคำขอนี้');
   if(write){
    const payload=args[1],requestId=args[2];
    if(!isRecord(payload)||typeof requestId!=='string'||!/^[A-Za-z0-9][A-Za-z0-9-]{15,79}$/.test(requestId))throw Error('ข้อมูลไม่ถูกต้อง กรุณาตรวจข้อมูลแล้วลองใหม่');
    const result=await request(address,{method:'POST',headers:{'Content-Type':'text/plain;charset=UTF-8'},body:JSON.stringify({action,dept:slug,requestId,payload,protocol:'immediate-v1'})},40000,writeError);
    if(result.status==='success'){
     if(result.requestId!==requestId||typeof result.assetId!=='string'||!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(result.assetId)||
       (method==='inspectEmergencyLightAsset'&&result.assetId!==payload.assetId))throw Error(writeError);
     return {status:'success',requestId,assetId:result.assetId,duplicate:result.duplicate===true};
    }
    // During deployment only, existing queue receipts are reported as queued, never as saved.
    if(result.status!=='received')return {status:result.status};
    if(result.requestId!==requestId||typeof result.reference!=='string'||!/^EL\d{6}-[A-Z2-9]{6}$/.test(result.reference))throw Error(writeError);
    if(method==='inspectEmergencyLightAsset'&&result.assetId!==payload.assetId)throw Error(writeError);
    return {status:'received',requestId,assetId:result.assetId,reference:result.reference,duplicate:result.duplicate===true};
   }
   const url=new URL(address);url.searchParams.set('action',action);url.searchParams.set('dept',slug);
   if(history){if(typeof args[1]!=='string'||!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(args[1]))throw Error('ไม่พบโคมไฟตัวนี้ในทะเบียนของหน่วยงาน');url.searchParams.set('assetId',args[1]);}
   const result=await request(url.href,{method:'GET'},20000,readError); // Apps Script cold starts can exceed 10 s
   if(result.status!=='success')return {status:result.status};
   const key=history?'rows':'items',fields=history?['inspectionDate','testStatus','batteryStatus','selfReported']:['assetId','assetNo','location']; // public: approved columns only
   if(!Array.isArray(result[key]))throw Error(readError);
   return {status:'success',[key]:result[key].map(row=>pick(row,fields))};
  };
 }
 window.FireLightPublicApi=Object.freeze({isPilot:slug=>approved(slug),create:slug=>create(slug),createReport:slug=>create(slug,true),isLocal:local});
})();
