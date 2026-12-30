// nightglass: where the board's emulator lines go (board.js draws them, emuboard.js the phones). No imports, so node can
// test it (scripts/check-emuboard.mjs).
//
// While an agent's emulator runs, the board moves over: the four columns narrow and the Emulators panel takes the
// right. A line in the emulator's colour runs from the agent's card to its phone like a metro line: out of the card's
// right edge, up the gutter beside that column, along the band above the columns, and down to the phone's station.
// Nothing is measured there (on_size_change px disagree with layout px under zoom): the band and the gutters are flex cells
// in the same order and widths as the columns, each drawing its own piece, and a card with an emulator sits pinned at
// the top of its column at a fixed height, so its centre is known.
//
// No two lines cross. Links are taken in board order (columns left to right, cards top to bottom); the first takes
// the top lane and the rightmost phone, the next the lane below and the phone left of it, and so on. Within a gutter
// the upper card's line runs nearer its column. So a line's horizontal run is always above every later line's climb,
// and its drop always right of every later line's end.
//
// More phones than fit one row (WIDE_ROW, NARROW_ROW) stand in two (gridOf). A line to the lower row goes down the gap left
// of its phone's column, past the upper phone, and enters its station from the side. Phones are numbered by where their
// lines come down, left to right, so what is said above holds for two rows as well.

