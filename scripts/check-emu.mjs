// Tests for the emulator dock's pure parts (no Herdr needed): node scripts/check-emu.mjs
//  - leases.js: parsing the lease files, which are live, the agent's address; its two copies are byte-identical
//  - emu.js: the launcher against a small fake app: one split per agent, two windows racing, a dock already there,
//    no pane, a dock the person closed, a new lease, a stale claim, a failed label write
//  - fit.js: the dock's widths and the resize steps
import { readFileSync } from "node:fs";
import { parseLeases, liveLeases, leaseAddress } from "../mods/nightglass-emu/leases.js";
import { emuTick, newEmuState, emuLabelArgs, parseEmuClaim, wantedDocks, emuLive, LABEL } from "../mods/nightglass/emu.js";
import { layoutFor, targetWidth, resizeStep, frameH, widthFor, toDevice, RAIL } from "../mods/nightglass-emu/fit.js";

let fails = 0;
const eq = (name, got, want) => {
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) console.log("ok  ", name);
  else { fails++; console.log("FAIL", name, "\n  got ", g, "\n  want", w); }
};
const here = new URL("..", import.meta.url).pathname;
eq("leases.js copies are byte-identical",
  readFileSync(`${here}mods/nightglass/leases.js`, "utf8") === readFileSync(`${here}mods/nightglass-emu/leases.js`, "utf8"), true);

// ---- leases ----
const leaseText = (rows, now = 1000) => `now=${now}\n` + rows.map(([slot, f]) =>
  `@lease ${slot}\nowner=abc\npurpose=${f.purpose ?? "test"}\nexpires=${f.expires}\nstarted_emu=0\nsince=${f.since}\n${f.terminal ? `terminal=${f.terminal}\n` : ""}token=x\n`).join("");
const p = parseLeases(leaseText([["office", { expires: 2000, since: 900, terminal: "t142" }], ["emu", { expires: 999, since: 10, terminal: "t7" }],
  ["tablet", { expires: 2000, since: 5, terminal: "t9" }], ["emu2", { expires: 2000, since: 5 }]]));
eq("parse: clock and fields", [p.now, p.leases[0]], [1000, { slot: "office", owner: "abc", purpose: "test", expires: 2000, since: 900, started: false, terminal: "t142" }]);
eq("live: unexpired, a known slot, with a terminal", liveLeases(p).map(l => l.slot), ["office"]);
eq("live: judged on the lease machine's clock", liveLeases({ ...p, now: 500 }).map(l => l.slot), ["office", "emu"]);
eq("address", [leaseAddress({ terminal: "t142" }), leaseAddress({ terminal: "box/t1" })], ["server/t142", "box/t1"]);
eq("empty output", parseLeases(""), { now: null, leases: [] });
eq("wanted docks: one per agent, its earliest lease", wantedDocks([{ terminal: "t1", since: 50 }, { terminal: "t1", since: 40 }, { terminal: "t2", since: 7 }]),
  [{ address: "server/t1", lease: "40" }, { address: "server/t2", lease: "7" }]);
eq("label args", emuLabelArgs("server/t142", "ab:1:900"), ["label", "server/t142", "nightglass.emu=ab:1:900"]);
eq("parse claim", parseEmuClaim("ab:12:900:done"), { win: "ab", ms: 12, lease: "900", done: true, retry: false });

