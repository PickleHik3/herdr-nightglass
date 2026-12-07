// nightglass: terminal-browser panes. tools/herdr-tb/herdr-tb.mjs answers terminal-browser's terminal API for hc
// terminals. Its `split` starts the browser as a background hc terminal (a sub-agent of the calling agent that outlives
// it) WITHOUT herdr.space/herdr.tab labels, so the app adopts nothing; the browser only carries a request label.
// Two jobs, both from the terminals' labels:
//   placing  `ng.place=<direction>,<from terminal>,<size>`: give the browser a pane beside the `from` (anchor) pane
//   focusing `ng.focus=<ms>`: focus that terminal's pane
// No imports: Herdr's calls come in as `api`, so node can test this file (scripts/check-tbplace.mjs).
//
// Placing works as hdw.js places workers. Every window on every device runs this; the claim lives on the browser's own
// `ng.placed` label in the core they share (`hc label`, last write wins):
//   <window>:<ms>         a claim, first try
//   <window>:<ms>:2       a takeover of a stale claim, the second and last try
//   <window>:<ms>:done    the browser's pane was seen (placed here, or it had one already): final
// A window confirms its claim by reading the label back, focuses the anchor's pane and runs terminal.keep {place:
// right | down}; for left/up it swaps the two panes afterwards. `done` is written in the tick that sees the pane, and
// nothing ever acts on a done request again: a later Send back (park) is the person's choice and stays.
// A first claim that this window saw unchanged for STALE_MS while the browser had no pane (its window died, or its keep
// failed) may be taken over once (`:2`), as in hdw.js.
//
// Only a window that shows the anchor's pane claims. When none does (the agent's pane closed), nothing is placed and no
// fallback tab is opened: the browser stays a background terminal that agents still drive with `terminal-browser
// action`, and the person can show it with Herdr's own terminal commands (the sub-agent's peek and Keep, or
// terminal.keep).
//
// Size: the border BETWEEN anchor and browser moves, nothing else. Each step resizes the pane on the side the border
// moves away from (its border in that direction is the shared one), so a third pane next to either is never touched;
// both panes must still share a tab before each step.

const CONFIRM_MS = 1000;      // after its write, a window reads the label back no sooner than this ...
const CLAIM_WAIT_MS = 3000;   // ... and gives up when no value shows by this
const SETTLE_MS = 1000;       // a request is claimed after being seen without a pane this long
const WAIT_MS = 8000;         // terminal.keep finishes in the background: wait this long for the pane, then give up
const STALE_MS = 20000;       // a placer writes done within CONFIRM_MS + WAIT_MS, so 20 s never cuts one off
const RETRY_MS = 30000;       // a failed label write: try that request again after this
const FOCUS_WAIT_MS = 15000;  // a focus request waits this long for its pane to show here
const SIZE_STEPS = 6;         // resize steps toward the asked size
const CELL_PX = { cols: 9, rows: 17 }; // first guess for the px of a cell, learned from the first step

export const newWindowId = () => Math.random().toString(36).slice(2, 10) || "w";
export const newTbState = (id = newWindowId()) => ({ id, seen: {}, stale: {}, marked: {}, focus: {}, claim: null, pending: null, booted: false });

const machineOf = (addr) => { const i = String(addr).indexOf("/"); return i < 0 ? null : addr.slice(0, i); };
const qualify = (addr, id) => { const m = machineOf(addr); return m && !String(id).includes("/") ? `${m}/${id}` : id; };
const live = (t) => (t?.state ?? "live") === "live";
const claimOf = (t) => t?.labels?.["ng.placed"] || null;
const kindOf = (v) => String(v).split(":")[2]; // undefined: a first claim; "2": a takeover; "done"

// "right,t142,0.4" -> { direction, from, size } (size null: the app's default), or null.
const SIDES = ["right", "left", "down", "up"];
export function parsePlace(v) {
  if (typeof v !== "string") return null;
  const [direction, from, size] = v.split(",");
  if (!SIDES.includes(direction) || !from) return null;
  const n = Number(size);
  return { direction, from, size: size && n > 0 && n < 1 ? n : null };
}

