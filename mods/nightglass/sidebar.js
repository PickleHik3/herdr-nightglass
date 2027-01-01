// nightglass: the sidebar (expanded and rail), its New popup and the rail's spaces popup.
import { div, image } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { run, openOverlay, closeOverlay, setAgentOrder, props, focused, shared, setShared, knownAgents, window } from "herdr";
import { spaces, settings, layout, panes } from "./live.js";
import { C, M, MONO, CLEAR, alpha, mix, nearBlack, darkOf, lightOf, revealMotion, dur, ico, prog, mark, level, stop, nodePx, findNode,
  anchorBelow, anchorRight, setPressed, getPressed, bindingOf, machineColor, machineGlyph, COLORS_KEY,
  shownPalette, paletteSwatches, pickOf, over } from "./lib.js";
import { snapshot, LOCAL, ALL, mkey, mArg, onArg, lastSeen, upText, statsMachine, paneTitle } from "./data.js";
import { usageParts, syncPanels, syncPaneTint, changesKey, CHANGES_KEY } from "./header.js";
import { boardShown, boardEnabled, showBoard, showTerminals } from "./board.js";
import { attention, summary, EMPTY_KEY } from "./strip.js";
import { windowButtons } from "./winbuttons.js";
import { syncSeam } from "./seam.js";
import { EMU_LIVE_KEY, emuLive } from "./emu.js";
import { DEVICES_KEY } from "./leases.js";
import { heldBy, isUnused } from "./devices.js";
import { devicesBtn } from "./deviceui.js";
import { requestClose, openPaneMenu } from "./closeask.js";

const MOD = "nightglass";

// ---- acting on a row ----
// The terminals back on screen: from the board or the empty view (a machine with no spaces).
function showMain() {
  if (shared(EMPTY_KEY) != null) setShared(EMPTY_KEY, null);
  showTerminals();
}
export function focusRow(r) {
  if (boardShown()) showTerminals(); // picking a terminal leaves the board for it
  if (r.agent) return run("agent.focus", { terminal: r.address });
  if (!r.spaceActive) run("space.select", { id: r.space });
  if (!r.spaceActive || !r.tabActive) run("tab.select", { id: r.tab });
  run("pane.focus", { terminal: r.address });
}

// ---- agents a machine can start (cached per machine; popups are separate copies, so also via shared) ----
const agentCache = new Map();
const cachedAgents = (key) => agentCache.get(key) ?? shared("new-menu.agents")?.[mArg(key)] ?? [];
const storeAgents = (key, list) => {
  agentCache.set(key, list);
  setShared("new-menu.agents", { ...(shared("new-menu.agents") ?? {}), [mArg(key)]: list });
};
export function loadAgents(view, key, cx) {
  view.agents = cachedAgents(key);
  view.agentsFailed = false;
  cx.spawn(async (cx) => {
    try {
      const list = await knownAgents({ on: onArg(key) });
      storeAgents(key, list); view.agents = list; view.agentsFailed = false;
    } catch { view.agentsFailed = true; }
    cx.notify();
  });
}
// Warm every connected machine's list so the Agent flyout is usually instant.
export function prefetchAgents(cx) {
  for (const m of snapshot().machines) {
    if (m.offline) continue;
    cx.spawn(async () => {
      try { storeAgents(m.key, await knownAgents({ on: onArg(m.key) })); } catch { /* the flyout reports it */ }
    });
  }
}

// ---- popup sizes: New (every connected machine, each with its create options) and its Agent flyout ----
const NM_W = 260, NM_HEAD = 26, NM_ROW = 30, NM_SEP = 9, NM_PAD = 12;
const FLY_W = 220, FLY_MAX = 8;
const flyHeight = (n) => NM_PAD + Math.min(FLY_MAX, Math.max(1, n)) * NM_ROW;
// Where "New terminal tab" goes on a machine: the focused space if it is there, else the last visited, else the first.
function targetSpace(snap, key, last) {
  const mine = snap.spaces.filter(s => s.machine === key);
  const f = snap.foc?.space;
  return (mine.find(s => s.id === f) ?? mine.find(s => s.id === last?.[key]) ?? mine[0])?.id ?? null;
}
const menuMachines = (snap) => snap.machines.filter(m => !m.offline);
function newMenuHeight(snap, last) {
  const ms = menuMachines(snap);
  const rows = ms.reduce((n, m) => n + 2 + (targetSpace(snap, m.key, last) ? 1 : 0), 0);
  return NM_PAD + ms.length * NM_HEAD + rows * NM_ROW + Math.max(0, ms.length - 1) * NM_SEP;
}

export function openNewMenu(snap, last) {
  const h = Math.min(640, Math.max(NM_PAD + NM_ROW, newMenuHeight(snap, last)));
  openOverlay({ mod: MOD, kind: "popup", frame: "none", width: NM_W, height: h, at: getPressed(), props: { role: "newmenu", h, last } });
}

// ---- shared pieces ----
const iconBtn = (id, name, size, color, bg, tip, w, h, onPress) => h_flex().id(id).w(w).h(h).flex_none().justify_center().items_center().rounded(9)
  .bg(bg).cursor_pointer().hover(s => s.bg(C.raisedHi)).tooltip(tip)
  .on_mouse_down("left", (e, cx) => { cx.stop_propagation(); setPressed(anchorBelow(e)); })
  .on_click((e, cx) => onPress(e, cx))
  .child(ico(name, size, color));

// The corner light of a machine tile / rail button.
function light(m, top, right) {
  const slot = h_flex().absolute().top(top).right(right);
  if (m.light === "offline") return slot.child(ico("wifi-off", 11, C.amber));
  if (!m.light) return null;
  return slot.child(mark(m.light));
}
const machineIcon = (m, size, color) => ico(m.key === LOCAL ? "monitor" : "server", size, color);
// Right-click on a machine opens the color picker.
const pickColor = (m) => (_e, cx) => {
  cx.stop_propagation();
  openOverlay({ mod: MOD, kind: "popup", frame: "none", width: 252, height: colorsHeight(), at: "pointer", props: { role: "colors", machine: m.key, name: m.name } });
};
// The most urgent light over all machines; offline only counts when every machine is offline.
function allLight(snap) {
  const lights = snap.machines.map(m => m.light);
  for (const k of ["waiting", "working", "idle"]) if (lights.includes(k)) return k;
  return lights.length && lights.every(l => l === "offline") ? "offline" : null;
}

// ---- capsules ----
// Hover close: a full-height button laid over the right end of a relative() row. It fades in place (opacity
// only, no delay) while what it covers fades out (fadeUnder), so nothing moves under the pointer. Hidden, it
// takes no presses: they go to the row. Shown, it stops the press so the row isn't picked.
// White mark on a strong red fill: a red mark on a faint red fill vanished on a red-tinted row.
// view: records which close button is under the pointer (view.xHover), so its row can drop its own tooltip there.
const closeSlot = (id, shown, radius, tip, act, view) => h_flex().id(id).absolute().top(0).right(0).w(30).h_full()
  .justify_center().items_center().rounded_r(radius).bg(alpha(C.red, 0.62))
  .when(!!view, el => el.on_hover((h, cx) => {
    const v = h ? id : view.xHover === id ? null : view.xHover;
    if (v !== view.xHover) { view.xHover = v; cx.notify(); }
  }))
  .opacity(shown ? 1 : 0).transition("opacity", revealMotion(shown))
  .when(shown, el => el.hover(s => s.bg(alpha(C.red, 0.85))).cursor_pointer().tooltip(tip)
    .on_mouse_down("left", stop).on_click((_e, cx) => { cx.stop_propagation(); act(); }))
  .child(ico("win-close", 10, "#ffffff"));
