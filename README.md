# Calibration Companion

A checklist and calculator that goes alongside [OrcaSlicer](https://github.com/OrcaSlicer/OrcaSlicer)'s
filament calibration. For each step you enter what you read off the calibration print, and the page works
out the setting to type into Orca, with a **Copy Setting** button.

It is **one self-contained HTML file** that works offline: fonts, icons and components are all embedded,
and it makes no network requests.

**[Use it in your browser](https://ging3rb3ardman.github.io/Calibration-Companion/)** · **[Documentation](https://ging3rb3ardman.github.io/Calibration-Companion/docs/)** · **[Download the HTML file](../../releases/latest/download/calibration-companion.html)**

<p align="center">
  <img src="screenshots/checklist.png" width="640" alt="Calibration Companion: a filament named Polymaker PETG Black with three of six steps done. The open step, Max volumetric speed, shows its inputs and the calculated result, 11.9 mm³/s, with a Copy Setting button. The other steps are folded above and below it.">
</p>

## Use it

- **Open it online:** <https://ging3rb3ardman.github.io/Calibration-Companion/>
- **Or download it:** grab `calibration-companion.html` from the latest
  [release](../../releases/latest) (or from this repository) and open it in any modern browser.

What it covers, in the order of the current Orca wiki:

1. **Setup**: speeds and layer height, filled in from a material table (PLA, PETG, ABS, ASA, TPU, PA, PC
   and more), for standard or high-speed printers.
2. **Temperature**, 3. **Max volumetric speed**, 4. **Pressure advance**, 5. **Flow ratio** (YOLO, or the
   legacy Pass 1 / Pass 2), 6. **Retraction**.
7. Optional, printer-level: cornering, input shaping, VFA, adaptive pressure advance, tolerance and
   shrinkage (with G-code for Klipper, Marlin and RepRapFirmware where it applies).

Each filament keeps its own checklist, with tags, a change history and a copyable summary.

The steps sit on a **tread**: the open step stays in a fixed frame in the middle, and the others fold
away above and below it. Scroll, use Page Up / Page Down, or drag on a touch screen to turn it.

<p align="center">
  <img src="screenshots/tread.gif" width="560" alt="Animation: scrolling turns the tread. Each step slides into the centre frame and opens while the others fold away, first down to the optional steps, then back up to Setup.">
</p>

### Where your data lives

Everything stays on your device:

- Filaments are saved in the browser's local storage, per browser and per site.
- **Export / Import** moves one filament as a small `.json` file.
- **Save to file** (Chrome / Edge) writes your filaments into the HTML file itself and keeps it updated,
  so the same file carries them to another computer (for example through a synced folder). Other
  browsers download an updated copy instead.

## Build from source

`calibration-companion.html` is built from the sources in `HTML Utility Files/`. Edit those, then run:

```powershell
powershell -ExecutionPolicy Bypass -File "HTML Utility Files\build.ps1"
```

That needs only PowerShell. Tests, re-bundling, generating the docs and publishing are covered in the
[documentation](https://ging3rb3ardman.github.io/Calibration-Companion/docs/index.html#commands).

## Documentation

The [developer docs](https://ging3rb3ardman.github.io/Calibration-Companion/docs/) are generated from the source comments with Doxygen: how the page is put
together, every function in the engine and the app, the design direction, and the **References & credits**
page (the Orca wiki pages, firmware docs and material data sheets the formulas and tables come from).

## Credits and licence

Made by GingerBeardMan, written with Claude (Anthropic) in Claude Code. The calibration method follows the
[OrcaSlicer wiki](https://www.orcaslicer.com/wiki/); the full list of sources is on the
References & credits page of the docs.

Released under the [MIT License](LICENSE). The embedded components keep their own licences: Material Web
and Material Symbols (Apache 2.0), Lit (BSD 3-Clause), IBM Plex Mono and Share Tech Mono (SIL OFL 1.1).

## Support me

If Calibration Companion saved you some filament (or some swearing), you can buy me a coffee on
[Ko-fi](https://ko-fi.com/gingerbeardmanbuilds). Thank you!
