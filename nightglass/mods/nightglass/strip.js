// nightglass: the pane header, the title row over the work column, the empty view (a machine
// with no spaces) and the attention list the sidebar's chip reads.
import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { run, openOverlay, panes, props, exec, shared, setShared, terminals, focused, window, layout } from "herdr";
import { C, MONO, CLEAR, alpha, mix, ico, prog, mark, stop, anchorBelowRight, setPressed, getPressed, machineColor, findNode } from "./lib.js";
import { snapshot, short, LOCAL, mArg, mname } from "./data.js";
import { hdwColor } from "./hdw.js";
import { DOCK_MOD, DOCK_NAME, dockTag, dockOf, joinedTo, bareId, paired } from "./leases.js";
import { showTerminals, isJoined } from "./seam.js";

export const EMPTY_KEY = "nightglass.empty"; // machine key shown in the empty view, or null

// Agents that want you: waiting first, then finished; the most recent first within each.
export const attention = (snap) => snap.rows.filter(r => r.agent && (r.kind === "waiting" || r.kind === "done"))
  .sort((a, b) => (a.kind === "waiting" ? 0 : 1) - (b.kind === "waiting" ? 0 : 1) || a.ms - b.ms);

export function summary(snap) {
  const live = snap.rows.filter(r => r.kind !== "offline");
  const w = live.filter(r => r.kind === "working").length;
  const i = live.filter(r => r.kind === "idle").length;
  return `${w} working · ${i} idle`;
}

// A pane's title, as the pane header and the title row say it: a mod pane its name, else title, else mod; a terminal
// its name (pane.rename, herdr-app 0.1.17; null or absent otherwise), else its folder, else title, else program,
// else its address.
export function paneTitle(p) {
  if (!p) return "";
  const named = typeof p.name === "string" && p.name.trim() ? p.name.trim() : null;
  if (!p.terminal) return named || p.title || p.mod || "Mod";
  const folder = p.cwd ? p.cwd.replace(/^\/(?:home|Users)\/[^/]+/, "~").replace(/\/+$/, "") : "";
  return named || folder || p.title || p.program?.name || short(p.terminal);
}

// ---- pane header ----
// An agent and the emulator dock right beside it (leases.js joinedTo) read as one: both headers take the agent's colour
// (a tint, one rule under both) and a bar on the edge where they face each other; the dock's body goes on with it.
// In the seamless look (seam.js) the card is one already: no fill, bar or tint, one rule under both headers.
// The bar starts below the card's rounded corner (radius 16), which would not cut it.
const linkColor = (agent) => hdwColor(agent, terminals()) ?? machineColor(snapshot().rows.find(r => r.address === agent.terminal)?.machine ?? LOCAL);
const linked = (el, color, side) => isJoined() ? el : el.relative().bg(mix(color, C.glassSolid, 0.14)).border_b(2).border_color(color)
  .child(div().absolute().top(16).bottom(0)[side](0).w(3).bg(color));
