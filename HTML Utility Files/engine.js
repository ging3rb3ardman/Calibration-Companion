/**
 * @file engine.js
 * @brief State and maths: the calibration logic, kept pure (no DOM, no timers, no clock).
 *
 * The caller passes `now` (ms) and calls tick(), which is what lets test.js run every rule under Node
 * (and the browser test runner) unchanged. Everything here is a plain function over plain objects.
 *
 * Per-step state is `{ method, inputs, status, result, log, … }` (see blank()). Its status is a small
 * state machine:
 * - `locked` -> `active`: reveal(), once the previous core step is done, changed or skipped.
 * - `active` -> `done`: setInput(), when every required input is valid (or the checkbox; never for
 *   `confirm` steps, which wait for the user's OK).
 * - `done` -> `changed`: an edit after completion. It returns to `done` #CHANGED_MS later (tick()), and
 *   edits in that window restart the timer. Every such edit is logged.
 * - `active` -> `skipped`: skip(); reopen() brings it back.
 *
 * A box ticked by hand stays ticked even if its inputs are later cleared (`manual`).
 *
 * @par Parameter names used throughout
 * - `cfg`: one step's config, an entry of #CALIBRATION_STEPS; `cfgs`: the whole array.
 * - `st`: one step's state (blank()); `steps`: every step's state, keyed by step id.
 * - `now`: the current time in ms (`Date.now()`), passed in so the engine never reads the clock.
 *
 * @par Map of this file
 * - **state basics**: initStep(), blank(), initAll(), evaluate() (validate + compute), reveal()
 * - **transitions**: setInput(), tick(), toggleCheck(), skip(), reopen(), setMethod() (inputs remembered
 *   per method)
 * - **autofill**: fill a step from a lookup (the material table) without overwriting the user
 * - **carry-over**: linkFill() (between steps of a filament), seedSteps() (from the last filament)
 * - **warnings, outputs**: activeWarnings(), outputOf(), extrasOf(), snippetOf(), displayOf(), copy tracking
 * - **persistence**: restoreAll() (upgrade and sanitize any older save), resetStep(), change-log text, progress(),
 *   the plain-text summaryText()
 * - **untrusted step state**: cleanStep() rebuilds a saved step from the config (known fields, right types,
 *   capped sizes) for restoreAll(), so imports and Save-to-file copies can't inject keys or break the page
 * - **export / import**: one filament as JSON, validated and sanitized (parseImport())
 * - **embedded library**: the filaments saved inside the HTML file, and mergeLibraries() with the browser's
 */
const CHANGED_MS = 5000; /**< how long a finished step shows "Changed" after an edit */

/** Results are kept to 6 decimals internally; fmt() gives the displayed / copied text (trailing zeros trimmed).
 *  @param x number to round  @param d decimals (default 6)  @return the rounded number */
const round = (x, d = 6) => Math.round(x * 10 ** d) / 10 ** d;
/** Display / copy text of a number: `d` decimals, trailing zeros trimmed ("0.0160" -> "0.016").
 *  Rounds half away from zero; the tiny nudge fixes binary drift (12.325 * 100 = 1232.4999…), which toFixed
 *  rounds down.
 *  @param x number, or null  @param d decimals  @return the text; '' for null */
const fmt = (x, d) => (x == null ? '' : String(Math.sign(x) * Math.round(Math.abs(x) * 10 ** d + 1e-7) / 10 ** d));
/** The config of the step's current method (`cfg.methods` entry for `st.method`). */
const methodOf = (cfg, st) => cfg.methods.find(m => m.id === st.method);

/** Fresh state for one step, on its default method. @param cfg step config  @return step state */
function initStep(cfg) {
  const m = cfg.methods.find(m => m.default) || cfg.methods[0];
  return blank(cfg, m.id);
}
/** The shape of a step's state: empty inputs (or their defaults) on the given method, locked, no history.
 *  @param cfg step config  @param methodId one of `cfg.methods[].id`  @return step state */
function blank(cfg, methodId) {
  const m = cfg.methods.find(x => x.id === methodId);
  const inputs = {};
  m.inputs.forEach(i => { inputs[i.id] = i.default ?? null; });
  return { method: methodId, inputs, status: 'locked', revealed: false, manual: false,
    result: null, changedFrom: null, changedUntil: null,
    editCount: 0, log: [], copied: null,
    methodInputs: {},  // last inputs per method, restored when switching back
    methodResults: {}, // last result per method, feeds `prefillFrom` (Pass 1 -> Pass 2)
    filled: {},        // autofill: per method, { key, values } last filled from a lookup (Setup step)
    linked: {},        // carry-over: per method, { inputId: value } last filled from another step (`from`)
  };
}
/** Fresh state for a new filament: the first core step is open, the optional ones too, the rest locked.
 *  @param cfgs every step config  @return steps, keyed by step id */
