// Independent receiving station. It only reads the ordinary rivet source, the
// current local job and the constructed hardware files, then independently
// re-derives rain flow and re-checks every physical condition. It never trusts
// production caches, an incoming "passed" flag or self-reported litre counts.
import { restore } from './archive.mjs';
import { buildCanopy, FOOTPRINT, PIPE_RADIUS } from './rain-geometry.mjs';
import { simulateRain } from './rain-flow.mjs';
import { validateJob } from './rain-job.mjs';
import { capturedPackets, GUTTER } from './rain-gutter.mjs';
import { endPortInVesselZone, terminalZone } from './rain-pipe.mjs';

const TOL = 1e-9;

function failure(code, detail) {
  return { code, detail: detail ?? null };
}

// Re-check the real gutter mesh itself (eight vertices, real triangle entities,
// dimensions, grade and full-segment eave clearance), rather than a flag.
export function acceptGutter(canopy, job, flow, gutter) {
  const errors = [];
  if (!gutter || gutter.kind !== 'straight-u-gutter') {
    return [failure('gutter-not-entity')];
  }
  const { a, b, za, zb, vertices: verts, triangles: tris, lipHeight } = gutter;
  if (!(a >= -TOL && b > a + TOL && b <= 3 + TOL)) errors.push(failure('gutter-window-range'));
  const length = b - a;
  if (Math.abs(gutter.length - length) > TOL) errors.push(failure('gutter-length-mismatch'));
  if (length > job.max_gutter_length + 1e-12) errors.push(failure('gutter-too-long'));
  if (za - zb < job.gutter_grade * length - 1e-12) errors.push(failure('gutter-grade'));
  if (zb < 0.05 - 1e-12) errors.push(failure('gutter-downstream-too-low'));
  if (za > 1 + 1e-12) errors.push(failure('gutter-upstream-too-high'));
  if (Math.abs(lipHeight - job.lip_height) > TOL) errors.push(failure('gutter-lip-mismatch'));
  if (!Array.isArray(verts) || verts.length !== 8) errors.push(failure('gutter-vertices'));
  if (!Array.isArray(tris) || !tris.length) errors.push(failure('gutter-triangles'));
  // Contract order of the four bottom points and the raised rim.
  const expected = [
    [a, GUTTER.innerY, za], [b, GUTTER.innerY, zb],
    [b, GUTTER.outerY, zb], [a, GUTTER.outerY, za],
  ];
  for (let k = 0; k < 4; k++) {
    const v = verts[k];
    if (!v || Math.abs(v.x - expected[k][0]) > TOL
      || Math.abs(v.y - expected[k][1]) > TOL
      || Math.abs(v.z - expected[k][2]) > TOL) {
      errors.push(failure('gutter-bottom-order', { index: k }));
    }
    const rim = verts[k + 4];
    if (!rim || Math.abs(rim.z - (expected[k][2] + lipHeight)) > TOL) {
      errors.push(failure('gutter-rim-order', { index: k }));
    }
  }
  // Full-segment rim clearance against the real canopy at fold points/ends.
  const folds = new Set([a, b]);
  for (const face of canopy.faces) {
    for (const v of face.verts) {
      if (Math.abs(v.y - 1) < TOL && v.x >= a - TOL && v.x <= b + TOL) folds.add(+v.x.toFixed(12));
    }
  }
  for (const x of folds) {
    const t = (x - a) / length;
    const rimTop = za + lipHeight + (zb - za) * t;
    let roof;
    try {
      roof = canopyHeightAtY(canopy, GUTTER.innerY, x);
    } catch {
      errors.push(failure('gutter-clearance-undefined', { x }));
      continue;
    }
    if (!(rimTop < roof - 1e-9)) errors.push(failure('gutter-rim-intrusion', { x, rimTop, roof }));
  }
  // Re-collected water must match packets that genuinely leave in [a,b].
  const real = capturedPackets(flow, a, b);
  if (gutter.capturedPackets !== undefined && gutter.capturedPackets !== real.length) {
    errors.push(failure('gutter-self-reported-packets', { claimed: gutter.capturedPackets, real: real.length }));
  }
  return errors;
}

