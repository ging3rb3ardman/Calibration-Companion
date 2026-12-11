Design & development notes {#design_notes}
==========================

Studies and maps saved along the way, from the folder `Design & Development Notes/` at the project root.
They show how the look was chosen and what each part of the screen is called in the code. They are
snapshots of their day: the app has moved on in places, and @ref design_rules has the rules that stuck.

The pages are shown live below. Each opens on its own too, which suits the UI map best (it has room for
its labels at 1240px and wider).

@note The docs build copies the folder into `docs/html/notes/` (docs.ps1 and the Pages workflow). To add a
note, put it in the folder and give it a section here.

@htmlonly
<script>
  // Grow each note's frame to the height of its page, so the docs page scrolls instead of the frame.
  // Browsers that keep the framed page private (Chrome on file://) leave the frame at its CSS height.
  function ccFitNote(frame) {
    var fit = function () {
      try {
        // The body's height, not the document's: the document is never shorter than the frame, so it
        // couldn't shrink again when a wider window makes the page shorter.
        var body = frame.contentDocument.body, cs = getComputedStyle(body);
        frame.style.height = Math.ceil(body.getBoundingClientRect().height
          + parseFloat(cs.marginTop) + parseFloat(cs.marginBottom)) + 'px';
      } catch (e) { /* not readable here: keep the fixed height */ }
    };
    fit();
    try {
      new ResizeObserver(fit).observe(frame.contentDocument.body);
    } catch (e) { /* as above */ }
  }
</script>
@endhtmlonly

UI map: code names on screen {#note_ui_map}
----------------------------

Every part of the screen with the name it has in app.js and app.css, numbered on a capture of the app,
then the calculator panel, the cell kit and the colour roles.

@htmlonly
<p class="note-open"><a href="notes/Calibration%20Companion%20UI%20Map/index.html" target="_blank" rel="noopener">Open the UI map on its own page</a></p>
<iframe class="note-frame" title="UI map: code names on screen" loading="lazy" onload="ccFitNote(this)"
  src="notes/Calibration%20Companion%20UI%20Map/index.html"></iframe>
@endhtmlonly

Tinted Cassette colourways {#note_colourways}
--------------------------

The palette study the two colourways came from: Ember and Phosphor (plus Signal, not taken up), each
tried on the same mid-session screen, with their colour roles and a contrast check.

@htmlonly
<p class="note-open"><a href="notes/Tinted%20Cassette%20Colorways.html" target="_blank" rel="noopener">Open the colourways study on its own page</a></p>
<iframe class="note-frame" title="Tinted Cassette colourways" loading="lazy" onload="ccFitNote(this)"
  src="notes/Tinted%20Cassette%20Colorways.html"></iframe>
@endhtmlonly

Frame-break design study (PDF) {#note_frame_break}
------------------------------

The mockups behind the frame-break rules: header, filament panel and step slot layouts side by side.

@htmlonly
<p class="note-open"><a href="notes/Frame-Break-Design-Study.pdf" target="_blank" rel="noopener">Open the frame-break study (PDF)</a></p>
@endhtmlonly
