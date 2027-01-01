// nightglass: opens the dock (mods/nightglass-emu) beside an agent that shows a view: an emulator it leased, or anything
// else in the views file (leases.js).
// The sidebar's timer runs emuTick every second (main.js, desktop only). Every 5 s it reads the leases on the lease
// machine (leases.js); for each live lease whose terminal has a pane and no dock of its own yet (leases.js dockOf: each
// agent has its own, beside it), it splits that pane to the right with the dock. The dock sizes itself and closes its
// own pane when the leases end.
// No imports from Herdr: its calls come in as `api`, so node can test this file (scripts/check-emu.mjs).
import { liveLeases, parseLeases, leaseAddress, LEASE_SCRIPT, leaseMachine, useLeaseMachine, viewsKnown, DOCK_MOD, dockOf } from "./leases.js";

const LEASE_MS = 5000;     // how often the leases are read
const SETTLE_MS = 2000;    // a lease is acted on after being seen without a dock this long (startup, other windows)
const WAIT_MS = 8000;      // after the split, wait this long for the dock's pane; none: the claim is not marked done

// ---- the claim: the agent terminal's own `nightglass.emu` label ----
// Splits live in the core, so every window connected to it (on every device) would split. The first to claim the
// agent's terminal splits; the others see the claim, then the dock. Values (`hc label <t> nightglass.emu=<value>`):
//   <window>:<ms>:<lease>          a claim, first try (<lease>: the earliest `since` of the terminal's live leases)
//   <window>:<ms>:<lease>:2        a takeover of a stale claim, the second and last try
//   <window>:<ms>:<lease>:done     split (or found a dock): final for that lease
// A claim for an older lease counts for nothing, so leasing again (a new `since`) opens a new dock, while a dock the
// person closed stays closed until then. Timing follows hdw.js.
export const LABEL = "nightglass.emu";
const CONFIRM_MS = 1500;
const CLAIM_WAIT_MS = 3000;
const STALE_MS = 20000;
const RETRY_MS = 30000;
const LIVE_STALE_MS = 30000; // no good lease read for this long: the shared list of live emulators is emptied

export const newWindowId = () => Math.random().toString(36).slice(2, 10) || "w";
export const emuLabelArgs = (address, value) => ["label", address, `${LABEL}=${value}`];
export function parseEmuClaim(v) {
  if (typeof v !== "string" || !v) return null;
  const [win, ms, lease, kind] = v.split(":");
  return { win, ms: Number(ms), lease: lease ?? "", done: kind === "done", retry: kind === "2" };
}
// A claim covers a lease when it is for the same lease id, or was written after the agent's earliest live lease had
// begun (30 s of clock difference allowed). So releasing one of an agent's several leases (the earliest, which changes
// the id) does not reopen a dock the person closed, in any window, however long it has run; a lease taken after the
// claim was written is new and opens a dock again.
export const COVER_SKEW_MS = 30000;
export const claimCovers = (c, w) => !!c && (c.lease === w.lease || Number(w.lease) * 1000 + COVER_SKEW_MS < c.ms);
const claimOf = (t) => t?.labels?.[LABEL] || null;

export const newEmuState = (id = newWindowId()) => ({ id, leases: null, readAt: -Infinity, reading: false, claim: null, pending: null, seen: {}, stale: {} });

// Every agent terminal with a live lease: { address, lease } (lease: the earliest `since`, as a string).
export function wantedDocks(leases) {
  const by = new Map();
  for (const l of leases ?? []) {
    const a = leaseAddress(l);
    const s = String(l.since || 0);
    if (!by.has(a) || Number(s) < Number(by.get(a))) by.set(a, s);
  }
  return [...by].map(([address, lease]) => ({ address, lease }));
}

// The agents with a live emulator, for the sidebar's phone glyph: a shared value (setShared), "addr,addr" sorted.
export const EMU_LIVE_KEY = "nightglass.emu.live";
export const emuLive = (value, address) => typeof value === "string" && value.split(",").includes(address);
const liveList = (leases) => [...new Set(leases.map(leaseAddress))].sort().join(",");
// The phone layout shows an agent's pane alone over its dock (pane.zoom; nightglass-phone emudock.js) and lists the
// docks it handled under this key, [{ tab, dock, zoomed }]. Zoom belongs to the window, so this layout zooms out the ones the
// phone zoomed: in each, the zoomed pane (pane.zoom toggles). Same key and format in nightglass-phone/emuzoom.js and
// layout-cycle.
export const PHONE_ZOOM_KEY = "nightglass-phone.emuZoom";
export const phoneUnzoom = (list, panes) => {
  const tabs = new Set((Array.isArray(list) ? list : []).filter(e => e?.zoomed).map(e => e.tab));
  return (panes ?? []).filter(p => p.zoomed && tabs.has(p.tab)).map(p => p.pane);
};
// The live emulators and their agents, for the board's Emulators panel (board.js, emuboard.js): a shared value,
// [{ slot, address, target? }] by slot. Empty when none (or the lease machine can't be read, as for the live list).
export const EMU_DEVS_KEY = "nightglass.emu.devs";
const devList = (leases) => [...leases].sort((a, b) => a.slot.localeCompare(b.slot)).map(l => ({ slot: l.slot, address: leaseAddress(l), ...(l.target ? { target: l.target } : {}) }));