// The "+" (new terminal tab) beside the close slot: the same fade, solid (`base`, the capsule's own colour flattened
// onto what is under it) so the name doesn't show through it. On glass a frost fill would stack on the band's and let
// the name show, so the slot is smoked instead: the canvas colour at 85%, a dark button beside the red one.
const plusSlot = (id, shown, tip, act, base) => h_flex().id(id).absolute().top(0).right(30).w(28).h_full()
  .justify_center().items_center().bg(C.frost ? alpha(C.wall, 0.85) : base)
  .opacity(shown ? 1 : 0).transition("opacity", revealMotion(shown))
  .when(shown, el => el.hover(s => s.bg(C.frost ? alpha(mix("#ffffff", C.wall, 0.16), 0.9) : over(C.raisedHi, base))).cursor_pointer().tooltip(tip)
    .on_mouse_down("left", stop).on_click((_e, cx) => { cx.stop_propagation(); act(); }))
  .child(ico("plus", 12, C.muted));
// What the close button covers fades out under it on the same clock.
const fadeUnder = (el, shown) => el.opacity(shown ? 0 : 1).transition("opacity", revealMotion(!shown));

function rowEl(view, r, compact, onPick) {
  const hover = view.hover === r.address;
  const waiting = r.kind === "waiting";
  const mc = machineColor(r.machine);
  // Focused row: solid machine color, dark-of-hue text. No outline (the card holds the stack's one).
  const t1 = nearBlack(mc), t2 = darkOf(mc);
  // The "now" line shows only on the focused and waiting rows; elsewhere it is the row's tooltip. Hover never
  // changes a row's height, so the rows below never move under the pointer.
  const showNow = !compact && !!r.now && (r.focused || waiting);
  const closable = !compact && r.kind !== "offline";
  const held = heldBy(shared(DEVICES_KEY), r.address);
  const h = showNow ? 44 : 30; // design: 44 with the "now" line, 30 without
  return h_flex().id(`tn-row-${r.address}`).w_full().min_w(0).h(h).flex_none().relative().items_stretch().rounded(6).overflow_hidden()
    .bg(r.focused ? mc : waiting ? alpha(C.red, 0.2) : CLEAR).cursor_pointer().text_size(12).text_color(r.focused ? t1 : C.muted)
    // its folder as the tooltip, except over its close button (that one says "Close terminal")
    .when(!compact && !showNow && !!r.now && view.xHover !== `tn-row-x-${r.address}`, el => el.tooltip(r.now))
    .when(r.focused, el => el.shadow_md())
    .hover(s => s.bg(r.focused ? mc : waiting ? alpha(C.red, 0.28) : C.raised))
    .on_hover((hv, cx) => { if (hv) view.hover = r.address; else if (view.hover === r.address) view.hover = null; cx.notify(); })
    .on_mouse_down("left", stop).on_click((_e, cx) => { cx.stop_propagation(); onPick?.(); focusRow(r); })
    // Right-click opens the menu of the pane header's "⋯" (Rename, Split, Close pane, ...) for the row's pane: a row is a
    // pane, and its Rename sets the pane's name, the one both places show (a tab's name shows in neither).
    .on_mouse_down("right", (_e, cx) => {
      cx.stop_propagation();
      openPaneMenu({ pane: r.pane, terminal: r.address });
    })
    .child(v_flex().flex_1().min_w(0).pl(8).pr(5).py(3).gap(1).justify_center()
    .child(h_flex().w_full().h(20).gap(8).items_center()
      .child(mark(r.kind))
      .child(prog(r.program, 12, r.focused ? t2 : C.muted))
      .child(div().flex_1().min_w(0).truncate().text_size(12).text_color(r.focused ? t1 : C.fg).when(r.focused, el => el.font_semibold()).child(r.title))
      // The Android devices this agent has leased, or the other views it shows (devices.js; until that is read, emu.js's
      // list of live ones): a phone or a monitor, with their number from two on, amber while one of them is not in use.
      .when(held.length > 0 || emuLive(shared(EMU_LIVE_KEY), r.address), el => {
        const color = r.focused ? t2 : held.some(isUnused) ? C.amber : C.teal;
        return el.child(h_flex().flex_none().gap(1).items_center().child(ico(held.length && held.every(d => d.view) ? "monitor" : "phone", 12, color))
          .when(held.length > 1, e => e.child(div().font_family(MONO).text_size(10.5).text_color(color).child(String(held.length)))));
      })
      .child(div().flex_none().font_family(MONO).text_size(10.5).text_color(r.focused ? t2 : C.muted).child(r.kind === "offline" ? "" : dur(r.ms)))
      .child(fadeUnder(h_flex().id(`tn-row-c-${r.address}`).flex_none().h(18).px(6).rounded(5).items_center().font_family(MONO).text_size(10.5)
        .bg(r.focused ? t1 : C.raised).text_color(r.focused ? lightOf(mc) : C.muted).child(r.short), closable && hover)))
    .when(showNow, el => el.child(div().pl(18).w_full().min_w(0).h(16).overflow_hidden()
      .child(div().w_full().truncate().font_family(MONO).text_size(10.5).text_color(r.focused ? t2 : waiting ? C.red : C.dim).child(r.now)))))
    .when(closable, el => el.child(closeSlot(`tn-row-x-${r.address}`, hover, 6, "Close terminal",
      () => requestClose(r.pane ? { pane: r.pane } : { terminal: r.address }), view)));
}

const STAT_TEXT_W = 92; // design: 92; fits "15.4 / 63 GB", "881 GB free", "58% · 12c" in 10.5 px mono

// A split tab (more than one pane, of any kind: an agent beside its emulator dock counts): its terminal rows in one
// magenta-outlined box under a split icon and "N panes", so a split reads apart from the one-pane tabs around it.
const SPLIT_LABEL = 18; // design: 18 px label row; the box adds 1 px border, 2 px padding below and 3 px margin each side
function splitBox(view, g, compact, onPick) {
  const sc = C.split;
  return v_flex().id(`tn-split-${g.tab}`).w_full().flex_none().my(3).rounded(8).border(1).border_color(alpha(sc, 0.5))
    .bg(alpha(sc, 0.08)).px(2).pb(2).gap(1)
    .child(h_flex().w_full().h(SPLIT_LABEL).flex_none().pl(6).gap(6).items_center()
      .child(ico("split", 12, C.splitText))
      .child(div().text_size(10.5).font_medium().text_color(C.splitText).child(`${g.panes} panes`)))
    .children(g.rows.map(r => rowEl(view, r, compact, onPick)));
}
// The space's terminal rows, one group per tab (data.js lists a tab's panes together, tabs in order), each with the
// number of panes its tab holds and whether that makes it a split.
function tabGroups(sp) {
  const count = new Map();
  for (const p of panes()) count.set(p.tab, (count.get(p.tab) ?? 0) + 1);
  const groups = [];
  for (const r of sp.rows) {
    const g = groups[groups.length - 1];
    if (g && g.tab === r.tab) g.rows.push(r); else groups.push({ tab: r.tab, rows: [r] });
  }
  for (const g of groups) { g.panes = Math.max(g.rows.length, count.get(g.tab) ?? 0); g.split = g.panes > 1; }
  return groups;
}

const SPACE_HEAD = 34; // design: 34 px header band

