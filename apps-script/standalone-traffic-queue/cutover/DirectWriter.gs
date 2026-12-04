'use strict';
// Library entry: share the official project's writer lock, not the public project's lock.
// No HTTP handler and no direct use of user-supplied workbook ids, sheet ids, or row numbers.
function p04SaveImmediate(mode, dept, requestId, payload) {
  const props=PropertiesService.getScriptProperties();
  const caller=props.getProperty('P04_IMMEDIATE_CALLER_ID');
  if (!caller || ScriptApp.getScriptId()!==caller) return {status:'unauthorized'};
  if (props.getProperty('P04_IMMEDIATE_WRITER_ENABLE')!=='true') return {status:'queue_closed'};
  if (!Object.values(P04_IMP_SLUGS_).includes(dept) || !['add','inspect'].includes(mode)) return {status:'invalid'};
  const lock=LockService.getScriptLock();
  if (!lock.tryLock(8000)) return {status:'busy'};
  try {
    const actor='p04-immediate-public-v1';
    const out=mode==='add'?p04ImpAddCore_(dept,payload,requestId,actor):p04ImpInspectCore_(dept,payload,requestId,actor);
    // Do not report success until exactly one matching row is visible in the committed target.
    const add=mode==='add';
    const rows=p04ImpRows_(p04ImpBook_(),add?P04_IMP_REG_:P04_IMP_HIST_,add?P04_IMP_REG_H_:P04_IMP_HIST_H_).rows;
    const key=add?5:0, asset=add?0:11;
    const matches=rows.filter(r=>r[2]===dept&&r[key]===requestId&&r[asset]===out.assetId);
    if (matches.length!==1) return {status:'unavailable'};
    return {status:'success',requestId:out.requestId,assetId:out.assetId,duplicate:out.duplicate===true};
  } catch(e) {
    const code=e&&Object.prototype.hasOwnProperty.call(P04_IMP_REPLIES_,e.message)?e.message:'unavailable';
    return {status:code};
  } finally { lock.releaseLock(); }
}
