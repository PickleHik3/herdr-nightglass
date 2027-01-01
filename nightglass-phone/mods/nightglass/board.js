// nightglass: the board. Every agent on every machine in four columns (Needs you, Working, Done, Idle), shown in the main
// stack in place of the terminals: the sidebar's Board button opens it, a tab goes back. A click on a card shows that
// agent's terminal beside the columns (boardterm.js); its "Open tab" leaves the board for the agent's tab. The agents'
// emulators stand in a row of their own under the columns. A waiting card quotes what the agent asks (data.js
// pollQuestions); a finished one can be dismissed into Idle.
// A column without cards shrinks to a capsule, and so does the emulators' row without emulators.
// On a narrow board (emuroute.js NARROW) the columns stand two by two. Cards are shorter there, and beside the emulators.
// Idea from jkuepker/herdr-layouts "board" (MIT), rebuilt on Herdr's own agent states instead of xo tasks.
import { div, svg } from "gpui-kit";
import { h_flex, v_flex, ScrollHandle } from "gpui-base";
import { run, shared, setShared } from "herdr";
import { layout } from "./live.js";
import { C, MONO, CLEAR, alpha, mix, dur, ico, prog, mark, findNode, machineColor, machineGlyph, layoutOption } from "./lib.js";
import { snapshot, ALL, boardColumns, questionOf } from "./data.js";
import { EMU_DEVS_KEY } from "./emu.js";
import { DEVICES_KEY, androidOnly, viewsWord } from "./leases.js";
import { showTerminals } from "./seam.js";
import { openPaneMenu } from "./closeask.js";
import { rowPlan, matrixPlan, isNarrow, pinFirst, pinHeight, laneRows, nextCard, ROW, COLS, CELL_GAP, CAP_W, CAP_H } from "./emuroute.js";
import { setPlan, rowLines, sideLines, bandUnder, pinColor, zoom } from "./emuboard.js";
import { showInBoard, openTab, closeSide, sideAgent } from "./boardterm.js";

// ---- shown or not: the main stack's active child ----
export const boardShown = () => findNode(layout(), "main-stack")?.active === "board";
export const hasBoard = () => !!findNode(layout(), "board");
// The layout option "board" (Settings > Look) turns the Board button off; an app without options leaves it on.
export const boardEnabled = () => hasBoard() && layoutOption("board") !== false;
// The Board opens with its columns alone.
export const showBoard = () => { closeSide(); run("layout.select", { stack: "main-stack", child: "board" }); };
export { showTerminals };

// ---- finished agents the person dismissed (as the phone's inbox does): { address: time dismissed } ----
// A finished agent stays dismissed while it hasn't finished again since (now - r.ms is its finish time).
const DIS_KEY = "nightglass.dismissed";
const disMap = () => shared(DIS_KEY) ?? {};
export const isDismissed = (r) => (disMap()[r.address] ?? 0) >= Date.now() - r.ms;
function dismiss(rows) {
  const next = { ...disMap() }, now = Date.now();
  for (const r of rows) next[r.address] = now;
  const keys = Object.keys(next);
  if (keys.length > 200) for (const k of keys.sort((a, b) => next[a] - next[b]).slice(0, keys.length - 200)) delete next[k];
  setShared(DIS_KEY, next);
}

const COL = {
  waiting: { label: "Needs you", color: () => C.red },
  working: { label: "Working", color: () => C.green },
  done: { label: "Done", color: () => C.teal ?? C.green },
  idle: { label: "Idle", color: () => C.idle },
};
const when = (r, k) => k === "waiting" ? `waiting ${dur(r.ms)}` : k === "working" ? dur(r.ms) : k === "done" ? `done ${dur(r.ms)} ago` : `idle ${dur(r.ms)}`;

const button = (id, label, primary, tint, onPress) => h_flex().id(id).h(26).flex_none().px(10).items_center().rounded(7)
  .text_size(12).font_medium().cursor_pointer()
  .bg(primary ? tint : C.raised).text_color(primary ? C.ink : C.fg)
  .hover(s => s.bg(primary ? mix(tint, C.hi, 0.85) : C.raisedHi))
  .on_click((_e, cx) => { cx.stop_propagation(); onPress(); cx.notify(); })
  .child(label);

// The agent whose terminal shows beside the columns, or null: read once per draw, for every card.
let beside = null;

