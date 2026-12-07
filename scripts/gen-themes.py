#!/usr/bin/env python3
"""Generate the themes in themes/ and the palette table in mods/nightglass/lib.js.

PALETTES below is the one source. Each palette has a neutral theme (the All view and the board) and one
theme per machine colour (the window tint):
  nightglass-<palette>-all     neutral
  nightglass-<palette>-<n>     machine colour n (1-based): the palette's canvas and chrome nudged a few
                               percent toward it, and it as the accent
themes/nightglass.json stays the layout's default: Night's neutral base.

Night is Glass (design/GLASS.md): alpha fills over a wallpaper. Its themes carry the opaque bases lib.js
builds those fills from:
  canvas   wallpaper base          chrome   glass base (the colour drawn at 50-72%)
  surface  glass over the wallpaper, opaque: the pane and terminal background
  raised / hover / selected / border / input   the raised, on, rim and well tones, opaque over surface
The other eight come from terminal palettes (design/redesign/Themes.dc.html): the pane and terminal
background is the palette's own background, chrome and canvas its darker steps, solid, no glass.

Re-run: python3 scripts/gen-themes.py   (rewrites themes/nightglass*.json, the PALETTES block of
mods/nightglass/lib.js, and copies that lib.js to the phone and toast mods)
"""
import json, pathlib, shutil

ROOT = pathlib.Path(__file__).resolve().parent.parent
LIB = ROOT / "mods/nightglass/lib.js"
LIB_COPIES = [ROOT / "mods/nightglass-phone/lib.js", ROOT / "mods/nightglass-toast/lib.js"]

# ---- Night (Glass) ----
WALL, GLASS = "#0e1016", "#0c0d12"
NEUTRAL_ACCENT = "#e6e7eb"
INK = "#0f1012"
NIGHT_ANSI = [
    "#15161e", "#f7768e", "#9ece6a", "#e0af68", "#7aa2f7", "#bb9af7", "#7dcfff", "#a9b1d6",
    "#414868", "#f7768e", "#9ece6a", "#e0af68", "#7aa2f7", "#bb9af7", "#7dcfff", "#c0caf5",
]
# How far the opaque bases move toward the hue, and the tone fills' white/black toward it.
BASE_TINT = {"canvas": 0.05, "chrome": 0.06}
FILL_TINT = {"white": 0.08, "black": 0.06}

