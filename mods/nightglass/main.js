// nightglass: one multi-role mod for the "nightglass" layout.
//   sidebar  search, the attention chip, the Board button (by the counts, in the attention row in the All view),
//            machines, folder capsules (new tab per space, a row's right-click is its tab's menu), system stats,
//            and at the bottom the collapse toggle with Settings, Files and Changes (and the 56 px rail below 160 px
//            wide); it also places hdw workers (hdw.js) and keeps the Files / Changes panel. The sidebar block drags
//            the window (layout window_drag).
//   titlebar the slim row over the work column: the focused pane's title and the window buttons (block "titlebar",
//            window_drag); it only re-renders, it starts nothing
//   header   a 40 px title bar saved by an older version (hidden once; it draws nothing and starts nothing)
//   board    every agent in four columns, in the main stack in place of the terminals (board.js)
//   boardterm the header over the agent's terminal beside them (boardterm.js)
//   pane     the pane header
//   newmenu, agentmenu, spaces, devices popups opened by the roles above
//   close    a 1 px popup the close keys open: closes its `target`, or asks (closeask.js requestClose)
//   closeask the dialog before a pane or tab with an agent closes; no role, with `tab: "pane"`: the pane menu
//            (closeask.js; the layout's `terminal_menu` opens it with Herdr's own props)
// Data comes from Herdr's live state; see data.js. Colors and icons: lib.js.
import { View, div } from "gpui-kit";
import { props, closeOverlay, exec, hc, run, shared, setShared, settings, panes, spaces, terminals, focused, machines, layout, appHome } from "herdr";
import { readFile } from "fs/promises";
import { oneRead } from "./live.js";
import { renderSidebar, renderNewMenu, renderAgentMenu, renderSpacesPopup, renderColorsPopup, loadAgents, prefetchAgents } from "./sidebar.js";
import { pollChanges, pollUsage, usageMachine } from "./header.js";
import { titleStatsShown, sidebarHidden } from "./titlestats.js";
import { renderPane, renderTitlebar, renderEmpty, EMPTY_KEY } from "./strip.js";
import { renderBoard, boardShown, boardEnabled, showTerminals, boardScrolls } from "./board.js";
import { renderBoardTerm, staysOnBoard, syncSide } from "./boardterm.js";
import { EmuMatrix, stopBoardStreams } from "./emuboard.js";
import { snapshot, STATS_SCRIPT, parseStats, onArg, statsMachine, ALL, pollQuestions } from "./data.js";
import { placeTick, newPlaceState, labelArgs } from "./hdw.js";
import { startEmuLauncher, emuBusy, PHONE_ZOOM_KEY, phoneUnzoom } from "./emu.js";
import { startTb, tbBusy } from "./tbplace.js";
import { startDevices } from "./devices.js";
import { loadViews, VIEWS_FILE } from "./leases.js";
import { renderDevicesPopup, loadRun } from "./deviceui.js";
import { syncSeam } from "./seam.js";
import { overlayTick } from "./outline.js";
import { ASK_KEY, requestClose, renderCloseAsk, renderPaneMenu } from "./closeask.js";
import { nodePx, findNode, adoptThemes, pulsing, enter, startEnter, windowHidden, layoutOption } from "./lib.js";

// Popups: they ease in, dropping 4 px into place (lib.js enter).
const POPUPS = ["newmenu", "agentmenu", "spaces", "colors", "devices"];
// The phone layout's fit_zoom steps the app zoom up to fit its 412 designed px and notes the zoom it found here;
// coming back to this layout puts that zoom back (layout-cycle does the same when it leaves the phone layout).
const ZOOM_BEFORE = "nightglass-phone.zoomBefore";
function restoreZoom() {
  const z0 = shared(ZOOM_BEFORE);
  if (typeof z0 !== "number") return;
  setShared(ZOOM_BEFORE, null);
  const z = Number(settings()?.zoom) > 0 ? Number(settings().zoom) : 1;
  const n = Math.round((z0 - z) * 10);
  for (let i = 0; i < Math.abs(n); i++) run(n > 0 ? "app.zoom_in" : "app.zoom_out", {});
}
// The phone layout zoomed agents' panes over their emulator docks (emu.js PHONE_ZOOM_KEY): show those tabs whole again.
function restorePaneZoom() {
  const list = shared(PHONE_ZOOM_KEY);
  if (!Array.isArray(list) || !list.length) return;
  setShared(PHONE_ZOOM_KEY, []);
  for (const pane of phoneUnzoom(list, panes())) run("pane.zoom", { pane });
}

