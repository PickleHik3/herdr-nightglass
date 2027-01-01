// Tests for the board's emulator lines (mods/nightglass/emuroute.js), no Herdr needed: node scripts/check-emuboard.mjs
//  - the plan: which cards are pinned, which phone each emulator gets, lanes, gutter offsets, the card's colour
//  - the phones' grid: one row on the wide board; at most 5 in a row on the narrow one, then two rows
//  - a column without cards: an upright capsule beside one with cards, a flat one in a row without any
//  - no two lines touch, on many random boards (1-8 devices, any columns, two emulators on one agent)
import { rowPlan, rowSegments, pinFirst, sortDevs, pinHeight, phoneSize, TILE_GAP, PANEL_PAD, LANE0, LANE, matrixPlan, matrixSegments, splitRows, splitCells, laneRows, nextCard, isNarrow, gridOf, rowOf, colOf, NARROW_ROW, CELL_GAP, CAP_W, CAP_H, GUT, PAD_IN, CARD_TOP, CARD_GAP, COLS } from "../mods/nightglass/emuroute.js";
import { slotHue, useViews } from "../mods/nightglass/leases.js";
import { text as viewsText } from "./fixture-views.mjs";

useViews(viewsText());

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

{ // the wide board without emulators: the cards of the columns that have some in lanes of 350 px or more, full-size cards
  const lanes = (k, w) => { const p = rowPlan([], k, w, 1200); return [p.tiles.length, p.cells.map(c => c.lanes), p.cells.some(c => c.compact || c.w != null)]; };
  const abc = [..."abcdefgh"];
  eq("wide, no emulators: lanes by the room the capsules leave, never more than the cards", [lanes(cols(abc, abc, abc, abc), 2250), lanes(cols([], abc, ["x"], abc), 2250), lanes(cols([], abc, [], abc), 2250), lanes(cols([], ["a"], [], abc), 2250), lanes(cols([], abc), 2250), lanes(cols(), 2250)],
    [[0, [1, 1, 1, 1], false], [0, [1, 2, 1, 2], false], [0, [1, 3, 1, 3], false], [0, [1, 1, 1, 3], false], [0, [1, 4, 1, 1], false], [0, [1, 1, 1, 1], false]]);
}
{ // capsules with emulators running
  const devs = [{ slot: "emu", address: "s/a" }], w = (k, width) => { const p = rowPlan(devs, k, width, 1200); return [p.cells.map(c => c.w), p.gut, p.links.length, p.top + p.band + p.panelH]; };
  eq("wide: empty columns are capsules, the others share the rest", [w(cols([], ["s/a"], [], ["s/b"]), 2250), w(cols([], [], [], ["s/a"]), 2250)], [[[CAP_W, 1051, CAP_W, 1051], GUT, 1, 1200], [[CAP_W, CAP_W, CAP_W, 2250 - 3 * CAP_W - 4 * GUT], GUT, 1, 1200]]);
  const none = rowPlan(devs, cols(), 1600, 1200), flat = matrixPlan(devs, cols(), 965, 1200);
  eq("no agents at all: four equal flat capsules, the phone without a line", [new Set(none.cells.map(c => c.w)).size, none.tiles.length, none.links.length, flat.top, flat.tiles.length], [1, 1, 0, CAP_H, 1]);
  const m = (k) => { const p = matrixPlan([], k, 965, 1200); return [p.top, p.cells[0].w, p.cells[2].w]; };
  eq("narrow: a row without cards is as high as its flat capsules, the other gets the rest; beside cards a capsule is upright",
    [m(cols([], ["a"])), m(cols([], [], ["a"])), m(cols([], ["a"], [], ["b"])), m(cols(["a"], [], ["b"], []))],
    [[1200 - CELL_GAP - CAP_H, CAP_W, 479], [CAP_H, 479, 957 - CAP_W], [596, CAP_W, CAP_W], [596, 957 - CAP_W, 957 - CAP_W]]);
}

