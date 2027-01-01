// nightglass: where the board's emulator lines go (board.js draws them, emuboard.js the phones). No imports, so node can
// test it (scripts/check-emuboard.mjs).
//
// The Emulators panel stands under the columns, the full width. A line in the emulator's colour runs from the agent's card to
// its phone like a metro line. On a wide board the four columns stand side by side (rowPlan): out of the card's right edge,
// down the gutter beside that column, along the band over the panel, and down to the phone's station. On a narrow one they
// stand two by two (matrixPlan) and the lines run down both sides. A card with an emulator sits pinned at the top of its
// column at a fixed height, so its centre is known.
//
// A column without cards shrinks to a capsule: upright beside a column with cards, flat where its whole row has none.
//
// No two lines cross. In a gutter the upper card's line runs further from its column, so it passes the lower card's. The
// phones stand in the lines' order, left to right. In the band, of the lines going right the leftmost takes the lowest
// lane, and of those going left the rightmost does.
//
// More phones than fit a row on the narrow board (NARROW_ROW) stand in two (gridOf). A line to the lower row goes down the gap left
// of its phone's column, past the upper phone, and enters its station from the side. Phones are numbered by where their
// lines come down, left to right, so what is said above holds for two rows as well.

export const GUT = 24;           // the least width of a gutter for lines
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
export const CAP_W = 38, CAP_H = 34; // a column without cards: an upright capsule this wide, or a flat one this high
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

// The most phones in a row on the narrow board; the wide one has room for all of them in one.
export const NARROW_ROW = 5;
const TALL = [0.42, 0.6];        // the narrow board's panel, one row of phones and two: at most this much of its height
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

// A column's height with these compact cards one under the other.
const stack = (k, rows) => CARD_TOP + CELL_END + rows.reduce((a, r) => a + pinHeight(r, k, true), 0) + CARD_GAP * Math.max(0, rows.length - 1);
// How many of the other cards go below the pinned ones in the outer lane of a column `h` px high (laneRows).
function underOf(k, rows, pins, h) {
  const most = laneRows(rows, pins)[1].length - pins.length;
  let n = 0;
  while (n < most && stack(k, laneRows(rows, pins, n + 1)[1]) <= h) n++;
  return n;
}

// A cell narrower than this has no room beside a card's title (board.js card `tight`).
const TIGHT_W = 300;

