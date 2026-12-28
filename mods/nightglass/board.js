// nightglass: the board. One screen of every agent on every machine in four columns (Needs you, Working, Done, Idle),
// shown in the main stack in place of the terminals: the sidebar's Board button opens it, a tab (or opening an agent) goes
// back. A waiting card quotes what the agent asks (data.js pollQuestions); a finished one can be dismissed into Idle.
// The Projects button swaps the columns for the agents' live tiles by project (projectui.js), and back.
// On a narrow board (emuroute.js NARROW) the columns stand two by two with shorter cards.
// Idea from jkuepker/herdr-layouts "board" (MIT), rebuilt on Herdr's own agent states instead of xo tasks.
import { div } from "gpui-kit";
import { h_flex, v_flex, ScrollHandle } from "gpui-base";
import { run, shared, setShared, layout } from "herdr";
import { C, MONO, CLEAR, alpha, mix, dur, ico, prog, mark, findNode, machineColor, machineGlyph, layoutOption } from "./lib.js";
import { snapshot, ALL, boardColumns, questionOf } from "./data.js";
import { EMU_DEVS_KEY } from "./emu.js";
import { showTerminals } from "./seam.js";
import { emuPlan, matrixPlan, isNarrow, pinFirst, pinHeight, laneRows, nextCard, ROW, COLS, CELL_GAP } from "./emuroute.js";
import { projectBoard, projectTick } from "./projectui.js";
import { setPlan, bandRow, gutter, sideLines, bandUnder, pinColor, zoom } from "./emuboard.js";

// ---- shown or not: the main stack's active child ----
export const boardShown = () => findNode(layout(), "main-stack")?.active === "board";
export const hasBoard = () => !!findNode(layout(), "board");
// The layout option "board" (Settings > Look) turns the Board button off; an app without options leaves it on.
export const boardEnabled = () => hasBoard() && layoutOption("board") !== false;
export const showBoard = () => run("layout.select", { stack: "main-stack", child: "board" });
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

