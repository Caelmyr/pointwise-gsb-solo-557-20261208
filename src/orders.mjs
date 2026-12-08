import { available,rivet } from './journal.mjs';
import { panels } from './stock.mjs';
export function orders(state,maxCost,maxPeak){
  if(state.mode!=='work'||!state.history.length||state.history.length===panels||!Number.isFinite(maxCost)||!Number.isFinite(maxPeak))return [];
  const candidates=[];
  const search=(now,path)=>{
    const peak=Math.max(0,...now.history.map(item=>item.edge?.jump??0));
    if(now.cost>maxCost||peak>maxPeak)return;
    if(now.history.length===panels){candidates.push({path,cost:now.cost,peak});return;}
    for(const brace of available(now))search(rivet(now,brace),[...path,brace]);
  };
  search(state,[]);
  return candidates;
}
