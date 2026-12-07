// nightglass-phone: one multi-role mod for the "nightglass-phone" layout (portrait phone, 412 x 915), Concept B "Inbox"
// (design/PhoneConcepts.html).
//   inbox     the home view (inbox.js): header (search, "+", usage row when prop "usage" is true or a machine name), machine cards (the filter,
//             with cpu / ram / disk), Needs you / All agents. Owns the pollers (changes, stats of every machine, usage
//             when on, the shown card's terminal text), fit_zoom, the scheme of the focused machine; resets to the inbox
//             view at load. Its copy lives while the block is hidden (detail view), so its timers keep running.
//   dbar      the detail view's slim bar (detail.js): Back, agent name and address, Files / Changes
//   sheet     the head of the Files / Changes sheet under the terminal (detail.js); the sheet itself is the app's mods
//   composer  prompt field + send (composer.js: hc send, bound to the opened terminal)
//   usage, colors   popups opened by the inbox (usage details, a machine's scheme)
// Data (data.js) and helpers (lib.js) are the desktop nightglass mod's files, copied verbatim.
import { View, div } from "gpui-kit";
import { props, run, shared, setShared } from "herdr";
import { renderInbox, renderColorsPopup, currentCard } from "./inbox.js";
import { pollChanges, pollStats, pollUsage, pollPreview, renderUsage, usageMachine } from "./polls.js";
import { prefetchAgents } from "./newmenu.js";
import { renderDbar, renderSheetHead, showInbox } from "./detail.js";
import { renderComposer, initComposer } from "./composer.js";
import { snapshot, ALL } from "./data.js";
import { machineScheme, ALL_THEME, pulsing, enter, startEnter, windowHidden, layoutOption } from "./lib.js";

// Popups: they ease in, dropping 4 px into place (lib.js enter).
const POPUPS = ["usage", "colors"];
// The zoom found before fit_zoom first stepped it; the desktop layout (and layout-cycle) put it back on the way out.
const ZOOM_BEFORE = "nightglass-phone.zoomBefore";
// The fit_zoom option as the last render saw it. The dbar renders in the detail view, where the inbox does not, and
// publishes it here so the inbox's timer follows a change made in Settings while a terminal is open.
const FIT_KEY = "nightglass-phone.fitOpt";
import { WIN, DESIGN_W, zoom, popupOpened, popupClosed, detailOpen, needsRows } from "./phone.js";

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

export default class NightglassPhone extends View {
  init(_p, cx) {
    const role = props()?.role;
    this.role = role;
    this.stats = {};   // machine key -> { tried, at, data, fail }
    this.statsBusy = {};
    this.changes = 0;
    if (role === "inbox") {
      showInbox(true); // the inbox view, whatever the last run or the saved layout said
      // The layout is drawn for 412 designed px: when props.fit_zoom is on, step the app zoom to window / 412.
      // The first fit runs as soon as the inbox knows the window's width (inbox.js on_size_change), the timer re-checks.
      // The layout option "fit_zoom" (Settings > Look, herdr-app 0.1.19+) overrides the block prop. Props are read here
      // (timers run outside props()); the option is re-read in render and on the timer (syncFit); in the detail view the dbar publishes it (FIT_KEY).
      // The timer always runs and does nothing while fitZ is off.
      this.propFit = !!props()?.fit_zoom;
      this.fitZ = this.fitWanted();
      cx.timer.every(400, () => { this.syncFit(); if (this.fitZ) this.fitZoom(); });
      prefetchAgents(cx);
      pollChanges(this, cx);
      cx.timer.every(2000, live((cx) => pollChanges(this, cx)));
      this.usageM = usageMachine(); // opt-in: block prop "usage" (a machine name, or true for USAGE_MACHINE), read here: timers run outside props()
      if (this.usageM) { // no prop: no usage fetching
        pollUsage(this, cx);
        cx.timer.every(5000, live((cx) => pollUsage(this, cx)));
      }
      pollStats(this, cx, true);
      cx.timer.every(3000, live((cx, back) => pollStats(this, cx, back)));
      cx.timer.every(500, (cx) => this.watchFocus(cx));
      cx.timer.every(30000, live((cx) => cx.notify())); // elapsed times
      cx.timer.every(500, live((cx) => this.previewTick(cx)));
    }
    if (role === "dbar") cx.timer.every(1000, live((cx) => cx.notify())); // status, title and the needs badge follow the agents
    // The inbox re-renders once when the waiting pulse's window opens or closes (lib.js pulsing; the dbar ticks anyway).
    if (role === "inbox") cx.timer.every(1000, (cx) => { const on = pulsing(); if (on !== this.pulse) { this.pulse = on; cx.notify(); } });
    if (role === "composer") initComposer(this, cx);
    if (role === "usage" || role === "colors") popupOpened(role); // popup toggles: phone.js
    if (POPUPS.includes(role)) startEnter(this, cx);
  }

  async close() {
    if (this.role === "usage" || this.role === "colors") popupClosed(this.role);
  }

  // The shown card's screen: read every PREVIEW_MS while the inbox shows the Needs you tab (polls.js pollPreview).
  previewTick(cx) {
    if (detailOpen() || this.tab !== "needs") return;
    const snap = snapshot();
    const { r } = currentCard(this, needsRows(snap, this.openKey(snap)));
    if (!r) return;
    const force = this.pvForce === true;
    if (force) this.pvForce = false;
    pollPreview(this, cx, r.address, force); // redraws when the text arrives
  }

