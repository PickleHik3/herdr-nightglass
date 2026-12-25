// Tests for which window buttons Nightglass draws (mods/nightglass/winbuttons.js), no Herdr needed:
// node scripts/check-winbuttons.mjs
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const MOD = join(dirname(fileURLToPath(import.meta.url)), "../mods/nightglass");
let fails = 0;
const eq = (name, got, want) => {
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) console.log("ok  ", name);
  else { fails++; console.log("FAIL", name, "\n  got ", g, "\n  want", w); }
};

const T = globalThis.__t = { win: null, opts: {}, ran: [] };
const dir = mkdtempSync(join(tmpdir(), "ng-winbuttons-"));
let mod;
try {
  // An element that keeps its id and click handler; every other call chains.
  writeFileSync(join(dir, "base.mjs"), `export const h_flex = () => {
  const el = new Proxy({}, { get: (o, k) => k in o ? o[k] : k === "id" ? (v) => { o.name = v; return el; } : k === "on_click" ? (f) => { o.click = f; return el; } : () => el });
  return el;
};\n`);
  writeFileSync(join(dir, "herdr.mjs"), "export const window = () => globalThis.__t.win, run = (c) => { globalThis.__t.ran.push(c); };\n");
  writeFileSync(join(dir, "lib.mjs"), "export const C = {}, ico = () => null, stop = () => {}, layoutOption = (k) => globalThis.__t.opts[k];\n");
  writeFileSync(join(dir, "winbuttons.mjs"), readFileSync(join(MOD, "winbuttons.js"), "utf8")
    .replace('"gpui-base"', '"./base.mjs"').replace('"herdr"', '"./herdr.mjs"').replace('"./lib.js"', '"./lib.mjs"'));
  mod = await import(pathToFileURL(join(dir, "winbuttons.mjs")));
} finally { rmSync(dir, { recursive: true, force: true }); }

const ALL = ["tn-win-min", "tn-win-max", "tn-win-close"], CLOSE = ["tn-win-close"];
const shown = (win, opts = {}) => { T.win = win; T.opts = opts; return mod.windowButtons(26, {}).map(e => e.name); };
const linux = { platform: "linux", titlebar: "none", buttons: false };

eq("Linux, the app leaves the buttons to the layout (GNOME, KDE): all three", shown({ ...linux, buttons: true }), ALL);
eq("the option does not take those away", shown({ ...linux, buttons: true }, { close_button: false }), ALL);
eq("Linux, the desktop says it decorates (Hyprland): close alone", shown(linux, { close_button: true }), CLOSE);
eq("the same on an app or layout without the option", shown(linux), CLOSE);
eq("the option turned off: none", shown(linux, { close_button: false }), []);
eq("Linux with the system's own title bar: none", shown({ ...linux, titlebar: "system" }), []);
eq("macOS draws its own: none", shown({ ...linux, platform: "macos" }), []);
eq("Windows: all three", shown({ platform: "windows", titlebar: "none", buttons: true }), ALL);
eq("no window (herdr-app check): none", shown(null), []);
T.win = linux; T.opts = {};
mod.windowButtons(26, {})[0].click();
eq("a click on the lone button closes the window", T.ran, ["window.close"]);

console.log(fails ? `\n${fails} failed` : "\nall passed");
process.exit(fails ? 1 : 0);
