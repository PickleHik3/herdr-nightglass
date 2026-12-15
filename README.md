# Nightglass

Two soft-card layouts for [Herdr](https://herdr.dev), in dark and light: one for the desk, one for your pocket.

![Nightglass: the desktop board and the phone inbox](docs/infographic.png)

- **Desktop:** a slim title row over the terminals (the focused pane's title and, where the app draws none, the window buttons; drag it to move the window) and a sidebar with search, a row for what needs you on any machine, the Board button (next to the agent counts), every machine and agent with a "+" for a new tab per space and a right-click tab menu, and a bottom dock with the collapse button and Settings at its left and Files and Changes at its right; and a **Board** that lays every agent out in Needs you, Working, Done and Idle, quoting the question each waiting agent asks.
- **Phone:** an inbox of the agents that need you; answer a permission prompt with one tap or open the terminal at full height.
- **One colour per machine:** a machine's glyph and colour mark it on tiles, rows and cards. Right-click a machine tile to pick one of eight.
- **One theme, dark and light:** a flush sidebar on a tinted backdrop and the terminals as soft cards; it follows the app's appearance (Settings > Look). Colour is kept for machines and agent states.

## Screens

The Board while three agents each drive an Android emulator: their cards are pinned and outlined in the emulator's colour, and a line runs from each card to its phone.

![The Board with three emulators, dark](docs/board-emulators.png)

The terminals, and the same two views in light.

<p>
<img src="docs/terminals-dark.png" width="49%" alt="Terminals, dark"> <img src="docs/terminals-light.png" width="49%" alt="Terminals, light">
</p>
<p>
<img src="docs/board-light.png" width="98.5%" alt="The Board with three emulators, light">
</p>

Up close: the sidebar with every machine, space and agent above the machine's live stats, and the lines leaving the agents' cards; the phones stream while the Board shows.

<p>
<img src="docs/board-cards.png" width="58%" alt="The sidebar and the Working column, with three agents linked to their emulators"> <img src="docs/board-phones.png" width="40%" alt="The Emulators panel: three phones, each under its line">
</p>

## Install

Inside Herdr, ask your agent:

```
Read ~/.config/herdr-app/AGENTS.md, then add this layout: herdr.dev/layouts/PickleHik3/nightglass
```

For the phone layout, use `herdr.dev/layouts/PickleHik3/nightglass-phone` instead.

To install by hand, copy the `layouts/`, `mods/` and `themes/` folders from `nightglass/` (or from `nightglass-phone/`) into `~/.config/herdr-app/`. Then run `herdr-app do layout.switch --name nightglass` (or `--name nightglass-phone`). The desktop layout loads on herdr-app 0.1.16 or newer, and the phone layout where it did before. Bare side panels, the Settings > Look options and the palette entry need 0.1.19 or newer (0.1.18 for the fade alone), and pane names need 0.1.17; on an older app they are left out and the rest works as before. One difference: older than 0.1.19 ignores `bare`, so the desktop side panel shows the Files or Changes panel's own frame inside the layout's surface. The palette entry comes with the separate `layout-cycle` mod, which the gallery folders do not include: install that mod too. Updating an older copy: copy `layouts/nightglass.json` again (or add its `board` block to your `main-stack`) to get the Board pill. From a copy with the per-machine themes, open the layout once (it stores the new theme pair by itself), then delete the old `themes/nightglass-*.json` (all but `nightglass.json` and `nightglass-light.json`) and `mods/nightglass/wallpaper.png`; your machine colours carry over.

**Usage rings (optional).** Usage rings are off by default. To show them, add `"usage": "<machine>"` to the props of the sidebar block (desktop) or the inbox block (phone), naming the machine that runs `~/.local/bin/ai-usage-tui`.

**Layout cycle.** `mods/layout-cycle/` makes `ctrl-shift-l` switch between `nightglass`, `nightglass-phone` and Herdr's `main` only. Bind it in `keys.json` with `"ctrl-shift-l": "mod.open:layout-cycle"`.

## On your phone

The phone layout was designed specifically for [Termux Launcher](https://github.com/PickleHik3/termux-launcher). Termux Launcher is based on Termux and has a built-in X11 display, which is where the Herdr desktop app's window shows up. Install the app and both layouts with [tlstore](https://github.com/PickleHik3/tlstore):

```sh
tlstore install herdr-gui herdr-nightglass
herdr-nightglass            # copy the layouts into ~/.config/herdr-app
herdr-nightglass phone      # switch to the phone layout (or: herdr-nightglass desktop)
```

Before the first start, open Settings > Linux apps > Graphics acceleration and run the benchmark once. After that, open **Herdr** from the app drawer, or run `herdr-app`. `ctrl-shift-l` switches layouts.

The store's build of Herdr also puts notifications at the top of the terminal and keeps popups inside the narrow window. Other builds show notifications in the bottom right, and popups can run past the edge.

## Browser panes for agents (terminal-browser)

With [terminal-browser](https://terminal-browser.sh), an agent in a Herdr terminal can run `terminal-browser open --split right <url>` and the browser opens as a pane beside the agent's. Two parts do this:
- `tools/herdr-tb/herdr-tb.mjs`, a small Node helper (no dependencies) that answers terminal-browser's terminal API for hc terminals. Start it where `hc` is on PATH: `node tools/herdr-tb/herdr-tb.mjs`. It listens on `$XDG_RUNTIME_DIR/herdr-tb.sock` (`HERDR_TB_SOCKET` overrides) and holds the lock `<socket>.lock` while it runs.
- The Nightglass sidebar (`mods/nightglass/tbplace.js`) gives the browser its pane. Without Nightglass the browser still runs and agents still drive it with `terminal-browser action --browser <key>`. It just has no pane.

Every terminal where agents run terminal-browser needs two variables:
```
TERMINAL_BROWSER_TERMINAL_SOCKET=$XDG_RUNTIME_DIR/herdr-tb.sock
PIXEL_SKIP_GRAPHICS_CHECK=1
```
Tests: `node scripts/check-herdr-tb.mjs` (the helper) and `node scripts/check-tbplace.mjs` (the placement).

## Emulator dock

On the Board, the same leases move the columns over for an Emulators panel (`mods/nightglass/emuboard.js`): up to three phones side by side, view-only (a click opens the agent), each linked by a line in its emulator's colour from the agent's card, which is pinned at the top of its column and outlined in that colour. The panel streams with the dock's `stream.sh` only while the Board shows, when the docks behind it pause. Test: `node scripts/check-emuboard.mjs`.

When an agent holds an android-control emulator lease (`ad`, which writes `~/.local/state/ad/leases/<slot>` on the Herdr machine named `server` or `amal-build`, whichever the app has (`LEASE_MACHINES` in `leases.js`), with `terminal=` and `terminal_core=`), the Nightglass sidebar (`mods/nightglass/emu.js`) splits an `nightglass-emu` mod pane to the right of that agent's pane. The dock (`mods/nightglass-emu/`) streams the device screens (Watch by default, Control to tap and swipe), sizes itself to the phones' width but at most 40% of the dock and the agent's pane, folds to a 52 px rail, and closes itself when the leases end. Streams run only while the dock shows. It needs `ssh amal-build` with `adb` there (`~/Android/Sdk/platform-tools/adb`), and `ffmpeg` on the machine the app runs on: the stream is decoded there, and the dock says "ffmpeg is not installed on this machine" when it is missing. The screen comes from scrcpy's server on the device, which needs `scrcpy` 4.0 or later (its server jar, `/usr/share/scrcpy/scrcpy-server`, and `scrcpy --version`) and `python3` on the lease machine, where adb runs (`scrcpy.sh` and `annexb.py`, sent inline); each frame then shows as soon as it has arrived, whole. Without them the stream falls back to `adb screenrecord`, which has no frame boundaries: the last frame of a screen change shows only when the next change starts. The office laptop's emulator (slot `office`) is reached over ssh from the app's machine by the alias `office-win` (an app running in that WSL itself, hostname `LTP-922`, uses its adb directly), with scrcpy and python3 installed in that WSL. Only leases from the `default` core count. The app's machine must be Linux (the stream starts with `setsid` and `stream.sh` uses GNU `stat`). Not built: the pop-out button and the pane-header chip (see `nightglass/RECIPE.md`). Test: `node scripts/check-emu.mjs`.

## Development

The root `layouts/`, `mods/` and `themes/` folders are the source. `nightglass/` and `nightglass-phone/` are the copies the gallery installs from, each with a `RECIPE.md` that describes the layout in full. To keep them in step:
- After any change, run `scripts/sync-gallery.sh`. `--check` reports drift.
- Run `node scripts/check-phone.mjs` to check the phone mod, and `node scripts/check-emu.mjs` for the emulator dock. `check-phone.mjs` fails if the phone mod's copies of `lib.js` and `data.js` drift from the desktop mod's.
- The dark and light palettes live in one table in `scripts/gen-themes.py`. Running it rewrites `themes/nightglass.json` and `themes/nightglass-light.json`, the `PALETTES` block of `mods/nightglass/lib.js`, and that file's copies in the phone and toast mods.

The design files are in `design/`.

MIT licence. The Board follows the idea of the `board` layout in [jkuepker/herdr-layouts](https://github.com/jkuepker/herdr-layouts) (MIT), rebuilt on Herdr's own agent states.