// A timer tick that does nothing while the window is hidden (windows keep their timers running; lib.js windowHidden).
// The first tick after it shows again gets `back` = true, so a poll can skip its own spacing and refresh at once.
function live(fn) {
  let slept = false; // per timer: each poll gets its own first tick back
  return (cx) => {
    if (windowHidden()) { slept = true; return; }
    const back = slept;
    slept = false;
    fn(cx, back);
  };
}

export default class Nightglass extends View {
  init(_p, cx) {
    const role = props()?.role;
    this.role = role; // for close(), as nightglass-phone does
    this.overlayId = props()?.overlay; // for close(): props() is gone by then
    this.stats = {};   // machine key -> { tried, at, data, fail }
    this.statsBusy = {};
    this.hover = null;
    this.changes = 0;
    if (POPUPS.includes(role)) startEnter(this, cx);
    if (role === "close") { const { target } = props(); closeOverlay(this.overlayId); requestClose(target); return; }
    if (role === "closeask" || (!role && props()?.tab === "pane")) { this.handle = cx.focus_handle(); this.handle.focus(); }
    // The screens agents can show (leases.js), from the person's own file; an edit counts within a few seconds.
    const views = (cx) => cx.spawn(async (cx) => { if (await loadViews(() => readFile(`${appHome()}/${VIEWS_FILE}`, "utf8"))) cx.notify(); });
    views(cx);
    cx.timer.every(1000, live(views));
    if (role === "sidebar") {
      adoptThemes("nightglass"); // once per layout: the two-theme set's names (lib.js)
      restoreZoom();
      restorePaneZoom();
      this.pollStats(cx, true);
      cx.timer.every(3000, live((cx, back) => this.pollStats(cx, back)));
      cx.timer.every(30000, live((cx) => cx.notify())); // elapsed times
      cx.timer.every(500, (cx) => this.watchFocus(cx));
      pollChanges(this, cx); // the focused space's git changes, shared with the dock's Changes button
      cx.timer.every(2000, live((cx) => pollChanges(this, cx)));
      this.usageM = usageMachine(); // opt-in: block prop "usage" (read here: timers run outside props())
      if (this.usageM) {
        pollUsage(this, cx);
        cx.timer.every(5000, live((cx) => pollUsage(this, cx)));
      }
    }
    // The stats and the usage rings in the title row (titlestats.js), read at once when they come on.
    if (role === "titlebar") {
      this.usageM = usageMachine();
      let on = false;
      cx.timer.every(1000, live((cx, back) => {
        const was = on; on = titleStatsShown();
        if (!on) return;
        this.openState = undefined;
        this.pollStats(cx, back || !was);
        if (sidebarHidden()) pollUsage(this, cx);
      }));
      cx.timer.every(30000, live((cx) => { if (on) cx.notify(); }));
    }
    // hdw workers without a pane get one in a "workers N" tab (hdw.js). The sidebar runs it: one per window, desktop only (the phone layout has no sidebar block).
    // Windows on every device race for a worker through its `hdw.placed` core label; this window's id is new at each
    // start (in memory only, so a restarted window never takes an earlier run's claim for its own).
    if (role === "sidebar") {
      try { localStorage.removeItem("hdwPlaced"); } catch { /* the old per-device memory; the label replaces it */ }
      const hdw = newPlaceState();
      // The two placers (hdw workers, terminal-browser panes in tbplace.js) both focus an anchor and keep beside it:
      // each waits while the other has a placement in flight (`busy`).
      // The emulator launcher (emu.js) is a third: it splits the agent's pane, which moves focus too.
      let tb = null, emu = null;
      const api = { run, terminals, panes, spaces, focused, machines, busy: () => tbBusy(tb) || emuBusy(emu),
        label: (addr, value) => hc(labelArgs(addr, value)).then((r) => { if (r.code !== 0) throw new Error(r.stderr || r.stdout); }) };
      cx.timer.every(1000, () => { try { placeTick(hdw, api, Date.now()); } catch { hdw.pending = null; hdw.claim = null; } });
      tb = startTb(cx, { run, terminals, panes, focused, machines, hc, busy: () => !!hdw.pending || emuBusy(emu) });
      emu = startEmuLauncher(cx, { run, panes, terminals, focused, machines, exec, hc, shared, setShared, hidden: windowHidden, // emulator docks (emu.js)
        busy: () => !!hdw.pending || tbBusy(tb) });
    }
    // Android devices and their leases (devices.js), for the sidebar, the Board and the emulator docks. A hidden sidebar's
    // timers stop, so the title row reads them then.
    if (role === "sidebar" || role === "titlebar") {
      const mine = () => (role === "titlebar") === !!findNode(layout(), "sidebar")?.hidden;
      startDevices(cx, { exec, machines, shared, setShared, hidden: () => windowHidden() || !mine() });
    }
    // Roles that draw status marks re-render once when the waiting pulse's window opens or closes (lib.js pulsing).
    // The board reads what each waiting agent asks every 5 s while it shows (a hidden stack child doesn't run), and
    // re-renders every 30 s for the timers.
    if (role === "board") {
      this.boardScrolls = boardScrolls();
      this.emuMatrix = cx.new(EmuMatrix); // the Emulators panel, shown while an agent's emulator runs (emuboard.js)
      // The block stays alive in the stack when the "board" option is off: no reads then.
      if (boardEnabled()) pollQuestions(cx, snapshot().rows);
      cx.timer.every(5000, live((cx) => { if (boardEnabled()) pollQuestions(cx, snapshot().rows); }));
      cx.timer.every(30000, live((cx) => cx.notify()));
    }
    if (["sidebar", "pane", "spaces", "board", "boardterm", "titlebar"].includes(role)) {
      cx.timer.every(1000, (cx) => {
        if (role === "sidebar" || role === "titlebar") syncSeam(this);
        // One of the two asks whether a menu is open (outline.js): the title row only while the sidebar is hidden.
        if (role === "sidebar" || (role === "titlebar" && findNode(layout(), "sidebar")?.hidden)) overlayTick(this);
        const on = pulsing(), b = boardShown(); // the sidebar also follows the board opening or closing
        if (role === "sidebar") {
          // The layout option "board" went off while the board shows: back to the terminals.
          if (b && layoutOption("board") === false) showTerminals();
          // A layout saved before the strip went away (or with the old 40 px title bar, id "header") still has its block: hide it (an
          // empty bar otherwise). The slim title row is id "titlebar", role "titlebar": not touched. Once per window, so an app that refuses the command is not asked every second.
          for (const id of ["strip", "header"]) {
            if (this.hideTried?.[id]) continue;
            const node = findNode(layout(), id);
            if (node && !node.hidden) { (this.hideTried ??= {})[id] = true; run("layout.hide", { id }); }
          }
        }
        if (on !== this.pulse || b !== this.boardOn) { this.pulse = on; this.boardOn = b; cx.notify(); }
      });
    }
    if (role === "boardterm") cx.timer.every(1000, live(() => syncSide(snapshot().rows)));
    if (role === "devices") { loadRun(this, cx); cx.timer.every(5000, (cx) => { loadRun(this, cx); cx.notify(); }); } // the times run on
    if (role === "newmenu") prefetchAgents(cx);
    if (role === "agentmenu") loadAgents(this, props().machine, cx);
  }

