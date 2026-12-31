// Tests for the board's emulator lines (mods/nightglass/emuroute.js), no Herdr needed: node scripts/check-emuboard.mjs
//  - the plan: which cards are pinned, which phone each emulator gets, lanes, gutter offsets, the card's colour
//  - the phones' grid: at most 4 in a row on the wide board, 5 on the narrow one, then two rows
//  - no two lines touch, on many random boards (1-8 devices, any columns, two emulators on one agent)
import { emuPlan, pinFirst, linkSegments, sortDevs, slotHue, pinHeight, phoneSize, TILE_GAP, LANE0, LANE, matrixPlan, matrixSegments, splitRows, splitCells, laneRows, nextCard, isNarrow, gridOf, rowOf, colOf, WIDE_ROW, NARROW_ROW, CELL_GAP, GUT, CARD_TOP, CARD_GAP, COLS } from "../mods/nightglass/emuroute.js";

let fails = 0;
let seed = 7;
const rnd = (n) => { seed = (seed * 1103515245 + 12345) >>> 0; return (seed >>> 12) % n; }; // not the low bits: they repeat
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
eq("colours: one per slot, fixed; an unknown slot still gets one", [slotHue("emu"), slotHue("emu2"), slotHue("office"), slotHue("handset"), slotHue("tablet"), slotHue("surface")], [2, 8, 6, 1, 0, 1]);
{ // a device whose agent has no card on the Board (filtered out): a phone of its own, no line, no card pinned
  const devs = [{ slot: "tablet", address: "s/t9" }, { slot: "emu", address: "s/t1" }], k = cols(["s/t1"], ["s/t2"]);
  for (const p of [emuPlan(devs, k), matrixPlan(devs, k, 900, 1400)])
    eq(`no card: shown without a line (${p.matrix ? "narrow" : "wide"})`, [p.tiles.map(d => d.slot).sort(), p.links.map(l => l.slot), Object.values(p.colorOf)], [["emu", "tablet"], ["emu"], ["emu"]]);
}
eq("slots in a fixed order", sortDevs([{ slot: "office" }, { slot: "zz" }, { slot: "emu" }]).map(d => d.slot), ["emu", "office", "zz"]);

// ---- no two lines touch ----
const touch = (a, b) => { // axis-aligned segments, with a 4 px margin (line width 3)
  const box = (s) => [Math.min(s[0], s[2]) - 2, Math.min(s[1], s[3]) - 2, Math.max(s[0], s[2]) + 2, Math.max(s[1], s[3]) + 2];
  const [a0, a1, a2, a3] = box(a), [b0, b1, b2, b3] = box(b);
  return a0 <= b2 && b0 <= a2 && a1 <= b3 && b1 <= a3;
};
const SLOTS = ["emu", "emu2", "office", "desk", "desk2", "handset", "tablet", "zz"];
eq("grid: 4 in a row on the wide board, 5 on the narrow one, then two rows as even as they go", [[4, WIDE_ROW], [5, WIDE_ROW], [7, WIDE_ROW], [5, NARROW_ROW], [6, NARROW_ROW], [7, NARROW_ROW]].map(([n, m]) => (({ rows, cols }) => [rows, cols])(gridOf(n, m))),
  [[1, 4], [2, 3], [2, 4], [1, 5], [2, 3], [2, 4]]);
