# Nightglass redesign (December 2026)

Files of the design canvas "Nightglass redesign": https://claude.ai/artifact/P8U2oXppRatf6tLonZ6u2f
(private; share it from the page before sending the link). `canvas.json` is the canvas index. Each
`.dc.html` is one artboard, with every colour and size written inline. Built so far: the emulator dock in the agent's pane (`mods/nightglass-emu/`, opened by `mods/nightglass/emu.js`) and the phone glyph on a sidebar row. The rest has not been built
into `mods/`, `layouts/` or `themes/` yet; the dock's pop-out button and pane-header chip are listed in `nightglass/RECIPE.md` under "Not built".

| File | What it shows |
|---|---|
| `Main.dc.html` | The full window in Night: the tab bar and attention strip folded into the title bar, a 264px sidebar with the 3×2 machine tiles kept, and the emulator dock in the agent's pane. Tweaks: attention (calm, done), pane (emulator, nightglass), emulators (1, 2, 3, rail). |
| `MainFrost.dc.html` | The same window in the Frost theme (from Nord). |
| `Chrome.dc.html` | Top chrome before and after: four rows down to two. |
| `Sidebar.dc.html` | Sidebar before and after: the same tiles, wider, with readable rows. |
| `Themes.dc.html` | Eight themes built from terminal palettes (Tokyo Night Storm, Rosé Pine Moon, Nord, Catppuccin Frappé, Everforest, Gruvbox Soft, Zenburn, Rosé Pine Dawn), each with its 16 ANSI colours and app colour values. |
| `Emulators.dc.html` | The emulator dock in all four states, with the rule for each: one device (usual), two (sometimes), three (almost never), hidden. |
| `EmuPane.dc.html`, `EmuPaneFrost.dc.html` | Component: the agent pane with its dock, in Night and Frost. Props `count`, `w`, `h`. |
| `Phone.dc.html` | Component: the emulator screen (live or booting). Props `w`, `tint`, `state`. |

Emulator dock rules, for whoever builds it:

- Each agent has its own dock. Alone in a tab with its agent's pane it reads as one: no gap, one card, one header strip. With other panes in the tab, every pane is its own card, and an outline in the emulator's Board colour with a short line across the gap ties the two.
- The dock sits on the right of the agent's own pane and never takes more than 40% of the pane's width.
- One device: the phone fills the dock's height, up to 320px wide; the dock is the phone plus 96px.
- Two devices: side by side at one size, each labelled with model, serial, API level and frame rate.
- Three devices: one in focus, two live thumbnails; clicking a thumbnail swaps it in. A device that is still booting shows its progress in place.
- Hidden: the eye in the dock's header folds it to a 52px strip with one live dot per device; the crossed-out eye there opens it again.
- Watch is the default input mode (clicks don't reach the device); Control passes input through.
- The footer holds Back, Home, Rotate and Screenshot; the header holds pop-out and hide.
- In the sidebar, a phone glyph marks the row of any agent with a live emulator.
