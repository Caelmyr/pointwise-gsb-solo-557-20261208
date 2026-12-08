const rows=[[0,1,3,1],[1,1,1,0]];
export const panels=3;
export const braces=['a','b'];
export const demos={plain:['a','a','a'],ridge:['a','b','a']};
export function vertices(panel){
  if(!Number.isInteger(panel)||panel<0||panel>=panels)throw new RangeError('Choose a real canopy panel.');
  return [[0,0],[1,0],[0,1],[1,1]].map(([u,v])=>({u,v,z:rows[v][panel+u]}));
}
export function charge(panel,brace){
  vertices(panel);
  if(!braces.includes(brace))throw new RangeError('Choose a real diagonal brace.');
  return brace==='b'?panel:0;
}