// ---- the wide board: four across ----
// The plan for `devs` ([{ slot, address }]: the live emulators and their agents) over the board's columns (`cols`:
// { waiting, working, done, idle } of rows with `address`, as board.js shows them), in `w` x `h` px (under the chips):
//   pinned  [c] -> addresses pinned at the top of column c, in order (cards with an emulator)
//   tiles   [t] -> the dev shown in phone t, left to right
//   grid    gridOf's rows, cols and keys
//   links   [{ slot, address, col, y, x0, sx, tx, lane, tile, key }]: y the line's height at the card, x0 the card's right edge,
//           sx where it goes down its gutter, tx its phone's centre, fromLeft whether it comes to it from the left, lane its height in the band
//   colorOf { address -> slot }: the slot whose colour outlines that card (its first emulator)
//   gut, top, band, panelH, cells ([c] -> { w, lanes, under, tight, compact })
// Columns without cards are CAP_W wide and the others share the rest, each with its cards in lanes of WIDE_LANE or more
// (at most 4; two with pinned cards, which stand in the right one). No cards at all: four flat capsules.
// Without devs, or on a board too short for the panel and a card: `tiles` is empty, the columns get it all.
// A pinned card that would leave its column's other cards no room to scroll in is not pinned: its phone shows without a line.
const WIDE_LANE = 350;
export function rowPlan(devs, cols, w, h) {
  const list = sortDevs(devs), n = list.length, band = LANE0 + n * LANE, grid = gridOf(n, n);
  const rowsOf = (k) => cols?.[k] ?? [], full = COLS.filter(k => rowsOf(k).length).length;
  const held = (k) => rowsOf(k).filter(r => list.some(d => d.address === r.address));
  // A full column's width with `gaps` gaps of `gap` px, and the lanes that fit it.
  const colOfW = (gap, gaps) => full ? Math.floor((w - gaps * gap - (4 - full) * CAP_W) / full) : Math.floor((w - gaps * gap) / 4);
  const lanesOf = (k, width) => Math.max(1, Math.min(4, rowsOf(k).length, Math.floor(width / WIDE_LANE)));
  const least = full ? Math.max(...COLS.map(k => rowsOf(k).length ? CARD_TOP + CELL_END + tallest(rowsOf(k), k, true) : 0)) : CAP_H;
  if (!n || h - band - panelMin(1) < least) return { pinned: [[], [], [], []], tiles: [], grid: gridOf(0, 1), links: [], colorOf: {},
    cells: COLS.map(k => ({ w: null, lanes: lanesOf(k, colOfW(CELL_GAP, 3)), tight: false, compact: false })) };
  // The widest gutters any pinning needs: the lanes are settled before it is known which cards are pinned.
  const gutOf = (lines) => Math.max(GUT, 12 + 6 * Math.max(...lines));
  const most = colOfW(gutOf(COLS.map(k => list.filter(d => rowsOf(k).some(r => r.address === d.address)).length)), 4);
  const lanes = COLS.map(k => held(k).length ? held(k).length === rowsOf(k).length ? 1 : Math.min(2, lanesOf(k, most)) : lanesOf(k, most));
  // What a column needs above the panel: every card, and the pinned ones with room for one of the others.
  const all = (k, c) => Math.max(...(lanes[c] > 1 ? laneRows(rowsOf(k), held(k), undefined, lanes[c]) : [rowsOf(k)]).map(rows => stack(k, rows)));
  const tileW = (w - 2 * PANEL_PAD - TILE_GAP * (n - 1)) / n;
  // The panel: as high as its phones need, up to 45% of the board; more when the cards leave room (60%), less (30%) when the
  // cards with an emulator need it, each column's with room for one of the others.
  const want = full ? Math.max(...COLS.map(all)) : CAP_H, room = h - band;
  const still = Math.max(...COLS.map((k, c) => {
    const mine = held(k), others = rowsOf(k).filter(r => !mine.includes(r));
    return stack(k, mine) + (mine.length && others.length && lanes[c] === 1 ? CARD_GAP + tallest(others, k, true) : 0);
  }));
  const part = Math.max(Math.min(h * 0.45, Math.max(h * 0.3, room - still)), Math.min(h * 0.6, room - want));
  const panelH = Math.round(Math.min(panelRows(1) + Math.ceil(tileW * 2.2), room - least, Math.max(panelMin(1), part)));
  const top = room - panelH;
  const links = [], colorOf = {};
  const pinned = COLS.map((k, c) => {
    const pins = [], rows = rowsOf(k);
    let y = CARD_TOP;
    for (const r of rows) {
      const mine = list.filter(d => d.address === r.address), ph = pinHeight(r, k, true);
      if (!mine.length || pins.includes(r.address)) continue;
      const others = lanes[c] > 1 ? [] : rows.filter(o => o.address !== r.address && !pins.includes(o.address)); // beside them
      if (y + ph + (others.length ? CARD_GAP + tallest(others, k, true) : 0) > top - CELL_END) break;
      pins.push(r.address);
      mine.forEach((d, s) => links.push({ slot: d.slot, address: d.address, col: c, y: y + ph / 2 + (s - (mine.length - 1) / 2) * STUB }));
      colorOf[r.address] = mine[0].slot;
      y += ph + CARD_GAP;
    }
    return pins;
  });
  links.sort((a, b) => a.col - b.col || b.y - a.y); // as they stand in the gutters, left to right
  const inCol = (c) => links.filter(l => l.col === c), gut = gutOf(COLS.map((_k, c) => inCol(c).length));
  const colW = colOfW(gut, inCol(3).length ? 4 : 3); // no gutter at the edge without a line there
  const widths = COLS.map(k => full && !rowsOf(k).length ? CAP_W : colW), rightOf = (c) => widths.slice(0, c + 1).reduce((a, b) => a + b, c * gut);
  links.forEach((l, i) => {
    const mine = inCol(l.col), edge = rightOf(l.col);
    l.x0 = edge - PAD_IN;
    l.sx = edge + gut / 2 + (mine.indexOf(l) - (mine.length - 1) / 2) * 6;
    l.tile = i; l.key = grid.keys[i];
    l.tx = PANEL_PAD + i * (tileW + TILE_GAP) + tileW / 2;
    l.fromLeft = l.tx > l.sx;
  });
  [...links.filter(l => l.tx >= l.sx).reverse(), ...links.filter(l => l.tx < l.sx)].forEach((l, i) => { l.lane = LANE0 + i * LANE; });
  const tiles = [...links.map(l => list.find(d => d.slot === l.slot)), ...list.filter(d => !links.some(l => l.slot === d.slot))];
  const cells = COLS.map((k, c) => {
    const pins = rowsOf(k).filter(r => pinned[c].includes(r.address));
    return { w: widths[c], lanes: lanes[c], under: lanes[c] > 1 && pins.length ? underOf(k, rowsOf(k), pins, top) : 0, tight: widths[c] / lanes[c] < TIGHT_W, compact: true };
  });
  return { pinned, tiles, grid, links, colorOf, gut, top, band, panelH, cells };
}