// `under`: the opaque colour behind the capsule (the machine card's tint flattened on the sidebar or popup).
// The space's name sits on a header band a step lighter than the body, 14 px bold behind a solid initial chip, so it
// reads as the title of the tabs under it; the capsule has a grey rim (red or green when an agent wants you).
function capsule(view, sp, m, compact, onPick, under) {
  const chars = [...(sp.name || "?").trim()];
  const initial = (chars[0] ?? "?").toUpperCase();
  const oneChar = chars.length <= 1; // the chip would repeat the name: it shows a folder instead
  const seenAt = lastSeen(m.key);
  const hover = view.spHover === sp.id;
  // A space with a terminal waiting on you turns red; one with an unseen finished agent, green.
  const wants = sp.rows.some(r => r.kind === "waiting") ? C.red : sp.rows.some(r => r.kind === "done") ? C.green : null;
  const strong = wants === C.red;
  const rows = [...tabGroups(sp).map(g => g.split ? splitBox(view, g, compact, onPick) : rowEl(view, g.rows[0], compact, onPick)),
    ...(m.offline ? [] : modTabs(sp).map(t => modTabRow(view, sp, t, onPick)))];
  const base = C.frost ? (wants ? alpha(wants, strong ? 0.20 : 0.13) : C.frostBody) : over(wants ? alpha(wants, strong ? 0.16 : 0.10) : C.raised, under);
  const band = C.frost ? C.frostBand : over(C.raisedHi, base);
  // The branch on the band: muted text alone fell to about 3:1 there; 45% toward the text colour keeps about 5:1.
  const branchTone = mix(C.fg, C.muted, 0.45);
  return v_flex().id(`tn-sp-${sp.id}`).w_full().flex_none().rounded(9).overflow_hidden().bg(base)
    .border(1).border_color(wants ? alpha(wants, strong ? 0.45 : 0.35) : C.frost ? C.frostRim : C.rim).when(strong, e => e.shadow_md())
    .child(h_flex().id(`tn-sph-${sp.id}`).w_full().h(SPACE_HEAD).flex_none().relative().items_stretch().rounded_t(8).when(rows.length === 0, e => e.rounded_b(8)).bg(band)
      .on_hover((h, cx) => { const id = h ? sp.id : view.spHover === sp.id ? null : view.spHover; if (id !== view.spHover) { view.spHover = id; cx.notify(); } })
      .child(h_flex().flex_1().min_w(0).gap(9).pl(6).pr(9).items_center()
      .child(h_flex().size(22).flex_none().rounded(6).justify_center().items_center().bg(C.fg)
        .text_color(C.wall).text_size(12).font_weight(800).child(oneChar ? ico("folder", 12, C.wall) : initial))
      // The name comes first: it takes its full width when it fits; the branch starts at zero and grows into what is
      // left (right-aligned; the branch name up to 81 px), so it truncates first, down to its icon (15 px: icon and gap), before the name does.
      .child(div().flex_grow(0).flex_shrink(1).min_w(0).truncate().text_size(14).font_bold().text_color(C.fg).child(sp.name))
      .when(!m.offline && !!sp.branch, el => el.child(fadeUnder(h_flex().id(`tn-spb-${sp.id}`).flex_basis(0).flex_grow(1).flex_shrink(0).min_w(15).justify_end().gap(4).items_center()
        .child(ico("branch", 11, branchTone))
        .child(div().min_w(0).max_w(81).truncate().font_family(MONO).text_size(10.5).text_color(branchTone).child(sp.branch)), hover)))
      .when(m.offline, el => el.child(div().flex_none().ml_auto().font_family(MONO).text_size(10.5).text_color(C.amber).whitespace_nowrap()
        .child(seenAt ? `last seen ${dur(Date.now() - seenAt)}` : "offline"))))
      // space.close asks first, so a stray click can't take a whole space.
      .when(!m.offline, el => el.child(plusSlot(`tn-sp-n-${sp.id}`, hover, "New terminal tab", () => {
        if (!sp.active) run("space.select", { id: sp.id });
        run("tab.new", { space: sp.id });
        showMain(); // from the board or the empty view too, whether or not the space was the active one
        onPick?.();
      }, band)))
      // Rounded like the band's corners it sits in: the top-right one, and the bottom-right when no rows follow.
      .when(!m.offline, el => el.child(closeSlot(`tn-sp-x-${sp.id}`, hover, 0, "Close space", () => run("space.close", { id: sp.id }))
        .rounded_tr(8).when(rows.length === 0, e => e.rounded_br(8)))))
    .when(rows.length > 0, el => el.child(v_flex().w_full().min_w(0).p(3).pt(4).gap(1).children(rows)));
}

// Tabs with no terminal (a mod's tab: Files, a browser, ...) get a row of their own: a lone pane's title and menu, as a
// terminal's row has (its header says and renames the same); with several panes the tab's name and menu.
function modTabs(sp) {
  const withTerm = new Set(panes().filter(p => p.terminal).map(p => p.tab));
  const tabs = spaces().find(s => s.id === sp.id)?.tabs ?? [];
  return tabs.filter(t => (!t.settled || t.active) && !withTerm.has(t.id));
}
function modTabRow(view, sp, t, onPick) {
  const on = !!(t.active && sp.active);
  const own = panes().filter(p => p.tab === t.id), pane = own.length === 1 ? own[0] : null;
  return h_flex().id(`tn-tab-${t.id}`).w_full().min_w(0).h(30).flex_none().px(8).gap(8).items_center().rounded(6)
    .bg(on ? C.raisedHi : CLEAR).cursor_pointer().text_size(12).text_color(on ? C.fg : C.muted)
    .hover(s => s.bg(on ? C.raisedHi : C.raised))
    .on_mouse_down("left", stop).on_click((_e, cx) => {
      cx.stop_propagation(); onPick?.();
      if (!sp.active) run("space.select", { id: sp.id });
      run("tab.select", { id: t.id });
      showMain();
    })
    .on_mouse_down("right", (_e, cx) => {
      cx.stop_propagation();
      if (pane) openPaneMenu({ pane: pane.pane, terminal: null });
      else openOverlay({ mod: "menu", kind: "popup", width: 200, props: { tab: "tab", target: { id: t.id, space: sp.id } } });
    })
    .child(ico("panel", 12, on ? C.fg : C.muted))
    .child(div().flex_1().min_w(0).truncate().when(on, el => el.font_medium()).child(pane ? paneTitle(pane) : String(t.name ?? "Tab")));
}

// What the stats line says about a machine: how it is reached and how long it has been up (or how stale it is).
function metaText(view, m) {
  const st = view.stats?.[m.key];
  return m.offline ? `stale · ${dur(Date.now() - (st?.at ?? lastSeen(m.key) ?? Date.now()))}`
    : [m.key === LOCAL ? "" : "ssh", upText(st?.data?.up)].filter(Boolean).join(" · ");
}
// The selected machine's heading under the tiles: name, connection · uptime, and the counts at the right
// (waiting red and done teal only when there are any).
function sectionTitle(view, snap, m) {
  const mono = (s, c) => div().flex_none().font_family(MONO).text_size(11).text_color(c ?? C.muted).child(s);
  const n = m.count;
  // Board never clips: the name shrinks and truncates first, then the meta text goes (under 200 px), then the idle
  // count (under 180 px). The counts and the Board button are flex_none.
  const w = (view.width ?? nodePx("sidebar") ?? 264) / zoom();
  const tight = w < 200, tiny = w < 180;
  return h_flex().w_full().h(24).flex_none().gap(8).px(4).items_center()
    .child(div().flex_shrink(1).min_w(0).max_w(140).whitespace_nowrap().truncate().text_size(15).font_bold().text_color(C.fg).child(m.name))
    .child(div().flex_1().min_w(0).whitespace_nowrap().truncate().text_size(12).text_color(C.muted).child(tight ? "" : metaText(view, m)))
    .when(m.offline, el => el.child(mono("offline", C.amber)))
    .when(!m.offline && !m.total, el => el.child(mono("no terminals")))
    .when(!m.offline && m.total > 0, el => el.child(h_flex().flex_none().gap(4).items_center()
      .when(n.waiting > 0, e => e.child(mono(String(n.waiting), C.red)).child(mono("·")))
      .child(mono(String(n.working), C.green)).when(!tiny || n.done > 0, e => e.child(mono("·")))
      .when(n.done > 0, e => e.child(mono(String(n.done), C.teal ?? C.green)).when(!tiny, e2 => e2.child(mono("·"))))
      .when(!tiny, e => e.child(mono(String(n.idle))))
      .tooltip(`${n.waiting ? `${n.waiting} waiting · ` : ""}${n.working} working · ${n.done ? `${n.done} done · ` : ""}${n.idle} idle`)))
    // The Board button sits right after the counts (the All view has it in the attention row).
    .when(boardEnabled(), el => el.child(boardBtn(snap, 26, 22)));
}

