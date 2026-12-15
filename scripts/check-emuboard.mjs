// Tests for the board's emulator lines (mods/nightglass/emuroute.js), no Herdr needed: node scripts/check-emuboard.mjs
//  - the plan: which cards are pinned, which phone each emulator gets, lanes, gutter offsets, the card's colour
//  - no two lines touch, on many random boards (1-3 emulators, any columns, two emulators on one agent)
import { emuPlan, pinFirst, linkSegments, sortDevs, slotHue, pinHeight, phoneSize, TILE_GAP, BAND, LANE0, LANE, GUT, CARD_TOP, CARD_GAP } from "../mods/nightglass/emuroute.js";

let fails = 0;
const eq = (name, got, want) => {
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) console.log("ok  ", name);
  else { fails++; console.log("FAIL", name, "\n  got ", g, "\n  want", w); }
};
const row = (address) => ({ address });
const cols = (w = [], k = [], d = [], i = []) => ({ waiting: w.map(row), working: k.map(row), done: d.map(row), idle: i.map(row) });

eq("no emulators: no plan", emuPlan([], cols(["a"])), null);

{ // the board in the mockup: t18t waiting with emu, t18r and t18p working with office and emu2
  const devs = [{ slot: "office", address: "s/t18r" }, { slot: "emu", address: "s/t18t" }, { slot: "emu2", address: "s/t18p" }];
  const p = emuPlan(devs, cols(["s/t18t"], ["s/t18x", "s/t18r", "s/t18p"], [], ["s/t18m"]));
  eq("pinned: cards with an emulator, first in their column, in board order", p.pinned, [["s/t18t"], ["s/t18r", "s/t18p"], [], []]);
  eq("first link (leftmost column): top lane, rightmost phone", [p.links[0].address, p.links[0].lane, p.links[0].tile], ["s/t18t", LANE0, 2]);
  eq("then down the column: next lanes, phones to the left", p.links.slice(1).map(l => [l.address, l.lane, l.tile]), [["s/t18r", LANE0 + LANE, 1], ["s/t18p", LANE0 + 2 * LANE, 0]]);
  eq("phones left to right", p.tiles.map(d => d.slot), ["emu2", "office", "emu"]);
  const W = pinHeight({}, "waiting"), O = pinHeight({}, "working");
  eq("a pinned card's line leaves its centre", [p.links[0].y, p.links[1].y, p.links[2].y],
    [CARD_TOP + W / 2, CARD_TOP + O / 2, CARD_TOP + O + CARD_GAP + O / 2]);
  eq("two lines in one gutter: the upper card's nearer its column", [p.links[1].gx, p.links[2].gx], [GUT / 2 - 3, GUT / 2 + 3]);
  eq("card colour: its emulator's", p.colorOf, { "s/t18t": "emu", "s/t18r": "office", "s/t18p": "emu2" });
  eq("pinFirst: pinned first, the rest in order", pinFirst(cols([], ["a", "b", "c"]).working, ["c"]), { pins: [row("c")], rest: [row("a"), row("b")] });
}
{ // an emulator whose agent is not on the board (filtered out): a phone, no line
  const p = emuPlan([{ slot: "emu", address: "x/t1" }, { slot: "office", address: "s/t2" }], cols([], ["s/t2"]));
  eq("agent not shown: its phone takes a free place, no line", [p.links.length, p.tiles.map(d => d.slot)], [1, ["emu", "office"]]);
}
eq("pinned heights: the card's own rows at fixed heights, 5 px apart (border 4, padding 18)",
  [pinHeight({}, "working"), pinHeight({ report: "x", branch: "main" }, "done"), pinHeight({ cwd: "/x" }, "waiting"), pinHeight({ report: "x" }, "waiting")],
  [4 + 18 + 18 + 18 + 28 + 10, 4 + 18 + 18 + 18 + 16 + 15 + 28 + 20, 4 + 18 + 18 + 18 + 60 + 15 + 28 + 20, 4 + 18 + 18 + 18 + 60 + 28 + 15]);
{ // phones: the row's width shared by the phones there now, fitted to the panel's height
  const row = 646, tall = 1240, a = 2.2;
  const one = phoneSize(row, tall, 1, a), two = phoneSize(row, tall, 2, a), three = phoneSize(row, tall, 3, a);
  eq("phones: three in the row each get a third of it, not two's half (a third emulator in an unchanged panel)",
    [three.w, two.w], [Math.floor((row - 2 * TILE_GAP) / 3), Math.floor((row - TILE_GAP) / 2)]);
  eq("phones: one alone is held by the panel's height", one.h <= tall - 2 - 28 - 16 - 16 - 16 - 12, true);
  const fits = [1, 2, 3].every(n => { const p = phoneSize(row, tall, n, a); return n * p.w + (n - 1) * TILE_GAP <= row; });
  eq("phones: n phones and their gaps fit the row", fits, true);
}
eq("colours: one per slot, fixed; an unknown slot still gets one", [slotHue("emu"), slotHue("emu2"), slotHue("office"), [1, 3, 7].includes(slotHue("tablet"))], [2, 8, 6, true]);
eq("slots in a fixed order", sortDevs([{ slot: "office" }, { slot: "zz" }, { slot: "emu" }]).map(d => d.slot), ["emu", "office", "zz"]);

// ---- no two lines touch ----
const touch = (a, b) => { // axis-aligned segments, with a 4 px margin (line width 3)
  const box = (s) => [Math.min(s[0], s[2]) - 2, Math.min(s[1], s[3]) - 2, Math.max(s[0], s[2]) + 2, Math.max(s[1], s[3]) + 2];
  const [a0, a1, a2, a3] = box(a), [b0, b1, b2, b3] = box(b);
  return a0 <= b2 && b0 <= a2 && a1 <= b3 && b1 <= a3;
};
let seed = 7;
const rnd = (n) => { seed = (seed * 1103515245 + 12345) >>> 0; return seed % n; };
let boards = 0, crossed = 0, example = null;
for (let i = 0; i < 4000; i++) {
  const c = [[], [], [], []];
  const agents = 1 + rnd(10);
  for (let a = 0; a < agents; a++) c[rnd(4)].push(`s/t${a}`);
  const nd = 1 + rnd(3), devs = [];
  for (let d = 0; d < nd; d++) devs.push({ slot: ["emu", "emu2", "office"][d], address: `s/t${rnd(agents)}` });
  const p = emuPlan(devs, cols(...c));
  const colW = 300 + rnd(200), tileW = 150 + rnd(100); // one board: one width for every line
  const segs = p.links.map(l => linkSegments(l, colW, tileW));
  boards++;
  for (let x = 0; x < segs.length; x++) for (let y = x + 1; y < segs.length; y++)
    if (segs[x].some(s => segs[y].some(t => touch(s, t)))) { crossed++; example ??= { c, devs, links: p.links }; }
  if (p.links.some(l => l.lane > BAND - 6)) { crossed++; example ??= { lanes: p.links.map(l => l.lane) }; }
}
eq(`no two lines touch on ${boards} random boards`, crossed, 0);
if (example) console.log("  first:", JSON.stringify(example));

if (fails) { console.log(`\n${fails} failed`); process.exit(1); }
console.log("\nall passed");
