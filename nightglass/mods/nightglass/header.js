// nightglass: what the sidebar role polls and remembers for the rest of the window: the git change count (the
// dock's Changes button reads it), the Files / Changes panel per space, and the Claude usage parts of the dock.
import { seamDue } from "./seam.js";
import { div, image } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { run, props, focused, shared, setShared, exec } from "herdr";
import { spaces, panes, machines, layout } from "./live.js";
import { windowHidden, C, MONO, alpha, dur, ico, ring, level, findNode, stop, machineColor } from "./lib.js";
import { USAGE_MACHINE, USAGE_CMD, parseUsageJson, parseSpendJson, spendText, mkey, mname, onArg } from "./data.js";

export const CHANGES_KEY = "nightglass.changes"; // the focused space's git change count, { key, n }, read by the dock
const USAGE_KEY = "nightglass.usage";
const USAGE_W = 392;
const ROW_H = 54;
const usageHeight = (n) => Math.min(720, 24 + 18 + 16 + n * ROW_H + 34 + (n + 2) * 8);

// ---- pollers (called from timers, each with its own cx) ----
const place = (s) => {
  const tabs = new Set((s.tabs ?? []).map(t => t.id));
  return panes().find(p => tabs.has(p.tab) && p.cwd)?.cwd || s.folder;
};
// The key a change count belongs to: the focused space's machine and folder; null when there is none.
export function changesKey() {
  const f = focused();
  const sp = f && spaces().find(s => s.id === f.space);
  const cwd = sp && (f.cwd || place(sp));
  return sp && cwd ? { key: `${sp.machine}|${cwd}`, machine: sp.machine, cwd } : null;
}
// The shared value is { key, n }: readers show n only while its key is the focused space's current one.
export function pollChanges(view, cx) {
  if (windowHidden()) return; // paused while the window is hidden (callers: timers, init, focus changes)
  const cur = changesKey();
  view.chCur = cur?.key ?? null;
  // Nothing focused: clear the count, and forget the last poll so coming back to that folder polls at once.
  if (!cur) { view.chKey = null; if (shared(CHANGES_KEY)?.key != null) setShared(CHANGES_KEY, { key: null, n: 0 }); return; }
  const now = Date.now();
  if (view.chBusy || (cur.key === view.chKey && now - view.chAt < 10000)) return;
  view.chKey = cur.key; view.chAt = now; view.chBusy = true;
  cx.spawn(async (cx) => {
    let n = 0;
    try {
      const r = await exec("git", ["--no-optional-locks", "status", "--porcelain"], { cwd: cur.cwd, on: cur.machine });
      n = r.code === 0 ? r.stdout.split("\n").filter(Boolean).length : 0; // git failing counts as none
    } catch { n = 0; }
    view.chBusy = false;
    // The focus moved on while git ran: that answer is for another folder. Forget it, so coming back polls at once.
    if (view.chCur !== cur.key) { if (view.chKey === cur.key) view.chKey = null; return; }
    setShared(CHANGES_KEY, { key: cur.key, n });
    cx.notify();
  });
}
// Opt-in: the sidebar block's prop "usage" is a machine name, or true for this computer (USAGE_MACHINE); no prop, no polling and no usage UI.
// The title row (titlestats.js) goes by the same prop, read from the layout.
export function usageMachine() {
  const u = (props()?.role === "titlebar" ? findNode(layout(), "sidebar")?.content?.props : props())?.usage;
  if (u === true) return USAGE_MACHINE;
  return typeof u === "string" && u ? u : null;
}
// USAGE_CMD on the usage machine every 120 s (it calls the Claude and Codex usage endpoints), shared as parsed data.
export function pollUsage(view, cx) {
  if (windowHidden()) return; // paused while the window is hidden (callers: timers, init, focus changes)
  const um = view.usageM;
  if (!um || view.usageBusy) return;
  const m = machines().find(x => mkey(x.name) === um);
  if (!m || m.layout !== "ready") return;
  const now = Date.now(), cur = shared(USAGE_KEY);
  const wait = cur?.rows?.length ? 120000 : 20000;
  if (view.usageTried && now - view.usageTried < wait) return;
  view.usageTried = now; view.usageBusy = true;
  cx.spawn(async (cx) => {
    let rows = null, spend = null;
    try {
      const r = await exec("sh", ["-c", USAGE_CMD], { on: onArg(um), timeout: 60000 });
      if (r.code === 0) { rows = parseUsageJson(r.stdout); spend = parseSpendJson(r.stdout); }
    } catch { rows = null; }
    view.usageBusy = false;
    if (rows && rows.length) setShared(USAGE_KEY, { at: Date.now(), rows, spend, stale: false });
    else { const prev = shared(USAGE_KEY); if (prev && !prev.stale) setShared(USAGE_KEY, { ...prev, stale: true }); }
  });
}

