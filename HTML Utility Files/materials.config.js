/**
 * @file materials.config.js
 * @brief The material speed table: baseline print speeds per material and printer class.
 *
 * Material lookup table for the Setup step: recommended baseline print speeds per material and printer
 * class, plus how a filament's material is detected (detectMaterial()). Pure data + helpers, no DOM;
 * inlined into the page (works offline, nothing is fetched). `sources` are for maintainers only: the UI
 * never shows them.
 *
 * @par How the numbers were made (researched 2026-11-07)
 * - **standard** = classic printers (bed-slingers, stock Marlin: Ender-3, Prusa MK3...). Manufacturers'
 *   data sheets give a print-speed range; each source's low and high ends are averaged, the midpoint
 *   becomes the inner-wall speed, rounded to 5 mm/s.
 * - **fast** = high-speed printers (Bambu, Klipper CoreXY...). Their data sheets give an upper limit
 *   ("< 300 mm/s"); the limits are averaged and rounded to 10 mm/s. Like Orca's own stock Bambu profiles
 *   (inner wall 300 mm/s for PLA), these are ceilings: the Max volumetric speed step caps the real speed.
 * - Other features come from the inner-wall speed with the ratios of Orca's stock
 *   `0.20mm Standard @BBL X1C` process profile (outer 200 / inner 300 / sparse infill 270 / first
 *   layer 50): outer wall = 2/3 × inner, sparse infill = 0.9 × inner (both rounded to 5), first layer =
 *   half the inner speed, capped at 20 mm/s (standard; Overture's PETG guide: 15–20) or 50 mm/s (fast;
 *   Orca X1C). A row may override `outer` / `first` where a source says so (silk: outer wall 30–60 for
 *   gloss). See #SPEED_RATIOS and setupSpeeds().
 * - Layer height 0.20 mm for every material: all sources assume a 0.4 mm nozzle.
 *
 * Where a class has no source of its own, `derived` says what it was taken from. test.js re-derives every
 * row from its `sources`, so a value and its sources can't drift apart. The sources are also listed in
 * @ref credits.
 */
const SPEED_RATIOS = { outer: 2 / 3, infill: 0.9, firstShare: 0.5, firstCap: { standard: 20, fast: 50 } };
const DEFAULT_LAYER_HEIGHT = 0.2;

