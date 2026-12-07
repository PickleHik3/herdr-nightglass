// nightglass: terminal-browser panes (tools/herdr-tb/herdr-tb.mjs starts the browser as an hc terminal in the calling
// agent's space and tab and asks for its place with labels). Two jobs, both from the terminals' labels:
//   placing  `ng.place=<direction>,<from terminal>,<size>`: put the terminal's pane beside the `from` pane
//   focusing `ng.focus=<ms>`: focus that terminal's pane, then (a tick later) clear the label if it still holds that value
// No imports: Herdr's calls come in as `api`, so node can test this file (scripts/check-tbplace.mjs).
//
// What the app does on its own: a terminal started with `herdr.space` and `herdr.tab` labels gets a pane in that tab at
// once ("adopted", pane id `adopt:p:<terminal>`), wherever the app puts it. So a window that claims the request parks
// the terminal (the pane goes, the labels with it), focuses the `from` pane and gives the terminal a pane again with
// terminal.keep {place}. When no window runs this, the adopted pane stays where it is.
//
// The invariant every tick re-checks from what it observes, in every window: a live terminal carrying `ng.place`
// must end up with a pane. `done` means "observed with a pane" and is written only in a tick that sees one, never from
// a command's outcome; a placement that ends without a pane (keeps failed, anchor closed, owner window gone) leaves the
// terminal eligible. Beside the anchor is the normal path; with no anchor pane the reconcile step gives it a tab.
//
// The claim is the terminal's own `ng.placed` label, as hdw.js does for workers (every window on every device runs
// this): `<window>:<ms>` a claim, `<window>:<ms>:done` observed with a pane. A claim this window saw unchanged for
// STALE_MS belongs to a window that is gone and may be claimed again (the label read back decides between windows); a
// window's own claim of a placement that ended without a pane is retried after RETRY_MS.

const GROW = { right: "left", left: "right", down: "up", up: "down" }; // the border that grows the new pane
const CONFIRM_MS = 1000;   // after its write, a window reads the label back no sooner than this ...
const CLAIM_WAIT_MS = 3000; // ... and gives up when no value shows by this
const WAIT_MS = 8000;      // park and keep finish in the background: wait this long for the pane to go / come
const STALE_MS = 60000;    // a claim unchanged this long (on this window's clock) belongs to a window that is gone
const FOCUS_WAIT_MS = 15000; // a focus request waits this long for its pane to show up here
const RETRY_MS = 30000;    // a failed label write, or a placement that ended without a pane: try that terminal again after this
const NOPANE_MS = 3000;    // a terminal with no pane and no anchor is given a tab only after this long without one (the app adopts new ones at once)
const SIZE_STEPS = 6;      // resize steps toward the asked size
const CELL_PX = { cols: 9, rows: 17 }; // first guess for the px of a cell, learned from the first step

export const newWindowId = () => Math.random().toString(36).slice(2, 10) || "w";
export const newTbState = (id = newWindowId()) => ({ id, claim: null, pending: null, clears: [], handled: {}, focusSeen: {}, stale: {}, nopane: {}, retry: {}, booted: false });

const machineOf = (addr) => { const i = String(addr).indexOf("/"); return i < 0 ? null : addr.slice(0, i); };
const qualify = (addr, id) => { const m = machineOf(addr); return m && !String(id).includes("/") ? `${m}/${id}` : id; };

// "right,t142,0.4" -> { direction, from, size } (size null: the app's default), or null.
export function parsePlace(v) {
  if (typeof v !== "string") return null;
  const [direction, from, size] = v.split(",");
  if (!GROW[direction] || !from) return null;
  const n = Number(size);
  return { direction, from, size: size && n > 0 && n < 1 ? n : null };
}

const live = (t) => (t?.state ?? "live") === "live";

