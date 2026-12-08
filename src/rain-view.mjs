// 2D plan/canvas drawing for the rain workstation: real triangle faces,
// valleys/ridges, finite packet paths, eave drips and the qualified gutter/pipes.
import { CANOPY } from './rain-geometry.mjs';

const PALETTE = {
  face: ['#cdd9e6', '#dce6d3', '#e7d3bd'],
  edge: '#5b6b85',
  valley: '#2f7d4f',
  ridge: '#b06a2e',
  dripCorner: '#1f6f43',
  dripEave: '#2b5fa6',
  dripSide: '#8a8f99',
  reject: '#b3261e',
  gutter: '#3d4d6b',
  pipe: '#7a4b8f',
  vessel: '#26303f',
  packet: 'rgba(179,38,30,.55)',
};

// Map metre (x,y) to canvas pixels with a margin.
export function makeProjector(width, height, margin = 38) {
  const spanX = CANOPY.x1 - CANOPY.x0;
  const spanY = CANOPY.y1 - CANOPY.y0;
  const scale = Math.min((width - margin * 2) / spanX, (height - margin * 2) / (spanY + 0.6));
  const project = (x, y) => ({
    px: margin + x * scale,
    py: height - margin - y * scale,
  });
  return { project, scale, margin };
}

function path2d(ctx, points, project) {
  ctx.beginPath();
  points.forEach((p, i) => {
    const { px, py } = project(p.x, p.y);
    if (i) ctx.lineTo(px, py);
    else ctx.moveTo(px, py);
  });
}

// Classify each real internal edge as valley or ridge from face gradients.
function edgeCharacter(canopy) {
  const map = new Map();
  for (const tri of canopy.faces) {
    for (let k = 0; k < 3; k++) {
      const a = tri.verts[k];
      const b = tri.verts[(k + 1) % 3];
      const key = [a.x, a.y, b.x, b.y].map(v => v.toFixed(9)).sort().join('|');
      if (!map.has(key)) map.set(key, { a, b, tris: [] });
      map.get(key).tris.push(tri);
    }
  }
  const valleys = [];
  const ridges = [];
  for (const edge of map.values()) {
    if (edge.tris.length < 2) continue;
    const ex = edge.b.x - edge.a.x;
    const ey = edge.b.y - edge.a.y;
    const elen = Math.hypot(ex, ey);
    const nx = -ey / elen;
    const ny = ex / elen;
    let inwardSign = 0;
    let normalFlow = 0;
    for (const tri of edge.tris) {
      const cx = (tri.verts[0].x + tri.verts[1].x + tri.verts[2].x) / 3;
      const cy = (tri.verts[0].y + tri.verts[1].y + tri.verts[2].y) / 3;
      const mx = (edge.a.x + edge.b.x) / 2;
      const my = (edge.a.y + edge.b.y) / 2;
      const side = (cx - mx) * nx + (cy - my) * ny;
      const gx = -tri.dx;
      const gy = -tri.dy;
      const glen = Math.hypot(gx, gy) || 1;
      normalFlow += ((gx / glen) * nx + (gy / glen) * ny) * Math.sign(side);
    }
    // normalFlow>0 means descents point away from the edge on both sides (ridge);
    // <0 means both point into the edge (valley).
    if (normalFlow < -1e-9) valleys.push(edge);
    else if (normalFlow > 1e-9) ridges.push(edge);
  }
  return { valleys, ridges };
}

export function paintCanopy(ctx, canvas, canopy) {
  const { project } = makeProjector(canvas.width, canvas.height);
  ctx.fillStyle = '#f4f6fa';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  // faces
  for (const face of canopy.faces) {
    path2d(ctx, face.verts, project);
    ctx.closePath();
    ctx.fillStyle = PALETTE.face[face.panel];
    ctx.fill();
    ctx.strokeStyle = PALETTE.edge;
    ctx.lineWidth = 1;
    ctx.stroke();
  }
  const { valleys, ridges } = edgeCharacter(canopy);
  ctx.setLineDash([7, 5]);
  ctx.strokeStyle = PALETTE.ridge;
  ctx.lineWidth = 2.5;
  for (const e of ridges) {
    path2d(ctx, [e.a, e.b], project);
    ctx.stroke();
  }
  ctx.setLineDash([]);
  ctx.strokeStyle = PALETTE.valley;
  ctx.lineWidth = 3;
  for (const e of valleys) {
    path2d(ctx, [e.a, e.b], project);
    ctx.stroke();
  }
  return { project, valleys, ridges };
}

