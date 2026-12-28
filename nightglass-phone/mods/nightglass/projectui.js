// nightglass: the Board's Projects view (the button at the right of the machine chips). A panel per project (projects.js)
// with a tile per agent: title, what it is doing or asks, the last lines of its screen (screens.js), its last 4 hours
// (history.js), status, place and context. A tile opens its agent. Everything stands at computed places, so the native
// transitions slide a tile to its new one; nothing moves while nothing changes.
import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { shared } from "herdr";
import { C, MONO, CLEAR, alpha, dur, ico, prog, mark, level, machineColor } from "./lib.js";
import { mname, ALL, boardColumns } from "./data.js";
import { heldBy, isUnused } from "./devices.js";
import { DEVICES_KEY } from "./leases.js";
import { PROJECTS_KEY, projectGroups, tileLayout, factsOf, pollFacts, pollProjects, TILE } from "./projects.js";
import { pollScreens } from "./screens.js";
import { HISTORY_KEY, stripOf } from "./history.js";

const SAYS = { waiting: "needs you", working: "working", done: "done", idle: "idle" };
const KINDS = ["waiting", "working", "done", "idle"];
const SLIDE = { duration: 260, easing: "ease-out" }, GROW = { duration: 400, easing: "ease-out" };
const LINE = 15, CELL = 6.6, LINES_MAX = 26; // the mono font at 11 px
const tilde = (p) => p.replace(/^\/(?:home|Users)\/[^/]+(?=\/|$)/, "~");
const mono = (size = 10.5) => div().font_family(MONO).text_size(size);
const statusMark = (k, tint) => k === "idle" ? h_flex().size(10).flex_none().justify_center().items_center().child(div().size(8).rounded(4).border(1.5).border_color(tint))
  : k === "done" ? ico("check", 10, tint) : mark(k);
// An element at its place; it slides there unless the page itself was resized.
const at = (el, p, slide) => {
  el = el.absolute().left(p.x).top(p.y).w(p.w).h(p.h);
  return slide ? el.transition("left", SLIDE).transition("top", SLIDE).transition("width", SLIDE).transition("height", SLIDE) : el;
};

function strip(list, w, tints) {
  const now = Date.now(), color = { ...tints, idle: C.raisedHi, "?": CLEAR };
  return div().relative().w(w).h(5).flex_none().rounded(2).bg(C.raised).overflow_hidden()
    .children(stripOf(list, now).map(s => div().absolute().top(0).h(5).left(s.from * w).w(Math.max(2, (s.to - s.from) * w - 1)).rounded(1.5).bg(color[s.k] ?? CLEAR)));
}

// The last lines that fit. Neighbours of one colour are one text: a line each would be most of the page's elements.
function screen(s, w, h) {
  const n = Math.max(0, Math.min(LINES_MAX, Math.floor((h - 14) / LINE))), wide = Math.floor((w - 20) / CELL);
  const color = { say: C.fg, busy: C.amber, cmd: C.teal, pick: C.red }, fade = n > 7 && (s?.lines.length ?? 0) > n;
  const runs = [];
  (s?.lines.slice(-n) ?? []).forEach((l, i) => {
    const k = fade && i < 2 ? `${l.k}/${i}` : l.k, t = l.t.length > wide ? `${l.t.slice(0, wide - 1)}…` : l.t || " ";
    if (runs.at(-1)?.k === k) runs.at(-1).lines.push(t); else runs.push({ k, lines: [t], color: color[l.k] ?? C.muted, dim: fade && i < 2 ? 0.35 + 0.3 * i : 1 });
  });
  return v_flex().w_full().flex_1().min_h(0).justify_end().px(10).py(7).rounded(8).bg(C.well).overflow_hidden()
    .children(runs.map(x => mono(11).w_full().h(LINE * x.lines.length).flex_none().line_height(`${LINE}px`).whitespace_nowrap().overflow_hidden()
      .opacity(x.dim).text_color(x.color).child(x.lines.join("\n"))));
}