// `pin`: the card has a fixed height `h` (emuroute.js), as every card has in a column with pinned ones; with `color`, it
// is pinned for its emulator's line and outlined in the emulator's colour.
// `compact`: a shorter card: the buttons share the title's row, the place the machine's. `tight`: a narrow compact card: the
// title has its row to itself, the terminal's number goes up to the machine's row.
function card(r, k, pin = null, compact = false, tight = false) {
  const tint = COL[k].color(), on = beside === r.address; // `on`: its terminal shows beside the columns
  const offline = r.kind === "offline";
  const q = k === "waiting" ? questionOf(r.address) : null;
  const sub = k === "waiting" ? null : r.report;
  const where = [r.branch, r.cwd].filter(Boolean).join(" · ");
  // A pinned card's rows have fixed heights (emuroute.js pinHeight adds them up for its line).
  const fix = (el, px, lh = true) => pin ? (lh ? el.line_height(`${px}px`) : el).h(px).flex_none() : el;
  const title = () => div().min_w(0).truncate().text_size(13).font_semibold().text_color(C.fg);
  const actions = (el) => el
    .when(!tight && k === "waiting" && !on, el => el.child(button(`tn-ba-${r.address}`, "Answer", true, tint, () => showInBoard(r.address))))
    .when(!tight && k !== "waiting" && !beside, el => el.child(button(`tn-bo-${r.address}`, "Open tab", false, tint, () => openTab(r.address))))
    .when(k === "done", el => el.child(button(`tn-bd-${r.address}`, compact ? ico("check", 12, C.fg) : "Dismiss", false, tint, () => dismiss([r])).tooltip("Dismiss into Idle")));
  const number = () => div().flex_none().px(5).rounded(5).bg(machineColor(r.machine)).font_family(MONO).text_size(10.5).font_medium()
      .text_color(C.ink).child(r.short);
  const chip = (el) => tight ? el : el.child(prog(r.program, 14, C.muted)).child(number());
  // The whole card shows the agent's terminal; the buttons stop the press.
  return h_flex().id(`tn-bc-${r.address}`).w_full().flex_none().items_stretch().rounded(10).overflow_hidden()
    .when(!!pin, el => el.h(pin?.h ?? 0))
    .bg(on ? alpha(C.accent, 0.2) : k === "waiting" ? alpha(tint, 0.10) : C.raised).border(pin?.color ? 2 : 1).border_color(pin?.color && pin.color !== C.rim ? pin.color : on ? alpha(C.accent, 0.8) : pin?.color ?? (k === "waiting" ? alpha(tint, 0.35) : CLEAR))
    .opacity(offline ? 0.6 : 1).cursor_pointer()
    .hover(s => s.bg(on ? alpha(C.accent, 0.26) : k === "waiting" ? alpha(tint, 0.16) : C.raisedHi))
    .tooltip(offline ? `${r.machineName} is unreachable: last known state` : `Show ${r.short} here`)
    .on_click(() => showInBoard(r.address))
    .on_mouse_down("right", (_e, cx) => { cx.stop_propagation(); openPaneMenu({ pane: r.pane, terminal: r.address }, "pointer", true); }) // Rename, Close
    .child(div().w(3).flex_none().bg(tint))
    .child(v_flex().flex_1().min_w(0).pl(10).pr(10).py(9).gap(5)
      // Which machine: its glyph (the sidebar tile's), then where in it; the column already says the status.
      .child(fix(h_flex().w_full().gap(6).items_center().text_size(11).text_color(C.muted), ROW.machine)
        .child(machineGlyph(r.machine, 18))
        .child(tight ? number() : div().flex_none().max_w(110).truncate().font_medium().text_color(C.fg).child(r.machineName))
        .child(div().flex_1().min_w(0).truncate().child(compact ? [r.spaceName, where].filter(Boolean).join(" · ") : r.spaceName ?? ""))
        .child(div().flex_none().font_family(MONO).text_size(10.5).text_color(k === "waiting" ? tint : C.muted).child(tight ? dur(r.ms) : when(r, k))))
      .child(compact ? actions(chip(h_flex().w_full().h(ROW.buttons).flex_none().gap(6).items_center().child(title().flex_1().child(r.title))))
        : fix(title().w_full(), ROW.title).child(r.title))
      .when(k === "waiting", el => el.child(fix(v_flex().w_full().px(8).py(6).gap(2).rounded(7).bg(alpha(tint, 0.10)), ROW.ask)
        .child(fix(div().font_family(MONO).text_size(10).font_semibold().text_color(tint), ROW.askLabel).child("ASKS YOU"))
        // Pinned: two whole lines of the question at most.
        .child(div().w_full().min_w(0).text_size(12).text_color(q ? C.fg : C.muted)
          .when(!!pin, el => el.h(2 * ROW.askLine).line_height(`${ROW.askLine}px`).flex_none().overflow_hidden())
          .child(q ?? r.report ?? "reading its screen…"))))
      .when(!!sub, el => el.child(fix(div().w_full().min_w(0).truncate().text_size(12).text_color(C.muted), ROW.sub).child(sub)))
      .when(!!where && !compact, el => el.child(fix(div().w_full().min_w(0).truncate().font_family(MONO).text_size(10.5).text_color(C.dim), ROW.where).child(where)))
      .when(!compact, el => el.child(chip(actions(fix(h_flex().w_full().gap(6).pt(2).items_center(), ROW.buttons, false)) // its chips keep their own line height
        .child(div().flex_1())))));
}

