/**
 * @file material.entry.js
 * @brief Material Web entry point: the `md-*` components the page uses, and nothing else.
 *
 * `npm run bundle:material` bundles this (plus Lit) into `vendor/material-web.js`, which build.ps1
 * inlines into the single HTML file.
 *
 * Only components that app.js or template.html actually create are registered; each line says where it
 * is used. Shared internals (field, ripple, focus ring, elevation, menu surface) are pulled in by the
 * components that need them, whether or not they're listed here.
 *
 * @par Adding a component
 * Import it here (`@material/web/<folder>/<name>.js`, the same path as in material-web's docs), re-run
 * `npm run build` (with Node on PATH, see README.md), then use the `md-*` element in app.js.
 * `@material/web` 2.5.0 is in maintenance mode, so its component list won't grow. Rough per-component
 * sizes are in material-web's `docs/size.md`.
 */

// ---- components ----
import '@material/web/button/filled-button.js';        // Copy Setting, Looks good, Copy all results
import '@material/web/button/filled-tonal-button.js';  // Skip, Reopen, + Tag (Setup step)
import '@material/web/button/text-button.js';          // dialog actions, the extra Copy buttons
import '@material/web/checkbox/checkbox.js';           // a step's done box
import '@material/web/chips/assist-chip.js';           // Orca wiki link, carried-forward results
import '@material/web/chips/chip-set.js';              // groups of the chips around it
import '@material/web/chips/input-chip.js';            // filament tags in the Tags dialog
import '@material/web/chips/suggestion-chip.js';       // quick-fill values, material tags in the Tags dialog
import '@material/web/dialog/dialog.js';               // confirmations, help, export / import, library, Tags
import '@material/web/divider/divider.js';             // menu separators, library rows, summary
import '@material/web/elevation/elevation.js';         // the snackbar's shadow
import '@material/web/focus/md-focus-ring.js';         // focus rings on the custom cells (tabs, selector, tags)
import '@material/web/icon/icon.js';                   // every icon (inline SVGs from ICONS)
import '@material/web/iconbutton/icon-button.js';      // ⋮ menus, save, library row actions (also as a toggle)
import '@material/web/list/list.js';                   // the library and a step's change log
import '@material/web/list/list-item.js';
import '@material/web/menu/menu.js';                   // step ⋮ menu, filament ⋮ menu, filament selector
import '@material/web/menu/menu-item.js';
import '@material/web/progress/circular-progress.js';  // progress ring per library row
import '@material/web/progress/linear-progress.js';    // the filament gauge
import '@material/web/ripple/ripple.js';               // press feedback on the custom cells
import '@material/web/switch/switch.js';               // "Include change history", "Show step help text"
import '@material/web/textfield/outlined-text-field.js'; // every input field and text area

// ---- labs (experimental; the package is in maintenance mode, so these may never stabilize) ----
import '@material/web/labs/badge/badge.js';            // dot on a step number: result changed since copied
import '@material/web/labs/card/elevated-card.js';     // the step cards
import '@material/web/labs/card/filled-card.js';       // the filament and summary cards
import '@material/web/labs/segmentedbutton/outlined-segmented-button.js';       // method pickers
import '@material/web/labs/segmentedbuttonset/outlined-segmented-button-set.js';

// ---- typography: global .md-typescale-<scale>-<size> classes (e.g. md-typescale-body-medium) ----
import { styles as typescaleStyles } from '@material/web/typography/md-typescale-styles.js';
document.adoptedStyleSheets.push(typescaleStyles.styleSheet);