// The seamless look's lines: Herdr draws none between the panes of one card and a mod can't draw over a terminal, so each
// header after the first starts with a tick and has a rule above it; a pair (agent and dock) shares one rule. The rule
// under the header is brighter for the pane with the keyboard, and goes on under its dock.
function seamLines(el, p) {
  if (!isJoined()) return el;
  const mine = panes().filter(x => x.tab === p.tab), i = mine.findIndex(x => x.pane === p.pane);
  const dock = paired(mine, i), hasDock = paired(mine, i + 1);
  const many = mine.filter(x => x.terminal).length > 1, on = p.focused || (dock && mine[i - 1].focused) || (hasDock && mine[i + 1].focused);
  const top = i > (dock ? 1 : 0);
  return el.relative().when(many && on, x => x.border_color(C.muted))
    .when(top, x => x.child(div().absolute().top(0).h(1).left(dock ? 0 : 14).right(hasDock ? 0 : 14).bg(C.rim)))
    .when(i > 0 && !dock, x => x.child(div().absolute().left(0).top(0).bottom(0).w(1).bg(C.rim)));
}
export function renderPane() {
  const id = props()?.pane;
  const p = panes().find(x => x.pane === id);
  const base = h_flex().id(`tn-pane-${id}`).size_full().pl(14).pr(10).gap(10).items_center().rounded_t(16).overflow_hidden()
    .bg(isJoined() ? CLEAR : C.glassSolid).border_b(1).border_color(C.rim);
  if (!p) return base;
  const root = seamLines(base, p);
  if (!p.terminal) {
    // An emulator dock carries the tag of its agent, and beside it the agent's colour too (linked, below).
    const tag = p.mod === DOCK_MOD ? dockTag(p) : null;
    const agent = tag && panes().find(x => x.tab === p.tab && x.terminal && bareId(x.terminal) === tag);
    if (agent) {
      const color = linkColor(agent);
      if (isJoined() && joinedTo(panes(), p, agent.terminal)) {
        const hc = hdwColor(agent, terminals()); // an hdw worker's rule goes on under the dock's part of the strip
        return root.when(!!hc, el => el.border_b(2).border_color(hc))
          .child(div().flex_1().min_w(0).truncate().text_size(12).text_color(C.muted).child(DOCK_NAME));
      }
      return (joinedTo(panes(), p, agent.terminal) ? linked(root, color, "left") : root)
        .child(h_flex().h(20).flex_none().px(6).items_center().rounded(5).bg(color).font_family(MONO).text_size(10.5).font_medium().text_color(C.ink).child(tag))
        .child(div().flex_1().min_w(0).truncate().text_size(12).font_semibold().text_color(C.fg).child(DOCK_NAME));
    }
    return root.child(div().flex_1().min_w(0).truncate().text_size(12).font_semibold().text_color(C.fg).child(paneTitle(p)));
  }
  const addr = short(p.terminal);
  // The pane's machine, through the snapshot row of its terminal (local when unknown).
  const mk = snapshot().rows.find(r => r.address === p.terminal)?.machine ?? LOCAL;
  const mc = machineColor(mk);
  const hc = hdwColor(p, terminals()); // account colour of an hdw worker (hdw.js): chip and header rule; null leaves the pane as it was
  const kind = p.status === "blocked" ? "waiting" : p.status ?? (p.program?.shell === false ? "working" : "idle");
  const dock = dockOf(panes(), p.tab, p.terminal);
  return (dock && joinedTo(panes(), dock, p.terminal) ? linked(root, hc ?? mc, "right") : root)
    .when(!!hc, el => el.bg(isJoined() ? CLEAR : mix(hc, C.glassSolid, 0.14)).border_b(2).border_color(hc))
    // The id tag leads (Nightglass redesign); a click copies it.
    .child(h_flex().id(`tn-copy-${id}`).h(20).flex_none().pl(6).pr(5).gap(5).items_center().rounded(5)
      .bg(hc ?? mc).font_family(MONO).text_size(10.5).font_medium().text_color(C.ink).cursor_pointer()
      .tooltip("Copy terminal number")
      .hover(s => s.bg(mix(C.hi, hc ?? mc, 0.15)))
      .on_mouse_down("left", stop)
      .on_click(() => {
        exec("sh", ["-c", 'printf %s "$1" | (wl-copy 2>/dev/null || xclip -selection clipboard 2>/dev/null || clip.exe)', "sh", addr]).catch(() => {});
      })
      .child(div().child(addr)).child(ico("copy", 11, C.ink)))
    .child(mark(kind))
    .child(div().min_w(0).flex_shrink(1).truncate().text_size(12).font_semibold().text_color(isJoined() && !p.focused ? C.muted : C.fg).child(paneTitle(p)))
    .when(!!p.branch, el => el.child(h_flex().flex_none().gap(4).items_center().font_family(MONO).text_size(10.5).text_color(C.muted)
      .child(ico("branch", 11, C.muted)).child(div().whitespace_nowrap().child(p.branch))))
    .child(div().flex_1().min_w(0).h(1))
    // Scrolled up into the history: a pill back to the latest output. It sits right after the spacer, so the
    // machine, program and options buttons stay put when it comes and goes. `scroll` is from Herdr 0.1.16; older
    // apps (the phone's) leave it unset and the pill never shows.
    .when((p.scroll?.from_bottom ?? 0) > 0, el => el.child(h_flex().id(`tn-latest-${id}`).h(20).flex_none().pl(5).pr(8)
      .gap(4).items_center().rounded(10).bg(alpha(mc, 0.16)).border(1).border_color(alpha(mc, 0.4))
      .text_size(11).font_medium().text_color(C.fg).cursor_pointer().tooltip("Jump to the latest output")
      .hover(s => s.bg(alpha(mc, 0.26)))
      .on_mouse_down("left", stop)
      .on_click(() => run("terminal.scroll", { to: "bottom", terminal: p.terminal }))
      .child(ico("chevron-down", 12, mc)).child(div().child("Latest"))))
    .child(h_flex().flex_none().gap(6).items_center().text_size(12).text_color(C.muted)
      .child(ico(mk === LOCAL ? "monitor" : "server", 11, mc)).child(div().whitespace_nowrap().child(mname(mk))))
    .child(div().w(1).h(14).flex_none().bg(C.rim))
    .child(h_flex().flex_none().gap(6).items_center().text_size(12).text_color(C.muted)
      .child(prog(p.program, 12, C.muted)).child(div().child(p.program?.name ?? "")))
    .child(h_flex().id(`tn-opts-${id}`).size(26).flex_none().justify_center().items_center().rounded(8).cursor_pointer()
      .hover(s => s.bg(C.raised)).tooltip("Pane options")
      .on_mouse_down("left", (e, cx) => { cx.stop_propagation(); setPressed(anchorBelowRight(e, 220)); })
      .on_click(() => openOverlay({ mod: "menu", kind: "popup", width: 220, height: 300, at: getPressed(),
        props: { tab: "pane", target: { pane: p.pane, terminal: p.terminal } } }))
      .child(ico("dots", 14, C.muted)));
}

