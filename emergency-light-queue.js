(() => {
 'use strict';
 const $=id=>document.getElementById(id), allowedStatus=['ปกติ','ไม่ปกติ'];
 const panels=['inventory','adding','inspecting'].map($);
 const unavailable='ยังเชื่อมระบบทะเบียนไม่ได้ กรุณาลองใหม่อีกครั้ง';
 let dept='', slug='', selected=null, generation=0, busy=false, ready=false;
 const pending=new Map();
 const checkedTtl=10*60*1000;
 let checkedMemory=new Map(), visibleItems=[], checkedTimer, spotlightId=null;
 const checkedKey=()=> 'oppe.emergency-light-queue.confirmed.v1.'+(demo?'demo.':'public.')+slug;
 function recentChecks(now){
  const recent=new Map();
  const accept=entry=>{
   if(!Array.isArray(entry)||![3,4].includes(entry.length))return;
   const [id,at,outcome,saved]=entry;
   if(!str(id,120)||!Number.isFinite(at)||at>now||now-at>=checkedTtl||!['normal','fault'].includes(outcome))return;
   const previous=recent.get(id);
   if(!previous||at>previous.at)recent.set(id,{at,outcome,saved:saved===true});
  };
  try{
   const data=JSON.parse(window.localStorage.getItem(checkedKey())||'[]');
   if(Array.isArray(data))data.slice(-500).forEach(accept);
  }catch(_){}
  checkedMemory.forEach(({at,outcome,saved},id)=>accept([id,at,outcome,saved]));
  checkedMemory=recent;
  return recent;
 }
 function rememberChecked(asset,saved){
  const at=Date.now(), recent=recentChecks(at);
  recent.set(asset.assetId,{at,saved:saved===true,outcome:asset.testStatus==='ปกติ'&&asset.batteryStatus==='ปกติ'?'normal':'fault'});
  const stored=[...recent].sort((a,b)=>a[1].at-b[1].at).slice(-500).map(([id,value])=>[id,value.at,value.outcome,value.saved]);
  try{window.localStorage.setItem(checkedKey(),JSON.stringify(stored));}catch(_){}
 }
 const months=['ม.ค.','ก.พ.','มี.ค.','เม.ย.','พ.ค.','มิ.ย.','ก.ค.','ส.ค.','ก.ย.','ต.ค.','พ.ย.','ธ.ค.'];
 let historyRows=null,historyGeneration=0,historyAssetId=null,historyPdfAsset=null,historyOpener=null;
 const state=()=>$('notice');const msg=text=>{const list=!$('inventory').hidden;state().textContent=text;state().className=list&&text?'a11y-status':'';$('inventory-notice').textContent=list?text:'';};
 const pick=id=>{generation++;panels.forEach(p=>{p.hidden=p.id!==id;});msg('');};
 const node=(tag,text,cls)=>{const el=document.createElement(tag);if(text)el.textContent=text;if(cls)el.className=cls;return el;};
 const createButton=(label,cb,cls)=>{const b=node('button',label,cls);b.type='button';b.addEventListener('click',cb);return b;};
 function outputError(code,fallback){
  if(code==='unauthorized'||code==='ACCESS_DENIED'||code==='connection_expired')return unavailable;
  if(code==='duplicate_asset'||code==='duplicate_asset_no'||code==='ASSET_EXISTS')return 'ตัวที่นี้มีในทะเบียนของหน่วยงานแล้ว';
  if(code==='invalid'||code==='validation'||code==='INVALID_INPUT')return 'ข้อมูลไม่ถูกต้อง กรุณาตรวจข้อมูลแล้วลองใหม่';
  if(code==='invalid_asset')return 'ไม่พบโคมไฟตัวนี้ในทะเบียนของหน่วยงาน';
  if(code==='request_conflict')return 'รหัสคำขอไม่ตรงกับข้อมูล กรุณาตรวจประวัติก่อนส่งใหม่';
  if(code==='busy')return 'ระบบกำลังบันทึกรายการอื่น กรุณาลองอีกครั้ง';
  if(code==='upgrade_required')return 'หน้าเว็บนี้เป็นเวอร์ชันเก่า กรุณารีเฟรชหน้าแล้วลองบันทึกอีกครั้ง';
  if(code==='queue_closed')return 'ขณะนี้ปิดรับรายการชั่วคราว กรุณาแจ้งเจ้าหน้าที่งานจราจรฯ (รายการที่ส่งไปแล้วไม่สูญหาย)';
  if(code==='rate_limited')return 'มีการส่งข้อมูลจำนวนมากในช่วงนี้ กรุณารอสักครู่แล้วส่งใหม่ (รายการที่ส่งแล้วไม่สูญหาย)';
  if(code==='unavailable'||code==='source_error'||code==='SCHEMA_NOT_READY')return 'ยังอ่านหรือบันทึกข้อมูลไม่ได้ กรุณาตรวจการตั้งค่าฐานข้อมูล';
  return fallback;
 }
 const iso=x=>typeof x==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(x)&&Number.isFinite(new Date(x+'T00:00:00Z').getTime())&&new Date(x+'T00:00:00Z').toISOString().slice(0,10)===x;
 const today=()=>{const p=Object.fromEntries(new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Bangkok',calendar:'gregory',numberingSystem:'latn',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date()).map(({type,value})=>[type,value]));return [p.year,p.month,p.day].join('-');};
 const shortDate=new Intl.DateTimeFormat('th-TH-u-ca-buddhist-nu-latn',{timeZone:'UTC',year:'numeric',month:'short',day:'numeric'});
 const str=(v,n)=>typeof v==='string'&&v.trim()&&v.length<=n;
 const assetOK=r=>r&&str(r.assetId,120)&&str(r.assetNo,40)&&str(r.location,200);
 const recordOK=r=>r&&iso(r.inspectionDate)&&allowedStatus.includes(r.testStatus)&&allowedStatus.includes(r.batteryStatus);
 const transport=window.FireLightPublicApi;
 const demo=transport.isLocal;
 let callBackend=null;
 function rpc(name,...args){
  if(!callBackend)return Promise.reject(new Error(unavailable));
  return callBackend(name,args);
 }
 function newId(){
  if(globalThis.crypto?.randomUUID)return crypto.randomUUID();
  if(!globalThis.crypto?.getRandomValues)throw new Error('เบราว์เซอร์นี้ไม่รองรับการบันทึกแบบปลอดภัย');
  const a=crypto.getRandomValues(new Uint8Array(16));a[6]=(a[6]&15)|64;a[8]=(a[8]&63)|128;
  const s=Array.from(a,x=>x.toString(16).padStart(2,'0')).join('');return s.slice(0,8)+'-'+s.slice(8,12)+'-'+s.slice(12,16)+'-'+s.slice(16,20)+'-'+s.slice(20);
 }
 async function attempt(kind,data){
  const key=kind+'|'+slug+'|'+JSON.stringify(data);
  let slot=null,id=pending.get(key);
  try{
   const hash=new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(key)));
   slot='oppe.emergency-light.inflight.v1.'+Array.from(hash,b=>b.toString(16).padStart(2,'0')).join('');
   const saved=window.sessionStorage.getItem(slot);
   if(!id&&saved&&/^[A-Za-z0-9][A-Za-z0-9-]{15,79}$/.test(saved))id=saved;
  }catch(_){}
  id=id||newId();pending.set(key,id);
  try{if(slot)window.sessionStorage.setItem(slot,id);}catch(_){}
  return {key,id,slot};
 }
 function finishAttempt(key,slot){
  pending.delete(key);
  try{if(slot)window.sessionStorage.removeItem(slot);}catch(_){}
 }
 function formBusy(form,on){busy=on;form.querySelectorAll('button,input,textarea').forEach(el=>{el.disabled=on;});}
 let exportBusy=false;
 function updateExportButton(){$('inventory-pdf').disabled=!ready||!visibleItems.length||exportBusy;}
 function setReady(on){ready=on;$('add').disabled=!on;updateExportButton();}
 function showRows(items){
  const fragment=document.createDocumentFragment(), now=Date.now(), recent=recentChecks(now);
  const unchecked=[], checked=[];
  for(const asset of items){
   if(recent.has(asset.assetId))checked.push(asset);else unchecked.push(asset);
  }
  let refreshAt=Infinity;
  const ordered=unchecked.concat(checked);
  // A newly registered asset can lead the uninspected group, never the inspected group.
  const first=unchecked.findIndex(asset=>asset.assetId===spotlightId);
  if(first>0)ordered.unshift(ordered.splice(first,1)[0]);
  for(const asset of ordered){
   const state=recent.get(asset.assetId);
   const card=node('article','','asset-card'+(state?' is-checked-'+state.outcome:''));
   card.append(node('p','ตัวที่ '+asset.assetNo),node('p','จุดติดตั้ง '+asset.location));
   if(asset.assetId===spotlightId)card.append(node('span','✓ ยืนยันว่ามีในทะเบียน','asset-check-badge'));
   if(state){
    refreshAt=Math.min(refreshAt,state.at+checkedTtl);
    const badges=node('div','','asset-check-status');
    badges.append(node('span',state.saved?'✓ บันทึกผลตรวจแล้ว':'✓ ส่งผลแล้ว · รอตรวจสอบ','asset-check-badge'));
    if(state.outcome==='fault')badges.append(node('span','แจ้งข้อบกพร่อง','asset-check-badge asset-fault-badge'));
    card.append(badges);
   }
   const buttons=node('div','','row-actions');
   buttons.append(createButton('ประวัติการตรวจ',e=>openHistory(asset,e.currentTarget)),createButton('ตรวจ',()=>openInspect(asset),'inspect-action'));
   card.append(buttons);fragment.append(card);
  }
  $('items').replaceChildren(fragment);
  clearTimeout(checkedTimer);
  if(refreshAt<Infinity)checkedTimer=setTimeout(()=>{
   if(!$('inventory').hidden&&!$('history').open&&!busy&&ready)showRows(visibleItems);
  },Math.max(1,refreshAt-Date.now()));
 }
 async function exportInventory(){
  if(!ready||!visibleItems.length||exportBusy)return;
  const status=$('inventory-export-status'), value=$('inventory-pdf-year');
  if(!value.reportValidity())return;
  const year=Number(value.value)-543, assets=visibleItems.slice(), hasChanged=()=>context!==generation;
  const context=generation;
  if(!Number.isInteger(year)||year<1957||year>Number(today().slice(0,4))){status.textContent='กรุณาระบุปี พ.ศ. ให้ถูกต้อง';return;}
  exportBusy=true;value.disabled=true;updateExportButton();status.textContent='กำลังอ่านประวัติ 0/'+assets.length+' โคม…';
  const entries=new Array(assets.length);let next=0,completed=0,failed=false;
  async function worker(){
   while(!failed&&!hasChanged()&&next<assets.length){
    const i=next++,asset=assets[i];
    try{
     const data=await rpc('listEmergencyLightAssetHistory',dept,asset.assetId);
     if(data?.status!=='success'||!Array.isArray(data.rows)||!data.rows.every(recordOK))throw Error('history');
     entries[i]={asset,rows:data.rows};
     if(!hasChanged())status.textContent='กำลังอ่านประวัติ '+(++completed)+'/'+assets.length+' โคม…';
    }catch(_){failed=true;}
   }
  }
  try{
   await Promise.all(Array.from({length:Math.min(3,assets.length)},worker));
   if(hasChanged()){status.textContent='';return;}
   if(failed){status.textContent='อ่านประวัติบางโคมไม่สำเร็จ ยังไม่ได้ดาวน์โหลดไฟล์เพื่อให้รายงานไม่ตกหล่น กรุณาลองใหม่';return;}
   status.textContent='กำลังจัดทำ PDF '+assets.length+' หน้า…';
   const saved=await window.FireLightPdf.downloadAll(entries,dept,year,()=>!hasChanged());
   status.textContent=saved?'ดาวน์โหลด PDF ครบ '+assets.length+' โคมแล้ว':'';
  }catch(_){if(!hasChanged())status.textContent='สร้าง PDF ไม่สำเร็จ กรุณาลองใหม่';}
  finally{exportBusy=false;value.disabled=false;updateExportButton();}
 }
 $('inventory-pdf').addEventListener('click',exportInventory);
 const exportYear=Number(today().slice(0,4))+543;
 $('inventory-pdf-year').value=exportYear;$('inventory-pdf-year').max=exportYear;

 async function load(success, found){
  if(!dept||busy)return;
  spotlightId=found?.asset.assetId??null;
  selected=null;pick('inventory');const n=generation;setReady(false);$('items').replaceChildren();
  const retry=$('inventory-retry');retry.hidden=true;
  const fail=text=>{msg(success?success+' แต่ยังโหลดรายการล่าสุดไม่ได้':text);retry.hidden=false;};
  msg('กำลังโหลดทะเบียน…');
  try{
   const data=found?{status:'success',items:found.items}:await rpc('listEmergencyLightAssets',dept);
   if(n!==generation)return;
   if(data?.status!=='success'){fail(outputError(data?.code??data?.status,'ยังโหลดรายการไม่ได้'));return;}
   if(!Array.isArray(data.items)||!data.items.every(assetOK)){fail('ยังโหลดรายการไม่ได้เนื่องจากรูปแบบข้อมูลไม่ตรง');return;}
   visibleItems=data.items;
   showRows(visibleItems);setReady(true);msg(success||(!data.items.length?'ยังไม่มีรายการในหน่วยงานนี้':'พบ '+data.items.length+' รายการ'));
  }catch(e){if(n===generation)fail(e.message||'ยังโหลดทะเบียนไม่ได้');}
 }
 function openAdd(){if(!ready||busy)return;showReceipt();selected=null;$('add-form').reset();pick('adding');$('number').focus();}
 const inspectorMemory=new Map();
 const inspectorKey=()=>slug?'oppe.emergency-light-queue.inspector.'+(demo?'demo':'private')+'.v1.'+slug:null;
 const lastInspector=()=>{const key=inspectorKey();if(!key)return '';if(inspectorMemory.has(key))return inspectorMemory.get(key);try{const name=(demo?window.localStorage:window.sessionStorage).getItem(key);return str(name,150)?name.trim():'';}catch(_){return '';}};
 function recallInspector(){const name=lastInspector();$('inspectorName').value=name;$('clear-inspector').hidden=!name;}
 function rememberInspector(name){const key=inspectorKey();if(!key||!str(name,150))return;const value=name.trim();inspectorMemory.set(key,value);try{(demo?window.localStorage:window.sessionStorage).setItem(key,value);}catch(_){}}
 $('clear-inspector').addEventListener('click',()=>{
  const key=inspectorKey();if(key){inspectorMemory.set(key,'');try{(demo?window.localStorage:window.sessionStorage).removeItem(key);}catch(_){}}
  $('inspectorName').value='';$('clear-inspector').hidden=true;$('inspectorName').focus();
 });
 function openInspect(asset){
  if(!ready||busy)return;showReceipt();selected=asset;const f=$('inspect-form');f.reset();pick('inspecting');
  $('targetNumber').value=asset.assetNo;$('targetLocation').value=asset.location;$('inspectionDate').value=$('inspectionDate').max=today();
  f.elements.testStatus.value=f.elements.batteryStatus.value='ปกติ';recallInspector();
 }
 const historyDialog=$('history');
 function historyMsg(content,isError=false){const el=$('history-status');el.textContent=content;el.className=isError?'history-error':'';}
 function historyYear(year){
  if(!historyRows||!Number.isInteger(year))return;
  const f=document.createDocumentFragment(), details=document.createDocumentFragment(), groups=months.map(()=>[]);
  for(const row of historyRows){if(Number(row.inspectionDate.slice(0,4))===year)groups[Number(row.inspectionDate.slice(5,7))-1].push(row);}
  const status=(v)=>{const td=node('td','','status-cell '+(v==='ปกติ'?'is-normal':'is-abnormal'));const sign=node('span',v==='ปกติ'?'✓':'✗');sign.setAttribute('aria-hidden','true');td.append(sign,node('span',v,'a11y-status'));return td;};
  let resultCount=0;
  groups.forEach((entries,i)=>{
   const month=node('th',months[i]+' '+String(year+543).slice(-2));month.scope='row';
   if(!entries.length){
    const tr=node('tr','','empty');tr.append(month);
    for(let j=0;j<4;j++)tr.append(node('td','-'));
    f.append(tr);return;
   }
   entries.sort((a,b)=>b.inspectionDate.localeCompare(a.inspectionDate));const r=entries[0];
   const ok=r.testStatus==='ปกติ'&&r.batteryStatus==='ปกติ', tr=node('tr','',ok?'passed':'anomaly');
   const label=node('td');label.append(node('span',r.selfReported?'ผลที่แจ้ง: '+(ok?'ปกติ':'ไม่ปกติ'):(ok?'ใช้งานได้':'ไม่ผ่าน'),'history-badge '+(ok?'pass':'fail')));
   const date=node('td',shortDate.format(new Date(r.inspectionDate+'T00:00:00Z')));
   tr.append(month,status(r.testStatus),status(r.batteryStatus),label,date);f.append(tr);
   entries.forEach(e=>{
    resultCount++;
    const text=shortDate.format(new Date(e.inspectionDate+'T00:00:00Z'))+' · ทดสอบ: '+e.testStatus+' · แบตเตอรี่: '+e.batteryStatus+(e.selfReported?' · ส่งผ่านเว็บ ไม่ยืนยันตัวตน':'');
    details.append(node('li',text));
   });
  });
  $('history-rows').replaceChildren(f);$('history-detail-rows').replaceChildren(details);
  $('history-details').open=false;$('history-details').hidden=!resultCount;
  $('history-detail-toggle').textContent='ผลตรวจทั้งหมด ('+resultCount+')';
  historyMsg(!resultCount?'ไม่มีผลตรวจในปี พ.ศ. '+(year+543):groups.some(g=>g.some(r=>r.selfReported))?'ผลที่แจ้งผ่านเว็บเป็นข้อมูลที่ผู้กรอกส่งโดยไม่ยืนยันตัวตน':'');
 }
 async function openHistory(asset,opener){
  if(!ready||busy)return;
  const n=++historyGeneration;historyAssetId=asset.assetId;historyPdfAsset=null;historyOpener=opener;historyRows=null;
  $('history-pdf').hidden=true;$('history-pdf').disabled=false;
  $('history-controls').hidden=$('history-table').hidden=$('history-details').hidden=true;
  $('history-rows').replaceChildren();$('history-year').replaceChildren();$('history-detail-rows').replaceChildren();
  $('history-target').textContent='ตัวที่ '+asset.assetNo;historyMsg('');$('history-wait').hidden=false;
  if(!historyDialog.open)historyDialog.showModal();
  $('history-close').focus();
  try{
   const data=await rpc('listEmergencyLightAssetHistory',dept,asset.assetId);
   if(n!==historyGeneration||historyAssetId!==asset.assetId||!historyDialog.open)return;
   $('history-wait').hidden=true;
   if(data?.status!=='success'){historyMsg(outputError(data?.code??data?.status,'เกิดข้อผิดพลาดในการดึงข้อมูล'),true);return;}
   if(!Array.isArray(data.rows)||!data.rows.every(recordOK)){historyMsg('ยังอ่านประวัติไม่ได้เนื่องจากรูปแบบข้อมูลไม่ตรง',true);return;}
   historyRows=data.rows;historyPdfAsset=asset;$('history-pdf').hidden=false;
   const currentYear=Number(today().slice(0,4)),years=new Set([currentYear,...historyRows.map(r=>Number(r.inspectionDate.slice(0,4)))]);
   const select=$('history-year');for(const yr of [...years].sort((a,b)=>b-a)){const opt=node('option',String(yr+543));opt.value=String(yr);select.append(opt);}
   select.value=String(currentYear);$('history-controls').hidden=(years.size<=1);
   $('history-table').hidden=false;historyYear(currentYear);
  }catch(e){if(n===historyGeneration&&historyDialog.open){$('history-wait').hidden=true;historyMsg(e.message||'เกิดข้อผิดพลาดในการดึงข้อมูล',true);}}
 }
 function closeHistory(){
  historyGeneration++;historyAssetId=null;historyPdfAsset=null;historyRows=null;
  const opener=historyOpener;historyOpener=null;
  if(historyDialog.open)historyDialog.close();
  if(opener)opener.focus();
 }
 $('history-pdf').addEventListener('click',async e=>{
  const button=e.currentTarget, current=historyGeneration, asset=historyPdfAsset, rows=historyRows;
  if(!asset||!rows||button.disabled)return;
  const year=Number($('history-year').value);button.disabled=true;
  try{await window.FireLightPdf.download(asset,dept,year,rows);}
  catch(_){if(current===historyGeneration)historyMsg('สร้าง PDF ไม่สำเร็จ กรุณาลองอีกครั้ง',true);}
  finally{if(current===historyGeneration)button.disabled=false;}
 });
 $('history-close').addEventListener('click',closeHistory);
 historyDialog.addEventListener('cancel',e=>{e.preventDefault();closeHistory();});
 $('history-year').addEventListener('change',e=>historyYear(Number(e.currentTarget.value)));
 function showReceipt(kind,r){
  const box=$('receipt');if(!r){box.hidden=true;return;}
  $('receipt-ref').textContent=r.reference;
  $('receipt-detail').textContent=(kind==='add'?'โคมใหม่จะแสดงในทะเบียนหลังเจ้าหน้าที่ตรวจรับ':'ผลตรวจจะแสดงในประวัติหลังเจ้าหน้าที่ตรวจรับ ไม่เปลี่ยนสถานะการตรวจเดิมก่อนตรวจรับ')+(r.duplicate?' · ส่งซ้ำ ใช้เลขอ้างอิงเดิม ไม่เพิ่มรายการใหม่':'');
  box.hidden=false;box.focus();
 }
 async function findSavedAsset(data, confirmedId){
  try{
   const result=await rpc('listEmergencyLightAssets',dept);
   if(result?.status!=='success'||!Array.isArray(result.items)||!result.items.every(assetOK))return false;
   const norm=s=>String(s).normalize('NFC').trim();
   const label=s=>norm(s).normalize('NFKC').toLowerCase();
   const same=result.items.filter(a=>label(a.assetNo)===label(data.assetNo));
   const asset=same.length===1?same[0]:null;
   return asset&&norm(asset.location)===norm(data.location)&&(!confirmedId||asset.assetId===confirmedId)?{asset,items:result.items}:null;
  }catch(_){return false;}
 }
 async function save(form,kind,name,data){
  if(busy)return;
  let done=false,receipt=null,already=null,found=null;
  try{
   formBusy(form,true);msg('กำลังบันทึก…');const {id,key,slot}=await attempt(kind,data);
   let resp;
   try{resp=await rpc(name,dept,data,id);}
   catch(e){
    if(kind!=='add'||!(already=await findSavedAsset(data)))throw e;
   }
   if(!already&&resp?.status!=='success'&&resp?.status!=='received'){
    const code=resp?.code??resp?.status;
    if(kind==='add'&&['duplicate_asset','unavailable'].includes(code))already=await findSavedAsset(data);
    if(!already){msg(outputError(code,'ระบบยังไม่ยืนยันว่าข้อมูลเข้าชีท กรุณาตรวจทะเบียนหรือประวัติก่อนลองอีกครั้ง'));return;}
   }
   if(!already){
    receipt=resp.status==='received'?resp:null;
    if(resp.requestId!==id||(kind==='inspect'&&!demo&&resp.assetId!==data.assetId)){
     msg('ระบบยังไม่ยืนยันว่าข้อมูลเข้าชีท กรุณาตรวจทะเบียนหรือประวัติก่อนลองอีกครั้ง');return;
    }
   }
   if(kind==='add'&&!receipt){
    found=already||await findSavedAsset(data,resp.assetId);
    if(!found){msg('ระบบรับการบันทึก แต่ยังไม่พบโคมตัวที่ '+data.assetNo+' ในทะเบียนล่าสุด ข้อมูลในฟอร์มยังอยู่ กรุณาตรวจสอบก่อนส่งซ้ำ');return;}
   }
   finishAttempt(key,slot);done=true;
   if(kind==='inspect'){
    if(spotlightId===data.assetId)spotlightId=null;
    rememberChecked(data,resp.status==='success');rememberInspector(data.inspectorName);
   }
  }catch(e){msg(e.message||'ระบบยังไม่ยืนยันว่าข้อมูลเข้าชีท');}
  finally{formBusy(form,false);}
  if(done&&receipt){
   selected=null;pick('inventory');showRows(visibleItems);setReady(true);msg('รับข้อมูลแล้ว รอตรวจสอบ เลขอ้างอิง '+receipt.reference);showReceipt(kind,receipt);
  }else if(done&&kind==='inspect'){
   selected=null;pick('inventory');showRows(visibleItems);setReady(true);msg('บันทึกผลตรวจในประวัติแล้ว');
  }else if(done){
   const label='โคมตัวที่ '+found.asset.assetNo;
   await load(already?label+' มีในทะเบียนแล้ว ไม่ได้เพิ่มรายการซ้ำ':'บันทึก'+label+' ลงทะเบียนแล้ว',found);
  }
 }
 $('add-form').addEventListener('submit',e=>{
  e.preventDefault();const f=e.currentTarget;if(!ready||busy||!f.reportValidity())return;
  const assetNo=$('number').value.trim(),point=$('location').value.trim(),floor=$('installationFloor').value.trim();
  if(!str(assetNo,40)||!str(point,200)||!str(floor,50)){msg('กรุณากรอกตัวที่ จุดติดตั้ง และชั้นที่ติดตั้ง');return;}
  // Keep the existing location field and registry columns compatible with the current backend.
  const location=point+' | ชั้นที่ติดตั้ง: '+floor;
  if(!str(location,200)){msg('จุดติดตั้งและชั้นรวมกันยาวเกินไป กรุณาย่อจุดติดตั้ง');return;}
  save(f,'add','addEmergencyLightAsset',{assetNo,location});
 });
 $('inspect-form').addEventListener('submit',e=>{
  e.preventDefault();const f=e.currentTarget;$('inspectionDate').max=today();
  if(!ready||busy||!selected||!f.reportValidity())return;
  const inspectionDate=$('inspectionDate').value,testStatus=f.elements.testStatus.value,batteryStatus=f.elements.batteryStatus.value,inspectorName=$('inspectorName').value.trim(),note=$('inspectionNote').value.trim();
  if(!iso(inspectionDate)||inspectionDate>today()||!allowedStatus.includes(testStatus)||!allowedStatus.includes(batteryStatus)||!str(inspectorName,150)){msg('กรุณากรอกวันที่ ผลทดสอบ แบตเตอรี่และผู้ตรวจสอบ');return;}
  save(f,'inspect','inspectEmergencyLightAsset',{assetId:selected.assetId,inspectionDate,testStatus,batteryStatus,inspectorName,note});
 });
 $('add').addEventListener('click',openAdd);
 $('inventory-retry').addEventListener('click',()=>{
  if(busy||!dept||$('inventory-retry').hidden)return;
  if(!demo)callBackend=transport.create(slug);
  load();
 });
 document.querySelectorAll('[data-back]').forEach(b=>b.addEventListener('click',()=>load()));
 function start(){
  const vals=new URLSearchParams(window.location.search).getAll('dept');
  const safe=vals.length===1?vals[0]:vals.length===0&&demo?'traffic':null;
  if(!safe||!Object.hasOwn(ALARM_DEPTS,safe)){$('inventory').hidden=true;msg('ไม่พบหน่วยงาน กรุณากลับไปเลือกหน่วยงานจากหน้าหลัก');return;}
  // Departments not in the pilot keep the original page (Mahidol sign-in), unchanged.
  if(!demo&&!transport.isPilot(safe)){window.location.replace('emergency-light.html?dept='+encodeURIComponent(safe));return;}
  slug=safe;dept=ALARM_DEPTS[slug];$('department').textContent=dept;
  $('list-back').href='inspection-choice.html?dept='+encodeURIComponent(slug);
  callBackend=demo?window.FireLightDemo.create(slug):transport.create(slug);
  load();
 }
 setReady(false);
 start();
})();