// One step, every second from the title bar (main.js). `api`: { run, terminals, panes, focused, machines,
// label(address, "key=value") -> Promise, get(address) -> Promise<hc get json> }. One claim or one placement at a time.
export function tbTick(state, api, now) {
  const terms = api.terminals() ?? [];
  if (!terms.length) return false; // the core is still connecting: not a start yet
  const panes = api.panes() ?? [];
  const paneBy = new Map();
  for (const p of panes) if (p.terminal) paneBy.set(p.terminal, p);
  const write = (address, kv) => {
    const c = { address, ok: false, failed: false, wrote: null };
    try { Promise.resolve(api.label(address, kv)).then(() => { c.ok = true; }, () => { c.failed = true; }); }
    catch { c.failed = true; }
    return c;
  };
  const done = (address) => write(address, `ng.placed=${state.id}:${now}:done`);

  const acted = focusTick(state, api, terms, paneBy, now);
  state.booted = true;
  if (state.pending) return step(state, state.pending, api, terms, panes, paneBy, now, done, acted) || acted;

  // Requests: live terminals with a valid ng.place. Forget the rest; watch claims for staleness.
  const reqs = new Map();
  for (const t of terms) {
    const req = live(t) && parsePlace(t.labels?.["ng.place"]);
    if (!req) continue;
    reqs.set(t.address, { t, req });
    const v = claimOf(t), s = state.stale[t.address];
    if (!v || paneBy.has(t.address)) delete state.stale[t.address];
    else if (!s || s.value !== v) state.stale[t.address] = { value: v, since: now };
  }
  for (const k of ["seen", "stale", "marked"]) for (const a of Object.keys(state[k])) if (!reqs.has(a)) delete state[k][a];

  const cl = state.claim;
  if (cl) {
    if (cl.failed) { state.claim = null; state.seen[cl.address] = now + RETRY_MS - SETTLE_MS; return acted; }
    if (!cl.ok) return acted;
    cl.wrote ??= now;
    if (now - cl.wrote < CONFIRM_MS) return acted;
    const r = reqs.get(cl.address);
    const v = r ? claimOf(r.t) : null;
    if (!r || (v && v !== cl.value)) { state.claim = null; return acted; } // gone, or lost
    if (!v) {
      if (now - cl.wrote >= CLAIM_WAIT_MS) { state.claim = null; state.seen[cl.address] = now + RETRY_MS - SETTLE_MS; }
      return acted;
    }
    // Ours: place it, unless this window's other placer (hdw.js, `api.busy`) has a keep in flight: focus and keep act
    // on the focused pane, so one placement at a time per window. The claim waits (well inside STALE_MS).
    if (paneBy.has(cl.address)) { state.claim = null; done(cl.address); return true; }
    if (api.busy?.()) return acted;
    state.claim = null;
    const anchor = paneBy.get(qualify(cl.address, r.req.from));
    if (!anchor) return true; // the agent's pane closed meanwhile: nothing to place it beside (see the header)
    const foc = api.focused();
    const moved = foc?.pane !== anchor.pane;
    if (moved) api.run("pane.focus", { pane: anchor.pane });
    api.run("terminal.keep", { terminal: cl.address, place: r.req.direction === "left" || r.req.direction === "right" ? "right" : "down" });
    state.pending = { address: cl.address, req: r.req, anchor: anchor.pane, from: anchor.terminal, since: now,
      focus: foc ? { pane: foc.pane, terminal: foc.terminal } : null, moved, user: false, placed: false,
      at: now, steps: 0, probe: null, perCell: null, last: null };
    return true;
  }

  // A request with a pane and no done claim (the person kept it, or a keep landed after its placer gave up): mark it
  // done, once, so nothing places it again after a Send back. One with a claim waits WAIT_MS first: its placer
  // writes done itself in the tick that sees the pane.
  let marked = false;
  for (const [addr, { t }] of reqs) {
    const v = claimOf(t);
    if (!paneBy.has(addr) || kindOf(v) === "done") { delete state.marked[addr]; continue; }
    if (state.marked[addr] === true || (v && now - (state.marked[addr] ??= now) < WAIT_MS)) continue;
    state.marked[addr] = true;
    done(addr);
    marked = true;
  }

  const ready = new Map((api.machines?.() ?? []).map(m => [m.name ?? null, m.layout]));
  for (const [addr, { t, req }] of reqs) {
    const v = claimOf(t), s = state.stale[addr];
    const kind = !v ? "" : kindOf(v) === undefined && s && now - s.since >= STALE_MS ? ":2" : null; // only a stale first claim is taken over
    if (kind === null || paneBy.has(addr) || !paneBy.has(qualify(addr, req.from))) { delete state.seen[addr]; continue; }
    if ((ready.get(machineOf(addr)) ?? "ready") !== "ready") continue;
    if (now - (state.seen[addr] ??= now) < SETTLE_MS) continue;
    const value = `${state.id}:${now}${kind}`;
    state.claim = write(addr, `ng.placed=${value}`);
    state.claim.value = value;
    return true;
  }
  return acted || marked;
}

