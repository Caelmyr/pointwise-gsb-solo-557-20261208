// Finite rain-packet gravity routing over the real triangulated canopy.
//
// Contract (canopy-rain-job/1): each grid cell is one equal-area vertical rain
// packet; packets descend on a real triangle along the negative height
// gradient, continue across a shared edge when the neighbouring face carries
// them downhill into its interior, otherwise (both faces point at the edge,
// including a descent parallel to the edge) follow the real edge down to its
// lower endpoint. Ridges are never treated as attracting valleys. Standing
// water and unresolved vertices are explicitly rejected: no water is created.
import { barycentric, CANOPY } from './rain-geometry.mjs';

const EPS = 1e-10;

function edgeKey(a, b) {
  return [a.x, a.y, b.x, b.y].map(v => v.toFixed(9)).sort().join('|');
}
function vertexKey(v) {
  return `${v.x.toFixed(9)},${v.y.toFixed(9)}`;
}

export function buildTopology(canopy) {
  const edgeByKey = new Map();
  const edgeList = [];
  const vertexEdges = new Map();
  for (const tri of canopy.faces) {
    for (let k = 0; k < 3; k++) {
      const a = tri.verts[k];
      const b = tri.verts[(k + 1) % 3];
      const key = edgeKey(a, b);
      let edge = edgeByKey.get(key);
      if (!edge) {
        edge = { key, a, b, tris: [] };
        edgeByKey.set(key, edge);
        edgeList.push(edge);
      }
      edge.tris.push(tri);
      for (const v of [a, b]) {
        const vk = vertexKey(v);
        if (!vertexEdges.has(vk)) vertexEdges.set(vk, new Map());
        vertexEdges.get(vk).set(key, [a, b]);
      }
    }
  }
  return { edgeByKey, edgeList, vertexEdges };
}

function boundaryKind(vertex) {
  const { x, y } = vertex;
  if (x === 0 && y === 0) return 'corner00';
  if (Math.abs(x - CANOPY.x1) < 1e-12) return 'x3';
  if (Math.abs(y - CANOPY.y1) < 1e-12) return 'y1';
  if (Math.abs(y - CANOPY.y0) < 1e-12) return 'y0';
  if (Math.abs(x - CANOPY.x0) < 1e-12) return 'x0';
  return null;
}

function edgeKind(edge) {
  const { a, b } = edge;
  if (Math.abs(a.x - b.x) < 1e-12) {
    if (Math.abs(a.x) < 1e-12) return 'x0';
    if (Math.abs(a.x - CANOPY.x1) < 1e-12) return 'x3';
    return 'seam';
  }
  if (Math.abs(a.y - b.y) < 1e-12) {
    if (Math.abs(a.y) < 1e-12) return 'y0';
    if (Math.abs(a.y - CANOPY.y1) < 1e-12) return 'y1';
    return 'seam';
  }
  return 'diagonal';
}

// Ray from point p in direction d inside one triangle; return the first edge
// actually crossed (smallest positive parameter).
function rayEdge(tri, p, d) {
  let best = null;
  const V = tri.verts;
  for (let k = 0; k < 3; k++) {
    const a = V[k];
    const b = V[(k + 1) % 3];
    const ex = b.x - a.x;
    const ey = b.y - a.y;
    const den = d.x * ey - d.y * ex;
    if (Math.abs(den) < 1e-15) continue; // descent parallel to this edge
    const s = ((a.x - p.x) * ey - (a.y - p.y) * ex) / den;
    const qx = p.x + s * d.x;
    const qy = p.y + s * d.y;
    const para = Math.abs(ex) > Math.abs(ey) ? (qx - a.x) / ex : (qy - a.y) / ey;
    if (s > 1e-11 && para >= -1e-9 && para <= 1 + 1e-9) {
      if (!best || s < best.s) {
        best = { s, x: qx, y: qy, para, edgeKey: edgeKey(a, b) };
      }
    }
  }
  return best;
}

function locateFace(canopy, x, y) {
  for (const tri of canopy.faces) {
    const w = barycentric(tri, x, y);
    if (w && w.every(v => v >= -EPS)) return tri;
  }
  return null;
}