const newSpaceRow = (id, m, h, label) => h_flex().id(id).w_full().h(h).flex_none().px(12).gap(8).items_center().rounded(9)
  .text_size(12).text_color(C.muted).cursor_pointer()
  .hover(s => s.bg(C.raised))
  .on_mouse_down("left", stop).on_click((_e, cx) => { cx.stop_propagation(); run("space.new", { machine: mArg(m.key) }); })
  .child(ico("folder", 13, C.muted)).child(div().truncate().child(label));

// The "All" view: one card per machine, tinted in its color, with its capsules inside.
// onHead is null in the rail popup (it has no sidebar state to open a machine in).
function allGroups(view, snap, compact, onHead, onPick, under) {
  return snap.machines.map(m => {
    const color = machineColor(m.key);
    // A machine with no spaces is one row: its name, and a New space button where the summary would say "no
    // terminals". An unreachable machine is one row too, saying "offline": its spaces are its last known state, and
    // clicking the row opens the machine to see them.
    const empty = m.spaces.length === 0;
    const newBtn = empty && !m.offline;
    const collapsed = empty || m.offline;
    return v_flex().id(`tn-all-${m.key}`).w_full().flex_none().rounded(12).p(4).gap(4)
      .bg(alpha(color, 0.09)).border(1).border_color(alpha(color, 0.36)).opacity(m.offline ? 0.62 : 1)
      .child(h_flex().id(`tn-all-h-${m.key}`).w_full().h(28).flex_none().gap(8).px(6).items_center().rounded(8)
        .when(!!onHead, el => el.cursor_pointer().hover(s => s.bg(alpha(color, 0.14))).on_mouse_down("left", stop).on_click((_e, cx) => onHead(m, cx)))
        .on_mouse_down("right", pickColor(m))
        .child(machineIcon(m, 14, color))
        // The name keeps its width; a long summary is what gets cut (it has no width of its own to keep), and beside
        // the New space button a long name truncates rather than push the button out. 15 px bold, above its spaces'
        // 14 px names.
        .child(div().flex_shrink(1).min_w(0).max_w(150).truncate().text_size(15).font_bold().text_color(C.fg).child(m.name))
        .when(!newBtn, el => el.child(div().flex_1().min_w(0).truncate().text_right().text_size(11)
          .text_color(m.offline ? C.amber : m.count.waiting ? C.red : C.muted).child(m.summary)))
        .when(newBtn, el => el.child(div().flex_1())
          .child(h_flex().id(`tn-all-new-${m.key}`).h(20).flex_none().px(7).gap(5).items_center().rounded(6)
            .bg(alpha(color, 0.14)).hover(s => s.bg(alpha(color, 0.26))).cursor_pointer().tooltip(`New space on ${m.name}`)
            .on_mouse_down("left", stop)
            .on_click((_e, cx) => { cx.stop_propagation(); run("space.new", { machine: mArg(m.key) }); })
            .child(ico("folder", 11, C.fg))
            .child(div().text_size(11).text_color(C.fg).child("New space")))))
      .when(!collapsed, el => el.children(m.spaces.map(sp => capsule(view, sp, m, compact, onPick, over(alpha(color, 0.09), under))))
        .child(newSpaceRow(`tn-all-new-${m.key}`, m, 28, "New space")));
  });
}

// ---- stats (inside the dock) ----
// Labelled bars with right-aligned mono values. The machine's name and meta are the sidebar heading's; the All
// view has no heading, so its stats keep a small one (head).
const bar = (label, pct, text) => h_flex().w_full().h(16).flex_none().gap(10).items_center()
  .child(div().w(56).flex_none().whitespace_nowrap().overflow_hidden().text_size(11).text_color(C.muted).child(label)) // wide enough for "Memory" at zoom, never wraps
  .child(div().flex_1().min_w(0).h(4).rounded(2).bg(C.well).overflow_hidden()
    .child(div().h(4).rounded(2).w(`${Math.max(2, Math.min(100, pct))}%`).bg(level(pct, C.fg))))
  // A fixed text column, so every bar gets exactly the same length.
  .child(div().w(STAT_TEXT_W).flex_none().text_right().whitespace_nowrap().truncate().font_family(MONO).text_size(10.5).text_color(C.fg).child(text));
function statsBlock(view, m, head) {
  const st = view.stats?.[m.key];
  const data = st?.data;
  return v_flex().id("tn-stats").w_full().flex_none().gap(10).opacity(m.offline ? 0.6 : 1)
    .when(head, el => el.child(h_flex().w_full().h(14).gap(6).items_center()
      .child(machineIcon(m, 12, C.muted))
      .child(div().flex_1().min_w(0).truncate().text_size(12).font_semibold().text_color(C.fg).child(m.name))
      .child(div().flex_none().font_family(MONO).text_size(10.5).text_color(m.offline ? C.amber : C.muted).child(metaText(view, m)))))
    .when(!!data, el => el
      .child(bar("CPU", data.cpu ?? 0, `${data.cpu == null ? "–" : `${data.cpu}%`} · ${data.cores}c`)) // cpu null: /proc/stat unreadable (Android)
      .child(bar("Memory", data.memPct, data.memText))
      .child(bar("Disk", diskUsed(data), diskFreeText(data))))
    .when(!data, el => el.child(div().font_family(MONO).text_size(10.5).text_color(C.muted)
      .child(st?.fail ? "stats unavailable" : "reading…")));
}

const hairline = () => div().w_full().h(1).flex_none().bg(C.rim);

// The dock at the sidebar's bottom: collapsed it is the usage pills + stats; expanded, the usage panel stacks above the
// pills and the dock grows upward.
// The dock (usage row + stats) stays in the sidebar's flow at the bottom, a fixed size; only the
// expanded usage list floats, absolutely placed just above the dock and over the space list.
// The sidebar is two boxes in one block, flush on the backdrop (no fill, rim or shadow): the list box (flex) and,
// under it with a gap and a hairline, the widget box (usage + stats). Expanding usage grows the widget box upward and
// the list box shrinks and scrolls, so the two never touch.
const floatBox = (el) => el.rounded(16).overflow_hidden();
function dock(view, usage, stats) {
  return (floatBox(v_flex().id("tn-dock").w_full().flex_none().p(10).gap(10))).rounded_t(0).border_t(1).border_color(C.rim)
    .when(!!usage?.panel, el => el.child(usage.panel).child(hairline()))
    .when(!!usage, el => el.child(usage.head))
    .when(!!usage?.spend, el => el.child(bar(usage.spend.label, usage.spend.pct, usage.spend.text).id("tn-usage-spend")
      .opacity(usage.spend.stale ? 0.6 : 1).on_mouse_down("left", stop).tooltip(usage.spend.tip)))
    .when(!!stats, el => el.child(stats))
    .when(!!usage || !!stats, el => el.child(hairline()))
    .child(settingsRow((view.width ?? nodePx("sidebar") ?? 264) / zoom() < 200));
}

// Disk: a used bar like cpu/ram, and what's free as the text (df's Available, so the two agree).
const diskUsed = (data) => data.diskTotal > 0 ? Math.round(100 - data.diskFree / data.diskTotal * 100) : 0;
const diskFreeText = (data) => `${data.diskFree >= 100 ? Math.round(data.diskFree) : data.diskFree.toFixed(1)} GB free`;