function initAll(cfgs) {
  const steps = {};
  cfgs.forEach(c => { steps[c.id] = initStep(c); });
  const first = cfgs.filter(c => c.group === 'core').sort((a, b) => a.order - b.order)[0];
  steps[first.id].revealed = true; steps[first.id].status = 'active';
  // Optional (printer-level) steps never gate anything: open from the start.
  cfgs.filter(c => c.group === 'optional').forEach(c => { steps[c.id].revealed = true; steps[c.id].status = 'active'; });
  return steps;
}

/** Validate + compute. complete = every required input is a number within hard bounds.
 *  Text inputs (type: 'text', e.g. Adaptive PA rows) are strings checked by the input's validate().
 *  Pure: `st` is not changed.
 *  @param cfg step config  @param st step state
 *  @return `{ complete, errors, warnings, result }`: errors and warnings are keyed by input id; result is
 *          null until complete */
function evaluate(cfg, st) {
  const m = methodOf(cfg, st), errors = {}, warnings = {};
  let complete = true;
  for (const i of m.inputs) {
    const v = st.inputs[i.id];
    if (i.type === 'text') {
      if (v == null || !String(v).trim()) { if (i.required) complete = false; continue; }
      const err = i.validate ? i.validate(String(v)) : null;
      if (err) { errors[i.id] = err; complete = false; }
      continue;
    }
    if (v == null || v === '' || Number.isNaN(v)) { if (i.required) complete = false; continue; }
    if (i.min != null && v < i.min) { errors[i.id] = `min ${i.min}`; complete = false; }
    else if (i.max != null && v > i.max) { errors[i.id] = `max ${i.max}`; complete = false; }
    else if ((i.softMin != null && v < i.softMin) || (i.softMax != null && v > i.softMax)) warnings[i.id] = 'outside recommended range';
  }
  const result = complete ? round(m.compute(st.inputs)) : null;
  return { complete, errors, warnings, result };
}

/** Done, changed or skipped: the step no longer holds up the next one. @param s step state */
const handled = s => ['done', 'changed', 'skipped'].includes(s.status);

/** Reveal the next core step once every earlier one is handled. Revealed steps never re-hide.
 *  @param cfgs every step config  @param steps every step's state (changed in place) */
function reveal(cfgs, steps) {
  const core = cfgs.filter(c => c.group === 'core').sort((a, b) => a.order - b.order);
  for (const c of core) {
    const s = steps[c.id];
    if (!s.revealed) { s.revealed = true; if (s.status === 'locked') s.status = 'active'; }
    if (!handled(s)) break;
  }
}

/** The one way a value changes. Recomputes the result, auto-checks an active step when it becomes complete,
 *  and on a finished step logs the edit (from -> to, result from -> to) and starts the Changed window. A
 *  finished step whose inputs become incomplete goes back to In progress, unless it was ticked by hand.
 *  @param cfg step config  @param st step state (changed in place)  @param id input id
 *  @param value the new value (a number, null for empty, or a string for text inputs)  @param now time in ms
 *  @return the new evaluate() result */
function setInput(cfg, st, id, value, now) {
  const before = evaluate(cfg, st);
  const prev = st.inputs[id];
  st.inputs[id] = value;
  const after = evaluate(cfg, st);
 
  const wasDone = st.status === 'done' || st.status === 'changed';
  if (wasDone) {
    if (prev !== value) {
      st.log.unshift({ ts: now, field: id, from: prev, to: value, resultFrom: before.result, resultTo: after.result });
      st.editCount++;
      st.changedFrom = before.result ?? st.result;
      st.changedUntil = now + CHANGED_MS;
      st.status = 'changed';
    }
    st.result = after.result;
    if (!after.complete && !st.manual) { st.status = 'active'; st.changedUntil = null; st.changedFrom = null; }
  } else if (st.status === 'active') {
    st.result = after.result;
    if (after.complete && !cfg.confirm) st.status = 'done'; // auto-check (not for `confirm` steps: the user confirms)
  }
  return after;
}

/** Called every second by the app: an expired Changed window resolves back to Done.
 *  @param st step state (changed in place)  @param now time in ms */
function tick(st, now) {
  if (st.status === 'changed' && now >= st.changedUntil) { st.status = 'done'; st.changedUntil = null; st.changedFrom = null; }
}

/** The step's checkbox (and Setup's "Looks good"): done <-> active. A manual check sticks even without a
 *  result. @param cfg step config  @param st step state (changed in place) */
function toggleCheck(cfg, st) {
  if (st.status === 'done' || st.status === 'changed') {
    st.status = 'active'; st.manual = false; st.changedUntil = null; st.changedFrom = null;
  } else if (st.status === 'active' || st.status === 'skipped') {
    const e = evaluate(cfg, st);
    st.status = 'done'; st.manual = !e.complete; st.result = e.result;
  }
}
/** Skip an open step (the next one unlocks as if it were done). @param st step state */
function skip(st) { if (st.status === 'active') st.status = 'skipped'; }
/** Bring a skipped step back: done if its inputs are complete (not for `confirm` steps), else active.
 *  @param cfg step config  @param st step state */