export const GUT = 24;           // a gutter between columns (and before the panel) while the panel shows
export const BAND = 48;          // the band above the columns: three lanes; it grows for more (plan.band)
export const LANE0 = 12, LANE = 12;
export const T = 3, R = 8;       // line width, corner radius
export const PAD_IN = 9;         // a column's border and padding: from a card's right edge to the gutter
export const CARD_TOP = 43;      // a column's border, padding, header and gap: to its first card
export const CARD_GAP = 8;
// A pinned card's rows, each at a fixed height and line height (board.js card), so its height is known exactly: its
// border (2 + 2) and padding (9 + 9), then the machine row, the title, a waiting agent's question box (padding 12,
// label 14, gap 2, two 16 px lines), the report, the branch and folder, the buttons; 5 px between rows.
export const ROW = { machine: 18, title: 18, ask: 60, askLabel: 14, askLine: 16, sub: 16, where: 15, buttons: 28 };
// `compact`: the narrow board's card (matrixPlan): the branch and folder in the machine row, the buttons in the title's.
export function pinHeight(r, k, compact = false) {
  if (compact) return 4 + 18 + ROW.machine + 5 + ROW.buttons + (k === "waiting" ? 5 + ROW.ask : r?.report ? 5 + ROW.sub : 0);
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
// The panel's rows around each phone: its stations, a phone's name, its meta line and its lease's time (emuboard.js).
export const STATIONS_H = 28, LABEL_H = 16, META_H = 16, LEFT_H = 20;
export const ROW_GAP = 12;       // between the panel's two rows of phones
const TILE_ROWS = STATIONS_H + LABEL_H + META_H + LEFT_H + 3 * 8; // a tile without its phone
const PHONE_MIN = 132;           // the narrowest phone, 60 px, at 2.2 times its width
const panelRows = (rows) => 2 + 12 + rows * TILE_ROWS + (rows - 1) * ROW_GAP; // the panel without its phones
const panelMin = (rows) => panelRows(rows) + rows * PHONE_MIN;

// The most phones in a row: on the wide board, whose panel is 30% of it, and on the narrow one, whose panel has its full width.
export const WIDE_ROW = 4, NARROW_ROW = 5;
// `n` phones, at most `most` in a row: { rows, cols, keys }. Two rows at most, as even as they go, the upper one full.
// keys[t]: where phone t's line comes down, left to right: 2c + 1 the middle of column c (its upper phone), 2c the gap
// left of column c (its lower phone).
export function gridOf(n, most) {
  const rows = n > most ? 2 : 1, cols = Math.ceil(n / rows), keys = [];
  for (let c = 0; c < cols; c++) { if (rows === 2 && c < n - cols) keys.push(2 * c); keys.push(2 * c + 1); }
  return { rows, cols, keys };
}
export const rowOf = (key) => key % 2 ? 0 : 1;
export const colOf = (key) => key >> 1;
// The places no line goes to, the upper row's first.
const freeTiles = (tiles, { keys }) => keys.map((_k, t) => t).filter(t => !tiles[t]).sort((a, b) => rowOf(keys[a]) - rowOf(keys[b]) || a - b);
// The gap line's left edge is this far left of its column: whole px, as the band and the panel draw it apart and must meet.
export const GAP_L = 7;

// A phone's size in the panel: as wide as its tile (the tiles row's width shared by `n` phones), unless that is
// taller than its row (one of `rows`) has room for below the stations and the name, and above the meta line and the time. Taken from the row's
// width every time, not from a tile width worked out once: a phone added in a panel that kept its size would keep
// the width of one fewer.
export function phoneSize(rowW, panelH, n, aspect, rows = 1) {
  const tile = (rowW - TILE_GAP * Math.max(0, n - 1)) / Math.max(1, n);
  const room = Math.floor((panelH - panelRows(rows)) / rows);
  const w = Math.max(60, Math.floor(Math.min(tile, room > 0 ? room / aspect : Infinity)));
  return { w, h: Math.round(w * aspect) };
}

// The slots in a fixed order, each with its colour: an index into the palette's machine colours (lib.js PALETTES mach:
// 0 fg, 1 blue, 2 sky, 3 teal, 4 green, 5 amber, 6 orange, 7 rose, 8 violet). Away from the status colours.
export const SLOT_ORDER = ["emu", "emu2", "office", "desk", "desk2", "handset", "tablet"];
const SLOT_HUE = { emu: 2, emu2: 8, office: 6, desk: 3, desk2: 7, handset: 1, tablet: 0 };
const SPARE_HUES = [1];
export function slotHue(slot) {
  if (slot in SLOT_HUE) return SLOT_HUE[slot];
  let h = 0;
  for (const ch of String(slot)) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return SPARE_HUES[h % SPARE_HUES.length];
}
const slotRank = (s) => { const i = SLOT_ORDER.indexOf(s); return i < 0 ? SLOT_ORDER.length : i; };
export const sortDevs = (devs) => [...(devs ?? [])].sort((a, b) => slotRank(a.slot) - slotRank(b.slot) || String(a.slot).localeCompare(String(b.slot)));

const CELL_END = 9;               // a column's bottom padding and border
const tallest = (rows, k, compact = false) => Math.max(...rows.map(r => pinHeight(r, k, compact)));

// The plan for `devs` ([{ slot, address }]: the live emulators and their agents) over the board's columns (`cols`:
// { waiting, working, done, idle } of rows with `address`, as board.js shows them). Returns null without devs, else:
//   pinned  [c] -> addresses pinned at the top of column c, in order (cards with an emulator)
//   tiles   [t] -> the dev shown in phone t (left to right by its line: gridOf)
//   grid    gridOf's rows, cols and keys
//   links   [{ slot, address, col, y, gx, lane, tile }]: y the line's height at the card (column px from its top),
//           gx its x in the gutter right of column `col`, lane its height in the band, tile its phone
//   colorOf { address -> slot }: the slot whose colour outlines that card (its first emulator)
// `h`: the board's height under the chips, if known. A pinned card that would leave its column's other cards no room to
// scroll in is not pinned: its phone shows without a line.
export function emuPlan(devs, cols, h = Infinity) {
  const list = sortDevs(devs);
  if (!list.length) return null;
  const by = new Map();
  for (const d of list) { if (!by.has(d.address)) by.set(d.address, []); by.get(d.address).push(d); }
  const pinned = [], links = [], colorOf = {};
  const colH = h - Math.max(BAND, LANE0 + list.length * LANE) - CELL_END;
  COLS.forEach((k, c) => {
    let y = CARD_TOP;
    const pins = [], rows = cols?.[k] ?? [];
    for (const r of rows) {
      const mine = by.get(r.address);
      if (!mine || pins.includes(r.address)) continue;
      const others = rows.filter(o => o.address !== r.address && !pins.includes(o.address));
      if (y + pinHeight(r, k) + (others.length ? CARD_GAP + tallest(others, k) : 0) > colH) break;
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
  const band = Math.max(BAND, LANE0 + n * LANE);
  const grid = gridOf(n, h - band < panelMin(2) ? n : WIDE_ROW); // too low for two rows: one
  links.forEach((l, i) => { l.lane = LANE0 + i * LANE; l.tile = n - 1 - i; l.key = grid.keys[l.tile]; });
  for (let c = 0; c < COLS.length; c++) {
    const g = links.filter(l => l.col === c), m = g.length;
    g.forEach((l, k) => { l.gx = GUT / 2 + (k - (m - 1) / 2) * 6; });
  }
  const tiles = new Array(n).fill(null);
  for (const l of links) tiles[l.tile] = list.find(d => d.slot === l.slot);
  const free = list.filter(d => !links.some(l => l.slot === d.slot));
  for (const t of freeTiles(tiles, grid)) tiles[t] = free.shift();
  return { pinned, tiles, grid, links, colorOf, band };
}

// The board's order with the pinned cards first in their columns, the rest as they were.
export function pinFirst(rows, pins) {
  const set = new Set(pins ?? []);
  return { pins: (pins ?? []).map(a => rows.find(r => r.address === a)).filter(Boolean), rest: rows.filter(r => !set.has(r.address)) };
}

// Each link as straight segments in one frame, for tests: x in board px with columns `colW` wide, gutters GUT, the
// panel at the right with phones `tileW` wide in rows `rowH` high; y in board px from the band's top (the columns start at BAND).
export function linkSegments(l, colW, tileW, band = BAND, rowH = 400) {
  const gutL = (c) => (c + 1) * colW + c * GUT;   // a gutter's left edge
  const x0 = gutL(l.col) - PAD_IN, gx = gutL(l.col) + l.gx, y = band + l.y;
  const panelL = 4 * colW + 4 * GUT;
  const [tx, down] = drop(l.key, panelL + PANEL_PAD, tileW, l.lane, band, rowH);
  return [[x0, y, gx, y], [gx, y, gx, l.lane], [gx, l.lane, tx, l.lane], ...down];
}
// The end of a line, from its lane down to its phone's station: [x, segments]. `x0`: the first tile's left edge.
function drop(key, x0, tileW, lane, top, rowH) {
  const left = x0 + colOf(key) * (tileW + TILE_GAP), mid = left + tileW / 2, x = left - GAP_L + T / 2;
  if (rowOf(key) === 0) return [mid, [[mid, lane, mid, top + 24]]];
  const y = top + rowH + STATIONS_H / 2;
  return [x, [[x, lane, x, y], [x, y, mid, y]]];
}

// ---- the narrow board: two by two ----
// Under NARROW px the four columns stand two by two (needs you, working / done, idle) with compact cards, and the
// Emulators panel runs under them at full width. A line leaves its card at the board's nearer side, runs down that side,
// then along the band between the columns and the panel to its phone. On each side the upper card's line runs further
// out, takes the lower lane and the phone nearer that side; the left side's phones all come before the right side's.
// So no two lines cross. This one does use the board's measured size, for the rows' and the panel's heights.
export const NARROW = 1200;
export const CELL_GAP = 8;
const EMPTY_H = 104;              // a row with no cards: the header and its "None"
export const isNarrow = (w) => w > 0 && w < NARROW;

// Room goes where the cards are. A row's empty column shrinks to EMPTY_W; one with far fewer cards than its neighbour to
// a third, if the neighbour then holds two cards side by side (LANES_W). Returns the left column's width and how many
// cards fit side by side in each.
const EMPTY_W = 150, SMALL_W = 300, LANES_W = 526;
export function splitCells(total, counts) {
  const room = total - CELL_GAP, [a, b] = counts;
  let left = room / 2;
  if (!a !== !b) left = a ? room - EMPTY_W : EMPTY_W;
  else if (a && Math.max(a, b) > 2 * Math.min(a, b)) {
    const small = Math.max(SMALL_W, room / 3);
    if (room - small >= LANES_W) left = a < b ? small : room - small;
  }
  left = Math.round(left);
  return { left, lanes: [left, room - left].map((w, i) => w >= LANES_W && counts[i] > 1 ? 2 : 1) };
}

// The upper row's height (needs you, working). Both rows fit: half, or as much more or less as they need. If not, the
// upper row goes first and the lower one (done, idle) keeps its least.
export function splitRows(avail, want, min) {
  const top = want[0] + want[1] <= avail ? Math.max(want[0], Math.min(avail - want[1], avail / 2)) : Math.min(want[0], avail - min[1]);
  return Math.round(Math.max(min[0], top));
}

// A column's cards in two lanes, [inner, outer]: the pinned ones (`pins`) in the outer lane, where their lines leave,
// with up to `under` of the others below them; the rest in the inner lane. Without pinned cards, by turns.
export function laneRows(rows, pins, under = Infinity) {
  if (!pins.length) return [rows.filter((_r, i) => i % 2 === 0), rows.filter((_r, i) => i % 2)];
  const rest = rows.filter(r => !pins.some(p => p.address === r.address));
  const n = rest.length - Math.min(under, Math.max(0, Math.floor((rest.length - pins.length) / 2)));
  return [rest.slice(0, n), [...pins, ...rest.slice(n)]];
}

// The card to reveal for a turn of the wheel over the pinned cards, which do not scroll themselves: the first one cut off
// below (`dir` > 0) or the last one cut off above, or -1. `heights`: the list's cards.
export function nextCard(heights, dir, offset, view) {
  let y = 0, above = -1;
  for (let i = 0; i < heights.length; i++) {
    const end = y + heights[i];
    if (dir > 0 && end > offset + view + 4) return i;
    if (dir < 0 && y < offset - 4) above = i;
    y = end + CARD_GAP;
  }
  return above;
}

// The narrow board's plan in `w` x `h` px (under the chips). As emuPlan's, but links carry { side: 0 left | 1 right,
// row, y (in its own cell), out (px from the board's edge), lane, tile, key }, and with the sizes: `gut` (a side's width),
// `top` (the upper row's height), `band`, `panelH`, `cells` ([c] -> { w: the left column's width, lanes: 1 | 2, under:
// how many others go below the pinned cards in the outer lane }). Without devs, or on a board too short for the
// panel and a card in every cell: no gutters, band or panel (`tiles` is empty).
// A card whose place at the top of its cell would not fit, or would leave the cell's other cards no room to scroll in,
// is not pinned: its phone shows without a line.
export function matrixPlan(devs, cols, w, h, most = NARROW_ROW) {
  const list = sortDevs(devs), n = list.length;
  const mine = (a) => list.filter(d => d.address === a);
  const rowsOf = (c) => cols?.[COLS[c]] ?? [];
  const tall = (c, rows) => CARD_TOP + CELL_END + rows.reduce((a, r) => a + pinHeight(r, COLS[c], true), 0) + CARD_GAP * Math.max(0, rows.length - 1);
  const least = tall(1, [{}]);
  const pins = COLS.map((_k, c) => rowsOf(c).filter((r, i, all) => mine(r.address).length && all.findIndex(x => x.address === r.address) === i));
  const gut = n ? Math.max(GUT, 12 + 6 * n) : 0;
  const split = [0, 1].map(r => splitCells(w - 2 * gut, [rowsOf(2 * r).length, rowsOf(2 * r + 1).length]));
  // One lane if every card of the cell is pinned: they all stand in the outer one.
  const lanes = (c) => pins[c].length && pins[c].length === rowsOf(c).length ? 1 : split[c >> 1].lanes[c % 2];
  // The least a cell needs: its pinned cards, and in one lane a card's room for the others to scroll in.
  const need = (c) => {
    const rest = rowsOf(c).filter(r => !pins[c].includes(r)), room = rest.length ? tallest(rest, COLS[c], true) : 0;
    if (!rowsOf(c).length) return EMPTY_H;
    const still = tall(c, pins[c]);
    if (!pins[c].length || !rest.length) return Math.max(least, still);
    return Math.max(least, lanes(c) === 1 ? still + CARD_GAP + room : still, CARD_TOP + CELL_END + room);
  };
  const min = () => [0, 1].map(r => Math.max(need(2 * r), need(2 * r + 1)));
  const band = n ? LANE0 + n * LANE : 0;
  const phones = gridOf(n, most), least1 = panelMin(phones.rows);
  const tileW = (w - 2 * PANEL_PAD - TILE_GAP * (phones.cols - 1)) / Math.max(1, phones.cols);
  // Too low for two rows: one, if its outer phones still leave room for the turns at the sides; else no panel.
  if (n && h - band - least1 - CELL_GAP < 2 * least) {
    const one = (w - 2 * PANEL_PAD - TILE_GAP * (n - 1)) / n;
    return phones.rows === 2 && PANEL_PAD + (one - MID) / 2 >= gut + 8 ? matrixPlan(devs, cols, w, h, n) : matrixPlan([], cols, w, h);
  }
  const natural = panelRows(phones.rows) + phones.rows * Math.ceil(tileW * 2.2);
  let panelH = n ? Math.round(Math.min(natural, Math.max(least1, h * (phones.rows === 2 ? 0.6 : 0.42)))) : 0;
  const grid = () => h - band - panelH - CELL_GAP;
  let m = min();
  const over = m[0] + m[1] - grid();
  if (n && over > 0) panelH = Math.max(Math.min(panelH, least1), panelH - over);
  while (m[0] + m[1] > grid()) { // still too tall: the tallest cell gives up its last pinned card
    const c = [0, 1, 2, 3].filter(c => pins[c].length).sort((a, b) => need(b) - need(a))[0];
    if (c === undefined || need(c) <= least) break;
    pins[c].pop();
    m = min();
  }
  const full = (c) => Math.max(need(c), ...(lanes(c) === 2 ? laneRows(rowsOf(c), pins[c]) : [rowsOf(c)]).map(rows => tall(c, rows)));
  const want = [0, 1].map(r => Math.max(full(2 * r), full(2 * r + 1)));
  const avail = Math.max(0, grid());
  const top = m[0] + m[1] > avail ? Math.round(avail / 2) : splitRows(avail, want, m);

  const cells = COLS.map((_k, c) => {
    const cellH = c < 2 ? top : avail - top;
    let under = 0;
    const most = lanes(c) === 2 && pins[c].length ? laneRows(rowsOf(c), pins[c])[1].length - pins[c].length : 0;
    while (under < most && tall(c, laneRows(rowsOf(c), pins[c], under + 1)[1]) <= cellH) under++;
    return { w: c % 2 ? null : split[c >> 1].left, lanes: lanes(c), under };
  });
  const links = [], colorOf = {};
  for (const side of [0, 1]) {
    const part = [];
    for (const row of [0, 1]) {
      const c = 2 * row + side;
      let y = CARD_TOP;
      for (const r of pins[c]) {
        const ds = mine(r.address), ph = pinHeight(r, COLS[c], true);
        ds.forEach((d, s) => part.push({ slot: d.slot, address: d.address, col: c, side, row, y: y + ph / 2 + (s - (ds.length - 1) / 2) * STUB }));
        colorOf[r.address] = ds[0].slot;
        y += ph + CARD_GAP;
      }
    }
    part.forEach((l, i) => {
      l.out = gut / 2 + (i - (part.length - 1) / 2) * 6;
      l.lane = LANE0 + (part.length - 1 - i) * LANE;
      l.tile = side ? n - 1 - i : i;
      l.key = phones.keys[l.tile];
    });
    // The first gap is under the left side itself: its line goes straight down there, the others beside it.
    if (!side && part[0]?.key === 0) part.forEach((l, i) => { l.out = PANEL_PAD - GAP_L + T / 2 + 6 * i; });
    links.push(...part);
  }
  const tiles = new Array(n).fill(null);
  for (const l of links) tiles[l.tile] = list.find(d => d.slot === l.slot);
  const free = list.filter(d => !links.some(l => l.slot === d.slot));
  for (const t of freeTiles(tiles, phones)) tiles[t] = free.shift();
  return { matrix: true, pinned: pins.map(p => p.map(r => r.address)), tiles, grid: phones, links, colorOf, gut, top, band, panelH, cells };
}

// Each link of a matrixPlan as straight segments, for tests: px from the columns' top left, on a board `w` x `h`.
export function matrixSegments(p, l, w, h) {
  const { cols, rows } = p.grid, tileW = (w - 2 * PANEL_PAD - TILE_GAP * (cols - 1)) / cols;
  const at = (d) => l.side ? w - d : d;
  const y = (l.row ? p.top + CELL_GAP : 0) + l.y, band = h - p.panelH - p.band, lane = band + l.lane;
  const [tx, down] = drop(l.key, PANEL_PAD, tileW, lane, h - p.panelH, p.panelH / rows);
  return [[at(p.gut + PAD_IN), y, at(l.out), y], [at(l.out), y, at(l.out), lane], [at(l.out), lane, tx, lane], ...down];
}
