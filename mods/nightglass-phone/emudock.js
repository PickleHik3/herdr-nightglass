// nightglass-phone: Android emulators on the phone. The desktop layout splits an emulator dock (mods/nightglass-emu)
// beside an agent that holds an android-control lease; the phone has no room for it. Run by the inbox role's timers
// (main.js), whose copy lives while the detail view shows, by openDetail (detail.js), so the zoom lands at once, and by
// the slim bar's timer:
//  - every 5 s the leases are read on the lease machine (leases.js, a copy of the desktop's) and the agents holding one
//    are shared as `nightglass.emu.live`, the desktop launcher's key, for the phone glyph in the slim bar (detail.js);
//  - the detail view shows the agent's pane alone (pane.zoom) when its tab holds a dock, so the terminal gets the full
//    width. Once per dock: zoomed out by hand, a tab stays as the person left it until a new dock comes. Zoom belongs
//    to this window; the docks handled here are listed (emuzoom.js ZOOM_KEY) for the next layout shown to zoom out again.
import { run, exec, machines, panes, focused, shared, setShared, appHome } from "herdr";
import { readFile } from "fs/promises";
import { LEASE_SCRIPT, VIEWS_FILE, loadViews, viewsKnown, leaseMachine, useLeaseMachine, parseLeases, liveLeases, leaseAddress } from "./leases.js";
import { EMU_LIVE_KEY, ZOOM_KEY, liveList, dockZoom, zoomList, zoomSeen, freshList } from "./emuzoom.js";
import { detailOpen, detailAddress } from "./phone.js";

export const LEASE_MS = 5000;
const STALE_MS = 30000; // no good read for this long: the glyphs go

// One per load of the mod: the lease read's state, and whether the zoom list was checked against this window yet.
const ST = { busy: false, at: 0, okAt: Date.now(), fresh: false };
const share = (live) => { if (shared(EMU_LIVE_KEY) !== live) { setShared(EMU_LIVE_KEY, live); return true; } return false; };

export function pollEmuLeases(cx) {
  const st = ST;
  // The inbox's and the slim bar's timers both call this (a layout loaded on the detail view has no inbox copy).
  if (st.busy || Date.now() - st.at < LEASE_MS - 500) return;
  loadViews(() => readFile(`${appHome()}/${VIEWS_FILE}`, "utf8")); // which views there are (leases.js); an edit counts on a later read
  if (!viewsKnown()) return;
  st.at = Date.now();
  // No views, or no machine of that name: nothing to read, no exec, no glyphs.
  if (!useLeaseMachine(machines())) { if (share("")) cx.notify(); return; }
  st.busy = true;
  cx.spawn(async (cx) => {
    let live = null;
    try {
      const r = await exec("sh", ["-c", LEASE_SCRIPT], { on: leaseMachine(), timeout: 15000 });
      if (r.code === 0) live = liveList(liveLeases(parseLeases(r.stdout), Math.floor(Date.now() / 1000)), leaseAddress);
    } catch { live = null; }
    st.busy = false;
    if (live != null) st.okAt = Date.now();
    else if (Date.now() - st.okAt > STALE_MS) live = ""; // unreachable for a while; until then keep what shows
    if (live != null && share(live)) cx.notify();
  });
}

// The shown tab holds a dock: zoom the agent's pane (once per tab, see above).
export function zoomDockTab() {
  if (!detailOpen()) return;
  const ps = panes() ?? [];
  if (!ST.fresh) { ST.fresh = true; setShared(ZOOM_KEY, freshList(shared(ZOOM_KEY), ps)); }
  const tab = focused()?.tab;
  if (!tab) return;
  const list = shared(ZOOM_KEY);
  const { docks, pane } = dockZoom(ps, tab, detailAddress());
  if (!docks.length || zoomSeen(list, tab, docks)) return; // no dock yet (one may come: look again next tick), or handled
  setShared(ZOOM_KEY, zoomList(list, tab, docks, ps, !!pane)); // zoomed now, or already by the person: leave it be
  if (pane) run("pane.zoom", { pane });
}
