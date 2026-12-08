import { triangles } from './mesh.mjs';
import { panels,vertices } from './stock.mjs';
const curtains=[['#8ba6bc','#bccbd7'],['#93aba0','#c3d3ba'],['#c1a182','#e4c5ab']];
function point(panel,{u,v,z}){
  return [87+(panel+u)*129+v*54,201+v*67-z*36];
}
function trace(ctx,points){
  ctx.beginPath();
  points.forEach(([x,y],index)=>index?ctx.lineTo(x,y):ctx.moveTo(x,y));
}
export function paint(canvas,state,old=false){
  const ctx=canvas.getContext('2d');
  ctx.clearRect(0,0,canvas.width,canvas.height);
  ctx.fillStyle='#f0f1f5';
  ctx.fillRect(0,0,canvas.width,canvas.height);
  ctx.font='15px system-ui';
  ctx.fillStyle='#4a5872';
  ctx.fillText(old?'Corner survey · 8 fixed elevations':'Canopy cross-section · three rivet panels',22,30);
  if(!old){
    for(let panel=0;panel<panels;panel++){
      const frame=vertices(panel),brace=state.history[panel]?.brace;
      if(brace){
        for(const face of triangles(panel,brace)){
          trace(ctx,face.triangle.map(vertex=>point(panel,vertex)));
          ctx.closePath();
          ctx.fillStyle=curtains[panel][face.face];
          ctx.fill();
          ctx.strokeStyle='#4a5872';ctx.lineWidth=2;ctx.stroke();
        }
        trace(ctx,(brace==='a'?[frame[0],frame[3]]:[frame[1],frame[2]]).map(vertex=>point(panel,vertex)));
        ctx.strokeStyle='#5d422b';ctx.lineWidth=4;ctx.stroke();
      }else{
        trace(ctx,[frame[0],frame[1],frame[3],frame[2]].map(vertex=>point(panel,vertex)));
        ctx.closePath();ctx.setLineDash([5,5]);ctx.strokeStyle='#79869c';ctx.lineWidth=1;ctx.stroke();ctx.setLineDash([]);
      }
      ctx.fillStyle='#3c485f';
      ctx.fillText(`Panel ${panel} · ${brace?brace.toUpperCase():'open'}`,102+panel*129,300);
    }
  }
  for(let column=0;column<=panels;column++){
    const panel=Math.min(column,panels-1),u=column-panel;
    for(const vertex of vertices(panel).filter(vertex=>vertex.u===u)){
      const [x,y]=point(panel,vertex);
      ctx.beginPath();ctx.arc(x,y,4,0,2*Math.PI);ctx.fillStyle='#28394e';ctx.fill();
      ctx.fillText(old?`(${column}, ${vertex.v}) h${vertex.z}`:`${vertex.z}`,x+6,y-6);
    }
  }
}