  // ---- the open machine: the person's choice (kept), else the focused space's machine ----
  openKey(snap) {
    if (this.openState === undefined) {
      try { this.openState = JSON.parse(localStorage.getItem("open") ?? "null"); } catch { this.openState = null; }
    }
    const st = this.openState;
    if (st?.set) {
      if (st.key === null) return null;
      if (st.key === ALL || snap.mBy.has(st.key)) return st.key;
    }
    const f = snap.foc && snap.spaces.find(s => s.id === snap.foc.space);
    return f?.machine ?? snap.machines[0]?.key ?? null;
  }
  // Show a machine: its capsules in the sidebar, and on screen the space last visited there
  // (else its first). A machine with no spaces shows the empty view in the main stack.
  goMachine(key) {
    this.setOpen(key);
    const snap = snapshot();
    const mine = snap.spaces.filter(s => s.machine === key);
    if (!mine.length) {
      setShared(EMPTY_KEY, key);
      run("layout.select", { stack: "main-stack", child: "empty" });
      return;
    }
    const last = this.lastSpaces()[key];
    const target = mine.find(s => s.id === last) ?? mine[0];
    setShared(EMPTY_KEY, null);
    showTerminals();
    if (target.id !== snap.foc?.space) run("space.select", { id: target.id });
  }
  lastSpaces() {
    if (!this.visited) { try { this.visited = JSON.parse(localStorage.getItem("visited") ?? "{}"); } catch { this.visited = {}; } }
    return this.visited;
  }
  // Remember the focused space per machine; any focus change puts the terminals back on screen.
  watchFocus(cx) {
    const snap = snapshot();
    const id = snap.foc?.space ?? null;
    if (id === this.lastFocus) return;
    this.lastFocus = id;
    const sp = id && snap.spaces.find(s => s.id === id);
    // Focus moved to another machine (attention card, palette): follow it, unless All is showing.
    if (sp && cx) {
      const open = this.openKey(snap);
      if (open !== ALL && open !== sp.machine) { this.setOpen(sp.machine); this.pollStats(cx, true); cx.notify(); }
    }
    if (sp) {
      const v = this.lastSpaces();
      if (v[sp.machine] !== id) { v[sp.machine] = id; try { localStorage.setItem("visited", JSON.stringify(v)); } catch { /* storage unavailable */ } }
    }
    if (this.emptyShown()) { setShared(EMPTY_KEY, null); showTerminals(); }
    // Focus moved (a sidebar row, the palette, an attention chip) while the board shows: show that terminal, unless it is
    // the one the board shows itself.
    else if (boardShown() && !staysOnBoard(snap.rows, id)) showTerminals();
  }
  emptyShown() { return shared(EMPTY_KEY) != null; }
  setOpen(key) {
    this.openState = { set: true, key };
    try { localStorage.setItem("open", JSON.stringify(this.openState)); } catch { /* storage unavailable */ }
  }