# id, name; mach[0] is the All view's colour, mach[1:] the machine colours (a machine's pick is a slot,
# so Night's eight wrap onto the others' five). Night's slots keep the names of its old theme files
# (Blue = the old nightglass-blue, ...), which lib.js still reads from stored picks.
NIGHT = {
    "id": "night", "name": "Night", "fg": "#eceef2",
    "mach": [NEUTRAL_ACCENT, "#6e9bff", "#52c6f0", "#4fd1b8", "#86d46a", "#e5b45c", "#f58f5c", "#f0708a", "#a98bf5"],
    "labels": ["Blue", "Frost", "Teal", "Forest", "Dune", "Ember", "Rose", "Aurora"],
    "old": ["blue", "frost", "lagoon", "forest", "dune", "ember", "sakura", "aurora"],
}
# The design's eight, as Themes.dc.html gives them (rim is a colour with alpha over the panel).
PALETTES = [
    {"id": "storm", "name": "Storm", "canvas": "#1a1b26", "chrome": "#1f2335", "pane": "#24283b", "raised": "#3b4261", "rim": "#ffffff14",
     "fg": "#c0caf5", "muted": "#a9b1d6", "accent": "#7aa2f7", "ok": "#9ece6a", "warn": "#e0af68", "err": "#f7768e", "ink": "#1a1b26",
     "mach": ["#c0caf5", "#1abc9c", "#bb9af7", "#7aa2f7", "#f7768e", "#7dcfff"],
     "ansi": ["#1d202f", "#f7768e", "#9ece6a", "#e0af68", "#7aa2f7", "#bb9af7", "#7dcfff", "#a9b1d6", "#414868", "#f7768e", "#9ece6a", "#e0af68", "#7aa2f7", "#bb9af7", "#7dcfff", "#c0caf5"]},
    {"id": "moon", "name": "Moon", "canvas": "#191724", "chrome": "#2a273f", "pane": "#232136", "raised": "#393552", "rim": "#ffffff14",
     "fg": "#e0def4", "muted": "#908caa", "accent": "#c4a7e7", "ok": "#9ccfd8", "warn": "#f6c177", "err": "#eb6f92", "ink": "#191724",
     "mach": ["#e0def4", "#9ccfd8", "#c4a7e7", "#f6c177", "#eb6f92", "#3e8fb0"],
     "ansi": ["#393552", "#eb6f92", "#3e8fb0", "#f6c177", "#9ccfd8", "#c4a7e7", "#ea9a97", "#e0def4", "#6e6a86", "#eb6f92", "#3e8fb0", "#f6c177", "#9ccfd8", "#c4a7e7", "#ea9a97", "#e0def4"]},
    {"id": "frost", "name": "Frost", "canvas": "#242933", "chrome": "#3b4252", "pane": "#2e3440", "raised": "#434c5e", "rim": "#ffffff17",
     "fg": "#eceff4", "muted": "#aeb7c6", "accent": "#88c0d0", "ok": "#a3be8c", "warn": "#ebcb8b", "err": "#bf616a", "ink": "#1e222a",
     "mach": ["#eceff4", "#8fbcbb", "#b48ead", "#81a1c1", "#bf616a", "#88c0d0"],
     "ansi": ["#3b4252", "#bf616a", "#a3be8c", "#ebcb8b", "#81a1c1", "#b48ead", "#88c0d0", "#e5e9f0", "#4c566a", "#bf616a", "#a3be8c", "#ebcb8b", "#81a1c1", "#b48ead", "#8fbcbb", "#eceff4"]},
    {"id": "frappe", "name": "Frappé", "canvas": "#232634", "chrome": "#292c3c", "pane": "#303446", "raised": "#414559", "rim": "#ffffff14",
     "fg": "#c6d0f5", "muted": "#a5adce", "accent": "#ca9ee6", "ok": "#a6d189", "warn": "#e5c890", "err": "#e78284", "ink": "#232634",
     "mach": ["#c6d0f5", "#81c8be", "#ca9ee6", "#8caaee", "#e78284", "#99d1db"],
     "ansi": ["#51576d", "#e78284", "#a6d189", "#e5c890", "#8caaee", "#f4b8e4", "#81c8be", "#b5bfe2", "#626880", "#e78284", "#a6d189", "#e5c890", "#8caaee", "#f4b8e4", "#81c8be", "#a5adce"]},
    {"id": "forest", "name": "Forest", "canvas": "#1e2326", "chrome": "#272e33", "pane": "#2d353b", "raised": "#3d484d", "rim": "#ffffff14",
     "fg": "#d3c6aa", "muted": "#9da9a0", "accent": "#a7c080", "ok": "#a7c080", "warn": "#dbbc7f", "err": "#e67e80", "ink": "#1e2326",
     "mach": ["#d3c6aa", "#83c092", "#d699b6", "#7fbbb3", "#e67e80", "#e69875"],
     "ansi": ["#475258", "#e67e80", "#a7c080", "#dbbc7f", "#7fbbb3", "#d699b6", "#83c092", "#d3c6aa", "#859289", "#e67e80", "#a7c080", "#dbbc7f", "#7fbbb3", "#d699b6", "#83c092", "#d3c6aa"]},
    {"id": "dune", "name": "Dune", "canvas": "#1d2021", "chrome": "#282828", "pane": "#32302f", "raised": "#504945", "rim": "#ffffff14",
     "fg": "#ebdbb2", "muted": "#a89984", "accent": "#fabd2f", "ok": "#b8bb26", "warn": "#fabd2f", "err": "#fb4934", "ink": "#1d2021",
     "mach": ["#ebdbb2", "#8ec07c", "#d3869b", "#83a598", "#fb4934", "#fe8019"],
     "ansi": ["#282828", "#cc241d", "#98971a", "#d79921", "#458588", "#b16286", "#689d6a", "#a89984", "#928374", "#fb4934", "#b8bb26", "#fabd2f", "#83a598", "#d3869b", "#8ec07c", "#ebdbb2"]},
    {"id": "ash", "name": "Ash", "canvas": "#2b2b2b", "chrome": "#383838", "pane": "#3f3f3f", "raised": "#4f4f4f", "rim": "#ffffff17",
     "fg": "#dcdccc", "muted": "#b0b0a0", "accent": "#f0dfaf", "ok": "#9fc59f", "warn": "#f0dfaf", "err": "#dca3a3", "ink": "#2b2b2b",
     "mach": ["#dcdccc", "#93e0e3", "#dc8cc3", "#94bff3", "#dca3a3", "#dfaf8f"],
     "ansi": ["#4d4d4d", "#705050", "#60b48a", "#f0dfaf", "#506070", "#dc8cc3", "#8cd0d3", "#dcdccc", "#709080", "#dca3a3", "#c3bf9f", "#e0cf9f", "#94bff3", "#ec93d3", "#93e0e3", "#ffffff"]},
    {"id": "dawn", "name": "Dawn", "light": True, "canvas": "#dfdad9", "chrome": "#fffaf3", "pane": "#faf4ed", "raised": "#f2e9e1", "rim": "#0000001a",
     "fg": "#575279", "muted": "#6e6a86", "accent": "#907aa9", "ok": "#286983", "warn": "#ea9d34", "err": "#b4637a", "ink": "#fffaf3",
     "mach": ["#575279", "#56949f", "#907aa9", "#286983", "#b4637a", "#d7827e"],
     "ansi": ["#f2e9e1", "#b4637a", "#286983", "#ea9d34", "#56949f", "#907aa9", "#d7827e", "#575279", "#9893a5", "#b4637a", "#286983", "#ea9d34", "#56949f", "#907aa9", "#d7827e", "#575279"]},
]


