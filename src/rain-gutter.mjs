// Straight rectangular U-gutter along the y=1 eave, built from the current real
// drip distribution (software-constructed ends, never two fixed endpoints).
import { canopyHeightAt, eaveFoldPoints, PIPE_RADIUS } from './rain-geometry.mjs';

export const GUTTER = { innerY: 0.99, outerY: 1.07, centerY: 1.03, endMargin: 0.005 };

// All legal window endpoint candidates: each distinct real y=1 drip x, taken
// 0.005 m to either side. This is the explicitly permitted finite construction.
export function gutterEndCandidates(flow) {
  const xs = new Set();
  for (const packet of flow.packets) {
    if (packet.status === 'drip' && packet.kind === 'y1') {
      xs.add(+packet.drip.x.toFixed(12));
    }
  }
  const points = [...xs].sort((a, b) => a - b);
  const candidates = [];
  for (const x of points) {
    candidates.push({ x: x - GUTTER.endMargin, from: x, side: 'left' });
    candidates.push({ x: x + GUTTER.endMargin, from: x, side: 'right' });
  }
  return candidates;
}

// Count real y=1 drip packets whose leave point falls inside [a, b].
export function capturedPackets(flow, a, b) {
  const captured = [];
  for (const packet of flow.packets) {
    if (packet.status === 'drip' && packet.kind === 'y1'
      && packet.drip.x >= a - 1e-12 && packet.drip.x <= b + 1e-12) {
      captured.push(packet);
    }
  }
  return captured;
}

// Real eight-vertex gutter solid for a qualified window. Bottom four points in
// contract order; upper rim adds the current lip height.
export function buildGutterMesh(a, b, za, zb, lipHeight) {
  if (!(a >= 0 && b > a && b <= 3)) throw new RangeError('Gutter window must satisfy 0 <= a < b <= 3.');
  const vertices = [
    { id: 'A', x: a, y: GUTTER.innerY, z: za }, // 0 inner upstream bottom
    { id: 'B', x: b, y: GUTTER.innerY, z: zb }, // 1 inner downstream bottom
    { id: 'C', x: b, y: GUTTER.outerY, z: zb }, // 2 outer downstream bottom
    { id: 'D', x: a, y: GUTTER.outerY, z: za }, // 3 outer upstream bottom
    { id: 'Ar', x: a, y: GUTTER.innerY, z: za + lipHeight }, // 4
    { id: 'Br', x: b, y: GUTTER.innerY, z: zb + lipHeight }, // 5
    { id: 'Cr', x: b, y: GUTTER.outerY, z: zb + lipHeight }, // 6
    { id: 'Dr', x: a, y: GUTTER.outerY, z: za + lipHeight }, // 7
  ];
  // Real triangle entities: bottom, two long side walls, upstream cap.
  // Downstream end (at b) is intentionally open.
  const triangles = [
    // bottom (two triangles)
    [0, 1, 2], [0, 2, 3],
    // inner long wall at y=0.99 (faces the canopy)
    [0, 4, 5], [0, 5, 1],
    // outer long wall at y=1.07
    [3, 2, 6], [3, 6, 7],
    // upstream cap at x=a (closed)
    [3, 0, 4], [3, 4, 7],
    // rim stiffener surfaces are not added: the open U keeps the downstream mouth free
  ];
  return {
    kind: 'straight-u-gutter',
    a, b, za, zb,
    length: b - a,
    lipHeight,
    vertices,
    triangles,
    outlet: { x: b, y: GUTTER.centerY, z: zb },
  };
}