  // ---- machine stats: one exec every 15 s, only while they show (the full sidebar, or the title row), only for the open machine ----
  pollStats(cx, force) {
    if (windowHidden()) return; // paused while the window is hidden (callers: timers, init, focus changes)
    if (this.role === "titlebar" ? !titleStatsShown() : (this.width ?? nodePx("sidebar") ?? 264) < 160) return;
    const snap = snapshot();
    const open = this.openKey(snap);
    const m = open !== null && statsMachine(snap, open);
    const key = m.key;
    if (m.offline || m.layout !== "ready" || this.statsBusy[key]) return;
    const now = Date.now();
    const entry = this.stats[key] ?? (this.stats[key] = { tried: 0 });
    const gap = force ? 3000 : entry.fail ? 60000 : 15000;
    if (now - entry.tried < gap - 500) return;
    entry.tried = now;
    this.statsBusy[key] = true;
    cx.spawn(async (cx) => {
      let data = null;
      try {
        const r = await exec("sh", ["-c", STATS_SCRIPT], { on: onArg(key), timeout: 20000 });
        if (r.code === 0) data = parseStats(r.stdout);
      } catch { data = null; }
      this.statsBusy[key] = false;
      if (data) { entry.data = data; entry.at = Date.now(); entry.fail = false; }
      else if (!entry.data) entry.fail = true; // keep the last good answer otherwise
      cx.notify();
    });
  }

  // The board's emulator streams end with it (a mod reload, the window closing), not 15 s later (emuboard.js).
  async close() {
    if (this.role === "closeask" && shared(ASK_KEY) === this.overlayId) setShared(ASK_KEY, null);
    if (this.role === "board") await stopBoardStreams();
  }

  // Every role gets the design's 13 px body size as its base, so text without its own size
  // never falls back to Herdr's larger UI default.
  render() {
    windowHidden(); // read here so the view draws again when the window shows (the poll timers pause while it is hidden)
    return oneRead(() => { // live.js: a render has 50 ms
      const el = this.renderRole().text_size(13);
      return POPUPS.includes(props()?.role) ? enter(el, this.shown, -4) : el;
    });
  }

  renderRole() {
    switch (props()?.role) {
      case "sidebar": return renderSidebar(this);
      case "header": // gone from the layout; a copy saved by an older version may still show it (the sidebar hides it)
      case "strip": return div();
      case "board": return renderBoard(this);
      case "boardterm": return renderBoardTerm();
      case "pane": return renderPane(this);
      case "titlebar": syncSeam(this); return renderTitlebar(this);
      case "empty": return renderEmpty();
      case "newmenu": return renderNewMenu(this);
      case "agentmenu": return renderAgentMenu(this);
      case "spaces": return renderSpacesPopup(this);
      case "colors": return renderColorsPopup();
      case "devices": return renderDevicesPopup(this);
      case "closeask": return renderCloseAsk(this);
      default: return props()?.tab === "pane" ? renderPaneMenu(this) : div();
    }
  }
}
