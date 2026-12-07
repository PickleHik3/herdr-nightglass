// Tests for mods/nightglass/tbplace.js (no Herdr needed): node scripts/check-tbplace.mjs
//  - parsePlace
//  - tbTick against a small fake app that adopts labelled terminals like the real one: park, keep, swap for left/up,
//    the size steps, focus restored, the claim between two windows, a request nobody can place, ng.focus requests
import { tbTick, newTbState, parsePlace } from "../mods/nightglass/tbplace.js";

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
// box/t1 is the agent, in pane box/p1 of tab box/tb1 (120 cols x 40 rows). A request terminal comes with the herdr
// labels and is adopted at once (pane box/adopt:p:<t>, to the right of the focused pane), as the app does. terminal.park
// drops the pane and the herdr labels; terminal.keep {place} adds a pane beside the focused one a second later, with
// the labels. Cells: a new pane takes half; pane.resize moves the border 10 px per cell.
function app() {
  const A = {
    terms: [{ address: "box/t1", state: "live", labels: { "herdr.space": "sp1", "herdr.tab": "tb1" } }],
    panes: [{ pane: "box/p1", terminal: "box/t1", tab: "box/tb1" }, { pane: "box/p9", terminal: "box/t99", tab: "box/tb2" }],
    cells: { "box/t1": { cols: 120, rows: 40 } }, order: ["box/t1"], // left to right
    log: [], labels: [], doneSeen: [], parkLate: 0, keepFails: false, writes: [], later: [], n: 0, failLabels: false,
  };
  const paneOf = (id) => A.panes.find(p => p.pane === id);
  A.request = (addr, place) => {
    A.terms.push({ address: addr, state: "live", labels: { "herdr.space": "sp1", "herdr.tab": "tb1", "ng.place": place } });
    A.panes.push({ pane: `box/adopt:p:${addr.slice(4)}`, terminal: addr, tab: "box/tb1" });
    A.cells["box/t1"].cols = 60; A.cells[addr] = { cols: 60, rows: 40 };
    A.order.push(addr);
  };
  A.window = (name) => {
    const W = { focus: { space: "box/sp2", tab: "box/tb2", pane: "box/p9", terminal: "box/t99" } };
    W.api = {
      terminals: () => A.terms, panes: () => A.panes, machines: () => [{ name: "box", layout: "ready" }], focused: () => W.focus,
      label: (address, kv) => new Promise((res, rej) => {
        A.labels.push(`${name} ${address} ${kv}`);
        if (kv.endsWith(":done")) A.doneSeen.push(A.panes.some(p => p.terminal === address)); // was a pane there when done was written
        if (A.failLabels) A.writes.push({ fail: rej }); else A.writes.push({ address, kv, res });
      }),
      get: async (address) => ({ address, ...A.cells[address] }),
      run: (cmd, args) => {
        A.log.push(`${name ? name + " " : ""}${cmd} ${JSON.stringify(args)}`);
        A.hook?.(cmd, args, W);
        if (cmd === "pane.focus") {
          const p = args.pane ? paneOf(args.pane) : A.panes.find(x => x.terminal === args.terminal);
          W.focus = { ...W.focus, pane: p.pane, terminal: p.terminal, tab: p.tab };
        }
        if (cmd === "terminal.park" && !A.parkFails) {
          const doPark = () => {
            A.panes = A.panes.filter(p => p.terminal !== args.terminal);
            const t = A.terms.find(x => x.address === args.terminal);
            delete t.labels["herdr.space"]; delete t.labels["herdr.tab"];
            A.order = A.order.filter(a => a !== args.terminal);
          };
          if (A.parkLate) { let n = A.parkLate; const wait = () => (--n > 0 ? A.later.push(wait) : doPark()); A.later.push(wait); } // the pane goes this many ticks later
          else doPark();
        }
        if (cmd === "terminal.keep" && !A.keepFails) {
          const at = W.focus.terminal, t = A.terms.find(x => x.address === args.terminal);
          A.later.push(() => {
            t.labels["herdr.space"] = "sp1"; t.labels["herdr.tab"] = "tb1";
            A.panes.push({ pane: `box/pk${A.n++}`, terminal: args.terminal, tab: "box/tb1" });
            const i = A.order.indexOf(at);
            A.order.splice(args.place === "right" || args.place === "down" ? i + 1 : i, 0, args.terminal);
            A.cells[at] = { ...A.cells[at], cols: 60 }; A.cells[args.terminal] = { cols: 60, rows: 40 };
          });
        }
        if (cmd === "pane.swap") {
          const a = A.order.indexOf(paneOf(args.pane).terminal), b = A.order.indexOf(paneOf(args.target).terminal);
          [A.order[a], A.order[b]] = [A.order[b], A.order[a]];
        }
        if (cmd === "pane.resize") { // moves the pane's border: 10 px per cell, 120 cols in all
          const t = paneOf(args.pane).terminal, other = A.order.find(a => a !== t);
          const d = Math.round(args.px / 10) * (args.direction === "left" || args.direction === "up" ? 1 : -1);
          const next = A.cells[t].cols + (A.order.indexOf(t) > A.order.indexOf(other) ? d : -d);
          A.cells[t].cols = next; A.cells[other].cols = 120 - next;
        }
      },
    };
    W.st = newTbState(name || "win1");
    return W;
  };
  A.claim = (addr) => A.terms.find(t => t.address === addr)?.labels?.["ng.placed"] ?? null;
  return A;
}
// Ticks a second apart, every window each second, until nothing has happened for 10 s.
async function settle(A, wins, t, { min = 0, until } = {}) {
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
    const busy = A.writes.length > 0 || fire.length > 0;
    A.writes = [];
    await new Promise(r => setImmediate(r));
    const before = A.log.length + A.labels.length;
    for (const W of wins) tbTick(W.st, W.api, t);
    quiet = !busy && A.log.length + A.labels.length === before && wins.every(W => !W.st.pending && !W.st.claim) ? quiet + 1 : 0;
  }
  return t;
}
const T = (l) => l.replace(/:\d+/, ":T");

