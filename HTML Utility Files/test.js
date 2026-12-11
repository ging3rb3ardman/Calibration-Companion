/**
 * @file test.js
 * @brief Engine checks: assertions for engine.js, steps.config.js and materials.config.js.
 *
 * Every formula against the wiki's worked examples, the status machine, method switching, warnings,
 * persistence and upgrades of older saves, import / export, the embedded library and merging, material
 * detection (each table row re-derived from its sources), and carry-over between steps and filaments.
 *
 * Run: `node "HTML Utility Files/test.js"` (portable Node on PATH), or open the git-ignored
 * `test-runner.html` that build.ps1 writes, which runs this file unchanged in a browser.
 */
const assert = require('assert');
const { CALIBRATION_STEPS: C } = require('./steps.config.js');
const E = require('./engine.js');
const cfg = id => C.find(c => c.id === id);
const calc = (id, method, inputs) => {
  const c = cfg(id), st = E.initStep(c); st.method = method || st.method;
  const m = c.methods.find(x => x.id === st.method);
  m.inputs.forEach(i => (st.inputs[i.id] = i.default ?? null));
  Object.assign(st.inputs, inputs);
  return E.evaluate(c, st).result;
};
let n = 0; const ok = (name, got, exp) => { assert.strictEqual(got, exp, `${name}: got ${got}, expected ${exp}`); n++; };

// Test vectors (plan section 8)
ok('MVS 0%',  calc('mvs', null, { height: 19, margin: 0 }), 14.5);
ok('MVS 10%', calc('mvs', null, { height: 19, margin: 10 }), 13.05);
ok('MVS 20%', calc('mvs', null, { height: 19, margin: 20 }), 11.6);
ok('PA tower', calc('pa', 'tower', { start: 0, step: 0.002, height: 8 }), 0.016);
ok('Flow YOLO', calc('flow', 'yolo', { old: 0.98, mod: 0.01 }), 0.99);
ok('Flow P1 +5', calc('flow', 'pass1', { old: 0.98, mod: 5 }), 1.029);
ok('Flow P1 -5 (user)', calc('flow', 'pass1', { old: 0.98, mod: -5 }), 0.931);
ok('Flow P2 -6', calc('flow', 'pass2', { old: 1.029, mod: -6 }), 0.96726);
ok('Temp', calc('temp', null, { temp: 215 }), 215);
ok('Retraction', calc('retraction', null, { len: 0.8 }), 0.8);
ok('fmt trim', E.fmt(0.016, 4), '0.016');
ok('fmt flow', E.fmt(0.96726, 5), '0.96726');
ok('fmt half-up drift', E.fmt(12.325, 2), '12.33');
ok('fmt negative', E.fmt(-0.035, 2), '-0.04');
ok('fmt zero', E.fmt(0, 4), '0');
ok('incomplete -> null', calc('mvs', null, { height: null }), null);
ok('out of range -> null', calc('flow', 'pass2', { old: 1.029, mod: -12 }), null);

/** Status machine */
const T0 = 1_000_000;
let steps = E.initAll(C);
ok('first active (setup)', steps.setup.status, 'active');
ok('temp locked behind setup', steps.temp.status, 'locked');
// Setup: a `confirm` step: filled from the material table, never auto-checked, confirmed by hand.
E.autofill(cfg('setup'), steps.setup, 'PETG', T0);
ok('setup filled, not auto-checked', [steps.setup.status, steps.setup.result, E.untouched(cfg('setup'), steps.setup), E.filledKey(steps.setup)].join('|'), 'active|40|true|PETG');
E.reveal(C, steps); ok('temp still locked until confirmed', steps.temp.status, 'locked');
E.toggleCheck(cfg('setup'), steps.setup); E.reveal(C, steps);
ok('setup confirmed', [steps.setup.status, steps.setup.manual].join('|'), 'done|false');
ok('temp revealed', steps.temp.status, 'active');
E.setInput(cfg('temp'), steps.temp, 'temp', 215, T0); E.reveal(C, steps);
ok('auto-check temp', steps.temp.status, 'done');
ok('mvs revealed', steps.mvs.status, 'active');
ok('pa still locked', steps.pa.status, 'locked');
E.setInput(cfg('mvs'), steps.mvs, 'height', 19, T0);
ok('mvs done (15% margin default)', steps.mvs.result, 12.325);

/** edit after Done: height 19 -> 20, margin 0 for clean numbers */
const mvs = steps.mvs; E.setInput(cfg('mvs'), mvs, 'margin', 0, T0); E.tick(mvs, T0 + 6000);
ok('back to done', mvs.status, 'done'); ok('result 14.5', mvs.result, 14.5);
E.setInput(cfg('mvs'), mvs, 'height', 20, T0 + 10000);
ok('changed', mvs.status, 'changed'); ok('result 15', mvs.result, 15); ok('changedFrom', mvs.changedFrom, 14.5);
ok('log 2 entries w/ ts', [mvs.log.length, mvs.log[0].ts, mvs.log[0].resultFrom, mvs.log[0].resultTo].join('|'), `2|${T0+10000}|14.5|15`);
E.tick(mvs, T0 + 14000); ok('still changed @4s', mvs.status, 'changed');
E.setInput(cfg('mvs'), mvs, 'height', 21, T0 + 14000); // rapid edit: timer restarts
ok('3 log entries (margin, 19->20, 20->21)', mvs.log.length, 3); ok('final 15.5', mvs.result, 15.5);
E.tick(mvs, T0 + 18999); ok('restarted timer holds', mvs.status, 'changed');
E.tick(mvs, T0 + 19000); ok('auto-return', mvs.status, 'done');
ok('edited count persists', mvs.editCount > 0 && mvs.log.length === 3, true);
ok('newest first', mvs.log[0].to, 21);

// copy staleness
E.markCopied(mvs); ok('not stale', E.staleCopy(mvs), false);
E.setInput(cfg('mvs'), mvs, 'height', 22, T0 + 20000); ok('stale after edit', E.staleCopy(mvs), true);