// One step, every second from the title bar (main.js). `api`: { run, terminals, panes, focused,
// label(address, "key=value") -> Promise, get(address) -> Promise<hc get json> }. One request at a time per window.
export function tbTick(state, api, now) {
  const terms = api.terminals() ?? [];
  const panes = api.panes() ?? [];
  const paneBy = new Map();
  for (const p of panes) if (p.terminal) paneBy.set(p.terminal, p);
  const write = (address, kv) => {
    const c = { address, kv, ok: false, failed: false, wrote: null };
    try { Promise.resolve(api.label(address, kv)).then(() => { c.ok = true; }, () => { c.failed = true; }); }
    catch { c.failed = true; }
    return c;
  };
  const done = (address) => write(address, `ng.placed=${state.id}:${now}:done`);

  if (state.pending) return step(state, state.pending, api, terms, panes, paneBy, now, done);

  // Focus requests: a window acts once per value, when it has the pane. A request whose pane does not show up here
  // within FOCUS_WAIT_MS is dropped (it is another window's, or the terminal is parked). A label already old when this
  // window starts (its value is the ms it was set) is ignored.
  let acted = false;
  // The clear of a handled value goes a tick later and only if the label still holds that value, so a newer request
  // that landed meanwhile is not erased.
  for (const c of state.clears.splice(0)) {
    if (terms.find(t => t.address === c.address)?.labels?.["ng.focus"] === c.value) write(c.address, "ng.focus=");
  }
  for (const t of terms) {
    const v = t.labels?.["ng.focus"];
    if (!v) { delete state.handled[t.address]; delete state.focusSeen[t.address]; continue; }
    if (state.handled[t.address] === v) continue;
    const seen = state.focusSeen[t.address];
    if (!seen || seen.value !== v) {
      state.focusSeen[t.address] = { value: v, since: now };
      if (!state.booted && now - Number(v) > FOCUS_WAIT_MS) { state.handled[t.address] = v; continue; }
    }
    if (paneBy.has(t.address)) {
      state.handled[t.address] = v;
      api.run("pane.focus", { terminal: t.address });
      state.clears.push({ address: t.address, value: v });
      acted = true;
    } else if (now - state.focusSeen[t.address].since >= FOCUS_WAIT_MS) state.handled[t.address] = v;
  }
  if (terms.length) state.booted = true; // an empty first snapshot (the core still connecting) is not a start yet

  const cl = state.claim;
  if (cl) {
    if (cl.failed) { state.claim = null; state.retry[cl.address] = now + RETRY_MS; return acted; }
    if (!cl.ok) return acted;
    cl.wrote ??= now;
    if (now - cl.wrote < CONFIRM_MS) return acted;
    const t = terms.find(x => x.address === cl.address);
    const v = t && live(t) ? t.labels?.["ng.placed"] : null;
    const gone = !t || !live(t) || (v && v !== cl.value);
    if (gone) { state.claim = null; return acted; }
    if (!v) { if (now - cl.wrote >= CLAIM_WAIT_MS) { state.claim = null; state.retry[cl.address] = now + RETRY_MS; } return acted; }
    // Ours.
    state.claim = null;
    const req = parsePlace(t.labels["ng.place"]);
    const fromPane = req && paneBy.get(qualify(t.address, req.from));
    const had = paneBy.get(t.address);
    if (had && !fromPane) { done(t.address); return true; } // it has a pane and there is nothing to place it beside
    // No anchor (and no pane): a tab of its own, so the browser is never left without one.
    state.pending = { address: t.address, value: cl.value, req: req ?? { direction: "right", size: null }, from: fromPane?.terminal ?? null,
      fromPane: fromPane?.pane ?? null, since: now, focus: null, moved: false, tab: !fromPane || !!cl.tab,
      stage: had ? "park" : "keep", sent: false, steps: 0, probe: null, perCell: null, last: null };
    return true;
  }

  // Watch claims for staleness (a window that closed or reloaded mid-placement) and terminals without a pane.
  for (const t of terms) {
    const v = t.labels?.["ng.placed"];
    const sv = state.stale[t.address];
    if (!v || !live(t)) delete state.stale[t.address];
    else if (!sv || sv.value !== v) state.stale[t.address] = { value: v, since: now };
    if (!live(t) || paneBy.has(t.address)) delete state.nopane[t.address];
    else state.nopane[t.address] ??= now;
  }
  const ready = new Map((api.machines?.() ?? []).map(m => [m.name ?? null, m.layout]));
  for (const t of terms) {
    if (!live(t) || !t.labels?.["ng.place"]) continue;
    const v = t.labels["ng.placed"];
    const [wid, , kind] = v ? v.split(":") : [];
    if (now < (state.retry[t.address] ?? 0)) continue;
    if ((ready.get(machineOf(t.address)) ?? "ready") !== "ready") continue;
    // `done` only stops the placement beside the anchor from running again: a done terminal is still held to the
    // invariant. One seen without a pane (a late park took it away) gets a tab, under a fresh claim. (A closed pane ends
    // its terminal, so a live paneless one comes from a park.)
    const forceTab = kind === "done";
    let anchor = false;
    if (forceTab) {
      if (paneBy.has(t.address) || now - (state.nopane[t.address] ?? now) < NOPANE_MS) continue;
    } else {
      const sv = state.stale[t.address];
      if (v && wid !== state.id && !(sv && now - sv.since >= STALE_MS)) continue; // another window's live claim
      if (v && paneBy.has(t.address)) { // a claim with nobody working on it and a pane seen: that is done
        done(t.address);
        state.retry[t.address] = now + 5000;
        continue;
      }
      const req = parsePlace(t.labels["ng.place"]);
      anchor = req && paneBy.has(qualify(t.address, req.from));
      if (!anchor && paneBy.has(t.address)) continue; // not this window's to place: no pane for `from`
      if (!anchor && !paneBy.has(t.address) && now - (state.nopane[t.address] ?? now) < NOPANE_MS) continue;
    }
    const value = `${state.id}:${now}`;
    state.claim = write(t.address, `ng.placed=${value}`);
    state.claim.value = value;
    state.claim.tab = forceTab;
    return true;
  }
  return acted;
}