// Window buttons: minimise, maximise, close (only where the app draws none: window().buttons). Each stops its left
// press, so pressing one never drags the window. (Not in lib.js: that file is a byte-identical copy in the phone mods.)
export const windowButtons = (size) => [
  ["tn-win-min", "win-min", () => run("window.minimize"), false],
  ["tn-win-max", "win-max", () => run("window.maximize"), false],
  ["tn-win-close", "win-close", () => run("window.close"), true],
].map(([id, icon, action, danger]) => h_flex().id(id).w(size).h(size).flex_none().justify_center().items_center().rounded(8)
  .cursor_pointer().hover(s => s.bg(danger ? C.red : C.raised))
  .on_mouse_down("left", stop).on_click(action).child(ico(icon, 12, C.muted)));

// ---- the title row: the focused pane's title at the left, the window buttons at the right ----
// A slim row over the work column (layout block "titlebar", window_drag): a press nothing takes drags the window, the
// buttons stop it. It says "Board" while the board shows and nothing in the empty view.
export function renderTitlebar() {
  // What the main stack shows decides: the terminals (main), the Board, or the empty view.
  const shown = findNode(layout(), "main-stack")?.active ?? "main";
  let title = "", icon = null, color = C.muted;
  if (shown === "board") title = "Board";
  else if (shown === "main" || shown === "joined") {
    const id = focused()?.pane;
    const p = id ? panes().find(x => x.pane === id) : null;
    title = paneTitle(p);
    if (p?.terminal) {
      const mk = snapshot().rows.find(r => r.address === p.terminal)?.machine ?? LOCAL;
      icon = mk === LOCAL ? "monitor" : "server";
      color = machineColor(mk);
    }
  }
  return h_flex().id("tn-titlebar").size_full().pl(6).pr(0).gap(8).items_center()
    .when(!!icon, el => el.child(ico(icon, 12, color)))
    .child(div().min_w(0).flex_shrink(1).truncate().text_size(12).text_color(C.muted).child(title))
    .child(div().flex_1().min_w(0).h(1))
    .when(!!window()?.buttons, el => el.children(windowButtons(26)));
}

// ---- empty view: a machine with no spaces, shown in the main stack instead of the terminals ----
export function renderEmpty() {
  const snap = snapshot();
  const key = shared(EMPTY_KEY);
  const m = key && snap.mBy.get(key);
  const name = m?.name ?? "this machine";
  const back = () => { setShared(EMPTY_KEY, null); showTerminals(); };
  return v_flex().id("tn-empty").size_full().bg(C.glassSolid).border(1).border_color(C.rim).rounded(16).shadow_sm().items_center().justify_center().gap(14)
    .child(h_flex().size(56).rounded(14).justify_center().items_center().bg(C.raised)
      .child(ico(m?.offline ? "wifi-off" : key === LOCAL ? "monitor" : "server", 26, m?.offline ? C.amber : machineColor(key))))
    .child(div().text_size(15).font_semibold().text_color(C.fg).child(m?.offline ? `${name} is unreachable` : `No spaces on ${name}`))
    .child(div().text_color(C.muted).child(m?.offline ? "Its spaces come back when it reconnects." : "Start a terminal or an agent there."))
    .when(!m?.offline, el => el.child(h_flex().id("tn-empty-new").mt(4).h(34).px(14).gap(8).items_center().rounded(9)
      .bg(C.raised).text_color(C.fg).font_medium().cursor_pointer().hover(s => s.bg(C.raisedHi))
      .on_click(() => { run("space.new", { machine: mArg(key) }); back(); })
      .child(ico("folder", 14, C.muted)).child(div().child(`New space on ${name}`))));
}
