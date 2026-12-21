# Nightglass Phone

The soft-card Nightglass look for Herdr on a portrait phone screen. It opens on an inbox of the agents that need you: a header row, a sideways row of machine tiles, and a Needs you / All agents switch. A card answers a permission prompt or a question with one tap; Open shows that terminal at full height with a message box and a Files / Changes sheet. It is drawn for a 412 px wide screen, shares the icons, the machine colours and the dark and light themes of the desktop Nightglass layout (so this folder carries `mods/nightglass/` too), and was tested on herdr-app 0.1.13 in Termux on Android.

![Nightglass Phone](preview.png)

## What you see

Window: `titlebar: none`, not resizable, on the theme's canvas, UI font Inter, terminal font JetBrains Mono at size 8 (neither is bundled), terminal padding 10 px vertical and 12 px horizontal, terminal opacity 0.82. Theme `{ light: "nightglass-light", dark: "nightglass" }` (the desktop layout's; colours in its RECIPE). Body text is 13 px. Every size below is in designed px at zoom 1.

The home view (the `inbox` block fills the screen), top to bottom:

1. **Header**, one chrome box (16 px radius, 1 px rim, shadow): Herdr's logo, a room for the usage wells (empty unless the `usage` prop is set), a 40 px round search button and a 40 px round `+` button. The `+` rows open over the inbox, not inside the header (below).
2. **Machine tiles**, a sideways-scrolling row of 134 x 60 px tiles (12 px radius): **All machines** first (`N agents · M online`), then one per machine, tinted in its colour, with a glyph (a monitor for "This computer", a server otherwise), its name and small rings for cpu, ram and disk. The selected tile is stronger and has a brighter rim.
3. **Tabs**, a 48 px well with two 40 px segments: `Needs you` (count; the count chip is red when something waits) and `All agents` (count).
4. **Body**.
   - Needs you: one card per waiting or finished agent (16 px radius, 12 px padding). The first (or the tapped) one is expanded, the others collapse to a top row and the title. A card starts with the machine's glyph (20 px: its icon, a monitor for "This computer" and a server otherwise, on a tile of its colour at 18%), the machine name in plain text, space and age (`12m ago`) and a terminal chip (`t3`) in the machine colour; there is no status dot, the card's tint says waiting (red `#f0708a`) or finished (green `#5fd38d`); then the title, a terminal excerpt (up to 212 px high, shorter on a short window) in mono, and a row of 40 px buttons: for a permission prompt `Yes`, `Always`, `No`; for a question one numbered row per option with its description; always `Open`, and on a finished card `Dismiss`.
   - Nothing waiting: a green check, "Nothing needs you", the real counts (`All: 3 working · 1 idle`), a `See all agents` button, and a "Finished" list of finished agents you already dismissed.
   - All agents: the agents grouped by machine, then by space capsule, one row per agent with status mark, title and age, and a new-space row per machine.

