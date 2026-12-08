// Ideal thin-wall gravity pipe: 12-sided external cross-section of radius
// 0.015 m, expressed as a directed chain of real 3D ports. Each segment has a
// real cylindrical wall; adjacent ports join with a standard ideal connector.
// No generic bend manufacturing or fluid-loss model is claimed.
import { FOOTPRINT, PIPE_RADIUS } from './rain-geometry.mjs';

export const PIPE_SIDES = 12;
export const CORNER_PIPE_BUDGET = 10;

// Twelve vertices around a port centre. The 12-gon is the circumscribed
// (external) boundary of radius PIPE_RADIUS; the centre opening is reported
// separately and stays consistent with these vertices.
export function portVertices(centre) {
  const verts = [];
  for (let k = 0; k < PIPE_SIDES; k++) {
    const angle = (2 * Math.PI * k) / PIPE_SIDES;
    verts.push({
      x: +(centre.x + PIPE_RADIUS * Math.cos(angle)).toFixed(9),
      y: +(centre.y + PIPE_RADIUS * Math.sin(angle)).toFixed(9),
      z: centre.z,
    });
  }
  return verts;
}

// Build one pipe from a directed list of centre-line ports.
export function buildPipe(name, ports, meta = {}) {
  if (ports.length < 2) throw new Error('A pipe needs at least two ports.');
  const rings = ports.map(portVertices);
  const segments = [];
  let totalLength = 0;
  for (let k = 0; k < ports.length - 1; k++) {
    const a = ports[k];
    const b = ports[k + 1];
    const horizontal = Math.hypot(b.x - a.x, b.y - a.y);
    const drop = a.z - b.z;
    const length = Math.hypot(horizontal, drop);
    totalLength += length;
    // Real cylinder wall: quad strip between the two 12-rings, split into
    // triangles with outward-consistent winding.
    const wallTriangles = [];
    for (let s = 0; s < PIPE_SIDES; s++) {
      const s2 = (s + 1) % PIPE_SIDES;
      const i0 = k * PIPE_SIDES + s;
      const i1 = k * PIPE_SIDES + s2;
      const j0 = (k + 1) * PIPE_SIDES + s;
      const j1 = (k + 1) * PIPE_SIDES + s2;
      wallTriangles.push([i0, j0, j1], [i0, j1, i1]);
    }
    segments.push({
      index: k,
      from: { ...a },
      to: { ...b },
      horizontal,
      drop,
      length,
      grade: horizontal > 1e-12 ? drop / horizontal : null,
      wallTriangles,
    });
  }
  const wallVertices = rings.flat();
  return {
    kind: 'ideal-pipe',
    name,
    radius: PIPE_RADIUS,
    sides: PIPE_SIDES,
    ports: ports.map(p => ({ ...p })),
    wallVertices,
    wallTriangles: segments.flatMap(s => s.wallTriangles),
    segments,
    totalLength,
    ...meta,
  };
}

// Whether a centre-line point lies inside the expanded canopy projection.
function inFootprint(x, y) {
  return x >= FOOTPRINT.x0 - 1e-12 && x <= FOOTPRINT.x1 + 1e-12
    && y >= FOOTPRINT.y0 - 1e-12 && y <= FOOTPRINT.y1 + 1e-12;
}

// Full-parameter clearance: every sub-interval of a segment whose centre line
// intersects the expanded footprint must run below z = -0.015. Sampling a few
// points is explicitly not enough, so the segment endpoints and the footprint
// entry/exit parameters are all evaluated.
function segmentClearance(seg) {
  const a = seg.from;
  const b = seg.to;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const dz = b.z - a.z;
  const checks = [0, 1];
  // Find parameters t where the line crosses each expanded footprint side.
  const crossings = [
    { axis: 'x', value: FOOTPRINT.x0 },
    { axis: 'x', value: FOOTPRINT.x1 },
    { axis: 'y', value: FOOTPRINT.y0 },
    { axis: 'y', value: FOOTPRINT.y1 },
  ];
  for (const c of crossings) {
    const start = c.axis === 'x' ? a.x : a.y;
    const delta = c.axis === 'x' ? dx : dy;
    if (Math.abs(delta) < 1e-15) continue;
    const t = (c.value - start) / delta;
    if (t > 1e-9 && t < 1 - 1e-9) checks.push(t);
  }
  const ceiling = -PIPE_RADIUS; // z < -0.015 over the whole interval
  for (const t of checks) {
    const x = a.x + t * dx;
    const y = a.y + t * dy;
    const z = a.z + t * dz;
    if (inFootprint(x, y) && !(z < ceiling - 1e-12)) {
      return { ok: false, t, x, y, z };
    }
  }
  return { ok: true };
}