function reopen(cfg, st) {
  if (st.status !== 'skipped') return;
  const e = evaluate(cfg, st);
  st.status = e.complete && !cfg.confirm ? 'done' : 'active'; st.result = e.result;
}
/** Switch method. Inputs are remembered per method. A method visited for the first time takes
 *  defaults, plus any `shared: true` input with the same id from the method being left (e.g. YOLO
 *  "old" -> Pass 1 "old"). `prefillFrom` inputs always take the source method's latest result.
 *  A Done step logs the switch; it goes Changed if the new method is complete, else Active.
 *  @param cfg step config  @param st step state (changed in place)  @param methodId the method to switch to
 *  @param now time in ms */
function setMethod(cfg, st, methodId, now) {
  if (methodId === st.method) return;
  const fromM = methodOf(cfg, st), toM = cfg.methods.find(m => m.id === methodId);
  const before = evaluate(cfg, st);
  st.methodInputs[st.method] = { ...st.inputs };
  if (before.result != null) st.methodResults[st.method] = before.result;

  const saved = st.methodInputs[methodId];
  const inputs = {};
  for (const i of toM.inputs) {
    let v = saved ? saved[i.id] : (i.default ?? null);
    if (!saved && i.shared && fromM.inputs.some(x => x.id === i.id && x.shared) && st.inputs[i.id] != null) v = st.inputs[i.id];
    // Prefill with the value as displayed/copied (output decimals), since that is what the user enters in Orca.
    if (i.prefillFrom && st.methodResults[i.prefillFrom.method] != null) v = Number(fmt(st.methodResults[i.prefillFrom.method], outputOf(cfg, { method: i.prefillFrom.method }).decimals));
    inputs[i.id] = v ?? null;
  }
  st.method = methodId; st.inputs = inputs;
  const after = evaluate(cfg, st);
  const wasDone = st.status === 'done' || st.status === 'changed';
  st.manual = false;
  st.result = after.result;
  if (wasDone) {
    const resultFrom = before.result ?? st.changedFrom;
    st.log.unshift({ ts: now, field: 'method', from: fromM.id, to: methodId, resultFrom, resultTo: after.result });
    st.editCount++;
    if (after.complete) { st.status = 'changed'; st.changedFrom = resultFrom; st.changedUntil = now + CHANGED_MS; }
    else { st.status = 'active'; st.changedFrom = null; st.changedUntil = null; }
  } else if (st.status === 'active' && after.complete && !cfg.confirm) st.status = 'done';
}

// ---------- autofill (the Setup step) ----------
/** cfg.autofill(key, methodId) -> { inputId: value } looks values up (e.g. by material). autofill() writes them
 *  through setInput (so a finished step logs the edits and goes Changed) and remembers what it filled, per
 *  method. untouched() = every input is empty or still what was filled, so the app may refill it when the
 *  material changes without overwriting anything the user typed. auto = filled from detection (the app may
 *  refill it for another detected material); a material picked by hand (auto false) is never refilled.
 *  @param cfg step config  @param st step state  @param key lookup key (a material key, e.g. 'PETG')
 *  @param now time in ms  @param opts `{ auto }`: true when the key came from detection
 *  @return true if the lookup had values for this method */
function autofill(cfg, st, key, now, { auto = false } = {}) {
  const values = cfg.autofill ? cfg.autofill(key, st.method) : null;
  if (!values) return false;
  for (const i of methodOf(cfg, st).inputs) {
    if (values[i.id] != null && st.inputs[i.id] !== values[i.id]) setInput(cfg, st, i.id, values[i.id], now);
  }
  st.filled = { ...(st.filled || {}), [st.method]: { key, auto, values: { ...values } } };
  return true;
}
/** Every input is empty or still what autofill() put there. @param cfg step config  @param st step state */
function untouched(cfg, st) {
  const f = st.filled && st.filled[st.method];
  return methodOf(cfg, st).inputs.every(i => st.inputs[i.id] == null || (f && f.values[i.id] === st.inputs[i.id]));
}
/** The lookup key the current method was last filled for, or null. @param st step state */
const filledKey = st => (st.filled && st.filled[st.method] ? st.filled[st.method].key : null);
/** May detection (re)fill this step for `key`? Only if nothing was filled yet, or the last fill was automatic
 *  for another material, and the user hasn't changed anything since.
 *  @param cfg step config  @param st step state  @param key the detected key */
const mayAutofill = (cfg, st, key) => { const f = st.filled && st.filled[st.method]; return untouched(cfg, st) && (!f || (f.auto && f.key !== key)); };

// ---------- carry-over ----------
/** Within one filament: an input with `from: { step, input }` takes that step's value while this step is
 *  unfinished (not done/changed/skipped) and the user hasn't changed the field: it is empty, still its default
 *  (nothing carried yet), or still the value carried last time. Only valid source values (hard bounds) carry.
 *  Written through setInput, so it computes like typing would.
 *  @param cfgs every step config  @param steps every step's state (changed in place)  @param now time in ms
 *  @return true when something changed */