function tile(view, x, p, where, tints, slide, open) {
  const { r, k } = x, tint = tints[k], waiting = k === "waiting", offline = r.kind === "offline";
  const s = view.screens?.[r.address], says = waiting ? s?.q ?? s?.now ?? r.report : s?.now ?? r.report;
  const held = heldBy(shared(DEVICES_KEY), r.address), flash = view.tileFlash?.[r.address];
  const inner = p.w - 28;
  return at(v_flex().id(`tn-pt-${r.address}`), p, slide).px(14).py(12).gap(8).rounded(12).cursor_pointer().overflow_hidden()
    .bg(waiting ? alpha(tint, 0.12) : C.raised).border(1).border_color(waiting ? alpha(tint, 0.4) : CLEAR).opacity(offline ? 0.5 : k === "idle" ? 0.72 : 1)
    .hover(el => el.bg(waiting ? alpha(tint, 0.18) : C.raisedHi))
    .on_click(() => open(r))
    .child(v_flex().w_full().flex_none().gap(2)
      .child(h_flex().w_full().h(20).gap(8).items_center()
        .child(prog(r.program, 18, C.muted))
        .child(div().flex_1().min_w(0).truncate().text_size(14).font_semibold().text_color(C.fg).child(r.title))
        .when(held.length > 0, el => {
          const color = held.some(isUnused) ? C.amber : C.teal;
          return el.child(ico("phone", 13, color)).when(held.length > 1, e => e.child(mono().text_color(color).child(String(held.length))));
        })
        .child(mono().flex_none().px(5).rounded(5).bg(machineColor(r.machine)).font_medium().text_color(C.ink).child(r.short)))
      .child(div().w_full().h(18).truncate().pl(26).text_size(12.5).text_color(waiting ? tint : C.muted).child(says ?? (offline ? "unreachable: last known state" : " "))))
    .child(screen(s, inner, p.h - TILE_REST))
    .child(strip(shared(HISTORY_KEY)?.[r.address], inner, tints))
    .child(h_flex().w_full().h(14).flex_none().gap(7).items_center()
      .child(statusMark(k, tint))
      .child(mono().flex_none().text_color(k === "idle" ? C.muted : tint).child(`${SAYS[k]} ${dur(r.ms)}`))
      .child(mono().flex_1().min_w(0).truncate().text_color(C.dim).child(where ? `· ${where}` : ""))
      .when(s?.ctx != null, el => el
        .when(inner > 380, e => e.child(mono().flex_none().text_color(C.dim).child("context")))
        .child(div().w(54).h(4).flex_none().rounded(2).bg(C.raisedHi)
          .child(div().h(4).rounded(2).bg(level(s.ctx, C.fg)).w(Math.max(2, 54 * s.ctx / 100)).transition("width", GROW)))
        .child(mono().w(28).flex_none().text_right().text_color(level(s.ctx, C.muted)).child(`${s.ctx}%`))))
    // Lights up when the agent finishes or starts to need you, then fades (projectTick).
    .child(div().absolute().top(0).left(0).size_full().rounded(12).bg(flash ? tints[flash] : tint).opacity(flash ? 0.3 : 0)
      .transition("opacity", { duration: flash ? 120 : 1100, easing: "ease-out" }));
}
// What a tile holds beside the screen: paddings, title and sentence, strip, last row, gaps and the border.
const TILE_REST = 24 + 40 + 5 + 14 + 3 * 8 + 2;

function bars(hours, w = 5, h = 22) {
  const top = Math.max(1, ...hours);
  return h_flex().flex_none().h(h).gap(2).items_end().children(hours.map((n, i) => div().w(w).flex_none().rounded(1)
    .bg(!n ? C.raised : i === hours.length - 1 ? C.fg : alpha(C.fg, 0.5)).h(n ? Math.max(3, Math.round(n / top * h)) : 2).transition("height", GROW)));
}

