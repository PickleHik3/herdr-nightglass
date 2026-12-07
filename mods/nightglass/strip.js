// nightglass: what the title bar holds besides its buttons (the tabs well and the attention chip), the pane
// header and the empty view (a machine with no spaces). header.js lays them out.
import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { run, openOverlay, panes, props, exec, shared, setShared, spaces, terminals } from "herdr";
import { C, MONO, CLEAR, alpha, mix, revealMotion, dur, ico, prog, mark, stop, nodePx, anchorBelowRight, setPressed, getPressed, machineColor } from "./lib.js";
import { snapshot, short, LOCAL, mArg, mname, mkey } from "./data.js";
import { boardPill, boardShown, boardEnabled, showTerminals } from "./board.js";
import { hdwColor } from "./hdw.js";

export const EMPTY_KEY = "nightglass.empty"; // machine key shown in the empty view, or null

// Agents that want you: waiting first, then finished; the most recent first within each.
const attention = (snap) => snap.rows.filter(r => r.agent && (r.kind === "waiting" || r.kind === "done"))
  .sort((a, b) => (a.kind === "waiting" ? 0 : 1) - (b.kind === "waiting" ? 0 : 1) || a.ms - b.ms);

function summary(snap) {
  const live = snap.rows.filter(r => r.kind !== "offline");
  const w = live.filter(r => r.kind === "working").length;
  const i = live.filter(r => r.kind === "idle").length;
  return `${w} working · ${i} idle`;
}

// The title bar's one attention chip, 28 high whatever it says (the bar never changes height). Calm: nothing
// needs you, with the working / idle counts. Otherwise the first agent by today's order (waiting first, then
// newest), by title and id; a small "+N" counts the others, since one chip can't list them. Click opens it.
// A narrower bar (header.js headerTier) drops the counts (tier 1), then the words: the calm chip is its icon, the
// other the agent's mark and id (tier 3); the tooltip says the rest.
export function attentionChip(snap, tier = 0) {
  const att = attention(snap);
  const base = h_flex().id("tn-chip").h(28).flex_none().max_w(340).gap(8).items_center().rounded(14)
    .on_mouse_down("left", stop);
  if (!att.length) {
    if (tier >= 3) return base.w(28).justify_center().bg(C.glass).border(1).border_color(C.rim)
      .tooltip(`Nothing needs you · ${summary(snap)}`).child(ico("check-circle", 14, C.green));
    return base.pl(10).pr(12).bg(C.glass).border(1).border_color(C.rim)
      .when(tier >= 1, el => el.tooltip(summary(snap)))
      .child(ico("check-circle", 14, C.green))
      .child(div().flex_none().whitespace_nowrap().text_size(12).text_color(C.fg).child("Nothing needs you"))
      .when(tier < 1, el => el.child(div().flex_none().whitespace_nowrap().font_family(MONO).text_size(10.5).text_color(C.muted).child(summary(snap))));
  }
  const r = att[0], more = att.length - 1;
  const waiting = r.kind === "waiting";
  const tint = waiting ? C.red : C.green;
  const tip = [tier >= 3 ? r.title : "", `${waiting ? "Waiting on you" : "Finished"} · ${r.machineName} › ${r.spaceName}`, r.report || r.program?.name || "",
    more > 0 ? `${more} more need${more === 1 ? "s" : ""} you` : ""].filter(Boolean).join("\n");
  return base.pl(10).pr(6).bg(alpha(tint, waiting ? 0.16 : 0.12)).border(1).border_color(alpha(tint, waiting ? 0.45 : 0.35))
    .cursor_pointer().hover(s => s.bg(alpha(tint, waiting ? 0.24 : 0.18)).border_color(alpha(tint, waiting ? 0.6 : 0.5)))
    .tooltip(tip)
    .on_click(() => { run("agent.focus", { terminal: r.address }); if (boardShown()) showTerminals(); })
    .child(waiting ? mark("waiting") : ico("check", 14, C.green))
    .when(tier < 3, el => el.child(div().min_w(0).flex_shrink(1).truncate().text_size(12).text_color(C.fg).child(r.title)))
    .child(div().flex_none().px(6).py(1).rounded(5).bg(waiting ? C.red : machineColor(r.machine)).font_family(MONO).text_size(10.5)
      .font_medium().text_color(C.ink).child(r.short))
    .when(more > 0, el => el.child(div().flex_none().font_family(MONO).text_size(10.5).text_color(C.muted).child(`+${more}`)));
}