// ---- tiles ----
// Tiles fill their row (flex), so they never depend on a measured width: the measured width can
// disagree with the laid-out one (zoom), which left a gap at the right or wrapped too early.
function tile(view, m, open) {
  const sel = open === m.key;
  const mc = machineColor(m.key);
  return v_flex().id(`tn-m-${m.key}`).flex_1().min_w(0).h(58).relative().items_center().justify_center().gap(5).px(6).rounded(10)
    .bg(sel ? C.raisedHi : C.raised).border(1).border_color(sel ? alpha(mc, 0.55) : CLEAR)
    .when(sel, el => el.shadow_md())
    .opacity(m.offline ? 0.62 : 1).cursor_pointer().tooltip(`${m.name} · ${m.summary}`)
    .hover(s => s.bg(C.raisedHi))
    .on_mouse_down("left", stop).on_click((_e, cx) => { view.goMachine(m.key); view.pollStats(cx, true); cx.notify(); })
    .on_mouse_down("right", pickColor(m))
    .child(machineGlyph(m.key, 26))
    .child(div().max_w_full().truncate().text_size(11).when(sel, el => el.font_semibold()).text_color(sel ? C.fg : C.muted).child(m.name))
    .when(!!m.light, el => el.child(light(m, 6, 6)));
}
// The All tile: no machine, so no color to pick; clicking it only changes what the sidebar lists.
// Herdr's ram ("sheep") tile, full color: the All tile's icon.
const sheep = (size) => image(`${M}/herdr.png`).size(size).rounded(Math.round(size / 4)).flex_none();

function allTile(view, snap, open) {
  const sel = open === ALL;
  const l = allLight(snap);
  return v_flex().id("tn-m-all").flex_1().min_w(0).h(58).relative().items_center().justify_center().gap(5).px(6).rounded(10)
    .bg(sel ? C.raisedHi : C.raised).border(1).border_color(sel ? alpha(C.hi, 0.4) : CLEAR)
    .when(sel, el => el.shadow_md())
    .cursor_pointer().tooltip("All machines")
    .hover(s => s.bg(C.raisedHi))
    .on_mouse_down("left", stop).on_click((_e, cx) => { view.setOpen(ALL); view.pollStats(cx, true); cx.notify(); })
    .child(sheep(26))
    .child(div().max_w_full().truncate().text_size(11).when(sel, el => el.font_semibold()).text_color(sel ? C.fg : C.muted).child("All"))
    .when(!!l, el => el.child(light({ light: l }, 6, 6)));
}

// Unreachable machines: a note under the tiles. Its x hides it until the set of unreachable machines changes; the
// dismissal is kept in shared state, so it survives a restart.
const OFFLINE_KEY = "nightglass.offlineDismissed";
const offlineKey = (snap) => snap.offline.map(m => m.key).sort().join(",");
function offlineNote(view, snap) {
  const off = snap.offline;
  const n = snap.rows.filter(r => r.agent && off.some(m => m.key === r.machine)).length;
  const one = off.length === 1;
  return h_flex().id("tn-offline").w_full().flex_none().pl(10).pr(4).py(6).gap(8).items_center().rounded(9)
    .bg(alpha(C.amber, 0.08)).border(1).border_color(alpha(C.amber, 0.35))
    .child(ico("wifi-off", 13, C.amber))
    .child(v_flex().flex_1().min_w(0).gap(1)
      .child(div().w_full().truncate().text_size(12).font_medium().text_color(C.fg)
        .child(`${off.map(m => m.name).join(", ")} ${one ? "is" : "are"} unreachable`))
      .when(n > 0, el => el.child(div().w_full().truncate().text_size(11).text_color(C.muted)
        .child(`${one ? "its" : "their"} ${n} agent${n === 1 ? "" : "s"} show the last known state`))))
    .child(h_flex().id("tn-offline-x").size(22).flex_none().justify_center().items_center().rounded(6)
      .cursor_pointer().hover(s => s.bg(C.raisedHi)).tooltip("Dismiss")
      .on_mouse_down("left", stop)
      .on_click((_e, cx) => { cx.stop_propagation(); setShared(OFFLINE_KEY, offlineKey(snap)); cx.notify(); })
      .child(ico("win-close", 9, C.muted)));
}

// ---- the sidebar's chrome: the toggle and Settings at the bottom, the Board button by the counts ----
// The toggle is the last item at the sidebar's bottom-left corner in both states, same size and same place (the rail
// gives its row the box's 10 px padding, as the dock has), so a second click without moving the pointer undoes the first.
const toggleBtn = (isFull) => iconBtn("tn-toggle", "panel", 14, C.muted, CLEAR, isFull ? "Collapse sidebar" : "Expand sidebar", 28, 28,
  () => run("layout.resize", { id: "sidebar", px: isFull ? 56 : 264 }));
const newBtn = (view, snap, w, h) => iconBtn("tn-new", "plus", 14, C.accent, C.raised, "New", w, h, () => openNewMenu(snap, view.lastSpaces()));
// Files / Changes: the right column (layout node "panel"), kept per space by the sidebar role (header.js syncPanels). They sit
// by Settings, so they are there whatever the main area shows (the board, the empty view, a mod's pane).
function panelBtns(w, h, compact) {
  const root = layout();
  const panel = findNode(root, "panel"), body = findNode(root, "panel-body");
  if (!panel || !body) return [];
  const ck = changesKey(), c = shared(CHANGES_KEY);
  const changes = ck && c?.key === ck.key ? Number(c.n) || 0 : 0;
  const btn = (id, label, icon, extra) => {
    const on = !panel.hidden && body.active === id;
    return h_flex().id(`tn-panel-${id}`).h(h).min_w(w).px(extra && !compact ? 7 : 0).gap(5).flex_none().justify_center().items_center().rounded(9)
      .bg(on ? C.raised : CLEAR).cursor_pointer().hover(s => s.bg(on ? C.raisedHi : C.raised)).tooltip(compact && extra ? `${label} ${extra}` : label)
      .on_mouse_down("left", stop)
      .on_click(() => {
        if (on) run("layout.hide", { id: "panel" });
        else { run("layout.select", { stack: "panel-body", child: id }); run("layout.show", { id: "panel" }); }
      })
      .child(ico(icon, 13, on ? C.fg : C.muted))
      .when(!!extra && !compact, el => el.child(div().font_family(MONO).text_size(10.5).text_color(C.amber).child(extra)));
  };
  return [btn("files", "Files", "file"), btn("changes", "Changes", "changes", changes > 0 ? `+${changes}` : "")];
}
// The settings icon button (its key in the tooltip), beside the toggle.
const settingsBtn = () => {
  const key = bindingOf("app.settings");
  return iconBtn("tn-settings", "settings", 14, C.muted, CLEAR, key ? `Settings (${key})` : "Settings", 28, 28, () => run("app.settings"));
};
// The dock's last row, the very bottom of the sidebar: the toggle and Settings, then the Android devices, Files and Changes at the right.
// `narrow`: under 200 px there is no room for the numbers beside their icons, once the devices button is there.
const settingsRow = (narrow) => {
  const devices = devicesBtn(narrow ? 26 : 28, 28, narrow), tight = narrow && devices.length > 0;
  return h_flex().id("tn-dockrow").w_full().h(28).flex_none().gap(tight ? 0 : 2).items_center()
    .child(toggleBtn(true)).child(settingsBtn())
    .child(div().flex_1().min_w(0).h(1))
    .children(devices).children(panelBtns(tight ? 26 : 28, 28, tight));
};
// A press that no control takes drags the window (the layout's window_drag on the sidebar block): any empty part of the
// sidebar, as the title row. Every control stops its own left press (`.on_mouse_down("left", stop)`), so pressing a row,
// tile, capsule or button never moves the window. (The window buttons are the title row's, winbuttons.js.)
// macOS draws its own traffic lights at the layout's traffic_lights; the first row starts below them.
const macInset = () => window()?.platform === "macos" ? 18 : 0;
const zoom = () => Number(settings()?.zoom) > 0 ? Number(settings().zoom) : 1;