// ---- right, no size: park, focus the agent's pane, keep right, focus back ----
{
  const A = app(), W = A.window("");
  await settle(A, [W], 1e12);
  A.request("box/t2", "right,t1,");
  await settle(A, [W], 1e12 + 20000);
  console.log("\nright:\n  " + A.log.join("\n  "));
  eq("right: commands", A.log, [
    'terminal.park {"terminal":"box/t2"}',
    'pane.focus {"pane":"box/p1"}',
    'terminal.keep {"terminal":"box/t2","place":"right"}',
    'pane.focus {"pane":"box/p9"}',
  ]);
  eq("right: claim then done", A.labels.map(T), [" box/t2 ng.placed=win1:T", " box/t2 ng.placed=win1:T:done"]);
  eq("right: order", A.order, ["box/t1", "box/t2"]);
  eq("right: focus restored", W.focus.pane, "box/p9");
}

// ---- left with size 0.25: keep right, swap, then resize steps until about 25% ----
{
  const A = app(), W = A.window("");
  await settle(A, [W], 1e12);
  A.request("box/t2", "left,t1,0.25");
  await settle(A, [W], 1e12 + 20000);
  console.log("\nleft 0.25:\n  " + A.log.join("\n  "));
  eq("left: park, focus, keep right, swap", A.log.slice(0, 4).map(l => l.replace(/box\/pk\d+/, "box/pkN")), [
    'terminal.park {"terminal":"box/t2"}',
    'pane.focus {"pane":"box/p1"}',
    'terminal.keep {"terminal":"box/t2","place":"right"}',
    'pane.swap {"pane":"box/pkN","target":"box/p1"}',
  ]);
  eq("left: new pane is first", A.order, ["box/t2", "box/t1"]);
  eq("left: grown from the right border (shrinks here)", A.log.filter(l => l.startsWith("pane.resize")).every(l => l.includes('"direction":"left"')), true);
  const c = A.cells["box/t2"].cols / 120;
  eq("left: about 25% of the width", Math.abs(c - 0.25) <= 0.04, true);
  eq("left: focus restored last", A.log.at(-1), 'pane.focus {"pane":"box/p9"}');
}

// ---- down and up ----
{
  const A = app(), W = A.window("");
  await settle(A, [W], 1e12);
  A.request("box/t2", "down,t1,");
  A.request("box/t3", "up,t1,");
  await settle(A, [W], 1e12 + 20000);
  eq("down and up: keeps", A.log.filter(l => l.startsWith("terminal.keep")), [
    'terminal.keep {"terminal":"box/t2","place":"down"}', 'terminal.keep {"terminal":"box/t3","place":"down"}']);
  eq("up swaps", A.log.filter(l => l.startsWith("pane.swap")).length, 1);
}