// The columns' lists, so that the wheel over the pinned cards can move them too (main.js init makes them).
export const boardScrolls = () => Object.fromEntries(COLS.map(k => [k, { handle: ScrollHandle.new(), acc: 0 }]));
const WHEEL_PX = 40; // a touchpad's travel for one card; a wheel's notch is one, its finer steps (part lines) add up
function wheelList(s, rows, k, compact, e) {
  const dy = e.delta_lines ? e.delta_lines.y : e.delta.y / WHEEL_PX;
  if (!dy) return;
  if (dy * s.acc < 0 || e.touch_phase === "started") s.acc = 0;
  s.acc += dy;
  if (Math.abs(s.acc) < 0.9) return;
  s.acc = 0;
  const h = s.handle, i = nextCard(rows.map(r => pinHeight(r, k, compact) - 2), -dy, h.offset().y, h.viewport_size().height);
  if (i >= 0) h.scroll_to_item(i);
}

const glyph = (k) => k === "emulators" ? ico(androidOnly() ? "phone" : "monitor", 12, C.muted) : k === "idle" ? div().size(8).flex_none().rounded(4).border(1.5).border_color(COL.idle.color())
  : k === "done" ? ico("check", 11, COL.done.color()) : mark(k);
const label = (text, color) => div().font_family(MONO).text_size(11).font_semibold().text_color(color).child(text.toUpperCase());
const count = (n, tint = null) => div().px(5).flex_none().rounded(5).bg(tint ?? C.raised).font_family(MONO).text_size(10.5).text_color(tint ? C.ink : C.muted).child(String(n));
const capsule = (el, id, tip) => el.id(id).flex_none().rounded(CAP_W / 2).bg(C.glass).border(1).border_color(C.rim).shadow_sm().tooltip(tip);
const flat = (id, k, text, n, tip) => capsule(h_flex(), id, tip).h(CAP_H).px(13).gap(8).items_center().child(glyph(k)).child(label(text, C.muted)).child(count(n));
// The names turned to read downwards, as files: a view can't turn text. Their sizes: 11 px letters.
const NAME_H = { waiting: 59.4, working: 46.2, done: 26.4, idle: 26.4 };
// A column without cards: upright beside one with cards, else flat.
function emptyColumn(k, upright) {
  const id = `tn-bcol-${k}`, tip = k === "waiting" ? "Nothing needs you" : `No agent is ${COL[k].label.toLowerCase()}`;
  if (!upright) return flat(id, k, COL[k].label, 0, tip).flex_1().min_w(0);
  return capsule(v_flex(), id, tip).w(CAP_W).h_full().overflow_hidden().items_center().pt(15).gap(8)
    .child(h_flex().h(10).flex_none().items_center().child(glyph(k))).child(count(0)).child(svg(`mods/nightglass/cap-${k}.svg`).w(8).h(NAME_H[k]).flex_none().text_color(C.muted));
}