function linkFill(cfgs, steps, now) {
  let changed = false;
  for (const c of cfgs) {
    const st = steps[c.id];
    if (!st || handled(st)) continue;
    for (const i of methodOf(c, st).inputs) {
      if (!i.from) continue;
      const sc = cfgs.find(x => x.id === i.from.step), src = steps[i.from.step];
      if (!sc || !src) continue;
      const spec = methodOf(sc, src).inputs.find(x => x.id === i.from.input), v = src.inputs[i.from.input];
      if (!spec || typeof v !== 'number' || Number.isNaN(v) || (spec.min != null && v < spec.min) || (spec.max != null && v > spec.max)) continue;
      const cur = st.inputs[i.id], mine = (st.linked ||= {})[st.method] ||= {}, last = mine[i.id];
      const free = cur == null || (last === undefined ? cur === (i.default ?? null) : cur === last);
      if (!free) continue;
      mine[i.id] = v;
      if (cur !== v) { setInput(c, st, i.id, v, now); changed = true; }
    }
  }
  return changed;
}

/** A new filament starts from the last one worked on (donor = its steps, restored), for what belongs to the
 *  printer rather than the filament: `rememberMethod` steps take its method, `remember` inputs its values (for
 *  that method), and `carry: 'all'` steps it finished are copied whole and done. Readings off a print never carry.
 *  @param cfgs every step config  @param steps the new filament's steps (from initAll(); changed in place)
 *  @param donor the last filament's steps, or null  @return `steps` */
function seedSteps(cfgs, steps, donor) {
  if (!donor) return steps;
  for (const c of cfgs) {
    const d = donor[c.id], st = steps[c.id];
    if (!d || !st || !c.methods.some(m => m.id === d.method)) continue;
    if (c.carry === 'all' && (d.status === 'done' || d.status === 'changed') && !d.manual) {
      const copy = JSON.parse(JSON.stringify({ inputs: d.inputs, methodInputs: d.methodInputs || {}, methodResults: d.methodResults || {} }));
      Object.assign(st, { method: d.method, ...copy });
      const e = evaluate(c, st);
      if (e.complete) { st.result = e.result; st.status = 'done'; st.linked = { [d.method]: Object.fromEntries(methodOf(c, st).inputs.filter(i => i.from).map(i => [i.id, null])) }; continue; }
      Object.assign(st, blank(c, st.method), { revealed: st.revealed, status: st.status }); // incomplete: start fresh
    }
    if (c.rememberMethod && d.method !== st.method) Object.assign(st, { method: d.method, inputs: blank(c, d.method).inputs });
    const from = d.method === st.method ? d.inputs : (d.methodInputs || {})[st.method];
    if (from) for (const i of methodOf(c, st).inputs) if (i.remember && typeof from[i.id] === 'number') st.inputs[i.id] = from[i.id];
  }
  return steps;
}
/** What a seeded, untouched filament looks like (isBlankFilament): per step its method, inputs, status, result.
 *  @param cfgs every step config  @param steps every step's state  @return a comparable string */
const stepsSig = (cfgs, steps) => JSON.stringify(cfgs.map(c => { const s = steps && steps[c.id]; return s ? [s.method, s.inputs, s.status, s.result, !!s.manual, (s.log || []).length] : null; }));

/** Contextual warnings for the step's current method and values.
 *  @param cfg step config  @param st step state  @return the matching `cfg.warnings`, `text` resolved to a string */
function activeWarnings(cfg, st) {
  const e = evaluate(cfg, st);
  return (cfg.warnings || [])
    .filter(w => (!w.methods || w.methods.includes(st.method)) && (!w.when || w.when(st.inputs, e.result, st)))
    .map(w => ({ ...w, text: typeof w.text === 'function' ? w.text(st.inputs, e.result, st) : w.text }));
}
// ---------- outputs: per-method label/unit, display text, extra values, snippets ----------
/** A method may override the step's `output` (e.g. cornering in mm/s vs mm/min). Optional extras:
 *  method.extras(inputs, result) -> [{ label, value, unit, decimals }] (more values to copy),
 *  method.snippet(inputs, result) -> { label, text } (G-code or a model to paste),
 *  method.display(inputs, result) -> string (one-line summary when there are several values).
 *  outputOf() returns `{ label, unit, decimals }`, the method's or else the step's. */
