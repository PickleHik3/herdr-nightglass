// nightglass: what the sidebar role polls and remembers for the rest of the window: the git change count (the
// dock's Changes button reads it), the Files / Changes panel per space, and the Claude usage parts of the dock.
import { div, image } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { run, props, spaces, panes, machines, focused, layout, shared, setShared, exec } from "herdr";
import { windowHidden, C, MONO, CLEAR, alpha, mix, dur, ico, ring, level, findNode, stop, machineColor, glassOn, shownPalette } from "./lib.js";
import { USAGE_MACHINE, USAGE_CMD, parseUsageJson, mkey, mname, onArg } from "./data.js";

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
export function usageMachine() {
  const u = props()?.usage;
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
    let rows = null;
    try {
      const r = await exec("sh", ["-c", USAGE_CMD], { on: onArg(um), timeout: 60000 });
      if (r.code === 0) rows = parseUsageJson(r.stdout);
    } catch { rows = null; }
    view.usageBusy = false;
    if (rows && rows.length) setShared(USAGE_KEY, { at: Date.now(), rows, stale: false });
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
// ---- the look the mod writes into the layout: the `glass` switch and the `pane_tint` prop ----
// A layout option's `set` can't change the theme or the root's window_blur, and gives the same colour in both
// appearances, so the `glass` option declares only the switch and this writes the rest into the layout file with
// `herdr-app do layout.set`: window_blur, a clear window colour (the root's `colors.background`: the app paints it under
// the whole window), no terminal background, and fills for the appearance shown: a faint tint on the wall, a smoked
// sidebar, frosted terminal cards. The theme files stay the one solid pair.
// Opt-in pane_tint (a sidebar prop, 0..1): the terminal cards (the tab block "main"'s pane frame and the side panel
// "panel-body") take the active space's machine colour at that alpha. Every pane on screen is in the shown tab, so on
// one machine. Both write the same fields, so one writer does both.
const SOLID_KEY = "nightglass.solid"; // { [layout]: the fields as they were before glass went on }
// The fields written, each with its value in the shipped layout (what glass going off puts back when nothing was saved).
// undefined = the key is absent.
const FIELDS = {
  blur: [t => t, "window_blur", undefined],
  clear: [t => t.colors, "background", undefined],
  ground: [t => t, "background", "canvas"],
  opacity: [t => t, "terminal_opacity", 0.82],
  wall: [t => findNode(t, "wall"), "background", "canvas"],
  side: [t => findNode(t, "sidebar"), "background", undefined],
  sideRadius: [t => findNode(t, "sidebar"), "radius", undefined],
  frame: [t => findNode(t, "main")?.content?.pane, "background", "surface"],
  body: [t => findNode(t, "panel-body"), "background", "surface"],
};
const read = (tree, k) => { const [at, key] = FIELDS[k]; return at(tree)?.[key]; };
function write(tree, k, v) {
  const [at, key] = FIELDS[k];
  if (k === "clear" && !tree.colors) { if (v === undefined) return; tree.colors = {}; }
  const o = at(tree);
  if (!o) return;
  if (v === undefined || v === null) delete o[key]; else o[key] = v;
  if (k === "clear" && Object.keys(tree.colors).length === 0) delete tree.colors;
}
// Glass in the appearance shown. Dark: a faint wall, a smoked sidebar and a cool light frost on the cards (on a dark
// desktop a darkening tint reads as solid black). Light: thicker milky fills, so dark text keeps its contrast.
function glassLook(tint) {
  const p = shownPalette(), light = !!p.light;
  const card = light ? alpha(p.pane, 0.78) : "#9db8ff1f";
  return {
    blur: true, clear: CLEAR, ground: CLEAR, opacity: 0,
    wall: alpha(p.canvas, light ? 0.30 : 0.15), side: alpha(p.chrome, light ? 0.72 : 0.55), sideRadius: 16,
    frame: tint ? (light ? alpha(mix(tint.c, p.pane, tint.a), 0.78) : alpha(tint.c, tint.a)) : card,
    body: tint ? (light ? alpha(mix(tint.c, p.pane, tint.a), 0.78) : alpha(tint.c, tint.a)) : card,
  };
}
// Called from the sidebar's render (one per window). Writes only when a field differs from the live tree.
export function syncLook(view) {
  const tree = layout();
  if (!tree || !findNode(tree, "main")?.content?.pane) return;
  const name = shared("layout") ?? "nightglass";
  const a = props()?.pane_tint;
  const sp = typeof a === "number" && a > 0 ? spaces().find(s => s.active) : null;
  const tint = sp ? { c: machineColor(mkey(sp.machine)), a: Math.min(1, a) } : null;
  const glass = glassOn(), applied = tree.window_blur === true;
  let want;
  if (glass) want = glassLook(tint);
  else if (applied) {
    // Glass went off: put back what the fields were (or the shipped layout's values).
    const saved = shared(SOLID_KEY)?.[name] ?? {};
    want = Object.fromEntries(Object.keys(FIELDS).map(k => [k, k in saved ? saved[k] ?? undefined : FIELDS[k][2]]));
  } else want = {};
  if (tint && !glass) { const c = alpha(tint.c, tint.a); want.frame = c; want.body = c; }
  const diff = Object.keys(want).filter(k => read(tree, k) !== want[k] && !(k === "body" && !findNode(tree, "panel-body")));
  if (!diff.length) return;
  // A panel change syncPanels just queued isn't in layout() yet: sending this tree now would undo it. Wait it out.
  if (view.panelPending) return;
  // Compared with the live tree each render (the file can change under it); one write per look every 2 s at most.
  const key = JSON.stringify(want), now = Date.now();
  if (view.look?.key === key && now - view.look.at < 2000) return;
  view.look = { key, at: now };
  if (glass && !applied) {
    // Glass going on: remember the solid fields, to put them back when it goes off.
    // Numbers come back as f32 (0.82 reads 0.8199999928474426): round them.
    const keep = Object.fromEntries(Object.keys(FIELDS).map(k => { const v = read(tree, k); return [k, typeof v === "number" ? Math.round(v * 1000) / 1000 : v ?? null]; }));
    setShared(SOLID_KEY, { ...(shared(SOLID_KEY) ?? {}), [name]: keep });
  }
  const next = JSON.parse(JSON.stringify(tree));
  for (const k of Object.keys(want)) write(next, k, want[k]);
  // Through the app's own CLI: run() refuses an argument nested more than 16 levels, and a layout tree is deeper.
  exec("sh", ["-c", 'h="$(command -v herdr-app || echo "$HOME/.local/bin/herdr-app")"; exec "$h" do layout.set "$1"', "sh", JSON.stringify({ layout: next })])
    .then(r => { if (r.code !== 0) view.look = { key, at: now + 58000 }; }) // failing: try once a minute
    .catch(() => { view.look = { key, at: now + 58000 }; });
}
// Called from the sidebar's render (one per window): keeps the panel as the shown space last had it.
export function syncPanels(view) {
  const root = layout();
  const panel = findNode(root, "panel"), body = findNode(root, "panel-body");
  if (panel && body) syncPanel(view, spaces().find(s => s.active), panel, body, ["files", "changes"]);
}

const toolIcon = (tool, size) => image(`icons/${tool === "codex" ? "codex" : "claude"}.svg`).size(size).flex_none();
const UROW = 62; // one account row in the expanded usage list
const resetIn = (at) => at ? dur(at * 1000 - Date.now()) : null;
const ringColors = (u) => [level(u.week ?? 0, C.accent), level(u.five ?? 0, C.teal)];

// ---- Claude usage (sidebar dock) ----
// Returns { head, panel } or null. head is the collapsed row: one pill per tool (icon + rings),
// stretched edge to edge. panel is the expanded content (legend, an account per row, collapse),
// null while collapsed; the dock draws it above the head.
export function usageParts(view) {
  const um = usageMachine();
  if (!um) return null;
  const u = shared(USAGE_KEY);
  const rows = u?.rows ?? [];
  if (!rows.length || !machines().some(m => mkey(m.name) === um)) return null;
  const openState = view.usageOpen ?? (view.usageOpen = (() => { try { return localStorage.getItem("usageOpen") === "1"; } catch { return false; } })());
  const toggle = (_e, cx) => {
    view.usageOpen = !openState;
    try { localStorage.setItem("usageOpen", view.usageOpen ? "1" : "0"); } catch { /* storage unavailable */ }
    cx.notify();
  };
  const age = u.at ? (Date.now() - u.at < 60000 ? `${Math.max(1, Math.round((Date.now() - u.at) / 1000))}s ago` : `${dur(Date.now() - u.at)} ago`) : "";
  const groups = [];
  for (const r of rows) {
    const tool = r.tool === "codex" ? "codex" : "claude";
    const g = groups.find(x => x.tool === tool) ?? (groups.push({ tool, rows: [] }), groups[groups.length - 1]);
    g.rows.push(r);
  }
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
  if (!openState) return { head, panel: null };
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
  return { head, panel };
}