// One step. `state`: newEmuState(). `api`: { panes, terminals, focused, run, readLeases() -> Promise<string>,
// label(address, value) -> Promise, machines?, busy?() -> bool, share?(text) }. One claim or one split at a time per
// window. `busy`: this window's other placers (hdw.js, tbplace.js) have a placement in flight; they focus a pane and
// act on it, so the split waits (the claim stays, well inside STALE_MS). `machines`: a machine's layout must be
// `ready` before a claim: Herdr refuses pane.split while it is not (hdw.js does the same). Returns true when it acted.
export function emuTick(state, api, now) {
  if (!state.reading && now - state.readAt >= LEASE_MS) {
    state.reading = true;
    state.readAt = now;
    let p;
    try { p = Promise.resolve(api.readLeases()); } catch (e) { p = Promise.reject(e); }
    p.then((text) => {
      state.okAt = now;
      state.failedAt = null;
      state.leases = liveLeases(parseLeases(text), Math.floor(now / 1000));
      const live = liveList(state.leases);
      if (live !== state.live) { state.live = live; api.share?.(live); }
      const devs = devList(state.leases), sig = JSON.stringify(devs);
      if (sig !== state.devs) { state.devs = sig; api.shareDevs?.(devs); }
    },
      () => { state.failedAt = now; /* unreachable: keep what we had */ })
      .finally(() => { state.reading = false; });
  }
  // The lease machine can't be read (a read failed, and none has worked for 30 s): the sidebar's phone glyphs go. Only
  // after a failed read, so a window that was hidden for a while doesn't empty the list before its first new read.
  state.startAt ??= now;
  if (state.failedAt != null && now - (state.okAt ?? state.startAt) > LIVE_STALE_MS && state.live !== "") {
    state.live = ""; api.share?.("");
    state.devs = "[]"; api.shareDevs?.([]);
  }
  if (!state.leases) return false;

  const panes = api.panes() ?? [];
  const terms = api.terminals() ?? [];
  const paneBy = new Map();
  for (const p of panes) if (p.terminal) paneBy.set(p.terminal, p);
  const termBy = new Map(terms.map(t => [t.address, t]));
  const hasDock = (tab, address) => !!dockOf(panes, tab, address);
  const write = (address, value) => {
    const c = { address, value, ok: false, failed: false, wrote: null };
    try { Promise.resolve(api.label(address, value)).then(() => { c.ok = true; }, () => { c.failed = true; }); }
    catch { c.failed = true; }
    return c;
  };
  const done = (address, lease) => write(address, `${state.id}:${now}:${lease}:done`);

  const pend = state.pending;
  if (pend) {
    if (!hasDock(pend.tab, pend.address) && now - pend.since < WAIT_MS) return false;
    // Done only once the dock's pane is seen. None: the claim stays as it is, goes stale, and a window (this one
    // too) tries once more, as hdw.js does.
    if (hasDock(pend.tab, pend.address)) done(pend.address, pend.lease);
    state.pending = null;
    return true;
  }

  const wants = wantedDocks(state.leases);
  const live = new Set(wants.map(w => w.address));
  for (const w of wants) {
    const v = claimOf(termBy.get(w.address)), s = state.stale[w.address];
    const p = paneBy.get(w.address);
    if (!v || (p && hasDock(p.tab, w.address))) delete state.stale[w.address];
    else if (!s || s.value !== v) state.stale[w.address] = { value: v, since: now };
  }
  for (const k of ["seen", "stale"]) for (const a of Object.keys(state[k])) if (!live.has(a)) delete state[k][a];

  const cl = state.claim;
  if (cl) {
    if (cl.failed) { state.claim = null; state.seen[cl.address] = now + RETRY_MS - SETTLE_MS; return false; }
    if (!cl.ok) return false;
    cl.wrote ??= now;
    if (now - cl.wrote < CONFIRM_MS) return false;
    const w = wants.find(x => x.address === cl.address);
    const v = claimOf(termBy.get(cl.address));
    if (!w || (v && v !== cl.value)) { state.claim = null; return false; } // lease gone, or another window won
    if (!v) {
      if (now - cl.wrote >= CLAIM_WAIT_MS) { state.claim = null; state.seen[cl.address] = now + RETRY_MS - SETTLE_MS; }
      return false;
    }
    // Ours: split, unless its pane went or a dock showed up meanwhile.
    const p = paneBy.get(w.address);
    if (!p || hasDock(p.tab, w.address)) { state.claim = null; done(w.address, w.lease); return true; }
    if (api.busy?.() || !isReady(api, w.address)) return false;
    state.claim = null;
    const foc = api.focused?.() ?? null;
    try {
      api.run("pane.split", { direction: "right", pane: p.pane, mod: DOCK_MOD, props: { terminal: w.address, tab: p.tab, at: now } });
    } catch { return true; } // the claim goes stale and is taken over once
    restoreFocus(api, foc, panes);
    state.pending = { address: w.address, lease: w.lease, tab: p.tab, since: now };
    return true;
  }

  for (const w of wants) {
    const p = paneBy.get(w.address);
    if (!p || hasDock(p.tab, w.address)) { delete state.seen[w.address]; continue; }
    const v = claimOf(termBy.get(w.address));
    const c = parseEmuClaim(v);
    let kind = "";
    if (c && claimCovers(c, w)) {
      const s = state.stale[w.address];
      if (c.done || c.retry || !s || now - s.since < STALE_MS) { delete state.seen[w.address]; continue; }
      kind = ":2";
    }
    if (!isReady(api, w.address)) continue;
    if (now - (state.seen[w.address] ??= now) < SETTLE_MS) continue;
    state.claim = write(w.address, `${state.id}:${now}:${w.lease}${kind}`);
    return true;
  }
  return false;
}

