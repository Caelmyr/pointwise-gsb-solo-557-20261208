import { restore, pack } from './archive.mjs';
import { buildCanopy } from './rain-geometry.mjs';
import { simulateRain } from './rain-flow.mjs';
import { defaultJob, validateJob, JOB_FORMAT } from './rain-job.mjs';
import { planStation } from './rain-plan.mjs';
import { acceptStation } from './rain-acceptance.mjs';
import {
  flowDocument, hardwareDocument, projectDocument, PROJECT_FORMAT,
} from './rain-artifacts.mjs';
import { paintFlow, paintHardware, makeProjector } from './rain-view.mjs';

const $ = id => document.getElementById(id);
const FIELDS = [
  'rain_mm', 'max_gutter_length', 'min_delivered_liters', 'max_pipe_length',
  'gutter_grade', 'pipe_grade', 'lip_height', 'outlet_floor', 'vessel_radius',
];

let state = null;
let canopy = null;
let job = validateJob(defaultJob());
let flow = null;
let plan = null;
let acceptance = null;
let selected = [];
let showAll = false;

function download(name, href) {
  const a = document.createElement('a');
  a.download = name;
  a.href = href;
  a.click();
}
function saveJson(name, data) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
  download(name, url);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function jobFromForm() {
  const raw = {
    format: JOB_FORMAT,
    rain_grid: [$('grid_nx').valueAsNumber, $('grid_ny').valueAsNumber],
    vessel: [$('vessel_x').valueAsNumber, $('vessel_y').valueAsNumber, $('vessel_z').valueAsNumber],
  };
  for (const f of FIELDS) raw[f] = $(f).valueAsNumber;
  return validateJob(raw);
}
function formFromJob(value) {
  $('grid_nx').value = value.rain_grid[0];
  $('grid_ny').value = value.rain_grid[1];
  $('vessel_x').value = value.vessel[0];
  $('vessel_y').value = value.vessel[1];
  $('vessel_z').value = value.vessel[2];
  for (const f of FIELDS) $(f).value = value[f];
}

function renderCanvas() {
  const canvas = $('rain-canvas');
  const ctx = canvas.getContext('2d');
  if (!canopy) {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = '#7a8497';
    ctx.font = '16px system-ui';
    ctx.fillText('Open a fully riveted archive to replay the real canopy.', 24, 60);
    return;
  }
  paintFlow(ctx, canvas, canopy, flow ?? { packets: [] }, { all: showAll, packets: selected });
  if (plan?.ok) {
    paintHardware(ctx, canvas, {
      gutter: plan.adopted.gutter,
      gutterPipe: plan.adopted.pipe,
      cornerPipe: plan.corner.pipe,
    }, job);
  }
}

function summarizeFlow() {
  if (!flow) return '';
  const b = flow.buckets;
  const lines = [
    `${flow.totalPackets} packets · ${flow.rainLiters} L finite rain · conservation ${flow.conservation.accountedPackets}/${flow.totalPackets}`,
    `corner hopper ${b.corner00?.packets ?? 0} (${b.corner00?.liters ?? 0} L) · y=1 eave ${b.y1?.packets ?? 0} (${b.y1?.liters ?? 0} L) · x=3 edge ${b.x3?.packets ?? 0} (${b.x3?.liters ?? 0} L)`,
    `rejected ${flow.rejected.length} (no water created)`,
  ];
  return lines.join('<br>');
}