// ---- two windows race: one places ----
{
  const A = app(), W1 = A.window("a"), W2 = A.window("b");
  await settle(A, [W1, W2], 1e12);
  A.request("box/t2", "right,t1,");
  await settle(A, [W1, W2], 1e12 + 20000);
  eq("race: one keep", A.log.filter(l => l.includes("terminal.keep")).length, 1);
  eq("race: one done", A.labels.filter(l => l.endsWith(":done")).length, 1);
}

// ---- nobody can place it: `from` is not in a pane; the terminal is left alone ----
{
  const A = app(), W = A.window("");
  await settle(A, [W], 1e12);
  A.request("box/t2", "right,t77,");
  await settle(A, [W], 1e12 + 20000);
  eq("no from pane: nothing runs", [A.log, A.labels], [[], []]);
}

// ---- a failed label write: no placement, retried later ----
{
  const A = app(), W = A.window("");
  await settle(A, [W], 1e12);
  A.failLabels = true;
  A.request("box/t2", "right,t1,");
  let t = await settle(A, [W], 1e12 + 20000);
  eq("failed write: nothing placed", A.log, []);
  A.failLabels = false;
  A.labels.length = 0;
  await settle(A, [W], t + 40000);
  eq("later retry places it", A.log.filter(l => l.includes("terminal.keep")).length, 1);
}

// ---- ng.focus: focus the pane, clear the label; a label that was there at start is ignored ----
{
  const A = app();
  A.terms.push({ address: "box/t5", state: "live", labels: { "herdr.tab": "tb1", "ng.focus": "111" } });
  A.panes.push({ pane: "box/p5", terminal: "box/t5", tab: "box/tb1" });
  const W = A.window("");
  await settle(A, [W], 1e12);
  eq("old focus label: ignored", A.log, []);
  A.terms.find(t => t.address === "box/t5").labels["ng.focus"] = "222";
  await settle(A, [W], 1e12 + 20000);
  eq("focus request: pane.focus {terminal}, label cleared", [A.log, A.labels, A.terms.find(t => t.address === "box/t5").labels["ng.focus"] ?? null],
    [['pane.focus {"terminal":"box/t5"}'], [" box/t5 ng.focus="], null]);
}

// ---- the agent's pane closes after the park: the browser gets a tab of its own before the request is done ----
{
  const A = app(), W = A.window("");
  await settle(A, [W], 1e12);
  A.request("box/t2", "right,t1,");
  A.hook = (cmd) => { if (cmd === "terminal.park") A.panes = A.panes.filter(p => p.pane !== "box/p1"); };
  await settle(A, [W], 1e12 + 20000);
  eq("anchor closes after park: fallback tab", A.log.filter(l => l.startsWith("terminal.keep")), ['terminal.keep {"terminal":"box/t2","place":"tab"}']);
  eq("anchor closes after park: browser has a pane, then done", [A.panes.some(p => p.terminal === "box/t2"), A.labels.at(-1).endsWith(":done")], [true, true]);
}

// ---- the owner window goes away after the park: a later window recovers the stale claim ----
{
  const A = app(), W1 = A.window("a"), W2 = A.window("b");
  await settle(A, [W1], 1e12);
  A.request("box/t2", "right,t1,");
  const t = await settle(A, [W1], 1e12 + 20000, { until: () => A.log.some(l => l.includes("terminal.park")) });
  eq("owner restarts: parked by the first window", A.log.length, 1);
  await settle(A, [W2], t + 1000, { min: 90000 });
  eq("owner restarts: new window took over once and placed it", [A.labels.filter(l => /ng\.placed=b:\d+$/.test(l)).length, A.panes.some(p => p.terminal === "box/t2"), A.log.filter(l => l.startsWith("b terminal.keep")).length], [1, true, 1]);
  eq("owner restarts: ends done", A.claim("box/t2").endsWith(":done"), true);
}

// ---- a second claim lands after the first window confirmed: the first stops before any command ----
{
  const A = app(), W = A.window("a");
  await settle(A, [W], 1e12);
  A.request("box/t2", "right,t1,");
  const t = await settle(A, [W], 1e12 + 20000, { until: () => W.st.pending });
  A.terms.find(x => x.address === "box/t2").labels["ng.placed"] = "b:1";
  await settle(A, [W], t + 1000);
  eq("second claim after confirmation: no placement command", A.log, []);
}

