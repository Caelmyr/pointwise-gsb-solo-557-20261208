// Plan rain collection hardware from the current real flow, job and vessel.
//
// The software declares one adopted compromise (shortest qualified gutter that
// still reaches the minimum real delivered volume) and one read-only reverse
// trade-off (the qualified gutter that delivers the most water). The user never
// picks a short/long strategy first, and no fixed two-item animation is used.
import { cornerHopper, enumerateGutters } from './rain-gutter.mjs';
import {
  endPortInVesselZone, routeCornerPipe, routeOutsidePipe, validatePipe,
} from './rain-pipe.mjs';

const CORNER_PIPE_BUDGET = 10;

// Water that genuinely reaches the shared vessel through a qualified path.
// Gutter bottom, pipe route and vessel mouth must all qualify together; water
// that merely leaves the eave is not counted as delivered.
export function planStation(canopy, job, flow) {
  const hopper = cornerHopper();
  const cornerRoute = routeCornerPipe(job);
  if (!cornerRoute.ok) {
    return {
      ok: false,
      reason: `Corner hopper cannot gravity-feed this vessel: ${cornerRoute.reason}`,
      corner: { hopper, qualified: false, reason: cornerRoute.reason },
      plumbed: [],
      pipeFailures: [],
      rejectedWindows: [],
    };
  }
  const cornerPipe = cornerRoute.pipe;
  const cornerCheck = validatePipe(cornerPipe, job, CORNER_PIPE_BUDGET);
  const cornerEndOk = endPortInVesselZone(cornerPipe.ports.at(-1), job);
  const cornerQualified = cornerCheck.ok && cornerEndOk;

  const cornerPackets = flow.buckets.corner00?.packets ?? 0;
  const cornerLiters = flow.buckets.corner00?.liters ?? 0;

  const { qualified, rejected } = enumerateGutters(canopy, job, flow);

  // Attach a real outside pipe to every qualified gutter and keep only the
  // windows whose pipe also passes the current length budget and vessel zone.
  const plumbed = [];
  const pipeFailures = [];
  for (const candidate of qualified) {
    const routed = routeOutsidePipe('gutter-pipe', candidate.gutter.outlet, job);
    if (!routed.ok) {
      pipeFailures.push({ a: candidate.gutter.a, b: candidate.gutter.b, reason: routed.reason });
      continue;
    }
    const pipeCheck = validatePipe(routed.pipe, job, job.max_pipe_length);
    const endOk = endPortInVesselZone(routed.pipe.ports.at(-1), job);
    if (!pipeCheck.ok || !endOk) {
      pipeFailures.push({
        a: candidate.gutter.a, b: candidate.gutter.b,
        reasons: pipeCheck.reasons, endOk,
      });
      continue;
    }
    const totalPackets = cornerQualified ? cornerPackets + candidate.capturedPackets : candidate.capturedPackets;
    const totalLiters = +(totalPackets * flow.litersPerPacket).toFixed(10);
    plumbed.push({
      ...candidate,
      pipe: routed.pipe,
      cornerQualified,
      totalPackets,
      totalLiters,
      meetsMinimum: totalLiters >= job.min_delivered_liters - 1e-9,
    });
  }

  // Offset windows of identical rain volume must all survive hardware
  // qualification before the minimum-volume cut: the minimum is applied last.
  const minimumOk = plumbed.filter(c => c.meetsMinimum);
  if (!minimumOk.length) {
    return {
      ok: false,
      reason: 'No window simultaneously satisfies gutter, pipe, vessel and minimum-volume limits.',
      corner: { hopper, pipe: cornerPipe, qualified: cornerQualified, cornerLiters },
      plumbed,
      pipeFailures,
      rejectedWindows: rejected,
    };
  }

  // Adopt the shortest qualified window meeting the minimum (the material
  // compromise). The reverse trade-off is the wettest qualified window.
  const adopted = minimumOk.reduce((best, c) => (c.length < best.length ? c : best), minimumOk[0]);
  const reverse = plumbed.reduce((best, c) => (c.totalPackets > best.totalPackets ? c : best), plumbed[0]);

  return {
    ok: true,
    corner: {
      hopper,
      pipe: cornerPipe,
      qualified: cornerQualified,
      cornerPackets,
      cornerLiters,
    },
    adopted,
    reverse: {
      ...reverse,
      readOnly: true,
      note: 'Read-only reverse trade-off: more real water needs more gutter material.',
    },
    plumbed,
    pipeFailures,
    rejectedWindows: rejected,
  };
}