const MATERIAL_SPEEDS = [
  { key: 'PLA-CF', label: 'PLA-CF', match: /\bPLA[\s-]*(CF|CARBON)/,
    standard: { inner: 50, derived: 'No classic data sheet found: PLA standard value.' },
    fast: { inner: 200 },
    sources: [
      { name: 'Bambu Lab PLA-CF store page: printing speed < 200 mm/s', url: 'https://eu.store.bambulab.com/en-sk/products/pla-cf', fast: 200 },
    ] },
  { key: 'PETG-CF', label: 'PETG-CF', match: /\bPET-?G[\s-]*(CF|CARBON)/,
    standard: { inner: 40, derived: 'No classic data sheet found: PETG standard value.' },
    fast: { inner: 200 },
    sources: [
      { name: 'Bambu PETG-CF Technical Data Sheet: < 200 mm/s', url: 'https://cdn.shopify.com/s/files/1/0380/5149/files/Bambu_PETG-CF_Technical_Data_Sheet.pdf', fast: 200 },
    ] },
  { key: 'PA', label: 'PA (nylon)', match: /\b(PA\d*|PAHT|PPA|COPA|NYLON|POLYAMIDE)\b/,
    standard: { inner: 45 }, // lows 30,30,40,30,30 -> 32; highs 60,60,60,50,60 -> 58; mid 45
    fast: { inner: 100 },
    sources: [
      { name: 'Polymaker PolyMide CoPA TDS: 30–60 mm/s', url: 'https://plahunter.pages.dev/data-sheets/polymaker/nylon-polymide-copa', standard: [30, 60] },
      { name: 'Polymaker PolyMide PA6-GF TDS V5.1: 30–60 mm/s', url: 'https://cdn.shopify.com/s/files/1/0548/7299/7945/files/PolyMide_PA6_GF_TDS_V5.1.pdf', standard: [30, 60] },
      { name: '3D Meta PA Nylon TDS: 40–60 mm/s', url: 'https://cdn.shopify.com/s/files/1/0763/2263/6060/files/PA_Nylon_Technical_Data_Sheet_v1.pdf', standard: [40, 60] },
      { name: 'Overture Nylon TDS: 30–50 mm/s', url: 'https://cdn.shopify.com/s/files/1/0207/3624/5824/files/OVERTURE_NYLON_TDS_EN.pdf', standard: [30, 50] },
      { name: 'BASF Ultrafuse PA6 (MatterHackers): 30–60 mm/s', url: 'https://www.matterhackers.com/store/l/basf-natural-ultrafuse-pa-nylon-filament-075kg/', standard: [30, 60] },
      { name: 'Bambu PA6-CF Technical Data Sheet: < 100 mm/s', url: 'https://polyalkemi.no/wp-content/uploads/2024/01/Bambu_PA6-CF_Technical_Data_Sheet-v2.pdf', fast: 100 },
    ] },
  { key: 'PC', label: 'PC', match: /\b(PC|POLYCARBONATE)\b/,
    standard: { inner: 50 }, // lows 30,30 -> 30; highs 50,90 -> 70; mid 50
    fast: { inner: 250 }, // 300, 200 -> 250. Thin: no Bambu PC data sheet found; PC is usually printed well below this.
    sources: [
      { name: 'Polymaker PolyMax PC (MatterHackers spec): 30–50 mm/s', url: 'https://www.matterhackers.com/store/l/polymaker-polymax-pc-filament-075kg/sk/M9HEU9J5', standard: [30, 50] },
      { name: 'Polymaker PC User Guide v3.0: 30–90 mm/s depending on printer', url: 'https://cdn.shopify.com/s/files/1/0603/6609/files/Polymaker-PC-User-Guide-v3.0.pdf', standard: [30, 90] },
      { name: 'All3DP on Bambu Lab PC: < 300 mm/s (advertised)', url: 'https://all3dp.com/2/polycarbonate-pc-filament-explained-and-compared/', fast: 300 },
      { name: 'Polymaker PolyMax PC-FR TDS V5.4: 50–200 mm/s', url: 'https://cdn.shopify.com/s/files/1/0672/7306/4714/files/PolyMax_PC_FR_TDS_EN_V5.4.pdf', fast: 200 },
    ] },
  { key: 'PHA', label: 'PHA', match: /^(?!.*PLA\s*\/\s*PHA).*\b(ALL)?PHA\b/, // not a PLA/PHA blend: that's PLA-like (colorFabb: 40–100) and goes to the PLA row
    standard: { inner: 60 }, // 40–80 -> 60
    fast: { inner: 200 }, // TerraForm max 200 (its max volumetric speed is 6 mm³/s, so the MVS step will cap it hard)
    sources: [
      { name: 'colorFabb allPHA (advice quoted on the Prusa forum; guide citing TDS v1.0): 40–80 mm/s', url: 'https://forum.prusa3d.com/forum/prusaslicer/converting-colorfabb-print-specifications-for-prusaslicer', standard: [40, 80] },
      { name: 'Layer Line TerraForm PHA: 20–200 mm/s, max volumetric 6 mm³/s', url: 'https://hartsmartproducts.com/products/layer-line-filament-terraform-pha-filament', fast: 200 },
    ] },
  { key: 'SILK', label: 'Silk PLA', match: /\bSILK\b/,
    standard: { inner: 60 }, // lows 40,40,40,30,50 -> 40; highs 60,60,100,70,100 -> 78; mid 59
    fast: { inner: 250, outer: 45 }, // outer wall: Bambu wiki 30–60 for gloss
    sources: [
      { name: 'Bambu Lab wiki, Printing with silk filaments: most makers 40–60 mm/s; outer wall 30–60', url: 'https://wiki.bambulab.com/en/x1/manual/printing-with-silk-filaments', standard: [40, 60] },
      { name: 'Polymaker PolyLite Silk PLA (retailer copy of settings): 40–60 mm/s', url: 'https://risingsunfpv.com.au/products/polymaker-polylite-silk-pla-1kg-1-75mm-filament', standard: [40, 60] },
      { name: 'eSUN PLA Silk: 40–100 mm/s', url: 'https://plahunter.pages.dev/data-sheets/esun/pla-pla-silk', standard: [40, 100] },
      { name: 'Kingroon PLA Silk TDS v1.0: 30–70 mm/s', url: 'https://wiki.kingroon.com/kingroon_pla_silk_technical_data_sheet_v1.0.pdf', standard: [30, 70] },
      { name: 'Sunlu Silk PLA: 50–100 mm/s', url: 'https://3dsearch.app/filaments/silk-pla', standard: [50, 100] },
      { name: 'Bambu PLA Silk Dual Color TDS: < 250 mm/s', url: 'https://cdn.shopify.com/s/files/1/0584/7236/6216/files/Bambu_PLA_Silk_Dual_Color_Technical_Data_Sheet.pdf', fast: 250 },
    ] },
  { key: 'PLA+', label: 'PLA+', match: /\bPLA\s*(\+|PLUS\b|PRO\b)|\bSUPER\s*PLA\b|\bPLA\s*TOUGH\b/,
    standard: { inner: 60 }, // lows 40,40 -> 40; highs 100,65 -> 82.5; mid 61
    fast: { inner: 300 },
    sources: [
      { name: 'eSUN PLA+ TDS (via filamentsettings): 40–100 mm/s', url: 'https://filamentsettings.pages.dev/filament/esun-pla-plus/', standard: [40, 100] },
      { name: 'Overture Super PLA+ TDS: 40–65 mm/s', url: 'https://cdn.shopify.com/s/files/1/0207/3624/5824/files/OVERTURE_SUPER_PLA__TDS_EN.pdf', standard: [40, 65] },
      { name: 'eSUN PLA+ (3D Printing Canada, citing eSUN): up to 300 mm/s', url: 'https://3dprintingcanada.com/products/red-esun-pla-filament-1-75mm-1kg', fast: 300 },
    ] },
  { key: 'PETG', label: 'PETG', match: /\bPET-?G\b|\bPCTG\b/,
    standard: { inner: 40 }, // 30–50, 30–50 -> 40
    fast: { inner: 270 }, // 300, 200, 300 -> 267
    sources: [
      { name: 'Polymaker PolyLite PETG TDS V5.2: 30–50 mm/s', url: 'https://cdn.shopify.com/s/files/1/0789/2979/files/PolyLite_PETG_TDS_V5.2.pdf', standard: [30, 50] },
      { name: 'Overture PETG print settings guide: 30–50 mm/s, first layer 15–20 mm/s', url: 'https://overture3d.com/blogs/overture-blogs/petg-print-settings-guide', standard: [30, 50] },
      { name: 'Bambu PETG HF TDS: < 300 mm/s', url: 'https://shop3duniverse.com/collections/bambu-lab-products/products/bambu-lab-petg-hf-1-75mm-1kg', fast: 300 },
      { name: 'Bambu PETG Basic: ~200 mm/s', url: 'https://www.matterhackers.com/store/l/bambu-lab-petg-basic-filament-175mm-1kg/sk/M1QQR3Y0', fast: 200 },
      { name: 'Overture PETG TDS V5.2: < 300 mm/s', url: 'https://overture3d.com/cdn/shop/files/OVERTURE_PETG_TDS_EN_V5.2.pdf', fast: 300 },
    ] },
  { key: 'ASA', label: 'ASA', match: /\bASA\b/,
    standard: { inner: 40 }, // 30–50
    fast: { inner: 250 },
    sources: [
      { name: 'Polymaker PolyLite ASA TDS V5.1: 30–50 mm/s', url: 'https://cdn.shopify.com/s/files/1/0603/6609/files/PolyLite_ASA_TDS_V5.1.pdf', standard: [30, 50] },
      { name: 'Bambu ASA Technical Data Sheet V3.0: < 250 mm/s', url: 'https://polyalkemi.no/wp-content/uploads/2024/01/Bambu_ASA_Technical_Data_Sheet.pdf', fast: 250 },
    ] },
  { key: 'ABS', label: 'ABS', match: /\bABS\b/,
    standard: { inner: 40 }, // 30–50
    fast: { inner: 300 },
    sources: [
      { name: 'Polymaker PolyLite ABS TDS V5.2: 30–50 mm/s', url: 'https://cdn.shopify.com/s/files/1/0789/2979/files/PolyLite_ABS_TDS_V5.2.pdf', standard: [30, 50] },
      { name: 'Bambu ABS (filament2print spec page): < 300 mm/s', url: 'https://filament2print.com/en/abs/3607-abs-bambu-lab.html', fast: 300 },
    ] },
  { key: 'TPU', label: 'TPU', match: /\b(TPU|TPE|FLEX\w*)\b/,
    standard: { inner: 30, first: 15 }, // lows 20,15,20,20 -> 18.75; highs 40,40,40,50 -> 42.5; mid 30.6
    fast: { inner: 80, first: 20 }, // Bambu TPU 95A < 80 (the HF version is rated < 200). First layer kept slow for flexibles.
    sources: [
      { name: 'Polymaker PolyFlex TPU95 (via filamentsettings): 20–40 mm/s', url: 'https://filamentsettings.pages.dev/filament/polymaker-polyflex-tpu95/', standard: [20, 40] },
      { name: 'BASF Ultrafuse TPU 95A TDS: 15–40 mm/s', url: 'https://cdn.shopify.com/s/files/1/0264/8791/4555/files/Ultrafuse_TPU_95A_TDS_EN_v1.0.pdf', standard: [15, 40] },
      { name: 'Overture TPU TDS v5.1: 20–40 mm/s', url: 'https://attachments.gorgias.help/qgaXzxaEa0NxvDWO/hc/MdAV17qLJw2ZWgaX/2024080907-06af96df-6433-4df2-8ec5-134b9c8672e9-overture_tpu_tds_en_v5.1.pdf', standard: [20, 40] },
      { name: 'eSUN eTPU-95A: 20–50 mm/s', url: 'https://plahunter.pages.dev/data-sheets/esun/tpu-etpu-95a', standard: [20, 50] },
      { name: 'Bambu TPU 95A Technical Data Sheet: < 80 mm/s', url: 'https://cdn.shopify.com/s/files/1/0645/5876/0155/files/Bambu_TPU_95A_Technical_Data_Sheet.pdf', fast: 80 },
    ] },
  { key: 'PLA', label: 'PLA', match: /\bPLA\b/, // also matte PLA, PLA Basic and PLA/PHA blends
    standard: { inner: 50 }, // lows 40,30 -> 35; highs 60,70 -> 65; mid 50
    fast: { inner: 270 }, // 300, 200, 300 -> 267
    sources: [
      { name: 'Polymaker PolyLite PLA (MatterHackers spec sheet): 40–60 mm/s', url: 'https://www.matterhackers.com/store/l/polymaker-polylite-pla-3d-printer-filament', standard: [40, 60] },
      { name: 'Overture filament comparison (standard PLA): ~30–70 mm/s', url: 'https://overture3d.com/pages/compare-filaments', standard: [30, 70] },
      { name: 'Bambu PLA Basic Technical Data Sheet: < 300 mm/s', url: 'https://cdn.shopify.com/s/files/1/0380/5149/files/Bambu_PLA_Basic_Technical_Data_Sheet.pdf', fast: 300 },
      { name: 'Polymaker PolyLite PLA TDS (wiki): 50–200 mm/s', url: 'https://wiki.polymaker.com/polymaker-products/more-about-our-products/documents/technical-data-sheets/pla/polylite-tm-pla', fast: 200 },
      { name: 'Bambu PLA Matte TDS: < 300 mm/s', url: 'https://stemfinity.com/products/bambu-lab-pla-matte', fast: 300 },
    ] },
];

