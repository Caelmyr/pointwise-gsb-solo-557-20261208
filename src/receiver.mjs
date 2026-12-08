import { height } from './mesh.mjs';
import { panels } from './stock.mjs';
const shift={standard:0,raised:.25,covered:null};
export function probe(state,station,step){
  if(!Object.hasOwn(shift,station)||![0,1].includes(step))throw new RangeError('Choose a known site and reading.');
  if(state.history.length!==panels)throw new Error('Rivet the actual third brace before probing.');
  const offset=step===0?0:shift[station];
  if(offset===null)return {station,step,record:null};
  const brace=state.history[1].brace,u=step===0?.25:.75,v=.25;
  const nominal=height(1,brace,u,v),record=height(1,brace,u,v+offset);
  return {station,step,record,nominal:nominal.altitude,match:Math.abs(record.altitude-nominal.altitude)<=.1};
}
