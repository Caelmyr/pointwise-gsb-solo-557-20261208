import { csv,pack,readingCsv,restore } from './archive.mjs';
import { available,mount,rivet } from './journal.mjs';
import { orders } from './orders.mjs';
import { probe } from './receiver.mjs';
import { paint } from './view.mjs';
const $=id=>document.getElementById(id);
let state=mount(),offersVisible=false,local=null;
function download(name,href){
  const anchor=document.createElement('a');anchor.download=name;anchor.href=href;anchor.click();
}
function save(name,type,text){
  const url=URL.createObjectURL(new Blob([text],{type}));
  download(name,url);setTimeout(()=>URL.revokeObjectURL(url),1000);
}
function showOrders(){
  $('choices').replaceChildren();
  if(!offersVisible){$('offers').textContent='';return;}
  if(state.mode!=='work'||state.history.length===0){$('offers').textContent='Rivet a panel on the manual bench before finding work.';return;}
  if(state.history.length===3){$('offers').textContent='All three panels are riveted.';return;}
  const continuations=orders(state,$('cost').valueAsNumber,$('peak').valueAsNumber);
  $('offers').textContent=continuations.length?`${continuations.length} feasible continuations from this canopy.`:'No continuation satisfies both limits.';
  for(const {path,cost,peak} of continuations){
    const line=document.createElement('li');line.textContent=`${path.join(' → ').toUpperCase()} · fee ${cost} · peak ${peak}`;$('choices').append(line);
  }
}
function render(){
  const can=available(state);
  $('brace-a').disabled=!can.includes('a');$('brace-b').disabled=!can.includes('b');$('probe').disabled=state.history.length!==3;
  $('reading-csv').disabled=!local?.readings.length;
  $('shape').textContent=`${state.history.length} of 3 riveted · fee ${state.cost} · peak jump ${Math.max(0,...state.history.map(row=>row.edge?.jump??0))}`;
  $('rows').replaceChildren();
  for(const {panel,brace,paid,center,edge} of state.history){
    const row=$('rows').insertRow();
    for(const value of [panel,brace.toUpperCase(),paid,center.altitude,edge?`${edge.left} → ${edge.right}`:'—',edge?.jump??'—'])row.insertCell().textContent=value;
  }
  paint($('canopy'),state);showOrders();
}
$('mount').onclick=()=>{
  state=mount($('mode').value);offersVisible=false;local=null;$('reading').textContent='';$('status').textContent='Canopy mounted. Ready for panel 0.';render();
};
for(const brace of ['a','b'])$('brace-'+brace).onclick=()=>{
  state=rivet(state,brace);const {panel,center}=state.history.at(-1);
  $('status').textContent=`Panel ${panel} riveted. Center height ${center.altitude}.`;render();
};
$('find').onclick=()=>{offersVisible=true;showOrders();};
for(const control of ['cost','peak'])$(control).oninput=()=>showOrders();
$('site').onchange=()=>{local=null;$('reading').textContent='';$('reading-csv').disabled=true;};
$('step').onchange=()=>{$('reading').textContent='';};
$('probe').onclick=()=>{
  const station=$('site').value;
  const result=probe(state,station,Number($('step').value));
  local??={canopyStamp:pack(state).stamp,station,readings:[]};
  local.readings=local.readings.filter(previous=>previous.step!==result.step).concat(result).sort((a,b)=>a.step-b.step);
  $('reading-csv').disabled=false;
  const reading=result.record;
  $('reading').textContent=reading?`(${reading.u}, ${reading.v}) · face ${reading.face+1} · height ${reading.altitude} · ${result.match?'accepted':'rejected'}`:'Pending · second point is covered.';
};
$('old').onclick=()=>{
  const image=document.createElement('canvas');image.width=$('canopy').width;image.height=$('canopy').height;paint(image,state,true);download('old-corners.png',image.toDataURL());
};
$('live').onclick=()=>download('actual-canopy.png',$('canopy').toDataURL());
$('save').onclick=()=>save('rivets.json','application/json',JSON.stringify(pack(state),null,2));
$('reading-csv').onclick=()=>save('points.csv','text/csv',readingCsv(local));
$('csv').onclick=()=>save('seams.csv','text/csv',csv(state));
$('open').onchange=async event=>{
  const file=event.target.files[0];if(!file)return;
  try{
    state=restore(JSON.parse(await file.text()));$('mode').value=state.mode;offersVisible=false;local=null;$('reading').textContent='';$('status').textContent='Rivet archive restored.';render();
  }catch(error){$('status').textContent=error.message;}
  event.target.value='';
};
render();