eq("grid: seven phones, each in its own place, the lower row's from the left", gridOf(7, 4).keys.map(k => [rowOf(k), colOf(k)]), [[1, 0], [0, 0], [1, 1], [0, 1], [1, 2], [0, 2], [0, 3]]);
eq("grid: one row while the panel is too low for two", [emuPlan(SLOTS.map(slot => ({ slot, address: "s/a" })), cols(["s/a"]), 560).grid.rows, emuPlan(SLOTS.map(slot => ({ slot, address: "s/a" })), cols(["s/a"]), 900).grid.rows], [1, 2]);
{ // no agents: the devices in their order, the upper row first
  const p = emuPlan(SLOTS.slice(0, 7).map(slot => ({ slot, address: null })), cols()), at = (r) => p.tiles.filter((_d, t) => rowOf(p.grid.keys[t]) === r).map(d => d.slot);
  eq("grid: phones without a line fill the upper row first", [at(0), at(1)], [["emu", "emu2", "office", "desk"], ["desk2", "handset", "tablet"]]);
}
{ // phones in two rows: both rows and what is round each phone fit the panel
  const a = 2.2, h = 1000, two = phoneSize(560, h, 4, a, 2), seven = phoneSize(560, h, 7, a);
  eq("phones: two rows of four fit the panel, and are larger than seven in a row", [2 * (two.h + 104) + 26 <= h, two.w > 1.7 * seven.w], [true, true]);
}
let boards = 0, crossed = 0, example = null;
for (let i = 0; i < 4000; i++) {
  const c = [[], [], [], []];
  const agents = 1 + rnd(10);
  for (let a = 0; a < agents; a++) c[rnd(4)].push(`s/t${a}`);
  const nd = 1 + rnd(8), devs = [];
  for (let d = 0; d < nd; d++) devs.push({ slot: SLOTS[d], address: rnd(8) ? `s/t${rnd(agents)}` : null }); // null: its agent has no card
  const p = emuPlan(devs, cols(...c));
  const colW = 300 + rnd(200), tileW = 150 + rnd(100); // one board: one width for every line
  const segs = p.links.map(l => linkSegments(l, colW, tileW, p.band));
  boards++;
  for (let x = 0; x < segs.length; x++) for (let y = x + 1; y < segs.length; y++)
    if (segs[x].some(s => segs[y].some(t => touch(s, t)))) { crossed++; example ??= { c, devs, links: p.links }; }
  if (p.links.some(l => l.lane > p.band - 6)) { crossed++; example ??= { lanes: p.links.map(l => l.lane) }; }
}
eq(`no two lines touch on ${boards} random boards`, crossed, 0);
if (example) console.log("  first:", JSON.stringify(example));

// ---- the narrow board: two by two, the panel underneath ----
eq("narrow: half a screen is, a whole one is not, an unmeasured one is not", [isNarrow(965), isNarrow(1600), isNarrow(undefined)], [true, false, false]);
eq("rows: halves when both fit; else needs you and working first, done and idle keep their least",
  [splitRows(800, [200, 300], [125, 125]), splitRows(800, [500, 200], [125, 125]), splitRows(800, [150, 600], [125, 125]), splitRows(800, [900, 900], [125, 125]), splitRows(800, [300, 900], [125, 125])],
  [400, 500, 200, 675, 300]);
eq("columns: halves; an empty one slim; a far emptier one a third when the other then holds two side by side",
  [splitCells(908, [3, 4]), splitCells(908, [0, 9]), splitCells(908, [2, 0]), splitCells(908, [0, 0]), splitCells(908, [1, 9]), splitCells(608, [1, 9])],
  [{ left: 450, lanes: [1, 1] }, { left: 150, lanes: [1, 2] }, { left: 750, lanes: [2, 1] }, { left: 450, lanes: [1, 1] }, { left: 300, lanes: [1, 2] }, { left: 300, lanes: [1, 1] }]);