def mix(top, base, a):
    """`top` at amount `a` over `base` (same as mix() in lib.js)."""
    pt = [int(top[i:i + 2], 16) for i in (1, 3, 5)]
    pb = [int(base[i:i + 2], 16) for i in (1, 3, 5)]
    return "#" + "".join(f"{round(x * a + y * (1 - a)):02x}" for x, y in zip(pt, pb))


def over(rgba, base):
    """An #rrggbbaa colour flattened onto an opaque base (theme files take #rrggbb only)."""
    return mix(rgba[:7], base, int(rgba[7:9], 16) / 255)


def night_theme(accent, hue=None):
    """Night (Glass). hue None = the neutral base (no nudge)."""
    canvas = mix(hue, WALL, BASE_TINT["canvas"]) if hue else WALL
    chrome = mix(hue, GLASS, BASE_TINT["chrome"]) if hue else GLASS
    surface = mix(chrome, canvas, 0.72)
    white = mix(hue, "#ffffff", FILL_TINT["white"]) if hue else "#ffffff"
    black = mix(hue, "#000000", FILL_TINT["black"]) if hue else "#000000"
    raised = mix(white, surface, 0.09)
    return {
        "background": surface,
        "foreground": "#eceef2",
        "selection": mix(accent, surface, 0.22),
        "cursor": "#eceef2",
        "ansi": NIGHT_ANSI,
        "colors": {
            "canvas": canvas,
            "chrome": chrome,
            "surface": surface,
            "popover": surface,
            "raised": raised,
            "hover": raised,
            "selected": mix(white, surface, 0.14),
            "border": mix(white, surface, 0.10),
            "input": mix(black, surface, 0.38),
            "foreground": "#eceef2",
            "muted": "#a8adba",
            "dim": "#a8adba",
            "accent": accent,
            "accent_foreground": INK,
            "solid": accent,
            "solid_foreground": INK,
            "working": "#5fd38d",
            "blocked": "#f0708a",
            "done": "#5fd38d",
            "idle": "#a8adba",
            "unknown": "#6b7080",
        },
    }