// The brand row: logo, "herdr", "+". It drags the window (the sidebar block's window_drag); the toggle and the window
// buttons are elsewhere (the dock's last row, the title row).
function brand(view, snap) {
  const wins = ownButtons();
  return h_flex().id("tn-brand").w_full().h(28).flex_none().gap(4).items_center()
    .child(h_flex().size(22).flex_none().ml(2).rounded(6).bg(C.accent).justify_center().items_center().child(ico("logo", 14, C.onAccent)))
    .child(div().flex_1().min_w(0).pl(6).text_size(14).font_semibold().text_color(C.fg).truncate().child("herdr"))
    .child(newBtn(view, snap, 28, 28))
    // A layout without the title row (an older saved one with these mods): the window buttons stay here.
    .when(wins.length > 0, el => el.child(div().w(1).h(16).flex_none().mx(2).bg(C.rim)).children(wins));
}
const hasTitlebar = () => { const n = findNode(layout(), "titlebar"); return !!n && !n.hidden; };
const ownButtons = () => hasTitlebar() ? [] : windowButtons(22);

const sampleTerm = (snap) => snap.rows.map(r => r.short).filter(Boolean)
  .sort((a, b) => (parseInt(a.slice(1)) || 0) - (parseInt(b.slice(1)) || 0))[0] ?? "t1";
const searchHint = (snap) => `Jump to an agent, ${sampleTerm(snap)}, or a command`;
const waitingCount = (snap) => snap.rows.filter(r => r.agent && r.kind === "waiting").length;
// The Board toggle: its icon and the waiting count (a tooltip says the rest).
function boardBtn(snap, w, h) {
  const on = boardShown(), n = waitingCount(snap);
  // With a count it grows to fit it (min_w keeps the icon-only size): the badge never spills out of the button.
  return h_flex().id("tn-board-pill").min_w(w).when(n > 0, el => el.px(7)).when(!n, el => el.w(w)).h(h).flex_none().gap(5).justify_center().items_center().rounded(h >= 30 ? 15 : h >= 26 ? 9 : 7)
    .bg(on ? C.raised : CLEAR).when(on, el => el.shadow_md())
    .cursor_pointer().hover(s => s.bg(on ? C.raisedHi : C.raised)).tooltip(on ? "Back to the terminals" : "Every agent on one board")
    .on_mouse_down("left", stop)
    .on_click((_e, cx) => { cx.stop_propagation(); if (on) showTerminals(); else showBoard(); cx.notify(); })
    .child(ico("board", 13, on ? C.fg : C.muted))
    .when(n > 0, el => el.child(div().px(5).rounded(5).bg(C.red).font_family(MONO).text_size(10.5).font_medium().text_color(C.ink).child(String(n))));
}
function searchRow(view, snap) {
  const key = bindingOf("app.palette");
  const hint = searchHint(snap);
  const wide = (view.width ?? nodePx("sidebar") ?? 264) / zoom() >= 240;
  return h_flex().w_full().h(30).flex_none().gap(6).items_center()
    .child(h_flex().id("tn-search").flex_1().min_w(0).h(30).pl(12).pr(6).gap(8).items_center().rounded(15).overflow_hidden()
      .bg(C.well).border(1).border_color(C.rim).text_size(12).text_color(C.muted).cursor_pointer().hover(s => s.bg(C.raisedHi))
      .tooltip(key ? `${hint} (${key})` : hint)
      .on_mouse_down("left", stop).on_click(() => run("app.palette"))
      .child(ico("search", 13, C.muted))
      .child(div().flex_1().min_w(0).whitespace_nowrap().truncate().child("Search"))
      .when(!!key && wide, el => el.child(div().flex_none().px(6).py(2).rounded(6).bg(C.raised).font_family(MONO).text_size(10.5).text_color(C.muted).child(key))));
}

// What needs you, on any machine (the tiles and spaces below show only the open one). Calm: nothing does, with the
// counts. Otherwise the first agent by today's order (waiting first, then newest) by title and id, "+N" for the
// others; a click focuses it and leaves the board. 32 high either way, so nothing shifts when an agent starts waiting.
function attentionTip(snap, att) {
  if (!att.length) return `Nothing needs you · ${summary(snap)}`;
  const r = att[0], more = att.length - 1;
  return [r.title, `${r.kind === "waiting" ? "Waiting on you" : "Finished"} · ${r.machineName} › ${r.spaceName}`, r.report || r.program?.name || "",
    more > 0 ? `${more} more need${more === 1 ? "s" : ""} you` : ""].filter(Boolean).join("\n");
}
const goAgent = (r) => { run("agent.focus", { terminal: r.address }); if (boardShown()) showTerminals(); };
function attentionRow(view, snap, withBoard) {
  const att = attention(snap);
  const wide = (view.width ?? nodePx("sidebar") ?? 264) / zoom() >= 232;
  const base = h_flex().id("tn-chip").w_full().h(32).flex_none().gap(8).items_center().rounded(10).on_mouse_down("left", stop);
  const board = withBoard && boardEnabled() ? boardBtn(snap, 26, 24) : null; // the All view has no heading to hold it
  if (!att.length) {
    return base.pl(10).pr(10).bg(C.well).border(1).border_color(C.rim).tooltip(attentionTip(snap, att))
      .child(ico("check-circle", 14, C.green))
      .child(div().flex_1().min_w(0).whitespace_nowrap().truncate().text_size(12).text_color(C.fg).child("All clear"))
      .when(wide, el => el.child(div().flex_none().whitespace_nowrap().font_family(MONO).text_size(10.5).text_color(C.muted).child(summary(snap))))
      .when(!!board, el => el.pr(4).child(board));
  }
  const r = att[0], more = att.length - 1;
  const waiting = r.kind === "waiting";
  const tint = waiting ? C.red : C.green;
  return base.pl(10).pr(6).bg(alpha(tint, waiting ? 0.16 : 0.12)).border(1).border_color(alpha(tint, waiting ? 0.45 : 0.35))
    .cursor_pointer().hover(s => s.bg(alpha(tint, waiting ? 0.24 : 0.18)).border_color(alpha(tint, waiting ? 0.6 : 0.5)))
    .tooltip(attentionTip(snap, att))
    .on_mouse_down("left", stop).on_click(() => goAgent(r))
    .child(waiting ? mark("waiting") : ico("check", 14, C.green))
    .child(div().flex_1().min_w(0).whitespace_nowrap().truncate().text_size(12).text_color(C.fg).child(r.title))
    .child(div().flex_none().px(6).py(1).rounded(5).bg(waiting ? C.red : machineColor(r.machine)).font_family(MONO).text_size(10.5)
      .font_medium().text_color(C.ink).child(r.short))
    .when(more > 0 && wide, el => el.child(div().flex_none().font_family(MONO).text_size(10.5).text_color(C.muted).child(`+${more}`)))
    .when(!!board, el => el.child(board));
}