const outputOf = (cfg, st) => methodOf(cfg, st).output || cfg.output;
/** fmt() plus the unit: "0.016", "215 °C". */
const withUnit = (x, d, unit) => `${fmt(x, d)}${unit ? ` ${unit}` : ''}`;
/** More copyable values (method.extras), once there is a result. @return `[{ label, value, unit, decimals }]` */
function extrasOf(cfg, st) {
  const m = methodOf(cfg, st);
  return st.result != null && m.extras ? m.extras(st.inputs, st.result).filter(x => x.value != null) : [];
}
/** G-code or model text to paste (method.snippet), once there is a result. @return `{ label, text }` or null */
function snippetOf(cfg, st) {
  const m = methodOf(cfg, st);
  return st.result != null && m.snippet ? m.snippet(st.inputs, st.result) : null;
}
/** One-line result text (summary, collapsed header). null when there's no result. */
function displayOf(cfg, st) {
  if (st.result == null) return null;
  const m = methodOf(cfg, st), o = outputOf(cfg, st);
  return m.display ? m.display(st.inputs, st.result) : withUnit(st.result, o.decimals, o.unit);
}

/** Remember the result as copied, so the app can mark it when it changes later (staleCopy()). */
function markCopied(st) { st.copied = st.result; }
/** The result changed since it was last copied. */
const staleCopy = st => st.copied != null && st.copied !== st.result;

// ---------- persistence, reset, summary ----------
const STATUSES = ['locked', 'active', 'done', 'changed', 'skipped']; /**< every valid `status`; anything else in a save is dropped */

/** Rebuild state from saved JSON. Each step is merged over a blank one so older saves gain new
 *  fields; steps or methods that no longer exist in config, and unknown inputs, are dropped.
 *  Expired Changed timers resolve to Done.
 *  @param cfgs every step config  @param saved saved steps (any shape; untrusted)  @param now time in ms
 *  @return steps, keyed by step id */
function restoreAll(cfgs, saved, now) {
  const steps = initAll(cfgs);
  if (!saved || typeof saved !== 'object') return steps;
  for (const c of cfgs) {
    const s = own(saved, c.id);
    if (!s || typeof s !== 'object' || !STATUSES.includes(s.status) || !c.methods.some(m => m.id === s.method)) continue;
    steps[c.id] = cleanStep(c, s);
    tick(steps[c.id], now);
  }
  reveal(cfgs, steps);
  return steps;
}

// ---------- untrusted step state ----------
/** Saved steps come from browser storage, an import or a Save-to-file copy, so they can hold anything.
 *  cleanStep() rebuilds a step field by field from the config: only known methods and input ids, only
 *  values of the right type, bounded sizes. Nothing from the save is spread in, so stray keys
 *  (`__proto__` included) never reach the state, and a hand-edited file can't make the page throw. */
const TEXT_MAX = 20000;  /**< longest text input kept (the Adaptive PA rows); longer is cut */
const LOG_MAX = 2000;    /**< most change-log entries kept per step */
/** `o[k]` only if it's o's own property (never something inherited such as `constructor`). */
const own = (o, k) => (o && typeof o === 'object' && Object.prototype.hasOwnProperty.call(o, k) ? o[k] : undefined);
/** A finite number, else null. */
const finite = v => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/** One input value as the config allows it: text inputs keep a (capped) string, the rest a finite number.
 *  @param spec the input's config  @param v the saved value  @return the value, or null */
function cleanValue(spec, v) {
  if (spec.type === 'text') return typeof v === 'string' ? v.slice(0, TEXT_MAX) : null;
  return finite(v);
}
/** Saved values for one method's inputs, missing ones from `fallback` (defaults).
 *  @param m method config  @param src saved `{ inputId: value }`  @param fallback values for missing ids */
function cleanInputs(m, src, fallback) {
  const out = {};
  for (const i of m.inputs) { const v = own(src, i.id); out[i.id] = v === undefined ? fallback[i.id] : cleanValue(i, v); }
  return out;
}
/** A per-method map (`methodInputs`, `methodResults`, `filled`, `linked`): known method ids only, each value
 *  through `each` (dropped when it returns undefined).
 *  @param cfg step config  @param src the saved map  @param each (method config, saved value) -> clean value or undefined */
function perMethod(cfg, src, each) {
  const out = {};
  for (const m of cfg.methods) { const v = own(src, m.id); if (v === undefined) continue; const x = each(m, v); if (x !== undefined) out[m.id] = x; }
  return out;
}
/** One change-log entry, or null if it isn't one. Values are numbers, strings (text inputs, method ids) or null. */
function cleanLogEntry(e) {
  if (!e || typeof e !== 'object' || finite(e.ts) == null || typeof e.field !== 'string') return null;
  const val = v => (typeof v === 'string' ? v.slice(0, TEXT_MAX) : finite(v));
  return { ts: e.ts, field: e.field.slice(0, 40), from: val(e.from), to: val(e.to), resultFrom: finite(e.resultFrom), resultTo: finite(e.resultTo) };
}
/** Rebuild one step's state from untrusted saved data (see the section comment).
 *  @param cfg step config  @param s the saved step (its status and method already checked)  @return step state */
