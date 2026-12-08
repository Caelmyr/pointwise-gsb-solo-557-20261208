// Serializable station artifacts: real gutter/pipe hardware, finite rain flow
// records, and full project snapshots carrying the source/job at both
// construction and acceptance time. Everything is plain JSON.
import { pack } from './archive.mjs';

export const HARDWARE_FORMAT = 'canopy-rain-hardware/1';
export const FLOW_FORMAT = 'canopy-rain-flow-record/1';
export const PROJECT_FORMAT = 'canopy-rain-project/1';

export function hardwareDocument(plan, canopy, job) {
  if (!plan?.ok) throw new Error('Only a qualified station is serialized as hardware.');
  return {
    format: HARDWARE_FORMAT,
    canopyStamp: canopy.stamp,
    job: structuredClone(job),
    corner: {
      hopper: plan.corner.hopper,
      pipe: plan.corner.pipe,
      qualified: plan.corner.qualified,
      cornerPackets: plan.corner.cornerPackets,
      cornerLiters: plan.corner.cornerLiters,
    },
    adopted: serializeCandidate(plan.adopted),
    reverse: {
      ...serializeCandidate(plan.reverse),
      readOnly: true,
      note: plan.reverse.note,
    },
  };
}

function serializeCandidate(candidate) {
  return {
    a: candidate.gutter.a,
    b: candidate.gutter.b,
    length: candidate.length,
    za: candidate.gutter.za,
    zb: candidate.gutter.zb,
    gutter: candidate.gutter,
    pipe: candidate.pipe,
    capturedPackets: candidate.capturedPackets,
    gutterLiters: candidate.gutterLiters,
    totalPackets: candidate.totalPackets,
    totalLiters: candidate.totalLiters,
  };
}

export function flowDocument(flow, canopy, job) {
  return {
    format: FLOW_FORMAT,
    canopyStamp: canopy.stamp,
    job: structuredClone(job),
    grid: flow.grid,
    totalPackets: flow.totalPackets,
    litersPerPacket: flow.litersPerPacket,
    rainLiters: flow.rainLiters,
    buckets: flow.buckets,
    conservation: flow.conservation,
    rejected: flow.rejected.map(p => ({
      i: p.i, j: p.j, x: p.x, y: p.y, reason: p.reason, liters: p.liters,
    })),
    packets: flow.packets.map(p => ({
      i: p.i, j: p.j, x: p.x, y: p.y, status: p.status, kind: p.kind,
      reason: p.reason, liters: p.liters, drip: p.drip, path: p.path,
    })),
  };
}

// Full engineering project: current source and job plus snapshots for both the
// constructed and the independently accepted entity.
export function projectDocument({ state, job, flow, plan, acceptance }) {
  return {
    format: PROJECT_FORMAT,
    version: 1,
    createdAt: new Date().toISOString(),
    source: pack(state),
    job: structuredClone(job),
    flow: flowDocument(flow, { stamp: flow.canopyStamp }, job),
    constructed: plan.ok
      ? {
          at: new Date().toISOString(),
          source: pack(state),
          job: structuredClone(job),
          hardware: hardwareDocument(plan, { stamp: flow.canopyStamp }, job),
        }
      : null,
    accepted: acceptance
      ? {
          at: new Date().toISOString(),
          source: pack(state),
          job: structuredClone(job),
          accepted: acceptance.accepted,
          recomputed: acceptance.recomputed,
          errors: acceptance.errors,
        }
      : null,
  };
}
