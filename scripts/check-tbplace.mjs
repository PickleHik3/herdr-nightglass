// Tests for mods/nightglass/tbplace.js (no Herdr needed): node scripts/check-tbplace.mjs
//  - parsePlace
//  - tbTick against a small fake app: the claim between windows (and a stale one taken over once), keep beside the
//    anchor, the swap for left/up, sizing on the shared border with a third pane present, focus restored only when
//    unmoved, a Send back after done respected, an anchor that is gone, ng.focus requests
import { tbTick, newTbState, parsePlace, tbBusy } from "../mods/nightglass/tbplace.js";
import { placeTick, newPlaceState } from "../mods/nightglass/hdw.js";

let fails = 0;
const eq = (name, got, want) => {
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) console.log("ok  ", name);
  else { fails++; console.log("FAIL", name, "\n  got ", g, "\n  want", w); }
};

eq("parsePlace right with size", parsePlace("right,t142,0.4"), { direction: "right", from: "t142", size: 0.4 });
eq("parsePlace no size", parsePlace("down,t7,"), { direction: "down", from: "t7", size: null });
eq("parsePlace bad direction", parsePlace("diagonal,t7,"), null);
eq("parsePlace no from", parsePlace("right"), null);
eq("parsePlace size out of range", parsePlace("left,t7,1.5"), { direction: "left", from: "t7", size: null });