// ---- Files / Changes panel, remembered per space (as dynamic-board does) ----
export function syncPanel(view, space, panel, body, enabled) {
  if (!space || !panel) return;
  let stored = {};
  try { stored = JSON.parse(localStorage.getItem("panels") ?? "{}"); } catch { stored = {}; }
  view.panels ??= stored;
  const now = panel.hidden ? null : body?.active ?? null;
  if (space.id !== view.panelSpace) {
    const first = view.panelSpace === undefined;
    view.panelSpace = space.id; view.panelPending = null;
    if (!(first && !(space.id in view.panels))) {
      const s = view.panels[space.id] ?? null, want = enabled.includes(s) ? s : null;
      if (want !== now) {
        view.panelPending = { want, until: Date.now() + 1000 };
        if (want) { run("layout.select", { stack: "panel-body", child: want }); run("layout.show", { id: "panel" }); }
        else run("layout.hide", { id: "panel" });
        return;
      }
    }
  }
  if (view.panelPending) {
    if (view.panelPending.want !== now && Date.now() < view.panelPending.until) return;
    view.panelPending = null;
  }
  if (view.panels[space.id] === now) return;
  view.panels[space.id] = now;
  try { localStorage.setItem("panels", JSON.stringify(view.panels)); } catch { /* storage unavailable */ }
}
// Opt-in: the sidebar block's prop "pane_tint" (0..1) gives the terminal cards (the tab block "main"'s pane frame and
// the side panel "panel-body") the active space's machine colour at that alpha. Every pane on screen is in the shown
// tab, so on one machine. Meant for glass layouts (a translucent frame over the blurred desktop). Written with
// `herdr-app do layout.set` only when the colour changes, which rewrites the layout file with the saved clicks.
export function syncPaneTint(view) {
  const a = props()?.pane_tint;
  if (typeof a !== "number" || !(a > 0)) return;
  const sp = spaces().find(s => s.active);
  if (!sp) return;
  const want = alpha(machineColor(mkey(sp.machine)), Math.min(1, a));
  const tree = layout();
  const pane = findNode(tree, "main")?.content?.pane, body = findNode(tree, "panel-body");
  const joined = findNode(tree, "joined"); // its card is the block itself (seam.js)
  const side = findNode(tree, "board-side"); // the agent's terminal in the Board (boardterm.js)
  if (!pane || (pane.background === want && (!joined || joined.background === want) && (!side || side.background === want) && (!body || body.background === want))) return;
  // A panel change syncPanels just queued isn't in layout() yet: sending this tree now would undo it. Wait it out.
  if (view.panelPending || seamDue()) return; // the same for the terminals block (seam.js)
  // Compared with the live tree each render (the file can change under it); one write per colour every 2 s at most.
  const now = Date.now();
  if (view.paneTint?.want === want && now - view.paneTint.at < 2000) return;
  view.paneTint = { want, at: now };
  const next = JSON.parse(JSON.stringify(tree));
  findNode(next, "main").content.pane.background = want;
  if (joined) findNode(next, "joined").background = want;
  if (side) findNode(next, "board-side").background = want;
  const nb = findNode(next, "panel-body");
  if (nb) nb.background = want;
  // Through the app's own CLI: run() refuses an argument nested more than 16 levels, and a layout tree is deeper.
  exec("sh", ["-c", 'h="$(command -v herdr-app || echo "$HOME/.local/bin/herdr-app")"; exec "$h" do layout.set "$1"', "sh", JSON.stringify({ layout: next })])
    .then(r => { if (r.code !== 0) view.paneTint = { want, at: now + 58000 }; }) // failing: try once a minute
    .catch(() => { view.paneTint = { want, at: now + 58000 }; });
}
// Called from the sidebar's render (one per window): keeps the panel as the shown space last had it.
export function syncPanels(view) {
  const root = layout();
  const panel = findNode(root, "panel"), body = findNode(root, "panel-body");
  if (panel && body) syncPanel(view, spaces().find(s => s.active), panel, body, ["files", "changes"]);
}

