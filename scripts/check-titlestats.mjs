// Tests for the stats in the title row (mods/nightglass/titlestats.js), no Herdr needed: node scripts/check-titlestats.mjs
//  - when they stand there: the Board shows, and the sidebar is a rail or hidden
//  - what goes first where the row is narrow, and that it always fits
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
const H = globalThis.__title = { board: true, side: {}, zoom: 1 };
const dir = mkdtempSync(join(tmpdir(), "ng-titlestats-"));
let m;
try {
  writeFileSync(join(dir, "ui.mjs"), `const H = globalThis.__title;
export const div = 0, h_flex = 0, C = {}, MONO = "", dur = 0, ico = 0, level = 0, ring = 0, snapshot = 0, LOCAL = "", statsMachine = 0, upText = 0, mname = 0;
export const usageMachine = 0, usageData = 0, usageSpend = 0, ringColors = 0, resetIn = 0, toolIcon = 0;
export const layout = () => H.side, findNode = (n) => n, settings = () => ({ zoom: H.zoom }), boardShown = () => H.board;
`);
  writeFileSync(join(dir, "titlestats.mjs"), readFileSync(join(MOD, "titlestats.js"), "utf8").replace(/from "(gpui-kit|gpui-base|\.\/[a-z]+\.js)"/g, 'from "./ui.mjs"'));
  m = await import(pathToFileURL(join(dir, "titlestats.mjs")));
} finally { rmSync(dir, { recursive: true, force: true }); }

const shown = (o) => { Object.assign(H, { board: true, side: {}, zoom: 1 }, o); return m.titleStatsShown(); };
eq("the full sidebar has them itself: as shipped, resized, and as its narrowest", [{}, { size: { px: 264 } }, { size: { px: 160 } }].map(side => shown({ side })), [false, false, false]);
eq("a rail, or a hidden sidebar", [{ size: { px: 56 } }, { size: { px: 159 } }, { size: { px: 264 }, hidden: true }].map(side => shown({ side })), [true, true, true]);
eq("a zoomed-out sidebar is a rail when it is under 160 px on the screen (sidebar.js)", [shown({ side: { size: { px: 180 } }, zoom: 0.8 }), shown({ side: { size: { px: 150 } }, zoom: 1.2 })], [true, false]);
eq("only with the Board; a layout without a sidebar: none", [shown({ board: false, side: { size: { px: 56 } } }), shown({ side: null })], [false, false]);

const plan = (room, o) => { const p = m.titlePlan(room, o); return ["stats", "bars", "named", "rings", "spend"].filter(k => p[k]).join(" "); };
const all = { rings: [4, 1], spend: "$63/$200", name: "This computer" };
const order = []; for (let w = 1400; w >= 0; w--) { const p = plan(w, all); if (p !== order.at(-1)) order.push(p); }
eq("narrower: the bars go, the machine's name, the spend, the stats, the rings", order,
  ["stats bars named rings spend", "stats named rings spend", "stats rings spend", "stats rings", "rings", ""]);
eq("without usage: the stats alone", [plan(600, { name: "build" }), plan(100, { name: "build" })], ["stats bars named rings", "rings"]);
if (fails) { console.log(`${fails} failed`); process.exit(1); }
console.log("all ok");
