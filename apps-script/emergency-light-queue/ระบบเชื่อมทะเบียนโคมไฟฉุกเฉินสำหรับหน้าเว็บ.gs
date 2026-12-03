/* Direct Fire Pages connection. Department slugs identify records, not accounts. */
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
  return alarmJson_(Object.assign({api:FIRE_LIGHT_PUBLIC_API_},obj));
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
/* Called ONLY inside doPost's existing script lock. No identity, photo or sharing calls. */
function fireLightPublicPostLocked_(data) {
  try{
    if(!eliFieldSet_(data,['action','dept','requestId','payload']))throw Error('invalid');
    const mode=fireLightPublicMode_(data.action);
    if(mode!=='add'&&mode!=='inspect')throw Error('invalid');
    const dept=fireLightPublicDepartment_(data.dept), req=eliReq_(data.requestId);
    const payload=data.payload, now=new Date();
    if(mode==='add'){
      if(!eliFieldSet_(payload,['assetNo','location']))throw Error('invalid');
      const assetNo=eliText_(payload.assetNo,40,true), location=eliText_(payload.location,200,true);
      const digest=eliKey_([dept,FIRE_LIGHT_PUBLIC_API_,assetNo,location]);
      const ss=eliBook_(), registry=eliRows_(ss,ELI_REG_,ELI_REG_H_);
      eliRows_(ss,ELI_HIST_,ELI_HIST_H_,true);
      const same=registry.rows.filter(r=>r[2]===dept&&r[5]===req);
      if(same.length>1)throw Error('unavailable');
      if(same.length){
        if(same[0][6]!==digest)throw Error('request_conflict');
        return fireLightPublicReply_({status:'success',requestId:req,duplicate:true,assetId:String(same[0][0])});
      }
      const labelKey=v=>String(v).normalize('NFKC').toLowerCase();
      if(registry.rows.some(r=>r[2]===dept&&labelKey(r[3])===labelKey(assetNo)))throw Error('duplicate_asset');
      const id=Utilities.getUuid();
      eliStore_(ss,registry,ELI_REG_,ELI_REG_H_,[id,eliStamp_(now),dept,eliSafe_(assetNo),eliSafe_(location),req,digest]);
      return fireLightPublicReply_({status:'success',requestId:req,assetId:id});
    }
    if(!eliFieldSet_(payload,['assetId','inspectionDate','testStatus','batteryStatus','inspectorName','note','floor']))throw Error('invalid');
    const id=eliAssetReq_(payload.assetId), day=eliDate_(payload.inspectionDate,now);
    const test=payload.testStatus,battery=payload.batteryStatus;
    if(!ELI_ACTIONS_.includes(test)||!ELI_ACTIONS_.includes(battery))throw Error('invalid');
    const floor=eliText_(payload.floor,50,false),name=eliText_(payload.inspectorName,150,true),note=eliText_(payload.note,2000,false,true);
    const digest=eliKey_([dept,FIRE_LIGHT_PUBLIC_API_,id,day,test,battery,floor,name,note]);
    const ss=eliBook_(), registry=eliRows_(ss,ELI_REG_,ELI_REG_H_), asset=eliAsset_(registry.rows,dept,id);
    const history=eliRows_(ss,ELI_HIST_,ELI_HIST_H_);
    const same=history.rows.filter(r=>r[2]===dept&&r[0]===req);
    if(same.length>1)throw Error('unavailable');
    if(same.length){
      if(same[0][10]!==digest)throw Error('request_conflict');
      return fireLightPublicReply_({status:'success',requestId:req,assetId:id,inspectionDate:day,duplicate:true});
    }
    eliStore_(ss,history,ELI_HIST_,ELI_HIST_H_,[req,eliStamp_(now),dept,day,eliSafe_(String(asset[4])),eliSafe_(floor),test,battery,eliSafe_(name),eliSafe_(note),digest,id,eliSafe_(String(asset[3]))]);
    return fireLightPublicReply_({status:'success',requestId:req,assetId:id,inspectionDate:day});
  }catch(e){return fireLightPublicError_(e);}
}
