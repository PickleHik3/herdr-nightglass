// Tests for a pane's one title (mods/nightglass/data.js), no Herdr needed: node scripts/check-titles.mjs
//  - the order: the pane's name, the terminal's title, a shell's folder, the program, the address
//  - a sidebar row (snapshot) and the pane header (paneTitle) say the same for every pane, before and after a rename
//  - nothing in the mod works out a terminal's title another way
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const MOD = join(dirname(fileURLToPath(import.meta.url)), "../mods/nightglass");
const src = (f) => readFileSync(join(MOD, f), "utf8");
let fails = 0;
const eq = (name, got, want) => {
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) console.log("ok  ", name);
  else { fails++; console.log("FAIL", name, "\n  got ", g, "\n  want", w); }
};

const claude = { name: "Claude Code", shell: false }, bash = { name: "bash", shell: true };
const pane = (n, o) => ({ pane: `p${n}`, terminal: `server/t${n}`, tab: "tb1", title: "", name: null, cwd: null, status: null, program: bash, ...o });
const PANES = [
  pane(1, { status: "working", program: claude, title: "Pane title sync", cwd: "/home/u/Projects/x" }),
  pane(2, { status: "idle", program: claude, title: "Claude Code", name: "X11 vs Wayland Bench", cwd: "/home/u/x" }),
  pane(3, { status: "idle", program: claude, cwd: "/home/u/x" }),
  pane(4, { cwd: "/home/u/Projects/x/" }),
  pane(5, { title: "npm test", cwd: "/home/u/x" }),
  pane(6, {}),
  pane(7, { program: null }),
  pane(8, { title: "htop", name: "  " }),
  pane(9, { program: { name: "node", shell: false }, cwd: "/home/u/x" }),
];
globalThis.__herdr = { PANES };

const dir = mkdtempSync(join(tmpdir(), "ng-titles-"));
let data;
try {
  writeFileSync(join(dir, "herdr.mjs"), `const { PANES } = globalThis.__herdr;
export const spaces = () => [{ id: "s1", name: "x", machine: "server", active: true, tabs: [{ id: "tb1", name: "workers 1", named: true, active: true, panes: 9 },
  { id: "tb2", name: "Files", named: true, panes: 1 }, { id: "tb3", name: "3", named: false, panes: 1 }, { id: "tb4", name: "Two", named: true, panes: 2 }] }];
export const machines = () => [{ name: null, layout: "ready" }, { name: "server", layout: "ready" }];
export const panes = () => PANES;
export const agents = () => PANES.filter(p => p.status).map(p => ({ address: p.terminal, title: p.title, pane_name: p.name, program: p.program }));
export const terminals = () => PANES.map(p => ({ address: p.terminal }));
export const focused = () => null, home = () => "/home/u", shared = () => null, setShared = () => null, hc = () => null;
`);
  writeFileSync(join(dir, "lib.mjs"), "export const notePulse = () => {}, PULSE_MS = 0, windowHidden = () => false, dur = () => 0;\n");
  writeFileSync(join(dir, "data.mjs"), src("data.js").replace('from "herdr"', 'from "./herdr.mjs"').replace('from "./live.js"', 'from "./herdr.mjs"').replace('from "./lib.js"', 'from "./lib.mjs"'));
  data = await import(pathToFileURL(join(dir, "data.mjs")));
} finally { rmSync(dir, { recursive: true, force: true }); }

const { snapshot, paneTitle, paneFolder } = data;
const rows = () => snapshot().rows.map(r => r.title);
eq("the order: name, title, a shell's folder, program, address", rows(),
  ["Pane title sync", "X11 vs Wayland Bench", "Claude Code", "~/Projects/x", "npm test", "bash", "t7", "htop", "node"]);
eq("row and header agree", rows(), PANES.map(paneTitle));
PANES[0].name = "My name";
eq("a rename shows in both", [rows()[0], paneTitle(PANES[0])], ["My name", "My name"]);
PANES[0].name = null; PANES[0].title = "Next task";
eq("the name taken off: what the agent advertises now, in both", [rows()[0], paneTitle(PANES[0])], ["Next task", "Next task"]);
eq("mod panes: name, title, mod", [{ mod: "m", name: "N", title: "T" }, { mod: "m", title: "T" }, { mod: "m" }, null].map(paneTitle), ["N", "T", "m", ""]);
eq("a mod pane alone in a named tab: the tab's name, under the pane's own", [{ mod: "files", title: "files", tab: "tb2" }, { mod: "files", title: "files", tab: "tb2", name: "Mine" },
  { mod: "files", title: "files", tab: "tb3" }, { mod: "files", title: "files", tab: "tb4" }].map(paneTitle), ["Files", "Mine", "files", "files"]);
const pi = { key: "pi", name: "Pi", shell: false };
eq("pi's own \"π - \" goes (its icon stands there), a name or another program's title stays whole", [pane(1, { program: pi, title: "π - launcher" }), pane(1, { program: pi, title: "π - x", name: "π - mine" }),
  pane(1, { program: pi, title: "π -" }), pane(1, { program: claude, title: "π - notes" })].map(paneTitle), ["launcher", "π - mine", "π -", "π - notes"]);
eq("folders", ["/home/u", "/home/u/", "/Users/u/a/", "/srv/x/", "/", "/homestead/u/x", null].map(cwd => paneFolder({ cwd })), ["~", "~", "~/a", "/srv/x", "/", "/homestead/u/x", ""]);

const code = ["sidebar.js", "strip.js", "board.js", "data.js"].map(f => [f, src(f)]);
eq("only paneTitle reads a pane's or an agent's title", code.filter(([, s]) => /\b(p|a|agent)\??\.title\b/.test(s.replace(/export function paneTitle[\s\S]*?\n}\n/, ""))).map(([f]) => f), []);

console.log(fails ? `${fails} failed` : "all passed");
process.exit(fails ? 1 : 0);
