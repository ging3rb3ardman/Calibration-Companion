/**
 * @file steps.config.js
 * @brief The calibration steps, as data: inputs, methods, formulas, warnings.
 *
 * Every step the checklist shows is described here; the UI renders from #CALIBRATION_STEPS, so adding a
 * step is a data-only change. Pure data + `compute()`; no DOM. The procedures and formulas follow the
 * OrcaSlicer wiki's calibration pages (each step's `wiki` link) and the project's math reference, which
 * tags each formula as taken from the wiki or derived. Firmware command snippets follow the Klipper,
 * Marlin and RepRapFirmware documentation. Full list: @ref credits.
 *
 * Order: Setup (speeds & layer height) -> Temperature -> Max volumetric speed -> Pressure advance ->
 * Flow ratio -> Retraction, then the optional printer-level steps (Cornering, Input shaping, VFA, Adaptive
 * PA, Tolerance & shrinkage).
 *
 * @par Schema: inputs
 * - `min` / `max` = hard bounds (error); `softMin` / `softMax` = warning only.
 * - `shared: true` = the value carries over when switching to a method with the same shared input id.
 * - `default` = prefilled value; inputs with no default and `required: true` must be entered to complete
 *   a step.
 * - `suggest` = quick-fill values: an array, or `({ tags }) => array` (tags = the filament's tags).
 * - `expect: true` = a reading the user takes off the print (the field this step is waiting for). The open
 *   step keeps it outlined in the action colour, and the text cursor goes to it when the step opens.
 *
 * @par Schema: methods and steps
 * - `help` on a method overrides the step's help. `description` on a method = tooltip on its segmented button.
 * - `equation` on a method = the formula, as lines of text. It marks a calculated step: a calculator cell on
 *   the result readout shows it ("Calculation assisted step") on hover or click. `null` = record-only (the
 *   result is the value typed in, no cell); `false` = compact steps, which have no readout.
 * - `warnings`: `{ id, text, kind, methods?, when? }`. `text` is a string or
 *   `(inputs, result, state) => string`; `kind` is `'tip'` or `'warn'`; `methods` limits it to those
 *   method ids; `when(inputs, result, state)` decides whether it shows.
 * - `carryForward: true` = later steps show this step's result as a reminder.
 * - `wiki` = the step's OrcaSlicer wiki page (shown as a link chip).
 * - `parts` on a method = `(inputs) => [[key, full name, value]]`: the collapsed header shows these as
 *   labelled values.
 *
 * @par Schema: carry-over (engine.js linkFill() / seedSteps()), all silent
 * - `from: { step, input }` on an input = prefilled from that step's input in this filament while this
 *   step is unfinished and the user hasn't changed the field (VFA layer height <- Setup layer height).
 * - `remember: true` on an input = a new filament starts with the value the last filament used
 *   (test-dialog settings like PA tower start/step, not readings off a print).
 * - `rememberMethod: true` on a step = a new filament starts with the method the last filament used.
 * - `carry: 'all'` on a step = printer-level: a new filament copies it whole, finished, if the last one
 *   finished it.
 */

/** Typical nozzle starting temperatures by material, keyed by a filament tag (case-insensitive substring
 *  match, so "PLA+" matches PLA). These are general rules of thumb, NOT from the Orca wiki; the temperature
 *  tower is what decides. Order matters: "PETG" is checked before "PET"-like tags, "ASA" before "ABS". */
const TYPICAL_TEMPS = [
  ['PETG', [230, 235, 240, 245, 250]],
  ['PLA',  [200, 205, 210, 215, 220]],
  ['ASA',  [240, 245, 250, 255, 260]],
  ['ABS',  [240, 245, 250, 255, 260]],
  ['TPU',  [210, 215, 220, 225, 230]],
];
/** Tags first; with no material tag, the filament name is searched for the same keys as whole words. */
const typicalTemps = (tags, name) => {
  for (const [key, temps] of TYPICAL_TEMPS) if ((tags || []).some(t => t.toUpperCase().includes(key))) return temps;
  const n = String(name || '').toUpperCase();
  for (const [key, temps] of TYPICAL_TEMPS) if (new RegExp(`\\b${key}`).test(n)) return temps;
  return [];
};
/** Setup step: the process baseline before calibrating. Same five fields for both printer classes; values
 *  are filled from the material table (materials.config.js) and need the user's confirmation (`confirm`). */
