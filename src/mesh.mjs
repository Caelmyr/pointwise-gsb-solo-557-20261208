import { braces,vertices } from './stock.mjs';
const indices={a:[[0,1,3],[0,3,2]],b:[[0,1,2],[1,3,2]]};
function gradient([a,b,c]){
  const du1=b.u-a.u,dv1=b.v-a.v,dz1=b.z-a.z,du2=c.u-a.u,dv2=c.v-a.v,dz2=c.z-a.z;
  const determinant=du1*dv2-du2*dv1;
  const dx=(dz1*dv2-dz2*dv1)/determinant,dy=(du1*dz2-du2*dz1)/determinant;
  return {dx:dx||0,dy:dy||0,base:a.z-dx*a.u-dy*a.v};
}
export function triangles(panel,mode){
  if(!braces.includes(mode))throw new RangeError('Choose an installed diagonal.');
  const corners=vertices(panel);
  return indices[mode].map((indices,face)=>{
    const triangle=indices.map(index=>corners[index]);
    return {face,triangle,...gradient(triangle)};
  });
}
export function height(panel,mode,u,v){
  if(![u,v].every(value=>Number.isFinite(value)&&value>=0&&value<=1))throw new RangeError('Probe coordinates are outside the panel.');
  const face=mode==='a'?Number(v>u):Number(u+v>1);
  const plane=triangles(panel,mode)[face];
  return {u,v,face,altitude:plane.base+u*plane.dx+v*plane.dy};
}
export function seam(index,left,right){
  const edge=(panel,mode,u)=>triangles(panel,mode).find(f=>f.triangle.filter(p=>p.u===u).length===2);
  const a=edge(index,left,1),b=edge(index+1,right,0);
  return {seam:index+1,left:a.dx,right:b.dx,jump:Math.abs(b.dx-a.dx)};
}
