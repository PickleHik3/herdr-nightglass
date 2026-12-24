// nightglass: hdw workers (the orchestrator tool), started by `hc run --bg --label hdw.worker=<name>
// --label hdw.account=<account> --label hdw.color=<hex>`. Three jobs, all from the terminals' labels:
//   hdwColor   the pane header's account colour
//   claudeAccount  the account tag in the pane header of any Claude pane, worker or not
//   placeTick  gives a worker that has no pane one, in a 2x2 "workers N" tab in its parent's space
// No imports: Herdr's calls come in as `api`, so node can test this file (scripts/check-hdw.mjs).

// The one account table.
export const HDW_COLORS = { main: "#3b82f6", famn: "#8b5cf6", lib: "#f59e0b", syd: "#22c55e", nano: "#ec4899", codex: "#14b8a6" };

const labelsOf = (terms, addr) => (addr && terms?.find(t => t.address === addr)?.labels) || null;

// A pane's account colour: its terminal's `hdw.color` label (3 or 6 hex, with or without #), else its `hdw.account`
// label through the table, else a trailing "· <account>" in the title. null: not a worker, the pane stays as it was.
export function hdwColor(p, terms) {
  const l = labelsOf(terms, p?.terminal);
  const hex = String(l?.["hdw.color"] ?? "").trim().replace(/^#/, "");
  if (/^[0-9a-f]{6}$/i.test(hex)) return `#${hex.toLowerCase()}`;
  if (/^[0-9a-f]{3}$/i.test(hex)) return `#${[...hex.toLowerCase()].map(c => c + c).join("")}`;
  const acct = l?.["hdw.account"] ?? /·\s*([\w-]+)\s*$/.exec(String(p?.title ?? ""))?.[1];
  return HDW_COLORS[String(acct ?? "").toLowerCase()] ?? null;
}

// The Claude account a pane is signed in to: { name, color } (color null for an account not in the table), or null.
// The name is the terminal's `claude.account` label, which Claude Code's status line sets (FOR-AGENTS.md, "Claude
// account tag"), else a worker's `hdw.account`. Only while the pane runs Claude: the label outlives it in the shell.
export function claudeAccount(p, terms) {
  if (p?.program?.key !== "claude" && p?.app !== "claude-code") return null;
  const l = labelsOf(terms, p.terminal);
  const name = String(l?.["claude.account"] || l?.["hdw.account"] || "").trim();
  return name ? { name, color: HDW_COLORS[name.toLowerCase()] ?? null } : null;
}
// Whether the tag has room in a header `w` px wide (0: not measured yet, taken as room). It never shrinks, so without
// this it would push the pane options button out: the rest needs 218 px with the title gone and the labels down to their
// icons, 75 more while the "Latest" pill shows (`scrolled`); the tag its text, padding and gap, 130 at most.
export const tagFits = (w, name, scrolled) => !(w > 0) || w >= 218 + (scrolled ? 75 : 0) + Math.min(130, 26 + 6.5 * name.length);

// ---- placement ----
// Quadrants: 1 top left, 2 top right, 3 bottom left, 4 bottom right. The app places a running terminal with
// terminal.keep {terminal, place: "tab" | "right" | "down"} next to the focused pane, so each slot names the
// quadrants to split from, in order of preference: [anchor, direction, swap]. `swap` trades the new pane with the
// anchor afterwards (there is no "left" or "up"). In order 1-4 the first choice always applies (2 right of 1, 3 below
// 1, 4 below 2); the others refill a freed quadrant once its neighbours have changed.
export const FILL = {
  1: [[3, "down", true], [2, "right", true], [4, "right", true]],
  2: [[4, "down", true], [1, "right", false], [3, "right", false]],
  3: [[1, "down", false], [4, "right", true], [2, "down", false]],
  4: [[2, "down", false], [3, "right", false], [1, "right", false]],
};
const WORKERS = /^workers (\d+)$/;
const SETTLE_MS = 2000;  // a worker is placed after being seen without a pane this long (startup, other placers)
const WAIT_MS = 8000;    // terminal.keep finishes in the background: wait this long for its pane, then give up

const machineOf = (addr) => { const i = String(addr).indexOf("/"); return i < 0 ? null : addr.slice(0, i); };
const isWorker = (t) => !!t?.labels?.["hdw.worker"] && (t.state ?? "live") === "live";

// The space a worker belongs in: its parent's pane's space, else the parent's `herdr.space` label (machine-qualified
// like the address), else the focused space.
function spaceFor(w, terms, paneBy, spaces, foc) {
  const tabSpace = (tab) => spaces.find(s => (s.tabs ?? []).some(t => t.id === tab));
  const parent = w.parent ? terms.find(t => t.address === w.parent) : null;
  const pp = parent && paneBy.get(parent.address);
  const fromPane = pp && tabSpace(pp.tab);
  if (fromPane) return fromPane;
  const label = parent?.labels?.["herdr.space"];
  if (label) {
    const m = machineOf(parent.address);
    const id = m ? `${m}/${label}` : label;
    const s = spaces.find(x => x.id === id);
    if (s) return s;
  }
  return spaces.find(s => s.id === foc?.space) ?? spaces.find(s => s.active) ?? spaces[0] ?? null;
}

// Which quadrants of a workers tab are taken: placed workers whose pane is still in that tab.
function taken(tabId, placed, paneBy) {
  const out = new Map();
  for (const [addr, at] of Object.entries(placed)) {
    if (at.tab !== tabId || !at.slot) continue;
    const p = paneBy.get(addr);
    if (p && p.tab === tabId) out.set(at.slot, p);
  }
  return out;
}

// Pure: where worker `w` goes. { space, tab, slot, name, anchor (pane id), place, swap } with tab null for a new
// "workers N" tab, or null when there is nowhere to put it.
export function planPlacement(w, snap, placed) {
  const { terms, panes, spaces, focused: foc } = snap;
  const paneBy = new Map(panes.filter(p => p.terminal).map(p => [p.terminal, p]));
  const sp = spaceFor(w, terms, paneBy, spaces, foc);
  if (!sp) return null;
  const wtabs = (sp.tabs ?? []).map(t => ({ t, n: Number(WORKERS.exec(t.name)?.[1]) })).filter(x => x.n > 0).sort((a, b) => a.n - b.n);
  for (const { t } of wtabs) {
    const occ = taken(t.id, placed, paneBy);
    // A workers tab with none of our workers left in it is the person's now: leave it alone.
    if (!occ.size || occ.size >= 4) continue;
    const slot = [1, 2, 3, 4].find(s => !occ.has(s));
    const [a, place, swap] = FILL[slot].find(([s]) => occ.has(s));
    return { space: sp.id, tab: t.id, slot, name: t.name, anchor: occ.get(a).pane, place, swap };
  }
  // A new tab: the lowest free "workers N", made next to a pane in that space (the parent's, else the focused one,
  // else the space's shown tab's first).
  const used = new Set(wtabs.map(x => x.n));
  let n = 1;
  while (used.has(n)) n++;
  const inSp = new Set((sp.tabs ?? []).map(t => t.id));
  const parentPane = w.parent && paneBy.get(w.parent);
  const anchor = (parentPane && inSp.has(parentPane.tab) ? parentPane : null)
    ?? panes.find(p => p.pane === foc?.pane && inSp.has(p.tab))
    ?? panes.find(p => p.tab === (sp.tabs ?? []).find(t => t.active)?.id)
    ?? panes.find(p => inSp.has(p.tab));
  if (!anchor) return null;
  return { space: sp.id, tab: null, slot: 1, name: `workers ${n}`, anchor: anchor.pane, place: "tab", swap: false };
}

// ---- the claim: the worker's own `hdw.placed` label ----
// Every window connected to the core places, on every device, so the claim and the memory live on the worker
// terminal itself, in the core all windows share. Values (`hc label <t> hdw.placed=<value>`, last write wins):
//   <window>:<ms>                  a claim, first try
//   <window>:<ms>:2                a takeover of a stale claim, the second and last try
//   <window>:<ms>:done[:<slot>:<tab>]  placed (slot 1-4 and the tab id without its machine prefix), or found with a
//                                  pane, or nowhere to put it: final
// A worker with any value is never claimed again, except a stale first claim: one this window has seen unchanged for
// STALE_MS while the worker had no pane the whole time (the claimer's window died or its terminal.keep failed). A
// live placer writes `done` within CLAIM_WAIT_MS + WAIT_MS (about 11 s), so 20 s never cuts one off. Staleness is
// timed on this window's clock (no clock comparison across devices), and a takeover (`:2`) is never taken over.
const CONFIRM_MS = 1500;     // after its write, a window reads the label back no sooner than this ...
const CLAIM_WAIT_MS = 3000;  // ... and gives up when no value shows by this
const STALE_MS = 20000;
const RETRY_MS = 30000;      // a failed label write: try that worker again after this

export const newWindowId = () => Math.random().toString(36).slice(2, 10) || "w";
// The `hc` arguments that set a worker's claim. The address goes as terminals() gives it: `hc label` takes
// `machine/t7` as well as `t7` and resolves the machine through this device's core (as `hc read` does in data.js).
export const labelArgs = (address, value) => ["label", address, `hdw.placed=${value}`];

export function parseClaim(v) {
  if (typeof v !== "string" || !v) return null;
  const [win, ms, kind, slot, ...tab] = v.split(":");
  return { win, ms: Number(ms), done: kind === "done", retry: kind === "2", slot: Number(slot) || null, tab: tab.join(":") || null };
}
const bare = (id) => { const s = String(id); const i = s.indexOf("/"); return i < 0 ? s : s.slice(i + 1); };
const qualify = (addr, id) => { const m = machineOf(addr); return m ? `${m}/${id}` : id; };
const claimOf = (t) => t?.labels?.["hdw.placed"] || null;

// One step, every second from the sidebar (the sidebar role's timer in main.js). `state`: newPlaceState(). `api`: { run, terminals, panes, spaces, focused,
// machines, label(address, value) -> Promise }. One claim or one placement at a time per window.
export const newPlaceState = (id = newWindowId()) => ({ id, seen: {}, stale: {}, marked: {}, claim: null, pending: null });

export function placeTick(state, api, now) {
  const terms = api.terminals() ?? [];
  if (!terms.length) return false;
  const panes = api.panes() ?? [];
  const paneBy = new Map();
  for (const p of panes) if (p.terminal) paneBy.set(p.terminal, p);
  const termBy = new Map(terms.map(t => [t.address, t]));
  const write = (address, value) => {
    const c = { address, value, ok: false, failed: false, wrote: null };
    try { Promise.resolve(api.label(address, value)).then(() => { c.ok = true; }, () => { c.failed = true; }); }
    catch { c.failed = true; }
    return c;
  };
  const done = (address, slot, tab) => write(address, `${state.id}:${now}:done` + (slot && tab ? `:${slot}:${bare(tab)}` : ""));

  const pend = state.pending;
  if (pend) {
    const p = paneBy.get(pend.address);
    if (!p && now - pend.since < WAIT_MS) return false;
    if (p) {
      if (pend.newTab) api.run("tab.rename", { id: p.tab, name: pend.name });
      if (pend.swapWith && panes.some(x => x.pane === pend.swapWith)) api.run("pane.swap", { pane: p.pane, target: pend.swapWith });
      done(pend.address, pend.slot, p.tab);
    }
    // No pane: the claim stays as it is; a first claim goes stale and another window (or this one) tries once more.
    restoreFocus(api, pend.focus, panes);
    state.pending = null;
    return true;
  }

  // Forget workers that are gone; watch claims for staleness.
  const live = new Set();
  for (const t of terms) {
    if (!isWorker(t)) continue;
    live.add(t.address);
    const v = claimOf(t), s = state.stale[t.address];
    if (!v || paneBy.has(t.address)) delete state.stale[t.address];
    else if (!s || s.value !== v) state.stale[t.address] = { value: v, since: now };
  }
  for (const k of ["seen", "stale", "marked"]) for (const a of Object.keys(state[k])) if (!live.has(a)) delete state[k][a];

  const cl = state.claim;
  if (cl) {
    if (cl.failed) { state.claim = null; state.seen[cl.address] = now + RETRY_MS - SETTLE_MS; return false; }
    if (!cl.ok) return false;
    cl.wrote ??= now;
    if (now - cl.wrote < CONFIRM_MS) return false;
    const w = termBy.get(cl.address);
    const v = w && live.has(cl.address) ? claimOf(w) : null;
    if (!w || !live.has(cl.address) || (v && v !== cl.value)) { state.claim = null; return false; } // gone, or lost
    if (!v) {
      if (now - cl.wrote >= CLAIM_WAIT_MS) { state.claim = null; state.seen[cl.address] = now + RETRY_MS - SETTLE_MS; }
      return false;
    }
    // Ours: place it, unless this window's other placer (tbplace.js, `api.busy`) has a keep in flight: focus and keep
    // act on the focused pane, so one placement at a time per window. The claim waits (well inside STALE_MS).
    if (paneBy.has(w.address)) { state.claim = null; done(w.address); return true; }
    if (api.busy?.()) return false;
    state.claim = null;
    const plan = planPlacement(w, { terms, panes, spaces: api.spaces() ?? [], focused: api.focused() }, placedOf(terms, live, paneBy));
    if (!plan) { done(w.address); return true; }
    const foc = api.focused();
    if (foc?.pane !== plan.anchor) api.run("pane.focus", { pane: plan.anchor });
    api.run("terminal.keep", { terminal: w.address, place: plan.place });
    state.pending = { address: w.address, slot: plan.slot, name: plan.name, newTab: !plan.tab,
      swapWith: plan.swap ? plan.anchor : null, focus: foc ? { pane: foc.pane, terminal: foc.terminal } : null, since: now };
    return true;
  }

  // A worker with a pane and no claim (the person gave it one, or it predates claims): mark it placed, once.
  let acted = false;
  for (const t of terms) {
    if (!live.has(t.address) || claimOf(t) || state.marked[t.address] || !paneBy.has(t.address)) continue;
    state.marked[t.address] = true;
    done(t.address);
    acted = true;
  }

  const ready = new Map((api.machines?.() ?? []).map(m => [m.name ?? null, m.layout]));
  const claimable = (t) => {
    const v = claimOf(t);
    if (!v) return "";
    const c = parseClaim(v), s = state.stale[t.address];
    return !c.done && !c.retry && s && now - s.since >= STALE_MS ? ":2" : null;
  };
  for (const t of terms) {
    if (!live.has(t.address) || paneBy.has(t.address)) { delete state.seen[t.address]; continue; }
    const kind = claimable(t);
    if (kind === null) { delete state.seen[t.address]; continue; }
    if ((ready.get(machineOf(t.address)) ?? "ready") !== "ready") continue;
    if (now - (state.seen[t.address] ??= now) < SETTLE_MS) continue;
    state.claim = write(t.address, `${state.id}:${now}${kind}`);
    return true;
  }
  return acted;
}

// Which workers sit in which quadrant, from their `done` labels: {address: {tab, slot}} for each with a pane.
function placedOf(terms, live, paneBy) {
  const out = {};
  for (const t of terms) {
    const c = live.has(t.address) && parseClaim(claimOf(t));
    if (!c?.done || !c.slot || !c.tab || !paneBy.has(t.address)) continue;
    out[t.address] = { tab: qualify(t.address, c.tab), slot: c.slot };
  }
  return out;
}

// Focus back where the person had it: their pane, else (a layout terminal block) their terminal.
function restoreFocus(api, f, panes) {
  if (!f) return;
  if (f.pane && panes.some(p => p.pane === f.pane)) api.run("pane.focus", { pane: f.pane });
  else if (!f.pane && f.terminal) api.run("pane.focus", { terminal: f.terminal });
}