{ // the board in the mockup: t18t waiting with emu, t18r and t18p working with lap and emu2
  const devs = [{ slot: "lap", address: "s/t18r" }, { slot: "emu", address: "s/t18t" }, { slot: "emu2", address: "s/t18p" }];
  const p = rowPlan(devs, cols(["s/t18t"], ["s/t18x", "s/t18r", "s/t18p"], [], ["s/t18m"]), 1600, 1200);
  eq("pinned: cards with an emulator, first in their column, in board order", p.pinned, [["s/t18t"], ["s/t18r", "s/t18p"], [], []]);
  eq("phones in the lines' order: by column, then the lower card first", [p.links.map(l => [l.address, l.tile]), p.tiles.map(d => d.slot)], [[["s/t18t", 0], ["s/t18p", 1], ["s/t18r", 2]], ["emu", "emu2", "lap"]]);
  const W = pinHeight({}, "waiting", true), O = pinHeight({}, "working", true);
  eq("a pinned card's line leaves its centre", p.links.map(l => l.y), [CARD_TOP + W / 2, CARD_TOP + O + CARD_GAP + O / 2, CARD_TOP + O / 2]);
  const edge = (c) => (c + 1) * p.cells[0].w + c * p.gut;
  eq("two lines in one gutter: the lower card's nearer its column", [p.links[1].sx - edge(1), p.links[2].sx - edge(1), p.links[0].x0], [GUT / 2 - 3, GUT / 2 + 3, edge(0) - PAD_IN]);
  eq("card colour: its emulator's", p.colorOf, { "s/t18t": "emu", "s/t18r": "lap", "s/t18p": "emu2" });
  eq("the rows fill the board", p.top + p.band + p.panelH, 1200);
  eq("pinFirst: pinned first, the rest in order", pinFirst(cols([], ["a", "b", "c"]).working, ["c"]), { pins: [row("c")], rest: [row("a"), row("b")] });
}
{ // an emulator whose agent is not on the board (filtered out): a phone, no line
  const p = rowPlan([{ slot: "emu", address: "x/t1" }, { slot: "lap", address: "s/t2" }], cols([], ["s/t2"]), 1600, 1200);
  eq("agent not shown: its phone comes after the linked ones, no line", [p.links.length, p.tiles.map(d => d.slot)], [1, ["lap", "emu"]]);
}
eq("wide: many cards get more than half the height, few leave it to the phones", [rowPlan([{ slot: "emu", address: "a" }], cols([], [..."abcdefghijkl"]), 1600, 1200), rowPlan([{ slot: "emu", address: "a" }], cols([], ["a"]), 1600, 1200)].map(p => p.panelH), [646, 720]);
eq("wide: too short for the panel and a card: no panel", [rowPlan([{ slot: "emu", address: "a" }], cols([], ["a"]), 1600, 380).tiles.length, rowPlan([{ slot: "emu", address: "a" }], cols([], ["a"]), 1600, 460).tiles.length], [0, 1]);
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
eq("colours: one per slot, fixed; an unknown slot still gets one", [slotHue("emu"), slotHue("emu2"), slotHue("lap"), slotHue("tablet"), slotHue("handset"), slotHue("surface")], [2, 8, 6, 1, 0, 2]);
{ // a device whose agent has no card on the Board (filtered out): a phone of its own, no line, no card pinned
  const devs = [{ slot: "handset", address: "s/t9" }, { slot: "emu", address: "s/t1" }], k = cols(["s/t1"], ["s/t2"]);
  for (const p of [rowPlan(devs, k, 1600, 1200), matrixPlan(devs, k, 900, 1400)])
    eq(`no card: shown without a line (${p.matrix ? "narrow" : "wide"})`, [p.tiles.map(d => d.slot).sort(), p.links.map(l => l.slot), Object.values(p.colorOf)], [["emu", "handset"], ["emu"], ["emu"]]);
}
eq("slots in a fixed order", sortDevs([{ slot: "lap" }, { slot: "zz" }, { slot: "emu" }]).map(d => d.slot), ["emu", "lap", "zz"]);

