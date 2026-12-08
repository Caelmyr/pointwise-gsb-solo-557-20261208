// Rain workstation geometry: replay the real rivet archive into six global 3D
// triangles (metres). No host-private basins or reference answers are used.
import { triangles } from './mesh.mjs';
import { panels, vertices } from './stock.mjs';

// Global canopy extent in metres (the original unit grid is read as metres).
export const CANOPY = { x0: 0, x1: 3, y0: 0, y1: 1 };
// Expanded projection used for pipe clearance checks (centre line must keep
// the external pipe radius away from the canopy footprint).
export const PIPE_RADIUS = 0.015;
export const FOOTPRINT = {
  x0: CANOPY.x0 - PIPE_RADIUS, x1: CANOPY.x1 + PIPE_RADIUS,
  y0: CANOPY.y0 - PIPE_RADIUS, y1: CANOPY.y1 + PIPE_RADIUS,
};

// Replay an already-restored rivet state (real A/B/A style journal) into six
// global triangles with metre coordinates and signed height gradients.
export function buildCanopy(state) {
  if (!state || !Array.isArray(state.history) || state.history.length !== panels) {
    throw new Error('Mount and rivet all three real panels before rain work.');
  }
  const faces = [];
  for (let panel = 0; panel < panels; panel++) {
    const brace = state.history[panel].brace;
    const local = triangles(panel, brace);
    const frame = vertices(panel);
    for (const face of local) {
      const verts = face.triangle.map(({ u, v, z }) => ({
        x: panel + u, y: v, z,
        panel, u, v,
      }));
      // mesh.mjs expresses the plane base in local panel (u,v) coordinates;
      // recompute it for global metre coordinates so heights are exact.
      const [p, q, r] = verts;
      const base = p.z - face.dx * p.x - face.dy * p.y;
      faces.push({
        id: `${panel}-${face.face}`,
        panel,
        brace,
        face: face.face,
        verts,
        dx: face.dx,
        dy: face.dy,
        base,
      });
    }
  }
  return {
    stamp: stateStampedKey(state),
    braces: state.history.map(row => row.brace),
    faces,
    extent: { ...CANOPY },
  };
}

function stateStampedKey(state) {
  return state.history.map(row => `${row.panel}:${row.brace}`).join('|');
}

export function barycentric(tri, x, y) {
  const [a, b, c] = tri.verts;
  const det = (b.y - c.y) * (a.x - c.x) + (c.x - b.x) * (a.y - c.y);
  if (Math.abs(det) < 1e-15) return null;
  const l1 = ((b.y - c.y) * (x - c.x) + (c.x - b.x) * (y - c.y)) / det;
  const l2 = ((c.y - a.y) * (x - c.x) + (a.x - c.x) * (y - c.y)) / det;
  return [l1, l2, 1 - l1 - l2];
}

// Height on a known face at metre coordinates.
export function faceHeight(face, x, y) {
  return face.base + face.dx * x + face.dy * y;
}

// Piecewise-linear real canopy height at y=1 (the eave), using actual fold points.
export function eaveHeight(canopy, x) {
  return heightOnHorizontalLine(canopy, 1, x);
}

// Real canopy height on the inner gutter wall line y=0.99 (a horizontal cut
// through the triangulated surface), evaluated per panel interval.
export function canopyHeightAt(canopy, y, x) {
  return heightOnHorizontalLine(canopy, y, x);
}

function heightOnHorizontalLine(canopy, y, x) {
  if (x < CANOPY.x0 - 1e-12 || x > CANOPY.x1 + 1e-12) {
    throw new RangeError('Eave sample leaves the real canopy.');
  }
  // A point on a panel seam belongs to triangles on both sides; floating-point
  // noise can give a slightly negative weight on the face whose region ends
  // there. Pick the face whose barycentric weights are all non-negative, and
  // among those the one furthest from its edges (most interior).
  let best = null;
  for (const face of canopy.faces) {
    const weights = barycentric(face, x, y);
    if (!weights || weights.some(w => w < -1e-9)) continue;
    const interior = Math.min(...weights);
    if (best === null || interior > best.interior) best = { face, interior };
  }
  if (!best) throw new Error(`No real canopy face covers (${x}, ${y}).`);
  return faceHeight(best.face, x, y);
}

// Fold x coordinates of the canopy triangulation (panel seams, diagonal ends
// on the y=1 line) used for full-interval linear clearance checks.
export function eaveFoldPoints(canopy) {
  const set = new Set();
  for (const face of canopy.faces) {
    for (const v of face.verts) {
      if (Math.abs(v.y - 1) < 1e-12) set.add(+v.x.toFixed(12));
    }
  }
  set.add(CANOPY.x0);
  set.add(CANOPY.x1);
  return [...set].sort((a, b) => a - b);
}
