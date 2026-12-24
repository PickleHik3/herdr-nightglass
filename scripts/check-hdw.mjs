// Tests for mods/nightglass/hdw.js (no Herdr needed): node scripts/check-hdw.mjs
//  - hdwColor from a fake terminals() list
//  - placeTick against a small fake app: the commands it runs for workers 1-5, a freed quadrant, a parked worker
//  - the `hdw.placed` claim: two windows racing, foreign / parked / stale claims, remote addresses, failed writes
import { hdwColor, claudeAccount, tagFits, placeTick, newPlaceState, labelArgs, parseClaim } from "../mods/nightglass/hdw.js";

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

// ---- claudeAccount ----
const claude = { key: "claude" }, aterms = [
  { address: "box/a1", labels: { "claude.account": "famn" } },
  { address: "box/a2", labels: { "claude.account": "work" } },
  { address: "box/a3", labels: { "hdw.worker": "w", "hdw.account": "lib" } },
  { address: "box/a4", labels: {} },
  { address: "box/a5", labels: { "claude.account": "syd", "hdw.account": "lib" } },
];
const acctOf = (terminal, program = claude, app = null) => JSON.stringify(claudeAccount({ terminal, program, app }, aterms));
eq("account tag", acctOf("box/a1"), '{"name":"famn","color":"#8b5cf6"}');
eq("account not in the table", acctOf("box/a2"), '{"name":"work","color":null}');
eq("a worker's account", acctOf("box/a3"), '{"name":"lib","color":"#f59e0b"}');
eq("both labels: the one Claude itself set", acctOf("box/a5"), '{"name":"syd","color":"#22c55e"}');
eq("no account label", acctOf("box/a4"), "null");
eq("back in the shell: no tag", acctOf("box/a1", { key: "shell" }), "null");
eq("another agent: no tag", acctOf("box/a1", { key: "codex" }, "codex"), "null");
eq("tag room: unmeasured, 275 px, scrolled up, wide and scrolled up, too narrow, a long name",
  [tagFits(0, "syd", true), tagFits(275, "syd", false), tagFits(275, "syd", true), tagFits(340, "syd", true), tagFits(240, "famn", false), tagFits(300, "a-very-long-account-name", false)].join(),
  "true,true,false,true,false,false");
eq("mod pane: no tag", JSON.stringify(claudeAccount({ terminal: null }, aterms)), "null");

// ---- a fake app ----
// One core (terminals, spaces, panes) shared by any number of windows, each with its own focus. Label writes reach
// the core one step (a second) after they are made, in the order made, last write wins, as `hc label` does.
function app() {
  const A = {
    terms: [{ address: "box/t0", labels: { "herdr.space": "sp1" }, state: "live" }],
    spaces: [{ id: "box/sp1", active: true, tabs: [{ id: "box/tb1", name: "1", active: true }] },
             { id: "box/sp2", active: false, tabs: [{ id: "box/tb2", name: "1", active: true }] }],
    panes: [{ pane: "box/p0", terminal: "box/t0", tab: "box/tb1" }, { pane: "box/p9", terminal: "box/t99", tab: "box/tb2" }],
    log: [], labels: [], writes: [], later: [], n: 0, tn: 2, failLabels: false,
  };
  const paneOf = (id) => A.panes.find(p => p.pane === id);
  A.window = (name) => {
    const W = { focus: { space: "box/sp2", tab: "box/tb2", pane: "box/p9", terminal: "box/t99" } };
    W.api = {
      terminals: () => A.terms, panes: () => A.panes, spaces: () => A.spaces, machines: () => [{ name: "box", layout: "ready" }],
      focused: () => W.focus,
      label: (address, value) => new Promise((res, rej) => {
        A.labels.push(`${name} ${labelArgs(address, value).join(" ")}`);
        if (A.failLabels) A.writes.push({ fail: rej }); else A.writes.push({ address, value, res });
      }),
      run: (cmd, args) => {
        A.log.push(`${name ? name + " " : ""}${cmd} ${JSON.stringify(args)}`);
        if (cmd === "pane.focus" && args.pane) { const p = paneOf(args.pane); W.focus = { ...W.focus, pane: p.pane, terminal: p.terminal, tab: p.tab }; }
        if (cmd === "terminal.keep") {
          const at = paneOf(W.focus.pane);
          let tab = at.tab;
          if (args.place === "tab") {
            tab = `box/tbw${A.tn++}`;
            A.spaces.find(s => s.tabs.some(t => t.id === at.tab)).tabs.push({ id: tab, name: String(A.tn), active: false });
          }
          A.later.push({ pane: `box/pw${A.n++}`, terminal: args.terminal, tab }); // finishes in the background
        }
        if (cmd === "tab.rename") A.spaces.flatMap(s => s.tabs).find(t => t.id === args.id).name = args.name;
      },
    };
    W.st = newPlaceState(name || "win1");
    return W;
  };
  A.worker = (i, labels = {}) => A.terms.push({ address: `box/w${i}`, parent: "box/t0", state: "live", labels: { "hdw.worker": `w${i}`, "hdw.account": "lib", ...labels } });
  A.claim = (addr) => A.terms.find(t => t.address === addr)?.labels?.["hdw.placed"] ?? null;
  return A;
}
// Ticks a second apart, every window each second, until nothing has happened for 10 s (and at least `min` ms).
async function settle(A, wins, t, min = 0) {
  const end = t + min;
  for (let quiet = 0; quiet < 10 || t < end; t += 1000) {
    A.panes.push(...A.later); A.later = [];
    for (const w of A.writes) {
      if (w.fail) { w.fail(new Error("unreachable")); continue; }
      A.terms.find(x => x.address === w.address).labels["hdw.placed"] = w.value;
      w.res();
    }
    const busy = A.writes.length > 0;
    A.writes = [];
    await new Promise(r => setImmediate(r));
    const before = A.log.length + A.labels.length;
    for (const W of wins) placeTick(W.st, W.api, t);
    quiet = !busy && A.log.length + A.labels.length === before && wins.every(W => !W.st.pending && !W.st.claim) ? quiet + 1 : 0;
  }
  return t;
}
const slots = (A) => Object.fromEntries(A.terms.filter(x => x.labels["hdw.worker"]).map(x => {
  const c = parseClaim(A.claim(x.address));
  return [x.address, c && [c.done, c.slot, c.tab]];
}));
const T = (l) => l.replace(/:\d+/, ":T");

