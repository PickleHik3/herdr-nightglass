// Tests for mods/nightglass/hdw.js (no Herdr needed): node scripts/check-hdw.mjs
//  - hdwColor from a fake terminals() list
//  - placeTick against a small fake app: the commands it runs for workers 1-5, a freed quadrant, a parked worker
import { hdwColor, placeTick } from "../mods/nightglass/hdw.js";

let fails = 0;
const eq = (name, got, want) => {
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) console.log("ok  ", name);
  else { fails++; console.log("FAIL", name, "\n  got ", g, "\n  want", w); }
};

// ---- colours ----
const terms = [
  { address: "box/t1", labels: { "hdw.worker": "w1", "hdw.color": "F59E0B" } },
  { address: "box/t2", labels: { "hdw.worker": "w2", "hdw.color": "#abc" } },
  { address: "box/t3", labels: { "hdw.worker": "w3", "hdw.account": "Syd" } },
  { address: "box/t4", labels: { "hdw.worker": "w4", "hdw.color": "nothex", "hdw.account": "famn" } },
  { address: "box/t5", labels: {} },
];
eq("color label, 6 hex", hdwColor({ terminal: "box/t1", title: "x" }, terms), "#f59e0b");
eq("color label, 3 hex with #", hdwColor({ terminal: "box/t2" }, terms), "#aabbcc");
eq("account label", hdwColor({ terminal: "box/t3" }, terms), "#22c55e");
eq("bad colour falls back to account", hdwColor({ terminal: "box/t4" }, terms), "#8b5cf6");
eq("title suffix", hdwColor({ terminal: "box/t5", title: "review · lib" }, terms), "#f59e0b");
eq("no labels, no suffix", hdwColor({ terminal: "box/t5", title: "bash" }, terms), null);
eq("unknown terminal", hdwColor({ terminal: "box/t9", title: "bash" }, terms), null);
eq("mod pane", hdwColor({ terminal: null, title: "files" }, terms), null);

// ---- a fake app ----
// Panes keep their order of creation; geometry is tracked as each pane's quadrant guess only for the report.
function app() {
  const A = {
    terms: [{ address: "box/t0", labels: { "herdr.space": "sp1" }, state: "live" }],
    spaces: [{ id: "box/sp1", active: true, tabs: [{ id: "box/tb1", name: "1", active: true }] },
             { id: "box/sp2", active: false, tabs: [{ id: "box/tb2", name: "1", active: true }] }],
    panes: [{ pane: "box/p0", terminal: "box/t0", tab: "box/tb1" }, { pane: "box/p9", terminal: "box/t99", tab: "box/tb2" }],
    focus: { space: "box/sp2", tab: "box/tb2", pane: "box/p9", terminal: "box/t99" },
    log: [], n: 0, tn: 2,
  };
  const paneOf = (id) => A.panes.find(p => p.pane === id);
  A.api = {
    terminals: () => A.terms, panes: () => A.panes, spaces: () => A.spaces, machines: () => [{ name: "box", layout: "ready" }],
    focused: () => A.focus, save: () => {},
    run: (cmd, args) => {
      A.log.push(`${cmd} ${JSON.stringify(args)}`);
      if (cmd === "pane.focus" && args.pane) { const p = paneOf(args.pane); A.focus = { ...A.focus, pane: p.pane, terminal: p.terminal, tab: p.tab }; }
      if (cmd === "terminal.keep") {
        const at = paneOf(A.focus.pane);
        let tab = at.tab;
        if (args.place === "tab") {
          tab = `box/tbw${A.tn++}`;
          A.spaces.find(s => s.tabs.some(t => t.id === at.tab)).tabs.push({ id: tab, name: String(A.tn), active: false });
        }
        A.later = { pane: `box/pw${A.n++}`, terminal: args.terminal, tab }; // finishes in the background
      }
      if (cmd === "tab.rename") A.spaces.flatMap(s => s.tabs).find(t => t.id === args.id).name = args.name;
    },
  };
  A.worker = (i) => A.terms.push({ address: `box/w${i}`, parent: "box/t0", state: "live", labels: { "hdw.worker": `w${i}`, "hdw.account": "lib" } });
  return A;
}
// Run ticks a second apart until nothing happens for 10 s; the background keep lands one tick after it is asked.
function settle(A, st, t) {
  for (let quiet = 0; quiet < 10; t += 1000) {
    if (A.later) { A.panes.push(A.later); A.later = null; }
    const before = A.log.length;
    placeTick(st, A.api, t);
    quiet = A.log.length === before && !st.pending ? quiet + 1 : 0;
  }
  return t;
}