export const toolIcon = (tool, size) => image(`icons/${tool === "codex" ? "codex" : "claude"}.svg`).size(size).flex_none();
const UROW = 62; // one account row in the expanded usage list
export const resetIn = (at) => at ? dur(at * 1000 - Date.now()) : null;
export const ringColors = (u) => [level(u.week ?? 0, C.accent), level(u.five ?? 0, C.teal)];

// The last answer `u`, and its accounts by tool in `groups`; null with nothing to show.
export function usageData(um) {
  const u = um ? shared(USAGE_KEY) : null, rows = u?.rows ?? [];
  if (!rows.length || !machines().some(m => mkey(m.name) === um)) return null;
  const groups = [];
  for (const r of rows) {
    const tool = r.tool === "codex" ? "codex" : "claude";
    const g = groups.find(x => x.tool === tool) ?? (groups.push({ tool, rows: [] }), groups[groups.length - 1]);
    g.rows.push(r);
  }
  return { u, rows, groups };
}
// The month's API spend (only when the usage tool reports one), drawn as a bar.
export function usageSpend(u) {
  const s = u.spend;
  return s ? { label: s.label, pct: s.pct, text: spendText(s), stale: u.stale,
    tip: [`${s.label} spend this month`, s.scope, s.resetAt ? `resets in ${resetIn(s.resetAt)}` : "", s.note].filter(Boolean).join(" · ") } : null;
}

