# Nightglass: setup guide for agents

For an agent setting up Nightglass for its person: what to install, the steps, and when each one is done. The Herdr home is `~/.config/herdr-app` (`$XDG_CONFIG_HOME/herdr-app` when that is set, or `$HERDR_APP_HOME`), and the app reloads its files there within a second. Run the `herdr-app` commands on the machine the window runs on.

| The person wants | Go to |
|---|---|
| the desktop layout, or the phone layout on a desktop app | [Install](#install) |
| Herdr on an Android phone (Termux Launcher) | [Phone](#phone) |
| a see-through, blurred window | [Glass](#glass) |
| Claude Code / Codex usage rings in the sidebar | [Usage rings](#usage-rings) |
| `ctrl-shift-l` to cycle the Nightglass layouts | [Layout cycle](#layout-cycle) |
| a browser pane next to an agent | [Browser panes](#browser-panes) |
| emulator screens next to an agent | [Emulator dock](#emulator-dock) |
| to change Nightglass itself | [Develop](#develop) |

## Install

1. **Check the version** with `herdr-app --version`. You need 0.1.16 or newer for the desktop layout; the phone layout has no minimum. Some features need a newer app and are skipped on an older one, while the rest still works:

   | Feature | Needs |
   |---|---|
   | Pane names | 0.1.17 |
   | Panel fade | 0.1.18 |
   | Bare side panels, the Settings > Look options, the palette entry | 0.1.19 |

   Done when you know which of these the person's app has.
2. **Disclose.** Tell the person what the mod runs and reads before you copy anything. The *Tell the person before installing* lines in `nightglass/RECIPE.md` list it: git, sh and `hc` on every connected machine. The layout itself uses no network; the usage rings, if the person turns them on later, do. Done when the person agrees.
3. **Copy.** Pick one way:
   - Gallery: follow `~/.config/herdr-app/AGENTS.md` with `herdr.dev/layouts/PickleHik3/nightglass` (or `.../nightglass-phone`).
   - From this repo: copy `nightglass/layouts`, `nightglass/mods` and `nightglass/themes` (or the same three from `nightglass-phone/`) into the Herdr home.
4. **Switch** with `herdr-app do layout.switch --name nightglass` (or `--name nightglass-phone`). Done when the window shows the sidebar with the machine headings and a **Board** button, and the Herdr home has no `layout.error` file.

**Updating an older copy.**
- Copy `layouts/nightglass.json` again to get the Board button.
- If the copy came with per-machine themes:
  1. Open the layout once, which saves the new theme pair.
  2. Delete every `themes/nightglass-*.json` except `nightglass.json` and `nightglass-light.json`.
  3. Delete `mods/nightglass/wallpaper.png`.

  Machine colours carry over.

### What gets installed

| Mod | What it is | In the gallery folders |
|---|---|---|
| `nightglass` | Desktop sidebar, title row, Board and the emulator launcher | Both |
| `nightglass-phone` | Phone inbox, card sheet and composer | Phone |
| `nightglass-toast` | Notification toasts (replaces Herdr's `toast`) | Both |
| `nightglass-emu` | Emulator dock pane | Both |
| `layout-cycle` | `ctrl-shift-l` switches between the Nightglass layouts and `main` | No: copy it from `mods/` |

Themes: `nightglass.json` and `nightglass-light.json`. The layout uses whichever matches Settings > Look.

## Phone

The phone layout is built for [Termux Launcher](https://github.com/PickleHik3/termux-launcher), whose built-in X11 display shows the Herdr window. Install both with [tlstore](https://github.com/PickleHik3/tlstore):

```sh
tlstore install herdr-gui herdr-nightglass
herdr-nightglass            # copies the layouts into ~/.config/herdr-app
herdr-nightglass phone      # or: herdr-nightglass desktop
```

Before the first start, the person runs the benchmark once under Settings > Linux apps > Graphics acceleration. Then **Herdr** opens from the app drawer, or by running `herdr-app`.

## Glass

Nightglass has one dark and one light theme. Glass is a switch in the layout, not another theme: **Settings > Look > Glass** (desktop layout, herdr-app 0.1.19 or newer). With it on, the sidebar writes `window_blur` and see-through fills for the half on screen into `layouts/nightglass.json` through `herdr-app do layout.set`, and turning it off puts the solid look back. It needs Linux with a compositor that blurs windows, such as Hyprland or KWin: the mod writes the layout with `sh` and `herdr-app`, so macOS and Windows aren't supported yet, and WSLg and Termux Launcher can't show the blur. Done when the desktop shows, blurred, through the gaps, the sidebar and the terminal cards. Check it with a screenshot of the screen (for example `grim` on Wayland): `herdr-app shot` never shows glass.

## Usage rings

These rings show the Claude Code and Codex plan limits (5-hour inside, weekly outside) in the sidebar's bottom dock. On the phone they sit in the header. They are off until a layout prop turns them on. The mod runs `~/.local/bin/ai-usage-tui --json` if it exists, and otherwise `~/.local/bin/nightglass-usage --json`, which this repo ships for one login per tool.

1. **Disclose.** Every 120 s the script sends the person's saved Claude Code and ChatGPT login tokens to `api.anthropic.com` and `chatgpt.com`, the same calls the CLIs' own `/usage` and `/status` make, and only reads the answer. Done when the person agrees.
2. **Pick the machine** that holds the person's logins: `~/.claude` and `~/.codex`. On macOS, Claude Code keeps its login in the Keychain, which the script also reads. This is usually the computer the window runs on.
3. **Install the script there.** It needs Python 3.9 or newer and nothing else. Copy `tools/usage/nightglass-usage` to `~/.local/bin/nightglass-usage` and run `chmod +x` on it. Without a clone, download it from `https://raw.githubusercontent.com/PickleHik3/herdr-nightglass/main/tools/usage/nightglass-usage`.
4. **Run `~/.local/bin/nightglass-usage`.** It's done when it prints a plan and its limits for each tool the person uses. If it doesn't:

   | It prints | Do this |
   |---|---|
   | `login expired` | The person opens that CLI once. The script only reads the login and never refreshes it. |
   | `API-key login has no plan limits` | Nothing: Codex signed in with an API key has no plan limits. |
   | Nothing for a tool | The login is somewhere else. The script reads `$CLAUDE_CONFIG_DIR` and `$CODEX_HOME`, but the app's environment may not set them, so change the defaults at the top of the script instead. |

5. **Turn it on in the layout.** In `~/.config/herdr-app/layouts/nightglass.json`, find the block whose props have `"role": "sidebar"` and add `"usage": true`. For the phone, use the `"role": "inbox"` block in `nightglass-phone.json`. If the script is on a different connected machine, give that machine's name instead of `true`, for example `"usage": "server"`. Afterwards, check that the Herdr home has no `layout.error` file.
6. **Check.** Done when, within a minute, a well with the tool's icon and two rings shows above CPU, and clicking it lists each login with its bars. The mod reads the prop when its view starts, so if nothing shows, restart Herdr.

**Several accounts per tool.** `nightglass-usage` reads one login per tool on purpose. To show more, extend the script, or point the mod at any program that prints the same JSON. `parseUsageJson` in `mods/nightglass/data.js` defines that format, and the script's `--json` output is an example. `USAGE_CMD` in the same file is the command the mod runs.

## Layout cycle

1. Copy `mods/layout-cycle/` into `~/.config/herdr-app/mods/`.
2. In `~/.config/herdr-app/keys.json`, bind `"ctrl-shift-l": "mod.open:layout-cycle"`.

Done when `ctrl-shift-l` steps through the installed ones of `nightglass`, `nightglass-phone` and `main`. The mod also adds *Cycle layout* to the palette.

## Browser panes

With [terminal-browser](https://terminal-browser.sh), an agent runs `terminal-browser open --split right <url>`, and the browser opens as a pane beside it.

1. Start the helper where `hc` is on PATH: `node tools/herdr-tb/herdr-tb.mjs`. It needs Node and nothing else. It listens on `$XDG_RUNTIME_DIR/herdr-tb.sock`, and `HERDR_TB_SOCKET` overrides that path.
2. In every terminal where agents use the browser, set `TERMINAL_BROWSER_TERMINAL_SOCKET=$XDG_RUNTIME_DIR/herdr-tb.sock` and `PIXEL_SKIP_GRAPHICS_CHECK=1`.

The Nightglass sidebar (`tbplace.js`) is what gives the browser a pane. Without it, agents still drive the browser with `terminal-browser action --browser <key>`, but it has no pane. Tests: `node scripts/check-herdr-tb.mjs` and `node scripts/check-tbplace.mjs`.

## Emulator dock

The dock streams Android emulators held by android-control (`ad`) leases into a pane beside the agent that holds them, and into an Emulators panel on the Board. It is wired to the author's machines:

- The leases are read on a machine named `server` or `build` (`LEASE_MACHINES` in `mods/nightglass/leases.js`).
- The screens are streamed with `ssh build`.
- The stream needs `adb`, `scrcpy` 4.0 or newer and `python3` on the lease machine.
- `ffmpeg` must be installed on the machine the app runs on, and that machine must run Linux.

To set it up for someone else, change those names. Everything it needs is listed in the `nightglass-emu` paragraph of `nightglass/RECIPE.md`. Tests: `node scripts/check-emu.mjs` and `node scripts/check-emuboard.mjs`.

## Develop

- The source is the root `layouts/`, `mods/` and `themes/`. `nightglass/` and `nightglass-phone/` are the copies the gallery installs from.
- After any change, run `scripts/sync-gallery.sh`. `--check` reports drift.
- Each gallery folder has a `RECIPE.md` that describes its layout in full: every size and colour, what the mod runs and stores, and the checks. Keep it in step with the code.
- `node scripts/check-phone.mjs` fails if the phone mod's `lib.js` or `data.js` differs from the desktop's. Copy those two files verbatim.
- The dark and light palettes live in one table in `scripts/gen-themes.py`. Running it rewrites both themes and the `PALETTES` block of every copy of `lib.js`.
- Design notes are in `design/`. `design/readme-artwork.html` is the source of the README hero and infographic: open it in a browser to export them.
