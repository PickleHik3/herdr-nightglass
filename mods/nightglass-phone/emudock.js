// nightglass-phone: Android emulators on the phone. The desktop layout splits an emulator dock (mods/nightglass-emu)
// beside an agent that holds an android-control lease; the phone has no room for it. Run by the inbox role's timers
// (main.js), whose copy lives while the detail view shows, by openDetail (detail.js), so the zoom lands at once, and by
// the slim bar's timer:
//  - every 5 s the leases are read on the lease machine (leases.js, a copy of the desktop's) and the agents holding one
//    are shared as `nightglass.emu.live`, the desktop launcher's key, for the phone glyph in the slim bar (detail.js);
//  - the detail view shows the agent's pane alone (pane.zoom) when its tab holds a dock, so the terminal gets the full
//    width. Once per tab while this layout shows: zoomed out by hand, a tab stays as the person left it. Zoom belongs
//    to this window; the tabs handled here are listed (emuzoom.js ZOOM_KEY) for the next layout shown to zoom out again.
import { run, exec, machines, panes, focused, shared, setShared } from "herdr";
import { LEASE_SCRIPT, leaseMachine, useLeaseMachine, parseLeases, liveLeases, leaseAddress } from "./leases.js";
import { EMU_LIVE_KEY, ZOOM_KEY, liveList, dockZoom, zoomList, zoomSeen } from "./emuzoom.js";
import { detailOpen, detailAddress } from "./phone.js";

export const LEASE_MS = 5000;
const STALE_MS = 30000; // no good read for this long: the glyphs go

// The lease read's state, one per load of the mod.
const ST = { busy: false, okAt: Date.now() };
const share = (live) => { if (shared(EMU_LIVE_KEY) !== live) { setShared(EMU_LIVE_KEY, live); return true; } return false; };

export function pollEmuLeases(cx) {
  const st = ST;
  if (st.busy) return;
  // No machine of that name (a gallery install without one): nothing to read, no exec, no glyphs.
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
  const tab = focused()?.tab;
  const list = shared(ZOOM_KEY);
  if (!tab || zoomSeen(list, tab)) return;
  const ps = panes() ?? [];
  const { dock, pane } = dockZoom(ps, tab, detailAddress());
  if (!dock) return; // a dock may still come: look again next tick
  setShared(ZOOM_KEY, zoomList(list, tab, ps, !!pane)); // zoomed now, or already by the person: leave it from here on
  if (pane) run("pane.zoom", { pane });
}
