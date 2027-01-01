# Nightglass

![Nightglass: your agents, in view](docs/hero.png)

Two soft-card layouts for [Herdr](https://herdr.dev), in dark and light: one for the desk, one for your pocket.

- **Desktop:** a sidebar with every machine, space and agent, plus a **Board** that sorts every agent into Needs you, Working, Done and Idle.
- **Phone:** an inbox of the agents that need you. Answer a permission prompt with one tap, or open the terminal at full height.
- **One colour per machine.** Red is kept for agents that need you.

## Install

Inside Herdr, ask your agent:

```
Read ~/.config/herdr-app/AGENTS.md, then add this layout: herdr.dev/layouts/PickleHik3/nightglass
```

For the phone layout, use `herdr.dev/layouts/PickleHik3/nightglass-phone` instead. On an Android phone with [Termux Launcher](https://github.com/PickleHik3/termux-launcher), run `tlstore install herdr-gui herdr-nightglass`, then `herdr-nightglass` and `herdr-nightglass phone` ([steps](FOR-AGENTS.md#phone)).

**Updating.** An installed copy does not follow this repo: Herdr copies a layout once and never checks for a newer one, and asked to add it again, an agent puts a renamed second copy beside yours. To update, ask your agent:

```
Read https://github.com/PickleHik3/herdr-nightglass/blob/main/FOR-AGENTS.md and update my Nightglass
```

On the phone, `tlstore upgrade herdr-nightglass` brings the store's newest copy, which Herdr picks up the next time it starts.

**Extras.** Usage rings for your Claude and Codex plans, a monthly API spend bar, a live view of what an agent works on (a website, a phone, another computer) and a few more are off until you want them. Your agent asks which ones fit you when it installs the layout. To add one later:

```
Read https://github.com/PickleHik3/herdr-nightglass/blob/main/FOR-AGENTS.md and show me the optional parts
```

## For agents

[FOR-AGENTS.md](FOR-AGENTS.md) has each setup as steps, each with a check that says when it is done:

- install and version requirements
- updating an installed copy, keeping the person's own settings
- the mods it installs
- the phone setup
- the optional parts, and which ones to ask a person about
- the Claude Code / Codex usage rings, with a one-login script in `tools/usage/`
- the Claude account tag in the pane header, for several logins
- the layout-cycle key, and close keys that ask before they end a busy agent
- browser panes (terminal-browser)
- screens: what an agent works on, live beside it and on the Board: a website, a phone or emulator, another computer
- what to copy, so that you get only the parts you use
- how to change Nightglass and keep the gallery copies in step

The full spec of each layout, including everything the mods run and store, is in [nightglass/RECIPE.md](nightglass/RECIPE.md) and [nightglass-phone/RECIPE.md](nightglass-phone/RECIPE.md).

## Tour

![What Nightglass shows: the Board, the workspace, machine colours, dark and light, the phone inbox](docs/infographic.png)

## Screens

<p>
<img src="docs/terminals-dark.png" width="49%" alt="Terminals, dark"> <img src="docs/terminals-light.png" width="49%" alt="Terminals, light">
</p>

![The Board with two screens under it, each linked to the agent that works on it](docs/board-screens.png)

## Licence

MIT. The Board follows the idea of the `board` layout in [jkuepker/herdr-layouts](https://github.com/jkuepker/herdr-layouts) (MIT), rebuilt on Herdr's own agent states.
