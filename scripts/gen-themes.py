#!/usr/bin/env python3
"""Generate the themes in themes/ and the palette table in mods/nightglass/lib.js.

Nightglass has one look in two appearances, soft cards: the sidebar and title row sit flush on a tinted backdrop
(warm grey in light, deep slate in dark) and the work (terminals, side panel, board columns, popups) floats on it as
cards with 16 px corners and soft shadows. No wallpaper. Glass is not a theme: it is the layout's `glass` switch,
which mods/nightglass/header.js (syncLook) writes into the layout, so these two files stay solid. Colour is
kept for what it tells you: which machine (the machine colours, on glyphs and tiles) and what an agent is doing
(working, waiting, done, idle). The window itself never takes a machine's colour.

  themes/nightglass.json         the dark half (named like the layout, so Settings lists it under this layout only)
  themes/nightglass-light.json   the light half

PALETTES below is the one source. Re-run: python3 scripts/gen-themes.py   (rewrites themes/nightglass*.json, the
PALETTES block of mods/nightglass/lib.js, and copies that lib.js to the phone and toast mods)
"""
import json, pathlib, shutil

ROOT = pathlib.Path(__file__).resolve().parent.parent
LIB = ROOT / "mods/nightglass/lib.js"
LIB_COPIES = [ROOT / "mods/nightglass-phone/lib.js", ROOT / "mods/nightglass-toast/lib.js"]

# The machine colours' names, slot by slot (the picker's tooltips).
LABELS = ["Blue", "Sky", "Teal", "Green", "Amber", "Orange", "Rose", "Violet"]

# mach[0] is the All view's colour, mach[1:] the eight machine colours. A machine's pick is stored as the dark
# palette's colour of its slot, so the dark slots must stay these values (older copies stored the same ones).
PALETTES = [
    {"id": "dark", "name": "Dark",
     "canvas": "#0f1115", "chrome": "#0f1115", "pane": "#181a20", "raised": "#262931", "rim": "#ffffff12",
     "fg": "#e9eaee", "muted": "#8c919b", "accent": "#e9eaee", "ok": "#4cc38a", "warn": "#e2a84b", "err": "#ef6b73",
     "ink": "#0f1115", "cyan": "#5ab8c8",
     "mach": ["#e9eaee", "#6e9bff", "#52c6f0", "#4fd1b8", "#86d46a", "#e5b45c", "#f58f5c", "#f0708a", "#a98bf5"],
     "ansi": ["#22252c", "#ef6b73", "#4cc38a", "#e2a84b", "#6e9bff", "#a98bf5", "#52c6f0", "#c8c8c4",
              "#5c5c62", "#ff8a90", "#6fd6a0", "#f0c070", "#8fb3ff", "#bea6ff", "#7dd6f5", "#f4f4f1"]},
    {"id": "light", "name": "Light", "light": True,
     "canvas": "#e9e6e1", "chrome": "#e9e6e1", "pane": "#ffffff", "raised": "#f3f1ed", "rim": "#00000012",
     "fg": "#1d1c1a", "muted": "#6e6a64", "accent": "#1d1c1a", "ok": "#17844f", "warn": "#a96400", "err": "#cf3443",
     "ink": "#ffffff", "cyan": "#137b93",
     "mach": ["#1d1c1a", "#2f63d6", "#0f82b0", "#0f8a73", "#3f8a24", "#a56b00", "#c4531c", "#c93659", "#7350d0"],
     "ansi": ["#1d1c1a", "#c8323f", "#17844f", "#996000", "#2f63d6", "#7350d0", "#0f7c95", "#77777d",
              "#9a968f", "#dd4655", "#1f9a5e", "#b77800", "#4378e8", "#8763e0", "#1593b0", "#3a3936"]},
]


def mix(top, base, a):
    """`top` at amount `a` over `base` (same as mix() in lib.js)."""
    pt = [int(top[i:i + 2], 16) for i in (1, 3, 5)]
    pb = [int(base[i:i + 2], 16) for i in (1, 3, 5)]
    return "#" + "".join(f"{round(x * a + y * (1 - a)):02x}" for x, y in zip(pt, pb))


def over(rgba, base):
    """An #rrggbbaa colour flattened onto an opaque base (theme files take #rrggbb only)."""
    return mix(rgba[:7], base, int(rgba[7:9], 16) / 255)


def theme(p):
    light = p.get("light", False)
    pane, fg, muted, accent = p["pane"], p["fg"], p["muted"], p["accent"]
    return {
        "background": pane,
        "foreground": fg,
        "selection": mix(fg, pane, 0.16 if light else 0.22),
        "cursor": fg,
        "ansi": p["ansi"],
        "colors": {
            "canvas": p["canvas"],
            "chrome": p["chrome"],
            "surface": pane,
            "popover": pane,
            "raised": p["raised"],
            "hover": p["raised"],
            "selected": mix(fg, p["raised"], 0.08),
            "border": over(p["rim"], pane),
            # a well (search pill, inputs): a step darker than the pane in both appearances
            "input": mix("#000000", pane, 0.04 if light else 0.38),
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
    print(name, t["colors"]["canvas"], t["colors"]["surface"], t["colors"]["border"])


def js_palettes():
    """The PALETTES block of lib.js: what the mod needs at run time (no ANSI)."""
    def obj(d):
        return "{ " + ", ".join(f"{k}: {json.dumps(v, ensure_ascii=False)}" for k, v in d.items()) + " }"
    rows = []
    for p in PALETTES:
        # name before id: scripts/check-phone.mjs reads `{ id: "..."` as a layout node reference.
        keep = {k: p[k] for k in ("name", "id", "canvas", "chrome", "pane", "raised", "rim", "fg", "muted", "accent", "ok", "warn", "err", "ink", "cyan")}
        keep["light"] = p.get("light", False)
        keep["mach"] = p["mach"]
        keep["labels"] = LABELS
        rows.append(obj(keep))
    return ("// <palettes>: generated by scripts/gen-themes.py from its PALETTES table; edit there and re-run.\n"
            "export const PALETTES = [\n" + "".join(f"  {r},\n" for r in rows) + "];\n// </palettes>")


# Remove what an earlier run wrote (the old per-machine files too), then write the current set.
for f in (ROOT / "themes").glob("nightglass*.json"):
    f.unlink()
dark, light = (theme(p) for p in PALETTES)
write("nightglass", dark)
write("nightglass-light", light)

src = LIB.read_text()
a, b = src.index("// <palettes>"), src.index("// </palettes>") + len("// </palettes>")
LIB.write_text(src[:a] + js_palettes() + src[b:])
for c in LIB_COPIES:
    shutil.copyfile(LIB, c)
print("wrote the PALETTES block of", LIB.relative_to(ROOT), "and copied it to", ", ".join(str(c.relative_to(ROOT)) for c in LIB_COPIES))