  // ---- the machine filter: the person's choice (kept), else All ----
  openKey(snap) {
    if (this.openState === undefined) {
      try { this.openState = JSON.parse(localStorage.getItem("open") ?? "null"); } catch { this.openState = null; }
    }
    const st = this.openState;
    if (st?.set && (st.key === ALL || snap.mBy.has(st.key))) return st.key;
    return ALL;
  }
  lastSpaces() {
    if (!this.visited) { try { this.visited = JSON.parse(localStorage.getItem("visited") ?? "{}"); } catch { this.visited = {}; } }
    return this.visited;
  }
  // Remember the focused space per machine, follow focus across machines (unless All is showing),
  // and keep the window's scheme in step with the focused machine.
  watchFocus(cx) {
    const snap = snapshot();
    const id = snap.foc?.space ?? null;
    this.applyScheme(snap);
    if (id === this.lastFocus) return;
    this.lastFocus = id;
    const sp = id && snap.spaces.find(s => s.id === id);
    if (sp && cx) {
      const open = this.openKey(snap);
      if (open !== ALL && open !== sp.machine) { this.setOpen(sp.machine); cx.notify(); }
    }
    if (sp) {
      const v = this.lastSpaces();
      if (v[sp.machine] !== id) { v[sp.machine] = id; try { localStorage.setItem("visited", JSON.stringify(v)); } catch { /* storage unavailable */ } }
    }
  }
  // The whole window wears the focused space's machine scheme. The inbox on All machines shows every machine, so it
  // wears the neutral Storm scheme; an opened terminal (the detail view) wears its own machine's, from All too.
  // Checked every tick, so a color picked for the focused machine applies at once. app.theme sets the layout's theme.
  applyScheme(snap) {
    const sp = snap.foc && snap.spaces.find(s => s.id === snap.foc.space);
    const key = sp?.machine;
    const neutral = this.openKey(snap) === ALL && !detailOpen();
    if (key == null && !neutral) return;
    const theme = neutral ? ALL_THEME : machineScheme(key).theme;
    if (theme === this.appliedTheme) return;
    this.appliedTheme = theme;
    run("app.theme", { name: theme });
  }
  setOpen(key) {
    this.openState = { set: true, key };
    try { localStorage.setItem("open", JSON.stringify(this.openState)); } catch { /* storage unavailable */ }
  }

  // The layout only makes sense at zoom ~ window width / DESIGN_W (every px in it is designed px). There is no
  // layout-level zoom and no "set zoom" command, only app.zoom_in / app.zoom_out (one 0.1 step each, written to
  // settings.json by the app). So: every step still needed at once on a 400 ms tick (one at a time redrew the whole
  // layout 4-5 times, 400 ms apart), checked again on the next tick until the zoom is within 0.05 of the target, then
  // stop for good (until the layout is loaded again), so a later manual zoom is never fought.
  fitWanted() {
    const o = layoutOption("fit_zoom");
    if (typeof o === "boolean") { if (shared(FIT_KEY) !== o) setShared(FIT_KEY, o); return o; }
    const kept = shared(FIT_KEY);
    return typeof kept === "boolean" ? kept : this.propFit;
  }
  // Switched on again: fit once more (a fit that finished earlier stays finished until then).
  syncFit() {
    const want = this.fitWanted();
    if (want === this.fitZ) return;
    this.fitZ = want;
    if (want) { this.zoomDone = false; this.zoomSteps = 0; this.zoomPending = null; }
  }
  fitZoom() {
    if (this.zoomDone || !(WIN.w > 0)) return;
    const target = Math.min(3, Math.max(0.5, Math.round((WIN.w / DESIGN_W) * 10) / 10));
    const z = Math.round(zoom() * 10) / 10;
    if (Math.abs(z - target) < 0.05 || (this.zoomSteps ?? 0) >= 30) { this.zoomDone = true; return; }
    // A batch still landing (the setting lags the commands): wait for it, up to 1.5 s, rather than step again from a
    // stale zoom and overshoot.
    const p = this.zoomPending;
    if (p && Math.abs(z - p.to) >= 0.05 && Date.now() - p.at < 1500) return;
    if (typeof shared(ZOOM_BEFORE) !== "number") setShared(ZOOM_BEFORE, z);
    const n = Math.max(1, Math.min(Math.round(Math.abs(target - z) * 10), 30 - (this.zoomSteps ?? 0)));
    this.zoomSteps = (this.zoomSteps ?? 0) + n;
    this.zoomPending = { to: Math.round((z + (target > z ? n : -n) / 10) * 10) / 10, at: Date.now() };
    for (let i = 0; i < n; i++) run(target > z ? "app.zoom_in" : "app.zoom_out", {});
  }

  // Every role gets the design's 13 px body size as its base.
  render() {
    windowHidden(); // read here so the view draws again when the window shows (the poll timers pause while it is hidden)
    if (this.role === "inbox") this.syncFit();
    else if (this.role === "dbar") this.fitWanted(); // publishes the option for the inbox's timer
    const el = this.renderRole().text_size(13);
    return POPUPS.includes(props()?.role) ? enter(el, this.shown, -4) : el;
  }

  renderRole() {
    switch (props()?.role) {
      case "inbox": return renderInbox(this);
      case "dbar": return renderDbar(this);
      case "sheet": return renderSheetHead();
      case "composer": return renderComposer(this);
      case "usage": return renderUsage();
      case "colors": return renderColorsPopup();
      default: return div();
    }
  }
}