const A = app();
const W1 = A.window("");
let t = 1e12;
for (let i = 1; i <= 5; i++) A.worker(i);
t = await settle(A, [W1], t);
console.log("\nworkers 1-5, focus in another space (box/p9):\n  " + A.log.join("\n  "));
eq("placed slots (done labels, tab without its machine)", slots(A), {
  "box/w1": [true, 1, "tbw2"], "box/w2": [true, 2, "tbw2"], "box/w3": [true, 3, "tbw2"], "box/w4": [true, 4, "tbw2"], "box/w5": [true, 1, "tbw3"],
});
eq("tab names", A.spaces[0].tabs.map(t => t.name), ["1", "workers 1", "workers 2"]);
eq("focus restored", W1.focus.pane, "box/p9");
eq("no command touches box/tb1's own pane except as the new-tab anchor",
  A.log.filter(l => l.includes("box/p0")).length, 2);
eq("each worker: one claim, then done", A.labels.filter(l => l.includes(" box/w1 ")).map(T),
  [" label box/w1 hdw.placed=win1:T", " label box/w1 hdw.placed=win1:T:done:1:tbw2"]);

// w1 ends: its pane goes; w6 fills quadrant 1 (below w3, then swapped above it).
A.log.length = 0;
A.terms = A.terms.filter(x => x.address !== "box/w1");
A.panes = A.panes.filter(p => p.terminal !== "box/w1");
A.worker(6);
t = await settle(A, [W1], t);
console.log("\nw1 ends, w6 starts:\n  " + A.log.join("\n  "));
eq("w6 takes quadrant 1 of workers 1", slots(A)["box/w6"], [true, 1, "tbw2"]);

// w2 ends: quadrant 2 is filled below w4 and swapped up.
A.log.length = 0;
A.terms = A.terms.filter(x => x.address !== "box/w2");
A.panes = A.panes.filter(p => p.terminal !== "box/w2");
A.worker(7);
t = await settle(A, [W1], t);
console.log("\nw2 ends, w7 starts:\n  " + A.log.join("\n  "));
eq("w7 takes quadrant 2", slots(A)["box/w7"], [true, 2, "tbw2"]);

// The person parks w3 (pane goes, terminal lives): not placed again, by this window or a new one (another device),
// even past the stale time; a new worker takes its quadrant.
A.log.length = 0; A.labels.length = 0;
A.panes = A.panes.filter(p => p.terminal !== "box/w3");
const W2 = A.window("dev2");
t = await settle(A, [W1, W2], t, 45000);
eq("parked worker is left alone by every window", [A.log, A.labels], [[], []]);
A.worker(8);
t = await settle(A, [W1], t);
console.log("\nw3 parked, w8 starts:\n  " + A.log.join("\n  "));
eq("w8 takes quadrant 3", slots(A)["box/w8"], [true, 3, "tbw2"]);