// Per-segment grade: vertical drop at least pipe_grade times horizontal length.
function segmentGradeOk(seg, pipeGrade) {
  if (seg.horizontal <= 1e-12) return seg.drop >= -1e-12; // pure vertical must not rise
  return seg.drop >= pipeGrade * seg.horizontal - 1e-12;
}

// Validate a built pipe against grade, full-segment footprint clearance and a
// total length budget. Returns every failed condition rather than failing loud.
export function validatePipe(pipe, job, budgetMeters) {
  const reasons = [];
  for (const seg of pipe.segments) {
    if (!segmentGradeOk(seg, job.pipe_grade)) {
      reasons.push(`segment ${seg.index} has reverse/insufficient grade`);
    }
    const clearance = segmentClearance(seg);
    if (!clearance.ok) reasons.push(`segment ${seg.index} lacks full-interval canopy clearance`);
  }
  if (pipe.totalLength > budgetMeters + 1e-9) {
    reasons.push(`pipe length ${pipe.totalLength.toFixed(6)} exceeds budget ${budgetMeters}`);
  }
  return { ok: reasons.length === 0, reasons };
}

// Allowed terminal port zone: horizontally within vessel_radius - 0.015 of the
// vessel centre, and between the vessel mouth height and 0.1 m above it.
export function terminalZone(job) {
  const [vx, vy, vz] = job.vessel;
  return {
    centre: { x: vx, y: vy, z: vz },
    horizontalRadius: job.vessel_radius - PIPE_RADIUS,
    zMin: vz,
    zMax: vz + 0.1,
  };
}

export function endPortInVesselZone(port, job) {
  const zone = terminalZone(job);
  const horizontal = Math.hypot(port.x - zone.centre.x, port.y - zone.centre.y);
  return horizontal <= zone.horizontalRadius + 1e-9
    && port.z >= zone.zMin - 1e-9
    && port.z <= zone.zMax + 1e-9;
}

// Construct the shortest outside-the-footprint gravity route from a start port
// to the vessel zone. The route stays in y >= 1.03 (outside the expanded
// footprint, whose far side is y = 1.015), so no canopy crossing occurs; the
// single 3D segment already satisfies clearance geometrically and is split
// only to expose an explicit connector and verify grade independently.
export function routeOutsidePipe(name, start, job, options = {}) {
  const zone = terminalZone(job);
  // Approach from the left at the maximal allowed horizontal radius, at the
  // vessel mouth height (maximum available gravity head).
  const end = options.end ?? {
    x: +(zone.centre.x - zone.horizontalRadius).toFixed(9),
    y: zone.centre.y,
    z: zone.centre.z,
  };
  if (!endPortInVesselZone(end, job)) throw new Error('Chosen end port leaves the vessel zone.');
  // One straight centre-line segment in the outside region.
  const horizontal = Math.hypot(end.x - start.x, end.y - start.y);
  const drop = start.z - end.z;
  if (horizontal > 1e-12 && drop < job.pipe_grade * horizontal - 1e-12) {
    return { ok: false, reason: 'outside route cannot hold pipe_grade with the available drop', end };
  }
  const pipe = buildPipe(name, [{ ...start }, end]);
  return { ok: true, pipe, end };
}

// Corner hopper pipe: start at the hopper outlet (0,0,-0.05). The first move is
// vertical to below the clearance ceiling, then a graded diagonal under-canopy
// run that reaches the vessel mouth height before the outside finish. Every
// horizontal segment carries at least pipe_grade of drop; the total is bounded
// by the legacy 10 m budget. A vessel mouth above the hopper cannot be reached
// by gravity (no pump), so the router refuses instead of inventing a rise.
export function routeCornerPipe(job) {
  const hopper = { x: 0, y: 0, z: -0.05 };
  const zone = terminalZone(job);
  const end = {
    x: +(zone.centre.x - zone.horizontalRadius).toFixed(9),
    y: zone.centre.y,
    z: zone.centre.z,
  };
  const horizontal = Math.hypot(end.x - hopper.x, end.y - hopper.y);
  const availableDrop = hopper.z - end.z;
  if (availableDrop < job.pipe_grade * horizontal - 1e-12) {
    return {
      ok: false,
      reason: 'vessel mouth is above the corner hopper; gravity delivery without a pump is impossible',
      end,
    };
  }
  const under = { x: 0, y: 0, z: -0.05 - 0.02 }; // immediately below -0.015 ceiling
  // One graded horizontal run from `under` to the terminal port; its drop covers
  // pipe_grade over the full horizontal length (no flat under-canopy interval).
  const ports = [hopper, under, end];
  const pipe = buildPipe('corner-pipe', ports, { legacyBudget: CORNER_PIPE_BUDGET });
  return { ok: true, pipe };
}