// `plan`: the board's plan (emuroute.js), or null; its pinned cards for this column come first, outside the scrolling
// list, so they never move. `upright`: what the column is without cards (emptyColumn).
function column(view, k, all, plan, upright) {
  if (!all.length) return emptyColumn(k, upright);
  const tint = COL[k].color();
  const c = COLS.indexOf(k), cell = plan?.cells?.[c], compact = !!cell?.compact, tight = !!cell?.tight;
  const scroll = view.boardScrolls?.[k];
  const { pins, rest: rows } = pinFirst(all, plan?.pinned[c]);
  const pinOf = (r) => ({ h: pinHeight(r, k, compact), color: pinColor(plan, r.address) ?? C.rim });
  const list = (kids) => v_flex().id(`tn-bcl-${k}`).w_full().flex_1().min_h(0).gap(8).overflow_y_scroll()
    .when(!!scroll, el => el.track_scroll(scroll.handle)).children(kids);
  // The pinned cards, and in two lanes those below them: the wheel there moves the list of the others (`rows`).
  const still = (el, rows) => scroll ? el.id(`tn-bpin-${k}`).on_scroll_wheel((e, cx) => { wheelList(scroll, rows, k, compact, e); cx.notify(); }) : el;
  // Beside pinned cards the others have their known heights too: the plan counts on them, and so does the wheel (nextCard).
  const plain = (r) => card(r, k, pins.length ? { h: pinHeight(r, k, compact) - 2 } : null, compact, tight), pinned = pins.map(r => card(r, k, pinOf(r), compact, tight));
  const lane = () => v_flex().flex_1().min_w(0).gap(8);
  // Cards side by side (emuroute.js laneRows): with pinned ones, they stand still on the outer side, where their lines
  // leave (the wide board's all leave at the right), and the others scroll beside them.
  const inLanes = () => {
    const lanes = laneRows(all, pins, cell.under, cell.lanes), [inner, outer] = lanes;
    const row = div().flex().flex_row().w_full().gap(8);
    if (!pins.length) return [list([row.children(lanes.map(rows => lane().children(rows.map(plain))))])];
    const sides = [lane().h_full().child(list(inner.map(plain))), still(lane().h_full(), inner).children([...pinned, ...outer.slice(pins.length).map(plain)])];
    return [row.flex_1().min_h(0).children(c % 2 || !plan.matrix ? sides : sides.reverse())];
  };
  const col = v_flex().id(`tn-bcol-${k}`).min_w(0).h_full();
  return (cell?.w ? col.w(cell.w).flex_none() : col.flex_1()).gap(8).p(8).rounded(16).bg(C.glass).border(1).border_color(C.rim).shadow_sm()
    .child(h_flex().w_full().h(26).flex_none().px(4).gap(8).items_center()
      .child(glyph(k)).child(label(COL[k].label, C.fg)).child(count(all.length, k === "waiting" ? tint : null))
      .child(div().flex_1())
      .when(k === "done" && all.length > 1, el => el.child(button("tn-bd-all", "Dismiss all", false, tint, () => dismiss(all)))))
    .children(cell?.lanes > 1 ? inLanes() : [...(pins.length ? [still(v_flex().w_full().flex_none().gap(8), rows).children(pinned)] : []), list(rows.map(plain))]);
}

// Machine chips: All, then each machine with its agent count and a red dot while one there waits. A click filters.
function chips(view, snap) {
  const f = view.boardFilter ?? ALL;
  const agents = (key) => snap.rows.filter(r => r.agent && (key === ALL || r.machine === key));
  const chip = (key, label, color) => {
    const on = f === key, rows = agents(key);
    return h_flex().id(`tn-bf-${key}`).h(26).flex_none().px(10).gap(6).items_center().rounded(13).cursor_pointer()
      .bg(on ? C.raisedHi : C.raised).border(1).border_color(on ? alpha(color, 0.6) : CLEAR)
      .hover(s => s.bg(C.raisedHi))
      .on_click((_e, cx) => { view.boardFilter = key; cx.notify(); })
      .when(key !== ALL, el => el.child(machineGlyph(key, 16)))
      .child(div().text_size(12).font_medium().text_color(on ? C.fg : C.muted).child(label))
      .child(div().font_family(MONO).text_size(10.5).text_color(C.dim).child(String(rows.length)))
      .when(rows.some(r => r.kind === "waiting"), el => el.child(div().size(6).flex_none().rounded(3).bg(C.red)));
  };
  return h_flex().id("tn-bchips").w_full().h(CHIPS_H).flex_none().gap(6).items_center().overflow_x_scroll()
    .child(chip(ALL, "All", C.hi))
    .children(snap.machines.filter(m => agents(m.key).length).map(m => chip(m.key, m.name, machineColor(m.key))));
}

