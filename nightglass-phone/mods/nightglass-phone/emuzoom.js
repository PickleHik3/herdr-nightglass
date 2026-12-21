// nightglass-phone: the pure parts of emudock.js (emulators on the phone). No imports, so node can test them
// (scripts/check-emu.mjs).

// The desktop launcher's key and format (mods/nightglass/emu.js): the agents holding a live emulator lease, "addr,addr"
// sorted.
export const EMU_LIVE_KEY = "nightglass.emu.live";
export const emuLive = (value, address) => typeof value === "string" && !!address && value.split(",").includes(address);
export const liveList = (leases, addressOf) => [...new Set(leases.map(addressOf))].sort().join(",");

// The tabs with a dock the phone layout has handled in this window: [{ tab, zoomed }], `zoomed` when it zoomed the
// agent's pane itself (false: something was zoomed already, left alone). A listed tab is not zoomed again, so one the
// person zoomed out stays so. The next layout shown zooms out the `zoomed` ones and empties the list
// (mods/nightglass/emu.js phoneUnzoom, layout-cycle), so coming back zooms afresh.
export const ZOOM_KEY = "nightglass-phone.emuZoom";
export const DOCK_MOD = "nightglass-emu";

// For the shown tab: { dock, pane }. `dock`: the tab holds an emulator dock pane. `pane`: the pane to zoom so the
// terminal fills the phone, or null when there is none or something in the tab is zoomed already. The pane is the
// focused terminal pane, else the pane of `address` (the terminal the detail view opened), else the tab's first
// terminal pane.
export function dockZoom(panes, tab, address) {
  const mine = tab ? (panes ?? []).filter(p => p.tab === tab) : [];
  const dock = mine.some(p => p.mod === DOCK_MOD);
  if (!dock || mine.some(p => p.zoomed)) return { dock, pane: null };
  const terms = mine.filter(p => p.terminal);
  return { dock, pane: (terms.find(p => p.focused) ?? terms.find(p => p.terminal === address) ?? terms[0])?.pane ?? null };
}

const entries = (list) => (Array.isArray(list) ? list : []).filter(e => e && typeof e.tab === "string");
export const zoomSeen = (list, tab) => entries(list).some(e => e.tab === tab);
// The list after handling `tab`: tabs that no longer exist drop out, so it never grows.
export const zoomList = (list, tab, panes, zoomed) => {
  const tabs = new Set((panes ?? []).map(p => p.tab));
  return [...entries(list).filter(e => e.tab !== tab && tabs.has(e.tab)), { tab, zoomed: !!zoomed }];
};