// A worker the person already gave a pane is never moved, and is marked placed once.
A.log.length = 0; A.labels.length = 0;
A.terms.push({ address: "box/w9", parent: "box/t0", state: "live", labels: { "hdw.worker": "w9" } });
A.panes.push({ pane: "box/pX", terminal: "box/w9", tab: "box/tb1" });
t = await settle(A, [W1], t);
eq("worker with a pane is not moved", A.log, []);
eq("... and is marked done once", A.labels.map(T), [" label box/w9 hdw.placed=win1:T:done"]);

// Machine still loading: nothing is placed.
{
  const B = app(), W = B.window("");
  W.api.machines = () => [{ name: "box", layout: "loading" }];
  B.worker(1);
  await settle(B, [W], 1e12);
  eq("nothing placed while the layout loads", [B.log, B.labels], [[], []]);
}

// Two windows (two devices) see the same new worker in the same second: both claim, the core keeps the last write,
// exactly one places.
{
  const B = app(), Wa = B.window("lap"), Wb = B.window("tab");
  B.worker(1);
  await settle(B, [Wa, Wb], 1e12);
  console.log("\ntwo windows race for w1:\n  " + [...B.labels, ...B.log].join("\n  "));
  eq("race: both claimed", B.labels.filter(l => /=\w+:\d+$/.test(l)).length, 2);
  eq("race: exactly one terminal.keep", B.log.filter(l => l.includes("terminal.keep")).length, 1);
  eq("race: one pane for w1", B.panes.filter(p => p.terminal === "box/w1").length, 1);
  const c = parseClaim(B.claim("box/w1"));
  eq("race: the placer is the last writer and marked it done", [c.win, c.done, c.slot], ["tab", true, 1]);
}

// A fresh claim from another window: skipped (it is that window's to place), not overwritten.
{
  const B = app(), W = B.window("me");
  B.worker(1, { "hdw.placed": "other:5" });
  await settle(B, [W], 1e12, 15000);
  eq("foreign fresh claim: skipped", [B.log, B.labels], [[], []]);
}

// A stale first claim (unchanged 20 s, no pane): taken over once (":2") and placed; nothing before 20 s.
{
  const B = app(), W = B.window("me");
  B.worker(1, { "hdw.placed": "dead:5" });
  const tt = await settle(B, [W], 1e12, 15000);
  eq("stale: nothing before 20 s", [B.log, B.labels], [[], []]);
  await settle(B, [W], tt);
  eq("stale: one takeover claim", B.labels.map(T), ["me label box/w1 hdw.placed=me:T:2", "me label box/w1 hdw.placed=me:T:done:1:tbw2"]);
  eq("stale: placed once", B.log.filter(l => l.includes("terminal.keep")).length, 1);
}
// A takeover is final: never taken over again. Nor is a claim whose worker had a pane in the meantime, early.
{
  const B = app(), W = B.window("me");
  B.worker(1, { "hdw.placed": "dead:5:2" });
  await settle(B, [W], 1e12, 60000);
  eq("takeover claim is never retaken", [B.log, B.labels], [[], []]);
  B.worker(2, { "hdw.placed": "slow:5" });
  let tt = await settle(B, [W], 2e12, 15000);
  B.panes.push({ pane: "box/pS", terminal: "box/w2", tab: "box/tb1" });   // its placer's keep lands at 15 s
  tt = await settle(B, [W], tt, 3000);
  B.panes = B.panes.filter(p => p.pane !== "box/pS");                      // and the person parks it
  await settle(B, [W], tt, 15000);
  eq("a claim whose worker showed a pane restarts the stale clock", [B.log, B.labels], [[], []]);
}

// A failed label write (machine unreachable): nothing placed, retried after 30 s.
{
  const B = app(), W = B.window("me");
  B.failLabels = true;
  B.worker(1);
  const tt = await settle(B, [W], 1e12, 25000);
  eq("failed write: one try, nothing placed", [B.labels.length, B.log], [1, []]);
  await settle(B, [W], tt, 10000);
  eq("failed write: tried again after 30 s", B.labels.length, 2);
}

// The label command for remote (machine-qualified) and local addresses: passed whole, `hc label` resolves the machine.
eq("label args, remote", labelArgs("amal-build/t6z", "ab12:1700000000000"), ["label", "amal-build/t6z", "hdw.placed=ab12:1700000000000"]);
eq("label args, local", labelArgs("t6z", "ab12:1:done:2:tb3"), ["label", "t6z", "hdw.placed=ab12:1:done:2:tb3"]);
eq("parse done claim", parseClaim("ab:12:done:3:x/y"), { win: "ab", ms: 12, done: true, retry: false, slot: 3, tab: "x/y" });

console.log(fails ? `\n${fails} failed` : "\nall passed");
process.exit(fails ? 1 : 0);