// ---- a fake app ----
// Tab box/tb1 is one row (axis "cols") or column (axis "rows") of panes, `order` first to last with `size` cells
// each; box/t1 is the agent in pane box/p1. The person's focus starts in box/p9 (tab box/tb2). A request terminal has
// only its ng.place label and no pane (nothing adopts it). terminal.keep {place} adds a pane after the focused one a
// tick later (or `keepDelay` ticks), taking half its cells. pane.resize, as Herdr does: the pane's border on the asked
// side if it has one (else the other), moved that way by px / 10 cells. pane.swap trades places (sizes stay put).
function app({ axis = "cols", m = "box/", row = [`${m}t1`] } = {}) {
  const A = {
    terms: row.map(a => ({ address: a, state: "live", labels: { "herdr.space": "sp1", "herdr.tab": "tb1" } })),
    panes: [...row.map(a => ({ pane: a.replace(/t(\d+)$/, "p$1"), terminal: a, tab: `${m}tb1` })), { pane: `${m}p9`, terminal: `${m}t99`, tab: `${m}tb2` }, { pane: `${m}p8`, terminal: `${m}t98`, tab: `${m}tb2` }],
    order: [...row], size: Object.fromEntries(row.map(a => [a, 120 / row.length])),
    log: [], events: [], labels: [], doneSeen: [], keepFails: false, keepDelay: 1, focusOnKeep: false, failLabels: false, hold: null, held: [], writes: [], later: [], n: 0,
  };
  const paneOf = (id) => A.panes.find(p => p.pane === id);
  A.request = (addr, place, labels = {}) => A.terms.push({ address: addr, state: "live", labels: { "ng.place": place, ...labels } });
  A.park = (addr) => { A.panes = A.panes.filter(p => p.terminal !== addr); A.order = A.order.filter(a => a !== addr); };
  A.paneFor = (addr) => A.panes.find(p => p.terminal === addr)?.pane ?? null;
  A.window = (name) => {
    const W = { focus: { space: `${m}sp2`, tab: `${m}tb2`, pane: `${m}p9`, terminal: `${m}t99` } };
    W.api = {
      terminals: () => A.terms, panes: () => A.panes, machines: () => (m ? [{ name: m.slice(0, -1), layout: "ready" }] : []), focused: () => W.focus,
      label: (address, kv) => new Promise((res, rej) => {
        A.labels.push(`${name} ${address} ${kv}`);
        if (kv.endsWith(":done")) A.doneSeen.push(A.panes.some(p => p.terminal === address)); // a pane was there when done was written
        if (A.failLabels) A.writes.push({ fail: rej });
        else (A.hold === name ? A.held : A.writes).push({ address, kv, res });
      }),
      get: async (address) => ({ address, cols: axis === "cols" ? A.size[address] : 80, rows: axis === "rows" ? A.size[address] : 40 }),
      run: (cmd, args) => {
        A.log.push(`${name} ${cmd} ${JSON.stringify(args)}`);
        A.hook?.(cmd, args, W);
        if (cmd === "pane.focus") {
          const p = args.pane ? paneOf(args.pane) : A.panes.find(x => x.terminal === args.terminal);
          W.focus = { ...W.focus, pane: p.pane, terminal: p.terminal, tab: p.tab };
        }
        if (cmd === "terminal.keep" && !A.keepFails) {
          const at = W.focus.terminal;
          A.events.push(`keep ${args.terminal}`);
          let n = A.keepDelay;
          const land = () => {
            if (--n > 0) return A.later.push(land);
            const pane = `${m}pk${A.n++}`;
            A.events.push(`landed ${args.terminal}`);
            if (args.place === "tab") return A.panes.push({ pane, terminal: args.terminal, tab: `${m}tb5` });
            A.panes.push({ pane, terminal: args.terminal, tab: `${m}tb1` });
            A.order.splice(A.order.indexOf(at) + 1, 0, args.terminal);
            const half = Math.floor(A.size[at] / 2);
            A.size[args.terminal] = A.size[at] - half; A.size[at] = half;
            if (A.focusOnKeep) W.focus = { ...W.focus, pane, terminal: args.terminal, tab: `${m}tb1` };
          };
          A.later.push(land);
        }
        if (cmd === "pane.swap") {
          const a = A.order.indexOf(paneOf(args.pane).terminal), b = A.order.indexOf(paneOf(args.target).terminal);
          [A.order[a], A.order[b]] = [A.order[b], A.order[a]];
          [A.size[A.order[a]], A.size[A.order[b]]] = [A.size[A.order[b]], A.size[A.order[a]]];
        }
        if (cmd === "pane.resize") {
          const i = A.order.indexOf(paneOf(args.pane).terminal), n = A.order.length;
          const fwd = args.direction === "right" || args.direction === "down";
          const b = fwd ? (i < n - 1 ? i : i - 1) : (i > 0 ? i - 1 : i); // the border between order[b] and order[b + 1]
          const d = Math.round(args.px / 10) * (fwd ? 1 : -1);
          A.size[A.order[b]] += d; A.size[A.order[b + 1]] -= d;
        }
      },
    };
    W.st = newTbState(name);
    return W;
  };
  A.claim = (addr) => A.terms.find(t => t.address === addr)?.labels?.["ng.placed"] ?? null;
  A.release = () => { A.writes.push(...A.held); A.held = []; A.hold = null; };
  return A;
}
// Ticks a second apart, every window each second, until nothing has happened for 10 s (and at least `min` ms).
async function settle(A, wins, t, { min = 0, until, also } = {}) {
  const end = t + min;
  for (let quiet = 0; quiet < 10 || t < end; t += 1000) {
    if (until?.()) return t;
    const fire = A.later; A.later = [];
    fire.forEach(f => f());
    for (const w of A.writes) {
      if (w.fail) { w.fail(new Error("unreachable")); continue; }
      const term = A.terms.find(x => x.address === w.address);
      const [k, v] = [w.kv.slice(0, w.kv.indexOf("=")), w.kv.slice(w.kv.indexOf("=") + 1)];
      if (v) term.labels[k] = v; else delete term.labels[k];
      w.res();
    }
    const busy = A.writes.length > 0 || fire.length > 0 || A.later.length > 0;
    A.writes = [];
    await new Promise(r => setImmediate(r));
    const before = A.log.length + A.labels.length;
    for (const W of wins) tbTick(W.st, W.api, t);
    also?.(t);
    quiet = !busy && A.log.length + A.labels.length === before && wins.every(W => !W.st.pending && !W.st.claim) ? quiet + 1 : 0;
  }
  return t;
}
const T = (l) => l.replace(/:\d+/, ":T");
const N = (l) => l.replace(/box\/pk\d+/, "box/pkN");
const share = (A, b, a) => A.size[b] / (A.size[a] + A.size[b]);

// ---- right, no size: focus the agent's pane, keep right, done once the pane is seen, focus back ----
{
  const A = app(), W = A.window("a");
  A.request("box/t2", "right,t1,");
  await settle(A, [W], 1000);
  eq("right: commands", A.log, ['a pane.focus {"pane":"box/p1"}', 'a terminal.keep {"terminal":"box/t2","place":"right"}', 'a pane.focus {"pane":"box/p9"}']);
  eq("right: claim then done, done with a pane", [A.labels.map(T), A.doneSeen], [["a box/t2 ng.placed=a:T", "a box/t2 ng.placed=a:T:done"], [true]]);
  eq("right: order, focus restored", [A.order, W.focus.pane], [["box/t1", "box/t2"], "box/p9"]);
}