function pointOnSegment(x, y, edge) {
  const ex = edge.b.x - edge.a.x;
  const ey = edge.b.y - edge.a.y;
  const para = Math.abs(ex) > Math.abs(ey) ? (x - edge.a.x) / ex : (y - edge.a.y) / ey;
  if (para < -EPS || para > 1 + EPS) return null;
  const qx = edge.a.x + para * ex;
  const qy = edge.a.y + para * ey;
  return Math.hypot(qx - x, qy - y) < 1e-9 ? para : null;
}

// Decide, at a shared edge, which (if any) incident face carries flow away
// from the edge into its interior. A descent exactly parallel to the edge is
// not an interior continuation: it funnels along the edge (a valley).
function edgeFlow(edge, x, y) {
  const ex = edge.b.x - edge.a.x;
  const ey = edge.b.y - edge.a.y;
  const elen = Math.hypot(ex, ey);
  const tx = ex / elen;
  const ty = ey / elen;
  const away = [];
  for (const tri of edge.tris) {
    const gx = -tri.dx;
    const gy = -tri.dy;
    const glen = Math.hypot(gx, gy);
    if (glen < 1e-12) continue;
    const ux = gx / glen;
    const uy = gy / glen;
    let nx = -ty;
    let ny = tx;
    const cx = (tri.verts[0].x + tri.verts[1].x + tri.verts[2].x) / 3;
    const cy = (tri.verts[0].y + tri.verts[1].y + tri.verts[2].y) / 3;
    if ((cx - x) * nx + (cy - y) * ny < 0) {
      nx = -nx;
      ny = -ny;
    }
    const normal = ux * nx + uy * ny;
    if (normal > 1e-9) away.push(tri);
  }
  return away;
}

function lowerNeighbors(topology, vertex) {
  const uniq = new Map();
  for (const [, edge] of topology.vertexEdges.get(vertexKey(vertex)) ?? []) {
    const other =
      Math.abs(edge[0].x - vertex.x) < 1e-9 && Math.abs(edge[0].y - vertex.y) < 1e-9
        ? edge[1]
        : edge[0];
    if (other.z < vertex.z - 1e-9) uniq.set(vertexKey(other), other);
  }
  return [...uniq.values()];
}

// Walk down the unique strictly-lower incident-edge chain from a vertex.
function descendVertex(topology, vertex, path) {
  let current = vertex;
  let guard = 0;
  while (guard++ < 500) {
    if (current.x === 0 && current.y === 0) {
      path.push({ x: 0, y: 0 });
      return { status: 'drip', kind: 'corner00', path };
    }
    const lows = lowerNeighbors(topology, current);
    if (lows.length === 0) {
      const kind = boundaryKind(current);
      if (kind) return { status: 'drip', kind, path, vertex: [current.x, current.y] };
      return { status: 'rejected', reason: 'vertex-pool', path, vertex: [current.x, current.y] };
    }
    if (lows.length > 1) {
      return {
        status: 'rejected',
        reason: 'vertex-undefined-continuation',
        path,
        vertex: [current.x, current.y],
        candidates: lows.map(v => [v.x, v.y]),
      };
    }
    current = lows[0];
    path.push({ x: current.x, y: current.y });
  }
  return { status: 'rejected', reason: 'routing-loop', path };
}