const SETUP_INPUTS = () => [
  { id: 'lh', label: 'Layer height', unit: 'mm', min: 0.04, max: 1, softMin: 0.08, softMax: 0.32, required: true },
  { id: 'first', label: 'First layer speed', unit: 'mm/s', min: 1, max: 1000, required: true },
  { id: 'outer', label: 'Outer wall speed', unit: 'mm/s', min: 1, max: 1000, required: true },
  { id: 'inner', label: 'Inner wall speed', unit: 'mm/s', min: 1, max: 1000, required: true },
  { id: 'infill', label: 'Sparse infill speed', unit: 'mm/s', min: 1, max: 1000, required: true },
];
const SETUP_EXTRAS = v => [
  { label: 'Layer height', value: v.lh, unit: 'mm', decimals: 2 },
  { label: 'First layer speed', value: v.first, unit: 'mm/s', decimals: 0 },
  { label: 'Outer wall speed', value: v.outer, unit: 'mm/s', decimals: 0 },
  { label: 'Sparse infill speed', value: v.infill, unit: 'mm/s', decimals: 0 },
];
const SETUP_DISPLAY = v => `${num(v.lh, 2)} mm · first ${num(v.first, 0)} · outer ${num(v.outer, 0)} · inner ${num(v.inner, 0)} · infill ${num(v.infill, 0)} mm/s`;
/** Collapsed header: short labelled values [key, full name, value]; the summary keeps SETUP_DISPLAY. */
const SETUP_PARTS = v => [['LH', 'Layer height (mm)', num(v.lh, 2)], ['1st', 'First layer (mm/s)', num(v.first, 0)],
  ['Out', 'Outer wall (mm/s)', num(v.outer, 0)], ['In', 'Inner wall (mm/s)', num(v.inner, 0)], ['Fill', 'Sparse infill (mm/s)', num(v.infill, 0)]];
/** Material lookup (materials.config.js): a global in the page (inlined first), required under Node. */
const MATS = typeof setupSpeeds === 'function' ? { setupSpeeds, detectMaterial } : require('./materials.config.js');
const range = (from, to, step) => Array.from({ length: Math.round((to - from) / step) + 1 }, (_, i) => Math.round((from + i * step) * 1e6) / 1e6);
const WIKI = 'https://www.orcaslicer.com/wiki/calibration/';