// ---- the anchor already focused: nothing to give back ----
{
  const A = app(), W = A.window("a");
  W.focus = { space: "box/sp1", tab: "box/tb1", pane: "box/p1", terminal: "box/t1" };
  A.request("box/t2", "down,t1,");
  await settle(A, [W], 1000);
  eq("anchor focused: only the keep", A.log, ['a terminal.keep {"terminal":"box/t2","place":"down"}']);
}

// ---- left with size 0.25, a third pane on the far side of the anchor: keep right, swap, shrink on the shared border ----
{
  const A = app({ row: ["box/t5", "box/t1"] }), W = A.window("a");
  A.request("box/t2", "left,t1,0.25");
  await settle(A, [W], 1000);
  eq("left: focus, keep right, focus back, swap", A.log.slice(0, 4).map(N), ['a pane.focus {"pane":"box/p1"}', 'a terminal.keep {"terminal":"box/t2","place":"right"}', 'a pane.focus {"pane":"box/p9"}', 'a pane.swap {"pane":"box/pkN","target":"box/p1"}']);
  eq("left: browser before the anchor", A.order, ["box/t5", "box/t2", "box/t1"]);
  eq("left: the third pane keeps its width", A.size["box/t5"], 60);
  eq("left: about 25% of the pair", Math.abs(share(A, "box/t2", "box/t1") - 0.25) <= 0.04, true);
  eq("left: every resize moves the anchor's left border left", A.log.filter(l => l.includes("pane.resize")).every(l => l.includes('"pane":"box/p1","direction":"left"')), true);
}

// ---- right, a third pane after the anchor: the browser lands between them; grow and shrink on the shared border ----
for (const [size, dirn, who] of [[0.7, "left", "box/pk0"], [0.3, "right", "box/p1"]]) {
  const A = app({ row: ["box/t1", "box/t5"] }), W = A.window("a");
  A.request("box/t2", `right,t1,${size}`);
  await settle(A, [W], 1000);
  eq(`right ${size}: order, third pane keeps its width`, [A.order, A.size["box/t5"]], [["box/t1", "box/t2", "box/t5"], 60]);
  eq(`right ${size}: about ${size * 100}% of the pair`, Math.abs(share(A, "box/t2", "box/t1") - size) <= 0.04, true);
  const rs = A.log.filter(l => l.includes("pane.resize"));
  eq(`right ${size}: resizes ${who} ${dirn}`, rs.length > 0 && rs.every(l => l.includes(`"pane":"${who}","direction":"${dirn}"`)), true);
}

// ---- down and up: keep down; up swaps ----
{
  const A = app({ axis: "rows" }), W = A.window("a");
  A.request("box/t2", "down,t1,0.3");
  let t = await settle(A, [W], 1000);
  eq("down 0.3: about 30%", Math.abs(share(A, "box/t2", "box/t1") - 0.3) <= 0.04, true);
  A.request("box/t3", "up,t1,");
  await settle(A, [W], t);
  eq("down and up: keeps", A.log.filter(l => l.includes("terminal.keep")), ['a terminal.keep {"terminal":"box/t2","place":"down"}', 'a terminal.keep {"terminal":"box/t3","place":"down"}']);
  eq("up swaps once, browser above the anchor", [A.log.filter(l => l.includes("pane.swap")).length, A.order.indexOf("box/t3") < A.order.indexOf("box/t1")], [1, true]);
}

// ---- two windows race: one claim wins, one placement ----
{
  const A = app(), a = A.window("a"), b = A.window("b");
  A.request("box/t2", "left,t1,0.3");
  await settle(A, [a, b], 1000);
  eq("race: one keep", A.log.filter(l => l.includes("terminal.keep")).length, 1);
  eq("race: one done", A.labels.filter(l => l.endsWith(":done")).length, 1);
}

