import { height,seam } from './mesh.mjs';
import { braces,charge,demos,panels } from './stock.mjs';
export function mount(mode='work'){
  if(mode!=='work'&&!Object.hasOwn(demos,mode))throw new RangeError('Unknown work mode.');
  return {mode,history:[],cost:0};
}
export function available(state){
  if(state.history.length>=panels)return [];
  return state.mode==='work'?braces:[demos[state.mode][state.history.length]];
}
export function rivet(state,brace){
  if(!available(state).includes(brace))throw new Error('This brace cannot follow the real canopy work.');
  const panel=state.history.length,paid=charge(panel,brace);
  const edge=panel>0?seam(panel-1,state.history.at(-1).brace,brace):null;
  const row={panel,brace,paid,center:height(panel,brace,.5,.5),edge};
  return {...state,history:[...state.history,row],cost:state.cost+paid};
}