// ---- no two lines touch ----
const touch = (a, b) => { // axis-aligned segments, with a 4 px margin (line width 3)
  const box = (s) => [Math.min(s[0], s[2]) - 2, Math.min(s[1], s[3]) - 2, Math.max(s[0], s[2]) + 2, Math.max(s[1], s[3]) + 2];
  const [a0, a1, a2, a3] = box(a), [b0, b1, b2, b3] = box(b);
  return a0 <= b2 && b0 <= a2 && a1 <= b3 && b1 <= a3;
};
const SLOTS = ["emu", "emu2", "lap", "desk", "desk2", "tablet", "handset", "zz"];
{ // three to five phones: one row, or two where that draws them a tenth larger, and never for fewer lines
  const board = (n, w, h) => {
    const cols = { waiting: [1], working: [1, 2, 3, 4, 5], done: [1], idle: [1, 2, 3, 4] };
    for (const k of COLS) cols[k] = cols[k].map(i => ({ address: k + i }));
    const devs = SLOTS.slice(0, n).map((slot, i) => ({ slot, address: ["working1", "waiting1", "idle1", "working2", "working3"][i] }));
    const wOf = (p) => p.panelH ? phoneSize(w - 2 * PANEL_PAD, p.panelH, p.grid.cols, 2.2, p.grid.rows).w : 0, of = (p) => [wOf(p), p.links.length];
    return [undefined, NARROW_ROW, Math.ceil(n / 2)].map(most => of(matrixPlan(devs, cols, w, h, most)));
  };
  const bad = [];
  let twos = 0;
  for (let n = 3; n <= 5; n++) for (let w = 400; w < 1000; w += 15) for (let h = 700; h < 1500; h += 50) {
    const [got, one, two] = board(n, w, h), want = two[0] > one[0] * 1.1 && two[1] >= one[1] ? two : one;
    if (want === two) twos++;
    if (JSON.stringify(got) !== JSON.stringify(want)) bad.push([n, w, h, got, one, two]);
  }
  eq("grid: three to five phones stand as they are largest, one row or two, and keep their lines", [bad.slice(0, 3), twos > 100], [[], true]);
  eq("grid: four beside a terminal keep one row where two would be smaller", [board(4, 476, 1235)[0], board(4, 505, 1200)[0], board(5, 645, 1250)[0]].map(x => x[0] > 90), [true, true, true]);
  console.log("      476 x 1235, phones 1..5:", [1, 2, 3, 4, 5].map(n => board(n, 476, 1235)[0].join(" px, ") + " lines").join("; "));
}
eq("grid: 5 in a row on the narrow board, then two rows as even as they go", [5, 6, 7].map(n => (({ rows, cols }) => [rows, cols])(gridOf(n, NARROW_ROW))), [[1, 5], [2, 3], [2, 4]]);
eq("grid: seven phones, each in its own place, the lower row's from the left", gridOf(7, 4).keys.map(k => [rowOf(k), colOf(k)]), [[1, 0], [0, 0], [1, 1], [0, 1], [1, 2], [0, 2], [0, 3]]);
{ // phones in two rows: both rows and what is round each phone fit the panel
  const a = 2.2, h = 1000, two = phoneSize(560, h, 4, a, 2), seven = phoneSize(560, h, 7, a);
  eq("phones: two rows of four fit the panel, and are larger than seven in a row", [2 * (two.h + 104) + 26 <= h, two.w > 1.7 * seven.w], [true, true]);
}
{
  let bad = 0, first = null, short = 0, dropped = 0;
  const N = 6000;
  for (let i = 0; i < N; i++) {
    const c = [[], [], [], []], agents = 1 + rnd(12);
    for (let a = 0; a < agents; a++) c[rnd(4)].push(`s/t${a}`);
    const devs = SLOTS.slice(0, 1 + rnd(8)).map(slot => ({ slot, address: rnd(8) ? `s/t${rnd(agents)}` : null })); // null: its agent has no card
    const w = 1200 + rnd(1400), h = 380 + rnd(1100), k = cols(...c), p = rowPlan(devs, k, w, h);
    if (!p.tiles.length) { short++; if (h > 700) { bad++; first ??= { why: "no panel", w, h }; } continue; }
    const segs = p.links.map(l => rowSegments(p, l));
    let why = null;
    for (let x = 0; x < segs.length; x++) for (let y = x + 1; y < segs.length; y++)
      if (segs[x].some(s => segs[y].some(t => touch(s, t)))) why = "touch";
    if (p.links.some(l => l.lane > p.band - 6)) why = "lane outside the band";
    const ws = p.cells.map(c => c.w), edge = (c) => ws.slice(0, c + 1).reduce((a, b) => a + b, c * p.gut), filled = COLS.map(name => k[name].length > 0);
    if (filled.includes(true) && ws.some((x, i) => x !== (filled[i] ? ws[filled.indexOf(true)] : CAP_W))) why = "a column's width";
    if (p.cells.some((c, i) => c.lanes > 4 || c.lanes > Math.max(1, k[COLS[i]].length) || (c.lanes > 1 && c.w / c.lanes < 350))) why = "lanes";
    if (p.links.some(l => l.sx - edge(l.col) < 4 || l.sx - edge(l.col) > p.gut - 4)) why = "a line outside its gutter";
    if (edge(3) + (p.links.some(l => l.col === 3) ? p.gut : 0) > w || edge(3) + p.gut < w - 4) why = "not as wide as the board";
    if (p.links.some(l => l.y + 8 > p.top)) why = "a line from a card that does not fit";
    COLS.forEach((name, x) => {
      const pins = p.pinned[x].length;
      if (p.cells[x].lanes === 1 && pins && pins < k[name].length && CARD_TOP + 9 + (pins + 1) * 73 + pins * CARD_GAP > p.top) why = "no room to scroll";
      if (pins && p.cells[x].lanes > 2) why = "three lanes beside pinned cards";
      if (p.cells[x].lanes === 2 && pins && CARD_TOP + 9 + (pins + p.cells[x].under) * 73 > p.top) why = "a card under the pinned ones cut off";
      if (k[name].length && p.top < 125) why = "no room for a card";
    });
    if (p.tiles.some(t => !t) || new Set(p.tiles).size !== devs.length) why = "a phone missing";
    if (p.links.length < devs.length) dropped++;
    if (why) { bad++; first ??= { why, w, h, c, devs, top: p.top, panelH: p.panelH }; }
  }
  eq(`wide: lines apart, inside, from cards that fit, every phone there, on ${N} random boards`, bad, 0);
  if (first) console.log("  first:", JSON.stringify(first));
  console.log(`      (${dropped} of them with a phone without a line, ${short} too short for the panel)`);
}