// The pending placement, one stage per tick: park (an adopted pane goes), keep (the pane comes), swap and size.
// Before every tick's commands the claim is checked: if the terminal's label is no longer ours, another window took
// over and this one stops.
function step(state, pend, api, terms, panes, paneBy, now, done) {
  const { address, req } = pend;
  const t = terms.find(x => x.address === address);
  if (!t || !live(t) || t.labels?.["ng.placed"] !== pend.value) { state.pending = null; return false; }
  const finish = () => {
    // done only for a pane seen in this tick; without one the terminal stays eligible and is retried.
    if (paneBy.has(address)) done(address); else state.retry[address] = now + RETRY_MS;
    // Focus goes back only if the person has not moved it since: it is still on a pane this placement put it on.
    const f = pend.focus, now_ = api.focused()?.pane;
    if (pend.moved && f && (now_ === pend.fromPane || now_ === paneBy.get(address)?.pane)) {
      if (f.pane && panes.some(p => p.pane === f.pane)) api.run("pane.focus", { pane: f.pane });
      else if (!f.pane && f.terminal) api.run("pane.focus", { terminal: f.terminal });
    }
    state.pending = null;
    return true;
  };
  const p = paneBy.get(address);
  if (pend.stage === "park") {
    if (!pend.sent) { api.run("terminal.park", { terminal: address }); pend.sent = true; pend.at = now; return true; }
    if (p) {
      if (now - pend.at < WAIT_MS) return false;
      return finish(); // the park did not take: the adopted pane stays where the app put it, nothing else is touched
    }
    pend.stage = "keep"; pend.sent = false;
  }
  if (pend.stage === "keep") {
    if (!pend.sent) {
      if (pend.tab || !panes.some(x => x.pane === pend.fromPane)) {
        // The agent's pane is gone. Parked and not placed: a tab of its own is the visible fallback; with a pane: leave it.
        if (p) return finish();
        api.run("terminal.keep", { terminal: address, place: "tab" });
        pend.fallback = true; pend.sent = true; pend.at = now;
        return true;
      }
      // The focus to give back is decided here, after the park, from where it is now.
      const foc = api.focused();
      if (foc?.pane !== pend.fromPane) {
        pend.focus = foc ? { pane: foc.pane, terminal: foc.terminal } : null;
        api.run("pane.focus", { pane: pend.fromPane });
        pend.moved = true;
      }
      api.run("terminal.keep", { terminal: address, place: req.direction === "left" ? "right" : req.direction === "up" ? "down" : req.direction });
      pend.sent = true; pend.at = now;
      return true;
    }
    if (!p) {
      if (now - pend.at < WAIT_MS) return false;
      // Parked and not placed: never leave it without a pane. A tab of its own is the visible fallback.
      if (!pend.fallback) { api.run("terminal.keep", { terminal: address, place: "tab" }); pend.fallback = true; pend.at = now; return true; }
      return finish();
    }
    if (pend.fallback) return finish();
    pend.stage = "swap";
  }
  // Anchor and browser must still share a tab for the swap and every resize (the person may have moved either).
  const together = () => { const a = panes.find(x => x.pane === pend.fromPane); return !!(a && p && a.tab === p.tab); };
  if (pend.stage === "swap") {
    pend.stage = "size";
    if (!together()) return finish();
    if ((req.direction === "left" || req.direction === "up") && p && panes.some(x => x.pane === pend.fromPane)) {
      api.run("pane.swap", { pane: p.pane, target: pend.fromPane });
      pend.settleAt = now;
      return true;
    }
  }
  if (pend.stage === "size") {
    if (req.size == null || pend.steps >= SIZE_STEPS || !p || !together()) return finish();
    if (pend.settleAt && now - pend.settleAt < 1000) return false;
    if (!pend.probe) { pend.probe = sizes(api, address, pend.from, req.direction); return false; }
    const m = pend.probe.value;
    if (pend.probe.failed) return finish();
    if (!m) return false;
    pend.probe = null;
    const total = m.from + m.new;
    const diff = Math.round(req.size * total) - m.new; // cells to grow the new pane by (negative: shrink)
    // learn the px a cell takes from the last step
    if (pend.last && m.new !== pend.last.cells0 && pend.last.px) pend.perCell = Math.abs(pend.last.px / (m.new - pend.last.cells0)) || pend.perCell;
    if (Math.abs(diff) <= Math.max(2, Math.round(total * 0.03))) return finish();
    const axis = req.direction === "left" || req.direction === "right" ? "cols" : "rows";
    const px = Math.max(1, Math.round(Math.abs(diff) * (pend.perCell ?? CELL_PX[axis])));
    const grow = GROW[req.direction];
    const flip = { left: "right", right: "left", up: "down", down: "up" };
    api.run("pane.resize", { direction: diff > 0 ? grow : flip[grow], pane: p.pane, px });
    pend.last = { cells0: m.new, px: diff > 0 ? px : -px };
    pend.steps++;
    pend.settleAt = now;
    return true;
  }
  return finish();
}