const materialByKey = key => MATERIAL_SPEEDS.find(m => m.key === key) || null;

/** Which material is this filament? Tags first (in tag order), then the name. Rows are tried in table order,
 *  so specific rows (PLA-CF, silk, PLA+) win over the plain ones. Returns { key, label, from: 'tag'|'name', text }. */
function detectMaterial(tags, name) {
  const test = (text, from) => {
    const t = String(text || '').toUpperCase();
    const row = MATERIAL_SPEEDS.find(m => m.match.test(t));
    return row ? { key: row.key, label: row.label, from, text } : null;
  };
  for (const tag of tags || []) { const hit = test(tag, 'tag'); if (hit) return hit; }
  return test(name, 'name');
}

/** Setup values for a material and printer class ('standard' | 'fast'). */
function setupSpeeds(key, cls) {
  const row = materialByKey(key);
  if (!row || !row[cls]) return null;
  const c = row[cls], r5 = x => Math.round(x / 5) * 5;
  return {
    lh: row.layerHeight ?? DEFAULT_LAYER_HEIGHT,
    first: c.first ?? Math.min(SPEED_RATIOS.firstCap[cls], r5(c.inner * SPEED_RATIOS.firstShare)),
    outer: c.outer ?? r5(c.inner * SPEED_RATIOS.outer),
    inner: c.inner,
    infill: r5(c.inner * SPEED_RATIOS.infill),
  };
}

if (typeof module !== 'undefined') module.exports = { MATERIAL_SPEEDS, SPEED_RATIOS, detectMaterial, setupSpeeds, materialByKey };