// skip reveals next; manual override survives cleared inputs
E.reveal(C, steps); E.skip(steps.pa); ok('pa active before skip -> skipped', steps.pa.status, 'skipped');
E.reveal(C, steps); ok('flow revealed after skip', steps.flow.status, 'active');
E.reopen(cfg('pa'), steps.pa); ok('reopen -> active', steps.pa.status, 'active');
E.toggleCheck(cfg('pa'), steps.pa); ok('manual check w/ empty inputs', [steps.pa.status, steps.pa.manual, steps.pa.result].join('|'), 'done|true|');
E.setInput(cfg('pa'), steps.pa, 'start', 0, T0); ok('manual stays checked (Changed, then Done)', steps.pa.status, 'changed');
const t = E.initAll(C).temp; t.status = 'active'; E.setInput(cfg('temp'), t, 'temp', 215, T0); E.setInput(cfg('temp'), t, 'temp', null, T0 + 1);
ok('auto-checked + cleared -> active', t.status, 'active');
E.toggleCheck(cfg('temp'), t); E.toggleCheck(cfg('temp'), t); ok('uncheck stays unchecked until next edit', t.status, 'active');
E.setInput(cfg('temp'), t, 'temp', 220, T0 + 2); ok('edit re-autochecks', t.status, 'done');

/** Phase 2: method switching (memory, carry-over, Pass 1 -> Pass 2 prefill), warnings */
const F = cfg('flow'), fl = E.initStep(F); fl.status = 'active';
ok('flow default YOLO', fl.method, 'yolo');
E.setInput(F, fl, 'old', 0.98, T0);
E.setMethod(F, fl, 'pass1', T0);
ok('old carried YOLO -> P1', fl.inputs.old, 0.98); ok('mod not carried (not shared)', fl.inputs.mod, null);
ok('P1 incomplete -> active', fl.status, 'active');
E.setInput(F, fl, 'mod', -5, T0); ok('P1 done 0.931', [fl.status, fl.result].join('|'), 'done|0.931');
E.setMethod(F, fl, 'pass2', T0 + 1000);
ok('P2 old prefilled from P1', fl.inputs.old, 0.931);
ok('switch from Done, P2 incomplete -> active + logged', [fl.status, fl.log[0].field, fl.log[0].from, fl.log[0].to].join('|'), 'active|method|pass1|pass2');
E.setInput(F, fl, 'mod', -1, T0 + 2000); ok('P2 result', [fl.status, fl.result].join('|'), 'done|0.92169');
E.setMethod(F, fl, 'pass1', T0 + 3000);
ok('back to P1 restores inputs', [fl.inputs.old, fl.inputs.mod].join('|'), '0.98|-5');
ok('switch to complete method -> changed', [fl.status, fl.result, fl.changedFrom].join('|'), 'changed|0.931|0.92169');
E.setInput(F, fl, 'mod', -4, T0 + 4000); ok('P1 re-edit', fl.result, 0.9408);
E.setMethod(F, fl, 'pass2', T0 + 5000);
ok('P2 old follows latest P1 result', [fl.inputs.old, fl.inputs.mod, fl.result].join('|'), '0.9408|-1|0.931392');
E.setMethod(F, fl, 'pass2', T0 + 6000); ok('same method is a no-op', fl.log[0].ts, T0 + 5000);

const w = (stepId, st) => E.activeWarnings(cfg(stepId), st).map(x => x.id).join(',');
ok('P2 -1% change: no PA re-check', w('flow', fl), 'flow-bambu');
const fy = E.initStep(F); fy.status = 'active';
E.setInput(F, fy, 'old', 0.98, T0); E.setInput(F, fy, 'mod', 0.04, T0); ok('YOLO +4.1%: no re-check', w('flow', fy), 'flow-bambu');
E.setInput(F, fy, 'mod', 0.05, T0); ok('YOLO +5.1%: re-check', w('flow', fy), 'flow-bambu,flow-pa');
const fj = E.initStep(F); fj.status = 'active'; E.setMethod(F, fj, 'pass1', T0);
E.setInput(F, fj, 'old', 0.98, T0); E.setInput(F, fj, 'mod', -5, T0); ok('Example P1 -5% (boundary): re-check', w('flow', fj), 'flow-bambu,flow-pa');
// PA re-check baseline: Pass 2 measures from Pass 1's starting ratio (the ratio loaded when PA was tuned)
E.setMethod(F, fj, 'pass2', T0); E.setInput(F, fj, 'mod', -1, T0);
ok('Example P2: 0.98 -> 0.92169 (5.9%) re-check', w('flow', fj), 'flow-bambu,flow-pa');
ok('re-check text names baseline', /(5\.9|6\.0)% from 0\.98 /.test(E.activeWarnings(F, fj)[1].text), true);
const fr = E.initStep(F); fr.status = 'active'; E.setMethod(F, fr, 'pass1', T0);
E.setInput(F, fr, 'old', 0.9673, T0); E.setInput(F, fr, 'mod', -3, T0); ok('P1 full precision kept', fr.result, 0.938281);
E.setMethod(F, fr, 'pass2', T0); ok('P2 prefill uses 4-dp displayed value', fr.inputs.old, 0.9383);
ok('flow shown at 4 dp', E.fmt(0.96726, F.output.decimals), '0.9673');
ok('incomplete flow: no re-check', w('flow', E.initStep(F)), 'flow-bambu');
ok('PA warnings', w('pa', E.initStep(cfg('pa'))), 'pa-bambu,pa-marlin');

/** PA direct method (Phase 2 UI) */
const P = cfg('pa'), pa = E.initStep(P); pa.status = 'active';
E.setMethod(P, pa, 'direct', T0); E.setInput(P, pa, 'pa', 0.032, T0);
ok('PA direct', [pa.status, pa.result].join('|'), 'done|0.032');