// The cells the two terminals have along the split's axis: { from, new }, read from `hc get` (it follows the panes live).
function sizes(api, address, from, direction) {
  const key = direction === "left" || direction === "right" ? "cols" : "rows";
  const res = { value: null, failed: false };
  try {
    Promise.all([api.get(qualify(address, from)), api.get(address)]).then(([a, b]) => {
      const f = Number(a?.[key]), n = Number(b?.[key]);
      if (f > 0 && n > 0) res.value = { from: f, new: n }; else res.failed = true;
    }, () => { res.failed = true; });
  } catch { res.failed = true; }
  return res;
}

// Wire-up from main.js: one timer, the api built from Herdr's calls.
export function startTb(cx, herdr) {
  const state = newTbState();
  const jsonOf = (r) => { if (r.code !== 0) throw new Error(r.stderr || r.stdout); return r; };
  const api = {
    run: herdr.run, terminals: herdr.terminals, panes: herdr.panes, focused: herdr.focused, machines: herdr.machines,
    label: (addr, kv) => herdr.hc(["label", addr, kv]).then(jsonOf),
    get: (addr) => herdr.hc(["get", addr, "--json"]).then(jsonOf).then((r) => JSON.parse(r.stdout)),
  };
  cx.timer.every(1000, () => { try { tbTick(state, api, Date.now()); } catch { state.pending = null; state.claim = null; } });
}