// ---- tabs well: the Board pill, the shown space's tabs (Ctrl+Shift+T makes one) and "+" ----
const TAB_KIND = { blocked: "waiting", working: "working", done: "done", idle: "idle" };
// A tab nobody named is called by its position ("1", "2"): show what runs in it instead. The focused pane (else
// the first): the title its program set (Claude Code: the session title), else the program, else the folder.
function tabLabel(t) {
  if (t.named !== false && !/^\d+$/.test(String(t.name))) return t.name;
  const ps = panes().filter(p => p.tab === t.id && p.terminal);
  const p = ps.find(x => x.focused) ?? ps[0];
  if (!p) return t.name;
  const title = String(p.title ?? "").replace(/^[^\p{L}\p{N}~/.]+/u, "").trim(); // drop spinner / status glyphs
  const folder = p.cwd ? p.cwd.replace(/\/+$/, "").split("/").pop() || "/" : "";
  return title || p.program?.name || folder || t.name;
}
// A tab never shrinks below TAB_MIN: when they don't fit, the well scrolls. From tier 4 (header.js headerTier) the
// Board pill is its icon.
export const TAB_MIN = 104;
export function tabsWell(snap, tier = 0) {
  const sp = spaces().find(s => s.active);
  // While the board shows, no tab is the shown one, and picking any tab (the active one too) goes back to the terminals.
  const board = boardShown();
  const tab = (t) => {
    const on = t.active && !board;
    return h_flex().id(`tn-tab-${t.id}`).h(28).min_w(TAB_MIN).max_w(260).flex_shrink(1).pl(10).pr(6).gap(8).items_center().rounded(8)
      .bg(on ? C.raised : CLEAR)
      .when(on, el => el.shadow_md())
      .cursor_pointer().hover(s => s.bg(on ? C.raisedHi : C.raised))
      .on_click(() => { if (board) showTerminals(); if (!t.active) run("tab.select", { id: t.id }); })
      // Double-click renames the tab and right-click opens Herdr's tab menu (Rename, Close, ...), as Herdr's own tab bar does.
      .on_mouse_down("left", (e, cx) => { cx.stop_propagation(); if (e.click_count === 2) run("tab.rename", { id: t.id }); }) // the bar drags the window; a tab must not
      .on_mouse_down("right", (_e, cx) => { cx.stop_propagation(); openOverlay({ mod: "menu", kind: "popup", width: 200, props: { tab: "tab", target: { id: t.id, space: sp.id } } }); })
      // Middle click closes the tab, as in a browser (on release, like the close button's click).
      .on_mouse_up("middle", (_e, cx) => { cx.stop_propagation(); run("tab.close", { id: t.id }); })
      .child(mark(t.status ? TAB_KIND[t.status] ?? "idle" : "idle"))
      .child(div().min_w(0).truncate().text_size(12).when(on, el => el.font_medium()).text_color(on ? C.fg : C.muted).child(tabLabel(t)))
      .when(t.panes > 1, el => el.child(div().flex_none().font_family(MONO).text_size(10.5).text_color(C.muted).child(`×${t.panes}`)))
      // Close, always shown (muted; red under the pointer). It used to appear on hover by widening the tab, which
      // pushed "+" sideways under the pointer, so aiming at "+" closed a tab. Nothing in the bar moves on hover.
      // tab.close asks first when it would close the space's last tab.
      .child(h_flex().id(`tn-tab-xs-${t.id}`).w(18).h(18).flex_none().overflow_hidden().items_center()
        .child(h_flex().id(`tn-tab-x-${t.id}`).size(18).flex_none().justify_center().items_center()
          .rounded(5).cursor_pointer().hover(s => s.bg(alpha(C.red, 0.25))).tooltip("Close tab")
          .on_mouse_down("left", stop).on_click(() => run("tab.close", { id: t.id }))
          .child(ico("win-close", 9, C.muted))));
  };
  const tabs = (sp?.tabs ?? []).filter(t => !t.settled || t.active);
  return h_flex().id("tn-tabs").min_w(0).flex_shrink(1).h(30).p(2).gap(2).items_center().rounded(10).bg(C.well).overflow_x_scroll()
    .on_mouse_down("left", stop) // the bar drags the window from its empty areas, not from the well
    .when(boardEnabled(), el => el.child(boardPill(snap, tier >= 4)).child(div().w(1).h(16).flex_none().mx(3).bg(C.rim)))
    .children(tabs.map(tab))
    .child(h_flex().id("tn-tab-new").size(28).flex_none().justify_center().items_center().rounded(8)
      .cursor_pointer().hover(s => s.bg(C.raised)).tooltip("New tab")
      .on_click(() => run("tab.new", {})).child(ico("plus", 13, C.muted)));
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