// ---- the park does not take: the adopted pane stays and nothing is swapped or resized ----
{
  const A = app(), W = A.window("");
  await settle(A, [W], 1e12);
  A.parkFails = true;
  A.request("box/t2", "left,t1,0.25");
  await settle(A, [W], 1e12 + 20000);
  eq("park fails: only the park, layout intact", [A.log, A.order, A.claim("box/t2").endsWith(":done")], [['terminal.park {"terminal":"box/t2"}'], ["box/t1", "box/t2"], true]);
}

// ---- focus requests: the pane arrives after the label; a fresh one at startup counts ----
{
  const A = app(), W = A.window("");
  await settle(A, [W], 1e12);
  A.terms.push({ address: "box/t5", state: "live", labels: { "ng.focus": "1000000010000" } });
  for (let t = 1e12 + 20000; t < 1e12 + 25000; t += 1000) { tbTick(W.st, W.api, t); await new Promise(r => setImmediate(r)); }
  eq("pane arrives after focus label: nothing yet", A.log, []);
  A.panes.push({ pane: "box/p5", terminal: "box/t5", tab: "box/tb1" });
  await settle(A, [W], 1e12 + 26000);
  eq("pane arrives after focus label: focused once, label cleared", [A.log, A.labels], [['pane.focus {"terminal":"box/t5"}'], [" box/t5 ng.focus="]]);
}
{
  const A = app();
  A.terms.push({ address: "box/t5", state: "live", labels: { "ng.focus": "1000000000500" } });
  A.panes.push({ pane: "box/p5", terminal: "box/t5", tab: "box/tb1" });
  const W = A.window("");
  await settle(A, [W], 1e12);
  eq("fresh focus on startup: focused, label cleared", [A.log, A.labels], [['pane.focus {"terminal":"box/t5"}'], [" box/t5 ng.focus="]]);
}

// ---- the person switches panes during a sized placement: their pane keeps focus ----
{
  const A = app(), W = A.window("");
  await settle(A, [W], 1e12);
  A.panes.push({ pane: "box/p5", terminal: "box/t5", tab: "box/tb1" });
  A.hook = (cmd, args, w) => { if (cmd === "pane.resize") w.focus = { ...w.focus, pane: "box/p5", terminal: "box/t5" }; };
  A.request("box/t2", "right,t1,0.25");
  await settle(A, [W], 1e12 + 20000);
  eq("user switches panes during resize: focus left alone", [W.focus.pane, A.log.filter(l => l.includes("pane.focus")).length], ["box/p5", 1]);
}