function panel(view, g, p, tints, slide) {
  const machines = [...new Set(g.rows.map(x => x.r.machine))], f = factsOf(g.roots, view.facts, Date.now());
  const some = (n, one, many) => n ? `${n} ${n === 1 ? one : many}` : null;
  const path = g.roots.length > 1 ? `${g.roots.length} clones` : g.roots.length ? tilde(g.roots[0].root) : null;
  const facts = f ? [g.roots.length > 1 ? path : f.branch, some(f.trees, "worktree", "worktrees"), some(f.changed, "changed file", "changed files")] : [path];
  return at(div().id(`tn-pp-${g.key}`), p, slide).rounded(16).bg(C.glass).border(1).border_color(g.count.waiting ? alpha(tints.waiting, 0.4) : C.rim).shadow_sm()
    .child(h_flex().w_full().h(TILE.head).px(16).gap(12).items_center()
      .child(div().flex_shrink(1).min_w(0).truncate().text_size(18).font_bold().text_color(C.fg).child(g.name))
      .children(machines.map(m => h_flex().flex_none().gap(5).items_center().child(ico(m === "@local" ? "monitor" : "server", 13, machineColor(m)))
        .child(div().text_size(12).text_color(machineColor(m)).child(mname(m)))))
      .child(mono(11).flex_1().min_w(0).truncate().text_color(C.dim).child(facts.filter(Boolean).join(" · ")))
      .when(g.rows.length > 1, el => el.child(h_flex().flex_none().gap(10).items_center().children(KINDS.filter(k => g.count[k]).map(k =>
        h_flex().gap(4).items_center().child(statusMark(k, tints[k])).child(mono(11).text_color(k === "waiting" ? tints[k] : C.muted).child(String(g.count[k])))))))
      .when(!!f?.commits && p.w > 520, el => el
        .when(p.w > 760, e => e.child(bars(f.hours)))
        .child(h_flex().flex_none().gap(5).child(mono(11).font_semibold().text_color(C.fg).child(String(f.commits)))
          .child(mono(11).text_color(C.dim).child(f.commits === 1 ? "commit today" : "commits today")))));
}

// `cols`: the Board's own sorting of the agents (data.js boardColumns), so both views agree on every status.
export function projectBoard(view, snap, cols, tints, size, open) {
  const groups = projectGroups(cols, shared(PROJECTS_KEY), snap.rows);
  if (!groups.length) return div().w_full().flex_1().py(40).text_center().text_size(12).text_color(C.dim).child("No agents running");
  const w = size?.w || 900, h = size?.h || 640;
  const { height, panels } = tileLayout(groups.map(g => g.rows.length), w, h);
  // Tiles slide when an agent comes, goes or changes its turn; not while the window is resized, nor when git's answer or
  // a moved agent puts a tile in another project.
  const home = Object.fromEntries(groups.flatMap(g => g.rows.map(x => [x.r.address, g.key]))), was = view.tileHome ?? {};
  const slide = view.tileSize === `${w}x${h}` && Object.keys(home).every(a => !(a in was) || was[a] === home[a]);
  view.tileSize = `${w}x${h}`; view.tileHome = home;
  const place = (g, x) => {
    const n = new Set(g.rows.map(y => y.r.machine)).size;
    return [n > 1 ? x.r.machineName : g.roots.length > 1 ? x.root?.split(/[\\/]/).pop() : null, x.r.branch, x.where].filter(Boolean).join(" · ");
  };
  return div().id("tn-projects").w_full().flex_1().min_h(0).overflow_y_scroll()
    .child(div().relative().w_full().h(height)
      .children(groups.map((g, i) => panel(view, g, panels[i], tints, slide)))
      .children(groups.flatMap((g, i) => g.rows.map((x, j) => tile(view, x, panels[i].tiles[j], place(g, x), tints, slide, open)))));
}

// Once a second while the view shows: reads what is due, and lights up the tiles whose agent finished or began to wait.
export function projectTick(view, cx, snap, dismissed) {
  const cols = boardColumns(snap, view.boardFilter ?? ALL, dismissed), was = view.tileKinds, now = {}, flash = {};
  for (const k of KINDS) for (const r of cols[k]) {
    now[r.address] = k;
    if (was?.[r.address] && was[r.address] !== k && (k === "waiting" || k === "done")) flash[r.address] = k;
  }
  view.tileKinds = now;
  const lit = Object.keys(flash).length > 0;
  if (lit || view.tileFlash) { view.tileFlash = lit ? flash : null; cx.notify(); }
  view.tileTicks = (view.tileTicks ?? 0) + 1;
  if (view.tileTicks % 3 === 1) pollScreens(view, cx, KINDS.flatMap(k => cols[k]));
  if (view.tileTicks % 5 === 1) { pollProjects(cx, snap.rows); pollFacts(view, cx, projectGroups(cols, shared(PROJECTS_KEY))); }
}