// ---- Claude usage (sidebar dock) ----
// Returns { head, panel } or null. head is the collapsed row: one pill per tool (icon + rings),
// stretched edge to edge. panel is the expanded content (legend, an account per row, collapse),
// null while collapsed; the dock draws it above the head.
export function usageParts(view) {
  const um = usageMachine(), data = usageData(um);
  if (!data) return null;
  const { u, rows, groups } = data;
  const openState = view.usageOpen ?? (view.usageOpen = (() => { try { return localStorage.getItem("usageOpen") === "1"; } catch { return false; } })());
  const toggle = (_e, cx) => {
    view.usageOpen = !openState;
    try { localStorage.setItem("usageOpen", view.usageOpen ? "1" : "0"); } catch { /* storage unavailable */ }
    cx.notify();
  };
  const age = u.at ? (Date.now() - u.at < 60000 ? `${Math.max(1, Math.round((Date.now() - u.at) / 1000))}s ago` : `${dur(Date.now() - u.at)} ago`) : "";
  // One well per tool, 34 high: its icon at the left, its rings at the right (22 px, 6 apart), as the design's widgets.
  // Laid out by flex alone (a measured width can disagree with the laid-out one under zoom, which clipped the last
  // well): a tool with one account gets a well just wide enough for its icon and ring; tools with several share
  // the rest.
  const RING = 22, GAP = 6;
  const fit = groups.every(g => g.rows.length === 1) ? [] : groups.filter(g => g.rows.length === 1);
  const ringOf = (r) => { const [wc, hc] = ringColors(r); return ring(RING, r.week, r.five, wc, hc); };
  const head = h_flex().id("tn-usage-head").w_full().h(34).flex_none().gap(GAP).items_center().cursor_pointer().on_mouse_down("left", stop).on_click(toggle)
    .opacity(u.stale ? 0.6 : 1)
    .tooltip(openState ? "" : `AI usage · ${rows.length} account${rows.length === 1 ? "" : "s"} · on ${mname(um)}`)
    .children(groups.map(g => h_flex().h(34).px(8).gap(8).items_center().rounded(10).bg(C.well).overflow_hidden()
      .when(fit.includes(g), el => el.flex_none())
      .when(!fit.includes(g), el => el.flex_1().min_w(0))
      .hover(s => s.bg(C.raisedHi))
      .child(toolIcon(g.tool, RING))
      .when(!fit.includes(g), el => el.child(div().flex_1().min_w(0).h(1)))
      .child(h_flex().flex_none().gap(GAP).items_center().children(g.rows.map(ringOf)))));
  const spend = usageSpend(u); // sidebar.js draws it as a bar under the wells
  if (!openState) return { head, spend, panel: null };
  const bar = (label, pct, reset) => h_flex().w_full().gap(6).items_center().font_family(MONO).text_size(10.5)
    .child(div().w(18).flex_none().text_color(C.muted).child(label))
    .child(div().flex_1().min_w(0).h(4).rounded(2).bg(C.raised).overflow_hidden()
      .when(pct != null, el => el.child(div().h(4).rounded(2).w(`${Math.max(2, Math.min(100, pct))}%`).bg(level(pct, label === "5h" ? C.teal : C.accent)))))
    .child(div().w(28).flex_none().text_right().text_color(pct == null ? C.muted : level(pct, C.muted)).child(pct == null ? "–" : `${Math.round(pct)}%`))
    .child(div().w(46).flex_none().text_right().whitespace_nowrap().text_color(C.muted).child(reset ?? ""));
  const row = (r) => {
    const hot = (r.week ?? 0) >= 85 || (r.five ?? 0) >= 85;
    const [wc, hc] = ringColors(r);
    return h_flex().w_full().h(UROW).flex_none().gap(10).px(8).items_center().rounded(10)
      .bg(hot ? alpha(C.red, 0.16) : C.well)
      .child(ring(30, r.week, r.five, wc, hc))
      .child(v_flex().flex_1().min_w(0).gap(3)
        .child(h_flex().gap(6).items_center().child(toolIcon(r.tool, 12)).child(div().text_size(12).font_semibold().text_color(C.fg).child(r.name))
          .child(div().font_family(MONO).text_size(10.5).text_color(C.muted).child(r.plan))
          .when(!!r.saved, el => el.child(div().font_family(MONO).text_size(10.5).text_color(C.amber).child(`saved ${dur(Date.now() - r.saved * 1000)}`))))
        .when(!!r.note, el => el.child(div().text_size(11).text_color(C.amber).truncate().child(r.note)))
        .when(!r.note, el => el.child(bar("wk", r.week, resetIn(r.weekAt))).child(bar("5h", r.five, resetIn(r.fiveAt)))));
  };
  // The expanded list is capped by the sidebar height (view.height) and scrolls past that.
  const cap = Math.max(120, Math.round((view.height ?? 600) * 0.55) - 130); // leaves the list box room
  // An explicit height (content, capped): a scroll area with only max_h takes all the room it may
  // and pushed the usage row and stats out of the widget box.
  const contentH = 16 + rows.length * UROW + 14 + (rows.length + 1) * 8;
  const panel = v_flex().id("tn-usage-panel").w_full().flex_none().h(Math.min(cap, contentH)).gap(8).overflow_y_scrollbar().opacity(u.stale ? 0.6 : 1)
    .child(h_flex().w_full().h(16).flex_none().gap(12).items_center().text_size(11).text_color(C.muted)
      .child(h_flex().gap(5).items_center().child(div().size(9).rounded(5).border(2).border_color(C.accent)).child(div().child("outer: week")))
      .child(h_flex().gap(5).items_center().child(div().size(5).rounded(3).bg(C.teal)).child(div().child("inner: 5-hour")))
      .child(div().flex_1())
      .child(div().flex_none().font_family(MONO).text_size(10.5).text_color(C.muted).child(u.stale ? `stale · ${age}` : age)))
    .children(rows.map(row))
    .child(h_flex().id("tn-usage-fold").w_full().h(14).flex_none().justify_center().items_center().rounded(7).cursor_pointer()
      .tooltip("Collapse").hover(s => s.bg(C.raised)).on_mouse_down("left", stop).on_click(toggle).child(ico("chevron-down", 12, C.muted)));
  return { head, spend, panel };
}