function full(base, view, snap, open, w) {
  const all = open === ALL;
  const m = open && !all ? snap.mBy.get(open) : null;
  const sm = all ? statsMachine(snap, open) : m;
  // At most 3 per row, as few rows as that allows, spread evenly (4 tiles: 2 x 2); each row fills the width.
  const tiles = [allTile(view, snap, open), ...snap.machines.map(mm => tile(view, mm, open))];
  const cols = Math.ceil(tiles.length / Math.ceil(tiles.length / 3));
  const tileRows = [];
  for (let i = 0; i < tiles.length; i += cols) tileRows.push(h_flex().w_full().flex_none().gap(4).children(tiles.slice(i, i + cols)));
  const usage = usageParts(view);
  const stats = sm ? statsBlock(view, sm, all) : null;
  const spacer = div().w_full().h(4).flex_none();
  return base.gap(8)
    .child(floatBox(v_flex().w_full().flex_1().min_h(0).px(10).pt(10 + macInset()).pb(6).gap(12))
      .child(brand(view, snap))
      // The whole body (search, attention, tiles, capsules) scrolls as one, so a short window never squeezes the
      // capsule list to nothing and every machine, space and row stays reachable.
      .child((v_flex().id("tn-body").w_full().flex_1().min_h(0).gap(12).overflow_y_scrollbar())
      .child(v_flex().w_full().flex_none().gap(6).child(searchRow(view, snap)).child(attentionRow(view, snap, !m)))
      .child(v_flex().w_full().flex_none().gap(4).children(tileRows))
      .when(snap.offline.length > 0 && shared(OFFLINE_KEY) !== offlineKey(snap), el => el.child(offlineNote(view, snap)))
      .when(all, el => el.child(v_flex().id("tn-caps").w_full().flex_none().gap(8)
        .children(allGroups(view, snap, false, (mm, cx) => { view.goMachine(mm.key); view.pollStats(cx, true); cx.notify(); }, null, C.wall))))
      .when(!!m, el => el.child(v_flex().id("tn-caps").w_full().flex_none().gap(8)
        .child(sectionTitle(view, snap, m))
        // The machine card: its spaces and the New space row inside one tint of its colour, as the All view's cards.
        .child(v_flex().id(`tn-card-${m.key}`).w_full().flex_none().rounded(12).p(4).gap(4)
          .bg(alpha(machineColor(m.key), 0.09)).border(1).border_color(alpha(machineColor(m.key), 0.36))
          .children(m.spaces.map(sp => capsule(view, sp, m, false, undefined, over(alpha(machineColor(m.key), 0.09), C.wall))))
          .child(newSpaceRow("tn-newspace", m, 28, `New space on ${m.name}`))))))
    )
    .child(dock(view, usage, stats));
}

// ---- rail ----
function rail(base, view, snap) {
  const att = attention(snap);
  const waiting = att[0]?.kind === "waiting";
  const btn = (id, tip, press, child, on) => h_flex().id(id).w(36).h(32).flex_none().justify_center().items_center().rounded(9)
    .bg(on ? C.raised : CLEAR).cursor_pointer().hover(s => s.bg(C.raisedHi)).tooltip(tip)
    .on_mouse_down("left", stop).on_click(press).child(child);
  const board = boardShown();
  const wins = ownButtons();
  return floatBox(base).items_center().pt(10 + macInset()).pb(10).gap(8)
    // the middle scrolls (short windows); Files / Changes / Settings and the toggle below stay
    .child((v_flex().id("tn-rail-mid").w_full().flex_1().min_h(0).items_center().gap(8).overflow_y_scrollbar())
      .when(wins.length > 0, el => el.child(v_flex().flex_none().gap(2).items_center().children(wins)))
      .child(h_flex().size(28).flex_none().rounded(8).bg(C.accent).justify_center().items_center().child(ico("logo", 16, C.onAccent)))
      .child(newBtn(view, snap, 36, 32))
      .child(btn("tn-search", `${searchHint(snap)}${bindingOf("app.palette") ? ` (${bindingOf("app.palette")})` : ""}`, () => run("app.palette"), ico("search", 14, C.muted)))
      .when(boardEnabled(), el => el.child(h_flex().id("tn-board-pill").w(36).h(32).flex_none().relative().justify_center().items_center().rounded(9)
        .bg(board ? C.raised : CLEAR).cursor_pointer().hover(s => s.bg(board ? C.raisedHi : C.raised))
        .tooltip(board ? "Back to the terminals" : "Every agent on one board")
        .on_mouse_down("left", stop).on_click((_e, cx) => { if (board) showTerminals(); else showBoard(); cx.notify(); })
        .child(ico("board", 14, board ? C.fg : C.muted))
        .when(waitingCount(snap) > 0, e => e.child(div().absolute().top(1).right(1).px(4).rounded(5).bg(C.red).font_family(MONO).text_size(9.5)
          .font_medium().text_color(C.ink).child(String(waitingCount(snap)))))))
      .child(btn("tn-chip", attentionTip(snap, att), () => { if (att[0]) goAgent(att[0]); },
        att.length ? (waiting ? mark("waiting") : ico("check", 14, C.green)) : ico("check-circle", 14, C.green)))
      .child(div().w(24).h(1).flex_none().my(2).bg(C.rim))
      .child(v_flex().id("tn-rail-machines").w_full().flex_none().items_center().gap(8)
        .child(h_flex().id("tn-rm-all").w(40).h(40).flex_none().relative().justify_center().items_center().rounded(10)
          .bg(C.raised).cursor_pointer().tooltip("All machines")
          .hover(s => s.bg(C.raisedHi))
          .on_mouse_down("left", (e, cx) => { cx.stop_propagation(); setPressed(anchorRight(e)); })
          .on_click(() => openSpaces(snap, ALL))
          .child(sheep(24))
          .when(!!allLight(snap), el => el.child(light({ light: allLight(snap) }, 4, 4))))
        .children(snap.machines.map(m => h_flex().id(`tn-rm-${m.key}`).w(40).h(40).flex_none().relative().justify_center().items_center().rounded(10)
          .bg(C.raised).opacity(m.offline ? 0.62 : 1).cursor_pointer().tooltip(`${m.name} · ${m.summary}`)
          .hover(s => s.bg(C.raisedHi))
          .on_mouse_down("left", (e, cx) => { cx.stop_propagation(); setPressed(anchorRight(e)); })
          .on_mouse_down("right", pickColor(m))
          .on_click(() => openSpaces(snap, m.key))
          .child(machineIcon(m, 16, machineColor(m.key)))
          .when(!!m.light, el => el.child(light(m, 4, 4))))))
    )
    .child((v_flex().w_full().flex_none().items_center().gap(4))
      .children(devicesBtn(36, 32, true)).children(panelBtns(36, 32, true))
      .child(btn("tn-settings", bindingOf("app.settings") ? `Settings (${bindingOf("app.settings")})` : "Settings", () => run("app.settings"), ico("settings", 15, C.muted)))
      // the toggle is last, in a row with the full sidebar's 10 px padding: it sits where it does in the dock
      .child(h_flex().w_full().flex_none().pl(10).child(toggleBtn(false))));
}

export function renderSidebar(view) {
  const snap = snapshot();
  syncPanels(view); // the Files / Changes panel per space: one per window, kept here (the dock holds its buttons)
  syncSeam(view); // the seamless look for an agent and its emulator alone in a tab (seam.js)
  syncPaneTint(view); // opt-in: the terminal cards in the active machine's colour
  setAgentOrder(snap.rows.filter(r => r.agent).map(r => r.address));
  const w = view.width ?? nodePx("sidebar") ?? 264;
  const base = v_flex().id("tn-sidebar").size_full().overflow_hidden()
    .on_size_change((size, cx) => {
      if (Math.abs((view.width ?? 0) - size.width) >= 1 || Math.abs((view.height ?? 0) - size.height) >= 1) { view.width = size.width; view.height = size.height; cx.notify(); }
    });
  return w < 160 ? rail(base, view, snap) : full(base, view, snap, view.openKey(snap), w);
}

// ---- popup: New ----
const popRow = (id, lead, label, trail, onPick) => h_flex().id(id).w_full().h(NM_ROW).flex_none().px(8).gap(8).items_center().rounded(4)
  .text_size(12).text_color(C.fg).cursor_pointer().hover(s => s.bg(C.raised))
  .on_click(onPick).child(lead).child(div().flex_1().min_w(0).truncate().child(label)).when(!!trail, el => el.child(trail));