function baryPublic(tri, x, y) {
  const [a, b, c] = tri.verts;
  const det = (b.y - c.y) * (a.x - c.x) + (c.x - b.x) * (a.y - c.y);
  if (Math.abs(det) < 1e-15) return null;
  const l1 = ((b.y - c.y) * (x - c.x) + (c.x - b.x) * (y - c.y)) / det;
  const l2 = ((c.y - a.y) * (x - c.x) + (a.x - c.x) * (y - c.y)) / det;
  return [l1, l2, 1 - l1 - l2];
}

// Independent canopy height on a horizontal cut, selecting the most interior
// covering face so seam points cannot be read from an extrapolated plane.
function canopyHeightAtY(canopy, y, x) {
  let best = null;
  for (const face of canopy.faces) {
    const w = baryPublic(face, x, y);
    if (!w || w.some(v => v < -1e-9)) continue;
    const interior = Math.min(...w);
    const h = face.base + face.dx * x + face.dy * y;
    if (best === null || interior > best.interior) best = { interior, h };
  }
  if (!best) throw new Error('undefined canopy height');
  return best.h;
}

// Re-verify a pipe: real wall vertices/triangles, connector consistency,
// per-segment grade, full-interval footprint clearance, total budget and the
// terminal vessel zone.
export function acceptPipe(job, pipe, budgetMeters, expectedStart) {
  const errors = [];
  if (!pipe || pipe.kind !== 'ideal-pipe') return [failure('pipe-not-entity')];
  if (pipe.radius !== PIPE_RADIUS || pipe.sides !== 12) errors.push(failure('pipe-section'));
  if (!Array.isArray(pipe.wallVertices) || pipe.wallVertices.length !== pipe.ports.length * 12) {
    errors.push(failure('pipe-wall-vertices'));
  }
  if (!Array.isArray(pipe.wallTriangles) || !pipe.wallTriangles.length) {
    errors.push(failure('pipe-wall-triangles'));
  }
  // centre ports and wall rings must be consistent (each ring centre = port)
  for (let k = 0; k < pipe.ports.length; k++) {
    const port = pipe.ports[k];
    const ring = pipe.wallVertices.slice(k * 12, (k + 1) * 12);
    const cx = ring.reduce((s, v) => s + v.x, 0) / 12;
    const cy = ring.reduce((s, v) => s + v.y, 0) / 12;
    if (Math.hypot(cx - port.x, cy - port.y) > 1e-7) errors.push(failure('pipe-ring-centre', { index: k }));
    if (ring.some(v => Math.abs(v.z - port.z) > TOL)) errors.push(failure('pipe-ring-z', { index: k }));
    if (ring.some(v => Math.abs(Math.hypot(v.x - port.x, v.y - port.y) - PIPE_RADIUS) > 1e-7)) {
      errors.push(failure('pipe-ring-radius', { index: k }));
    }
  }
  if (expectedStart) {
    const first = pipe.ports[0];
    if (Math.hypot(first.x - expectedStart.x, first.y - expectedStart.y, first.z - expectedStart.z) > 1e-7) {
      errors.push(failure('pipe-start-disconnected', { first, expectedStart }));
    }
  }
  for (const seg of pipe.segments) {
    const h = seg.horizontal;
    if (h > 1e-12) {
      if (seg.drop < job.pipe_grade * h - 1e-12) errors.push(failure('pipe-reverse-grade', { index: seg.index }));
    } else if (seg.drop < -1e-12) {
      errors.push(failure('pipe-vertical-rise', { index: seg.index }));
    }
    // full-interval clearance
    const a = seg.from;
    const b = seg.to;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const dz = b.z - a.z;
    const ts = [0, 1];
    for (const c of [
      { axis: 'x', value: FOOTPRINT.x0 }, { axis: 'x', value: FOOTPRINT.x1 },
      { axis: 'y', value: FOOTPRINT.y0 }, { axis: 'y', value: FOOTPRINT.y1 },
    ]) {
      const start = c.axis === 'x' ? a.x : a.y;
      const delta = c.axis === 'x' ? dx : dy;
      if (Math.abs(delta) < 1e-15) continue;
      const t = (c.value - start) / delta;
      if (t > 1e-9 && t < 1 - 1e-9) ts.push(t);
    }
    for (const t of ts) {
      const x = a.x + t * dx;
      const y = a.y + t * dy;
      const z = a.z + t * dz;
      const inside = x >= FOOTPRINT.x0 - TOL && x <= FOOTPRINT.x1 + TOL
        && y >= FOOTPRINT.y0 - TOL && y <= FOOTPRINT.y1 + TOL;
      if (inside && !(z < -PIPE_RADIUS - 1e-12)) errors.push(failure('pipe-clearance', { index: seg.index, t }));
    }
  }
  if (pipe.totalLength > budgetMeters + 1e-9) errors.push(failure('pipe-budget', { length: pipe.totalLength, budgetMeters }));
  if (!endPortInVesselZone(pipe.ports.at(-1), job)) errors.push(failure('pipe-terminal-zone'));
  return errors;
}