/** Phase 3: persistence round-trip, migration, reset, progress, summary */
const run = E.initAll(C); const at = T0 + 100000;
E.autofill(cfg('setup'), run.setup, 'PETG', at); E.toggleCheck(cfg('setup'), run.setup); E.reveal(C, run);
E.setInput(cfg('temp'), run.temp, 'temp', 215, at); E.reveal(C, run);
E.setInput(cfg('mvs'), run.mvs, 'height', 19, at); E.setInput(cfg('mvs'), run.mvs, 'margin', 10, at + 1); E.reveal(C, run);
E.skip(run.pa); E.reveal(C, run);
E.setMethod(F, run.flow, 'pass1', at); E.setInput(F, run.flow, 'old', 0.98, at); E.setInput(F, run.flow, 'mod', -5, at); E.reveal(C, run);
const json = JSON.stringify(run), back = E.restoreAll(C, JSON.parse(json), at + 2);
ok('round-trip identical (after timers settle)', JSON.stringify(back), JSON.stringify(E.restoreAll(C, run, at + 2)));
ok('restored values', [back.temp.result, back.mvs.result, back.pa.status, back.flow.method, back.flow.result, back.retraction.status].join('|'), '215|13.05|skipped|pass1|0.931|active');
ok('restored log', [back.mvs.log.length, back.mvs.log[0].to].join('|'), '1|10');
ok('changed timer still running restores as changed', back.mvs.status, 'changed');
ok('expired changed timer restores as done', E.restoreAll(C, JSON.parse(json), at + 10000).mvs.status, 'done');
const old = JSON.parse(json); delete old.flow.methodInputs; old.flow.inputs.bogus = 1; old.ghost = { status: 'done', method: 'x' }; old.temp.method = 'removed';
const mig = E.restoreAll(C, old, at + 10000);
ok('migration fills new fields', typeof mig.flow.methodInputs, 'object');
ok('migration drops unknown inputs/steps', ['bogus' in mig.flow.inputs, 'ghost' in mig].join('|'), 'false|false');
ok('step with removed method falls back to fresh', [mig.temp.status, mig.temp.result].join('|'), 'active|');
ok('garbage save -> fresh', [E.restoreAll(C, 'nope', at).setup.status, E.restoreAll(C, 'nope', at).temp.status].join('|'), 'active|locked');
const preSetup = JSON.parse(json); delete preSetup.setup; /**< a save from before the Setup step existed: finished steps stay finished */
const ps = E.restoreAll(C, preSetup, at + 10000);
ok('old save gains an open setup step, keeps progress', [ps.setup.status, ps.temp.status, ps.temp.result, ps.flow.result].join('|'), 'active|done|215|0.931');

ok('progress', JSON.stringify(E.progress(C, back)), '{"total":6,"done":4,"skipped":1}');
const sum = E.summaryText(C, back, { name: 'eSun PLA+' }).split('\n');
ok('summary header', sum.slice(0, 2).join('|'), 'Filament: eSun PLA+|Progress: 4 of 6 done, 1 skipped');
ok('summary lines', sum.slice(3).join('|'), 'Speeds & layer height: 0.2 mm · first 20 · outer 25 · inner 40 · infill 35 mm/s (Standard)|Nozzle temperature: 215 °C|Max volumetric speed: 13.05 mm³/s|Pressure advance: — (skipped)|Flow ratio: 0.931 (Pass 1)|Retraction length: — (not done)');
ok('summary untitled', E.summaryText(C, E.initAll(C), {}).split('\n')[0], 'Filament: Untitled filament');
const withLog = E.summaryText(C, back, { name: 'x', includeLog: true, formatTs: () => 'T' });
ok('summary history line', withLog.includes('    T: Safety margin 15 → 10 (result 12.33 → 13.05)'), true);

E.resetStep(F, back.flow);
ok('reset step', [back.flow.status, back.flow.method, back.flow.result, back.flow.log.length, back.flow.revealed].join('|'), 'active|yolo||0|true');
const lockedStep = E.initAll(C).retraction; E.resetStep(cfg('retraction'), lockedStep); ok('reset locked stays locked', lockedStep.status, 'locked');

/** Components round: input progress, export/import, typical temps, suggestions */
const { typicalTemps } = require('./steps.config.js');
const ip = E.initAll(C);
ok('progress: MVS defaults count (3 of 4)', E.inputProgress(cfg('mvs'), ip.mvs), 0.75);
ok('progress: PA empty', E.inputProgress(cfg('pa'), ip.pa), 0);
E.setInput(cfg('pa'), ip.pa, 'start', 0, T0); E.setInput(cfg('pa'), ip.pa, 'step', 5, T0); // step 5 > max 0.1
ok('progress: out-of-range input not counted', E.inputProgress(cfg('pa'), ip.pa), 1 / 3);
ip.pa.status = 'active'; E.skip(ip.pa); ok('progress: handled = full', E.inputProgress(cfg('pa'), ip.pa), 1);

const sess = { name: 'eSun PLA+', tags: ['PLA', 'Matte'], pinned: true, created: 1, updated: 2, steps: back };
const imp = E.parseImport(E.exportSession(sess), C, at + 10000);
ok('export/import round-trip', [imp.ok, imp.filament.name, imp.filament.tags.join('+'), imp.filament.pinned, imp.filament.steps.temp.result, imp.filament.steps.pa.status].join('|'), 'true|eSun PLA+|PLA+Matte|true|215|skipped');
ok('import: bad JSON', E.parseImport('{nope', C, at).error, 'Not valid JSON.');
ok('import: foreign JSON', E.parseImport('{"a":1}', C, at).ok, false);
ok('import: newer version', E.parseImport(JSON.stringify({ app: 'orca-calibration-checklist', version: 99, filament: {} }), C, at).ok, false);
ok('import: junk steps -> fresh', E.parseImport(JSON.stringify({ app: 'orca-calibration-checklist', version: 1, filament: { name: 'x', steps: 'junk' } }), C, at).filament.steps.setup.status, 'active');