// ---- a second claim lands after the first window placed: the first stops (no swap, size or focus back) ----
{
  const A = app(), a = A.window("a"), b = A.window("b");
  A.request("box/t2", "left,t1,0.3");
  A.keepDelay = 3;
  A.hold = "b"; // b sees no claim at the same tick as a, but its write lands late
  let t = await settle(A, [a, b], 1000, { until: () => A.log.some(l => l.startsWith("a terminal.keep")) });
  A.release();
  await settle(A, [a, b], t);
  eq("late second claim: after its keep a only gives its focus back (no swap, no size)", A.log.filter(l => l.startsWith("a ")).map(l => l.split(" ")[1]), ["pane.focus", "terminal.keep", "pane.focus"]);
  eq("late second claim: b swaps and sizes once", [A.log.filter(l => l.startsWith("b pane.swap")).length, A.log.some(l => l.startsWith("b pane.resize"))], [1, true]);
  eq("late second claim: done once, by b", A.labels.filter(l => l.endsWith(":done")).map(l => l[0]), ["b"]);
}

// ---- a stale first claim (its window is gone): taken over once with :2 and placed; a stale :2 is left alone ----
{
  const A = app(), W = A.window("a");
  A.request("box/t2", "right,t1,", { "ng.placed": "ghost:5" });
  A.request("box/t3", "right,t1,", { "ng.placed": "ghost:5:2" });
  await settle(A, [W], 1000, { min: 60000 });
  eq("stale claim: taken over once", A.labels.filter(l => l.includes("box/t2")).map(T), ["a box/t2 ng.placed=a:T:2", "a box/t2 ng.placed=a:T:done"]);
  eq("stale claim: placed", A.order, ["box/t1", "box/t2"]);
  eq("stale :2 claim: never taken over", [A.labels.filter(l => l.includes("box/t3")), A.paneFor("box/t3")], [[], null]);
}

// ---- the keep fails: focus back, claim stays; a window tries once more after STALE_MS (:2), then never again ----
{
  const A = app(), a = A.window("a"), b = A.window("b");
  A.keepFails = true;
  A.request("box/t2", "right,t1,");
  await settle(A, [a, b], 1000, { min: 120000 });
  eq("keep fails: two tries in all, no done", [A.log.filter(l => l.includes("terminal.keep")).length, A.labels.some(l => l.endsWith(":done"))], [2, false]);
  eq("keep fails: the second is a takeover", /:2$/.test(A.claim("box/t2")), true);
  eq("keep fails: focus back each time", [a.focus.pane, b.focus.pane], ["box/p9", "box/p9"]);
}

// ---- Send back after done: the person's park stays ----
{
  const A = app(), W = A.window("a");
  A.request("box/t2", "right,t1,");
  let t = await settle(A, [W], 1000);
  const n = A.log.length;
  A.park("box/t2");
  await settle(A, [W, A.window("b")], t, { min: 60000 });
  eq("Send back after done: nothing runs again", [A.log.length - n, A.paneFor("box/t2"), A.claim("box/t2").endsWith(":done")], [0, null, true]);
}

// ---- the person kept it themselves (pane, no claim): marked done once; a later Send back stays ----
{
  const A = app(), W = A.window("a");
  A.request("box/t2", "right,t1,");
  A.panes.push({ pane: "box/px", terminal: "box/t2", tab: "box/tb3" });
  let t = await settle(A, [W], 1000);
  A.park("box/t2");
  await settle(A, [W], t, { min: 60000 });
  eq("kept by the person: done, no command, stays parked", [A.labels.map(T), A.log, A.paneFor("box/t2")], [["a box/t2 ng.placed=a:T:done"], [], null]);
}

// ---- the anchor is gone (agent closed): nobody claims, nothing opens; the browser stays in the background ----
{
  const A = app(), W = A.window("a");
  A.request("box/t2", "right,t404,");
  await settle(A, [W], 1000, { min: 60000 });
  eq("anchor missing: nothing runs, no claim", [A.log, A.labels], [[], []]);
}
{ // the anchor closes between claim and confirmation: no keep; the claim is left to go stale with nothing to place beside
  const A = app(), W = A.window("a");
  A.request("box/t2", "right,t1,");
  let t = await settle(A, [W], 1000, { until: () => A.labels.length >= 1 });
  A.panes = A.panes.filter(p => p.terminal !== "box/t1");
  await settle(A, [W], t, { min: 60000 });
  eq("anchor closes before the keep: no command", A.log, []);
}