const noAgents = () => div().w_full().flex_1().min_h(0).flex().justify_center().items_center().text_size(12).text_color(C.dim).child("No agents");

// The narrow board: the columns two by two; with emulators, the lines down both sides and the panel underneath.
function matrix(view, cols, plan) {
  const lined = plan.tiles.length > 0;
  const over = (el, row) => lined ? el.child(sideLines(plan, 0, row)).child(sideLines(plan, 1, row)) : el;
  const pair = (el, row) => {
    const ks = COLS.slice(2 * row, 2 * row + 2), some = ks.some(k => cols[k].length);
    return over(el.w_full().relative().flex().flex_row().gap(CELL_GAP).px(plan.gut).children(ks.map(k => column(view, k, cols[k], plan, some))), row);
  };
  const empty = COLS.every(k => !cols[k].length);
  return div().flex().flex_col().w_full().flex_1().min_h(0)
    .child(pair(div().h(plan.top).flex_none(), 0))
    .child(over(div().w_full().h(CELL_GAP).flex_none().relative(), null))
    .child(pair(empty ? div().h(CAP_H).flex_none() : div().flex_1().min_h(0), 1))
    .when(empty, el => el.child(noAgents()))
    .when(lined, el => el.child(bandUnder(plan)).child(div().w_full().h(plan.panelH).flex_none().child(view.emuMatrix)));
}

// The wide board: the columns side by side; with emulators, the lines down the gutters and the panel underneath.
// Plain flex rows: h_flex centres its children, which would shrink each column to its header.
function across(view, cols, plan) {
  const some = COLS.some(k => cols[k].length), row = () => div().flex().flex_row().w_full().children(COLS.map(k => column(view, k, cols[k], plan, some)));
  if (!plan?.tiles.length) return some ? row().flex_1().min_h(0).gap(CELL_GAP) : v_flex().w_full().flex_1().min_h(0).child(row().gap(CELL_GAP)).child(noAgents());
  return div().flex().flex_col().w_full().flex_1().min_h(0)
    .child(div().relative().w_full().h(plan.top + plan.band).flex_none().child(row().h(plan.top).gap(plan.gut)).children(rowLines(plan)))
    .child(div().w_full().h(plan.panelH).flex_none().child(view.emuMatrix));
}

const CHIPS_H = 30, GAP = 8;
export function renderBoard(view) {
  const snap = snapshot();
  beside = sideAgent();
  if (view.boardFilter && view.boardFilter !== ALL && !snap.mBy.has(view.boardFilter)) view.boardFilter = ALL;
  const cols = boardColumns(snap, view.boardFilter ?? ALL, isDismissed);
  // Emulators running: their panel under the columns, with a line from each agent's card to its phone (emuroute.js,
  // emuboard.js). The panel needs the board's child view (main.js makes it).
  const shownDevs = (view.emuMatrix && shared(EMU_DEVS_KEY)) || []; // leased devices only, each with its agent
  // The board's size, logical px: it picks the arrangement; the first draw, not yet measured, is the wide one.
  const size = view.boardSize;
  const root = () => v_flex().id("tn-board").size_full().gap(GAP)
    .on_size_change((s, cx) => {
      const w = s.width / zoom(), h = s.height / zoom(), was = view.boardSize;
      if (was && Math.abs(w - was.w) < 1 && Math.abs(h - was.h) < 1) return;
      view.boardSize = { w, h };
      cx.notify();
    });
  const h = size ? size.h - CHIPS_H - GAP : 0;
  const planFor = (devs, h) => !size ? null : isNarrow(size.w) ? matrixPlan(devs, cols, size.w, h) : rowPlan(devs, cols, size.w, h);
  let plan = planFor(shownDevs, h);
  // No emulator in use, or no room for the panel: a flat capsule with their number, where this app knows of any devices.
  const bar = !plan?.tiles.length && Array.isArray(shared(DEVICES_KEY));
  if (bar) plan = planFor([], h - CAP_H - GAP);
  setPlan(plan?.tiles.length ? plan : null);
  return root().child(chips(view, snap)).child(plan?.matrix ? matrix(view, cols, plan) : across(view, cols, plan))
    .when(bar, el => el.child(flat("tn-bemus", "emulators", viewsWord(), shownDevs.length,
      shownDevs.length ? `No room for the ${viewsWord().toLowerCase()} in this window` : androidOnly() ? "No agent uses an emulator" : "No agent shows a screen").w_full()));
}