ok('temps: PLA+ tag', typicalTemps(['Matte', 'PLA+']).join(','), '200,205,210,215,220');
ok('temps: PETG not PLA', typicalTemps(['petg'])[0], 230);
ok('temps: no material', typicalTemps(['Black']).length, 0);
ok('temps: from the name when untagged', typicalTemps([], 'eSun PETG Black')[0], 230);
ok('temps: tag beats name', typicalTemps(['ABS'], 'PLA thing')[0], 240);

// ---------- material detection + Setup speeds (materials.config.js) ----------
const { MATERIAL_SPEEDS, detectMaterial, setupSpeeds } = require('./materials.config.js');
const det = (tags, name) => { const d = detectMaterial(tags, name); return d ? `${d.key}<${d.from}` : 'none'; };
ok('detect: tag first', det(['Matte', 'PLA+'], 'Bambu PETG'), 'PLA+<tag');
ok('detect: name when no material tag', det(['Black'], 'eSun PETG Black'), 'PETG<name');
ok('detect: specific rows win', ['Bambu PLA-CF', 'PETG CF black', 'Silk PLA Gold', 'eSun PLA+ Black', 'PLA Pro', 'Overture Super PLA', 'Bambu PLA Matte'].map(n => det([], n)).join(','),
  'PLA-CF<name,PETG-CF<name,SILK<name,PLA+<name,PLA+<name,PLA+<name,PLA<name');
ok('detect: engineering + PHA', ['PolyMide CoPA', 'Bambu PA6-CF', 'Nylon 12', 'PolyMax PC', 'PCTG clear', 'colorFabb allPHA', 'PHA natural', 'colorFabb PLA/PHA', 'Overture TPU 95A', 'Flexible TPE', 'ASA Grey', 'ABS-like'].map(n => det([], n)).join(','),
  'PA<name,PA<name,PA<name,PC<name,PETG<name,PHA<name,PHA<name,PLA<name,TPU<name,TPU<name,ASA<name,ABS<name');