// ---- focus: the person moves it while the keep is pending; Herdr's keep then focuses the browser: no restore ----
{
  const A = app(), W = A.window("a");
  A.keepDelay = 3; A.focusOnKeep = true;
  A.request("box/t2", "right,t1,");
  const t = await settle(A, [W], 1000, { until: () => A.log.some(l => l.includes("terminal.keep")) });
  W.focus = { ...W.focus, pane: "box/p8", terminal: "box/t98", tab: "box/tb2" };
  await settle(A, [W], t);
  eq("user switches during keep: no focus back", A.log.filter(l => l.includes("pane.focus")), ['a pane.focus {"pane":"box/p1"}']);
}
{ // the person moves focus after the pane showed (during the size steps): left alone
  const A = app(), W = A.window("a");
  A.request("box/t2", "right,t1,0.3");
  A.hook = (cmd, args, w) => { if (cmd === "pane.resize") w.focus = { ...w.focus, pane: "box/p8", terminal: "box/t98" }; };
  await settle(A, [W], 1000);
  eq("user switches during resize: their pane keeps focus", [W.focus.pane, A.log.filter(l => l.includes("pane.focus")).length], ["box/p8", 2]);
}
{ // keep focuses the browser and nobody else moved focus: focus back to the person's pane
  const A = app(), W = A.window("a");
  A.focusOnKeep = true;
  A.request("box/t2", "right,t1,");
  await settle(A, [W], 1000);
  eq("keep focuses the browser: focus back", W.focus.pane, "box/p9");
}

// ---- sizing stops when anchor and browser no longer share a tab ----
{
  const A = app(), W = A.window("a");
  A.request("box/t2", "right,t1,0.3");
  let t = await settle(A, [W], 1000, { until: () => A.labels.some(l => l.endsWith(":done")) });
  A.panes.find(p => p.terminal === "box/t1").tab = "box/tb7";
  await settle(A, [W], t);
  eq("anchor changes tabs before sizing: no resize", A.log.filter(l => l.includes("pane.resize")), []);
}

// ---- a failed label write: nothing placed, retried later ----
{
  const A = app(), W = A.window("a");
  A.failLabels = true;
  A.request("box/t2", "right,t1,");
  let t = await settle(A, [W], 1000);
  eq("failed write: nothing placed", A.log, []);
  A.failLabels = false;
  await settle(A, [W], t, { min: 40000 });
  eq("failed write: a later retry places it", A.log.filter(l => l.includes("terminal.keep")).length, 1);
}

// ---- ng.focus: each value once per window, the label left as it is ----
{
  const A = app(), W = A.window("a");
  A.terms.push({ address: "box/t5", state: "live", labels: { "ng.focus": "1000" } });
  A.panes.push({ pane: "box/p5", terminal: "box/t5", tab: "box/tb1" });
  let t = await settle(A, [W], 100000);
  eq("old focus label at start: ignored", A.log, []);
  A.terms.find(x => x.address === "box/t5").labels["ng.focus"] = String(t);
  t = await settle(A, [W], t);
  eq("new value: focused once, no label write", [A.log, A.labels], [['a pane.focus {"terminal":"box/t5"}'], []]);
  A.terms.find(x => x.address === "box/t5").labels["ng.focus"] = String(t + 1);
  await settle(A, [W], t);
  eq("next value: focused again", A.log.length, 2);
}
{ // the pane arrives after the label: focused once it shows
  const A = app(), W = A.window("a");
  let t = await settle(A, [W], 100000);
  A.terms.push({ address: "box/t5", state: "live", labels: { "ng.focus": String(t) } });
  t = await settle(A, [W], t, { min: 3000 });
  eq("pane arrives after focus label: nothing yet", A.log, []);
  A.panes.push({ pane: "box/p5", terminal: "box/t5", tab: "box/tb1" });
  await settle(A, [W], t);
  eq("pane arrives after focus label: focused once", A.log, ['a pane.focus {"terminal":"box/t5"}']);
}
{ // a value set moments before this window started still counts; two windows act once each
  const A = app(), a = A.window("a"), b = A.window("b");
  A.terms.push({ address: "box/t5", state: "live", labels: { "ng.focus": "98000" } });
  A.panes.push({ pane: "box/p5", terminal: "box/t5", tab: "box/tb1" });
  await settle(A, [a, b], 100000);
  eq("fresh focus on startup: focused once per window", A.log, ['a pane.focus {"terminal":"box/t5"}', 'b pane.focus {"terminal":"box/t5"}']);
}
{ // an empty first snapshot (the core still connecting) does not make an old label count as new
  const A = app(), W = A.window("a");
  const terms = A.terms;
  A.terms = [];
  tbTick(W.st, W.api, 100000);
  A.terms = terms;
  A.terms.push({ address: "box/t5", state: "live", labels: { "ng.focus": "1000" } });
  A.panes.push({ pane: "box/p5", terminal: "box/t5", tab: "box/tb1" });
  await settle(A, [W], 101000);
  eq("stale focus after an empty startup snapshot: ignored", A.log, []);
}