export function paintFlow(ctx, canvas, canopy, flow, options = {}) {
  const { project } = paintCanopy(ctx, canvas, canopy);
  const drawAll = options.all ?? false;
  const selected = new Set((options.packets ?? []).map(p => `${p.i}:${p.j}`));
  for (const packet of flow.packets) {
    const isSelected = selected.has(`${packet.i}:${packet.j}`);
    if (!drawAll && !isSelected) continue;
    if (packet.status === 'rejected') {
      const { px, py } = project(packet.x, packet.y);
      ctx.fillStyle = PALETTE.reject;
      ctx.fillRect(px - 2, py - 2, 4, 4);
      continue;
    }
    ctx.strokeStyle = colorForDrip(packet.kind, isSelected);
    ctx.lineWidth = isSelected ? 2 : 0.5;
    ctx.globalAlpha = isSelected ? 1 : 0.35;
    path2d(ctx, packet.path, project);
    ctx.stroke();
    ctx.globalAlpha = 1;
  }
  // drip markers
  for (const packet of flow.packets) {
    if (packet.status !== 'drip' || !packet.drip) continue;
    const { px, py } = project(packet.drip.x, packet.drip.y);
    ctx.fillStyle = colorForDrip(packet.kind, false);
    ctx.beginPath();
    ctx.arc(px, py, 1.6, 0, 2 * Math.PI);
    ctx.fill();
  }
  return { project };
}

function colorForDrip(kind, strong) {
  if (kind === 'corner00') return strong ? '#0c5a30' : PALETTE.dripCorner;
  if (kind === 'y1') return strong ? '#173f78' : PALETTE.dripEave;
  return PALETTE.dripSide;
}

export function paintHardware(ctx, canvas, hardware, job) {
  const { project } = makeProjector(ctx.canvas.width, ctx.canvas.height);
  // vessel
  const [vx, vy] = job.vessel;
  const v = project(vx, vy);
  ctx.fillStyle = PALETTE.vessel;
  ctx.beginPath();
  ctx.arc(v.px, v.py, 9, 0, 2 * Math.PI);
  ctx.fill();
  // gutter (plan footprint between inner/outer y)
  const g = hardware.gutter;
  if (g) {
    const p1 = project(g.a, 0.99);
    const p2 = project(g.b, 1.07);
    ctx.fillStyle = 'rgba(61,77,107,.25)';
    ctx.fillRect(p1.px, p2.py, p2.px - p1.px, p1.py - p2.py);
    ctx.strokeStyle = PALETTE.gutter;
    ctx.lineWidth = 2;
    ctx.strokeRect(p1.px, p2.py, p2.px - p1.px, p1.py - p2.py);
  }
  // pipes as centre lines
  for (const pipe of [hardware.gutterPipe, hardware.cornerPipe]) {
    if (!pipe) continue;
    ctx.strokeStyle = PALETTE.pipe;
    ctx.lineWidth = 2;
    ctx.beginPath();
    pipe.ports.forEach((port, i) => {
      const { px, py } = project(port.x, port.y);
      if (i) ctx.lineTo(px, py);
      else ctx.moveTo(px, py);
    });
    ctx.stroke();
    for (const port of pipe.ports) {
      const { px, py } = project(port.x, port.y);
      ctx.fillStyle = PALETTE.pipe;
      ctx.beginPath();
      ctx.arc(px, py, 2.5, 0, 2 * Math.PI);
      ctx.fill();
    }
  }
}

export { PALETTE };