const dimText = (t) => div().px(8).py(6).text_size(12).text_color(C.muted).child(t);

export function renderNewMenu(view) {
  const p = props();
  const snap = snapshot();
  const ms = menuMachines(snap);
  const h = p.h ?? newMenuHeight(snap, p.last);
  const closeFly = () => { if (view.fly) { closeOverlay(view.fly.id); view.fly = null; } };
  const pick = (fn) => () => { closeFly(); closeOverlay(p.overlay); fn(); };
  // Open the flyout beside this row (replacing another machine's); one at a time.
  const openFly = (m, target, e) => {
    if (view.fly?.key === m.key) return;
    closeFly();
    const id = openOverlay({ mod: MOD, kind: "popup", frame: "none", width: FLY_W, height: flyHeight(cachedAgents(m.key).filter(a => a.installed).length || 3),
      at: anchorRight(e), props: { role: "agentmenu", machine: m.key, name: m.name, target, parent: p.overlay } });
    view.fly = { key: m.key, id };
  };
  const hint = bindingOf("tab.new");
  const sections = ms.map((m, i) => {
    const target = targetSpace(snap, m.key, p.last);
    return v_flex().w_full().flex_none()
      .when(i > 0, el => el.child(div().w_full().h(1).flex_none().mx(2).my(4).bg(C.rim)))
      .child(h_flex().w_full().h(NM_HEAD).flex_none().px(8).gap(6).items_center()
        .child(machineIcon(m, 12, machineColor(m.key)))
        .child(div().flex_1().min_w(0).truncate().text_size(12).font_semibold().text_color(C.muted).child(m.name)))
      .child(popRow(`nm-space-${m.key}`, ico("folder", 14, C.muted), "New space", null, pick(() => run("space.new", { machine: mArg(m.key) })))
        .on_hover((hv) => { if (hv) closeFly(); }))
      .when(!!target, el => el.child(popRow(`nm-term-${m.key}`, ico("terminal", 14, C.muted), "New terminal tab",
        i === 0 && hint ? div().flex_none().font_family(MONO).text_size(10.5).text_color(C.muted).child(hint) : null,
        pick(() => run("tab.new", { space: target })))
        .on_hover((hv) => { if (hv) closeFly(); })))
      .child(popRow(`nm-agent-${m.key}`, ico("cpu", 14, C.muted), "Agent", div().flex_none().text_size(15).text_color(C.muted).child("›"), () => {})
        .on_mouse_move((e) => openFly(m, target, e))
        .on_mouse_down("left", (e) => openFly(m, target, e))); // touch: no hover
  });
  return v_flex().id("tn-newmenu").w_full().h(h).bg(C.glass).rounded(14).border(1).border_color(C.rim).shadow_xl()
    .overflow_y_scrollbar().p(6)
    .children(sections)
    .when(ms.length === 0, el => el.child(dimText("No machines connected")));
}

// ---- popup: the agents installed on one machine (flyout of New) ----
export function renderAgentMenu(view) {
  const p = props();
  const all = view.agents ?? [];
  const list = all.filter(a => a.installed);
  const pick = (a) => () => {
    closeOverlay(p.overlay); closeOverlay(p.parent);
    if (p.target) run("tab.new", { space: p.target, argv: a.run });
    else run("space.new", { machine: mArg(p.machine), argv: a.run });
  };
  return v_flex().id("tn-agentmenu").w_full().h(flyHeight(list.length)).bg(C.glass).rounded(14).border(1).border_color(C.rim).shadow_xl()
    .overflow_y_scrollbar().p(6)
    .children(list.map(a => popRow(`am-${a.key}`, prog(a, 14, C.fg), a.name, null, pick(a))))
    .when(list.length === 0, el => el.child(dimText(view.agentsFailed ? `Couldn't check ${p.name ?? p.machine}`
      : all.length ? "No agents installed" : "Looking for agents…")));
}

// ---- popup: a machine's spaces (or all machines), from the rail ----
function spacesHeight(snap, key) {
  // a capsule: 2 px rim, the 34 px header band and the 8 px gap after it; its rows (30 px + 1 px gap) in 7 px of
  // padding, and per split tab its box (the label, 2 px border, 2 px padding, 6 px margin)
  const splits = (s) => tabGroups(s).filter(g => g.split).length;
  const group = (m) => m.spaces.reduce((n, s) => n + 2 + SPACE_HEAD + 8
    + (s.rows.length ? 7 + s.rows.length * 31 + splits(s) * (SPLIT_LABEL + 10) : 0), 0);
  if (key === ALL) {
    const body = snap.machines.reduce((n, m) => n + 12 + 28 + 6 + group(m) + (m.spaces.length ? 0 : 20) + 28 + 6, 0);
    return Math.min(520, 16 + 22 + 8 + Math.max(body, 40));
  }
  return Math.min(640, 16 + 22 + 8 + Math.max(group(snap.mBy.get(key)), 40));
}
function openSpaces(snap, key) {
  const h = spacesHeight(snap, key);
  openOverlay({ mod: MOD, kind: "popup", frame: "none", width: 268, height: h, at: getPressed(), props: { role: "spaces", machine: key, h } });
}
export function renderSpacesPopup(view) {
  const p = props();
  const snap = snapshot();
  const all = p.machine === ALL;
  const m = all ? null : snap.mBy.get(p.machine) ?? snap.machines[0];
  const h = p.h ?? spacesHeight(snap, all ? ALL : m.key);
  const close = () => closeOverlay(p.overlay);
  return v_flex().id("tn-spaces").w_full().h(h).bg(C.glass).rounded(14).border(1).border_color(C.rim).shadow_xl().overflow_hidden().p(8).gap(8)
    .child(h_flex().w_full().h(22).flex_none().gap(8).px(6).items_center()
      .child(div().flex_1().min_w(0).truncate().text_size(12).font_semibold().text_color(C.fg).child(all ? "All machines" : m.name))
      .when(!all, el => el.child(div().flex_none().text_size(11).text_color(m.count.waiting ? C.red : C.muted).child(m.summary))))
    .child(v_flex().id("tn-spaces-list").w_full().h(h - 16 - 22 - 8).gap(8).overflow_y_scrollbar()
      .when(all, el => el.children(allGroups(view, snap, true, null, close, C.glass)))
      .when(!all, el => el.children(m.spaces.map(sp => capsule(view, sp, m, true, close, C.glass)))));
}

// ---- popup: the colour of a machine ----
const COLORS_H = 10 + 16 + 8 + 26 + 10;
const colorsHeight = () => COLORS_H;
export function renderColorsPopup() {
  const p = props();
  const cur = shared(COLORS_KEY) ?? {};
  const set = (c) => {
    const next = { ...cur };
    if (c) next[p.machine] = c; else delete next[p.machine];
    setShared(COLORS_KEY, next);
    closeOverlay(p.overlay);
  };
  const pal = shownPalette(), picked = pickOf(p.machine, pal);
  return v_flex().id("tn-colors").w_full().h(COLORS_H).bg(C.glass).rounded(14).border(1).border_color(C.rim).shadow_xl().overflow_hidden().p(10).gap(8)
    .child(div().w_full().h(16).flex_none().truncate().text_size(11).font_semibold().text_color(C.muted).child(`Colour for ${String(p.name ?? p.machine)}`))
    .child(h_flex().w_full().h(26).flex_none().gap(3).items_center()
      .children(paletteSwatches(pal).map(sw => h_flex().id(`tn-sw-${sw.slot}`).size(22).flex_none().rounded(11).bg(sw.color).cursor_pointer()
        .border(2).border_color(picked === sw.slot ? C.fg : CLEAR).tooltip(sw.label)
        .on_click(() => set(sw.key)))));
}
