# Nightglass: setup guide for agents

For an agent setting up Nightglass for its person: what to install, the steps, and when each one is done. The Herdr home is `~/.config/herdr-app` (`$XDG_CONFIG_HOME/herdr-app` when that is set, or `$HERDR_APP_HOME`), and the app reloads its files there within a second. Run the `herdr-app` commands on the machine the window runs on.

| The person wants | Go to |
|---|---|
| the desktop layout, or the phone layout on a desktop app | [Install](#install) |
| a newer Nightglass over the copy they have | [Update](#update) |
| Herdr on an Android phone (Termux Launcher) | [Phone](#phone) |
| Claude Code / Codex usage rings in the sidebar | [Usage rings](#usage-rings) |
| the month's Claude API cost under the rings | [API spend](#api-spend) |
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
3. **Ask which extras they want.** Many people need none of them. Ask about every row of [Optional parts](#optional-parts) that fits this person, in one question, saying what each shows and what it reads. Done when the person has answered for each one you offered.
4. **Copy.** Pick one way:
   - Gallery: follow `~/.config/herdr-app/AGENTS.md` with `herdr.dev/layouts/PickleHik3/nightglass` (or `.../nightglass-phone`).
   - From this repo: copy `nightglass/layouts`, `nightglass/mods` and `nightglass/themes` (or the same three from `nightglass-phone/`) into the Herdr home.
5. **Switch** with `herdr-app do layout.switch --name nightglass` (or `--name nightglass-phone`). Done when the window shows the sidebar with the machine headings and a **Board** button, and the Herdr home has no `layout.error` file.
6. **Set up the extras they picked**, each by its own section. One they declined or didn't mention stays as shipped, with no prop set and no script installed; only the Board has to be switched off. Done when each picked extra passes its own check.

### Optional parts

| Extra | Offer it to someone who | As shipped |
|---|---|---|
| [Usage rings](#usage-rings): plan limits of Claude Code and Codex in the sidebar | has a Claude or ChatGPT plan login on one of their machines | Off: nothing shows, nothing is read or sent |
| [API spend](#api-spend): this month's Claude API cost against a limit, a bar under the rings | pays for the Claude API by usage and wants the rings too | Off |
| Board: every agent on one screen | runs several agents at once | On. For someone who doesn't want it: `"board": false` under `layouts` > `nightglass` in the Herdr home's `settings.json`, or Settings > Look |
| [Claude account tag](#claude-account-tag): the account's name on each Claude pane | has several Claude Code logins | Off |
| [Layout cycle](#layout-cycle): a key that switches layouts | uses more than one layout | Not installed |
| [Close keys](#close-keys): the close keys ask before they end a busy agent | closes panes with the keyboard | Not installed; the sidebar's x and the pane menu ask as shipped |
| [Browser panes](#browser-panes): a web page beside an agent | uses terminal-browser | Off |
| [Emulator dock](#emulator-dock): Android emulator screens beside an agent | builds Android apps with android-control | Hidden: it is wired to the author's machines, so it needs changes first |

**Rename with F2.** Herdr binds `f2` to `tab.rename`, and Nightglass shows a pane's name, not its tab's. If the person agrees, set `"f2": "pane.rename"` in the Herdr home's `keys.json`.

### What gets installed

| Mod | What it is | In the gallery folders |
|---|---|---|
| `nightglass` | Desktop sidebar, title row, Board and the emulator launcher | Both |
| `nightglass-phone` | Phone inbox, card sheet and composer | Phone |
| `nightglass-toast` | Notification toasts (replaces Herdr's `toast`) | Both |
| `nightglass-emu` | Emulator dock pane | Both |
| `layout-cycle` | `ctrl-shift-l` switches between the Nightglass layouts and `main` | No: copy it from `mods/` |
| `close-pane`, `close-tab` | `ctrl-shift-x` and `ctrl-shift-w` ask before they close a busy agent | No: copy them from `mods/` |

Themes: `nightglass.json` and `nightglass-light.json`. The layout uses whichever matches Settings > Look.

## Update

A copy installed from the gallery or this repo never updates itself: Herdr copies a layout once and does not track where it came from. Pushes to this repo reach a person only when an agent copies the files again. Herdr's `AGENTS.md` says to rename a layout or mod whose name is taken; that rule is for adding someone else's work beside the person's own. An update replaces Nightglass's own files under their own names.

1. **Check the version** as in [Install](#install) step 1. Done when you know which features the person's app has.
2. **Disclose what changed.** Compare the *Tell the person before installing* lines of the new `nightglass/RECIPE.md` (and `nightglass-phone/RECIPE.md`) with what the installed copy did, and tell the person about anything new the mods run, read or store. Ask about each [optional part](#optional-parts) their copy didn't have yet; one they don't pick stays off. Done when the person agrees and has answered.
3. **Note the person's own settings.** Read the installed `layouts/nightglass.json` and `layouts/nightglass-phone.json` and write down the props the person set on a block, which the new copy does not carry: `usage` and `pane_tint` on the `sidebar` block, `usage` on the `inbox` block, and any other edit the person tells you about. Settings made by clicking (sizes, shown panels, theme, machine colours) live in `layouts/.state/` and `shared.json` and are kept. Done when you have the list.
4. **Back up** the installed `layouts/nightglass*.json`, `layouts/nightglass*.svg`, `mods/nightglass*/`, `mods/layout-cycle/`, `mods/close-pane/`, `mods/close-tab/` and `themes/nightglass*.json`, for example into one archive beside the Herdr home. Done when the backup holds them.
5. **Copy over** the same files from the new gallery folder (`nightglass/`, and `nightglass-phone/` when the phone layout is installed), and `mods/layout-cycle/`, `mods/close-pane/` and `mods/close-tab/` from this repo's `mods/` when they were installed. Overwrite in place; don't rename anything. Done when every file is copied.
6. **Put back** the props from step 3 into the new layout files. Done when each one is back.
7. **Check.** The app reloads within a second. Done when `herdr-app status` lists no errors, the Herdr home has no `layout.error` file, and the layout looks as before with the new changes.

From a copy older than the two-theme set (per-machine `themes/nightglass-*.json` and `mods/nightglass/wallpaper.png`): open the layout once, which saves the new theme pair, then delete every `themes/nightglass-*.json` except `nightglass.json` and `nightglass-light.json`, and `mods/nightglass/wallpaper.png`. Machine colours carry over.

On a phone with tlstore, the store updates it instead: `tlstore upgrade herdr-nightglass`. The next start of Herdr copies the new files in (or run `herdr-nightglass`). It overwrites the layout files, so put back any prop set by hand there (step 6). A new version reaches the store only when the store's maintainer moves its pin to a newer commit of this repo.

## Phone

The phone layout is built for [Termux Launcher](https://github.com/PickleHik3/termux-launcher), whose built-in X11 display shows the Herdr window. Install both with [tlstore](https://github.com/PickleHik3/tlstore):

```sh
tlstore install herdr-gui herdr-nightglass
herdr-nightglass            # copies the layouts into ~/.config/herdr-app
herdr-nightglass phone      # or: herdr-nightglass desktop
```

Before the first start, the person runs the benchmark once under Settings > Linux apps > Graphics acceleration. Then **Herdr** opens from the app drawer, or by running `herdr-app`.

## Usage rings

These rings show the Claude Code and Codex plan limits (5-hour inside, weekly outside) in the sidebar's bottom dock. On the phone they sit in the header. They are off until a layout prop turns them on: set them up only for a person who said yes to them. The mod runs `~/.local/bin/ai-usage-tui --json` if it exists, and otherwise `~/.local/bin/nightglass-usage --json`, which this repo ships for one login per tool.

1. **Disclose.** The script sends the person's saved Claude Code and ChatGPT login tokens to `api.anthropic.com` and `chatgpt.com`, the same calls the CLIs' own `/usage` and `/status` make, and only reads the answer. It asks Claude at most every 5 minutes and Codex every 2, however many callers run it, and backs off after errors; the cache lives in `~/.cache/nightglass-usage/`. Done when the person agrees.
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

### API spend

Only for a person who asked for it. The same JSON may carry the organization's pay-as-you-go API cost this month, which both layouts draw as a thin bar under the rings: `"spend": {"label": "API", "limit": 200, "used": 63.2, "resets_at": 1798761600, "scope": "organization", "reported_until": 1798300800, "error": null}`, in USD. `scope` is `"console"` when the person noted the figure from the Console by hand at `reported_until`. `parseSpendJson` in `mods/nightglass/data.js` reads it. `nightglass-usage` does not report it, so it takes a program of the person's own at `~/.local/bin/ai-usage-tui` that prints both: run `nightglass-usage --json` and add `spend`. The cost comes from Anthropic's [Usage and Cost Analytics API](https://platform.claude.com/docs/en/manage-claude/usage-cost-analytics-api.md), which needs an organization admin's key; that key can also manage the organization, so the person creates it, gives it an expiration and saves it in a file only they can read. Done when the bar shows the figure the Claude Console shows, within the report's delay of 4 to 24 hours.

## Claude account tag

For a person with several Claude Code logins, one `CLAUDE_CONFIG_DIR` each: a pane running Claude shows its account's name as a small tag in the pane header. The mod reads it from the terminal's `claude.account` label, and draws nothing without one.

Set the label from the status line command in each login's `settings.json`, with the name to show:

```sh
[ -n "$HC_TERMINAL_ID" ] && hc label "$HC_TERMINAL_ID" claude.account=work >/dev/null 2>&1 &
```

Use the status line and not a `SessionStart` hook: a `claude -p` helper started from a pane runs hooks with that pane's `HC_TERMINAL_ID`, and may use another login. The status line runs often, so remember the last name set for each terminal and skip the call while it is the same. In a pane too narrow for the tag, it isn't drawn. The tag's colours are `HDW_COLORS` in `mods/nightglass/hdw.js`; a name not in it gets a grey tag.

## Layout cycle

1. Copy `mods/layout-cycle/` into `~/.config/herdr-app/mods/`.
2. In `~/.config/herdr-app/keys.json`, bind `"ctrl-shift-l": "mod.open:layout-cycle"`.

Done when `ctrl-shift-l` steps through the installed ones of `nightglass`, `nightglass-phone` and `main`. The mod also adds *Cycle layout* to the palette.

## Close keys

Herdr's `pane.close` and `tab.close` end an agent at once. With these two mods the keys ask first, as the sidebar's x and the pane menu do, when an agent there is working or waiting for the person; everything else closes at once.

1. Copy `mods/close-pane/` and `mods/close-tab/` into `~/.config/herdr-app/mods/`. They need `mods/nightglass` there, whatever layout shows.
2. In `~/.config/herdr-app/keys.json`, set `"ctrl-shift-x": "mod.open:close-pane"` and `"ctrl-shift-w": "mod.open:close-tab"`, or whichever keys the person closes with (`cmd-w` and `cmd-shift-w` on macOS).

Done when the key on a pane with a working agent opens "Close this pane?", and on a plain shell closes it. Tests: `node scripts/check-close.mjs`.

## Browser panes

With [terminal-browser](https://terminal-browser.sh), an agent runs `terminal-browser open --split right <url>`, and the browser opens as a pane beside it.

1. Start the helper where `hc` is on PATH: `node tools/herdr-tb/herdr-tb.mjs`. It needs Node and nothing else. It listens on `$XDG_RUNTIME_DIR/herdr-tb.sock`, and `HERDR_TB_SOCKET` overrides that path.
2. In every terminal where agents use the browser, set `TERMINAL_BROWSER_TERMINAL_SOCKET=$XDG_RUNTIME_DIR/herdr-tb.sock` and `PIXEL_SKIP_GRAPHICS_CHECK=1`.

The Nightglass sidebar (`tbplace.js`) is what gives the browser a pane. Without it, agents still drive the browser with `terminal-browser action --browser <key>`, but it has no pane. Tests: `node scripts/check-herdr-tb.mjs` and `node scripts/check-tbplace.mjs`.

## Emulator dock

The dock streams Android emulators held by android-control (`ad`) leases into a pane beside the agent that holds them (each agent has its own dock, joined to its pane as one card when the two are alone in the tab: layout block `joined`, `mods/nightglass/seam.js`), and into an Emulators panel on the Board. It is wired to the author's machines:

- The leases are read on a machine named `server` or `build` (`LEASE_MACHINES` in `mods/nightglass/leases.js`).
- The screens are streamed with `ssh build`, or over ssh from the machine that runs the emulator (`SLOTS` in the same file).
- Two real devices stream too, over Tailscale: `handset` (an Handset 5G Handset) while an agent has leased it, and `tablet` (a phone), which is also on the Board whenever it is connected to the lease machine's adb. An app on `desk-host` reaches the handset with its own adb (`direct` in `SLOTS`).
- The stream needs `adb`, `scrcpy` 4.0 or newer and `python3` on the lease machine.
- `ffmpeg` must be installed on the machine the app runs on, and that machine must run Linux.

On the phone layout there is no room for the dock: the agent's pane is zoomed over it, and a phone glyph in the bar marks an agent that holds an emulator. To set it up for someone else, change those names. Everything it needs is listed in the `nightglass-emu` paragraph of `nightglass/RECIPE.md`. Tests: `node scripts/check-emu.mjs` and `node scripts/check-emuboard.mjs`.

## Develop

- The source is the root `layouts/`, `mods/` and `themes/`. `nightglass/` and `nightglass-phone/` are the copies the gallery installs from.
- After any change, run `scripts/sync-gallery.sh`. `--check` reports drift.
- Each gallery folder has a `RECIPE.md` that describes its layout in full: every size and colour, what the mod runs and stores, and the checks. Keep it in step with the code.
- `node scripts/check-phone.mjs` fails if the phone mod's `lib.js`, `data.js` or `live.js` differs from the desktop's. Copy those three files verbatim (`lib.js` and `live.js` also into `mods/nightglass-toast/`).
- The dark and light palettes live in one table in `scripts/gen-themes.py`. Running it rewrites both themes and the `PALETTES` block of every copy of `lib.js`.
- Design notes are in `design/`. `design/readme-artwork.html` is the source of the README hero and infographic: open it in a browser to export them.
