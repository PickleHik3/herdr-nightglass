// nightglass-phone: the pure parts of emudock.js (emulators on the phone). No imports, so node can test them
// (scripts/check-emu.mjs).

// The desktop launcher's key and format (mods/nightglass/emu.js): the agents holding a live emulator lease, "addr,addr"
// sorted.
export const EMU_LIVE_KEY = "nightglass.emu.live";
export const emuLive = (value, address) => typeof value === "string" && !!address && value.split(",").includes(address);
export const liveList = (leases, addressOf) => [...new Set(leases.map(addressOf))].sort().join(",");

// The docks the phone layout has handled in this window: [{ tab, dock, zoomed }] (`dock`: the dock's pane id),
// `zoomed` when it zoomed the agent's pane itself (false: something was zoomed already, left alone). A listed dock is
// not handled again, so a tab the person zoomed out stays so; a new dock (a new lease) in the same tab is. The next
// layout shown zooms out the `zoomed` ones and empties the list (mods/nightglass/emu.js phoneUnzoom, layout-cycle),
// so coming back zooms afresh. A phone that only ever shows this layout never empties it: when the mod loads,
// freshList drops what the window no longer shows zoomed (zoom lost in a restart), so those are zoomed again.
export const ZOOM_KEY = "nightglass-phone.emuZoom";
export const DOCK_MOD = "nightglass-emu";

// For the shown tab: { dock, pane }. `dock`: the pane id of the tab's emulator dock, or null. `pane`: the pane to zoom so the
// terminal fills the phone, or null when there is none or something in the tab is zoomed already. The pane is the
// focused terminal pane, else the pane of `address` (the terminal the detail view opened), else the tab's first
// terminal pane.
export function dockZoom(panes, tab, address) {
  const mine = tab ? (panes ?? []).filter(p => p.tab === tab) : [];
  const dock = mine.find(p => p.mod === DOCK_MOD)?.pane ?? null;
  if (!dock || mine.some(p => p.zoomed)) return { dock, pane: null };
  const terms = mine.filter(p => p.terminal);
  return { dock, pane: (terms.find(p => p.focused) ?? terms.find(p => p.terminal === address) ?? terms[0])?.pane ?? null };
}

const entries = (list) => (Array.isArray(list) ? list : []).filter(e => e && typeof e.tab === "string");
export const zoomSeen = (list, tab, dock) => entries(list).some(e => e.tab === tab && e.dock === dock);
// The list after handling `dock` in `tab`: tabs that no longer exist drop out, so it never grows.
export const zoomList = (list, tab, dock, panes, zoomed) => {
  const tabs = new Set((panes ?? []).map(p => p.tab));
  return [...entries(list).filter(e => e.tab !== tab && tabs.has(e.tab)), { tab, dock, zoomed: !!zoomed }];
};
// The list as the mod loads: only tabs that exist, and of those it zoomed only the ones still zoomed.
export const freshList = (list, panes) => {
  const tabs = new Set((panes ?? []).map(p => p.tab));
  const zoomedTabs = new Set((panes ?? []).filter(p => p.zoomed).map(p => p.tab));
  return entries(list).filter(e => tabs.has(e.tab) && (!e.zoomed || zoomedTabs.has(e.tab)));
};