// Full independent acceptance of a constructed station document.
export function acceptStation({ archiveDocument, jobDocument, hardware }) {
  const errors = [];
  let state;
  try {
    state = restore(archiveDocument);
  } catch (err) {
    return { accepted: false, errors: [failure('archive-unreplayable', err.message)] };
  }
  let job;
  try {
    job = validateJob(jobDocument);
  } catch (err) {
    return { accepted: false, errors: [failure('job-invalid', err.message)] };
  }
  const canopy = buildCanopy(state);
  const flow = simulateRain(canopy, job);
  if (flow.rejected.length) errors.push(failure('rain-rejected-packets', { count: flow.rejected.length }));
  if (flow.conservation.accountedPackets !== flow.totalPackets) errors.push(failure('rain-conservation'));

  // corner hopper + its pipe
  const cornerPk = flow.buckets.corner00?.packets ?? 0;
  const cornerLiters = flow.buckets.corner00?.liters ?? 0;
  const cornerPipe = hardware?.cornerPipe;
  if (!cornerPipe) errors.push(failure('corner-pipe-missing'));
  else errors.push(...acceptPipe(job, cornerPipe, 10, { x: 0, y: 0, z: -0.05 }));

  // gutter + its pipe
  const gutter = hardware?.gutter;
  if (!gutter) {
    errors.push(failure('gutter-missing'));
  } else {
    errors.push(...acceptGutter(canopy, job, flow, gutter));
    const gutterPipe = hardware.gutterPipe;
    if (!gutterPipe) errors.push(failure('gutter-pipe-missing'));
    else errors.push(...acceptPipe(job, gutterPipe, job.max_pipe_length, gutter.outlet));
  }

  // independently recompute real delivered water (only when both paths qualify)
  const gutterReal = gutter ? capturedPackets(flow, gutter.a, gutter.b).length : 0;
  const cornerErrors = cornerPipe ? acceptPipe(job, cornerPipe, 10, { x: 0, y: 0, z: -0.05 }) : [failure('corner-pipe-missing')];
  const gutterPipeErrors = gutter && hardware.gutterPipe
    ? acceptPipe(job, hardware.gutterPipe, job.max_pipe_length, gutter.outlet)
    : [failure('gutter-pipe-missing')];
  const cornerOk = cornerPipe && !cornerErrors.length;
  const gutterPipeOk = gutter && hardware.gutterPipe && !gutterPipeErrors.length;
  const deliveredPackets = (cornerOk ? cornerPk : 0) + (gutterPipeOk ? gutterReal : 0);
  const deliveredLiters = +(deliveredPackets * flow.litersPerPacket).toFixed(10);
  // If the vessel moved, the old terminal ports no longer land in its mouth
  // zone; this is already a pipe-terminal-zone rejection recorded above.

  return {
    accepted: errors.length === 0,
    errors,
    recomputed: {
      cornerPackets: cornerPk,
      cornerLiters,
      gutterPackets: gutterReal,
      gutterLiters: +(gutterReal * flow.litersPerPacket).toFixed(10),
      deliveredPackets,
      deliveredLiters,
      meetsMinimum: deliveredLiters >= job.min_delivered_liters - 1e-9,
      buckets: flow.buckets,
      conservation: flow.conservation,
    },
    canopyStamp: canopy.stamp,
  };
}