// ---- a fake app ----
// One core (terminals with labels, panes) shared by windows, each with its own focus. Label writes reach the core one
// step (a second) after they are made, in order, last write wins. pane.split adds the dock pane at once.
function app() {
  const A = {
    terms: [{ address: "server/t142", labels: {} }, { address: "server/t9", labels: {} }],
    panes: [{ pane: "server/pA", terminal: "server/t142", tab: "server/tb1" }, { pane: "server/pB", terminal: "server/t9", tab: "server/tb2" },
      { pane: "server/pF", terminal: "server/t1", tab: "server/tb0" }],
    leases: "now=1000\n", log: [], writes: [], n: 0, failLabels: false, failRead: false,
  };
  A.window = (name) => {
    const W = { focus: { pane: "server/pF", terminal: "server/t1" } };
    W.api = {
      panes: () => A.panes, terminals: () => A.terms, focused: () => W.focus,
      readLeases: () => A.failRead ? Promise.reject(new Error("down")) : Promise.resolve(A.leases),
      label: (address, value) => new Promise((res, rej) => {
        if (A.failLabels) A.writes.push({ fail: rej }); else A.writes.push({ address, value, res });
      }),
      run: (cmd, args) => {
        A.log.push(`${name} ${cmd} ${JSON.stringify(args)}`);
        if (cmd === "pane.split") { A.panes.push({ pane: `server/pd${A.n++}`, terminal: null, mod: args.mod, tab: A.panes.find(x => x.pane === args.pane).tab }); W.focus = { pane: A.panes.at(-1).pane, terminal: null }; }
        if (cmd === "pane.focus") W.focus = { pane: args.pane, terminal: A.panes.find(x => x.pane === args.pane)?.terminal ?? null };
      },
    };
    W.st = newEmuState(name);
    return W;
  };
  A.claim = (addr) => A.terms.find(t => t.address === addr)?.labels?.[LABEL] ?? null;
  A.closeDocks = () => { A.panes = A.panes.filter(x => !x.mod); };
  return A;
}
async function settle(A, wins, t, min = 0) {
  const end = t + min;
  for (let quiet = 0; quiet < 12 || t < end; t += 1000) {
    for (const w of A.writes) {
      if (w.fail) { w.fail(new Error("unreachable")); continue; }
      A.terms.find(x => x.address === w.address).labels[LABEL] = w.value;
      w.res();
    }
    const busy = A.writes.length > 0;
    A.writes = [];
    await new Promise(r => setImmediate(r));
    const before = A.log.length;
    for (const W of wins) emuTick(W.st, W.api, t);
    await new Promise(r => setImmediate(r));
    quiet = !busy && A.log.length === before && wins.every(W => !W.st.pending && !W.st.claim) ? quiet + 1 : 0;
  }
  return t;
}
const splits = (A) => A.log.filter(l => l.includes("pane.split"));
const lease = (rows) => leaseText(rows.map(([slot, terminal, since]) => [slot, { expires: 5000, since, terminal }]));

{ // one lease: one split beside the agent's pane, focus back where it was, the claim done
  const A = app(), W = A.window("w1");
  A.leases = lease([["office", "t142", 900]]);
  await settle(A, [W], 1e12);
  eq("one lease: one split", splits(A).map(l => l.replace(/"at":\d+/, '"at":T')),
    ['w1 pane.split {"direction":"right","pane":"server/pA","mod":"nightglass-emu","props":{"terminal":"server/t142","tab":"server/tb1","at":T}}']);
  eq("one lease: focus restored", W.focus.pane, "server/pF");
  eq("one lease: claim done for that lease", [parseEmuClaim(A.claim("server/t142")).done, parseEmuClaim(A.claim("server/t142")).lease], [true, "900"]);
  // A second device for the same agent: the dock shows it, no second split.
  A.leases = lease([["office", "t142", 900], ["emu", "t142", 950]]);
  await settle(A, [W], 2e12);
  eq("second device: no second split", splits(A).length, 1);
  // The leases end and the dock closes its pane; leasing again later opens a new one.
  A.leases = "now=1000\n"; A.closeDocks();
  let t = await settle(A, [W], 3e12);
  eq("leases ended: nothing split", splits(A).length, 1);
  A.leases = lease([["office", "t142", 1200]]);
  await settle(A, [W], t);
  eq("a new lease: a new dock", splits(A).length, 2);
}

{ // two windows (two devices) race: one split
  const A = app(), W1 = A.window("w1"), W2 = A.window("w2");
  A.leases = lease([["office", "t142", 900]]);
  await settle(A, [W1, W2], 1e12);
  eq("two windows: one split", splits(A).length, 1);
}

{ // the agent's tab already has a dock (another window made it, or a restart): nothing
  const A = app(), W = A.window("w1");
  A.panes.push({ pane: "server/pX", terminal: null, mod: "nightglass-emu", tab: "server/tb1" });
  A.leases = lease([["office", "t142", 900]]);
  await settle(A, [W], 1e12, 30000);
  eq("dock there: no split, no claim", [splits(A).length, A.claim("server/t142")], [0, null]);
}

{ // the lease names a terminal with no pane (a sub-agent, another machine's): nothing
  const A = app(), W = A.window("w1");
  A.leases = lease([["office", "t555", 900]]);
  await settle(A, [W], 1e12, 30000);
  eq("no pane: no split", splits(A).length, 0);
}