// ---- helpers for the optional (printer-level) steps ----
/** Number text for snippets/display: rounded, trailing zeros trimmed (same rule as engine fmt). */
const num = (x, d) => String(Math.sign(x) * Math.round(Math.abs(x) * 10 ** d + 1e-7) / 10 ** d);
/** VFA: with "Auto-scale for nozzle" each speed block is 25 layers tall (wiki, see reference/orca-calibration-math.md §9). */
const VFA_BLOCK_LAYERS = 25;
const vfaSpeedAt = (v, h) => v.start + v.step * Math.floor(h / (VFA_BLOCK_LAYERS * v.lh) + 1e-9);
/** Adaptive PA rows: "PA, flow, acceleration" per line; commas, semicolons, tabs or spaces separate. */
function parsePaRows(text) {
  const rows = [], errors = [];
  String(text || '').split(/\r?\n/).forEach((line, n) => {
    if (!line.trim()) return;
    const parts = line.trim().split(/[\s,;]+/).filter(Boolean).map(Number);
    if (parts.length !== 3 || parts.some(x => !Number.isFinite(x))) errors.push(`Line ${n + 1}: needs 3 numbers (PA, flow, acceleration)`);
    else if (parts[0] < 0 || parts[0] > 2) errors.push(`Line ${n + 1}: PA must be 0 to 2`);
    else if (parts[1] <= 0 || parts[2] <= 0) errors.push(`Line ${n + 1}: flow and acceleration must be above 0`);
    else rows.push(parts);
  });
  return { rows, error: errors[0] || (rows.length ? null : 'Enter at least one row') };
}
/** Input shaping fields, shared across firmware methods (same ids + units carry over when switching). */
const SHAPING_FIELDS = {
  fx: { id: 'fx', label: 'Frequency X', unit: 'Hz', min: 1, max: 300, softMin: 15, softMax: 110, required: true, shared: true, expect: true },
  fy: { id: 'fy', label: 'Frequency Y', unit: 'Hz', min: 1, max: 300, softMin: 15, softMax: 110, required: true, shared: true, expect: true },
  dx: { id: 'dx', label: 'Damping X', min: 0, max: 1, softMax: 0.5, required: true, shared: true, expect: true },
  dy: { id: 'dy', label: 'Damping Y', min: 0, max: 1, softMax: 0.5, required: true, shared: true, expect: true },
};
const SHAPING_INPUTS = ids => ids.map(id => ({ ...SHAPING_FIELDS[id] }));
const SHAPING_EXTRAS = v => [
  { label: 'Frequency Y', value: v.fy, unit: 'Hz', decimals: 2 },
  { label: 'Damping X', value: v.dx, unit: '', decimals: 3 },
  { label: 'Damping Y', value: v.dy, unit: '', decimals: 3 },
];
const median = xs => { const a = [...xs].sort((x, y) => x - y), m = a.length >> 1; return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2; };
/** Orca guide: "If the flow ratio changed a lot in the Flow Ratio step, run a quick Pressure Advance test again."
 *  No source quantifies "a lot" or names a baseline. Our choices (researched 2026-11-05):
 *  - Baseline = the flow ratio loaded when PA was tuned, i.e. the ratio before flow calibration started.
 *    For Pass 2 that is Pass 1's starting ratio, not Pass 2's (which is already Pass 1's result).
 *  - Threshold 5%: the wiki calls the flow test "usually a small correction", and YOLO's range is ±0.05 (~5%). */