// Full-segment linear rim/eave clearance against the real canopy on the inner
// wall line y=0.99, checked at every real eave fold point and window endpoint.
function rimClearsCanopy(canopy, gutter) {
  const { a, b, za, zb, lipHeight, length } = gutter;
  const checks = new Set([a, b]);
  for (const x of eaveFoldPoints(canopy)) {
    if (x >= a - 1e-12 && x <= b + 1e-12) checks.add(+x.toFixed(12));
  }
  for (const x of checks) {
    const t = (x - a) / length;
    const rimTop = za + lipHeight + (zb - za) * t; // inner rim height, linear in x
    const roof = canopyHeightAt(canopy, GUTTER.innerY, x);
    if (!(rimTop < roof - 1e-9)) return { ok: false, x, rimTop, canopy: roof };
  }
  return { ok: true };
}

// Construct and fully qualify one gutter for a window. Returns null with a
// reason when any physical condition fails (no geometry is faked).
export function qualifyGutter(canopy, job, flow, a, b) {
  const reasons = [];
  if (!(a >= -1e-12 && b > a + 1e-12 && b <= 3 + 1e-12)) {
    return { ok: false, reasons: ['window violates 0 <= a < b <= 3'] };
  }
  const length = b - a;
  if (length > job.max_gutter_length + 1e-12) reasons.push('gutter longer than max_gutter_length');
  // The downstream bottom is built at the current outlet_floor, which must
  // never fall below the hard 0.05 m equipment minimum.
  const zb = Math.max(0.05, job.outlet_floor ?? 0.05);
  if (job.outlet_floor !== undefined && job.outlet_floor < 0.05 - 1e-12) {
    reasons.push('outlet_floor below the 0.05 m downstream minimum');
  }
  const za = zb + job.gutter_grade * length; // minimum allowed real bottom drop
  if (za > 1 + 1e-12) reasons.push('upstream gutter above 1 m');
  if (zb < 0.05 - 1e-12) reasons.push('downstream bottom below 0.05 m');
  if (za - zb < job.gutter_grade * length - 1e-12) {
    reasons.push('bottom drop below gutter_grade over its length');
  }
  const mesh = buildGutterMesh(a, b, za, zb, job.lip_height);
  const clearance = rimClearsCanopy(canopy, mesh);
  if (!clearance.ok) reasons.push('gutter rim intrudes into the real canopy eave');
  const captured = capturedPackets(flow, a, b);
  if (!captured.length) reasons.push('window captures no real eave packets');
  return {
    ok: reasons.length === 0,
    reasons,
    gutter: mesh,
    length,
    captured,
    capturedPackets: captured.length,
    gutterLiters: +(captured.length * flow.litersPerPacket).toFixed(10),
    clearance,
  };
}

// Enumerate every distinct offset window from real drip points, qualify each
// against the current physical limits, and merge equal-length windows
// (1e-9 m) keeping the one that genuinely delivers more water.
export function enumerateGutters(canopy, job, flow) {
  const ends = gutterEndCandidates(flow);
  const byLength = new Map();
  const rejected = [];
  for (const left of ends) {
    for (const right of ends) {
      const a = left.x;
      const b = right.x;
      if (!(a >= -1e-12 && b <= 3 + 1e-12 && b - a > 1e-9)) continue;
      const result = qualifyGutter(canopy, job, flow, a, b);
      if (!result.ok) {
        rejected.push({ a, b, reasons: result.reasons });
        continue;
      }
      const length = +(b - a).toFixed(12);
      let placed = false;
      for (const [existingLength, best] of byLength) {
        if (Math.abs(existingLength - length) <= 1e-9) {
          if (result.capturedPackets > best.capturedPackets) byLength.set(existingLength, result);
          placed = true;
          break;
        }
      }
      if (!placed) byLength.set(length, result);
    }
  }
  const qualified = [...byLength.values()].sort((p, q) => p.length - q.length);
  return { qualified, rejected };
}

// The corner hopper is fixed equipment at (0,0). It only receives packets that
// genuinely fall from that canopy corner.
export function cornerHopper() {
  return {
    kind: 'corner-hopper',
    intake: { x: 0, y: 0, z: 0 },
    outlet: { x: 0, y: 0, z: -0.05 },
  };
}

export { PIPE_RADIUS };