def palette_theme(p, hue=None):
    """A terminal palette. The pane and terminal background is the palette's own (never nudged), so agent
    output looks as its author tuned it; canvas and chrome take the machine tint. hue None = neutral."""
    light = p.get("light", False)
    canvas = mix(hue, p["canvas"], BASE_TINT["canvas"]) if hue else p["canvas"]
    chrome = mix(hue, p["chrome"], BASE_TINT["chrome"]) if hue else p["chrome"]
    pane, fg, muted = p["pane"], p["fg"], p["muted"]
    accent = hue or p["accent"]
    return {
        "background": pane,
        "foreground": fg,
        "selection": mix(accent, pane, 0.22),
        "cursor": fg,
        "ansi": p["ansi"],
        "colors": {
            "canvas": canvas,
            "chrome": chrome,
            "surface": pane,
            "popover": pane,
            "raised": p["raised"],
            "hover": p["raised"],
            "selected": mix(fg, p["raised"], 0.10),
            "border": over(p["rim"], pane),
            # a well (search pill, inputs): darker than the pane on a dark palette, a stronger line on a light one
            "input": mix(fg, pane, 0.20) if light else mix("#000000", pane, 0.38),
            "foreground": fg,
            "muted": muted,
            "dim": muted,
            "accent": accent,
            "accent_foreground": p["ink"],
            "solid": accent,
            "solid_foreground": p["ink"],
            "working": p["ok"],
            "blocked": p["err"],
            "done": p["ok"],
            "idle": muted,
            "unknown": mix(muted, pane, 0.5),
        },
    }


def write(name, t):
    (ROOT / "themes" / f"{name}.json").write_text(json.dumps(t, indent=2) + "\n")
    print(name, t["colors"]["canvas"], t["colors"]["chrome"], t["colors"]["accent"])


def js_palettes():
    """The PALETTES block of lib.js: what the mod needs at run time (no ANSI; cyan is the second ring colour)."""
    def obj(d):
        return "{ " + ", ".join(f"{k}: {json.dumps(v, ensure_ascii=False)}" for k, v in d.items()) + " }"
    # Night: only what the picker and the machine colours need (its tones come from the Glass build in lib.js).
    # name before id: scripts/check-phone.mjs reads `{ id: "..."` as a layout node reference.
    rows = [obj({"name": NIGHT["name"], "id": NIGHT["id"], "glass": True, "pane": night_theme(NEUTRAL_ACCENT)["background"],
                 "fg": NIGHT["fg"], "mach": NIGHT["mach"], "labels": NIGHT["labels"]})]
    for p in PALETTES:
        keep = {k: p[k] for k in ("name", "id", "canvas", "chrome", "pane", "raised", "rim", "fg", "muted", "accent", "ok", "warn", "err", "ink")}
        keep["light"] = p.get("light", False)
        keep["cyan"] = p["ansi"][6]
        keep["mach"] = p["mach"]
        rows.append(obj(keep))
    return ("// <palettes>: generated by scripts/gen-themes.py from its PALETTES table; edit there and re-run.\n"
            "export const PALETTES = [\n" + "".join(f"  {r},\n" for r in rows) + "];\n// </palettes>")


# Remove what an earlier run wrote (old names too), then write the current set.
for f in (ROOT / "themes").glob("nightglass*.json"):
    f.unlink()
# Night's neutral base: the layout's default theme, and the All view's.
write("nightglass", night_theme(NEUTRAL_ACCENT))
write("nightglass-night-all", night_theme(NEUTRAL_ACCENT))
for n, hue in enumerate(NIGHT["mach"][1:], 1):
    write(f"nightglass-night-{n}", night_theme(hue, hue))
# The old file names stay as copies: an installed app keeps the last applied theme's name in layouts/.state, and a
# layout whose stored theme has no file is not applied at all. The mod no longer asks for these.
write("nightglass-storm", night_theme(NEUTRAL_ACCENT))
for old, hue in zip(NIGHT["old"], NIGHT["mach"][1:]):
    write(f"nightglass-{old}", night_theme(hue, hue))
for p in PALETTES:
    write(f"nightglass-{p['id']}-all", palette_theme(p))
    for n, hue in enumerate(p["mach"][1:], 1):
        write(f"nightglass-{p['id']}-{n}", palette_theme(p, hue))

src = LIB.read_text()
a, b = src.index("// <palettes>"), src.index("// </palettes>") + len("// </palettes>")
LIB.write_text(src[:a] + js_palettes() + src[b:])
for c in LIB_COPIES:
    shutil.copyfile(LIB, c)
print("wrote the PALETTES block of", LIB.relative_to(ROOT), "and copied it to", ", ".join(str(c.relative_to(ROOT)) for c in LIB_COPIES))
