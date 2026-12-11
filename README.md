# UMBRAVOX community themes

Themes people have shared for [UMBRAVOX](https://github.com/Em3ritus/umbravox), a passive, receive-only wardriver.
The gallery is at <https://em3ritus.github.io/umbravox-community-themes/>.

A theme changes how the device looks. It is data only. It cannot run code, and it cannot make the device transmit.
The gallery holds two kinds:

- **1.x packs** (both boards): colours, a centre picture, an optional radar clip and optional alert sounds.
- **2.0 themes** (Waveshare 3.5" with UMBRAVOX 2.0, marked "2.0 · Waveshare"): every screen rebuilt as blocks, with
  their own pictures, fonts and alert videos ([the format](https://github.com/Em3ritus/umbravox/blob/main/docs/v2/format.md)).

## Use a theme

Open the gallery, pick a theme and press **Open in designer** (1.x) or **Open in editor** (2.0). The designer or
editor loads it so you can change it, download it, or install it on your SD card or over USB. A 2.0 card shows the
Scan screen; **Screens** opens the others, and **Download zip** gives the theme as it is.

## Share a theme

1. Make the theme in the [designer](https://em3ritus.github.io/umbravox/designer/) (1.x) or the
   [2.0 editor](https://em3ritus.github.io/umbravox/designer/v2/) and press **Share...** (1.x) or **Share** (2.0).
2. It saves the theme as a zip and opens the submission form here, filled in. You need a GitHub account.
3. Drag the zip into the form, tick both boxes and submit.

Automatic checks reply on your submission within a few minutes. They use the device's own loader and drawing code, so
a theme the device would refuse, or (2.0) a screen too slow for the device, is turned away with one line saying why.
If the checks pass, a maintainer reviews it; it appears in the gallery once approved. Read the
[content rules](CONTENT-RULES.md) first.

A 2.0 theme is checked and drawn under the palette chosen in the form (UMBRAVOX if none). A theme opened from the
gallery must get a new name before it is shared, and the names of the built-in and example themes are taken.

## How it works

| Path | What it is |
| --- | --- |
| `themes/<folder>/` | An approved theme as the designer wrote it (a 2.0 theme with its `screens/`, `sets/`, `art/`, `fonts/`, `video/`), plus `meta.json` (who submitted it and when; the palette for 2.0). |
| `previews/<folder>/` | Pictures drawn by the device's own drawing code: `cyd.png` and `waveshare.png` for 1.x, `<screen id>.png` for every screen of a 2.0 theme. |
| `site/` | The gallery page. |
| `scripts/` | Reading a submission, unpacking its zip under strict limits, checking a 2.0 theme (`check-v2.mjs`), building the gallery's `index.json`. |
| `.github/workflows/` | The checks on a submission, and publishing the site. |
| `FIRMWARE_PIN` | The UMBRAVOX release the theme loader and the drawing code are taken from. 2.0 themes are accepted once it names a 2.0 release; until then they are refused politely. |

Tests: `npm test` (Node 22, no dependencies). The 2.0 check tests need a firmware checkout with the designer built
(`tools/build-designer-wasm.sh`): `UMBRAVOX_FW=<checkout> npm test`. Without it they are skipped, and say so.

## Remove a theme

Delete `themes/<folder>/` and `previews/<folder>/` and push. The site is rebuilt without it.
