// nightglass: hdw workers (the orchestrator tool), started by `hc run --bg --label hdw.worker=<name>
// --label hdw.account=<account> --label hdw.color=<hex>`. Two jobs, both from the terminals' labels:
//   hdwColor   the pane header's account colour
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

// One step, every second from the strip. `state`: { placed: {address: {tab, slot}}, seen: {address: ms}, pending }.
// `api`: { run, terminals, panes, spaces, focused, machines, save }. Returns true when `placed` changed (saved).
// A worker is placed once: a worker the person parks or moves keeps where they put it, closed ones are not reopened.
export function placeTick(state, api, now) {
  const terms = api.terminals() ?? [];
  if (!terms.length) return false;
  const panes = api.panes() ?? [];
  const paneBy = new Map();
  for (const p of panes) if (p.terminal) paneBy.set(p.terminal, p);
  const placed = state.placed;
  let changed = false;

  const pend = state.pending;
  if (pend) {
    const p = paneBy.get(pend.address);
    if (!p && now - pend.since < WAIT_MS) return false;
    placed[pend.address] = p ? { tab: p.tab, slot: pend.slot } : { tab: null, slot: null };
    if (p && pend.newTab) api.run("tab.rename", { id: p.tab, name: pend.name });
    if (p && pend.swapWith && panes.some(x => x.pane === pend.swapWith)) api.run("pane.swap", { pane: p.pane, target: pend.swapWith });
    restoreFocus(api, pend.focus, panes);
    state.pending = null;
    api.save?.(placed);
    return true;
  }

  // Forget workers that are gone; a worker that has a pane (placed here or by the person) counts as placed.
  const live = new Set();
  for (const t of terms) {
    if (!isWorker(t)) continue;
    live.add(t.address);
    const p = paneBy.get(t.address);
    if (p && !placed[t.address]) { placed[t.address] = { tab: p.tab, slot: null }; changed = true; }
  }
  for (const a of Object.keys(placed)) if (!live.has(a)) { delete placed[a]; changed = true; }
  for (const a of Object.keys(state.seen)) if (!live.has(a) || placed[a]) delete state.seen[a];

  const ready = new Map((api.machines?.() ?? []).map(m => [m.name ?? null, m.layout]));
  const w = terms.find(t => live.has(t.address) && !placed[t.address]
    && (ready.get(machineOf(t.address)) ?? "ready") === "ready"
    && now - (state.seen[t.address] ??= now) >= SETTLE_MS);
  if (w) {
    const plan = planPlacement(w, { terms, panes, spaces: api.spaces() ?? [], focused: api.focused() }, placed);
    if (!plan) { placed[w.address] = { tab: null, slot: null }; changed = true; }
    else {
      const foc = api.focused();
      if (foc?.pane !== plan.anchor) api.run("pane.focus", { pane: plan.anchor });
      api.run("terminal.keep", { terminal: w.address, place: plan.place });
      state.pending = { address: w.address, slot: plan.slot, name: plan.name, newTab: !plan.tab,
        swapWith: plan.swap ? plan.anchor : null, focus: foc ? { pane: foc.pane, terminal: foc.terminal } : null, since: now };
    }
  }
  if (changed) api.save?.(placed);
  return changed;
}

// Focus back where the person had it: their pane, else (a layout terminal block) their terminal.
function restoreFocus(api, f, panes) {
  if (!f) return;
  if (f.pane && panes.some(p => p.pane === f.pane)) api.run("pane.focus", { pane: f.pane });
  else if (!f.pane && f.terminal) api.run("pane.focus", { terminal: f.terminal });
}