// ---- the narrow board: two by two, the panel underneath ----
eq("narrow: half a screen is, a whole one is not, an unmeasured one is not", [isNarrow(965), isNarrow(1600), isNarrow(undefined)], [true, false, false]);
eq("rows: halves when both fit; else needs you and working first, done and idle keep their least",
  [splitRows(800, [200, 300], [125, 125]), splitRows(800, [500, 200], [125, 125]), splitRows(800, [150, 600], [125, 125]), splitRows(800, [900, 900], [125, 125]), splitRows(800, [300, 900], [125, 125])],
  [400, 500, 200, 675, 300]);
eq("columns: halves; an empty one slim; a far emptier one a third when the other then holds two side by side",
  [splitCells(908, [3, 4]), splitCells(908, [0, 9]), splitCells(908, [2, 0]), splitCells(908, [0, 0]), splitCells(908, [1, 9]), splitCells(608, [1, 9])],
  [{ left: 450, lanes: [1, 1] }, { left: CAP_W, lanes: [1, 2] }, { left: 900 - CAP_W, lanes: [2, 1] }, { left: 450, lanes: [1, 1] }, { left: 300, lanes: [1, 2] }, { left: 300, lanes: [1, 1] }]);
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
  const devs = ["emu", "emu2", "lap", "desk"].map((slot, i) => ({ slot, address: `s/w${i}` })), k = cols([], [..."012345"].map(x => "s/w" + x));
  eq("wide: the phones' row gives way to the pinned cards; on a shorter board the last ones are not pinned", [760, 660, 560].map(h => rowPlan(devs, k, 1600, h).pinned[1].length), [4, 3, 2]);
}
{ // the user's screen: nothing waiting or done, nine working (four with an emulator), two idle
  const devs = ["emu", "emu2", "lap", "desk"].map((slot, i) => ({ slot, address: `s/w${i}` }));
  const p = matrixPlan(devs, cols([], [..."012345678"].map(x => "s/w" + x), [], ["s/i", "s/j"]), 965, 1235);
  const lower = 1235 - p.band - p.panelH - CELL_GAP - p.top;
  eq("many working: every card shows at once, two side by side, all four lines", [p.links.length, p.cells[1].lanes, p.cells[3].lanes, p.top >= CARD_TOP + 9 + 5 * 73 + 4 * CARD_GAP, lower >= 125], [4, 2, 2, true, true]);
}
{ // the user's half screen: five emulators, all in Working, on a 965 x 1230 board
  const devs = ["emu", "emu2", "lap", "desk", "desk2"].map((slot, i) => ({ slot, address: `s/w${i}` }));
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
eq("no emulators: the grid alone", (({ gut, band, panelH, top, links }) => [gut, band, panelH, top, links.length])(matrixPlan([], cols(["a"], ["b"], [], ["c"]), 900, 808)), [0, 0, 0, 400, 0]);
{
  let bad = 0, first = null, dropped = 0, short = 0, beside = 0, double = 0;
  const rowFits = (k, r, x) => k[COLS[2 * r]].length + k[COLS[2 * r + 1]].length ? x >= 125 : r ? x >= CAP_H : x === CAP_H; // the lower row's own is the rest
  const cellFits = (p, h, k) => p.links.length === 0 && [p.top, h - CELL_GAP - p.top].every((x, r) => rowFits(k, r, x));
  const N = 6000;
  for (let i = 0; i < N; i++) {
    const c = [[], [], [], []], agents = 1 + rnd(12);
    for (let a = 0; a < agents; a++) c[rnd(4)].push(`s/t${a}`);
    const devs = SLOTS.slice(0, 1 + rnd(8)).map(slot => ({ slot, address: rnd(8) ? `s/t${rnd(agents)}` : null }));
    const w = 400 + rnd(800), h = 500 + rnd(900), k = cols(...c), p = matrixPlan(devs, k, w, h);
    if (!p.tiles.length) { short++; if (cellFits(p, h, k)) continue; bad++; first ??= { why: "no room", w, h }; continue; }
    const segs = p.links.map(l => matrixSegments(p, l, w, h));
    let why = null;
    for (let x = 0; x < segs.length; x++) for (let y = x + 1; y < segs.length; y++)
      if (segs[x].some(s => segs[y].some(t => touch(s, t)))) why = "touch";
    if (p.links.some(l => l.lane > p.band - 6)) why = "lane outside the band";
    if (p.grid.rows === 2) double++;
    if (p.links.some(l => l.reach < l.out + 6)) why = "a turn at the side past its phone";
    if (p.grid.cols > NARROW_ROW && h > 1000) why = "more than five in a row";
    if (p.links.some(l => l.out < 4 || l.out > p.gut - 4)) why = "a line outside its side";
    COLS.forEach((name, x) => { // an unpinned card can always be reached: a card's room beside or under the pinned ones
      const pins = p.pinned[x].length, ch = x < 2 ? p.top : h - p.band - p.panelH - CELL_GAP - p.top;
      if (p.cells[x].lanes === 1 && pins && pins < k[name].length && CARD_TOP + 9 + (pins + 1) * 73 + pins * CARD_GAP > ch) why = "no room to scroll";
      if (p.cells[x].lanes === 2 && pins) beside++;
      if (p.cells[x].lanes === 2 && pins && CARD_TOP + 9 + (pins + p.cells[x].under) * 73 > ch) why = "a card under the pinned ones cut off";
    });
    const cellH = [p.top, h - p.band - p.panelH - CELL_GAP - p.top];
    if (cellH.some((x, r) => !rowFits(k, r, x))) why = "no room for a card";
    if (!k.done.length && !k.idle.length && p.top !== CAP_H && cellH[1] !== CAP_H) why = "an empty lower row higher than its capsules";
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