// ---- a local core: addresses without a machine prefix ----
{
  const A = app({ m: "" }), W = A.window("a");
  A.request("t2", "right,t1,0.3");
  await settle(A, [W], 1000);
  eq("right on a local core (no machine prefix)", [A.order, A.claim("t2").endsWith(":done"), Math.abs(share(A, "t2", "t1") - 0.3) <= 0.04], [["t1", "t2"], true, true]);
}

// ---- a focus request for the browser while it is being placed: it wins over focus back ----
{
  const A = app(), W = A.window("a");
  A.keepDelay = 2;
  A.request("box/t2", "right,t1,");
  const t = await settle(A, [W], 1000, { until: () => A.log.some(l => l.includes("terminal.keep")) });
  A.terms.find(x => x.address === "box/t2").labels["ng.focus"] = String(t);
  await settle(A, [W], t);
  eq("focus request for the browser while it is being placed: browser focused", [W.focus.pane, A.paneFor("box/t2")], [A.paneFor("box/t2"), "box/pk0"]);
}

// ---- late claim after the keep landed: the window whose keep landed still swaps and sizes ----
{
  const A = app(), a = A.window("a"), b = A.window("b");
  A.request("box/t2", "left,t1,0.3");
  A.hold = "b";
  const t = await settle(A, [a, b], 1000, { until: () => A.log.some(l => l.startsWith("a terminal.keep")) });
  A.release(); // b's claim lands in the same tick as a's pane
  await settle(A, [a, b], t);
  eq("late claim after the keep landed: browser before the anchor, sized", [A.order, Math.abs(share(A, "box/t2", "box/t1") - 0.3) <= 0.04, A.claim("box/t2").endsWith(":done")], [["box/t2", "box/t1"], true, true]);
  eq("late claim after the keep landed: one keep, one swap", [A.log.filter(l => l.includes("terminal.keep")).length, A.log.filter(l => l.includes("pane.swap")).length], [1, 1]);
}

// ---- hdw.js and tbplace.js in one window: one placement at a time (each keep lands before the next is asked) ----
{
  const A = app(), W = A.window("a");
  A.keepDelay = 3;
  const H = newPlaceState("h");
  const hapi = { ...W.api, label: (addr, v) => W.api.label(addr, `hdw.placed=${v}`), busy: () => tbBusy(W.st),
    spaces: () => [{ id: "box/sp1", tabs: [{ id: "box/tb1", name: "main" }] }, { id: "box/sp2", active: true, tabs: [{ id: "box/tb2", name: "two", active: true }] }] };
  W.api.busy = () => !!H.pending;
  A.terms.push({ address: "box/t50", state: "live", labels: { "hdw.worker": "w1" } });
  A.request("box/t2", "right,t1,");
  await settle(A, [W], 1000, { min: 40000, also: (t) => placeTick(H, hapi, t) });
  const ev = A.events;
  eq("hdw and tbplace together: both placed", [A.paneFor("box/t2") !== null, A.paneFor("box/t50") !== null], [true, true]);
  eq("hdw and tbplace together: each keep lands before the next keep", ev.every((e, i) => !e.startsWith("keep") || ev[i + 1] === `landed ${e.slice(5)}`), true);
  eq("hdw and tbplace together: browser beside the agent, focus back", [A.order, W.focus.pane], [["box/t1", "box/t2"], "box/p9"]);
}

if (fails) { console.log(`\n${fails} failed`); process.exit(1); }
console.log("\nall ok");