function cleanStep(cfg, s) {
  const base = blank(cfg, s.method);
  const m = methodOf(cfg, base);
  const numbers = (mm, src) => (src && typeof src === 'object' ? Object.fromEntries(mm.inputs.filter(i => i.type !== 'text')
    .map(i => [i.id, finite(own(src, i.id))]).filter(([, v]) => v != null)) : {});
  return {
    ...base,
    inputs: cleanInputs(m, s.inputs, base.inputs),
    status: s.status, revealed: s.revealed === true, manual: s.manual === true,
    result: finite(s.result), changedFrom: finite(s.changedFrom), changedUntil: finite(s.changedUntil),
    editCount: Number.isInteger(s.editCount) && s.editCount > 0 ? s.editCount : 0,
    log: Array.isArray(s.log) ? s.log.slice(0, LOG_MAX).map(cleanLogEntry).filter(Boolean) : [],
    copied: finite(s.copied),
    methodInputs: perMethod(cfg, s.methodInputs, (mm, v) => (v && typeof v === 'object' ? cleanInputs(mm, v, blank(cfg, mm.id).inputs) : undefined)),
    methodResults: perMethod(cfg, s.methodResults, (mm, v) => finite(v) ?? undefined),
    filled: perMethod(cfg, s.filled, (mm, f) => (f && typeof f === 'object' && typeof f.key === 'string'
      ? { key: f.key.slice(0, 40), auto: f.auto === true, values: numbers(mm, f.values) } : undefined)),
    linked: s.linked === null ? null : perMethod(cfg, s.linked, (mm, l) => (l && typeof l === 'object'
      ? Object.fromEntries(mm.inputs.filter(i => i.from && own(l, i.id) !== undefined).map(i => [i.id, finite(own(l, i.id))])) : undefined)),
  };
}

/** Clear one step back to defaults (inputs, result, log, method). It stays revealed, so it becomes Active.
 *  @param cfg step config  @param st step state (replaced in place, so references stay valid) */
function resetStep(cfg, st) {
  const revealed = st.revealed;
  for (const k of Object.keys(st)) delete st[k];
  Object.assign(st, initStep(cfg), { revealed, status: revealed ? 'active' : 'locked' });
}

/** A label without its trailing parenthesis: "Pass 1 (legacy)" -> "Pass 1". */
const shortLabel = label => (label || '').replace(/\s*\(.*\)$/, '');

/** Human-readable description of one change-log entry (labels looked up across all methods).
 *  @param cfg step config  @param entry one `st.log` entry  @return e.g. "Height 12 → 14" */
function describeChange(cfg, entry) {
  const methodLabel = id => shortLabel(cfg.methods.find(m => m.id === id)?.label) || id;
  if (entry.field === 'method') return `Method ${methodLabel(entry.from)} → ${methodLabel(entry.to)}`;
  const input = cfg.methods.flatMap(m => m.inputs).find(i => i.id === entry.field);
  if (input?.type === 'text') return `${input.label} edited`; // multi-line text: don't dump it into the log
  return `${input?.label ?? entry.field} ${entry.from ?? '—'} → ${entry.to ?? '—'}`;
}

/** Core-step counts for the gauge and the summary. @return `{ total, done, skipped }` (done includes changed) */
const progress = (cfgs, steps) => {
  const core = cfgs.filter(c => c.group === 'core');
  const count = s => core.filter(c => steps[c.id].status === s || (s === 'done' && steps[c.id].status === 'changed')).length;
  return { total: core.length, done: count('done'), skipped: count('skipped') };
};

/** Plain-text results block for pasting into notes. formatTs formats log timestamps (locale is the caller's job).
 *  @param cfgs every step config  @param steps every step's state
 *  @param opts `{ name, includeLog, formatTs }`: filament name, whether to add the change history, and
 *              ts -> text (default ISO)
 *  @return the text, one line per entry */
function summaryText(cfgs, steps, { name, includeLog = false, formatTs = ts => new Date(ts).toISOString() } = {}) {
  const core = cfgs.filter(c => c.group === 'core').sort((a, b) => a.order - b.order);
  const p = progress(cfgs, steps);
  const lines = [`Filament: ${name || 'Untitled filament'}`,
    `Progress: ${p.done} of ${p.total} done${p.skipped ? `, ${p.skipped} skipped` : ''}`, ''];
  const line = c => {
    const st = steps[c.id], o = outputOf(c, st), d = o.decimals;
    const method = c.methods.length > 1 ? ` (${shortLabel(methodOf(c, st).label)})` : '';
    let value;
    if ((st.status === 'done' || st.status === 'changed') && st.result != null) value = `${displayOf(c, st)}${method}`;
    else if (st.status === 'done' || st.status === 'changed') value = '— (checked manually, no value)';
    else if (st.status === 'skipped') value = '— (skipped)';
    else value = '— (not done)';
    // Optional steps (and steps whose display text combines several values) are labelled by title.
    lines.push(`${c.group === 'optional' || methodOf(c, st).display ? c.title : o.label}: ${value}`);
    if (c.group === 'optional' && st.result != null) {
      if (!methodOf(c, st).display) extrasOf(c, st).forEach(x => lines.push(`    ${x.label}: ${withUnit(x.value, x.decimals, x.unit)}`));
      const sn = snippetOf(c, st);
      if (sn) { lines.push(`    ${sn.label}:`); sn.text.split('\n').forEach(t => lines.push(`      ${t}`)); }
    }
    if (includeLog && st.log.length) {
      [...st.log].reverse().forEach(e => lines.push(`    ${formatTs(e.ts)}: ${describeChange(c, e)} (result ${e.resultFrom == null ? '—' : fmt(e.resultFrom, d)} → ${e.resultTo == null ? '—' : fmt(e.resultTo, d)})`));
    }
  };
  core.forEach(line);
  // Optional (printer-level) steps: listed only once they have a result.
  const optional = cfgs.filter(c => c.group === 'optional').sort((a, b) => a.order - b.order)
    .filter(c => ['done', 'changed'].includes(steps[c.id].status) && steps[c.id].result != null);
  if (optional.length) { lines.push('', 'Optional (printer-level):'); optional.forEach(line); }
  return lines.join('\n');
}

