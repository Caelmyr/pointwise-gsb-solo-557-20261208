// Rain / material / vessel job validation and serialisation (canopy-rain-job/1).
export const JOB_FORMAT = 'canopy-rain-job/1';

const NUMBER_FIELDS = [
  'rain_mm', 'max_gutter_length', 'min_delivered_liters', 'max_pipe_length',
  'gutter_grade', 'pipe_grade', 'lip_height', 'outlet_floor', 'vessel_radius',
];

export function defaultJob() {
  return {
    format: JOB_FORMAT,
    rain_mm: 10,
    rain_grid: [120, 40],
    max_gutter_length: 1.3,
    min_delivered_liters: 18,
    max_pipe_length: 4,
    gutter_grade: 0.1,
    pipe_grade: 0.02,
    lip_height: 0.03,
    outlet_floor: 0.18,
    vessel: [3.1, 1.4, -0.5],
    vessel_radius: 0.12,
  };
}

export function validateJob(raw) {
  if (!raw || typeof raw !== 'object') throw new Error('A rain job object is required.');
  if (raw.format !== JOB_FORMAT) throw new Error(`Unsupported job format: ${raw.format}.`);
  for (const field of NUMBER_FIELDS) {
    if (!Number.isFinite(raw[field]) || raw[field] < 0) {
      throw new Error(`Job field ${field} must be a non-negative finite number.`);
    }
  }
  if (!Array.isArray(raw.rain_grid) || raw.rain_grid.length !== 2
    || !raw.rain_grid.every(n => Number.isInteger(n) && n > 0)) {
    throw new Error('rain_grid must be two positive integer counts.');
  }
  if (!Array.isArray(raw.vessel) || raw.vessel.length !== 3
    || !raw.vessel.every(n => Number.isFinite(n))) {
    throw new Error('vessel must be a finite [x, y, z] centre.');
  }
  if (raw.rain_mm <= 0) throw new Error('rain_mm must be positive for a finite rain contract.');
  if (raw.vessel_radius <= 0) throw new Error('vessel_radius must be positive.');
  if (raw.max_gutter_length <= 0) throw new Error('max_gutter_length must be positive.');
  if (raw.max_pipe_length <= 0) throw new Error('max_pipe_length must be positive.');
  return structuredClone(raw);
}

export function rainLiters(job) {
  const [nx, ny] = job.rain_grid;
  return (job.rain_mm * 3); // 3 m^2 canopy footprint -> litres (1 mm over 3 m^2)
}
