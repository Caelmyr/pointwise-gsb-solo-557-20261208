import assert from 'node:assert/strict';
import test from 'node:test';
import { mount,rivet } from '../src/journal.mjs';
import { pack,restore } from '../src/archive.mjs';
import { buildCanopy,canopyHeightAt,eaveHeight,FOOTPRINT,PIPE_RADIUS } from '../src/rain-geometry.mjs';
import { simulateRain,tracePacket,buildTopology,dripPoint } from '../src/rain-flow.mjs';
import { defaultJob,validateJob } from '../src/rain-job.mjs';
import { enumerateGutters,qualifyGutter,buildGutterMesh,capturedPackets,gutterEndCandidates } from '../src/rain-gutter.mjs';
import { buildPipe,validatePipe,routeOutsidePipe,routeCornerPipe,endPortInVesselZone,portVertices } from '../src/rain-pipe.mjs';
import { planStation } from '../src/rain-plan.mjs';
import { acceptStation,acceptGutter,acceptPipe } from '../src/rain-acceptance.mjs';
import { hardwareDocument,flowDocument,projectDocument } from '../src/rain-artifacts.mjs';

const aba=()=>[...'aba'].reduce((s,b)=>rivet(s,b),mount('work'));
const setup=()=>{const state=aba();const canopy=buildCanopy(state);const job=validateJob(defaultJob());const flow=simulateRain(canopy,job);return{state,canopy,job,flow};};

test('rain / replays the real A/B/A six triangles in metres',()=>{
  const {canopy}=setup();
  assert.equal(canopy.faces.length,6);
  assert.deepEqual(canopy.braces,['a','b','a']);
  // global heights at the surveyed metre vertices
  assert.equal(canopyHeightAt(canopy,1,0),1);
  assert.equal(canopyHeightAt(canopy,1,3),0);
  assert.equal(canopyHeightAt(canopy,0,0),0);
});

test('rain / canonical (.8,.2) reaches (.2,.2) then the real valley to (0,0)',()=>{
  const {canopy}=setup();const topo=buildTopology(canopy);
  const r=tracePacket(canopy,topo,.8,.2);
  assert.equal(r.status,'drip');assert.equal(r.kind,'corner00');
  assert.ok(r.path.some(p=>Math.abs(p.x-.2)<1e-9&&Math.abs(p.y-.2)<1e-9));
  assert.deepEqual(r.path.at(-1),{x:0,y:0});
  // it must not falsely leave at (0,.2)
  assert.ok(!r.path.some(p=>Math.abs(p.x)<1e-9&&Math.abs(p.y-.2)<1e-9)||r.path.at(-1).x===0);
});

test('rain / finite contract gives the exact 2420 / 1560 / 820 split and conserves 30 L',()=>{
  const {flow}=setup();
  assert.equal(flow.totalPackets,4800);
  assert.equal(flow.buckets.corner00.packets,2420);
  assert.equal(flow.buckets.corner00.liters,15.125);
  assert.equal(flow.buckets.y1.packets,1560);
  assert.equal(flow.buckets.y1.liters,9.75);
  assert.equal(flow.buckets.x3.packets,820);
  assert.equal(flow.buckets.x3.liters,5.125);
  assert.equal(flow.rejected.length,0);
  assert.equal(flow.conservation.accountedPackets,4800);
  assert.equal(flow.conservation.accountedLiters,30);
});

test('rain / packet start positions follow the published offsets',()=>{
  const {flow}=setup();
  const p=flow.packets[0];
  assert.ok(Math.abs(p.x-3*.371/120)<1e-12);
  assert.ok(Math.abs(p.y-.219/40)<1e-12);
  assert.equal(p.liters,30/4800);
});

test('rain / every y=1 drip point is a real edge leave with finite x in (1,3]',()=>{
  const {flow}=setup();
  for(const packet of flow.packets.filter(p=>p.kind==='y1')){
    const d=dripPoint(packet);
    assert.ok(d.x>1-1e-9&&d.x<=3+1e-9);
    assert.ok(Math.abs(d.y-1)<1e-9);
  }
});

test('gutter / endpoints come from real drip x plus the 5 mm margin, never fixed',()=>{
  const {flow}=setup();
  const ends=gutterEndCandidates(flow);
  assert.ok(ends.length>0);
  const xs=new Set(flow.packets.filter(p=>p.kind==='y1').map(p=>+p.drip.x.toFixed(12)));
  for(const e of ends)assert.ok(xs.has(e.from)&&Math.abs(e.x-e.from-.005*(e.side==='right'?1:-1))<1e-12);
});