// Focus requests. The helper writes a new value (its ms) for each request and nobody clears it: each window acts once
// per value, when that terminal's pane shows here within FOCUS_WAIT_MS of the value first being seen. A value already
// there when this window starts is old news unless it was set within FOCUS_WAIT_MS (the one clock comparison, across
// machines; a skewed clock only decides whether such a request at startup counts).
function focusTick(state, api, terms, paneBy, now) {
  let acted = false;
  const has = new Set();
  for (const t of terms) {
    const v = t.labels?.["ng.focus"];
    if (!v || !live(t)) continue;
    has.add(t.address);
    let f = state.focus[t.address];
    if (!f || f.value !== v) f = state.focus[t.address] = { value: v, since: now, done: !state.booted && !(Math.abs(now - Number(v)) <= FOCUS_WAIT_MS) };
    if (f.done) continue;
    if (paneBy.has(t.address)) { api.run("pane.focus", { terminal: t.address }); f.done = true; acted = true; }
    else if (now - f.since >= FOCUS_WAIT_MS) f.done = true;
  }
  for (const a of Object.keys(state.focus)) if (!has.has(a)) delete state.focus[a];
  return acted;
}

// The placement after the keep, one stage per tick: wait for the pane (done, focus back, swap), then the size steps.
function step(state, pend, api, terms, panes, paneBy, now, done, focusedNow) {
  const { address, req } = pend;
  const t = terms.find(x => x.address === address);
  const end = () => { state.pending = null; return true; };
  if (!t || !live(t)) return end();
  const p = paneBy.get(address);
  const foc = api.focused()?.pane;
  if (!pend.placed) {
    if (!p) {
      // Another window's claim landed over ours (a slow write) before our keep's pane showed: that one places, this
      // one stops.
      const v = claimOf(t);
      if (!String(v).startsWith(`${state.id}:`) && kindOf(v) !== "done") { restore(api, pend, foc, null, panes); return end(); }
      if (pend.moved && foc && foc !== pend.anchor) pend.user = true; // the person moved focus meanwhile
      if (now - pend.since < WAIT_MS) return false;
      // No pane: the claim stays; it goes stale and a window that shows the anchor tries once more.
      restore(api, pend, foc, null, panes);
      return end();
    }
    // The pane our keep asked for is here: this window finishes the placement even if a late claim landed over ours
    // (that window finds the pane at its confirmation and only writes done).
    pend.placed = true;
    done(address);
    // A focus request handled this tick, or one for the browser since this placement began, wins over focus back.
    if (!focusedNow && !((state.focus[address]?.since ?? -1) >= pend.since)) restore(api, pend, foc, p.pane, panes);
    const a = panes.find(x => x.pane === pend.anchor);
    if ((req.direction === "left" || req.direction === "up") && a && a.tab === p.tab) {
      api.run("pane.swap", { pane: p.pane, target: pend.anchor });
    }
    pend.at = now;
    return true;
  }

  // Size: anchor and browser must still share a tab (the person may have moved either).
  const a = panes.find(x => x.pane === pend.anchor);
  if (req.size == null || pend.steps >= SIZE_STEPS || !p || !a || a.tab !== p.tab) return end();
  if (now - pend.at < 1000) return false;
  const axis = req.direction === "left" || req.direction === "right" ? "cols" : "rows";
  if (!pend.probe) { pend.probe = sizes(api, address, pend.from, axis); return false; }
  const m = pend.probe.value;
  if (pend.probe.failed) return end();
  if (!m) return false;
  pend.probe = null;
  const total = m.from + m.new;
  const diff = Math.round(req.size * total) - m.new; // cells to grow the browser by (negative: shrink)
  // learn the px a cell takes from the last step
  if (pend.last && m.new !== pend.last.cells0) pend.perCell = Math.abs(pend.last.px / (m.new - pend.last.cells0)) || pend.perCell;
  if (Math.abs(diff) <= Math.max(2, Math.round(total * 0.03))) return end();
  // The shared border has `first` (left/top) on one side and `second` (right/bottom) on the other. A pane's border in
  // the direction it is resized is the shared one only for these two, so: forward moves resize `first`, backward
  // moves resize `second`. The browser grows when the border moves toward the anchor.
  const browserSecond = req.direction === "right" || req.direction === "down";
  const [first, second] = browserSecond ? [a.pane, p.pane] : [p.pane, a.pane];
  const forward = (diff > 0) !== browserSecond;
  const px = Math.max(1, Math.round(Math.abs(diff) * (pend.perCell ?? CELL_PX[axis])));
  if (forward) api.run("pane.resize", { pane: first, direction: axis === "cols" ? "right" : "down", px });
  else api.run("pane.resize", { pane: second, direction: axis === "cols" ? "left" : "up", px });
  pend.last = { cells0: m.new, px };
  pend.steps++;
  pend.at = now;
  return true;
}