function renderTradeoff() {
  const host = $('tradeoff');
  host.replaceChildren();
  if (!plan) return;
  if (!plan.ok) {
    $('plan-status').textContent = plan.reason;
    return;
  }
  const card = (title, c, tag) => {
    const el = document.createElement('div');
    el.className = 'card' + (tag ? ' readonly' : '');
    el.innerHTML = `<h3>${title}</h3>
      <p>window [${c.gutter.a.toFixed(6)}, ${c.gutter.b.toFixed(6)}] m · length ${c.length.toFixed(6)} m</p>
      <p>bottom z ${c.gutter.za.toFixed(4)} → ${c.gutter.zb.toFixed(4)} · captured ${c.capturedPackets} packets (${c.gutterLiters} L)</p>
      <p>pipe ${c.pipe.totalLength.toFixed(6)} m · real delivered to vessel <strong>${c.totalLiters} L</strong></p>
      ${tag ? `<p class="tag">${tag}</p>` : ''}`;
    host.append(el);
  };
  card('Adopted material compromise', plan.adopted);
  card('Reverse trade-off (read-only)', plan.reverse, 'More real water needs more gutter material; not auto-installed.');
  $('plan-status').textContent = acceptance
    ? (acceptance.accepted
      ? `Independent station accepted: ${acceptance.recomputed.deliveredLiters} L recomputed.`
      : `Independent station rejected: ${acceptance.errors.map(e => e.code).join(', ')}`)
    : 'Station qualified; run the independent receiving station to accept it.';
  $('save-hardware').disabled = false;
  $('save-flow').disabled = false;
  $('save-project').disabled = false;
  $('station-png').disabled = false;
}

async function readJson(file) {
  return JSON.parse(await file.text());
}

$('open-archive').onchange = async event => {
  const file = event.target.files[0];
  if (!file) return;
  try {
    const doc = await readJson(file);
    state = restore(doc);
    canopy = buildCanopy(state);
    flow = null;
    plan = null;
    acceptance = null;
    selected = [];
    $('archive-status').textContent = `Archive replayed: ${canopy.braces.join('/').toUpperCase()} · stamp ${canopy.stamp}.`;
    $('rain-summary').textContent = '';
    $('tradeoff').replaceChildren();
    $('save-hardware').disabled = true;
    $('save-flow').disabled = true;
    $('save-project').disabled = true;
    $('station-png').disabled = true;
    renderCanvas();
  } catch (err) {
    $('archive-status').textContent = err.message;
  }
  event.target.value = '';
};

$('open-project').onchange = async event => {
  const file = event.target.files[0];
  if (!file) return;
  try {
    const doc = await readJson(file);
    if (doc.format !== PROJECT_FORMAT) throw new Error('Not a canopy-rain-project/1 document.');
    // Cold open: replay the source archive rather than trusting any cache.
    state = restore(doc.source);
    canopy = buildCanopy(state);
    job = validateJob(doc.job);
    formFromJob(job);
    flow = simulateRain(canopy, job);
    // Re-derive the station under the loaded conditions; do not assume the
    // stored construction still qualifies.
    plan = planStation(canopy, job, flow);
    acceptance = plan.ok
      ? acceptStation({
        archiveDocument: pack(state),
        jobDocument: job,
        hardware: {
          gutter: plan.adopted.gutter,
          gutterPipe: plan.adopted.pipe,
          cornerPipe: plan.corner.pipe,
        },
      })
      : null;
    selected = [];
    showAll = false;
    $('archive-status').textContent = `Project cold-opened and re-replayed: ${canopy.braces.join('/').toUpperCase()}.`;
    $('rain-summary').innerHTML = summarizeFlow();
    renderCanvas();
    renderTradeoff();
    $('job-status').textContent = plan.ok
      ? 'Stored conditions re-verified; change any field to continue.'
      : 'Stored conditions no longer qualify; adjust the job and re-run.';
  } catch (err) {
    $('archive-status').textContent = err.message;
  }
  event.target.value = '';
};

$('open-job').onchange = async event => {
  const file = event.target.files[0];
  if (!file) return;
  try {
    job = validateJob(await readJson(file));
    formFromJob(job);
    $('job-status').textContent = 'Rain job loaded.';
  } catch (err) {
    $('job-status').textContent = err.message;
  }
  event.target.value = '';
};
$('save-job').onclick = () => {
  try {
    saveJson('rain-job.json', jobFromForm());
  } catch (err) {
    $('job-status').textContent = err.message;
  }
};
$('reset-job').onclick = () => {
  job = validateJob(defaultJob());
  formFromJob(job);
  $('job-status').textContent = 'Job reset to the documented finite-rain contract.';
};