ok('detect: nothing', [det([], 'Spool 3'), det([], ''), det(null, null), det([], 'Paragon'), det([], 'Placeholder')].join(','), 'none,none,none,none,none');
ok('speeds: PLA standard', JSON.stringify(setupSpeeds('PLA', 'standard')), '{"lh":0.2,"first":20,"outer":35,"inner":50,"infill":45}');
ok('speeds: PLA high-speed', JSON.stringify(setupSpeeds('PLA', 'fast')), '{"lh":0.2,"first":50,"outer":180,"inner":270,"infill":245}');
ok('speeds: silk outer wall override', setupSpeeds('SILK', 'fast').outer, 45);
ok('speeds: TPU slow first layer', [setupSpeeds('TPU', 'standard').first, setupSpeeds('TPU', 'fast').first].join(','), '15,20');
ok('speeds: PHA', [setupSpeeds('PHA', 'standard').inner, setupSpeeds('PHA', 'fast').inner].join(','), '60,200');
ok('speeds: unknown', setupSpeeds('NOPE', 'standard'), null);
ok('table: every row has both classes, sources with links, outer <= inner', MATERIAL_SPEEDS.every(r => ['standard', 'fast'].every(c => {
  const v = setupSpeeds(r.key, c); return v && v.outer <= v.inner && v.first <= v.inner && v.infill <= v.inner; })
  && r.sources.length && r.sources.every(x => /^https:\/\//.test(x.url))), true);
ok('table: keys unique', new Set(MATERIAL_SPEEDS.map(r => r.key)).size, MATERIAL_SPEEDS.length);
/** standard values = midpoint of the averaged source ranges (rounded to 5); fast = mean of the limits (rounded to 10) */
const r5 = x => Math.round(x / 5) * 5, r10 = x => Math.round(x / 10) * 10, avg = xs => xs.reduce((a, b) => a + b, 0) / xs.length;
ok('table: values match their sources', MATERIAL_SPEEDS.filter(r => {
  const std = r.sources.filter(x => x.standard), fast = r.sources.filter(x => x.fast);
  const sOk = !std.length ? !!r.standard.derived : r5((avg(std.map(x => x.standard[0])) + avg(std.map(x => x.standard[1]))) / 2) === r.standard.inner;
  const fOk = !fast.length ? !!r.fast.derived : r10(avg(fast.map(x => x.fast))) === r.fast.inner;
  return !(sOk && fOk); }).map(r => r.key).join(','), '');

/** Setup autofill / confirm engine rules */
const SU = cfg('setup');
const su = E.initStep(SU); su.status = 'active';
E.autofill(SU, su, 'PLA', T0);
E.setInput(SU, su, 'outer', 30, T0); ok('user edit -> not untouched', E.untouched(SU, su), false);
E.setMethod(SU, su, 'fast', T0); ok('other printer class starts empty + untouched', [su.inputs.inner, E.untouched(SU, su), E.filledKey(su)].join('|'), '|true|');
E.autofill(SU, su, 'PLA', T0); ok('fast filled, still not auto-checked', [su.status, su.result].join('|'), 'active|270');
E.setMethod(SU, su, 'standard', T0); ok('back to standard keeps the edit', [su.inputs.outer, su.status].join('|'), '30|active');
E.toggleCheck(SU, su); E.autofill(SU, su, 'PETG', T0 + 1);
ok('refill after confirm -> changed + logged', [su.status, su.result, su.log.length > 0].join('|'), 'changed|40|true');
const sk = E.initStep(SU); sk.status = 'active'; E.autofill(SU, sk, 'ABS', T0); E.skip(sk); E.reopen(SU, sk);
ok('reopen a confirm step -> asks again', sk.status, 'active');
const au = E.initStep(SU); au.status = 'active';
ok('may autofill a fresh step', E.mayAutofill(SU, au, 'PLA'), true);
E.autofill(SU, au, 'PLA', T0, { auto: true });
ok('auto fill: same material no refill, new material refills', [E.mayAutofill(SU, au, 'PLA'), E.mayAutofill(SU, au, 'PETG')].join(), 'false,true');
E.autofill(SU, au, 'PHA', T0);
ok('picked by hand: detection never refills', E.mayAutofill(SU, au, 'PETG'), false);
ok('setup warnings only when off', [E.activeWarnings(SU, sk).map(x => x.id).join(','), (E.setInput(SU, sk, 'outer', 99, T0), E.activeWarnings(SU, sk).map(x => x.id).join(','))].join('|'), '|setup-order');
ok('Tags dialog materials are all detected as themselves', ['PLA', 'PLA+', 'Silk PLA', 'PLA-CF', 'PETG', 'PETG-CF', 'ABS', 'ASA', 'TPU', 'PA', 'PC', 'PHA'].map(t => detectMaterial([t], '').key).join(), 'PLA,PLA+,SILK,PLA-CF,PETG,PETG-CF,ABS,ASA,TPU,PA,PC,PHA');
const yoloSug = cfg('flow').methods[0].inputs[1].suggest;
ok('YOLO suggestions are the wiki tiles', yoloSug.join(','), '-0.05,-0.04,-0.03,-0.02,-0.01,0,0.01,0.02,0.03,0.04,0.05');
ok('Pass 2 suggestions', cfg('flow').methods[2].inputs[1].suggest.join(','), '-9,-8,-7,-6,-5,-4,-3,-2,-1,0');

// ---------- Phase 4: optional, printer-level steps ----------
const { parsePaRows, vfaSpeedAt } = require('./steps.config.js');
const fresh = E.initAll(C);
ok('optional steps open from the start', ['cornering', 'shaping', 'vfa', 'apa', 'tolerance'].map(id => fresh[id].status).join(','), 'active,active,active,active,active');
ok('optional steps not in progress count', JSON.stringify(E.progress(C, fresh)), '{"total":6,"done":0,"skipped":0}');
const solve = (id, method, inputs) => { const c = cfg(id), st = E.initStep(c); st.status = 'active'; if (method) E.setMethod(c, st, method, T0); for (const [k, v] of Object.entries(inputs)) E.setInput(c, st, k, v, T0); return st; };

/** Cornering (plan vector: RepRap 50 mm/s -> 3000 mm/min) */
const rr = solve('cornering', 'reprap', { v: 50 });
ok('RepRap jerk 50 mm/s -> 3000 mm/min', [rr.status, rr.result, E.outputOf(cfg('cornering'), rr).unit].join('|'), 'done|3000|mm/min');
ok('RepRap snippet', E.snippetOf(cfg('cornering'), rr).text, 'M566 X3000 Y3000');
ok('Klipper SCV snippet', E.snippetOf(cfg('cornering'), solve('cornering', null, { v: 5 })).text, 'SET_VELOCITY_LIMIT SQUARE_CORNER_VELOCITY=5');
ok('Marlin JD snippet + bounds', [E.snippetOf(cfg('cornering'), solve('cornering', 'marlin-jd', { v: 0.012 })).text, solve('cornering', 'marlin-jd', { v: 0.5 }).result].join('|'), 'M205 J0.012\nM500|');

/** Input shaping (wiki example values) */
const shK = solve('shaping', null, { fx: 37.25, fy: 37.5, dx: 0.16, dy: 0.06 });
ok('Klipper shaper snippet', E.snippetOf(cfg('shaping'), shK).text, 'SET_INPUT_SHAPER SHAPER_TYPE=MZV SHAPER_FREQ_X=37.25 DAMPING_RATIO_X=0.16 SHAPER_FREQ_Y=37.5 DAMPING_RATIO_Y=0.06');
ok('shaper extras', E.extrasOf(cfg('shaping'), shK).map(x => `${x.label}=${x.value}`).join(','), 'Frequency Y=37.5,Damping X=0.16,Damping Y=0.06');
E.setMethod(cfg('shaping'), shK, 'marlin', T0);
ok('switching firmware keeps shared readings', E.snippetOf(cfg('shaping'), shK).text, 'M593 X F37.25 D0.16\nM593 Y F37.5 D0.06\nM500');
E.setMethod(cfg('shaping'), shK, 'rrf34', T0);
ok('RRF 3.4 snippet (X values)', E.snippetOf(cfg('shaping'), shK).text, 'M593 P"ZVD" F37.25 S0.16');

// VFA (plan vector: 0.2 mm layers -> 25 x 0.2 = 5 mm blocks)
ok('VFA block height 5 mm at 0.2 layers', [vfaSpeedAt({ start: 20, step: 10, lh: 0.2 }, 4.99), vfaSpeedAt({ start: 20, step: 10, lh: 0.2 }, 5)].join(','), '20,30');
const vfa = solve('vfa', null, { h1: 41, h2: 23 }); /**< entered backwards: range is sorted */
ok('VFA range from heights', [vfa.result, E.extrasOf(cfg('vfa'), vfa)[0].value, E.displayOf(cfg('vfa'), vfa)].join('|'), '60|100|60–100 mm/s');

/** Adaptive PA (plan vector: wiki example table -> median 0.031) */
const table = '0.036, 3.84, 1000\n0.036, 3.84, 2000\n0.032, 3.84, 4000\n0.036 7.68 1000\n0.030 7.68 2000\n0.028 7.68 4000\n0.036;11.51;1000\n0.029;11.51;2000\n0.026;11.51;4000\n0.036,15.35,1000\n0.028,15.35,2000\n\n0.024,15.35,4000';
const apa = solve('apa', null, { rows: table });
ok('Adaptive PA median fallback 0.031', [apa.status, apa.result].join('|'), 'done|0.031');
ok('Adaptive PA model normalized', E.snippetOf(cfg('apa'), apa).text.split('\n').length + '|' + E.snippetOf(cfg('apa'), apa).text.split('\n')[3], '12|0.036, 7.68, 1000');
const apaBad = solve('apa', null, { rows: '0.03, 3.8\n' });
ok('Adaptive PA bad row blocks + message', [apaBad.status, E.evaluate(cfg('apa'), apaBad).errors.rows].join('|'), 'active|Line 1: needs 3 numbers (PA, flow, acceleration)');
ok('Adaptive PA few-points warning', E.activeWarnings(cfg('apa'), solve('apa', null, { rows: '0.03, 3.8, 1000' })).map(w => w.id).join(','), 'apa-few,apa-fields');
E.setInput(cfg('apa'), apa, 'rows', table.replace('0.024', '0.025'), T0 + 1);
ok('text edit logged without dumping text', E.describeChange(cfg('apa'), apa.log[0]), 'Measurements (PA, flow, acceleration per line) edited');
ok('parsePaRows empty', parsePaRows('  \n').error, 'Enter at least one row');

/** Tolerance / shrinkage (plan vector: 94 of 100 -> 94%) */
const tol = solve('tolerance', null, { measXY: 94 });
ok('Shrinkage 94 / 100 -> 94%', [tol.status, tol.result, E.extrasOf(cfg('tolerance'), tol).length].join('|'), 'done|94|0');
E.setInput(cfg('tolerance'), tol, 'nomZ', 20, T0); E.setInput(cfg('tolerance'), tol, 'measZ', 19.9, T0);
ok('Shrinkage Z extra + display', [E.extrasOf(cfg('tolerance'), tol)[0].value, E.displayOf(cfg('tolerance'), tol)].join('|'), '99.5|XY 94% · Z 99.5%');

/** Summary: optional section lists finished optional steps with their extras/snippets */
const sumRun = E.restoreAll(C, JSON.parse(JSON.stringify(back)), at + 10000);
sumRun.cornering = rr; sumRun.vfa = vfa;
const sumOpt = E.summaryText(C, sumRun, { name: 'x' }).split('\n');
ok('summary optional header', sumOpt.includes('Optional (printer-level):'), true);
ok('summary optional lines', sumOpt.filter(l => /^(Cornering|VFA)/.test(l)).join(' | '), 'Cornering: 3000 mm/min (RepRap) | VFA (speed test): 60–100 mm/s');
sumRun.shaping = E.restoreAll(C, { shaping: JSON.parse(JSON.stringify(solve('shaping', null, { fx: 37.25, fy: 37.5, dx: 0.16, dy: 0.06 }))) }, at).shaping;
const sumSh = E.summaryText(C, sumRun, { name: 'x' }).split('\n');
ok('summary: display text replaces extras (no duplicates)', [sumSh.find(l => l.startsWith('Input shaping')), sumSh.some(l => l.trim().startsWith('Frequency Y'))].join('|'), 'Input shaping: X 37.25 Hz, 0.16 · Y 37.5 Hz, 0.06 (Klipper)|false');
ok('summary snippet included', sumOpt.includes('      M566 X3000 Y3000'), true);
ok('summary without optional results has no section', E.summaryText(C, back, { name: 'x' }).includes('Optional'), false);

// Phase 5 edge cases: a zero MVS warns; a normal one doesn't.
ok('MVS zero warns', E.activeWarnings(cfg('mvs'), solve('mvs', null, { start: 0, height: 0 })).some(x => x.id === 'mvs-zero'), true);
ok('MVS normal no zero warning', E.activeWarnings(cfg('mvs'), solve('mvs', null, { height: 19 })).some(x => x.id === 'mvs-zero'), false);

// Library embedded in the HTML file (Save to file): blank filaments, escaping, parsing, merging.
ok('blank: untouched filament', E.isBlankFilament({ name: '', tags: [], steps: E.initAll(C) }, C), true);
ok('blank: no steps yet', E.isBlankFilament({ name: '', tags: [], steps: null }, C), true);
ok('blank: named is not blank', E.isBlankFilament({ name: 'PLA', tags: [], steps: null }, C), false);
const typed = E.initAll(C); E.setInput(cfg('mvs'), typed.mvs, 'height', 10, T0);
ok('blank: an input typed is not blank', E.isBlankFilament({ name: '', tags: [], steps: typed }, C), false);
const lib = { current: 'a1', deleted: { z9: 50 }, sessions: {
  a1: { name: 'eSun </script> PLA', tags: ['PLA'], pinned: true, created: 10, updated: 20, steps: back },
  b2: { name: '', tags: [], pinned: false, created: 30, updated: 30, steps: null } } };
const emb = E.embedLibrary(lib, C, 99);
ok('embed escapes every <', emb.includes('<'), false);
const pe = E.parseEmbedded(emb, C, at + 10000);
ok('embed round trip', [pe.saved, pe.current, Object.keys(pe.sessions).join(), pe.sessions.a1.name, pe.sessions.a1.pinned, pe.deleted.z9].join('|'), '99|a1|a1|eSun </script> PLA|true|50');
ok('embed round trip keeps results', pe.sessions.a1.steps.flow.result, back.flow.result);
ok('parseEmbedded: empty block', E.parseEmbedded('null', C, 1), null);
ok('parseEmbedded: an export is not a library', E.parseEmbedded(E.exportSession(sess), C, 1), null);
ok('parseEmbedded: newer version', E.parseEmbedded(JSON.stringify({ app: 'orca-calibration-checklist', kind: 'library', version: 2, sessions: {} }), C, 1), null);
const junk = E.parseEmbedded(JSON.stringify({ app: 'orca-calibration-checklist', kind: 'library', version: 1, current: 'x',
  sessions: { 'bad id!': { name: 'x' }, ok1: { name: 5, tags: 'PLA', updated: 'soon' }, nul: null }, deleted: { ok1: 'x', d1: 7 } }), C, 123);
ok('parseEmbedded sanitizes', [Object.keys(junk.sessions).join(), junk.sessions.ok1.name, junk.sessions.ok1.tags.length, junk.sessions.ok1.updated, junk.current, Object.keys(junk.deleted).join()].join('|'), 'ok1||0|123||d1');
const fs = (updated, name) => ({ name, tags: [], pinned: false, created: 1, updated, steps: null });
const mLocal = { current: 'b', deleted: { gone: 100 }, sessions: { a: fs(10, 'a-local'), b: fs(50, 'b-local'), c: fs(5, 'c-local'), gone: fs(90, 'x') } };
const mFile = { current: 'f', deleted: { c: 6 }, sessions: { a: fs(20, 'a-file'), b: fs(40, 'b-file'), f: fs(1, 'f-file'), gone: fs(80, 'x') } };
const merged = E.mergeLibraries(mLocal, mFile);
ok('merge: newer wins per filament', ['a', 'b', 'f'].map(id => merged.sessions[id]?.name).join(), 'a-file,b-local,f-file');
ok('merge: tombstones remove older copies', ['c', 'gone'].map(id => id in merged.sessions).join(), 'false,false');
ok('merge: keeps the browser\'s open filament', merged.current, 'b');
ok('merge: falls back to the file\'s open filament', E.mergeLibraries({ current: 'c', sessions: {}, deleted: {} }, mFile).current, 'f');
ok('merge: newer edit beats an older tombstone', 'c' in E.mergeLibraries({ sessions: { c: fs(9, 'c') } }, { deleted: { c: 6 } }).sessions, true);
ok('merge: nothing on either side', JSON.stringify(E.mergeLibraries(null, null)), '{"current":null,"sessions":{},"deleted":{}}');
ok('merge: inputs untouched', [Object.keys(mLocal.sessions).length, mLocal.sessions.a.name].join(), '4,a-local');

// ---------- carry-over ----------
{
  const st = E.initAll(C);
  ok('link: VFA layer height starts at its default', st.vfa.inputs.lh, 0.2);
  E.setInput(cfg('setup'), st.setup, 'lh', 0.28, T0);
  ok('link: follows Setup layer height', [E.linkFill(C, st, T0), st.vfa.inputs.lh].join(), 'true,0.28');
  E.setInput(cfg('setup'), st.setup, 'lh', 0.16, T0); E.linkFill(C, st, T0);
  ok('link: keeps following while untouched', st.vfa.inputs.lh, 0.16);
  E.setInput(cfg('setup'), st.setup, 'lh', 5, T0); E.linkFill(C, st, T0);
  ok('link: an invalid source value is not carried', st.vfa.inputs.lh, 0.16);
  E.setInput(cfg('vfa'), st.vfa, 'lh', 0.12, T0); E.setInput(cfg('setup'), st.setup, 'lh', 0.2, T0); E.linkFill(C, st, T0);
  ok('link: a value the user typed is kept', st.vfa.inputs.lh, 0.12);
  const st2 = E.initAll(C);
  E.setInput(cfg('vfa'), st2.vfa, 'lh', 0.3, T0); E.setInput(cfg('setup'), st2.setup, 'lh', 0.24, T0); E.linkFill(C, st2, T0);
  ok('link: typed before the source was set is kept', st2.vfa.inputs.lh, 0.3);
  const st3 = E.initAll(C);
  ['start', 'step', 'h1', 'h2'].forEach((k, i) => E.setInput(cfg('vfa'), st3.vfa, k, [20, 10, 5, 8][i], T0));
  ok('link: finished step', st3.vfa.status, 'done');
  E.setInput(cfg('setup'), st3.setup, 'lh', 0.28, T0);
  ok('link: never changes a finished step', [E.linkFill(C, st3, T0), st3.vfa.inputs.lh].join(), 'false,0.2');
  ok('link: does not mark anything as edited', [st.vfa.log.length, st.vfa.editCount].join(), '0,0');
}
{
  const donor = E.initAll(C);
  E.setMethod(cfg('setup'), donor.setup, 'fast', T0);
  E.setMethod(cfg('pa'), donor.pa, 'direct', T0);
  donor.pa.methodInputs.tower = { start: 0, step: 0.002, height: 12 };
  E.setInput(cfg('mvs'), donor.mvs, 'margin', 10, T0); E.setInput(cfg('mvs'), donor.mvs, 'height', 20, T0);
  E.setMethod(cfg('shaping'), donor.shaping, 'marlin', T0);
  ['fx', 'fy', 'dx', 'dy'].forEach((k, i) => E.setInput(cfg('shaping'), donor.shaping, k, [40, 45, 0.1, 0.12][i], T0));
  E.setInput(cfg('cornering'), donor.cornering, 'v', 7, T0); // Klipper, done
  E.setInput(cfg('tolerance'), donor.tolerance, 'measXY', 99.5, T0);
  E.setInput(cfg('tolerance'), donor.tolerance, 'nomZ', 20, T0);
  E.setInput(cfg('temp'), donor.temp, 'temp', 215, T0);
  const fresh = E.seedSteps(C, E.initAll(C), donor);
  ok('seed: printer class and method choices', [fresh.setup.method, fresh.pa.method, fresh.flow.method].join(), 'fast,direct,yolo');
  ok('seed: test settings remembered', [fresh.mvs.inputs.margin, fresh.mvs.inputs.start, fresh.tolerance.inputs.nomZ].join(), '10,5,20');
  ok('seed: readings never carry', [fresh.mvs.inputs.height, fresh.temp.inputs.temp, fresh.tolerance.inputs.measXY, fresh.pa.inputs.pa].join(), ',,,');
  ok('seed: printer-level steps carried done', [fresh.shaping.status, fresh.shaping.method, fresh.shaping.inputs.fx, fresh.cornering.status, fresh.cornering.result].join(), 'done,marlin,40,done,7');
  ok('seed: unfinished printer-level step not carried', [fresh.vfa.status, fresh.vfa.result].join(), 'active,');
  ok('seed: core steps stay locked', [fresh.setup.status, fresh.mvs.status, fresh.pa.status].join(), 'active,locked,locked');
  ok('seed: remembered PA tower values for another method', E.seedSteps(C, E.initAll(C), (() => { const d = E.initAll(C); E.setInput(cfg('pa'), d.pa, 'start', 0.01, T0); return d; })()).pa.inputs.start, 0.01);
  ok('seed: no donor = unchanged', JSON.stringify(E.seedSteps(C, E.initAll(C), null)), JSON.stringify(E.initAll(C)));
  E.setInput(cfg('setup'), fresh.setup, 'lh', 0.28, T0); E.linkFill(C, fresh, T0);
  ok('seed: an unfinished VFA still follows Setup', fresh.vfa.inputs.lh, 0.28);
  const doneVfa = E.initAll(C); ['h1', 'h2'].forEach((k, i) => E.setInput(cfg('vfa'), doneVfa.vfa, k, [5, 8][i], T0));
  const f2 = E.seedSteps(C, E.initAll(C), doneVfa);
  E.setInput(cfg('setup'), f2.setup, 'lh', 0.28, T0); E.linkFill(C, f2, T0);
  ok('seed: a carried finished VFA keeps its layer height', [f2.vfa.status, f2.vfa.inputs.lh].join(), 'done,0.2');
  const sig = E.stepsSig(C, fresh);
  ok('blank: seeded and untouched is blank', E.isBlankFilament({ name: '', tags: [], steps: fresh, seedSig: sig }, C), true);
  const back2 = E.restoreAll(C, JSON.parse(JSON.stringify(fresh)), T0);
  ok('blank: seeded survives a save/restore', E.stepsSig(C, back2), sig);
  E.setInput(cfg('temp'), fresh.temp, 'temp', 220, T0);
  ok('blank: seeded then typed is not blank', E.isBlankFilament({ name: '', tags: [], steps: fresh, seedSig: sig }, C), false);
}

// ---------- Config: the field each step waits for ----------
// Every method of a step the user reads values into has an `expect` input (highlighted, gets the cursor);
// Setup (compact) fills itself in and has none. MVS has no quick fill (its margin is a setting, not a reading).
ok('expect: every non-compact method has one', C.filter(c => !c.compact).flatMap(c => c.methods.filter(m => !m.inputs.some(i => i.expect)).map(m => `${c.id}/${m.id}`)).join(), '');
ok('expect: Setup has none', cfg('setup').methods.some(m => m.inputs.some(i => i.expect)), false);
ok('expect: MVS waits for the defect height', cfg('mvs').methods[0].inputs.filter(i => i.expect).map(i => i.id).join(), 'height');
ok('MVS: no quick fill', cfg('mvs').methods[0].inputs.some(i => i.suggest), false);
// Methods with an `equation` get the calculator cell ("Calculation assisted step"); record-only ones don't.
ok('equation: the calculated methods', C.flatMap(c => c.methods.filter(m => m.equation).map(m => `${c.id}/${m.id}`)).join(),
  'mvs/default,pa/tower,flow/yolo,flow/pass1,flow/pass2,cornering/reprap,vfa/default,apa/default,tolerance/default');

// ---------- Untrusted saves: restoreAll / parseEmbedded keep only well-typed, known fields ----------
{
  const lib = (sessions, deleted = {}) => JSON.stringify({ app: 'orca-calibration-checklist', kind: 'library', version: 1, saved: 1, current: null, sessions, deleted });
  const hostile = E.parseEmbedded(lib({ __proto__: { name: 'evil' }, constructor: { name: 'c' }, ok_1: { name: 'fine' } }, { __proto__: 5 }), C, 1);
  ok('untrusted: __proto__ / constructor ids dropped', Object.keys(hostile.sessions).join(), 'ok_1');
  ok('untrusted: no prototype change', Object.getPrototypeOf(hostile.sessions) === Object.prototype && ({}).name === undefined, true);
  const bad = E.restoreAll(C, JSON.parse(JSON.stringify({ temp: {
    status: 'done', method: 'default', inputs: { temp: { x: 1 }, junk: 5 }, result: 'abc', copied: [1], manual: 'yes', editCount: -3,
    log: [{ ts: 1, field: 'temp', from: { a: 1 }, to: 220, resultFrom: null, resultTo: 220 }, 'nope', null],
    methodInputs: { default: { temp: 'x' }, ghost: { temp: 1 } }, methodResults: { default: 'y' }, extra: '<img src=x onerror=alert(1)>' } }).replace('"extra"', '"__proto__"')), T0);
  const t0 = bad.temp;
  ok('untrusted: wrong-typed input -> null', t0.inputs.temp, null);
  ok('untrusted: unknown input dropped', 'junk' in t0.inputs, false);
  ok('untrusted: non-number result -> null', [t0.result, t0.copied].join(), ',');
  ok('untrusted: flags must be booleans', t0.manual, false);
  ok('untrusted: editCount sanitized', t0.editCount, 0);
  ok('untrusted: bad log entries dropped, values typed', JSON.stringify(t0.log), '[{"ts":1,"field":"temp","from":null,"to":220,"resultFrom":null,"resultTo":220}]');
  ok('untrusted: unknown method maps dropped', Object.keys(t0.methodInputs).join() + '|' + Object.keys(t0.methodResults).join(), 'default|');
  ok('untrusted: no stray keys', Object.keys(t0).filter(k => !(k in E.initStep(cfg('temp')))).join(), '');
  ok('untrusted: state still evaluates', Number.isNaN(E.inputProgress(cfg('temp'), t0)), false);
  const big = E.restoreAll(C, { apa: { status: 'active', method: 'default', inputs: { rows: 'x'.repeat(50000) } } }, T0);
  ok('untrusted: long text capped', big.apa.inputs.rows.length, 20000);
}

console.log(`PASS ${n} checks`);

