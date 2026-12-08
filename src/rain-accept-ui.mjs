import { buildCanopy } from './rain-geometry.mjs';
import { restore } from './archive.mjs';
import { validateJob } from './rain-job.mjs';
import { simulateRain } from './rain-flow.mjs';
import { acceptStation } from './rain-acceptance.mjs';
import { HARDWARE_FORMAT, flowDocument, hardwareDocument } from './rain-artifacts.mjs';
import { paintFlow, paintHardware } from './rain-view.mjs';

const $ = id => document.getElementById(id);
let archiveDoc = null;
let jobDoc = null;
let hardwareDoc = null;
let lastAccepted = null; // previous qualified entity retained across rejections

async function readJson(file) {
  return JSON.parse(await file.text());
}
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

$('open-archive').onchange = async e => {
  try {
    archiveDoc = await readJson(e.target.files[0]);
    $('status').textContent = 'Rivet archive loaded.';
  } catch (err) {
    $('status').textContent = err.message;
  }
  e.target.value = '';
};
$('open-job').onchange = async e => {
  try {
    jobDoc = validateJob(await readJson(e.target.files[0]));
    $('status').textContent = 'Current job loaded.';
  } catch (err) {
    $('status').textContent = err.message;
  }
  e.target.value = '';
};
$('open-hardware').onchange = async e => {
  try {
    hardwareDoc = await readJson(e.target.files[0]);
    if (hardwareDoc.format !== HARDWARE_FORMAT) throw new Error('Not a canopy-rain-hardware/1 document.');
    $('status').textContent = 'Hardware document loaded (not yet trusted).';
  } catch (err) {
    $('status').textContent = err.message;
  }
  e.target.value = '';
};

$('recheck').onclick = () => {
  const findings = $('findings');
  findings.replaceChildren();
  if (!archiveDoc || !jobDoc || !hardwareDoc) {
    $('status').textContent = 'Provide all three read-only inputs first.';
    return;
  }
  let state;
  try {
    state = restore(archiveDoc);
  } catch (err) {
    $('status').textContent = `Archive rejected: ${err.message}`;
    return;
  }
  const canopy = buildCanopy(state);
  const flow = simulateRain(canopy, jobDoc);
  const hardware = {
    gutter: hardwareDoc.adopted?.gutter,
    gutterPipe: hardwareDoc.adopted?.pipe,
    cornerPipe: hardwareDoc.corner?.pipe,
  };
  const result = acceptStation({
    archiveDocument: archiveDoc,
    jobDocument: jobDoc,
    hardware,
  });

  const heading = document.createElement('h3');
  heading.textContent = result.accepted ? 'ACCEPTED — independently re-verified' : 'REJECTED — previous qualified entity retained';
  heading.className = result.accepted ? 'pass' : 'fail';
  findings.append(heading);

  const list = document.createElement('ul');
  const add = text => {
    const li = document.createElement('li');
    li.textContent = text;
    list.append(li);
  };
  add(`Canopy stamp ${result.canopyStamp}`);
  add(`Conservation ${flow.conservation.accountedPackets}/${flow.totalPackets} packets, ${flow.conservation.accountedLiters} L`);
  for (const [kind, bucket] of Object.entries(flow.buckets)) {
    add(`${kind}: ${bucket.packets} packets, ${bucket.liters} L`);
  }
  if (result.accepted) {
    const r = result.recomputed;
    add(`Real corner delivery ${r.cornerPackets} packets / ${r.cornerLiters} L`);
    add(`Real gutter capture ${r.gutterPackets} packets / ${r.gutterLiters} L`);
    add(`Real total to vessel ${r.deliveredPackets} packets / ${r.deliveredLiters} L (minimum met: ${r.meetsMinimum})`);
    lastAccepted = { canopy, flow, hardware, job: jobDoc, result, hardwareDoc };
    $('save-accepted').disabled = false;
    $('save-accepted-flow').disabled = false;
    $('accept-png').disabled = false;
  } else {
    for (const err of result.errors) add(`REJECT: ${err.code}${err.detail ? ' · ' + JSON.stringify(err.detail) : ''}`);
    $('save-accepted').disabled = !lastAccepted;
    $('save-accepted-flow').disabled = !lastAccepted;
    $('accept-png').disabled = !lastAccepted;
  }
  findings.append(list);
  $('status').textContent = result.accepted
    ? 'All rain, gutter, pipe, clearance and vessel checks passed from source.'
    : 'Incoming hardware failed independent re-verification and was not adopted.';

  // draw the re-verified (or, on failure, the retained previous) entity
  const view = result.accepted ? { canopy, flow, hardware, job: jobDoc } : lastAccepted;
  if (view) {
    const canvas = $('accept-canvas');
    const ctx = canvas.getContext('2d');
    paintFlow(ctx, canvas, view.canopy, view.flow, { all: true, packets: [] });
    paintHardware(ctx, canvas, view.hardware, view.job);
  }
};

$('accept-png').onclick = () => {
  if (!lastAccepted) return;
  const c = document.createElement('canvas');
  c.width = $('accept-canvas').width;
  c.height = $('accept-canvas').height;
  const ctx = c.getContext('2d');
  paintFlow(ctx, c, lastAccepted.canopy, lastAccepted.flow, { all: true, packets: [] });
  paintHardware(ctx, c, lastAccepted.hardware, lastAccepted.job);
  download('accepted-station.png', c.toDataURL());
};
$('save-accepted').onclick = () => {
  if (!lastAccepted) return;
  saveJson('accepted-hardware.json', lastAccepted.hardwareDoc);
};
$('save-accepted-flow').onclick = () => {
  if (!lastAccepted) return;
  saveJson('accepted-flow.json', flowDocument(lastAccepted.flow, lastAccepted.canopy, lastAccepted.job));
};
