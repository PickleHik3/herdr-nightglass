// nightglass: where the board's emulator lines go (board.js draws them, emuboard.js the phones). No imports, so node can
// test it (scripts/check-emuboard.mjs).
//
// While an agent's emulator runs, the board moves over: the four columns narrow and the Emulators panel takes the
// right. A line in the emulator's colour runs from the agent's card to its phone like a metro line: out of the card's
// right edge, up the gutter beside that column, along the band above the columns, and down to the phone's station.
// Nothing is measured (on_size_change px disagree with layout px under zoom): the band and the gutters are flex cells
// in the same order and widths as the columns, each drawing its own piece, and a card with an emulator sits pinned at
// the top of its column at a fixed height, so its centre is known.
//
// No two lines cross. Links are taken in board order (columns left to right, cards top to bottom); the first takes
// the top lane and the rightmost phone, the next the lane below and the phone left of it, and so on. Within a gutter
// the upper card's line runs nearer its column. So a line's horizontal run is always above every later line's climb,
// and its drop always right of every later line's end.

export const GUT = 24;           // a gutter between columns (and before the panel) while the panel shows
export const BAND = 48;          // the band above the columns: three lanes
export const LANE0 = 12, LANE = 12;
export const T = 3, R = 8;       // line width, corner radius
export const PAD_IN = 9;         // a column's border and padding: from a card's right edge to the gutter
export const CARD_TOP = 43;      // a column's border, padding, header and gap: to its first card
export const CARD_GAP = 8;
// A pinned card's rows, each at a fixed height and line height (board.js card), so its height is known exactly: its
// border (2 + 2) and padding (9 + 9), then the machine row, the title, a waiting agent's question box (padding 12,
// label 14, gap 2, two 16 px lines), the report, the branch and folder, the buttons; 5 px between rows.
export const ROW = { machine: 18, title: 18, ask: 60, askLabel: 14, askLine: 16, sub: 16, where: 15, buttons: 28 };
export function pinHeight(r, k) {
  const rows = [ROW.machine, ROW.title];
  if (k === "waiting") rows.push(ROW.ask);
  else if (r?.report) rows.push(ROW.sub);
  if (r?.branch || r?.cwd) rows.push(ROW.where);
  rows.push(ROW.buttons);
  return 4 + 18 + rows.reduce((a, b) => a + b, 0) + 5 * (rows.length - 1);
}
export const STUB = 10;          // an agent with two emulators: its lines leave the card this far apart
export const PANEL_PAD = 17;     // the panel's border and side padding, mirrored by the band
export const TILE_GAP = 12;      // between phones, mirrored by the band
export const MID = 16;           // a phone's centre column, where its line comes down: exact centre without measuring
export const COLS = ["waiting", "working", "done", "idle"];
// The panel's rows around each phone: its stations, a phone's name and its meta line (emuboard.js).
export const STATIONS_H = 28, LABEL_H = 16, META_H = 16;

// A phone's size in the panel: as wide as its tile (the tiles row's width shared by `n` phones), unless that is
// taller than the panel has room for below the stations and the name, and above the meta line. Taken from the row's
// width every time, not from a tile width worked out once: a phone added in a panel that kept its size would keep
// the width of one fewer.
export function phoneSize(rowW, panelH, n, aspect) {
  const tile = (rowW - TILE_GAP * Math.max(0, n - 1)) / Math.max(1, n);
  const room = panelH - 2 - STATIONS_H - LABEL_H - META_H - 2 * 8 - 12;
  const w = Math.max(60, Math.floor(Math.min(tile, room > 0 ? room / aspect : Infinity)));
  return { w, h: Math.round(w * aspect) };
}