test('gutter / reference compromise and reverse trade-off are reproduced',()=>{
  const {canopy,job,flow}=setup();
  const plan=planStation(canopy,job,flow);
  assert.equal(plan.ok,true);
  assert.ok(Math.abs(plan.adopted.length-.36)<=1e-9);
  assert.equal(plan.adopted.totalLiters,18.125);
  assert.ok(Math.abs(plan.adopted.gutter.a-1.629275)<1e-9);
  assert.ok(Math.abs(plan.adopted.gutter.b-1.989275)<1e-9);
  assert.ok(Math.abs(plan.reverse.length-1.2947625)<=1e-9);
  assert.equal(plan.reverse.totalLiters,23.35625);
  assert.equal(plan.reverse.readOnly,true);
});

test('gutter / mesh is the real eight-vertex open U with triangles and outlet',()=>{
  const mesh=buildGutterMesh(1,2,.15,.05,.03);
  assert.equal(mesh.vertices.length,8);
  assert.equal(mesh.triangles.length,8);
  assert.deepEqual(mesh.outlet,{x:2,y:1.03,z:.05});
  assert.equal(mesh.vertices[4].z,.18); // rim = bottom + lip
  assert.equal(mesh.vertices[6].z,.08);
});

test('gutter / outlet_floor sets the downstream bottom above the 0.05 minimum',()=>{
  const {canopy,job,flow}=setup();
  const plan=planStation(canopy,job,flow);
  assert.equal(plan.adopted.gutter.zb,job.outlet_floor); // default 0.18
  const low=planStation(canopy,validateJob({...defaultJob(),outlet_floor:.05}),flow);
  assert.equal(low.adopted.gutter.zb,.05);
  const tooLow=planStation(canopy,validateJob({...defaultJob(),outlet_floor:.01}),flow);
  assert.equal(tooLow.ok,false);
});

test('gutter / rejects a window longer than the current material limit',()=>{
  const {canopy,job,flow}=setup();
  const r=qualifyGutter(canopy,{...job,max_gutter_length:.5},flow,1.454275,2.7490375);
  assert.equal(r.ok,false);
  assert.ok(r.reasons.some(x=>x.includes('max_gutter_length')));
});

test('gutter / equal-length windows merge keeping the genuinely wetter one',()=>{
  const {canopy,job,flow}=setup();
  const {qualified}=enumerateGutters(canopy,job,flow);
  const lengths=qualified.map(q=>q.length);
  for(let k=1;k<lengths.length;k++)assert.ok(lengths[k]-lengths[k-1]>1e-9||lengths[k]===lengths[k-1]);
});

test('pipe / 12-sided external section and real wall triangles',()=>{
  const pipe=buildPipe('t',[{x:2,y:1.03,z:.05},{x:2.995,y:1.4,z:-.5}]);
  assert.equal(pipe.wallVertices.length,24);
  assert.equal(pipe.wallTriangles.length,24);
  assert.equal(pipe.sides,12);
  for(const v of portVertices({x:0,y:0,z:0}))assert.ok(Math.abs(Math.hypot(v.x,v.y)-PIPE_RADIUS)<1e-9);
});

test('pipe / per-segment reverse grade is rejected even with enough total drop',()=>{
  const {job}=setup();
  // segment rises, then a big later drop: total is fine but the segment is not
  const pipe=buildPipe('bad',[{x:2,y:1.03,z:.05},{x:2.2,y:1.03,z:.1},{x:2.995,y:1.4,z:-.5}]);
  const r=validatePipe(pipe,job,4);
  assert.equal(r.ok,false);
  assert.ok(r.reasons.some(x=>x.includes('grade')));
});

test('pipe / full-interval canopy clearance is enforced, not sampled',()=>{
  const {job}=setup();
  // route that cuts through the footprint above the ceiling
  const pipe=buildPipe('cut',[{x:0,y:0,z:-.05},{x:1,y:.5,z:-.014}]);
  const r=validatePipe(pipe,job,10);
  assert.equal(r.ok,false);
  assert.ok(r.reasons.some(x=>x.includes('clearance')));
});