export function tracePacket(canopy, topology, x0, y0) {
  const path = [{ x: x0, y: y0 }];
  let guard = 0;
  while (guard++ < 5000) {
    const here = path[path.length - 1];

    // 1) sitting exactly on a vertex
    let vertex = null;
    for (const tri of canopy.faces) {
      for (const v of tri.verts) {
        if (Math.hypot(v.x - here.x, v.y - here.y) < 1e-9) {
          vertex = v;
          break;
        }
      }
      if (vertex) break;
    }
    if (vertex) return descendVertex(topology, vertex, path);

    // 2) sitting on an edge
    let onEdge = null;
    for (const edge of topology.edgeList) {
      const para = pointOnSegment(here.x, here.y, edge);
      if (para !== null) {
        onEdge = { edge, para };
        break;
      }
    }
    if (onEdge) {
      const { edge, para } = onEdge;
      if (edge.tris.length === 1) {
        return { status: 'drip', kind: edgeKind(edge), path, edge: [edge.a, edge.b], para };
      }
      const away = edgeFlow(edge, here.x, here.y);
      if (away.length) {
        const tri = away[0];
        if (Math.hypot(tri.dx, tri.dy) < 1e-12) {
          return { status: 'rejected', reason: 'horizontal-standing-water', path };
        }
        const hit = rayEdge(tri, here, { x: -tri.dx, y: -tri.dy });
        if (!hit) return { status: 'rejected', reason: 'undefined-vertex-continuation', path };
        path.push({ x: hit.x, y: hit.y });
        continue;
      }
      // valley (both faces funnel into the edge, including parallel flow)
      if (Math.abs(edge.a.z - edge.b.z) < 1e-12) {
        return { status: 'rejected', reason: 'horizontal-standing-water', path, edge: [edge.a, edge.b] };
      }
      const low = edge.a.z < edge.b.z ? edge.a : edge.b;
      path.push({ x: low.x, y: low.y });
      continue;
    }

    // 3) interior of a face
    const tri = locateFace(canopy, here.x, here.y);
    if (!tri) return { status: 'rejected', reason: 'outside-canopy', path };
    if (Math.hypot(tri.dx, tri.dy) < 1e-12) {
      return { status: 'rejected', reason: 'horizontal-standing-water', path };
    }
    const hit = rayEdge(tri, here, { x: -tri.dx, y: -tri.dy });
    if (!hit) return { status: 'rejected', reason: 'undefined-vertex-continuation', path };
    path.push({ x: hit.x, y: hit.y });
  }
  return { status: 'rejected', reason: 'routing-loop', path };
}

// Run the full finite rain contract for a validated job. Returns every packet
// with its real path and final disposition, plus conservation totals.
export function simulateRain(canopy, job) {
  const topology = buildTopology(canopy);
  const [nx, ny] = job.rain_grid;
  const totalPackets = nx * ny;
  const litersPerPacket = (job.rain_mm * 3) / totalPackets;
  const packets = [];
  const buckets = new Map();
  const rejected = [];
  for (let i = 0; i < nx; i++) {
    for (let j = 0; j < ny; j++) {
      const x = (3 * (i + 0.371)) / nx;
      const y = (j + 0.219) / ny;
      const result = tracePacket(canopy, topology, x, y);
      const packet = {
        i,
        j,
        x,
        y,
        liters: litersPerPacket,
        status: result.status,
        kind: result.kind ?? null,
        reason: result.reason ?? null,
        path: result.path.map(p => ({ x: p.x, y: p.y })),
        edge: result.edge
          ? result.edge.map(v => ({ x: v.x, y: v.y, z: v.z }))
          : null,
        para: result.para ?? null,
      };
      if (result.status === 'drip') {
        packet.drip = dripPoint(packet);
        buckets.set(result.kind, (buckets.get(result.kind) ?? 0) + 1);
      } else {
        rejected.push(packet);
      }
      packets.push(packet);
    }
  }
  const totals = {};
  let deliveredPackets = 0;
  for (const [kind, count] of buckets) {
    totals[kind] = {
      packets: count,
      liters: +(count * litersPerPacket).toFixed(10),
    };
    deliveredPackets += count;
  }
  return {
    format: 'canopy-rain-flow/1',
    canopyStamp: canopy.stamp,
    grid: [nx, ny],
    totalPackets,
    litersPerPacket,
    rainLiters: +(totalPackets * litersPerPacket).toFixed(10),
    packets,
    buckets: totals,
    rejected,
    conservation: {
      accountedPackets: deliveredPackets + rejected.length,
      accountedLiters: +((deliveredPackets + rejected.length) * litersPerPacket).toFixed(10),
    },
  };
}

// Real xy point where a packet leaves the canopy edge.
export function dripPoint(packet) {
  if (packet.status !== 'drip') return null;
  if (packet.kind === 'corner00') return { x: 0, y: 0 };
  if (packet.vertex) return { x: packet.vertex[0], y: packet.vertex[1] };
  const [a, b] = packet.edge;
  const para = packet.para ?? 0.5;
  return { x: a.x + (b.x - a.x) * para, y: a.y + (b.y - a.y) * para };
}