The detail view (after Open or a tap on a row), top to bottom: a 60 px bar (an `Inbox` back button, agent name and terminal number, Files and Changes buttons), the terminal at full height in a 12 px radius pane with a 1 px border and a `#ffffff40` focus border, a Files / Changes sheet when open (a 52 px head over the shipped `files` or `changes` mod; the sheet has weight 1.5 against the terminal's 1), and a 44 px composer (prompt field and send button) bound to that terminal.

Themes and machine colours are the desktop layout's (see its RECIPE): one look with a dark and a light half that follow the app's appearance, and eight machine colours (Blue, Sky, Teal, Green, Amber, Orange, Rose, Violet), deeper in the light half. A machine's colour is a slot, so it keeps its place in both halves. A machine with no pick gets the first colour no other machine uses. The window never takes a machine's colour.

Toasts (through `nightglass-toast`): a one-line capsule, 380 x 32 px, at the top of the terminal, 6 px gap, two at most; it eases in, lifting 6 px over 200 ms. The usage and colour popups ease in too (opacity 160 ms, a 4 px drop).

## How it behaves

- Tap a machine tile: filters everything to that machine. Tap All machines: all of them. Tap the selected machine's tile again: a 312 px popup, "Colour for <machine>" and that machine's eight colours in the half on screen (32 px swatches); a colour tap closes it (shared key `nightglass.colors`, the same as the desktop's).
- Once per layout, the first time the inbox role starts, the mod runs `app.theme` with `nightglass-light` and then `nightglass` (shared key `nightglass.themes`), so an install that stored an old per-machine theme name gets the new pair.
- Tapping a collapsed card expands it.
- Answers: the card reads the screen with `hc read` (only the card shown, every 2.5 s, last 60 lines) and finds a numbered dialog (`1. Yes`, `2. Yes, and don't ask again`, `3. No`). Yes / Always / No and a question's rows press the digit with `hc keys <terminal> <n>`. A failure raises a warning toast ("Not answered: t3").
- Open: `agent.focus` (or `space.select`, `tab.select`, `pane.focus` for a plain terminal), hides the inbox and shows the bar, terminal and composer. Back (`layout.show` of the inbox) returns. Files and Changes in the bar open the sheet (`layout.select` and `layout.show`; `layout.hide` to close).
- Composer: `hc send <terminal> <text>` (pastes and presses Enter; Herdr refuses a terminal blocked on a dialog). It is bound to the terminal it was opened for: if another terminal is in front at send time nothing is sent, the text stays and the row turns amber ("tNN is no longer in front, tap to retarget").
- Status marks: a working dot is static; a waiting mark pulses for 10 s after something starts waiting, then stays solid.
- `+` in the header: a solid chrome panel floats over the inbox just under the header (absolute, top 64 px, 8 px from each side), so nothing below it moves; its rows are Space (`space.new` on the machine), Terminal (`tab.new`), Files and Changes (`tab.new` of the shipped mods), Settings (`app.settings`) and one chip per agent installed on a machine (`tab.new` or `space.new` with that agent's argv).
- Search runs `app.palette`.
- Stats: cpu, ram and disk for every reachable machine, one read per machine every 15 s (60 s retry after a failure). Git changes of the focused space come from `git status --porcelain` and show as a count on Changes.
- Finished agents stay in Needs you until dismissed or opened; a later finish shows again.
- Zoom: with the `fit_zoom` prop (on in this layout) the inbox issues every `app.zoom_in` / `app.zoom_out` step it needs at once (0.1 each), the first as soon as the window width is known and then on a 400 ms check, until the zoom is within 0.05 of window width / 412 (clamped 0.5 to 3, at most 30 steps in all), then stops until the layout is loaded again. While a batch is still landing it waits up to 1.5 s before stepping again. The zoom found before the first step is stored in the shared key `nightglass-phone.zoomBefore`; the desktop layout's sidebar, and `layout-cycle` when it leaves this layout, put that zoom back.

## Built from

`layouts/nightglass-phone.json`: the root paints `background: "canvas"` and holds one row `wall` (background `canvas`, `resizable: false`), which holds everything else. A root row with `toast: "nightglass-toast"`, `theme: { light: "nightglass-light", dark: "nightglass" }`, `background`, `resizable: false`, `terminal_padding: [10, 12]`, `terminal_opacity: 0.82`, `preview: "layouts/nightglass-phone.svg"`, `ui_font`, `font`, `font_size: 8`, and `toasts` (`over: "term"`, `anchor: "top-center"`, `offset: 8`, `width: 380`, `height: 32`, `gap: 6`, `max: 2`). One column `phone` holds a column `core` (gap 6) of: block `inbox` (role `inbox`, `props.fit_zoom: true`), hidden block `dbar` (60 px, role `dbar`), hidden column `term` (weight 1, 8 px side padding, block `main` with `tab: active` and pane options radius 12, background `surface`, `lone`, 1 px `border`, focus 1 px `muted`), hidden column `sheet` (weight 1.5; block `sheethead` 52 px, role `sheet`; stack `sheet-body`, active `files`, radius 12, with blocks `files` and `changes`), hidden block `composer` (44 px, role `composer`).

`mods/nightglass-phone/` (one mod, `place: none`, roles by `props.role`): `main.js` (roles `inbox`, `dbar`, `sheet`, `composer`, `usage`, `colors`; state, timers, fit_zoom, the one-time theme pick), `inbox.js` (home view), `detail.js` (bar and sheet head), `composer.js`, `newmenu.js` (the `+` rows), `polls.js` (git changes, stats, usage, terminal text, dialog parsing), `phone.js` (zoom, window size, swipe areas, popups, dismissal), `lib.js` and `data.js` (verbatim copies of the desktop mod's: machine glyph, entrance easing; the desktop board's helpers in data.js go unused here), `inbox.svg`, `list.svg`, `arrow-up.svg`, two chevrons, and 20 + 20 small ring arcs (`ring-s-w-5..100.svg`, `ring-s-h-5..100.svg`) with `ring-s-track.svg`.

`mods/nightglass/`: the desktop mod, shipped whole because the phone mod draws its icons from `mods/nightglass/` (`M = "mods/nightglass"` in `lib.js`). This layout uses only its SVG icons (and `herdr.png`); its own roles are not used. `mods/nightglass-emu/`: the emulator dock, shipped with the desktop mod (it is a mod pane the desktop launcher opens; on this layout it shows a placeholder and stops its streams). `mods/nightglass-toast/`: the toast mod the root `toast` key selects; on this layout (it has an `inbox` node) it draws the 32 px capsule.

`themes/nightglass.json` (the dark half) and `themes/nightglass-light.json`, the desktop layout's.

Shipped mods used, not bundled: `files`, `changes` (the sheet and the `+` rows). Not part of this folder: `layout-cycle`, a separate mod in the source repo.

`herdr` calls: `props`, `shared`/`setShared`, `snapshot` data from `spaces`, `panes`, `machines`, `terminals`, `agents`, `focused`, `layout`, `theme`, `keys`, `window`, `settings`, `knownAgents`, `setAgentOrder`, `openOverlay`/`closeOverlay`, `notify`, `hc`, `exec`. Commands: `agent.focus`, `space.select`, `space.new`, `tab.select`, `tab.new`, `pane.focus`, `layout.select`, `layout.show`, `layout.hide`, `app.theme`, `app.palette`, `app.settings`, `app.zoom_in`, `app.zoom_out`.

## Watch out

- Designed for a 412 px wide screen. With `fit_zoom: true` (set on the `inbox` block) the mod changes the app zoom to window width / 412 on load, through `app.zoom_in` / `app.zoom_out`, which the app writes to the person's `settings.json`. The desktop layout (and `layout-cycle` when it leaves this one) restores the zoom found before; loading this layout some other way leaves the zoom changed. To keep your own zoom, turn off "Fit zoom to the window" in Settings > Look (herdr-app 0.1.19 or newer, where the switch overrides the prop) or remove the prop (older apps); every size in the layout is then drawn times that zoom.
- Needs `mods/nightglass/` installed (icons, logo) next to it. Renaming that folder breaks the icons.
- The layout still loads where it did before. On herdr-app 0.1.19 or newer the Files and Changes sheet is `bare` (the sheet draws the surface once), Settings > Look has a "Fit zoom to the window" switch (default on; it overrides the inbox block's `fit_zoom`, and switching it on again fits once more), and the palette entry "Cycle layout" runs `layout-cycle` (it needs that separate mod installed; the gallery folder does not include it). On an older app the block's `fit_zoom` decides, as before.
- While the window is hidden or minimised, the polls (changes, usage, stats, the card preview) and the 30 s redraws skip their tick; they run again when it shows.
- Tested on herdr-app 0.1.13 (Termux on Android). The root keys `toast`, `toasts` and `preview` come from newer apps (the desktop layout needs 0.1.16 for `toast` and `preview`); whether 0.1.13 honours them was not confirmed, and a code comment says older apps ignore `toasts`. Not tested on other versions or on a desktop.
- Tell the person before installing: the mod runs programs (`exec`) on this device and on every connected machine, and `hc` (Herdr's own CLI) to read and type into terminals. Programs: `git --no-optional-locks status --porcelain` in the focused space's folder; a `sh -c` script (`awk` over `/proc/stat`, `/proc/meminfo`, `/proc/uptime`, plus `df` and `nproc`) every 15 s per machine; `hc read <terminal>` every 2.5 s for the card shown; `hc keys <terminal> <n>` when you tap an answer; `hc send <terminal> <text>` when you send a message; and, only with the usage prop, `sh -c` running `~/.local/bin/ai-usage-tui --json` if it is installed, else `~/.local/bin/nightglass-usage --json`. Answers and messages are typed into live agents: check the terminal chip before sending. The mod does not use the network itself.
- It reads outside its own folder: Herdr's live state, the person's key bindings (`keys()`) for the palette hint, the app settings (`settings()`, for the zoom), the text on screen of the terminal a card shows (`hc read`), the files of the folders it runs git in, `/proc` on machines, and, with usage on, `icons/claude.svg` and `icons/codex.svg` in the Herdr home (not part of this folder; without them the usage icons draw blank). It stores `open`, `visited` and `dismissed` in localStorage, and `nightglass.colors`, `nightglass.themes`, `nightglass.usage`, `new-menu.agents` and `nightglass-phone.*` keys (among them `dismissed` and `zoomBefore`) as shared state.
- It sets the app theme once per layout (`app.theme` with `nightglass-light`, then `nightglass`); a theme picked in Settings afterwards is left alone. Updating from a copy with the per-machine themes: delete the old `themes/nightglass-*.json` (all but `nightglass-light.json`) and `mods/nightglass/wallpaper.png` once the new pair is stored.
- Usage is off by default. Add `"usage": true` (this device) or `"usage": "<machine>"` to the `inbox` block's props: every 120 s it runs `~/.local/bin/ai-usage-tui --json` on that machine, or `~/.local/bin/nightglass-usage --json` (the repo's `tools/usage/`, one Claude and one Codex login) when that is missing, and shows rings per tool in the header, with a popup of accounts on tap. The machine must be connected and one of the two installed there. `nightglass-usage` keeps a cache, its backoff state and a log of its requests in `~/.cache/nightglass-usage/` and asks each endpoint at most every 5 minutes (Claude) or 2 (Codex), longer after errors, whoever runs it; meanwhile it answers from the cache, so its numbers can be that old.
- CPU stays blank on Android: apps cannot read `/proc/stat` (nor `/proc/uptime`) there, so the cpu ring is empty; ram and disk work where `/proc/meminfo` and `df` do. Machines without `/proc` or `nproc` show no stats.
- Popups are filled solid with the theme's chrome or surface; the app draws no backdrop blur behind overlays. On 0.1.13 every scroll area under the pointer takes the wheel, so a card's question text is inline, not a scroll box, and only the page scrolls.
- The inbox measures the window; under zoom the measured size is in screen px, so the mod converts by the zoom. A layout edit that fixes sizes can fight `fit_zoom`.
- The mod does not bind keys and ships no `keys.json`. `lib.js` and `data.js` are copies of the desktop mod's; keep them identical.

## Done when

- `herdr-app check` passes for `nightglass-phone`, `nightglass` and `nightglass-toast`, and `layout.switch {name: "nightglass-phone"}` shows the inbox on the theme's canvas.
- The app zoom ends at about window width / 412 and stays there.
- The machine tiles list All machines and every connected machine; tapping one filters the lists; tapping the selected tile again opens the swatches; a colour changes that machine's glyph and tiles, not the window.
- A waiting agent shows as a card under Needs you (red tint, machine glyph first); Yes / Always / No answer a permission prompt, and a question has one row per option.
- Open shows the bar, the terminal and the composer; a sent message reaches that terminal; the Inbox button returns.
- Files and Changes open the sheet under the terminal.
- The `+` rows open over the inbox and nothing under them moves.
- With nothing waiting, "Nothing needs you" shows the real counts.
- cpu, ram and disk show on a Linux machine's tile within a few seconds; on Android cpu stays blank.
- With no `usage` prop no usage process starts and the header has no usage rings; with `"usage": true` or `"usage": "<machine>"` they appear once that machine answers.
- A notification shows the one-line capsule toast.
