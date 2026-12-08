import { mount,rivet } from './journal.mjs';
const version='Ridge Fold/1';
export function stamp(raw){
  let id=2166136261;
  for(const char of JSON.stringify(raw))id=Math.imul(id^char.charCodeAt(0),16777619);
  return (id>>>0).toString(16).padStart(8,'0');
}
export function pack(state){
  const raw={version,mode:state.mode,history:structuredClone(state.history)};
  return {...raw,stamp:stamp(raw)};
}
export function restore(document){
  const {stamp:token,...raw}=document;
  if(stamp(raw)!==token||raw.version!==version||!Array.isArray(raw.history)||raw.history.length>3)throw new Error('Choose a valid canopy archive.');
  let state=mount(raw.mode);
  for(const row of raw.history)state=rivet(state,row.brace);
  if(JSON.stringify(pack(state))!==JSON.stringify(document))throw new Error('Saved face and seam evidence differ from the real canopy.');
  return state;
}
export function csv(state){
  const fields=['panel','brace','actual_fee','center_height','seam','left_gradient_x','right_gradient_x','jump'];
  const rows=state.history.map(({panel,brace,paid,center,edge})=>[
    panel,brace.toUpperCase(),paid,center.altitude,edge?.seam??'',edge?.left??'',edge?.right??'',edge?.jump??''
  ]);
  return [fields,...rows].map(row=>row.join(',')).join('\n')+'\n';
}

export function readingCsv(session){
  const fields=['canopy_stamp','station','point','nominal_height','actual_u','actual_v','actual_face','actual_height','result'];
  if(!session)return fields.join(',')+'\n';
  const rows=session.readings.map(result=>[session.canopyStamp,session.station,result.step+1,result.nominal??'',result.record?.u??'',result.record?.v??'',result.record?.face===undefined?'':result.record.face+1,result.record?.altitude??'',result.record?(result.match?'accepted':'rejected'):'pending']);
  return [fields,...rows].map(row=>row.join(',')).join('\n')+'\n';
}