eq("lanes: pinned outside with the overflow under them, the others inside; none pinned: by turns",
  [laneRows(["a", "b", "c", "d", "e"].map(row), [row("c")]), laneRows(["a", "b", "c", "d", "e"].map(row), [row("c")], 0), laneRows(["a", "b", "c"].map(row), [])].map(l => l.map(x => x.map(r => r.address).join(""))),
  [["abd", "ce"], ["abde", "c"], ["ac", "b"]]);
{ // five 72 px cards 8 px apart (392 px) in a 160 px list
  const h = [72, 72, 72, 72, 72], at = (dir, y) => nextCard(h, dir, y, 160);
  eq("wheel over the pinned cards: the next card below, the last one above, none past the ends",
    [at(1, 0), at(1, 80), at(1, 232), at(-1, 0), at(-1, 80), at(-1, 232)], [2, 3, -1, -1, 0, 2]);
}
{ // turning the wheel on always reaches the end and the start, whatever the cards' heights, in a list with room for each
  let stuck = 0;
  for (let i = 0; i < 2000; i++) {
    const h = Array.from({ length: 2 + rnd(8) }, () => [71, 92, 136][rnd(3)]), view = Math.max(...h) + rnd(200);
    const total = h.reduce((a, x) => a + x + CARD_GAP, -CARD_GAP), end = Math.max(0, total - view), top = (n) => h.slice(0, n).reduce((a, x) => a + x + CARD_GAP, 0);
    let off = 0;
    for (const dir of [1, -1]) {
      for (let t = 0; t < 20; t++) { // as scroll_to_item does: the least move that shows the card
        const n = nextCard(h, dir, off, view);
        if (n < 0) break;
        if (top(n) < off) off = top(n); else if (top(n) + h[n] > off + view) off = top(n) + h[n] - view;
      }
      if (Math.abs(off - (dir > 0 ? end : 0)) > 4) stuck++;
    }
  }
  eq("wheel over the pinned cards: never stuck before an end, on 2000 random lists", stuck, 0);
}
{ // the wide board, short: four pinned cards would hide the others
  const devs = ["emu", "emu2", "office", "desk"].map((slot, i) => ({ slot, address: `s/w${i}` })), k = cols([], [..."012345"].map(x => "s/w" + x));
  eq("wide: pinned cards leave the others room; without others, or a height, all stay", [emuPlan(devs, k, 520).pinned[1].length, emuPlan(devs, cols([], [..."0123"].map(x => "s/w" + x)), 520).pinned[1].length, emuPlan(devs, k).pinned[1].length], [3, 4, 4]);
}
{ // the user's screen: nothing waiting or done, nine working (four with an emulator), two idle
  const devs = ["emu", "emu2", "office", "desk"].map((slot, i) => ({ slot, address: `s/w${i}` }));
  const p = matrixPlan(devs, cols([], [..."012345678"].map(x => "s/w" + x), [], ["s/i", "s/j"]), 965, 1235);
  const lower = 1235 - p.band - p.panelH - CELL_GAP - p.top;
  eq("many working: every card shows at once, two side by side, all four lines", [p.links.length, p.cells[1].lanes, p.cells[3].lanes, p.top >= CARD_TOP + 9 + 5 * 73 + 4 * CARD_GAP, lower >= 125], [4, 2, 2, true, true]);
}
{ // the user's half screen: five emulators, all in Working, on a 965 x 1230 board
  const devs = ["emu", "emu2", "office", "desk", "desk2"].map((slot, i) => ({ slot, address: `s/w${i}` }));
  const p = matrixPlan(devs, cols([], ["w0", "w1", "w2", "w3", "w4", "w5", "w6", "w7", "w8"].map(a => "s/" + a), ["s/d"], ["s/i"]), 965, 1190);
  eq("half screen: all five cards pinned, each with a line", [p.pinned[1].length, p.links.length], [5, 5]);
  eq("Working's upper card: outermost, lowest lane, rightmost phone", [p.links[0].tile, p.links[0].lane, p.links[0].out < p.links[4].out], [4, LANE0 + 4 * LANE, true]);
  eq("Done and Idle keep room for a card", 1190 - p.band - p.panelH - CELL_GAP - p.top >= 125, true);
}
{ // a quarter-screen window: the panel would leave no room for a card
  const devs = [{ slot: "emu", address: "s/a" }], k = cols([], ["s/a", "s/b"]);
  const s = matrixPlan(devs, k, 660, 430), t = matrixPlan(devs, k, 660, 600);
  eq("too short: no panel, the columns get it all; tall enough: panel and line", [s.tiles.length, s.panelH, s.gut, s.top >= 125, t.tiles.length, t.links.length], [0, 0, 0, true, 1, 1]);
}
eq("no emulators: the grid alone", (({ gut, band, panelH, top, links }) => [gut, band, panelH, top, links.length])(matrixPlan([], cols(["a"], ["b"]), 900, 808)), [0, 0, 0, 400, 0]);
{
  let bad = 0, first = null, dropped = 0, short = 0, beside = 0, double = 0;
  const cellFits = (p, h) => p.links.length === 0 && p.top >= 104 && h - CELL_GAP - p.top >= 104;
  const N = 6000;
  for (let i = 0; i < N; i++) {
    const c = [[], [], [], []], agents = 1 + rnd(12);
    for (let a = 0; a < agents; a++) c[rnd(4)].push(`s/t${a}`);
    const devs = SLOTS.slice(0, 1 + rnd(8)).map(slot => ({ slot, address: rnd(8) ? `s/t${rnd(agents)}` : null }));
    const w = 600 + rnd(600), h = 500 + rnd(900), k = cols(...c), p = matrixPlan(devs, k, w, h);
    if (!p.tiles.length) { short++; if (cellFits(p, h)) continue; bad++; first ??= { why: "no room", w, h }; continue; }
    const segs = p.links.map(l => matrixSegments(p, l, w, h));
    let why = null;
    for (let x = 0; x < segs.length; x++) for (let y = x + 1; y < segs.length; y++)
      if (segs[x].some(s => segs[y].some(t => touch(s, t)))) why = "touch";
    if (p.links.some(l => l.lane > p.band - 6)) why = "lane outside the band";
    if (p.grid.rows === 2) double++;
    if (p.grid.cols > NARROW_ROW && h > 1000) why = "more than five in a row";
    if (p.links.some(l => l.out < 4 || l.out > p.gut - 4)) why = "a line outside its side";
    COLS.forEach((name, x) => { // an unpinned card can always be reached: a card's room beside or under the pinned ones
      const pins = p.pinned[x].length, ch = x < 2 ? p.top : h - p.band - p.panelH - CELL_GAP - p.top;
      if (p.cells[x].lanes === 1 && pins && pins < k[name].length && CARD_TOP + 9 + (pins + 1) * 73 + pins * CARD_GAP > ch) why = "no room to scroll";
      if (p.cells[x].lanes === 2 && pins) beside++;
      if (p.cells[x].lanes === 2 && pins && CARD_TOP + 9 + (pins + p.cells[x].under) * 73 > ch) why = "a card under the pinned ones cut off";
    });
    const cellH = [p.top, h - p.band - p.panelH - CELL_GAP - p.top];
    if (cellH.some((x, r) => x < (k[COLS[2 * r]].length + k[COLS[2 * r + 1]].length ? 125 : 104))) why = "no room for a card";
    if (p.links.some(l => l.y + 8 > cellH[l.row])) why = "a line from a card that does not fit";
    if (p.tiles.some(t => !t) || new Set(p.tiles).size !== devs.length) why = "a phone missing";
    if (p.links.length < devs.length) dropped++;
    if (why) { bad++; first ??= { why, w, h, c, devs, top: p.top, panelH: p.panelH }; }
  }
  eq(`narrow: lines apart, inside, from cards that fit, every phone there, on ${N} random boards`, bad, 0);
  if (first) console.log("  first:", JSON.stringify(first));
  console.log(`      (${dropped} of them too short for every line, ${short} for the panel; ${beside} cells with pinned cards beside the others; ${double} with two rows)`);
}

if (fails) { console.log(`\n${fails} failed`); process.exit(1); }
console.log("\nall passed");