// Focus back where the person had it, only if this placement moved it and they have not moved it since: it is still on
// the anchor or on the browser's new pane.
function restore(api, pend, foc, browserPane, panes) {
  const f = pend.focus;
  if (!pend.moved || pend.user || !f || (foc !== pend.anchor && (!browserPane || foc !== browserPane))) return;
  if (f.pane && panes.some(p => p.pane === f.pane)) api.run("pane.focus", { pane: f.pane });
  else if (!f.pane && f.terminal) api.run("pane.focus", { terminal: f.terminal });
}

// The cells the two terminals have along the axis: { from, new }, read from `hc get` (it follows the panes live).
function sizes(api, address, from, key) {
  const res = { value: null, failed: false };
  try {
    Promise.all([api.get(from), api.get(address)]).then(([a, b]) => {
      const f = Number(a?.[key]), n = Number(b?.[key]);
      if (f > 0 && n > 0) res.value = { from: f, new: n }; else res.failed = true;
    }, () => { res.failed = true; });
  } catch { res.failed = true; }
  return res;
}

// Wire-up from main.js: one timer, the api built from Herdr's calls.
// `herdr.busy()`: true while this window's hdw.js placer has a placement in flight. Returns the state, for tbBusy.
export function startTb(cx, herdr) {
  const state = newTbState();
  const jsonOf = (r) => { if (r.code !== 0) throw new Error(r.stderr || r.stdout); return r; };
  const api = {
    run: herdr.run, terminals: herdr.terminals, panes: herdr.panes, focused: herdr.focused, machines: herdr.machines, busy: herdr.busy,
    label: (addr, kv) => herdr.hc(["label", addr, kv]).then(jsonOf),
    get: (addr) => herdr.hc(["get", addr, "--json"]).then(jsonOf).then((r) => JSON.parse(r.stdout)),
  };
  cx.timer.every(1000, () => { try { tbTick(state, api, Date.now()); } catch { state.pending = null; state.claim = null; } });
  return state;
}

// For hdw.js's `api.busy`: this window has asked for a keep whose pane has not shown yet (focus may be on the anchor).
export const tbBusy = (state) => !!state?.pending && !state.pending.placed;