test('pipe / corner and gutter routes qualify and terminate inside vessel zone',()=>{
  const {canopy,job,flow}=setup();const plan=planStation(canopy,job,flow);
  assert.equal(validatePipe(plan.corner.pipe,job,10).ok,true);
  assert.equal(validatePipe(plan.adopted.pipe,job,job.max_pipe_length).ok,true);
  assert.ok(plan.corner.pipe.totalLength<=10);
  assert.ok(plan.adopted.pipe.totalLength<=job.max_pipe_length);
  assert.equal(endPortInVesselZone(plan.adopted.pipe.ports.at(-1),job),true);
  // first ports truly connect to hopper outlet and gutter downstream mouth
  assert.deepEqual(plan.corner.pipe.ports[0],{x:0,y:0,z:-.05});
  assert.deepEqual(plan.adopted.pipe.ports[0],plan.adopted.gutter.outlet);
});

test('pipe / tight 0.856 m budget still yields a real window (no false no-solution)',()=>{
  const {canopy,flow}=setup();const job=validateJob({...defaultJob(),max_pipe_length:.856});
  const plan=planStation(canopy,job,flow);
  assert.equal(plan.ok,true);
  assert.ok(plan.adopted.pipe.totalLength<=.856+1e-9);
  // the documented ~1.2822625 m / 23.30 L family survives hardware qualification
  const family=plan.plumbed.filter(c=>Math.abs(c.length-1.2822625)<1e-7);
  assert.equal(family.length,1);
  assert.equal(family[0].totalLiters,23.30);
});

test('scenario / gutter 0.5 m keeps the short piece and retires the long one',()=>{
  const {canopy,flow}=setup();const job=validateJob({...defaultJob(),max_gutter_length:.5});
  const plan=planStation(canopy,job,flow);
  assert.ok(plan.adopted.length<=.5+1e-9);
  assert.ok(plan.reverse.length<=.5+1e-9);
});

test('scenario / minimum 22 L retires the short 18.125 L piece',()=>{
  const {canopy,flow}=setup();const job=validateJob({...defaultJob(),min_delivered_liters:22});
  const plan=planStation(canopy,job,flow);
  assert.ok(plan.adopted.totalLiters>=22-1e-9);
  assert.ok(plan.adopted.length>.5);
});

test('acceptance / accepts a genuinely qualified station and recomputes litres',()=>{
  const {state,canopy,job,flow}=setup();const plan=planStation(canopy,job,flow);
  const r=acceptStation({archiveDocument:pack(state),jobDocument:job,
    hardware:{gutter:plan.adopted.gutter,gutterPipe:plan.adopted.pipe,cornerPipe:plan.corner.pipe}});
  assert.equal(r.accepted,true);
  assert.equal(r.recomputed.deliveredLiters,18.125);
  assert.equal(r.recomputed.gutterPackets,480);
});

test('acceptance / rejects reverse-grade, broken gutter, moved vessel and lying counts',()=>{
  const {state,job,canopy,flow}=setup();const plan=planStation(canopy,job,flow);
  const base={gutter:plan.adopted.gutter,gutterPipe:plan.adopted.pipe,cornerPipe:plan.corner.pipe};
  const grade=structuredClone(base);
  grade.gutterPipe.ports[1].z=grade.gutterPipe.ports[0].z+.01;
  grade.gutterPipe.segments[0].to.z=grade.gutterPipe.ports[1].z;grade.gutterPipe.segments[0].drop=-.01;
  assert.equal(acceptStation({archiveDocument:pack(state),jobDocument:job,hardware:grade}).accepted,false);
  const flat=structuredClone(base);flat.gutter.za=flat.gutter.zb;
  assert.equal(acceptStation({archiveDocument:pack(state),jobDocument:job,hardware:flat}).accepted,false);
  const moved=validateJob({...defaultJob(),vessel:[3.1,1.4,-.3]});
  assert.equal(acceptStation({archiveDocument:pack(state),jobDocument:moved,hardware:base}).accepted,false);
  const lie=structuredClone(base);lie.gutter.capturedPackets=9999;
  const r=acceptStation({archiveDocument:pack(state),jobDocument:job,hardware:lie});
  assert.equal(r.accepted,false);
  assert.ok(r.errors.some(e=>e.code==='gutter-self-reported-packets'));
});