/** Fraction (0..1) of a step's required inputs that are valid (number within hard bounds). Drives the
 *  thin bar on each step-number block. A handled step (done/changed/skipped) counts as complete.
 *  @param cfg step config  @param st step state  @return 0..1 */
function inputProgress(cfg, st) {
  if (handled(st)) return 1;
  const req = methodOf(cfg, st).inputs.filter(i => i.required);
  if (!req.length) return 0;
  const e = evaluate(cfg, st);
  const ok = req.filter(i => { const v = st.inputs[i.id]; return v != null && v !== '' && !Number.isNaN(v) && !e.errors[i.id]; });
  return ok.length / req.length;
}

// ---------- export / import (one filament as JSON) ----------
/** Export identity. The id keeps the project's original name so exports from every version still import. */
const EXPORT_APP = 'orca-calibration-checklist', EXPORT_VERSION = 1;
/** One filament as pretty-printed export JSON. @param s a filament (`{ name, tags, pinned, created, updated, steps }`) */
function exportSession(s) {
  return JSON.stringify({ app: EXPORT_APP, version: EXPORT_VERSION, exported: new Date().toISOString(),
    filament: { name: s.name || '', tags: s.tags || [], pinned: !!s.pinned, created: s.created, updated: s.updated, steps: s.steps } }, null, 2);
}
/** Returns { ok: true, filament: { name, tags, pinned, steps } } with steps sanitized by restoreAll,
 *  or { ok: false, error } for anything that isn't an export from this tool.
 *  @param text pasted or loaded file text  @param cfgs every step config  @param now time in ms */
function parseImport(text, cfgs, now) {
  let d;
  try { d = JSON.parse(text); } catch { return { ok: false, error: 'Not valid JSON.' }; }
  if (!d || d.app !== EXPORT_APP || typeof d.filament !== 'object' || !d.filament) return { ok: false, error: 'Not a Calibration Companion export.' };
  if (d.version > EXPORT_VERSION) return { ok: false, error: `Made by a newer version (v${d.version}).` };
  const { name, tags, pinned, steps } = sanitizeFilament(d.filament, cfgs, now);
  return { ok: true, filament: { name, tags, pinned, steps } };
}
/** Name / tags / pinned / timestamps checked, steps rebuilt by restoreAll (shared by import and the embedded library).
 *  @param f a filament from untrusted JSON  @param cfgs every step config  @param now time in ms (missing timestamps) */
function sanitizeFilament(f, cfgs, now) {
  const tags = Array.isArray(f.tags) ? f.tags.filter(t => typeof t === 'string' && t.trim()).map(t => t.trim().slice(0, 30)).slice(0, 12) : [];
  const ts = v => (Number.isFinite(v) && v > 0 ? v : now);
  return { name: typeof f.name === 'string' ? f.name.slice(0, 120) : '', tags, pinned: !!f.pinned,
    created: ts(f.created), updated: ts(f.updated), steps: restoreAll(cfgs, f.steps, now) };
}

// ---------- library embedded in the HTML file itself ----------
/** "Save to file" writes the whole library into a `<script type="application/json" id="saved-filaments">`
 *  block of a copy of the page, so the file carries its filaments to any device that opens it.
 *  library = { current, sessions: { id: filament }, deleted: { id: ts } }. `deleted` holds tombstones, so
 *  a filament deleted on one device isn't revived by an older file (or older browser storage) on merge. */
const LIBRARY_KIND = 'library', LIBRARY_VERSION = 1;
const ID_RE = /^[\w-]{1,40}$/; /**< a valid filament id in the embedded library */
/** A filament id from untrusted data: ID_RE, and not a name that plain objects treat specially
 *  (`sessions['__proto__'] = …` would replace the object's prototype instead of adding a filament). */