$('run').onclick = () => {
  if (!canopy) {
    $('job-status').textContent = 'Open a real rivet archive first.';
    return;
  }
  try {
    job = jobFromForm();
    flow = simulateRain(canopy, job);
    plan = planStation(canopy, job, flow);
    if (plan.ok) {
      const hardware = {
        gutter: plan.adopted.gutter,
        gutterPipe: plan.adopted.pipe,
        cornerPipe: plan.corner.pipe,
      };
      acceptance = acceptStation({
        archiveDocument: pack(state),
        jobDocument: job,
        hardware,
      });
    } else {
      acceptance = null;
    }
    $('rain-summary').innerHTML = summarizeFlow();
    renderCanvas();
    renderTradeoff();
    $('job-status').textContent = plan.ok
      ? `Qualified ${plan.plumbed.length} plumbed windows; one compromise adopted.`
      : 'No qualified station under the current limits; previous entities retained.';
  } catch (err) {
    $('job-status').textContent = err.message;
  }
};

function traceCells(cells) {
  if (!flow) {
    $('packet-detail').textContent = 'Run the rain replay first.';
    return;
  }
  selected = cells.map(([i, j]) => flow.packets[i * job.rain_grid[1] + j]).filter(Boolean);
  if (!selected.length) {
    $('packet-detail').textContent = 'Cell is outside the current rain grid.';
    return;
  }
  const p = selected[0];
  const path = p.path.map(q => `(${q.x.toFixed(4)}, ${q.y.toFixed(4)})`).join(' → ');
  $('packet-detail').innerHTML = `cell (${p.i}, ${p.j}) start (${p.x.toFixed(5)}, ${p.y.toFixed(5)})<br>
    status ${p.status}${p.kind ? ` · ${p.kind}` : ''}${p.reason ? ` · ${p.reason}` : ''} · ${p.liters} L<br>
    path: ${path}`;
  showAll = false;
  renderCanvas();
}
$('trace-cell').onclick = () => {
  const i = $('cell-i').valueAsNumber;
  const j = $('cell-j').valueAsNumber;
  traceCells([[i, j]]);
};
$('draw-selected').onclick = () => {
  showAll = false;
  renderCanvas();
};
$('draw-all').onclick = () => {
  showAll = true;
  selected = [];
  renderCanvas();
};

$('rain-canvas').onclick = event => {
  if (!flow) return;
  const rect = event.target.getBoundingClientRect();
  const px = (event.clientX - rect.left) * (event.target.width / rect.width);
  const py = (event.clientY - rect.top) * (event.target.height / rect.height);
  const { project, scale, margin } = makeProjector(event.target.width, event.target.height);
  // invert projection to metres
  const x = (px - margin) / scale;
  const y = (event.target.height - margin - py) / scale;
  let nearest = null;
  for (const p of flow.packets) {
    const d = Math.hypot(p.x - x, p.y - y);
    if (!nearest || d < nearest.d) nearest = { p, d };
  }
  if (nearest) {
    $('cell-i').value = nearest.p.i;
    $('cell-j').value = nearest.p.j;
    traceCells([[nearest.p.i, nearest.p.j]]);
  }
};

$('rain-png').onclick = () => {
  if (!flow) return;
  const c = document.createElement('canvas');
  c.width = $('rain-canvas').width;
  c.height = $('rain-canvas').height;
  paintFlow(c.getContext('2d'), c, canopy, flow, { all: true, packets: [] });
  download('rain-flow.png', c.toDataURL());
};
$('station-png').onclick = () => {
  if (!plan?.ok) return;
  const c = document.createElement('canvas');
  c.width = $('rain-canvas').width;
  c.height = $('rain-canvas').height;
  const ctx = c.getContext('2d');
  paintFlow(ctx, c, canopy, flow, { all: false, packets: [] });
  paintHardware(ctx, c, {
    gutter: plan.adopted.gutter,
    gutterPipe: plan.adopted.pipe,
    cornerPipe: plan.corner.pipe,
  }, job);
  download('rain-station.png', c.toDataURL());
};
$('save-hardware').onclick = () => {
  if (!plan?.ok) return;
  saveJson('rain-hardware.json', hardwareDocument(plan, canopy, job));
};
$('save-flow').onclick = () => {
  if (!flow) return;
  saveJson('rain-flow.json', flowDocument(flow, canopy, job));
};
$('save-project').onclick = () => {
  if (!flow || !plan) return;
  saveJson('rain-project.json', projectDocument({ state, job, flow, plan, acceptance }));
};

formFromJob(job);
renderCanvas();