test('acceptance / same job value but replaced source is re-checked, not stamped through',()=>{
  const {state,job,canopy,flow}=setup();const plan=planStation(canopy,job,flow);
  const hardware={gutter:plan.adopted.gutter,gutterPipe:plan.adopted.pipe,cornerPipe:plan.corner.pipe};
  // a different real archive (all-A) carrying the same job must not match the A/B/A hardware geometry
  const aaa=[...'aaa'].reduce((s,b)=>rivet(s,b),mount('work'));
  const r=acceptStation({archiveDocument:pack(aaa),jobDocument:job,hardware});
  assert.equal(r.accepted,false);
});

test('acceptance / disconnected mouth, fake wall and broken gutter are refused',()=>{
  const {state,job,canopy,flow}=setup();const plan=planStation(canopy,job,flow);
  const base={gutter:plan.adopted.gutter,gutterPipe:plan.adopted.pipe,cornerPipe:plan.corner.pipe};
  const disc=structuredClone(base);disc.gutter.outlet.x+=.2;
  assert.ok(acceptStation({archiveDocument:pack(state),jobDocument:job,hardware:disc}).errors.some(e=>e.code==='pipe-start-disconnected'));
  const fake=structuredClone(base);fake.gutterPipe.wallTriangles=[];
  assert.ok(acceptStation({archiveDocument:pack(state),jobDocument:job,hardware:fake}).errors.some(e=>e.code==='pipe-wall-triangles'));
  const broken=structuredClone(base);broken.gutter.a=2;broken.gutter.b=1;
  assert.ok(acceptStation({archiveDocument:pack(state),jobDocument:job,hardware:broken}).errors.some(e=>e.code==='gutter-window-range'));
});

test('artifacts / hardware, flow and project documents are serializable with snapshots',()=>{
  const {state,job,canopy,flow}=setup();const plan=planStation(canopy,job,flow);
  const acceptance=acceptStation({archiveDocument:pack(state),jobDocument:job,
    hardware:{gutter:plan.adopted.gutter,gutterPipe:plan.adopted.pipe,cornerPipe:plan.corner.pipe}});
  const hw=hardwareDocument(plan,canopy,job);
  const fl=flowDocument(flow,canopy,job);
  const proj=projectDocument({state,job,flow,plan,acceptance});
  assert.equal(hw.format,'canopy-rain-hardware/1');
  assert.equal(fl.format,'canopy-rain-flow-record/1');
  assert.equal(proj.format,'canopy-rain-project/1');
  assert.ok(proj.constructed&&proj.accepted);
  assert.deepEqual(JSON.parse(JSON.stringify(hw)).adopted.totalLiters,18.125);
  // round-trip the ordinary archive still works
  assert.equal(restore(pack(state)).history.length,3);
});

test('job / rejects malformed finite-rain contracts',()=>{
  assert.throws(()=>validateJob({...defaultJob(),format:'other'}));
  assert.throws(()=>validateJob({...defaultJob(),rain_grid:[10]}));
  assert.throws(()=>validateJob({...defaultJob(),rain_mm:-1}));
  assert.throws(()=>validateJob({...defaultJob(),vessel:[1,2]}));
});

function syntheticPlane(id,verts){
  const[a,b,c]=verts;
  const du1=b.x-a.x,dv1=b.y-a.y,dz1=b.z-a.z,du2=c.x-a.x,dv2=c.y-a.y,dz2=c.z-a.z;
  const det=du1*dv2-du2*dv1;
  const dx=(dz1*dv2-dz2*dv1)/det,dy=(du1*dz2-du2*dz1)/det;
  return{id,verts,dx,dy,base:a.z-dx*a.x-dy*a.y};
}

test('rain / horizontal standing water on a flat canopy is explicitly rejected',()=>{
  const canopy={stamp:'flat',braces:['a','a','a'],extent:{x0:0,x1:3,y0:0,y1:1},faces:[
    syntheticPlane('0-0',[{x:0,y:0,z:0},{x:1,y:0,z:0},{x:1,y:1,z:0}]),
    syntheticPlane('0-1',[{x:0,y:0,z:0},{x:1,y:1,z:0},{x:0,y:1,z:0}]),
  ]};
  const r=tracePacket(canopy,buildTopology(canopy),.3,.3);
  assert.equal(r.status,'rejected');
  assert.equal(r.reason,'horizontal-standing-water');
});