// Opening an agent leaves the board for its terminal.
function open(r) {
  run("agent.focus", { terminal: r.address });
  showTerminals();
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

// `pin`: the card has a fixed height `h` (emuroute.js), as every card has in a column with pinned ones; with `color`, it
// is pinned for its emulator's line and outlined in the emulator's colour.
// `compact`: the narrow board's card, wider and shorter: the buttons share the title's row, the place the machine's.
function card(r, k, pin = null, compact = false) {
  const tint = COL[k].color();
  const offline = r.kind === "offline";
  const q = k === "waiting" ? questionOf(r.address) : null;
  const sub = k === "waiting" ? null : r.report;
  const where = [r.branch, r.cwd].filter(Boolean).join(" · ");
  // A pinned card's rows have fixed heights (emuroute.js pinHeight adds them up for its line).
  const fix = (el, px, lh = true) => pin ? (lh ? el.line_height(`${px}px`) : el).h(px).flex_none() : el;
  const title = () => div().min_w(0).truncate().text_size(13).font_semibold().text_color(C.fg);
  const actions = (el) => el
    .child(button(`tn-bo-${r.address}`, k === "waiting" ? "Answer" : "Open", k === "waiting", tint, () => open(r)))
    .when(k === "done", el => el.child(button(`tn-bd-${r.address}`, compact ? ico("check", 12, C.fg) : "Dismiss", false, tint, () => dismiss([r])).tooltip("Dismiss into Idle")));
  const chip = (el) => el.child(prog(r.program, 14, C.muted))
    .child(div().flex_none().px(5).rounded(5).bg(machineColor(r.machine)).font_family(MONO).text_size(10.5).font_medium()
      .text_color(C.ink).child(r.short));
  // The whole card opens the agent; the buttons stop the press.
  return h_flex().id(`tn-bc-${r.address}`).w_full().flex_none().items_stretch().rounded(10).overflow_hidden()
    .when(!!pin, el => el.h(pin?.h ?? 0))
    .bg(k === "waiting" ? alpha(tint, 0.10) : C.raised).border(pin?.color ? 2 : 1).border_color(pin?.color ? pin.color : k === "waiting" ? alpha(tint, 0.35) : CLEAR)
    .opacity(offline ? 0.6 : 1).cursor_pointer()
    .hover(s => s.bg(k === "waiting" ? alpha(tint, 0.16) : C.raisedHi))
    .tooltip(offline ? `${r.machineName} is unreachable: last known state` : `Open ${r.short}`)
    .on_click(() => open(r))
    .child(div().w(3).flex_none().bg(tint))
    .child(v_flex().flex_1().min_w(0).pl(10).pr(10).py(9).gap(5)
      // Which machine: its glyph (the sidebar tile's), then where in it; the column already says the status.
      .child(fix(h_flex().w_full().gap(6).items_center().text_size(11).text_color(C.muted), ROW.machine)
        .child(machineGlyph(r.machine, 18))
        .child(div().flex_none().max_w(110).truncate().font_medium().text_color(C.fg).child(r.machineName))
        .child(div().flex_1().min_w(0).truncate().child(compact ? [r.spaceName, where].filter(Boolean).join(" · ") : r.spaceName ?? ""))
        .child(div().flex_none().font_family(MONO).text_size(10.5).text_color(k === "waiting" ? tint : C.muted).child(when(r, k))))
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

// `plan`: the emulator lines' plan (emuroute.js), or null; its pinned cards for this column come first, outside the
// scrolling list, so they never move.
function column(view, k, all, plan = null) {
  const tint = COL[k].color();
  const c = COLS.indexOf(k), compact = !!plan?.matrix, cell = plan?.cells?.[c];
  const scroll = view.boardScrolls?.[k];
  const { pins, rest: rows } = pinFirst(all, plan?.pinned[c]);
  const pinOf = (r) => ({ h: pinHeight(r, k, compact), color: pinColor(plan, r.address) ?? C.rim });
  const list = (kids) => v_flex().id(`tn-bcl-${k}`).w_full().flex_1().min_h(0).gap(8).overflow_y_scroll()
    .when(!!scroll, el => el.track_scroll(scroll.handle)).children(kids);
  // The pinned cards, and in two lanes those below them: the wheel there moves the list of the others (`rows`).
  const still = (el, rows) => scroll ? el.id(`tn-bpin-${k}`).on_scroll_wheel((e, cx) => { wheelList(scroll, rows, k, compact, e); cx.notify(); }) : el;
  // Beside pinned cards the others have their known heights too: the plan counts on them, and so does the wheel (nextCard).
  const plain = (r) => card(r, k, pins.length ? { h: pinHeight(r, k, compact) - 2 } : null, compact), pinned = pins.map(r => card(r, k, pinOf(r), compact));
  const lane = () => v_flex().flex_1().min_w(0).gap(8);
  // Two cards side by side (emuroute.js laneRows): with pinned ones, they stand still on the outer side, where their lines
  // leave, and the others scroll beside them.
  const twoLanes = () => {
    const [inner, outer] = laneRows(all, pins, cell.under);
    const row = div().flex().flex_row().w_full().gap(8);
    if (!pins.length) return [list([row.children([inner, outer].map(rows => lane().children(rows.map(plain))))])];
    const sides = [lane().h_full().child(list(inner.map(plain))), still(lane().h_full(), inner).children([...pinned, ...outer.slice(pins.length).map(plain)])];
    return [row.flex_1().min_h(0).children(c % 2 ? sides : sides.reverse())];
  };
  const col = v_flex().id(`tn-bcol-${k}`).min_w(0).h_full();
  return (cell?.w ? col.w(cell.w).flex_none() : col.flex_1()).gap(8).p(8).rounded(16).bg(C.glass).border(1).border_color(C.rim).shadow_sm()
    .child(h_flex().w_full().h(26).flex_none().px(4).gap(8).items_center()
      .child(k === "idle" ? div().size(8).flex_none().rounded(4).border(1.5).border_color(tint) : k === "done" ? ico("check", 11, tint) : mark(k))
      .child(div().font_family(MONO).text_size(11).font_semibold().text_color(C.fg).child(COL[k].label.toUpperCase()))
      .child(div().px(5).rounded(5).bg(all.length && k === "waiting" ? tint : C.raised).font_family(MONO).text_size(10.5)
        .text_color(all.length && k === "waiting" ? C.ink : C.muted).child(String(all.length)))
      .child(div().flex_1())
      .when(k === "done" && all.length > 1, el => el.child(button("tn-bd-all", "Dismiss all", false, tint, () => dismiss(all)))))
    .children(cell?.lanes === 2 ? twoLanes() : [...(pins.length ? [still(v_flex().w_full().flex_none().gap(8), rows).children(pinned)] : []), list(rows.map(plain))
      .when(!all.length, el => el.child(div().w_full().py(18).text_center().text_size(12).text_color(C.dim)
        .child(k === "waiting" ? "Nothing needs you" : "None")))]);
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
  const by = byProject(view);
  return h_flex().w_full().h(CHIPS_H).flex_none().gap(8).items_center()
    .child(h_flex().id("tn-bchips").flex_1().min_w(0).h_full().gap(6).items_center().overflow_x_scroll()
      .child(chip(ALL, "All", C.hi))
      .children(snap.machines.filter(m => agents(m.key).length).map(m => chip(m.key, m.name, machineColor(m.key)))))
    .child(h_flex().id("tn-bby").h(26).flex_none().px(10).gap(6).items_center().rounded(13).cursor_pointer()
      .bg(by ? C.raisedHi : C.raised).border(1).border_color(by ? alpha(C.hi, 0.6) : CLEAR).hover(s => s.bg(C.raisedHi))
      .tooltip(by ? "Back to the status columns" : "Group the agents by project")
      .on_click((_e, cx) => {
        view.byProject = !by;
        try { localStorage.setItem("boardBy", view.byProject ? "project" : "status"); } catch { /* storage unavailable */ }
        view.tileKinds = view.tileFlash = null;
        if (view.byProject) { view.tileTicks = 0; tickProjects(view, cx); }
        cx.notify();
      })
      .child(ico("folder", 12, by ? C.fg : C.muted))
      .child(div().text_size(12).font_medium().text_color(by ? C.fg : C.muted).child("Projects")));
}
export const tickProjects = (view, cx) => projectTick(view, cx, snapshot(), isDismissed);
// The view last picked, remembered on this device.
export const byProject = (view) => view.byProject ??= (() => { try { return localStorage.getItem("boardBy") === "project"; } catch { return false; } })();

// The narrow board: the columns two by two; with emulators, the lines down both sides and the panel underneath.
function matrix(view, cols, plan) {
  const lined = plan.tiles.length > 0;
  const over = (el, row) => lined ? el.child(sideLines(plan, 0, row)).child(sideLines(plan, 1, row)) : el;
  const pair = (el, row) => over(el.w_full().relative().flex().flex_row().gap(CELL_GAP).px(plan.gut)
    .children(COLS.slice(2 * row, 2 * row + 2).map(k => column(view, k, cols[k], plan))), row);
  return div().flex().flex_col().w_full().flex_1().min_h(0)
    .child(pair(div().h(plan.top).flex_none(), 0))
    .child(over(div().w_full().h(CELL_GAP).flex_none().relative(), null))
    .child(pair(div().flex_1().min_h(0), 1))
    .when(lined, el => el.child(bandUnder(plan)).child(div().w_full().h(plan.panelH).flex_none().child(view.emuMatrix)));
}

const CHIPS_H = 30, GAP = 8;
export function renderBoard(view) {
  const snap = snapshot();
  if (view.boardFilter && view.boardFilter !== ALL && !snap.mBy.has(view.boardFilter)) view.boardFilter = ALL;
  const cols = boardColumns(snap, view.boardFilter ?? ALL, isDismissed);
  // Emulators running: the board moves over for their panel, with a line from each agent's card to its phone
  // (emuroute.js, emuboard.js). The panel needs the board's child view (main.js makes it).
  const devs = shared(EMU_DEVS_KEY);
  const shownDevs = view.emuMatrix && Array.isArray(devs) ? devs : [];
  // The board's size, logical px: it picks the arrangement; the first draw, not yet measured, is the wide one.
  const size = view.boardSize;
  const root = () => v_flex().id("tn-board").size_full().gap(GAP)
    .on_size_change((s, cx) => {
      const w = s.width / zoom(), h = s.height / zoom(), was = view.boardSize;
      if (was && Math.abs(w - was.w) < 1 && Math.abs(h - was.h) < 1) return;
      view.boardSize = { w, h };
      cx.notify();
    });
  // By project there is no panel and no lines: a phone glyph on the row says which agent holds a device.
  if (byProject(view)) {
    setPlan(null);
    const tints = Object.fromEntries(COLS.map(k => [k, COL[k].color()]));
    return root().child(chips(view, snap)).child(projectBoard(view, snap, cols, tints, size && { w: size.w, h: size.h - CHIPS_H - GAP }, open));
  }
  if (isNarrow(size?.w)) {
    const plan = matrixPlan(shownDevs, cols, size.w, size.h - CHIPS_H - GAP);
    setPlan(plan.tiles.length ? plan : null);
    return root().child(chips(view, snap)).child(matrix(view, cols, plan));
  }
  const plan = emuPlan(shownDevs, cols, size ? size.h - CHIPS_H - GAP : undefined);
  setPlan(plan);
  // A plain flex row: h_flex centres its children, which would shrink each column to its header.
  if (!plan) return root()
    .child(chips(view, snap))
    .child(div().flex().flex_row().w_full().flex_1().min_h(0).gap(8)
      .children(COLS.map(k => column(view, k, cols[k]))));
  return root()
    .child(chips(view, snap))
    .child(div().flex().flex_col().w_full().flex_1().min_h(0)
      .child(bandRow(plan))
      .child(div().flex().flex_row().w_full().flex_1().min_h(0)
        .children(COLS.flatMap((k, c) => [column(view, k, cols[k], plan), gutter(plan, c)]))
        .child(div().w("30%").flex_none().h_full().child(view.emuMatrix))));
}