const FLOW_PA_RECHECK = 0.05;
const flowBaseline = (v, st) => (st && st.method === 'pass2' && st.methodInputs?.pass1?.old != null ? st.methodInputs.pass1.old : v.old);
const CALIBRATION_STEPS = [
  {
    id: 'setup', order: 1, title: 'Speeds & layer height', group: 'core',
    // confirm: never auto-checks when its inputs are complete; the user confirms (engine setInput/setMethod).
    // autofill: values per material key and method, filled while the step is untouched (app.js autoFill).
    // compact: just the fields and a one-line confirmation: no readout, extras or equation; the
    // material comes from the filament's tag (or name), never picked inside the step.
    confirm: true, compact: true, rememberMethod: true, // the printer class is the printer's
    autofill: (key, methodId) => MATS.setupSpeeds(key, methodId),
    help: 'Starting values for Process → Quality and Speed.',
    output: { label: 'Inner wall speed', unit: 'mm/s', decimals: 0 },
    methods: [{
      id: 'standard', label: 'Standard', default: true,
      description: 'Classic printers (bed-slingers, stock Marlin: Ender-3, Prusa MK3…): data-sheet speeds.',
      inputs: SETUP_INPUTS(),
      equation: false, // ratios: see materials.config.js
      compute: v => v.inner,
      extras: SETUP_EXTRAS,
      display: SETUP_DISPLAY, parts: SETUP_PARTS,
    }, {
      id: 'fast', label: 'High-speed',
      description: 'High-speed printers (Bambu, Klipper CoreXY…): the makers\' upper limits. Orca caps them at the max volumetric speed (step 3).',
      inputs: SETUP_INPUTS(),
      equation: false,
      compute: v => v.inner,
      extras: SETUP_EXTRAS,
      display: SETUP_DISPLAY, parts: SETUP_PARTS,
    }],
    warnings: [
      // Only shown when something looks off: a first step should stay quiet.
      { id: 'setup-order', kind: 'warn', when: v => v.outer != null && v.inner != null && v.outer > v.inner,
        text: 'Outer wall is faster than inner wall. Outer walls are usually the slowest, for a clean surface.' },
    ],
  },
  {
    id: 'temp', order: 2, title: 'Temperature tower', group: 'core',
    help: 'Print the tower and enter the best block\'s temperature.',
    wiki: WIKI + 'temp_calib.html',
    output: { label: 'Nozzle temperature', unit: '°C', decimals: 0 },
    methods: [{
      id: 'default', label: null,
      inputs: [{ id: 'temp', label: 'Chosen temperature', unit: '°C', min: 150, max: 450, required: true, expect: true,
        suggest: ({ tags, name }) => typicalTemps(tags, name) }],
      equation: null, // record-only: the result is the chosen temperature
      compute: v => v.temp,
    }],
    warnings: [],
  },
  {
    id: 'mvs', order: 3, title: 'Max volumetric speed', group: 'core', carryForward: true,
    help: 'Enter the height where defects begin (slicer preview).',
    wiki: WIKI + 'volumetric_speed_calib.html',
    output: { label: 'Max volumetric speed', unit: 'mm³/s', decimals: 2 },
    methods: [{
      id: 'default', label: null,
      inputs: [
        { id: 'start',  label: 'Start',  unit: 'mm³/s', default: 5,   min: 0, max: 100, required: true, remember: true },
        { id: 'step',   label: 'Step',   unit: 'mm³/s per mm', default: 0.5, min: 0.001, max: 10, required: true, remember: true },
        { id: 'height', label: 'Height where defects begin', unit: 'mm', min: 0, max: 500, required: true, expect: true },
        { id: 'margin', label: 'Safety margin', unit: '%', default: 15, min: 0, max: 50, softMin: 10, softMax: 20, required: true, remember: true },
      ],
      equation: ['MVS = start + height × step', 'result = MVS × (1 − margin / 100)'],
      compute: v => (v.start + v.height * v.step) * (1 - v.margin / 100),
    }],
    warnings: [
      // Edge case: start 0 + height 0 is a valid entry but not a usable speed limit.
      { id: 'mvs-zero', kind: 'warn', when: (v, r) => r === 0,
        text: 'A result of 0 mm³/s isn\'t a usable speed limit. Check the start value and the height you read.' },
    ],
  },
  {
    id: 'pa', order: 4, title: 'Pressure advance', group: 'core', rememberMethod: true,
    help: 'Enter start and step from the calibration dialog, then the best height.',
    wiki: WIKI + 'pressure_advance_calib.html',
    output: { label: 'Pressure advance', unit: '', decimals: 4 },
    methods: [{
      id: 'tower', label: 'Tower',
      description: 'Calculated from the tower\'s start, step and the height that looks best.',
      inputs: [
        { id: 'start',  label: 'Start', min: 0, max: 2, required: true, remember: true },
        { id: 'step',   label: 'Step',  min: 0, max: 0.1, required: true, remember: true },
        { id: 'height', label: 'Best height', unit: 'mm', min: 0, max: 500, required: true, expect: true },
      ],
      equation: ['PA = start + step × height'],
      compute: v => v.start + v.step * v.height,
    }, {
      id: 'direct', label: 'Line / pattern',
      description: 'Read the PA value printed next to the best line or pattern.',
      help: 'Enter the PA value printed next to the best line or pattern.',
      inputs: [{ id: 'pa', label: 'Chosen PA value', min: 0, max: 2, required: true, expect: true }],
      equation: null,
      compute: v => v.pa,
    }],
    warnings: [
      { id: 'pa-bambu', kind: 'warn', text: 'Bambu: untick "Flow calibration" when sending the print.' },
      { id: 'pa-marlin', kind: 'tip', text: 'Marlin: needs Linear Advance (M900) enabled in firmware.' },
    ],
  },
  {
    id: 'flow', order: 5, title: 'Flow ratio', group: 'core', rememberMethod: true,
    help: 'Add the best tile\'s modifier to your current ratio.',
    wiki: WIKI + 'flow_ratio_calib.html',
    output: { label: 'Flow ratio', unit: '', decimals: 4 },
    methods: [{
      id: 'yolo', label: 'YOLO (recommended)', default: true,
      description: 'One print. Add the best tile\'s modifier to your current ratio.',
      inputs: [
        { id: 'old', label: 'Current flow ratio', min: 0.5, max: 1.5, required: true, shared: true },
        { id: 'mod', label: 'Chosen modifier', min: -0.2, max: 0.2, softMin: -0.05, softMax: 0.05, required: true, expect: true,
          suggest: range(-0.05, 0.05, 0.01) }, // the YOLO (Recommended) tiles, per the wiki
      ],
      equation: ['new = old + modifier'],
      compute: v => v.old + v.mod,
    }, {
      id: 'pass1', label: 'Pass 1',
      description: 'Legacy two-print method, first pass. Modifier is a percentage.',
      help: 'Enter the best tile\'s modifier (%). Save the result as your flow ratio before Pass 2.',
      inputs: [
        { id: 'old', label: 'Current flow ratio', min: 0.5, max: 1.5, required: true, shared: true },
        { id: 'mod', label: 'Chosen modifier', unit: '%', min: -50, max: 50, required: true, expect: true },
      ],
      equation: ['new = old × (100 + modifier) / 100'],
      compute: v => v.old * (100 + v.mod) / 100,
    }, {
      id: 'pass2', label: 'Pass 2',
      description: 'Legacy second pass. Fine-tunes the Pass 1 result (−9 to 0%).',
      help: 'Print with the Pass 1 result saved as your flow ratio (filled in below).',
      inputs: [
        { id: 'old', label: 'Current flow ratio (Pass 1 result)', min: 0.5, max: 1.5, required: true, shared: true, prefillFrom: { method: 'pass1' } },
        { id: 'mod', label: 'Chosen modifier', unit: '%', min: -9, max: 0, required: true, expect: true, suggest: range(-9, 0, 1) },
      ],
      equation: ['new = old × (100 + modifier) / 100'],
      compute: v => v.old * (100 + v.mod) / 100,
    }],
    warnings: [
      { id: 'flow-bambu', kind: 'warn', text: 'Bambu: untick "Flow calibration" when sending the print.' },
      { id: 'flow-pa', kind: 'warn',
        when: (v, r, st) => { const b = flowBaseline(v, st); return r != null && b > 0 && Math.abs(r - b) / b >= FLOW_PA_RECHECK - 1e-9; }, // epsilon: a -5% modifier computes to 4.999…%
        text: (v, r, st) => { const b = flowBaseline(v, st);
          return `Flow ratio moved ${(Math.abs(r - b) / b * 100).toFixed(1)}% from ${b} (when PA was tuned). Re-run a quick PA test.`; } },
    ],
  },
  {
    id: 'retraction', order: 6, title: 'Retraction', group: 'core',
    help: 'Enter the length from the Calib_Retraction_tower G-code comment.',
    wiki: WIKI + 'retraction_calib.html',
    output: { label: 'Retraction length', unit: 'mm', decimals: 2 },
    methods: [{
      id: 'default', label: null,
      inputs: [{ id: 'len', label: 'Chosen length', unit: 'mm', min: 0, max: 15, required: true, expect: true }],
      equation: null,
      compute: v => v.len,
    }],
    warnings: [],
  },

  // ---------- optional, printer-level steps (group 'optional') ----------
  // Open from the start, never gate the core steps, don't count toward progress. Several produce
  // more than one value (`extras`) or text to paste (`snippet`); see engine.js "outputs".
  {
    id: 'cornering', order: 7, title: 'Cornering', group: 'optional', carry: 'all', rememberMethod: true,
    help: 'Find the height where corners lose sharpness and read its value in the slicer preview.',
    wiki: WIKI + 'cornering_calib.html',
    output: { label: 'Square corner velocity', unit: 'mm/s', decimals: 2 },
    methods: [{
      id: 'klipper', label: 'Klipper', default: true,
      description: 'square_corner_velocity, in mm/s.',
      output: { label: 'Square corner velocity', unit: 'mm/s', decimals: 2 },
      inputs: [{ id: 'v', label: 'Value at chosen height', unit: 'mm/s', min: 0, max: 100, required: true, expect: true }],
      equation: null,
      compute: v => v.v,
      snippet: (v, r) => ({ label: 'Klipper command', text: `SET_VELOCITY_LIMIT SQUARE_CORNER_VELOCITY=${num(r, 2)}` }),
    }, {
      id: 'marlin-jd', label: 'Marlin JD',
      description: 'Junction deviation, in mm (Marlin 2 when Maximum Junction Deviation > 0).',
      output: { label: 'Junction deviation', unit: 'mm', decimals: 3 },
      inputs: [{ id: 'v', label: 'Value at chosen height', unit: 'mm', min: 0.01, max: 0.3, required: true, expect: true }],
      equation: null,
      compute: v => v.v,
      snippet: (v, r) => ({ label: 'Marlin commands', text: `M205 J${num(r, 3)}\nM500` }),
    }, {
      id: 'marlin-jerk', label: 'Marlin jerk',
      description: 'Classic jerk, in mm/s (Marlin legacy, or Marlin 2 with junction deviation off).',
      output: { label: 'Jerk (X/Y)', unit: 'mm/s', decimals: 2 },
      inputs: [{ id: 'v', label: 'Value at chosen height', unit: 'mm/s', min: 0, max: 100, softMax: 30, required: true, expect: true }],
      equation: null,
      compute: v => v.v,
      snippet: (v, r) => ({ label: 'Marlin commands', text: `M205 X${num(r, 2)} Y${num(r, 2)}\nM500` }),
    }, {
      id: 'reprap', label: 'RepRap',
      description: 'M566 takes mm/min: the value read in mm/s is multiplied by 60.',
      output: { label: 'Jerk (M566)', unit: 'mm/min', decimals: 0 },
      inputs: [{ id: 'v', label: 'Value at chosen height', unit: 'mm/s', min: 0, max: 100, required: true, expect: true }],
      equation: ['mm/min = mm/s × 60'],
      compute: v => v.v * 60,
      snippet: (v, r) => ({ label: 'RepRap command', text: `M566 X${num(r, 0)} Y${num(r, 0)}` }),
    }],
    warnings: [
      { id: 'corner-limit', kind: 'tip', text: 'A result at the very top may just be your firmware\'s limit.' },
      { id: 'corner-save', kind: 'tip', text: 'Also set it in Printer settings → Motion ability → Jerk limitation.' },
    ],
  },
  {
    id: 'shaping', order: 8, title: 'Input shaping', group: 'optional', carry: 'all', rememberMethod: true,
    help: 'Frequency test: read X and Y at the best heights. Then the damping test at those frequencies.',
    wiki: WIKI + 'input_shaping_calib.html',
    output: { label: 'Frequency X', unit: 'Hz', decimals: 2 },
    methods: [{
      id: 'klipper', label: 'Klipper', default: true,
      description: 'SET_INPUT_SHAPER with per-axis frequency and damping.',
      inputs: SHAPING_INPUTS(['fx', 'fy', 'dx', 'dy']),
      equation: null,
      compute: v => v.fx,
      extras: SHAPING_EXTRAS,
      display: v => `X ${num(v.fx, 2)} Hz, ${num(v.dx, 3)} · Y ${num(v.fy, 2)} Hz, ${num(v.dy, 3)}`,
      snippet: v => ({ label: 'Klipper command', text: `SET_INPUT_SHAPER SHAPER_TYPE=MZV SHAPER_FREQ_X=${num(v.fx, 2)} DAMPING_RATIO_X=${num(v.dx, 3)} SHAPER_FREQ_Y=${num(v.fy, 2)} DAMPING_RATIO_Y=${num(v.dy, 3)}` }),
    }, {
      id: 'marlin', label: 'Marlin',
      description: 'M593 per axis, then M500 to save.',
      inputs: SHAPING_INPUTS(['fx', 'fy', 'dx', 'dy']),
      equation: null,
      compute: v => v.fx,
      extras: SHAPING_EXTRAS,
      display: v => `X ${num(v.fx, 2)} Hz, ${num(v.dx, 3)} · Y ${num(v.fy, 2)} Hz, ${num(v.dy, 3)}`,
      snippet: v => ({ label: 'Marlin commands', text: `M593 X F${num(v.fx, 2)} D${num(v.dx, 3)}\nM593 Y F${num(v.fy, 2)} D${num(v.dy, 3)}\nM500` }),
    }, {
      id: 'rrf34', label: 'RRF 3.4+',
      description: 'One shaper for both axes: uses your X frequency and damping.',
      inputs: SHAPING_INPUTS(['fx', 'dx']),
      equation: null,
      compute: v => v.fx,
      extras: v => [{ label: 'Damping', value: v.dx, unit: '', decimals: 3 }],
      display: v => `${num(v.fx, 2)} Hz, damping ${num(v.dx, 3)}`,
      snippet: v => ({ label: 'RepRap command', text: `M593 P"ZVD" F${num(v.fx, 2)} S${num(v.dx, 3)}` }),
    }, {
      id: 'rrf32', label: 'RRF ≤3.2',
      description: 'Frequency only (older RepRapFirmware).',
      inputs: SHAPING_INPUTS(['fx']),
      equation: null,
      compute: v => v.fx,
      snippet: v => ({ label: 'RepRap command', text: `M593 F${num(v.fx, 2)}` }),
    }],
    warnings: [
      { id: 'shaper-type', kind: 'tip', methods: ['klipper'], text: 'Change SHAPER_TYPE=MZV to the shaper you tested.' },
      { id: 'shaper-auto', kind: 'tip', text: 'Have an accelerometer? Its built-in calibration is better.' },
    ],
  },
  {
    id: 'vfa', order: 9, title: 'VFA (speed test)', group: 'optional', carry: 'all',
    help: 'Measure the heights where vertical artifacts start and stop.',
    wiki: WIKI + 'vfa_calib.html',
    output: { label: 'Avoid speeds from', unit: 'mm/s', decimals: 0 },
    methods: [{
      id: 'default', label: null,
      inputs: [
        { id: 'start', label: 'Start speed', unit: 'mm/s', default: 20, min: 1, max: 1000, required: true, remember: true },
        { id: 'step', label: 'Step', unit: 'mm/s', default: 10, min: 1, max: 200, required: true, remember: true },
        { id: 'lh', label: 'Layer height', unit: 'mm', default: 0.2, min: 0.04, max: 1, required: true, from: { step: 'setup', input: 'lh' } },
        { id: 'h1', label: 'Artifacts start at', unit: 'mm', min: 0, max: 500, required: true, expect: true },
        { id: 'h2', label: 'Artifacts stop at', unit: 'mm', min: 0, max: 500, required: true, expect: true },
      ],
      equation: [`block height = ${VFA_BLOCK_LAYERS} × layer height`, 'speed = start + step × floor(height ÷ block height)'],
      compute: v => vfaSpeedAt(v, Math.min(v.h1, v.h2)),
      extras: v => [{ label: 'Avoid speeds up to', value: vfaSpeedAt(v, Math.max(v.h1, v.h2)), unit: 'mm/s', decimals: 0 }],
      display: v => `${num(vfaSpeedAt(v, Math.min(v.h1, v.h2)), 0)}–${num(vfaSpeedAt(v, Math.max(v.h1, v.h2)), 0)} mm/s`,
    }],
    warnings: [
      { id: 'vfa-autoscale', kind: 'tip', text: `Assumes "Auto-scale for nozzle" (${VFA_BLOCK_LAYERS} layers per speed block).` },
      { id: 'vfa-save', kind: 'tip', text: 'Enter the range in Printer settings → Motion ability → Resonance avoidance.' },
    ],
  },
  {
    id: 'apa', order: 10, title: 'Adaptive pressure advance', group: 'optional',
    help: 'One row per PA pattern test: best PA, flow, acceleration (printed on the sample).',
    wiki: WIKI + 'adaptive_pressure_advance_calib.html',
    output: { label: 'Fallback pressure advance', unit: '', decimals: 4 },
    methods: [{
      id: 'default', label: null,
      inputs: [{ id: 'rows', type: 'text', label: 'Measurements (PA, flow, acceleration per line)', placeholder: '0.036, 3.84, 1000', required: true, expect: true,
        validate: t => parsePaRows(t).error }],
      equation: ['model = one "PA, flow, acceleration" row per test', 'fallback PA = median of the PA values'],
      compute: v => median(parsePaRows(v.rows).rows.map(r => r[0])),
      display: (v, r) => `${num(r, 4)} (median of ${parsePaRows(v.rows).rows.length} tests)`,
      snippet: v => ({ label: 'Adaptive PA measurements (paste into Orca)', text: parsePaRows(v.rows).rows.map(r => `${r[0]}, ${r[1]}, ${r[2]}`).join('\n') }),
    }],
    warnings: [
      { id: 'apa-few', kind: 'warn', when: v => { const n = parsePaRows(v.rows).rows.length; return n > 0 && n < 3; },
        text: 'Aim for at least 3 points per variable (wiki).' },
      { id: 'apa-fields', kind: 'tip', text: 'Paste into Filament → Adaptive pressure advance; the fallback goes in Pressure advance.' },
    ],
  },
  {
    id: 'tolerance', order: 11, title: 'Tolerance & shrinkage', group: 'optional',
    help: 'Measure a cooled part of known size with calipers. Z is optional.',
    wiki: WIKI + 'tolerance_calib.html',
    output: { label: 'Shrinkage (XY)', unit: '%', decimals: 2 },
    methods: [{
      id: 'default', label: null,
      inputs: [
        { id: 'nomXY', label: 'Nominal size (XY)', unit: 'mm', default: 100, min: 0.1, max: 1000, required: true, remember: true },
        { id: 'measXY', label: 'Measured size (XY)', unit: 'mm', min: 0.1, max: 1000, required: true, expect: true },
        { id: 'nomZ', label: 'Nominal size (Z)', unit: 'mm', min: 0.1, max: 1000, required: false, remember: true },
        { id: 'measZ', label: 'Measured size (Z)', unit: 'mm', min: 0.1, max: 1000, required: false, expect: true },
      ],
      equation: ['shrinkage % = measured ÷ nominal × 100'],
      compute: v => (v.measXY / v.nomXY) * 100,
      extras: v => (v.nomZ > 0 && v.measZ > 0 ? [{ label: 'Shrinkage (Z)', value: Math.round((v.measZ / v.nomZ) * 100 * 1e6) / 1e6, unit: '%', decimals: 2 }] : []),
      display: (v, r) => `XY ${num(r, 2)}%` + (v.nomZ > 0 && v.measZ > 0 ? ` · Z ${num((v.measZ / v.nomZ) * 100, 2)}%` : ''),
    }],
    warnings: [
      { id: 'tol-save', kind: 'tip', text: 'Enter in Filament → Shrinkage (XY / Z).' },
      { id: 'tol-holes', kind: 'tip', text: 'Hole fit: use the Orca Tolerance Test and X-Y hole compensation.' },
    ],
  },
];

if (typeof module !== 'undefined') module.exports = { CALIBRATION_STEPS, FLOW_PA_RECHECK, typicalTemps, parsePaRows, vfaSpeedAt };