const validId = id => ID_RE.test(id) && id !== '__proto__' && id !== 'constructor' && id !== 'prototype';

/** A filament nobody has touched yet (the automatic "Untitled filament"): not worth saving or flagging.
 *  A step is untouched while it still has its default method and inputs and no result, check or log.
 *  @param s a filament  @param cfgs every step config */
function isBlankFilament(s, cfgs) {
  if (!s || (s.name || '').trim() || (s.tags || []).length || s.pinned) return false;
  if (!s.steps) return true;
  if (s.seedSig && stepsSig(cfgs, s.steps) === s.seedSig) return true; // seeded from another filament, untouched
  return cfgs.every(c => {
    const st = s.steps[c.id];
    if (!st) return true;
    const d = initStep(c);
    return st.method === d.method && st.result == null && !st.manual && !(st.log || []).length
      && !['done', 'changed', 'skipped'].includes(st.status) && !Object.keys(st.methodInputs || {}).length
      && Object.keys(d.inputs).every(k => (st.inputs?.[k] ?? null) === d.inputs[k]);
  });
}

/** JSON for the embedded block. Every "<" is escaped so the text can never close the `<script>` element.
 *  Blank filaments are left out. @param lib the library  @param cfgs every step config
 *  @param savedAt time in ms (the `saved` stamp other devices compare against) */
function embedLibrary(lib, cfgs, savedAt) {
  const sessions = {};
  for (const [id, s] of Object.entries(lib.sessions || {})) {
    if (isBlankFilament(s, cfgs)) continue;
    sessions[id] = { name: s.name || '', tags: s.tags || [], pinned: !!s.pinned, created: s.created, updated: s.updated, steps: s.steps };
  }
  const current = sessions[lib.current] ? lib.current : null;
  return JSON.stringify({ app: EXPORT_APP, kind: LIBRARY_KIND, version: LIBRARY_VERSION, saved: savedAt, current, sessions, deleted: lib.deleted || {} })
    .replace(/</g, '\\u003c');
}

/** Parse the embedded block. Returns { saved, current, sessions, deleted } (sanitized) or null for
 *  anything else (the empty "null" block of a fresh build, a newer version, junk).
 *  @param text the block's text  @param cfgs every step config  @param now time in ms */
function parseEmbedded(text, cfgs, now) {
  let d;
  try { d = JSON.parse(text); } catch { return null; }
  if (!d || d.app !== EXPORT_APP || d.kind !== LIBRARY_KIND || !(d.version <= LIBRARY_VERSION)) return null;
  const sessions = {}, deleted = {};
  if (d.sessions && typeof d.sessions === 'object') {
    for (const [id, f] of Object.entries(d.sessions)) if (validId(id) && f && typeof f === 'object') sessions[id] = sanitizeFilament(f, cfgs, now);
  }
  if (d.deleted && typeof d.deleted === 'object') {
    for (const [id, t] of Object.entries(d.deleted)) if (validId(id) && Number.isFinite(t)) deleted[id] = t;
  }
  return { saved: Number.isFinite(d.saved) ? d.saved : 0, current: typeof d.current === 'string' && sessions[d.current] ? d.current : null, sessions, deleted };
}

/** Merge this browser's library with the file's. Per filament the newer `updated` wins (a tie keeps the
 *  browser's copy); a tombstone at least as new as a filament removes it. The browser's open filament
 *  stays open if it survives, else the file's. Pure: inputs are not modified.
 *  @param local this browser's library  @param file the file's library (parseEmbedded()); either may be null
 *  @return `{ current, sessions, deleted }` */
function mergeLibraries(local, file) {
  const deleted = { ...(local?.deleted || {}) };
  for (const [id, t] of Object.entries(file?.deleted || {})) deleted[id] = Math.max(deleted[id] || 0, t);
  const sessions = {};
  const ids = new Set([...Object.keys(local?.sessions || {}), ...Object.keys(file?.sessions || {})]);
  for (const id of ids) {
    const a = local?.sessions?.[id], b = file?.sessions?.[id];
    const win = !b ? a : !a ? b : (b.updated > a.updated ? b : a);
    if (deleted[id] != null && deleted[id] >= win.updated) continue;
    sessions[id] = win;
  }
  const current = sessions[local?.current] ? local.current : sessions[file?.current] ? file.current : null;
  return { current, sessions, deleted };
}

if (typeof module !== 'undefined') module.exports = { CHANGED_MS, round, fmt, initAll, initStep, evaluate, reveal, setInput, tick, toggleCheck, skip, reopen, setMethod, autofill, untouched, filledKey, mayAutofill, activeWarnings, markCopied, staleCopy, handled, restoreAll, resetStep, describeChange, progress, summaryText, inputProgress, exportSession, parseImport, outputOf, extrasOf, snippetOf, displayOf, isBlankFilament, embedLibrary, parseEmbedded, mergeLibraries, linkFill, seedSteps, stepsSig };
