'use strict';
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict');
const root=path.join(__dirname,'../../..');
const js=fs.readFileSync(path.join(root,'emergency-light-queue.js'),'utf8');
const src=js.slice(js.indexOf(' async function findSavedAsset('),js.indexOf(" $('add-form').addEventListener"));
const assetId='11111111-1111-1111-1111-111111111111', a={assetId,assetNo:'4',location:'ห้องทดสอบ | ชั้นที่ติดตั้ง: 1'};
async function run(k, result, items, override=a){
 const log=[];let calls=0,finished=0,shown;
 const fn=vm.runInNewContext(src+';save',{
 busy:false,spotlightId:null,dept:'งานจำลอง',demo:false,selected:null,visibleItems:[],assetOK:x=>x&&x.assetNo&&x.location,
 rpc:async name=>{calls++; if(name==='listEmergencyLightAssets')return {status:'success',items};if(result instanceof Error)throw result;return result;},
 formBusy:(form,b)=>log.push(b),msg:x=>log.push(x),attempt:async()=>({id:'same-request-id',key:'k',slot:'s'}),finishAttempt:()=>{finished++;},
 outputError:(code,fallback)=>code||fallback,rememberChecked:()=>{},rememberInspector:()=>{},pick:()=>{},showRows:()=>{},setReady:()=>{},
 load:(x,found)=>{log.push(x);shown=found?.asset?.assetId},showReceipt:()=>{throw Error('Unexpected queue')}
 });
 await fn({},k,k==='add'?'addEmergencyLightAsset':'inspectEmergencyLightAsset',override);
 return {last:log.filter(x=>typeof x==='string').at(-1),calls,finished,...(shown?{shown}: {})};
}
(async()=>{
 const found='โคมตัวที่ 4 มีในทะเบียนแล้ว ไม่ได้เพิ่มรายการซ้ำ', added='บันทึกโคมตัวที่ 4 ลงทะเบียนแล้ว';
 const mismatch='ระบบรับการบันทึก แต่ยังไม่พบโคมตัวที่ 4 ในทะเบียนล่าสุด ข้อมูลในฟอร์มยังอยู่ กรุณาตรวจสอบก่อนส่งซ้ำ';
 const ok={status:'success',requestId:'same-request-id',assetId};
 assert.deepEqual(await run('add',ok,[a]),{last:added,calls:2,finished:1,shown:assetId});
 assert.deepEqual(await run('add',ok,[]),{last:mismatch,calls:2,finished:0});
 assert.deepEqual(await run('add',ok,[{...a,assetId:'other-id'}]),{last:mismatch,calls:2,finished:0});
 assert.deepEqual(await run('add',{status:'duplicate_asset'},[a]),{last:found,calls:2,finished:1,shown:assetId});
 assert.deepEqual(await run('add',new Error('timed out'),[a]),{last:found,calls:2,finished:1,shown:assetId});
 assert.deepEqual(await run('add',{status:'duplicate_asset'},[{...a,location:'ที่อื่น'}]),{last:'duplicate_asset',calls:2,finished:0});
 assert.deepEqual(await run('add',new Error('timed out'),[]),{last:'timed out',calls:2,finished:0});
 assert.deepEqual(await run('inspect',ok,[],{assetId}),{last:'บันทึกผลตรวจในประวัติแล้ว',calls:1,finished:1});
 assert.deepEqual(await run('inspect',new Error('timed out'),[a]),{last:'timed out',calls:1,finished:0});
 const renderSource=js.slice(js.indexOf(' function showRows('),js.indexOf(' async function exportInventory('));
 const primary={assetId:'before',assetNo:'1'}, spotlight={assetId:'spotlight',assetNo:'2'}, next={assetId:'next',assetNo:'3'};
 function render(recent){
  function el(_tag,label){return {label,children:[],append(...xs){this.children.push(...xs)},replaceChildren(f){this.children=f.children}};}
  const list=el('div');
  const show=vm.runInNewContext(renderSource+';showRows',{
   document:{createDocumentFragment:()=>el('fragment')},node:el,createButton:el,$:()=>list,
   recentChecks:()=>recent,spotlightId:spotlight.assetId,checkedTtl:600000,checkedTimer:0,
   clearTimeout:()=>{},setTimeout:()=>0
  });
  show([primary,spotlight,next]);
  return list.children.map(card=>card.children[0].label);
 }
 const saved={saved:true,at:Date.now(),outcome:'normal'};
 const fault={...saved,outcome:'fault'};
 assert.deepEqual(render(new Map()),['ตัวที่ 2','ตัวที่ 1','ตัวที่ 3']);
 assert.deepEqual(render(new Map([['spotlight',saved]])),['ตัวที่ 1','ตัวที่ 3','ตัวที่ 2']);
 assert.deepEqual(render(new Map([['spotlight',fault]])),['ตัวที่ 1','ตัวที่ 3','ตัวที่ 2']);
 const routes=fs.readFileSync(path.join(root,'inspection-choice.js'),'utf8');
 for(const s of ['traffic','mlc','sitthakarn','siriwittaya','salaya','substation','wastewater']){
  const els={department:{},extinguisher:{},alarm:{}};
  vm.runInNewContext(routes,{window:{EMERGENCY_LIGHT_QUEUE_CONFIG:{DEPTS:[s]}},ALARM_DEPTS:{[s]:'Unit'},location:{search:'?dept='+s},URLSearchParams,document:{getElementById:k=>els[k]}});
  assert.equal(els.alarm.href,'emergency-light-queue.html?dept='+s+'&v=20261204-save2');
  assert.equal(els.extinguisher.href,'list.html?dept='+s);
 }
 console.log('9 save outcomes, 3 ordering cases, and all 7 routes passed; no live data used.');
})().catch(e=>{console.error(e);process.exitCode=1;});
