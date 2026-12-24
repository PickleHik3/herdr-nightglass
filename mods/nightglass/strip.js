// nightglass: the pane header, the title row over the work column, the empty view (a machine
// with no spaces) and the attention list the sidebar's chip reads.
import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { run, openOverlay, panes, props, exec, shared, setShared, terminals, focused, window, layout, settings } from "herdr";
import { C, MONO, CLEAR, alpha, mix, ico, prog, mark, stop, anchorBelowRight, setPressed, getPressed, machineColor, findNode } from "./lib.js";
import { snapshot, short, LOCAL, mArg, mname, paneTitle, paneFolder } from "./data.js";
import { hdwColor, claudeAccount, tagFits } from "./hdw.js";
import { DOCK_MOD, DOCK_NAME, dockTag, joinedTo, bareId } from "./leases.js";
import { showTerminals, isJoined } from "./seam.js";
import { outline } from "./outline.js";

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

// ---- pane header ----
// An emulator dock's header shows the tag of its agent, in the agent's colour. As cards (seam.js) the
// outline ties the two (outline.js), with no tint, rule or bar in the headers (the user's call, 2026-12-22). In the seamless look they are one card, and
// the dock's part of the strip has only its name.
const linkColor = (agent) => hdwColor(agent, terminals()) ?? machineColor(snapshot().rows.find(r => r.address === agent.terminal)?.machine ?? LOCAL);

export function renderPane(view) {
  const id = props()?.pane;
  const p = panes().find(x => x.pane === id);
  const base = h_flex().id(`tn-pane-${id}`).size_full().pl(14).pr(10).gap(10).items_center().rounded_t(16).overflow_hidden()
    .bg(isJoined() ? CLEAR : C.glassSolid).border_b(1).border_color(C.rim);
  if (!p) return base;
  const w = view.headW, narrow = w > 0 && w < 100; // a dock folded to its strip: only the tag fits
  const ring = outline(p, w);
  const root = base.relative().when(!!ring, el => el.child(ring)).on_size_change((s, cx) => { const z = Number(settings()?.zoom) || 1; if (Math.abs(s.width / z - (view.headW ?? 0)) >= 0.5) { view.headW = s.width / z; cx.notify(); } });
  if (!p.terminal) {
    const tag = p.mod === DOCK_MOD ? dockTag(p) : null;
    const agent = tag && panes().find(x => x.tab === p.tab && x.terminal && bareId(x.terminal) === tag);
    if (agent) {
      const color = linkColor(agent);
      if (isJoined() && joinedTo(panes(), p, agent.terminal)) {
        const hc = hdwColor(agent, terminals()); // an hdw worker's rule goes on under the dock's part of the strip
        return root.when(!!hc, el => el.border_b(2).border_color(hc))
          .when(!narrow, el => el.child(div().flex_1().min_w(0).truncate().text_size(12).text_color(C.muted).child(DOCK_NAME)));
      }
      return root.when(narrow, el => el.pl(0).pr(0).justify_center())
        .child(h_flex().h(20).flex_none().px(narrow ? 4 : 6).items_center().rounded(5).bg(color).font_family(MONO).text_size(10.5).font_medium().text_color(C.ink).child(tag))
        .when(!narrow, el => el.child(div().flex_1().min_w(0).truncate().text_size(12).font_semibold().text_color(C.fg).child(DOCK_NAME)));
    }
    return root.child(div().flex_1().min_w(0).truncate().text_size(12).font_semibold().text_color(C.fg).child(paneTitle(p)));
  }
  const addr = short(p.terminal);
  // The pane's machine, through the snapshot row of its terminal (local when unknown).
  const mk = snapshot().rows.find(r => r.address === p.terminal)?.machine ?? LOCAL;
  const mc = machineColor(mk);
  const hc = hdwColor(p, terminals()); // account colour of an hdw worker (hdw.js): chip and header rule; null leaves the pane as it was
  const scrolled = (p.scroll?.from_bottom ?? 0) > 0;
  const acct = claudeAccount(p, terminals()), ac = acct?.color ?? C.muted;
  const kind = p.status === "blocked" ? "waiting" : p.status ?? (p.program?.shell === false ? "working" : "idle");
  return root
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
    // The same title as the pane's row in the sidebar; its folder is the tooltip. In a narrow header the branch, machine
    // and program labels give way first (down to their icons, the branch altogether), then the title.
    .child(div().id(`tn-title-${id}`).min_w(0).flex_shrink(1).truncate().text_size(12).font_semibold().text_color(isJoined() && !p.focused ? C.muted : C.fg)
      .when(!!p.cwd, el => el.tooltip(paneFolder(p))).child(paneTitle(p)))
    .when(!!p.branch, el => el.child(h_flex().flex_shrink(10000).min_w(0).overflow_hidden().gap(4).items_center().font_family(MONO).text_size(10.5).text_color(C.muted)
      .child(ico("branch", 11, C.muted)).child(div().min_w(0).truncate().child(p.branch))))
    .child(div().flex_1().min_w(0).h(1))
    // Scrolled up into the history: a pill back to the latest output. It sits right after the spacer, so the
    // machine, program and options buttons stay put when it comes and goes. `scroll` is from Herdr 0.1.16; older
    // apps (the phone's) leave it unset and the pill never shows.
    .when(scrolled, el => el.child(h_flex().id(`tn-latest-${id}`).h(20).flex_none().pl(5).pr(8)
      .gap(4).items_center().rounded(10).bg(alpha(mc, 0.16)).border(1).border_color(alpha(mc, 0.4))
      .text_size(11).font_medium().text_color(C.fg).cursor_pointer().tooltip("Jump to the latest output")
      .hover(s => s.bg(alpha(mc, 0.26)))
      .on_mouse_down("left", stop)
      .on_click(() => run("terminal.scroll", { to: "bottom", terminal: p.terminal }))
      .child(ico("chevron-down", 12, mc)).child(div().child("Latest"))))
    .child(h_flex().flex_shrink(10000).min_w(11).overflow_hidden().gap(6).items_center().text_size(12).text_color(C.muted)
      .child(ico(mk === LOCAL ? "monitor" : "server", 11, mc)).child(div().min_w(0).truncate().child(mname(mk))))
    .child(div().w(1).h(14).flex_none().bg(C.rim))
    .child(h_flex().flex_shrink(10000).min_w(12).overflow_hidden().gap(6).items_center().text_size(12).text_color(C.muted)
      .child(prog(p.program, 12, C.muted)).child(div().min_w(0).truncate().child(p.program?.name ?? "")))
    // Which Claude account this pane uses (hdw.js). It keeps its width: the labels before it give way first, and it
    // goes when there is no room for it.
    .when(!!acct && tagFits(w, acct.name, scrolled), el => el.child(h_flex().id(`tn-acct-${id}`).h(20).flex_none().max_w(120).px(8).items_center().rounded(10)
      .bg(alpha(ac, 0.16)).border(1).border_color(alpha(ac, 0.45)).text_size(11).font_medium().text_color(C.fg)
      .tooltip(`Claude account: ${acct.name}`).child(div().min_w(0).truncate().child(acct.name))))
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