// The slots in a fixed order, each with its colour: an index into the palette's machine colours (lib.js PALETTES mach:
// 0 fg, 1 blue, 2 sky, 3 teal, 4 green, 5 amber, 6 orange, 7 rose, 8 violet). Away from the status colours.
export const SLOT_ORDER = ["emu", "emu2", "office", "omen", "omen2"];
const SLOT_HUE = { emu: 2, emu2: 8, office: 6, omen: 3, omen2: 7 };
const SPARE_HUES = [1];
export function slotHue(slot) {
  if (slot in SLOT_HUE) return SLOT_HUE[slot];
  let h = 0;
  for (const ch of String(slot)) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return SPARE_HUES[h % SPARE_HUES.length];
}
const slotRank = (s) => { const i = SLOT_ORDER.indexOf(s); return i < 0 ? SLOT_ORDER.length : i; };
export const sortDevs = (devs) => [...(devs ?? [])].sort((a, b) => slotRank(a.slot) - slotRank(b.slot) || String(a.slot).localeCompare(String(b.slot)));

// The plan for `devs` ([{ slot, address }]: the live emulators and their agents) over the board's columns (`cols`:
// { waiting, working, done, idle } of rows with `address`, as board.js shows them). Returns null without devs, else:
//   pinned  [c] -> addresses pinned at the top of column c, in order (cards with an emulator)
//   tiles   [t] -> the dev shown in phone t (left to right)
//   links   [{ slot, address, col, y, gx, lane, tile }]: y the line's height at the card (column px from its top),
//           gx its x in the gutter right of column `col`, lane its height in the band, tile its phone
//   colorOf { address -> slot }: the slot whose colour outlines that card (its first emulator)
export function emuPlan(devs, cols) {
  const list = sortDevs(devs);
  if (!list.length) return null;
  const by = new Map();
  for (const d of list) { if (!by.has(d.address)) by.set(d.address, []); by.get(d.address).push(d); }
  const pinned = [], links = [], colorOf = {};
  COLS.forEach((k, c) => {
    let y = CARD_TOP;
    const pins = [];
    for (const r of cols?.[k] ?? []) {
      const mine = by.get(r.address);
      if (!mine || pins.includes(r.address)) continue;
      pins.push(r.address);
      const h = pinHeight(r, k), mid = y + h / 2;
      mine.forEach((d, s) => links.push({ slot: d.slot, address: d.address, col: c, y: mid + (s - (mine.length - 1) / 2) * STUB }));
      colorOf[r.address] = mine[0].slot;
      y += h + CARD_GAP;
    }
    pinned.push(pins);
  });
  links.sort((a, b) => a.col - b.col || a.y - b.y);
  const n = list.length;
  links.forEach((l, i) => { l.lane = LANE0 + i * LANE; l.tile = n - 1 - i; });
  for (let c = 0; c < COLS.length; c++) {
    const g = links.filter(l => l.col === c), m = g.length;
    g.forEach((l, k) => { l.gx = GUT / 2 + (k - (m - 1) / 2) * 6; });
  }
  const tiles = new Array(n).fill(null);
  for (const l of links) tiles[l.tile] = list.find(d => d.slot === l.slot);
  const free = list.filter(d => !links.some(l => l.slot === d.slot));
  for (let t = 0; t < n; t++) if (!tiles[t]) tiles[t] = free.shift();
  return { pinned, tiles, links, colorOf };
}

// The board's order with the pinned cards first in their columns, the rest as they were.
export function pinFirst(rows, pins) {
  const set = new Set(pins ?? []);
  return { pins: (pins ?? []).map(a => rows.find(r => r.address === a)).filter(Boolean), rest: rows.filter(r => !set.has(r.address)) };
}

// Each link as straight segments in one frame, for tests: x in board px with columns `colW` wide, gutters GUT, the
// panel at the right with phones `tileW` wide; y in board px from the band's top (the columns start at BAND).
export function linkSegments(l, colW, tileW) {
  const gutL = (c) => (c + 1) * colW + c * GUT;   // a gutter's left edge
  const x0 = gutL(l.col) - PAD_IN, gx = gutL(l.col) + l.gx, y = BAND + l.y;
  const panelL = 4 * colW + 4 * GUT;
  const tx = panelL + PANEL_PAD + l.tile * (tileW + TILE_GAP) + tileW / 2;
  return [[x0, y, gx, y], [gx, y, gx, l.lane], [gx, l.lane, tx, l.lane], [tx, l.lane, tx, BAND + 24]];
}