// ---- the invariant: a live ng.place terminal ends up with a pane; done only after a pane was seen ----
{ // stale park with a closed anchor: the owner window is gone, the agent's pane closes, a new window opens a tab
  const A = app(), W1 = A.window("a"), W2 = A.window("b");
  await settle(A, [W1], 1e12);
  A.request("box/t2", "right,t1,");
  const t = await settle(A, [W1], 1e12 + 20000, { until: () => A.log.some(l => l.includes("terminal.park")) });
  A.panes = A.panes.filter(p => p.pane !== "box/p1");
  await settle(A, [W2], t + 1000, { min: 90000 });
  eq("stale park with closed anchor: b opens a tab", A.log.filter(l => l.startsWith("b terminal.keep")), ['b terminal.keep {"terminal":"box/t2","place":"tab"}']);
  eq("stale park with closed anchor: pane, then done", [A.panes.some(p => p.terminal === "box/t2"), A.claim("box/t2").endsWith(":done"), A.doneSeen], [true, true, [true]]);
}
{ // both keeps fail (layout outage), then the layout recovers: still eligible, ends with a pane
  const A = app(), W = A.window("a");
  await settle(A, [W], 1e12);
  A.keepFails = true;
  A.request("box/t2", "right,t1,");
  let t = await settle(A, [W], 1e12 + 20000, { min: 40000 });
  eq("both keeps fail: no done while the browser has no pane", [A.panes.some(p => p.terminal === "box/t2"), A.labels.some(l => l.endsWith(":done"))], [false, false]);
  A.keepFails = false;
  await settle(A, [W], t + 1000, { min: 120000 });
  eq("layout recovers: pane, then done", [A.panes.some(p => p.terminal === "box/t2"), A.claim("box/t2").endsWith(":done"), A.doneSeen], [true, true, [true]]);
}
{ // a live ng.place terminal whose anchor is gone and nobody owns: a tab, in any window
  const A = app(), W = A.window("a");
  await settle(A, [W], 1e12);
  A.request("box/t2", "right,t77,");
  A.panes = A.panes.filter(p => p.terminal !== "box/t2");
  A.terms.find(x => x.address === "box/t2").labels["ng.placed"] = "gone:1";
  await settle(A, [W], 1e12 + 1000, { min: 90000 });
  eq("no anchor, no owner: a tab", [A.log.filter(l => l.includes("terminal.keep")), A.panes.some(p => p.terminal === "box/t2"), A.doneSeen], [["a terminal.keep {\"terminal\":\"box/t2\",\"place\":\"tab\"}"], true, [true]]);
}
{ // the person selects another pane while the park is pending: placement ends on their selection
  const A = app(), W = A.window("");
  await settle(A, [W], 1e12);
  A.panes.push({ pane: "box/p5", terminal: "box/t5", tab: "box/tb1" });
  A.hook = (cmd, args, w) => { if (cmd === "terminal.park") w.focus = { ...w.focus, pane: "box/p5", terminal: "box/t5" }; };
  A.request("box/t2", "right,t1,");
  await settle(A, [W], 1e12 + 20000);
  eq("user switches while park is pending: ends on their pane", W.focus.pane, "box/p5");
}
{ // an empty first snapshot (the core is still connecting) must not make an old focus label count as fresh
  const A = app(), W = A.window("");
  const real = A.terms;
  A.terms = [];
  tbTick(W.st, W.api, 1e12);
  A.terms = [...real, { address: "box/t5", state: "live", labels: { "ng.focus": "111" } }];
  A.panes.push({ pane: "box/p5", terminal: "box/t5", tab: "box/tb1" });
  await settle(A, [W], 1e12 + 1000);
  eq("stale focus after an empty startup snapshot: ignored", A.log, []);
}

{ // park completes after WAIT_MS: the request was marked done with the adopted pane still there, then the pane goes
  const A = app(), W = A.window("");
  await settle(A, [W], 1e12);
  A.parkLate = 14;
  A.request("box/t2", "right,t1,");
  await settle(A, [W], 1e12 + 20000, { min: 60000 });
  eq("park completes after timeout: the browser gets a replacement pane", [A.panes.some(p => p.terminal === "box/t2"), A.log.filter(l => l.includes("terminal.keep"))], [true, ['terminal.keep {"terminal":"box/t2","place":"tab"}']]);
  eq("park completes after timeout: done only with a pane", [A.claim("box/t2").endsWith(":done"), A.doneSeen.every(x => x)], [true, true]);
}
{ // a new focus request lands before the clear for the old one: the new one still focuses
  const A = app();
  A.terms.push({ address: "box/t5", state: "live", labels: { "herdr.tab": "tb1" } });
  A.panes.push({ pane: "box/p5", terminal: "box/t5", tab: "box/tb1" });
  const W = A.window("");
  await settle(A, [W], 1e12);
  const lab = A.terms.find(t => t.address === "box/t5").labels;
  lab["ng.focus"] = "1000000020000";
  tbTick(W.st, W.api, 1e12 + 20000);
  lab["ng.focus"] = "1000000020500"; // the newer value is in before the old acknowledgement
  await settle(A, [W], 1e12 + 21000);
  eq("new focus request overtakes old clear: focused twice, label cleared at the end", [A.log.filter(l => l.startsWith("pane.focus")).length, lab["ng.focus"] ?? null], [2, null]);
}
{ // the anchor moves to another tab during the size probe: no resize
  const A = app(), W = A.window("");
  await settle(A, [W], 1e12);
  A.request("box/t2", "right,t1,0.25");
  const t = await settle(A, [W], 1e12 + 20000, { until: () => W.st.pending?.probe });
  A.panes.find(p => p.pane === "box/p1").tab = "box/tb2";
  await settle(A, [W], t + 1000);
  eq("anchor changes tabs during size probe: no resize", A.log.filter(l => l.startsWith("pane.resize")), []);
}

if (fails) { console.log(`\n${fails} failed`); process.exit(1); }
console.log("\nall ok");
