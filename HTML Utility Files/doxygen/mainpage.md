Calibration Companion {#mainpage}
=====================

A checklist and calculator that goes alongside OrcaSlicer's filament calibration. For each step you enter
what you read off the calibration print, and the page works out the setting to type into Orca, with a
Copy Setting button. It is **one self-contained HTML file** (`calibration-companion.html`) that works
offline: the fonts, icons and Material Web components are all embedded.

These pages are generated from the source comments by Doxygen. The sources and the people the project
learned from are listed in @ref credits.

A note from the creator {#creator_note}
-----------------------

Hello, and thank you for checking out my project.  Please understand, I am not a developer. However I tried
my best and wanted to make these notes for those who want to understand the backend of how this utility
"ticks".  This is a project I made for myself, but decided to share.  Feel free to iterate and fork off or
whatever you lovely developers do. Enjoy!<br>- GingerBeardMan

If you'd like to support my work, you can find me on [Ko-fi](https://ko-fi.com/gingerbeardmanbuilds).

How it is built
---------------

`calibration-companion.html` is generated, so edit the sources in `HTML Utility Files/`, not that file.
`build.ps1` (PowerShell, no Node needed) inlines them verbatim into template.html:

| Source | Role |
|---|---|
| materials.config.js | the material speed table for the Setup step, and material detection |
| steps.config.js | every calibration step as data: inputs, methods, formulas, warnings |
| engine.js | the state machine and maths; no DOM, so test.js runs it under Node |
| app.js | the user interface: renders the steps with Material Web and keeps them in step with the engine |
| app.css | the look: cassette-futurism on Material Web, two dark colourways |
| template.html | the page skeleton, the embedded save slot, and the credits |
| material.entry.js | which Material Web components are bundled (`npm run bundle:material`) |
| doxygen/ | these docs: the Doxyfile, an input filter for JS/CSS/HTML, this main page and the docs' stylesheet |

The build also embeds the fonts as base64 and turns `assets/icons/*.svg` into the `ICONS` table that
app.js's icon() reads.

How the pieces talk
-------------------

1. A step is described once, as data, in #CALIBRATION_STEPS (steps.config.js). The UI renders from that
   array, so adding a step is a data-only change.
2. The engine keeps one state object per step and changes it only through its transitions: setInput(),
   toggleCheck(), skip(), reopen(), setMethod(), tick(). It never touches the DOM or reads the clock
   (the caller passes `now`), which is why test.js can check every rule under Node.
3. app.js turns user input into engine calls and then calls update(), the single render pipeline: carry
   values between steps, reveal the next step, render every view, save, auto-advance.

Building, testing and publishing {#commands}
--------------------------------

| What | Command | Needs |
|---|---|---|
| Build the page | `powershell -ExecutionPolicy Bypass -File "HTML Utility Files\build.ps1"` | PowerShell (Windows PowerShell 5.1 or PowerShell 7) |
| Run the engine checks | `node "HTML Utility Files/test.js"` | Node.js |
| Re-bundle Material Web, then build | `npm ci`, then `npm run build` | Node.js |
| Generate these docs | double-click `Generate docs.bat` in the project folder (or run `HTML Utility Files\doxygen\docs.ps1`) | Doxygen 1.18, Node.js |

- No Node? The build also writes `HTML Utility Files/test-runner.html`; open it in a browser to run the same
  checks.
- Re-bundling is only needed after changing material.entry.js or the npm dependencies; the bundle
  (`HTML Utility Files/vendor/material-web.js`) is committed.
- docs.ps1 finds Node and Doxygen on your PATH, or portable copies unzipped into `.tools\node` and
  `.tools\doxygen` (git-ignored). The docs land in `docs/html/index.html`.

**Publishing** (GitHub, for maintainers):

- **GitHub Pages:** in the repository's Settings > Pages, set Source to "GitHub Actions". Every push to
  `main` then runs the checks, builds these docs and publishes the page and the docs
  (`.github/workflows/pages.yml`).
- **Releases:** push a version tag (`git tag v1.0.0`, then `git push origin v1.0.0`) to create a GitHub
  Release with calibration-companion.html attached (`.github/workflows/release.yml`). The tag also becomes
  the version in these docs' header.

Design Direction {#design_rules}
--------------------------

I designed this in inspiration from a few areas of personal interest:

- Movies akin to Blade Runner, BR 2049, Alien/Aliens, and other 80s-90s science fiction prior to flat panel screens and LED backlights.
- Cassette Futurism: a modern term for the general look of what I described above and Sony's incredible design language of that era  
- Cyber Decks: This project is in part due to me wanting to build one particularly for calibrations with NC manufacturing machines benefiting operators and programmers.
- Cyberpunk: The game, the aesthetic associated with it, and the general ethos
- Fallout PIP-Boy
- The Rolodex inspired UI interactions in the TV show Severance
- Mechs and their dashboards
- Making tech fun and for the enjoyment of it

The studies and maps saved along the way are on @ref design_notes.


Frame-Break follows [cassette](https://github.com/fraawlen/cassette): labels "break out" of a panel by
attaching to its frame line instead of floating inside it. When a panel holds more than one kind of
information:

- **R1** one datum per frame: the main value, big, inside.
- **R2** attach, don't float: cells share the frame line, with no gaps, overlaps or shadows.
- **R3** corners have jobs: top-left identity / selector, bottom-right children / tags / actions,
  top-right (outside, unboxed) status / meta, bottom-left usually empty.
- **R4** a filled cell marks the current or primary one, one per group.
- **R5** boxed = addressable / pressable, bare text = information only.
- **R6** at most two attached groups per frame, plus unboxed meta.

Writing doc comments
--------------------

The comments explain what each piece does and why it is built that way. They don't record revision history
(that lives in git). In the JavaScript:

- **File header**: a `/** @file name.js @brief … */` block with a map of the file's sections.
- **Sections**: a rule `// ---------- Title ----------` at the top level. The docs show it as a member
  group with the same title.
- **Before a top-level function or constant**: a `/** … */` block. Its first sentence is the brief
  description (`JAVADOC_AUTOBRIEF`). Add `@param name text` and `@return text` where the arguments aren't
  obvious; Doxygen checks that the names match the real parameters. Editors such as VS Code show these
  JSDoc-style blocks on hover too.
- **After a declaration, on the same line**: `/**< … */`.
- Comments inside function bodies stay plain `//`. They explain the code where it stands, and Doxygen
  ignores them.
- Doxygen reads `@word` and `\word` as commands, so put package names and the like in backticks
  (`` `@material/web` ``). Write `<md-icon>`-style element names in backticks too, or Doxygen takes them
  for HTML.

Doxygen can't parse JavaScript, CSS or the HTML template, so the Doxyfile runs them through
doxygen/doxy-filter.js. The filter presents each one as C++ while keeping its line numbers; its own page
explains the rules. Only the top level is documented: in app.js that is everything directly inside its
wrapping function.

These pages wear the page's own look: doxygen/cassette.css (the Doxyfile's HTML_EXTRA_STYLESHEET) restyles
Doxygen's output in the Ember palette with square frames, and HTML_EXTRA_FILES copies in the same IBM Plex Mono
and Share Tech Mono files the page embeds. Doxygen bakes its own colours into its stylesheets, so the file
overrides them rule by rule, grouped by the part of the page they style.