// Each link of a rowPlan as straight segments, for tests: px from the columns' top left.
export function rowSegments(p, l) {
  const lane = p.top + l.lane;
  return [[l.x0, l.y, l.sx, l.y], [l.sx, l.y, l.sx, lane], [l.sx, lane, l.tx, lane], [l.tx, lane, l.tx, p.top + p.band + 24]];
}

// The board's order with the pinned cards first in their columns, the rest as they were.
export function pinFirst(rows, pins) {
  const set = new Set(pins ?? []);
  return { pins: (pins ?? []).map(a => rows.find(r => r.address === a)).filter(Boolean), rest: rows.filter(r => !set.has(r.address)) };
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
export const isNarrow = (w) => w > 0 && w < NARROW;

// Room goes where the cards are. A row's empty column shrinks to CAP_W; one with far fewer cards than its neighbour to
// a third, if the neighbour then holds two cards side by side (LANES_W). Returns the left column's width and how many
// cards fit side by side in each.
const SMALL_W = 300, LANES_W = 526;
export function splitCells(total, counts) {
  const room = total - CELL_GAP, [a, b] = counts;
  let left = room / 2;
  if (!a !== !b) left = a ? room - CAP_W : CAP_W;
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
// with up to `under` of the others below them; the rest in the inner lane. Without pinned cards, in `n` lanes by turns.
export function laneRows(rows, pins, under = Infinity, n = 2) {
  if (!pins.length) return Array.from({ length: n }, (_l, lane) => rows.filter((_r, i) => i % n === lane));
  const rest = rows.filter(r => !pins.some(p => p.address === r.address));
  const inner = rest.length - Math.min(under, Math.max(0, Math.floor((rest.length - pins.length) / 2)));
  return [rest.slice(0, inner), [...pins, ...rest.slice(inner)]];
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

// The narrow board's plan in `w` x `h` px (under the chips). As rowPlan's, but links carry { side: 0 left | 1 right,
// row, y (in its own cell), out (px from the board's edge), lane, tile, key, reach, fromLeft }, and with the sizes: `gut` (a side's width),
// `top` (the upper row's height), `band`, `panelH`, `cells` ([c] -> { w: the left column's width, lanes: 1 | 2, under:
// how many others go below the pinned cards in the outer lane }). Without devs, or on a board too short for the
// panel and a card in every cell: no gutters, band or panel (`tiles` is empty).
// A card whose place at the top of its cell would not fit, or would leave the cell's other cards no room to scroll in,
// is not pinned: its phone shows without a line.
export function matrixPlan(devs, cols, w, h, most) {
  if (!most) { // one row of phones, or two where that makes them a tenth larger and costs no line
    const k = devs?.length ?? 0, one = matrixPlan(devs, cols, w, h, NARROW_ROW);
    if (k < 3 || k > NARROW_ROW) return one;
    const two = matrixPlan(devs, cols, w, h, Math.ceil(k / 2)), size = (p) => p.panelH ? phoneSize(w - 2 * PANEL_PAD, p.panelH, p.grid.cols, 2.2, p.grid.rows).w : 0;
    return size(two) > size(one) * 1.1 && two.links.length >= one.links.length ? two : one;
  }
  const list = sortDevs(devs), n = list.length;
  const mine = (a) => list.filter(d => d.address === a);
  const rowsOf = (c) => cols?.[COLS[c]] ?? [];
  const tall = (c, rows) => stack(COLS[c], rows);
  const none = [0, 1].map(r => !rowsOf(2 * r).length && !rowsOf(2 * r + 1).length); // a row without cards: two flat capsules
  const least = tall(1, [{}]), leasts = none.map(x => x ? CAP_H : least);
  const pins = COLS.map((_k, c) => rowsOf(c).filter((r, i, all) => mine(r.address).length && all.findIndex(x => x.address === r.address) === i));
  const gut = n ? Math.max(GUT, 12 + 6 * n) : 0;
  const split = [0, 1].map(r => splitCells(w - 2 * gut, [rowsOf(2 * r).length, rowsOf(2 * r + 1).length]));
  // One lane if every card of the cell is pinned: they all stand in the outer one.
  const lanes = (c) => pins[c].length && pins[c].length === rowsOf(c).length ? 1 : split[c >> 1].lanes[c % 2];
  // The least a cell needs: its pinned cards, and in one lane a card's room for the others to scroll in.
  const need = (c) => {
    const rest = rowsOf(c).filter(r => !pins[c].includes(r)), room = rest.length ? tallest(rest, COLS[c], true) : 0;
    if (!rowsOf(c).length) return CAP_H;
    const still = tall(c, pins[c]);
    if (!pins[c].length || !rest.length) return Math.max(least, still);
    return Math.max(least, lanes(c) === 1 ? still + CARD_GAP + room : still, CARD_TOP + CELL_END + room);
  };
  const min = () => [0, 1].map(r => Math.max(need(2 * r), need(2 * r + 1)));
  const band = n ? LANE0 + n * LANE : 0;
  const phones = gridOf(n, most), least1 = panelMin(phones.rows);
  const tileW = (w - 2 * PANEL_PAD - TILE_GAP * (phones.cols - 1)) / Math.max(1, phones.cols);
  // Too low for two rows: one, if its outer phones still leave room for the turns at the sides; else no panel.
  if (n && h - band - least1 - CELL_GAP < leasts[0] + leasts[1]) {
    const one = (w - 2 * PANEL_PAD - TILE_GAP * (n - 1)) / n;
    return phones.rows === 2 && PANEL_PAD + (one - MID) / 2 >= gut ? matrixPlan(devs, cols, w, h, n) : matrixPlan([], cols, w, h);
  }
  const natural = panelRows(phones.rows) + phones.rows * Math.ceil(tileW * 2.2);
  let panelH = n ? Math.round(Math.min(natural, Math.max(least1, h * TALL[phones.rows - 1]))) : 0;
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
  const full = (c) => !rowsOf(c).length ? CAP_H : Math.max(need(c), ...(lanes(c) === 2 ? laneRows(rowsOf(c), pins[c]) : [rowsOf(c)]).map(rows => tall(c, rows)));
  const want = [0, 1].map(r => Math.max(full(2 * r), full(2 * r + 1)));
  const avail = Math.max(0, grid());
  const top = none[0] ? CAP_H : none[1] ? Math.max(0, avail - CAP_H) : m[0] + m[1] > avail ? Math.round(avail / 2) : splitRows(avail, want, m);

  const cells = COLS.map((_k, c) => {
    const cellH = c < 2 ? top : avail - top;
    const under = lanes(c) === 2 && pins[c].length ? underOf(COLS[c], rowsOf(c), pins[c], cellH) : 0;
    const { left } = split[c >> 1], cw = c % 2 ? w - 2 * gut - CELL_GAP - left : left;
    return { w: c % 2 ? null : left, lanes: lanes(c), under, tight: cw / lanes(c) < TIGHT_W, compact: true };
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
      l.fromLeft = !side;
    });
    // The first gap is under the left side itself: its line goes straight down there, the others beside it.
    if (!side && part[0]?.key === 0) part.forEach((l, i) => { l.out = PANEL_PAD - GAP_L + T / 2 + 6 * i; });
    links.push(...part);
  }
  const tiles = new Array(n).fill(null);
  for (const l of links) tiles[l.tile] = list.find(d => d.slot === l.slot);
  const free = list.filter(d => !links.some(l => l.slot === d.slot));
  for (const t of freeTiles(tiles, phones)) tiles[t] = free.shift();
  // Where the turn at the side ends and the run over the phones starts: short of the outer phone's centre for its own line.
  for (const l of links) l.reach = Math.min(gut + 8, l.key === (l.side ? 2 * phones.cols - 1 : 1) ? PANEL_PAD + (tileW - MID) / 2 : Infinity);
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