const A = app();
const st = { placed: {}, seen: {}, pending: null };
let t = 1e12;
for (let i = 1; i <= 5; i++) A.worker(i);
t = settle(A, st, t);
console.log("\nworkers 1-5, focus in another space (box/p9):\n  " + A.log.join("\n  "));
eq("placed slots", Object.fromEntries(Object.entries(st.placed).map(([a, v]) => [a, [v.tab, v.slot]])), {
  "box/w1": ["box/tbw2", 1], "box/w2": ["box/tbw2", 2], "box/w3": ["box/tbw2", 3], "box/w4": ["box/tbw2", 4], "box/w5": ["box/tbw3", 1],
});
eq("tab names", A.spaces[0].tabs.map(t => t.name), ["1", "workers 1", "workers 2"]);
eq("focus restored", A.focus.pane, "box/p9");
eq("no command touches box/tb1's own pane except as the new-tab anchor",
  A.log.filter(l => l.includes("box/p0")).length, 2);

// w1 ends: its pane goes; w6 fills quadrant 1 (below w3, then swapped above it).
A.log.length = 0;
A.terms = A.terms.filter(x => x.address !== "box/w1");
A.panes = A.panes.filter(p => p.terminal !== "box/w1");
A.worker(6);
t = settle(A, st, t);
console.log("\nw1 ends, w6 starts:\n  " + A.log.join("\n  "));
eq("w6 takes quadrant 1 of workers 1", [st.placed["box/w6"].tab, st.placed["box/w6"].slot], ["box/tbw2", 1]);

// w2 ends: quadrant 2 is filled below w4 and swapped up.
A.log.length = 0;
A.terms = A.terms.filter(x => x.address !== "box/w2");
A.panes = A.panes.filter(p => p.terminal !== "box/w2");
A.worker(7);
t = settle(A, st, t);
console.log("\nw2 ends, w7 starts:\n  " + A.log.join("\n  "));
eq("w7 takes quadrant 2", [st.placed["box/w7"].tab, st.placed["box/w7"].slot], ["box/tbw2", 2]);

// The person parks w3 (pane goes, terminal lives): not placed again; a new worker takes its quadrant.
A.log.length = 0;
A.panes = A.panes.filter(p => p.terminal !== "box/w3");
t = settle(A, st, t);
eq("parked worker is left alone", A.log, []);
A.worker(8);
t = settle(A, st, t);
console.log("\nw3 parked, w8 starts:\n  " + A.log.join("\n  "));
eq("w8 takes quadrant 3", [st.placed["box/w8"].tab, st.placed["box/w8"].slot], ["box/tbw2", 3]);

// A worker the person already gave a pane is never moved.
A.log.length = 0;
A.terms.push({ address: "box/w9", parent: "box/t0", state: "live", labels: { "hdw.worker": "w9" } });
A.panes.push({ pane: "box/pX", terminal: "box/w9", tab: "box/tb1" });
t = settle(A, st, t);
eq("worker with a pane is not moved", A.log, []);

// Machine still loading: nothing is placed.
const B = app();
B.api.machines = () => [{ name: "box", layout: "loading" }];
B.worker(1);
settle(B, { placed: {}, seen: {}, pending: null }, 1e12);
eq("nothing placed while the layout loads", B.log, []);

console.log(fails ? `\n${fails} failed` : "\nall passed");
process.exit(fails ? 1 : 0);
