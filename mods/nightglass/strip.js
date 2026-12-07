// nightglass: the pane header (with the Files / Changes toggles of the focused pane), the empty view (a machine
// with no spaces) and the attention list the sidebar's chip reads.
import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { run, openOverlay, panes, props, exec, shared, setShared, terminals, layout } from "herdr";
import { C, MONO, CLEAR, alpha, mix, ico, prog, mark, stop, findNode, anchorBelowRight, setPressed, getPressed, machineColor } from "./lib.js";
import { snapshot, short, LOCAL, mArg, mname } from "./data.js";
import { CHANGES_KEY } from "./header.js";
import { hdwColor } from "./hdw.js";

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

// The Files / Changes toggles of the focused pane's header. The panel is one per window (layout node "panel"); the
// sidebar role keeps it per space (header.js syncPanels) and counts the git changes (CHANGES_KEY).
function panelToggles() {
  const root = layout();
  const panel = findNode(root, "panel"), body = findNode(root, "panel-body");
  if (!panel || !body) return [];
  const changes = Number(shared(CHANGES_KEY)) || 0;
  const btn = (id, label, icon, extra) => {
    const on = !panel.hidden && body.active === id;
    return h_flex().id(`tn-panel-${id}`).h(26).px(extra ? 7 : 0).min_w(26).gap(5).flex_none().justify_center().items_center().rounded(8)
      .bg(on ? C.raised : CLEAR).cursor_pointer().hover(s => s.bg(on ? C.raisedHi : C.raised)).tooltip(label)
      .on_mouse_down("left", stop)
      .on_click(() => {
        if (on) run("layout.hide", { id: "panel" });
        else { run("layout.select", { stack: "panel-body", child: id }); run("layout.show", { id: "panel" }); }
      })
      .child(ico(icon, 13, on ? C.fg : C.muted))
      .when(!!extra, el => el.child(div().font_family(MONO).text_size(10.5).text_color(C.amber).child(extra)));
  };
  return [btn("files", "Files", "file"), btn("changes", "Changes", "changes", changes > 0 ? `+${changes}` : "")];
}

// ---- pane header ----
export function renderPane() {
  const id = props()?.pane;
  const p = panes().find(x => x.pane === id);
  const root = h_flex().id(`tn-pane-${id}`).size_full().pl(14).pr(10).gap(10).items_center().rounded_t(12).overflow_hidden()
    .bg(C.glassSolid).border_b(1).border_color(C.rim);
  if (!p) return root;
  if (!p.terminal) {
    return root.child(div().flex_1().min_w(0).truncate().text_size(12).font_semibold().text_color(C.fg).child((typeof p.name === "string" && p.name.trim()) || p.title || p.mod || "Mod"));
  }
  const addr = short(p.terminal);
  // The pane's machine, through the snapshot row of its terminal (local when unknown).
  const mk = snapshot().rows.find(r => r.address === p.terminal)?.machine ?? LOCAL;
  const mc = machineColor(mk);
  const hc = hdwColor(p, terminals()); // account colour of an hdw worker (hdw.js): chip and header rule; null leaves the pane as it was
  const kind = p.status === "blocked" ? "waiting" : p.status ?? (p.program?.shell === false ? "working" : "idle");
  // A name given with pane.rename (herdr-app 0.1.17; null or absent otherwise) replaces the folder text.
  const named = typeof p.name === "string" && p.name.trim() ? p.name.trim() : null;
  const folder = p.cwd ? p.cwd.replace(/^\/(?:home|Users)\/[^/]+/, "~").replace(/\/+$/, "") : "";
  return root
    .when(!!hc, el => el.bg(mix(hc, C.glassSolid, 0.14)).border_b(2).border_color(hc))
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
    .child(div().min_w(0).flex_shrink(1).truncate().text_size(12).font_semibold().text_color(C.fg).child(named || folder || p.title || p.program?.name || addr))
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
    .when(!!p.focused, el => el.child(h_flex().flex_none().gap(2).items_center().children(panelToggles())))
    .child(h_flex().id(`tn-opts-${id}`).size(26).flex_none().justify_center().items_center().rounded(8).cursor_pointer()
      .hover(s => s.bg(C.raised)).tooltip("Pane options")
      .on_mouse_down("left", (e, cx) => { cx.stop_propagation(); setPressed(anchorBelowRight(e, 220)); })
      .on_click(() => openOverlay({ mod: "menu", kind: "popup", width: 220, height: 300, at: getPressed(),
        props: { tab: "pane", target: { pane: p.pane, terminal: p.terminal } } }))
      .child(ico("dots", 14, C.muted)));
}

// ---- empty view: a machine with no spaces, shown in the main stack instead of the terminals ----
export function renderEmpty() {
  const snap = snapshot();
  const key = shared(EMPTY_KEY);
  const m = key && snap.mBy.get(key);
  const name = m?.name ?? "this machine";
  const back = () => { setShared(EMPTY_KEY, null); run("layout.select", { stack: "main-stack", child: "main" }); };
  return v_flex().id("tn-empty").size_full().bg(C.glassSolid).border(1).border_color(C.rim).rounded(12).items_center().justify_center().gap(14)
    .child(h_flex().size(56).rounded(14).justify_center().items_center().bg(C.raised)
      .child(ico(m?.offline ? "wifi-off" : key === LOCAL ? "monitor" : "server", 26, m?.offline ? C.amber : machineColor(key))))
    .child(div().text_size(15).font_semibold().text_color(C.fg).child(m?.offline ? `${name} is unreachable` : `No spaces on ${name}`))
    .child(div().text_color(C.muted).child(m?.offline ? "Its spaces come back when it reconnects." : "Start a terminal or an agent there."))
    .when(!m?.offline, el => el.child(h_flex().id("tn-empty-new").mt(4).h(34).px(14).gap(8).items_center().rounded(9)
      .bg(C.raised).text_color(C.fg).font_medium().cursor_pointer().hover(s => s.bg(C.raisedHi))
      .on_click(() => { run("space.new", { machine: mArg(key) }); back(); })
      .child(ico("folder", 14, C.muted)).child(div().child(`New space on ${name}`))));
}