{ // the person closed the dock: it stays closed for that lease, by every window
  const A = app(), W = A.window("w1");
  A.leases = lease([["office", "t142", 900]]);
  let t = await settle(A, [W], 1e12);
  A.closeDocks();
  const W2 = A.window("w2");
  t = await settle(A, [W, W2], t, 60000);
  eq("closed by the person: not reopened", splits(A).length, 1);
}

{ // a claim left by a window that died: taken over after 20 s, once
  const A = app(), W = A.window("w1");
  A.terms[0].labels[LABEL] = "dead:1:900";
  A.leases = lease([["office", "t142", 900]]);
  const t = await settle(A, [W], 1e12, 15000);
  eq("stale claim: not before 20 s", splits(A).length, 0);
  await settle(A, [W], t, 20000);
  eq("stale claim: taken over", [splits(A).length, parseEmuClaim(A.claim("server/t142")).done], [1, true]);
}

{ // the claim for an older lease counts for nothing
  const A = app(), W = A.window("w1");
  A.terms[0].labels[LABEL] = "old:1:500:done";
  A.leases = lease([["office", "t142", 900]]);
  await settle(A, [W], 1e12);
  eq("older lease's claim: split", splits(A).length, 1);
}

{ // label writes fail (core unreachable): no split, tried again after 30 s; a failed lease read changes nothing
  const A = app(), W = A.window("w1");
  A.failLabels = true;
  A.leases = lease([["office", "t142", 900]]);
  const t = await settle(A, [W], 1e12, 20000);
  eq("failed write: no split", splits(A).length, 0);
  A.failLabels = false; A.failRead = true;
  await settle(A, [W], t, 40000);
  eq("failed write: tried again, lease list kept while unreadable", splits(A).length, 1);
}

{ // the sidebar's list of agents with a live emulator: shared once per change
  const A = app(), W = A.window("w1"), seen = [];
  W.api.share = (text) => seen.push(text);
  A.leases = lease([["office", "t142", 900], ["emu", "t9", 950]]);
  const t = await settle(A, [W], 1e12);
  A.leases = "now=1000\n";
  await settle(A, [W], t);
  eq("live list: shared on change only", seen, ["server/t142,server/t9", ""]);
  eq("live list: a row's address in it", [emuLive("server/t142,server/t9", "server/t9"), emuLive("server/t142", "server/t1"), emuLive(null, "x")], [true, false, false]);
}

// ---- geometry ----
const a = 2400 / 1080;
eq("frame height: 8 px bezel around 304 x 676", frameH(320, a), 692);
eq("widest frame for a height", [widthFor(692, a, 999), widthFor(5000, a, 320)], [320, 320]);
const L1 = layoutFor(1, 600, 900, a);
eq("one device, tall dock: 320 wide, dock = phone + 96", [L1.phone, L1.want], [320, 416]);
const L1s = layoutFor(1, 600, 500, a);
eq("one device, short dock: the phone fills the height", [L1s.phone, frameH(L1s.phone, a) <= 500 - 36 - 48 - 32], [L1s.phone, true]);
eq("one device, narrow dock: the phone fits the width", layoutFor(1, 300, 900, a).phone, 204);
const L2 = layoutFor(2, 900, 900, a);
eq("two devices: one size, dock = 2 phones + 88", [L2.want, L2.want === 2 * L2.phone + 88], [L2.want, true]);
const L3 = layoutFor(3, 900, 900, a);
eq("three devices: focus + thumb + 80", [L3.thumb > 0, L3.thumb < L3.phone, L3.want === L3.phone + L3.thumb + 80], [true, true, true]);
eq("target: capped at 40% of the pair", [targetWidth(416, 2000), targetWidth(416, 900), targetWidth(416, 0)], [416, 360, 416]);
eq("rail", RAIL, 52);
eq("resize: narrower is right, wider is left", [resizeStep(546, 416), resizeStep(300, 416), resizeStep(415, 416)],
  [{ direction: "right", px: 130 }, { direction: "left", px: 116 }, null]);
eq("resize: corrected by the measured ratio", resizeStep(546, 416, 1.1), { direction: "right", px: 118 });
eq("press to device px", [toDevice(0, 0, { w: 1080, h: 2400 }), toDevice(0.5, 1.2, { w: 1080, h: 2400 })], [{ x: 0, y: 0 }, { x: 540, y: 2399 }]);

console.log(fails ? `\n${fails} failed` : "\nall passed");
process.exit(fails ? 1 : 0);