// The machine of an address has a ready layout (unknown machine, or no `machines`: ready, as in hdw.js).
function isReady(api, address) {
  const i = address.indexOf("/"), name = i < 0 ? null : address.slice(0, i);
  const m = (api.machines?.() ?? []).find(x => (x.name ?? null) === name);
  return (m?.layout ?? "ready") === "ready";
}

// For the other placers' `busy`: this window has split a dock whose pane has not shown yet (focus is moving).
export const emuBusy = (state) => !!state?.pending;

// Focus back where the person had it (the split takes it): their pane, else (a layout terminal block) their terminal.
function restoreFocus(api, f, panes) {
  if (!f) return;
  if (f.pane && panes.some(p => p.pane === f.pane)) api.run("pane.focus", { pane: f.pane });
  else if (!f.pane && f.terminal) api.run("pane.focus", { terminal: f.terminal });
}

// The sidebar's hook (main.js): a 1 s timer, idle while the window is hidden. `h`: Herdr's { run, panes, terminals,
// focused, machines, exec, hc, shared, setShared }, lib.js windowHidden as `hidden` and `busy` (see emuTick). Returns
// the state, for emuBusy.
export function startEmuLauncher(cx, h) {
  const state = newEmuState();
  const ok = (r) => { if (r.code !== 0) throw new Error(r.stderr || r.stdout); return r.stdout; };
  const api = { run: h.run, panes: h.panes, terminals: h.terminals, focused: h.focused, machines: h.machines, busy: h.busy,
    // No views, or no machine of that name: nothing to read, no exec.
    readLeases: () => {
      const ms = h.machines?.();
      if (!useLeaseMachine(ms)) return Promise.resolve("now=\n");
      return h.exec("sh", ["-c", LEASE_SCRIPT], { on: leaseMachine(), timeout: 15000 }).then(ok);
    },
    label: (addr, value) => h.hc(emuLabelArgs(addr, value)).then(ok),
    share: (text) => { if (h.shared?.(EMU_LIVE_KEY) !== text) h.setShared?.(EMU_LIVE_KEY, text); },
    shareDevs: (devs) => { if (JSON.stringify(h.shared?.(EMU_DEVS_KEY) ?? []) !== JSON.stringify(devs)) h.setShared?.(EMU_DEVS_KEY, devs); } };
  cx.timer.every(1000, () => {
    if (!viewsKnown()) return; // main.js reads the views file
    if (h.hidden?.()) { state.failedAt = null; state.okAt = null; state.startAt = null; return; } // starts afresh when shown
    try { emuTick(state, api, Date.now()); } catch { state.pending = null; state.claim = null; }
  });
  return state;
}
