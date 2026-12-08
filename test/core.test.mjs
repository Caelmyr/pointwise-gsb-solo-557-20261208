import assert from 'node:assert/strict';
import test from 'node:test';
import { csv,pack,readingCsv,restore,stamp } from '../src/archive.mjs';
import { available,mount,rivet } from '../src/journal.mjs';
import { height,seam,triangles } from '../src/mesh.mjs';
import { orders } from '../src/orders.mjs';
import { probe } from '../src/receiver.mjs';
import { charge,vertices } from '../src/stock.mjs';
const route=(path,mode='work')=>[...path].reduce((state,brace)=>rivet(state,brace),mount(mode));
function survey(panel,heights){assert.deepEqual(vertices(panel).map(p=>p.z),heights);}
function usesRealCorners(panel,brace){
  const faces=triangles(panel,brace);assert.equal(faces.length,2);
  assert.deepEqual([...new Set(faces.flatMap(f=>f.triangle.map(p=>`${p.u},${p.v}`)))].sort(),['0,0','0,1','1,0','1,1']);
  for(const {u,v,z} of vertices(panel))assert.equal(height(panel,brace,u,v).altitude,z);
}
function middlePoints(brace,points){assert.deepEqual([height(1,brace,.25,.25).altitude,height(1,brace,.75,.5).altitude],points);}
test('stock / panel zero has the surveyed heights',()=>survey(0,[0,1,1,1]));
test('stock / panel one has the surveyed heights',()=>survey(1,[1,3,1,1]));
test('stock / panel two has the surveyed heights',()=>survey(2,[3,1,1,0]));
test('mesh / brace A on panel zero covers the four corners',()=>usesRealCorners(0,'a'));
test('mesh / brace B on panel zero covers the four corners',()=>usesRealCorners(0,'b'));
test('mesh / brace A on panel one covers the four corners',()=>usesRealCorners(1,'a'));
test('mesh / brace B on panel one covers the four corners',()=>usesRealCorners(1,'b'));
test('mesh / brace A on panel two covers the four corners',()=>usesRealCorners(2,'a'));
test('mesh / brace B on panel two covers the four corners',()=>usesRealCorners(2,'b'));
test('mesh / middle A has its two actual x slopes',()=>assert.deepEqual(triangles(1,'a').map(f=>f.dx),[2,0]));
test('mesh / middle B has its two actual x slopes',()=>assert.deepEqual(triangles(1,'b').map(f=>f.dx),[2,0]));
test('mesh / middle A has its two actual y slopes',()=>assert.deepEqual(triangles(1,'a').map(f=>f.dy),[-2,0]));
test('mesh / middle B has its two actual y slopes',()=>assert.deepEqual(triangles(1,'b').map(f=>f.dy),[0,-2]));
test('mesh / middle A has the right planes off the corner grid',()=>middlePoints('a',[1,1.5]));
test('mesh / middle B has the right planes off the corner grid',()=>middlePoints('b',[1.5,2]));
test('mesh / diagonal A gives a middle height of one',()=>assert.equal(height(1,'a',.5,.5).altitude,1));
test('mesh / diagonal B gives a middle height of two',()=>assert.equal(height(1,'b',.5,.5).altitude,2));
test('mesh / middle B remains continuous at the internal line',()=>assert.equal(height(1,'b',.75,.25).altitude,2.5));
test('mesh / coordinates outside the real panel are rejected',()=>assert.throws(()=>height(0,'a',1.1,.5),RangeError));
test('stock / third B costs two',()=>assert.equal(charge(2,'b'),2));
test('stock / middle A has no material fee',()=>assert.equal(charge(1,'a'),0));
test('journal / demo requires its scheduled brace',()=>assert.throws(()=>rivet(route('a','ridge'),'a')));
test('journal / manual completion prevents a fourth rivet',()=>assert.deepEqual(available(route('aba')),[]));
test('journal / a new rivet does not change the prior journal',()=>assert.equal(route('a').history.length,1));
test('journal / A/A second seam uses the edge faces',()=>assert.deepEqual(seam(1,'a','a'),{seam:2,left:2,right:-1,jump:3}));
test('journal / B/A second seam changes by two slope units',()=>assert.deepEqual(seam(1,'b','a'),{seam:2,left:0,right:-1,jump:1}));
test('orders / first A branches into four distinct route costs and peaks',()=>assert.deepEqual(orders(route('a'),3,4),[
  {path:['a','a'],cost:0,peak:3},{path:['a','b'],cost:2,peak:4},{path:['b','a'],cost:1,peak:1},{path:['b','b'],cost:3,peak:2}
]));
test('orders / two limits can leave no options',()=>assert.deepEqual(orders(route('a'),0,2),[]));
test('orders / middle B is locked when searching after it was riveted',()=>assert.deepEqual(orders(route('ab'),1,3),[{path:['a'],cost:1,peak:1}]));
test('orders / no work order before the first real rivet',()=>assert.deepEqual(orders(mount(),3,4),[]));
test('receiver / unfinished canopy refuses receiver probe',()=>assert.throws(()=>probe(route('ab'),'standard',0)));
function secondResult(station,altitude,match){
  const item=probe(route('aba'),station,1);assert.equal(item.record?.altitude??null,altitude);assert.equal(item.match,match);
}
test('receiver / standard first follows the actual ridge',()=>assert.equal(probe(route('aba'),'standard',0).record.altitude,1.5));
test('receiver / raised first follows the actual ridge',()=>assert.equal(probe(route('aba'),'raised',0).record.altitude,1.5));
test('receiver / covered first still follows the actual ridge',()=>assert.equal(probe(route('aba'),'covered',0).record.altitude,1.5));
test('receiver / standard second remains on the diagonal at 2.5',()=>secondResult('standard',2.5,true));
test('receiver / an actual quarter offset changes height and rejects',()=>secondResult('raised',2,false));
test('receiver / covered second is a missing physical point',()=>secondResult('covered',null,undefined));
test('receiver / raised point crosses into the second real face',()=>assert.equal(probe(route('aba'),'raised',1).record.face,1));
test('archive / restoration replays the immutable physical rows',()=>assert.deepEqual(restore(pack(route('ab'))),route('ab')));
test('archive / same old corners do not give different real braces the same source stamp',()=>assert.notEqual(pack(route('aaa')).stamp,pack(route('aba')).stamp));
test('archive / rehashing invented evidence cannot change a real center',()=>{
  const {stamp:old,...raw}=pack(route('aba'));raw.history[1].center.altitude=8;
  assert.throws(()=>restore({...raw,stamp:stamp(raw)}),/differ/);
});
test('archive / native seams retain both signed edge slopes',()=>assert.match(csv(route('aba')),/2,A,0,1\.5,2,0,-1,1/));
test('archive / covered receiver CSV keeps pending actual columns empty',()=>{
  const state=route('aba');assert.match(readingCsv({canopyStamp:pack(state).stamp,station:'covered',readings:[probe(state,'covered',1)]}),/,covered,2,,,,,,pending/);
});
test('orders / a mounted limit counts material already used',()=>assert.deepEqual(orders(route('ab'),0,4),[]));