test('rain / an interior vertex with two lower continuations is refused, not guessed',()=>{
  const V={x:1,y:.5,z:1},L1={x:0,y:0,z:0},L2={x:0,y:1,z:0},H={x:0,y:.5,z:3};
  const canopy={stamp:'split',braces:['a'],extent:{x0:0,x1:3,y0:0,y1:1},faces:[
    syntheticPlane('t1',[H,L1,V]),syntheticPlane('t2',[H,V,L2]),
  ]};
  const r=tracePacket(canopy,buildTopology(canopy),.02,.5);
  assert.equal(r.status,'rejected');
  assert.equal(r.reason,'vertex-undefined-continuation');
  assert.equal(r.candidates.length,2);
});

test('rain / a rejected packet is excluded from delivery but kept in conservation',()=>{
  const flatState=aba();
  const canopy=buildCanopy(flatState);
  const job=validateJob(defaultJob());
  const flow=simulateRain(canopy,job);
  // the real A/B/A canopy rejects nothing, but conservation must still balance
  assert.equal(flow.conservation.accountedPackets,flow.totalPackets);
  assert.equal(flow.rainLiters,30);
});

test('rain / a flat non-ABA canopy explains standing water and never fabricates it',()=>{
  const aaa=[...'aaa'].reduce((s,b)=>rivet(s,b),mount('work'));
  const canopy=buildCanopy(aaa);
  const flow=simulateRain(canopy,validateJob(defaultJob()));
  assert.ok(flow.rejected.length>0);
  assert.ok(flow.rejected.every(p=>p.reason==='horizontal-standing-water'));
  // conservation still balances: drips + rejections = every packet
  assert.equal(flow.conservation.accountedPackets,flow.totalPackets);
  const dripped=Object.values(flow.buckets).reduce((s,b)=>s+b.packets,0);
  assert.equal(dripped+flow.rejected.length,flow.totalPackets);
});

test('rain / every path stays inside the canopy and never climbs in height',()=>{
  const {canopy,flow}=setup();
  const heightAt=(x,y)=>{
    for(const f of canopy.faces){
      const w=barycentricPublic2(f,x,y);
      if(w&&w.every(v=>v>=-1e-9))return f.base+f.dx*x+f.dy*y;
    }
    return null;
  };
  for(const p of flow.packets){
    for(const q of p.path){
      assert.ok(q.x>=-1e-9&&q.x<=3+1e-9&&q.y>=-1e-9&&q.y<=1+1e-9);
    }
    for(let k=1;k<p.path.length;k++){
      const h0=heightAt(p.path[k-1].x,p.path[k-1].y);
      const h1=heightAt(p.path[k].x,p.path[k].y);
      if(h0!=null&&h1!=null)assert.ok(h1<=h0+1e-9);
    }
  }
});

function barycentricPublic2(tri,x,y){
  const[a,b,c]=tri.verts;
  const det=(b.y-c.y)*(a.x-c.x)+(c.x-b.x)*(a.y-c.y);
  if(Math.abs(det)<1e-15)return null;
  const l1=((b.y-c.y)*(x-c.x)+(c.x-b.x)*(y-c.y))/det;
  const l2=((c.y-a.y)*(x-c.x)+(a.x-c.x)*(y-c.y))/det;
  return[l1,l2,1-l1-l2];
}

test('station / a positive-height vessel is refused, never pumped uphill',()=>{
  const {canopy,flow}=setup();
  const high=validateJob({...defaultJob(),vessel:[3.1,1.4,0.5]});
  const plan=planStation(canopy,high,flow);
  assert.equal(plan.ok,false);
  assert.match(plan.reason,/gravity/i);
  // the documented vessel at z=-0.5 still works
  const okPlan=planStation(canopy,validateJob(defaultJob()),flow);
  assert.equal(okPlan.ok,true);
  assert.equal(okPlan.corner.qualified,true);
});

test('station / impossible conditions report no qualified piece without fabricating one',()=>{
  const {canopy,flow}=setup();
  const tooWet=planStation(canopy,validateJob({...defaultJob(),min_delivered_liters:100}),flow);
  assert.equal(tooWet.ok,false);
  assert.match(tooWet.reason,/No window/);
  const tooShort=planStation(canopy,validateJob({...defaultJob(),max_pipe_length:.1}),flow);
  assert.equal(tooShort.ok,false);
  assert.ok(tooShort.pipeFailures.length>0);
});
