// Tests for the emulator dock's pure parts (no Herdr needed): node scripts/check-emu.mjs
//  - leases.js: parsing the lease files, which are live, the agent's address; its three copies are byte-identical
//  - the phone (nightglass-phone emuzoom.js): which pane it zooms over a dock, the list of zoomed tabs, and the desktop's
//    zooming out of them (emu.js phoneUnzoom)
//  - emu.js: the launcher against a small fake app: one split per agent, two windows racing, a dock already there,
//    no pane, a dock the person closed, a new lease, a stale claim, a failed label write
//    a busy window, a layout that is not ready, a pane that never appears, focus with no pane, a throwing split
//  - fit.js: the dock's widths and the resize steps, when it closes itself, the 40% total after a resize, the frame stack
//  - annexb.py: scrcpy's packets to Annex-B with a delimiter after each frame; stream.sh in a sandbox
import { readFileSync, mkdtempSync, symlinkSync, existsSync, readFileSync as rf, writeFileSync, mkdirSync, utimesSync, chmodSync, readdirSync } from "node:fs";
import { spawnSync, spawn } from "node:child_process";
import { tmpdir } from "node:os";
import { useViews, loadViews, viewsKnown, viewsWord, androidOnly, hasAndroid, slotHue, slotOrder, dockUnnamed, parseLeases, liveLeases, leaseAddress, stillLeased, leaseMachine, useLeaseMachine, SLOTS, slotFor, q, adbLine, dockName, dockTag, dockOf, joinedTo, seamless, blockFor, nameOf } from "../mods/nightglass-emu/leases.js";
import { emuTick, newEmuState, emuLabelArgs, parseEmuClaim, wantedDocks, emuLive, emuBusy, claimCovers, LABEL, phoneUnzoom, PHONE_ZOOM_KEY } from "../mods/nightglass/emu.js";
import { dockZoom, zoomList, zoomSeen, freshList, liveList, emuLive as phoneEmuLive, EMU_LIVE_KEY as PHONE_LIVE_KEY, ZOOM_KEY } from "../mods/nightglass-phone/emuzoom.js";
import { EMU_LIVE_KEY } from "../mods/nightglass/emu.js";
import * as MAIN from "../mods/nightglass/leases.js";
import { text as viewsText, SITE } from "./fixture-views.mjs";
import { layoutFor, targetWidth, resizeStep, frameH, widthFor, toDevice, RAIL, closeDue, ownPane, closeCommand, streamDue, startDue, streamsOn, WARM_MS, pushFrame, STACK, rescaleTotal, newSizer, sizerSize, sizerSettle, sizerStep, dockResize, foldedAt, ASK_MS, CAP } from "../mods/nightglass-emu/fit.js";

let fails = 0;
const eq = (name, got, want, why) => {
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) console.log("ok  ", name);
  else { fails++; console.log("FAIL", name, "\n  got ", g, "\n  want", w, why ? `\n  ${why}` : ""); }
};
const here = new URL("..", import.meta.url).pathname;
eq("leases.js copies are byte-identical",
  ["nightglass-emu", "nightglass-phone"].map(m => readFileSync(`${here}mods/nightglass/leases.js`, "utf8") === readFileSync(`${here}mods/${m}/leases.js`, "utf8")), [true, true]);

// ---- the phone: the agent's pane alone over its dock ----
{
  const agent = { pane: "p1", tab: "T", terminal: "server/t1", focused: false, zoomed: false };
  const other = { pane: "p3", tab: "T", terminal: "server/t2", focused: false, zoomed: false };
  const dock = { pane: "p2", tab: "T", terminal: null, mod: "nightglass-emu", focused: false, zoomed: false };
  const lone = { pane: "p9", tab: "U", terminal: "server/t9", focused: true, zoomed: false };
  eq("phone zoom: no dock in the tab, nothing to zoom (look again later)", dockZoom([agent, other, lone], "T", "server/t1"), { docks: [], pane: null });
  eq("phone zoom: the focused terminal pane", dockZoom([agent, dock, { ...other, focused: true }], "T", "server/t1"), { docks: ["p2"], pane: "p3" });
  eq("phone zoom: focus on the dock: the opened terminal's pane", dockZoom([other, agent, { ...dock, focused: true }], "T", "server/t1"), { docks: ["p2"], pane: "p1" });
  eq("phone zoom: else the tab's first terminal", dockZoom([dock, other, agent], "T", "server/t7"), { docks: ["p2"], pane: "p3" });
  eq("phone zoom: something zoomed already (the person): left alone", dockZoom([agent, { ...dock, zoomed: true }], "T", "server/t1"), { docks: ["p2"], pane: null });
  eq("phone zoom: another tab's dock doesn't count", dockZoom([lone, dock], "U", "server/t9"), { docks: [], pane: null });
  eq("phone zoom: no tab", dockZoom([agent, dock], null, null), { docks: [], pane: null });
  const z = (tab, zoomed = true, d = "p2") => ({ tab, dock: d, zoomed });
  eq("zoom list: appended once, closed tabs dropped", zoomList([z("T"), z("gone"), z("U", false, "p8")], "T", ["p2"], [agent, lone], true), [z("U", false, "p8"), z("T")]);
  eq("zoom list: from nothing (or junk)", [zoomList(undefined, "T", ["p2"], [agent], false), zoomList(["T", null], "T", ["p2"], [agent], true)], [[z("T", false)], [z("T")]]);
  eq("zoom list: seen is per dock: a new dock (a new lease) in a handled tab is not seen",
    [zoomSeen([z("T", false)], "T", ["p2"]), zoomSeen([z("T")], "T", ["p5"]), zoomSeen([z("U")], "T", ["p2"]), zoomSeen(null, "T", ["p2"])], [true, false, false, false]);
  { // a second agent's dock comes before the first in a tab the phone zoomed, then the first one closes
    const zoomed = { ...agent, zoomed: true }, d5 = { ...dock, pane: "p5" }, tab = [zoomed, d5, other, dock], had = [z("T")];
    const { docks, pane } = dockZoom(tab, "T", "server/t1"), after = zoomList(had, "T", docks, tab, !!pane);
    eq("zoom list: a second dock in a tab the phone zoomed: handled, still marked zoomed",
      [zoomSeen(had, "T", docks), after, phoneUnzoom(after, tab)], [false, [z("T", true, "p5"), z("T", true, "p2")], ["p1"]]);
    eq("zoom list: one of two docks closes: nothing new to handle", [zoomSeen(after, "T", ["p2"]), zoomSeen(after, "T", ["p5"])], [true, true]);
    eq("zoom list: a second dock in a tab the person zoomed: still the person's", zoomList([z("T", false)], "T", docks, tab, false).map(e => e.zoomed), [false, false]);
  }
  eq("fresh list at load: a zoom the window lost goes (zoomed again), a kept one and a left-alone one stay, closed tabs go",
    freshList([z("T"), z("U"), z("V", false), z("gone")], [agent, { ...lone, zoomed: true }, { pane: "p7", tab: "V", terminal: "x", zoomed: false }]),
    [z("U"), z("V", false)]);
  eq("desktop unzoom: the zoomed pane of each tab the phone zoomed",
    phoneUnzoom([z("T"), z("gone")], [{ ...agent, zoomed: true }, dock, { ...lone, zoomed: true }]), ["p1"]);
  eq("desktop unzoom: a tab the person had zoomed is left zoomed", phoneUnzoom([z("T", false)], [{ ...agent, zoomed: true }]), []);
  eq("desktop unzoom: no list", [phoneUnzoom(null, [{ ...agent, zoomed: true }]), phoneUnzoom([], [{ ...agent, zoomed: true }])], [[], []]);
  eq("phone keys match the desktop's", [PHONE_ZOOM_KEY === ZOOM_KEY, PHONE_LIVE_KEY === EMU_LIVE_KEY], [true, true]);
  eq("layout-cycle uses the same zoom key", readFileSync(`${here}mods/layout-cycle/main.js`, "utf8").includes(`"${ZOOM_KEY}"`), true);
  const live = liveList([{ terminal: "t2" }, { terminal: "t1" }, { terminal: "t2" }], (l) => `server/${l.terminal}`);
  eq("phone live list: sorted, once each, the desktop's format", [live, phoneEmuLive(live, "server/t1"), phoneEmuLive(live, "server/t3"), phoneEmuLive(live, null), emuLive(live, "server/t2")],
    ["server/t1,server/t2", true, false, false, true]);
}

// ---- the views file ----
{
  const none = [viewsKnown(), useLeaseMachine([{ name: "server" }, { name: null }])];
  const missing = [useViews(null), viewsKnown(), Object.keys(SLOTS), useLeaseMachine([{ name: null }])];
  eq("views: nothing before the file is read, and nothing without one (no machine is read)", [none, missing], [[false, false], [true, true, [], false]]);
  useViews(JSON.stringify({ views: { emu: { serial: "emulator-5554" }, site: { picture: "shot" }, "../x": { picture: "no" }, junk: { name: "no source" } } }));
  eq("views: on the app's own computer unless said otherwise; an id that is no file name, or no source: left out",
    [useLeaseMachine([{ name: null }]), leaseMachine(), leaseAddress({ terminal: "t5" }), SLOTS, nameOf("site"), ["emu", "site"].map(slotHue)],
    [true, null, "t5", { emu: { serial: "emulator-5554", on: null, ssh: null, adb: "adb", keeper: true }, site: { picture: "shot", every: 1, w: 1280, h: 800, on: null, ssh: null } }, "site", [2, 8]]);
  eq("views: with one that is no Android device they are screens", [viewsWord(), androidOnly(), hasAndroid(), dockName("t5"), dockTag({ name: "Screens · t5" }), dockTag({ name: "Emulators · t5" }), ["", "Screens", "Emulators", "mine"].map(name => dockUnnamed({ name }))],
    ["Screens", false, true, "Screens · t5", "t5", "t5", [true, true, true, false]]);
  const kept = [useViews('{ "views": { "emu"'), Object.keys(SLOTS)];
  eq("views: half a file is skipped, what was there stays; the same text again is no change", [kept, useViews("[]"), Object.keys(SLOTS), useViews("[]")], [[false, ["emu", "site"]], true, [], false]);
  let reads = 0, file = "{}";
  const read = async () => { reads++; if (file === null) throw new Error("ENOENT"); return file; };
  const got = [await loadViews(read, 1e6)];
  file = JSON.stringify({ views: { site: SITE } });
  got.push(await loadViews(read, 1e6 + 4000), await loadViews(read, 1e6 + 5000), Object.keys(SLOTS).length);
  file = null; got.push(await loadViews(read, 2e6), Object.keys(SLOTS).length);
  eq("views: read at most every 5 s; the file gone: no views", [got, reads], [[true, false, true, 1, true, 0], 3]);
  useViews(viewsText()); useLeaseMachine([{ name: "server" }]);
  MAIN.useViews(viewsText()); MAIN.useLeaseMachine([{ name: "server" }]); // emu.js's copy
  eq("views: only Android devices are emulators, in the file's order, in their own colours", [viewsWord(), slotOrder(), slotOrder().map(slotHue)],
    ["Emulators", ["emu", "emu2", "lap", "desk", "desk2", "tablet", "handset"], [2, 8, 6, 3, 7, 1, 0]]);
}

// ---- leases ----
const leaseText = (rows, now = 1000) => `now=${now}\n` + rows.map(([slot, f]) =>
  `@lease ${slot}\nowner=abc\npurpose=${f.purpose ?? "test"}\nexpires=${f.expires}\nstarted_emu=0\nsince=${f.since}\n${f.terminal ? `terminal=${f.terminal}\n` : ""}token=x\n`).join("");
const p = parseLeases(leaseText([["lap", { expires: 2000, since: 900, terminal: "t142" }], ["emu", { expires: 999, since: 10, terminal: "t7" }],
  ["surface", { expires: 2000, since: 5, terminal: "t9" }], ["emu2", { expires: 2000, since: 5 }]]));
const coreText = (core) => `now=1000\n@lease emu\nexpires=2000\nsince=1\nterminal=t7\n${core === undefined ? "" : `terminal_core=${core}\n`}`;
eq("parse: clock and fields", [p.now, p.leases[0]], [1000, { slot: "lap", owner: "abc", purpose: "test", expires: 2000, since: 900, started: false, serial: null, target: null, terminal: "t142", core: null }]);
eq("live: unexpired, a known slot, with a terminal", liveLeases(p).map(l => l.slot), ["lap"]);
{
  const at = (on, leases, address) => { useLeaseMachine([{ name: on }]); return stillLeased({ now: 1000, leases }, 0, address); };
  const l = (o) => ({ slot: "emu", terminal: "t5", core: "default", expires: 2000, ...o });
  useViews(viewsText()); const on = (useLeaseMachine([{ name: "server" }, { name: "build" }]), leaseMachine());
  eq("still shown: by a view this app knows, and by one it doesn't", [at(on, [l()], `${on}/t5`), at(on, [l({ slot: "elsewhere" })], `${on}/t5`)], [true, true]);
  eq("not any more: no lease, another terminal's, an expired one, another core's", [[], [l({ terminal: "t6" })], [l({ expires: 900 })], [l({ core: "other" })]].map(x => at(on, x, `${on}/t5`)), [false, false, false, false]);
  eq("a terminal on a machine whose leases this app doesn't read: left alone", [at(on, [], "mars/t5"), at(on, [], "t5")], [true, true]);
  useViews(viewsText());
}
eq("live: judged on the lease machine's clock", liveLeases({ ...p, now: 500 }).map(l => l.slot), ["lap", "emu"]);
eq("core: default, or absent (a lease from before it was written), is ours; another core is ignored",
  [coreText("default"), coreText(), coreText("sandbox"), coreText("")].map(t => liveLeases(parseLeases(t)).length), [1, 1, 0, 1]);
eq("core: parsed", parseLeases(coreText("sandbox")).leases[0].core, "sandbox");
eq("address", [leaseAddress({ terminal: "t142" }), leaseAddress({ terminal: "box/t1" })], ["server/t142", "box/t1"]);
eq("empty output", parseLeases(""), { now: null, leases: [] });
eq("every slot has a name, a device without one shows its id",
  [Object.keys(SLOTS).filter(k => nameOf(k) === k), nameOf("emu"), nameOf("desk2"), nameOf("tablet"), nameOf("surface")], [[], "Local 1", "Desk 2", "Tablet", "surface"]);
eq("slotFor: the lap emulator over ssh from other machines, its adb directly on its own machine (lap-host)",
  [slotFor("lap", "desk-host").ssh, slotFor("lap", null).ssh, slotFor("lap", "lap-host").ssh, slotFor("lap", "lap-host").on,
    slotFor("emu", "lap-host") === SLOTS.emu, slotFor("nope", "x")],
  ["lap-ssh", "lap-ssh", null, null, true, undefined]);
eq("slotFor: desk's two emulators over ssh from other machines, directly from the app on desk",
  ["desk", "desk2"].map(k => [slotFor(k, "lap-host").ssh, slotFor(k, "desk-host").ssh, SLOTS[k].serial]),
  [["desk-ssh", null, "127.0.0.1:5561"], ["desk-ssh", null, "127.0.0.1:5563"]]);
eq("slotFor: the tablet straight from desk's own adb, over the lease machine from anywhere else; handset always over it",
  [["tablet", "desk-host"], ["tablet", "lap-host"], ["tablet", null], ["handset", "desk-host"]].map(([k, h]) => { const s = slotFor(k, h); return [s.ssh, s.on, s.adb, !!s.connect]; }),
  [[null, null, "adb", true], ...Array(3).fill(["build-ssh", "server", "~/sdk/adb", false])]);
{ // a device adb lost (or never had) is connected first, once; one it has is not
  const t = mkdtempSync(`${tmpdir()}/ng-connect-`), tablet = slotFor("tablet", "desk-host");
  writeFileSync(`${t}/adb`, `#!/bin/sh\necho "$*" >> ${t}/log\ncase "$*" in *get-state) [ -e ${t}/on ];; connect*) : > ${t}/on; echo connected;; *) echo out;; esac\n`); chmodSync(`${t}/adb`, 0o755);
  const go = () => spawnSync("sh", ["-c", adbLine({ ...tablet, adb: `${t}/adb` }, tablet.serial, "shell id")]).stdout.toString();
  const s = `-s ${tablet.serial}`;
  eq("adbLine: connects the device when adb does not have it, and only then; prints the command's output alone",
    [go(), go(), readFileSync(`${t}/log`, "utf8").trim().split("\n")],
    ["out\n", "out\n", [`${s} get-state`, `connect ${tablet.serial}`, `${s} shell id`, `${s} get-state`, `${s} shell id`]]);
}
// adbLine over ssh: the remote login shell may be fish (lap-ssh's is), which reads \' and \\ inside single quotes
// as escapes. A fake ssh hands the remote command to fish (when installed) and to sh; adb (a stand-in printing its
// arguments) must get the same words from both, quotes and backslashes intact.
{
  const t = mkdtempSync(`${tmpdir()}/ng-adbline-`);
  mkdirSync(`${t}/bin`);
  writeFileSync(`${t}/bin/ssh`, '#!/bin/sh\nfor a; do last=$a; done\nexec "$NG_LOGIN" -c "$last"\n'); chmodSync(`${t}/bin/ssh`, 0o755);
  writeFileSync(`${t}/adb`, '#!/bin/sh\nfor a; do printf "%s\\n" "$a"; done\n'); chmodSync(`${t}/adb`, 0o755);
  const script = "echo size=$(wm size | sed 's/.*: //'); echo 'a\\b' \\\\ \"q\"";
  const want = ["-s", "127.0.0.1:5555", "shell", script];
  const fish = spawnSync("sh", ["-c", "command -v fish"]).stdout.toString().trim();
  for (const login of ["sh", ...(fish ? [fish] : [])]) {
    const line = adbLine({ ssh: "lap-ssh", on: null, adb: `${t}/adb` }, "127.0.0.1:5555", `shell ${q(script)}`);
    const r = spawnSync("sh", ["-c", line], { env: { ...process.env, PATH: `${t}/bin:${process.env.PATH}`, NG_LOGIN: login } });
    eq(`adbLine over ssh to a ${login.split("/").pop()} login shell: adb gets the words intact`, r.stdout.toString().split("\n").slice(0, -1), want, r.stderr.toString());
  }
  if (!fish) console.log("skip  adbLine through fish: fish is not installed here");
}
// The lease machine is whichever known name the app has ("server" on one desktop, "build" on another).
{
  const got = [useLeaseMachine(undefined), leaseMachine(), useLeaseMachine([{ name: null }, { name: "mini" }])];
  const named = useLeaseMachine([{ name: null }, { name: "build", layout: "ready" }]);
  const after = [leaseMachine(), leaseAddress({ terminal: "t142" }), SLOTS.emu.on, SLOTS.emu2.on, SLOTS.lap.on];
  const back = useLeaseMachine([{ name: "server" }, { name: "build" }]);
  eq("lease machine: an unknown list keeps it, none known is none, a known name is taken (first of the list wins)",
    [got, named, after, back, leaseAddress({ terminal: "t1" }), SLOTS.emu.on],
    [[true, "server", false], true, ["build", "build/t142", "build", "build", null], true, "server/t1", "server"]);
}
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
    busy: false, machines: [], noPane: 0, throws: 0, // noPane/throws: how many splits to fail (Infinity: all)
  };
  A.window = (name) => {
    const W = { focus: { pane: "server/pF", terminal: "server/t1" } };
    W.api = {
      panes: () => A.panes, terminals: () => A.terms, focused: () => W.focus,
      busy: () => W.busy ?? A.busy, machines: () => A.machines,
      readLeases: () => A.failRead ? Promise.reject(new Error("down")) : Promise.resolve(A.leases),
      label: (address, value) => new Promise((res, rej) => {
        if (A.failLabels) A.writes.push({ fail: rej }); else A.writes.push({ address, value, res });
      }),
      run: (cmd, args) => {
        A.log.push(`${name} ${cmd} ${JSON.stringify(args)}`);
        if (cmd === "pane.split" && A.throws-- > 0) throw new Error("refused");
        if (cmd === "pane.split" && A.noPane-- > 0) return;
        if (cmd === "pane.focus" && args.terminal) W.focus = { pane: null, terminal: args.terminal };
        if (cmd === "pane.split") { // right after the split pane, as panes() lists it
          const i = A.panes.findIndex(x => x.pane === args.pane), d = { pane: `server/pd${A.n++}`, terminal: null, mod: args.mod, tab: A.panes[i].tab };
          A.panes.splice(i + 1, 0, d); W.focus = { pane: d.pane, terminal: null };
        }
        if (cmd === "pane.focus" && args.pane) W.focus = { pane: args.pane, terminal: A.panes.find(x => x.pane === args.pane)?.terminal ?? null };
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
// Ticks for a fixed time (settle waits for quiet, which never comes while a claim waits).
async function steps(A, wins, t, ms) {
  for (const end = t + ms; t < end; t += 1000) {
    for (const w of A.writes) {
      if (w.fail) { w.fail(new Error("unreachable")); continue; }
      A.terms.find(x => x.address === w.address).labels[LABEL] = w.value;
      w.res();
    }
    A.writes = [];
    await new Promise(r => setImmediate(r));
    for (const W of wins) emuTick(W.st, W.api, t);
    await new Promise(r => setImmediate(r));
  }
  return t;
}
const splits = (A) => A.log.filter(l => l.includes("pane.split"));
const lease = (rows) => leaseText(rows.map(([slot, terminal, since]) => [slot, { expires: 5000, since, terminal }]));

{ // one lease: one split beside the agent's pane, focus back where it was, the claim done
  const A = app(), W = A.window("w1");
  A.leases = lease([["lap", "t142", 900]]);
  await settle(A, [W], 1e12);
  eq("one lease: one split", splits(A).map(l => l.replace(/"at":\d+/, '"at":T')),
    ['w1 pane.split {"direction":"right","pane":"server/pA","mod":"nightglass-emu","props":{"terminal":"server/t142","tab":"server/tb1","at":T}}']);
  eq("one lease: focus restored", W.focus.pane, "server/pF");
  eq("one lease: claim done for that lease", [parseEmuClaim(A.claim("server/t142")).done, parseEmuClaim(A.claim("server/t142")).lease], [true, "900"]);
  // A second device for the same agent: the dock shows it, no second split.
  A.leases = lease([["lap", "t142", 900], ["emu", "t142", 950]]);
  await settle(A, [W], 2e12);
  eq("second device: no second split", splits(A).length, 1);
  // The leases end and the dock closes its pane; leasing again later opens a new one.
  A.leases = "now=1000\n"; A.closeDocks();
  let t = await settle(A, [W], 3e12);
  eq("leases ended: nothing split", splits(A).length, 1);
  A.leases = lease([["lap", "t142", Math.floor(t / 1000) + 100]]);
  await settle(A, [W], t);
  eq("a new lease: a new dock", splits(A).length, 2);
}

{ // releasing the earliest of an agent's two leases does not reopen a dock the person closed (any window)
  const A = app(), W = A.window("w1");
  A.leases = lease([["lap", "t142", 999999000], ["emu", "t142", 999999500]]);
  let t = await settle(A, [W], 1e12);
  A.closeDocks();
  A.leases = lease([["emu", "t142", 999999500]]); // the earlier one is released: the id changes
  const W2 = A.window("w2");                       // a window started since knows only this one
  t = await settle(A, [W, W2], t, 60000);
  eq("one of two leases released: closed dock stays closed", splits(A).length, 1);
  A.leases = lease([["emu", "t142", Math.floor(t / 1000) + 100]]);
  await settle(A, [W, W2], t);
  eq("a lease taken after the claim: a dock again", splits(A).length, 2);
  eq("claim covers", [claimCovers({ lease: "5", ms: 1e12 }, { lease: "5" }), claimCovers({ lease: "1", ms: 1e12 }, { lease: "9" }), claimCovers({ lease: "1", ms: 5 }, { lease: "9" }), claimCovers(null, { lease: "9" })], [true, true, false, false]);
}

{ // a long gap (window hidden) with the last read fine: no "" shared before the first new read returns
  const A = app(), W = A.window("w1"), seen = [];
  W.api.share = (text) => seen.push(text);
  A.leases = lease([["lap", "t142", 900]]);
  const t = await steps(A, [W], 1e12, 8000);
  W.api.readLeases = () => new Promise(() => {}); // the next read is slow
  W.st.readAt = -Infinity;
  emuTick(W.st, W.api, t + 100000);
  eq("after a gap: the live list kept until a read fails", seen, ["server/t142"]);
}

{ // two windows (two devices) race: one split
  const A = app(), W1 = A.window("w1"), W2 = A.window("w2");
  A.leases = lease([["lap", "t142", 900]]);
  await settle(A, [W1, W2], 1e12);
  eq("two windows: one split", splits(A).length, 1);
}

{ // the agent's tab already has a dock (another window made it, or a restart): nothing
  const A = app(), W = A.window("w1");
  A.panes.splice(1, 0, { pane: "server/pX", terminal: null, mod: "nightglass-emu", tab: "server/tb1" });
  A.leases = lease([["lap", "t142", 900]]);
  await settle(A, [W], 1e12, 30000);
  eq("dock there: no split, no claim", [splits(A).length, A.claim("server/t142")], [0, null]);
}

{ // two agents side by side in one tab, each with an emulator: a dock each, right after its own agent, by two windows
  const A = app(), W1 = A.window("w1"), W2 = A.window("w2");
  A.panes.splice(1, 0, { pane: "server/pC", terminal: "server/t9", tab: "server/tb1" });
  A.panes = A.panes.filter(x => x.pane !== "server/pB");
  A.leases = lease([["lap", "t142", 900], ["desk", "t9", 950]]);
  await settle(A, [W1, W2], 1e12, 30000);
  eq("two agents in a tab: a dock beside each", A.panes.filter(x => x.tab === "server/tb1").map(x => x.terminal ?? x.mod),
    ["server/t142", "nightglass-emu", "server/t9", "nightglass-emu"]);
  eq("two agents in a tab: two splits", splits(A).length, 2);
}
{ // another agent's dock in the tab (named, or the old shared one next to that agent) does not stand in for its own
  for (const name of ["Emulators · t9", "Emulators", null]) {
    const A = app(), W = A.window("w1");
    A.panes.splice(1, 0, { pane: "server/pC", terminal: "server/t9", tab: "server/tb1" }, { pane: "server/pX", terminal: null, mod: "nightglass-emu", tab: "server/tb1", name });
    A.panes = A.panes.filter(x => x.pane !== "server/pB");
    A.leases = lease([["lap", "t142", 900], ["desk", "t9", 950]]);
    await settle(A, [W], 1e12, 30000);
    eq(`another agent's dock (${name}): one split, beside this agent`, splits(A).map(l => JSON.parse(l.slice(l.indexOf("{"))).pane), ["server/pA"]);
  }
}

{ // the lease names a terminal with no pane (a sub-agent, another machine's): nothing
  const A = app(), W = A.window("w1");
  A.leases = lease([["lap", "t555", 900]]);
  await settle(A, [W], 1e12, 30000);
  eq("no pane: no split", splits(A).length, 0);
}

{ // the person closed the dock: it stays closed for that lease, by every window
  const A = app(), W = A.window("w1");
  A.leases = lease([["lap", "t142", 900]]);
  let t = await settle(A, [W], 1e12);
  A.closeDocks();
  const W2 = A.window("w2");
  t = await settle(A, [W, W2], t, 60000);
  eq("closed by the person: not reopened", splits(A).length, 1);
}

{ // a claim left by a window that died: taken over after 20 s, once
  const A = app(), W = A.window("w1");
  A.terms[0].labels[LABEL] = "dead:1:900";
  A.leases = lease([["lap", "t142", 900]]);
  const t = await settle(A, [W], 1e12, 15000);
  eq("stale claim: not before 20 s", splits(A).length, 0);
  await settle(A, [W], t, 20000);
  eq("stale claim: taken over", [splits(A).length, parseEmuClaim(A.claim("server/t142")).done], [1, true]);
}

{ // the claim for an older lease counts for nothing
  const A = app(), W = A.window("w1");
  A.terms[0].labels[LABEL] = "old:1:500:done";
  A.leases = lease([["lap", "t142", 900]]);
  await settle(A, [W], 1e12);
  eq("older lease's claim: split", splits(A).length, 1);
}

{ // label writes fail (core unreachable): no split, tried again after 30 s; a failed lease read changes nothing
  const A = app(), W = A.window("w1");
  A.failLabels = true;
  A.leases = lease([["lap", "t142", 900]]);
  const t = await settle(A, [W], 1e12, 20000);
  eq("failed write: no split", splits(A).length, 0);
  A.failLabels = false; A.failRead = true;
  await settle(A, [W], t, 40000);
  eq("failed write: tried again, lease list kept while unreadable", splits(A).length, 1);
}

{ // the other placers have a placement in flight: no split, and it happens once they are done
  const A = app(), W = A.window("w1");
  A.leases = lease([["lap", "t142", 900]]);
  A.busy = true;
  let t = await steps(A, [W], 1e12, 40000);
  eq("busy: no split", [splits(A).length, parseEmuClaim(A.claim("server/t142"))?.done], [0, false]);
  A.busy = false;
  t = await steps(A, [W], t, 8000);
  eq("busy cleared: split, once, claim done", [splits(A).length, parseEmuClaim(A.claim("server/t142")).done], [1, true]);
  eq("emuBusy: from the split until the dock shows", [emuBusy(W.st), emuBusy(null)], [false, false]);
  const B = app(), V = B.window("w1");
  B.leases = lease([["lap", "t142", 900]]);
  B.noPane = Infinity;
  await steps(B, [V], 1e12, 9000);
  eq("emuBusy: true while the pane has not shown", [splits(B).length, emuBusy(V.st)], [1, true]);
}

{ // the machine's layout is not ready (cold start, reconnect): no claim, then one once it is
  const A = app(), W = A.window("w1");
  A.leases = lease([["lap", "t142", 900]]);
  A.machines = [{ name: "server", layout: "loading" }];
  let t = await steps(A, [W], 1e12, 30000);
  eq("layout not ready: no claim, no split", [A.claim("server/t142"), splits(A).length], [null, 0]);
  A.machines = [{ name: "server", layout: "ready" }];
  await steps(A, [W], t, 12000);
  eq("layout ready: split", [splits(A).length, parseEmuClaim(A.claim("server/t142")).done], [1, true]);
}

{ // the split gives no pane: not marked done; the claim goes stale and the dock is tried again, once
  const A = app(), W = A.window("w1");
  A.leases = lease([["lap", "t142", 900]]);
  A.noPane = 1;
  let t = await steps(A, [W], 1e12, 16000);
  eq("no pane: not done", [splits(A).length, parseEmuClaim(A.claim("server/t142")).done, emuBusy(W.st)], [1, false, false]);
  await steps(A, [W], t, 20000);
  eq("no pane: tried again, then done", [splits(A).length, parseEmuClaim(A.claim("server/t142")).done], [2, true]);
  const B = app(), V = B.window("w1");
  B.leases = lease([["lap", "t142", 900]]);
  B.noPane = Infinity;
  await steps(B, [V], 1e12, 120000);
  eq("no pane ever: two tries and no more, never done", [splits(B).length, parseEmuClaim(B.claim("server/t142")).done], [2, false]);
}

{ // pane.split throws: the claim goes stale and is taken over once
  const A = app(), W = A.window("w1");
  A.leases = lease([["lap", "t142", 900]]);
  A.throws = 1;
  await steps(A, [W], 1e12, 60000);
  eq("run throws: taken over once, then done", [splits(A).length, A.panes.filter(x => x.mod).length, parseEmuClaim(A.claim("server/t142")).done], [2, 1, true]);
  const B = app(), V = B.window("w1");
  B.leases = lease([["lap", "t142", 900]]);
  B.throws = Infinity;
  await steps(B, [V], 1e12, 120000);
  eq("run always throws: two tries only", [splits(B).length, B.panes.filter(x => x.mod).length], [2, 0]);
}

{ // focus on a layout terminal block ({pane: null, terminal}): pane.focus {terminal}
  const A = app(), W = A.window("w1");
  W.focus = { pane: null, terminal: "server/t1" };
  A.leases = lease([["lap", "t142", 900]]);
  await settle(A, [W], 1e12);
  eq("focus restore: terminal block", [A.log.some(l => l.endsWith('pane.focus {"terminal":"server/t1"}')), W.focus], [true, { pane: null, terminal: "server/t1" }]);
}

{ // busy for longer than a claim stays fresh (20 s), two windows: the other window takes it over; one split
  const A = app(), W1 = A.window("w1"), W2 = A.window("w2");
  A.leases = lease([["lap", "t142", 900]]);
  W1.busy = true;
  let t = await steps(A, [W1], 1e12, 8000);
  eq("busy window holds the claim", [parseEmuClaim(A.claim("server/t142"))?.win, splits(A).length], ["w1", 0]);
  await steps(A, [W1, W2], t, 45000);
  eq("busy 25 s+: the other window takes over once, one split, done", [splits(A).length, splits(A)[0].startsWith("w2"), parseEmuClaim(A.claim("server/t142")).done], [1, true, true]);
}

{ // layout not ready on the lease's own machine (a lease for box/t1): no claim until box is ready
  const A = app(), W = A.window("w1");
  A.terms.push({ address: "box/t1", labels: {} });
  A.panes.push({ pane: "box/pX", terminal: "box/t1", tab: "box/tb9" });
  A.leases = lease([["lap", "box/t1", 900]]);
  A.machines = [{ name: "box", layout: "loading" }, { name: "server", layout: "ready" }];
  let t = await steps(A, [W], 1e12, 30000);
  eq("box not ready (server ready): no claim", [A.claim("box/t1"), splits(A).length], [null, 0]);
  A.machines = [{ name: "box", layout: "ready" }, { name: "server", layout: "loading" }];
  await steps(A, [W], t, 12000);
  eq("box ready (server not): split beside box/t1", [splits(A).length, parseEmuClaim(A.claim("box/t1")).done], [1, true]);
}

{ // the lease machine can't be read for 30 s: the shared list of live emulators is emptied
  const A = app(), W = A.window("w1"), seen = [];
  W.api.share = (text) => seen.push(text);
  A.leases = lease([["lap", "t142", 900]]);
  let t = await steps(A, [W], 1e12, 10000);
  A.failRead = true;
  await steps(A, [W], t, 40000);
  eq("read failing 30 s: live list emptied", seen, ["server/t142", ""]);
}

{ // the sidebar's list of agents with a live emulator: shared once per change
  const A = app(), W = A.window("w1"), seen = [];
  W.api.share = (text) => seen.push(text);
  A.leases = lease([["lap", "t142", 900], ["emu", "t9", 950]]);
  const t = await settle(A, [W], 1e12);
  A.leases = "now=1000\n";
  await settle(A, [W], t);
  eq("live list: shared on change only", seen, ["server/t142,server/t9", ""]);
  eq("live list: a row's address in it", [emuLive("server/t142,server/t9", "server/t9"), emuLive("server/t142", "server/t1"), emuLive(null, "x")], [true, false, false]);
}
{ // the board's device list: [{ slot, address }] by slot, shared once per change, emptied with the leases
  const A = app(), W = A.window("w1"), seen = [];
  W.api.shareDevs = (devs) => seen.push(devs);
  A.leases = lease([["lap", "t142", 900], ["emu", "t9", 950]]);
  let t = await settle(A, [W], 1e12);
  t = await settle(A, [W], t);
  A.leases = "now=1000\n";
  await settle(A, [W], t);
  eq("devices: shared on change only, by slot, then emptied", seen,
    [[{ slot: "emu", address: "server/t9" }, { slot: "lap", address: "server/t142" }], []]);
}

// ---- the sizer (fit.js): which moves of the shared split a dock makes ----
// A fake split of `w` px that every copy sees; `resize` applies a step exactly (or not, for a clamp).
function sizerRig(copies, w0, clamp = false) {
  const R = { w: w0, asks: 0, now: 0, copies };
  R.round = () => {
    R.now += 1000;
    for (const c of copies) {
      if (c.seen !== R.w) { sizerSize(c.sz, R.w, c.seen, R.now, true); c.seen = R.w; }
      sizerSettle(c.sz, R.w, R.now);
      const step = sizerStep(c.sz, { w: R.w, want: c.want, hidden: false, sig: c.sig ?? "a", shown: true, now: R.now });
      if (step) { R.asks++; if (!clamp) R.w += step.direction === "left" ? step.px : -step.px; }
    }
  };
  return R;
}
const copy = (want, total) => ({ want, sz: Object.assign(newSizer(), { total, base: null }), seen: null });
{ // two copies with different wants (a laptop and a desktop): they settle, no back and forth
  const R = sizerRig([copy(700, 2000), copy(500, 1500)], 1000);
  for (let i = 0; i < 4; i++) R.round();
  const asks = R.asks;
  for (let i = 0; i < 30; i++) R.round();
  eq("two copies: no moves after they settled", [R.asks - asks, R.asks <= 3], [0, true]);
  const R2 = sizerRig([copy(700, 2000), copy(500, 1500)], 1000);
  for (let i = 0; i < 60; i++) R2.round();
  eq("two copies: total moves stay few", R2.asks <= 4, true);
}
{ // a widening the app clamps (no size comes back): asked does not stay stuck, and the tries end
  const R = sizerRig([copy(900, 3000)], 500, true);
  R.round();
  eq("clamped: asked while waiting", R.copies[0].sz.asked !== 0, true);
  for (let i = 0; i < 20; i++) R.round();
  eq("clamped: the tries end at 3 asks", R.asks, 3);
  const C = sizerRig([copy(900, 3000)], 500, true);
  C.round(); const a1 = C.asks; C.round(); const a2 = C.asks; C.round();
  eq("clamped: waits for the answer, then asks again (not stuck)", [a1, a2, C.asks], [1, 1, 2]);
  // a narrowing (the agent's border) with no size back: the agent's pane is not beside the dock, so its border is
  // another one; one ask per reason of the dock's own, not three
  const N = sizerRig([copy(500, 2000)], 900, true);
  for (let i = 0; i < 20; i++) N.round();
  eq("narrowing with no size back: one ask, then none until a new reason", N.asks, 1);
  N.copies[0].sig = "b";
  for (let i = 0; i < 20; i++) N.round();
  eq("narrowing with no size back: a new reason asks once more", N.asks, 2);
}
{ // no agent pane: no narrowing step, and nothing recorded as asked (a drag meanwhile is not taken as our result)
  const c = copy(500, 2000);
  eq("no agent pane: no step", sizerStep(c.sz, { w: 900, want: 500, hidden: false, sig: "a", shown: true, now: 1, narrow: false }), null);
  eq("no agent pane: nothing asked, no try used", [c.sz.asked, c.sz.tries], [0, 0]);
  eq("no agent pane: widening still asked", sizerStep(copy(900, 3000).sz, { w: 500, want: 900, hidden: false, sig: "a", shown: true, now: 1, narrow: false })?.direction, "left");
}
eq("dockResize: wider moves the dock's left border, narrower the agent's right one, none without a step or agent",
  [dockResize({ direction: "left", px: 9 }, "d", "a"), dockResize({ direction: "right", px: 9 }, "d", "a"), dockResize(null, "d", "a"), dockResize({ direction: "right", px: 9 }, "d", null)],
  [{ pane: "d", direction: "left", px: 9 }, { pane: "a", direction: "right", px: 9 }, null, null]);
{ // an outside window resize keeping the ratio: total rescaled, no refit; a dock over its cap: one refit
  const c = copy(700, 2000);
  const R = sizerRig([c], 800);
  for (let i = 0; i < 4; i++) R.round();   // opens: 800 fits within 40% of 2000 and want 700: one step to 700
  const asks = R.asks, wBefore = R.w;
  R.w = Math.round(wBefore * 1.25);          // the window grows
  for (let i = 0; i < 4; i++) R.round();
  eq("outside resize: total scaled with the dock, no ask", [c.sz.total, R.asks - asks], [Math.round(2000 * 1.25), 0]);
  // the person drags the border so the dock is over 40%: it is accepted too (the total follows), nothing asked
  R.w = 1200;
  for (let i = 0; i < 4; i++) R.round();
  eq("outside drag: accepted, no ask", R.asks - asks, 0);
  // a dock over its cap by its own measure (a fresh split halves the pair): one step down to the cap
  const d = copy(700, 2 * 900 + 8), S = sizerRig([d], 900);
  S.round();
  eq("over the cap: one refit down to min(want, 40%)", [S.asks, S.w], [1, 700]);
}
{ // a second column right of the dock (agent | dock | column): the dock sizes itself by the border it shares with the
  // agent and never moves the column. Herdr's pane.resize moves the border on the named side, else the other one
  // (probed on lap-ssh 2026-12-15); the dock's old "right" step widened it into the column, three tries over.
  const row = { ids: ["agent", "dock", "col2"], w: [1120, 1120, 2250] };
  const resize = ({ pane, direction, px }) => {
    const i = row.ids.indexOf(pane), last = row.ids.length - 1;
    const b = direction === "right" ? (i < last ? i : i - 1) : (i > 0 ? i - 1 : 0); // border between b and b+1
    const d = direction === "right" ? px : -px;
    row.w[b] += d; row.w[b + 1] -= d;
  };
  const sim = (want, hidden = false) => {
    const c = copy(want, 2 * row.w[1] + 8);
    let now = 0;
    for (let i = 0; i < 12; i++) {
      now += 1000;
      if (c.seen !== row.w[1]) { sizerSize(c.sz, row.w[1], c.seen, now, true); c.seen = row.w[1]; }
      sizerSettle(c.sz, row.w[1], now);
      const call = dockResize(sizerStep(c.sz, { w: row.w[1], want, hidden, sig: String(hidden), shown: true, now }), "dock", "agent");
      if (call) resize(call);
    }
  };
  sim(416);
  eq("second column: the dock narrows to what its phone wants, the column keeps its width", [Math.abs(row.w[1] - 416) <= 2, row.w[2]], [true, 2250]);
  sim(416, true);
  eq("second column: folding to the rail moves only the agent's border", [Math.abs(row.w[1] - RAIL) <= 2, row.w[2]], [true, 2250]);
  // the person moved a pane X between the agent and the dock: the agent's border is X's, so the dock's width does not
  // change; X moves by one step for each reason the dock has, not three
  const row4 = { ids: ["agent", "X", "dock", "col2"], w: [800, 800, 1120, 1780] };
  const resize4 = ({ pane, direction, px }) => {
    const i = row4.ids.indexOf(pane), last = row4.ids.length - 1;
    const b = direction === "right" ? (i < last ? i : i - 1) : (i > 0 ? i - 1 : 0);
    const d = direction === "right" ? px : -px;
    row4.w[b] += d; row4.w[b + 1] -= d;
  };
  { const c = copy(416, 2 * 1120 + 8); let now = 0, first = null;
    for (let i = 0; i < 12; i++) {
      now += 1000;
      if (c.seen !== row4.w[2]) { sizerSize(c.sz, row4.w[2], c.seen, now, true); c.seen = row4.w[2]; }
      sizerSettle(c.sz, row4.w[2], now);
      const call = dockResize(sizerStep(c.sz, { w: row4.w[2], want: 416, hidden: false, sig: "a", shown: true, now }), "dock", "agent");
      if (call) { resize4(call); first ??= call.px; }
    }
    eq("agent not beside the dock: X moves one step at most, the column not at all", [800 - row4.w[1] <= first, row4.w[3]], [true, 1780]); }
  const before = row.w[2];
  eq("second column: no agent pane, no narrowing step", [dockResize({ direction: "right", px: 50 }, "dock", null), row.w[2]], [null, before]);
}
{ // a lone phone-layout copy never sizes: callers skip it; and a copy not showing its tab does not either
  const c = copy(500, 2000);
  eq("tab not shown: no step", sizerStep(c.sz, { w: 900, want: 500, hidden: false, sig: "a", shown: false, now: 1 }), null);
  eq("cap", CAP, 0.4);
}

// ---- annexb.py: scrcpy's video socket (here on stdin) to Annex-B, one delimiter right after each frame packet ----
const AUDB = Buffer.from([0, 0, 0, 1, 9, 0xf0]);
const u32 = (n) => { const b = Buffer.alloc(4); b.writeUInt32BE(n); return b; };
// A 12-byte header: flags in the top bits of the u64 (session 63, config 62, key 61), then the payload size.
const hdr = (flags, pts, size) => { const b = Buffer.alloc(12); b.writeBigUInt64BE((BigInt(flags) << 61n) | BigInt(pts)); b.writeUInt32BE(size, 8); return b; };
const SESSION = 4, CONFIG = 2, KEY = 1;
const nal = (type, n, fill) => Buffer.concat([Buffer.from([0, 0, 0, 1, type]), Buffer.alloc(n, fill)]);
// Writes `chunks` to annexb.py's stdin; a number is a pause (ms) between writes. Resolves with stdout and the exit code.
// `open`: stdin stays open after the chunks (a stalled server); `env`: the time limits. Killed after 5 s (code null).
function runAnnexb(chunks, { open = false, env = {} } = {}) {
  return new Promise((res) => {
    const t0 = Date.now();
    const ch = spawn("python3", ["-u", `${here}mods/nightglass-emu/annexb.py`, "-"], { stdio: ["pipe", "pipe", "ignore"], env: { ...process.env, ...env } });
    const out = [];
    const guard = setTimeout(() => ch.kill("SIGKILL"), 5000);
    ch.stdin.on("error", () => {});
    ch.stdout.on("data", (b) => out.push(b));
    ch.on("close", (code) => { clearTimeout(guard); res({ out: Buffer.concat(out), code, ms: Date.now() - t0 }); });
    (async () => {
      for (const c of chunks) {
        if (typeof c === "number") await new Promise(r => setTimeout(r, c));
        else ch.stdin.write(c);
      }
      if (!open) ch.stdin.end();
    })();
  });
}
// The process tests mostly wait, and each has its own processes and folder: they run side by side.
const jobs = [];
const job = (f) => { jobs.push(f()); };
if (spawnSync("python3", ["--version"]).error) console.log("skip annexb.py (no python3)");
else job(async () => {
  const head = Buffer.concat([Buffer.from([0]), Buffer.alloc(64, 0x41), u32(0x68323634)]);
  const sps = nal(0x67, 10, 1), idr = nal(0x65, 3000, 2), p1 = nal(0x41, 900, 3), p2 = nal(0x41, 40, 4);
  const pk = (flags, pts, data) => Buffer.concat([hdr(flags, pts, data.length), data]);
  const p1pk = pk(0, 2000, p1);
  // p1's packet arrives in two parts with a 200 ms pause inside its payload (the pause that broke the old flush).
  const cut = 12 + 300;
  const { out, code } = await runAnnexb([head, hdr(SESSION, 0, 0).subarray(0, 4), u32(540), u32(1200), pk(CONFIG, 0, sps),
    pk(KEY, 1000, idr), p1pk.subarray(0, cut), 200, p1pk.subarray(cut), 50, pk(0, 3000, p2)]);
  const want = Buffer.concat([sps, idr, AUDB, p1, AUDB, p2, AUDB]);
  eq("annexb.py: payloads intact, one delimiter after each frame (none after config, none for a session), a packet split by a 200 ms pause whole",
    [code, out.equals(want), out.length, want.length], [0, true, want.length, want.length]);
  const count = (b) => { let n = 0, i = -1; while ((i = b.indexOf(AUDB, i + 1)) >= 0) n++; return n; };
  eq("annexb.py: delimiters = frame packets", count(out), 3);
  // No delimiter before the frame has ended: with the second part of p1 still to come, only idr's delimiter is out.
  const early = await new Promise((res) => {
    const ch = spawn("python3", ["-u", `${here}mods/nightglass-emu/annexb.py`, "-"], { stdio: ["pipe", "pipe", "ignore"] });
    const got = [];
    ch.stdout.on("data", (b) => got.push(b));
    ch.stdin.write(Buffer.concat([head, pk(CONFIG, 0, sps), pk(KEY, 1000, idr), p1pk.subarray(0, cut)]));
    setTimeout(() => { const b = Buffer.concat(got); ch.kill(); res(count(b)); }, 300);
  });
  eq("annexb.py: mid-packet pause: no delimiter until the packet has ended", early, 1);
  eq("annexb.py: another codec: exit 2, nothing out", await runAnnexb([Buffer.concat([Buffer.from([0]), Buffer.alloc(64), u32(0x68323635)])]).then(r => [r.code, r.out.length]), [2, 0]);
  eq("annexb.py: ends before the codec id (server failed): exit 3", (await runAnnexb([Buffer.from([0])])).code, 3);
  // EOF before the first whole frame is a failure (stream.sh counts it), and nothing of a cut frame goes out.
  const cfgOnly = await runAnnexb([head, pk(CONFIG, 0, sps)]);
  const idrpk = pk(KEY, 1000, idr), trunc = await runAnnexb([head, pk(CONFIG, 0, sps), idrpk.subarray(0, 500)]);
  eq("annexb.py: EOF before the first complete frame: config only, truncated first frame: exit 3, no frame bytes out",
    [cfgOnly.code, trunc.code, trunc.out.equals(sps)], [3, 3, true]);
  // The handshake has a deadline (NG_HANDSHAKE_S): a server that stalls is a failure, not "Connecting" for ever.
  const hs = { open: true, env: { NG_HANDSHAKE_S: "0.5" } };
  const stall0 = await runAnnexb([], hs), stall1 = await runAnnexb([Buffer.from([0]), Buffer.alloc(64)], hs);
  eq("annexb.py: stalled handshake, before the dummy byte and before the codec id: exit 3 within the deadline",
    [stall0.code, stall0.ms < 3000, stall1.code, stall1.ms < 3000], [3, true, 3, true]);
  // A session lasts NG_SESSION_S at most (180 s by default), then ends cleanly between packets, even on a still screen.
  const sess = await runAnnexb([head, pk(CONFIG, 0, sps), idrpk, p1pk.subarray(0, cut)], { open: true, env: { NG_SESSION_S: "0.8" } });
  eq("annexb.py: session time up on a still screen (a frame cut mid-way): exit 0, the cut frame not written",
    [sess.code, sess.ms < 3000, sess.out.equals(Buffer.concat([sps, idr, AUDB]))], [0, true, true]);
  // stdout open but not read (a stalled ssh channel): a 4 MB frame blocks the write; the deadline still ends it.
  const blocked = await new Promise((res) => {
    const t0 = Date.now();
    const ch = spawn("python3", ["-u", `${here}mods/nightglass-emu/annexb.py`, "-"], { stdio: ["pipe", "pipe", "ignore"], env: { ...process.env, NG_SESSION_S: "1" } });
    ch.stdout.pause();
    ch.stdin.on("error", () => {});
    const guard = setTimeout(() => ch.kill("SIGKILL"), 6000);
    ch.on("exit", (code) => { clearTimeout(guard); res({ code, ms: Date.now() - t0 }); });
    ch.stdin.write(Buffer.concat([head, pk(CONFIG, 0, sps), pk(KEY, 1000, nal(0x65, 4 << 20, 7))]));
  });
  eq("annexb.py: stdout not drained: the session deadline ends it anyway (not killed by the 6 s guard)",
    [blocked.code !== null, blocked.ms < 3000], [true, true]);
});

// ---- the frame stack (fit.js pushFrame): the last 6 paths, oldest first, the newest drawn on top ----
{
  const s = [];
  pushFrame(s, "a"); pushFrame(s, "b"); pushFrame(s, "b"); pushFrame(s, "c");
  eq("frames: a repeat is not pushed twice", [...s], ["a", "b", "c"]);
  for (const p of ["d", "e", "f", "g"]) pushFrame(s, p);
  eq("frames: at most 6, the oldest goes, the newest last (on top)", [STACK, [...s]], [6, ["b", "c", "d", "e", "f", "g"]]);
  eq("frames: in place", pushFrame(s, "e") === s, true);
}

// ---- the stream's life (fit.js streamDue) ----
{
  const e = { streaming: false, stopping: null, booted: true, startedAt: 0, progressAt: 0, err: "no ffmpeg", errAt: 1000 };
  eq("start path (pollInfo, rotation): not within 60 s of an error, even when shown", [startDue(e, 30000, false), startDue(e, 61001, false), startDue(e, 61001, true)], [false, true, false]);
}
{
  const d = (o) => ({ streaming: true, stopping: null, booted: true, startedAt: 1000, progressAt: 0, err: null, errAt: 0, ...o });
  eq("stream: a frame exists but nothing moved for 10 s: stop", [streamDue(d({ progressAt: 5000 }), 15001), streamDue(d({ progressAt: 5000 }), 14999)], ["stop", null]);
  eq("stream: progress (a frame or the heartbeat) keeps it, a still screen included", streamDue(d({ progressAt: 99000 }), 100000), null);
  eq("stream: just started, no progress yet: not before 10 s", [streamDue(d(), 10999), streamDue(d(), 11001)], [null, "stop"]);
  eq("stream: not streaming and booted: start; not booted or stopping: wait",
    [streamDue(d({ streaming: false }), 5), streamDue(d({ streaming: false, booted: false }), 5), streamDue(d({ streaming: false, stopping: {} }), 5)], ["start", null, null]);
  const on = (o, now) => streamsOn({ off: false, shown: false, leftAt: 0, ...o }, now);
  eq("stream: runs while the dock shows, and for WARM_MS after its tab left the screen", [on({ shown: true }, 5), on({ leftAt: 1000 }, 1000 + WARM_MS - 1), on({ leftAt: 1000 }, 1000 + WARM_MS)], [true, true, false]);
  eq("stream: none for a dock never shown, nor with the window hidden, on the phone layout or folded", [on({}, 5), on({ off: true, shown: true }, 5), on({ off: true, leftAt: 1000 }, 1001)], [false, false, false]);
  eq("stream: no restart within 60 s of an error", [streamDue(d({ streaming: false, err: "x", errAt: 1000 }), 60999), streamDue(d({ streaming: false, err: "x", errAt: 1000 }), 61001)], [null, "start"]);
}

// ---- stream.sh in a sandbox: a PATH of symlinks plus a fake ffmpeg and adb, run in its own process group ----
const setsidBin = spawnSync("sh", ["-c", "command -v setsid"]).stdout.toString().trim();
function sandbox(ffmpeg) {
  const root = mkdtempSync(`${tmpdir()}/emu-sb-`), bin = `${root}/bin`;
  mkdirSync(bin);
  for (const t of ["mkdir", "dirname", "rm", "date", "stat", "sleep", "cat", "mv", "ls"]) {
    const w = spawnSync("sh", ["-c", `command -v ${t}`]).stdout.toString().trim();
    if (w) symlinkSync(w, `${bin}/${t}`);
  }
  if (ffmpeg != null) { writeFileSync(`${bin}/ffmpeg`, `#!/bin/sh\n${ffmpeg}\n`); chmodSync(`${bin}/ffmpeg`, 0o755); }
  writeFileSync(`${bin}/adb`, `#!/bin/sh\necho "$*" >> ${root}/adb.log\nexec sleep 60\n`); chmodSync(`${bin}/adb`, 0o755);
  mkdirSync(`${root}/frames`);
  return { root, bin, frames: `${root}/frames`, dir: `${root}/frames/s-1` };
}
const runStream = (sb, ms, env = { NG_SOURCE: "screenrecord" }, more = []) => new Promise((res) => {
  const ch = spawn(setsidBin, ["-w", "/bin/sh", `${here}mods/nightglass-emu/stream.sh`, sb.dir, "emulator-1", "-", `${sb.bin}/adb`, "10x10", ...more],
    { env: { PATH: sb.bin, ...env }, stdio: "ignore" });
  const timer = setTimeout(() => { try { process.kill(ch.pid, "SIGTERM"); } catch { /* gone */ } }, ms);
  ch.on("close", (code) => { clearTimeout(timer); res(code); });
});
const old = (p, sAgo) => { const t = Date.now() / 1000 - sAgo; utimesSync(p, t, t); };
job(async () => { // no ffmpeg: exits 3 with the reason, and the old folders of ended streams are cleaned first
  const sb = sandbox(null);
  mkdirSync(`${sb.frames}/stale`); writeFileSync(`${sb.frames}/stale/alive`, "1"); old(`${sb.frames}/stale/alive`, 300);
  mkdirSync(`${sb.frames}/fresh`); writeFileSync(`${sb.frames}/fresh/alive`, "1");
  const code = await runStream(sb, 10000);
  eq("stream.sh: no ffmpeg: exit 3, the reason in `error`", [code, existsSync(`${sb.dir}/error`) && rf(`${sb.dir}/error`, "utf8").trim()], [3, "ffmpeg is not installed on this machine"]);
  eq("stream.sh: old folders cleaned (before the check), fresh ones kept", [existsSync(`${sb.frames}/stale`), existsSync(`${sb.frames}/fresh`)], [false, true]);
});
job(async () => { // ffmpeg exits with an error after writing a frame: the loop stops, `error` says so, frames, latest and pid go, the folder stays
  const sb = sandbox("echo x > f-1.jpg; exit 1");
  const code = await runStream(sb, 15000);
  const left = existsSync(sb.dir) ? readdirSync(sb.dir).filter(f => /^(f-|latest|pid)/.test(f)) : null;
  eq("stream.sh: ffmpeg exits 1: stream ends by itself, error kept, folder kept, frames/latest/pid gone",
    [code, existsSync(`${sb.dir}/error`) && rf(`${sb.dir}/error`, "utf8").includes("ffmpeg stopped"), left], [0, true, []]);
});
job(async () => { // `alive` not touched for 15 s: it exits and removes its folder; the heartbeat file is written meanwhile
  const sb = sandbox("exec sleep 60");
  const run = runStream(sb, 20000);
  await new Promise(r => setTimeout(r, 2500));
  eq("stream.sh: heartbeat written while running", existsSync(`${sb.dir}/hb`), true);
  old(`${sb.dir}/alive`, 60);
  const code = await run;
  eq("stream.sh: alive 15 s old: exits by itself, folder removed", [code, existsSync(sb.dir)], [0, false]);
});
job(async () => { // scrcpy by default; without scrcpy (or python3) where adb runs, scrcpy.sh exits 42 and screenrecord takes over
  const sb = sandbox("exec sleep 60");
  for (const t of ["sh", "base64", "sed"]) {
    const w = spawnSync("sh", ["-c", `command -v ${t}`]).stdout.toString().trim();
    if (w && !existsSync(`${sb.bin}/${t}`)) symlinkSync(w, `${sb.bin}/${t}`);
  }
  const run = runStream(sb, 3000, {});
  await run;
  const log = existsSync(`${sb.root}/adb.log`) ? rf(`${sb.root}/adb.log`, "utf8") : "";
  eq("stream.sh: no scrcpy where adb runs: screenrecord, as it comes", [log.includes("exec-out screenrecord"), log.includes("app_process")], [true, false]);
});
// ---- the scrcpy path in a sandbox: fake scrcpy (a version), jar, python3 (stands in for annexb.py) and adb ----
// The fake adb logs each call; `forward tcp:0` prints its own pid as the port; the server's shell prints its pid and
// waits. hang=true: the cleanup calls (shell kill, shell rm, forward --remove) hang.
function scrcpySandbox({ ver = "5.0.1", python = "exec sleep 60", hang = false } = {}) {
  const sb = sandbox("exec sleep 60");
  for (const t of ["sh", "base64", "sed", "od", "tr", "timeout", "grep", "tail"]) {
    const w = spawnSync("sh", ["-c", `command -v ${t}`]).stdout.toString().trim();
    if (w && !existsSync(`${sb.bin}/${t}`)) symlinkSync(w, `${sb.bin}/${t}`);
  }
  const exe = (name, body) => { writeFileSync(`${sb.bin}/${name}`, `#!/bin/sh\n${body}\n`); chmodSync(`${sb.bin}/${name}`, 0o755); };
  exe("scrcpy", `echo "scrcpy ${ver} <https://example.invalid>"`);
  if (python != null) exe("python3", python);
  exe("adb", `echo "$*" >> ${sb.root}/adb.log
case "$*" in
  *app_process*) echo $$; exec sleep 60 ;;
  *"forward tcp:0"*) echo $$ ;;
  *"forward --remove"*|*"rm -f"*|*"shell kill"*) ${hang ? "exec sleep 60" : "true"} ;;
esac`);
  writeFileSync(`${sb.root}/scrcpy-server`, "jar");
  sb.env = { SCRCPY_SERVER_PATH: `${sb.root}/scrcpy-server`, HOME: sb.root };
  sb.log = () => existsSync(`${sb.root}/adb.log`) ? rf(`${sb.root}/adb.log`, "utf8") : "";
  return sb;
}
// scrcpy before 4.0 speaks another protocol (no session header): screenrecord, before anything is pushed or read.
// 5.0.1: the scrcpy path starts (the jar is pushed). python3 is a stub here, so the host needs none.
for (const [ver, want] of [["3.3.4", [true, false]], ["5.0.1", [false, true]]]) job(async () => {
  const sb = scrcpySandbox({ ver });
  await runStream(sb, 3000, sb.env);
  eq(ver === "3.3.4" ? "legacy scrcpy version selects screenrecord" : "scrcpy 5.0.1 selects the scrcpy path",
    [sb.log().includes("exec-out screenrecord"), sb.log().includes(" push ")], want);
});
for (const [more, want] of [[["30"], "max_fps=30 "], [[], "max_fps=0 "]]) job(async () => { // the caller's frame limit reaches the device
  const sb = scrcpySandbox();
  await runStream(sb, 3000, sb.env, more);
  eq(`stream.sh: ${more.length ? "the most frames a second goes to scrcpy" : "no limit asked: none set"}`, sb.log().includes(want), true);
});
job(async () => { // no python3 on the lease machine (scrcpy there): screenrecord, no jar pushed
  const sb = scrcpySandbox({ python: null });
  await runStream(sb, 3000, sb.env);
  eq("stream.sh: no python3 where adb runs: screenrecord, no jar pushed", [sb.log().includes("exec-out screenrecord"), sb.log().includes(" push ")], [true, false]);
});
job(async () => { // a server that never sends a first frame: annexb.py exits 3 every time. Counted by the exit code, not the time
  // (NG_QUICK_S=0: no attempt counts as quick), so the third writes `error` and the stream stops by itself.
  const sb = scrcpySandbox({ python: "sleep 0.3; exit 3" });
  const t0 = Date.now();
  const code = await runStream(sb, 15000, { ...sb.env, NG_QUICK_S: "0" });
  const err = existsSync(`${sb.dir}/error`) ? rf(`${sb.dir}/error`, "utf8").trim() : null;
  eq("stream.sh: scrcpy fails before its first frame 3 times (slow or quick): `error` written, stream ends by itself",
    [code, Date.now() - t0 < 14000, err?.startsWith("Screen recording failed")], [0, true, true]);
});
job(async () => { // quick scrcpy failures (default NG_QUICK_S) never pause the heartbeat (no rec.fail), so a mix of quick and slow
  // failures can't let the dock restart the stream before the third has written `error`.
  const sb = scrcpySandbox({ python: "sleep 0.1; exit 3" });
  const code = await runStream(sb, 15000, sb.env);
  const err = existsSync(`${sb.dir}/error`) ? rf(`${sb.dir}/error`, "utf8").trim() : null;
  eq("stream.sh: quick scrcpy failures: no rec.fail (the heartbeat keeps going), `error` after the third",
    [code, existsSync(`${sb.dir}/rec.fail`), err?.startsWith("Screen recording failed")], [0, false, true]);
});
// scrcpy.sh run directly, as stream.sh's ssh runs it on the lease machine.
const scrcpySh = rf(`${here}mods/nightglass-emu/scrcpy.sh`, "utf8");
const startAttempt = (sb) => spawn(`${sb.bin}/sh`, ["-c", scrcpySh, "ng", "s-1", `${sb.bin}/adb`, "emulator-1", "1200", "x"],
  { env: { PATH: sb.bin, ...sb.env }, stdio: "ignore" });
const exited = (ch) => new Promise((res) => { if (ch.exitCode != null || ch.signalCode != null) res(); else ch.on("exit", () => res()); });
const sleepMs = (ms) => new Promise(r => setTimeout(r, ms));
job(async () => { // two overlapping attempts for one dock (the first one's ssh dropped): ending the older touches only its own state
  const sb = scrcpySandbox();
  const a1 = startAttempt(sb);
  await sleepMs(800);
  const a2 = startAttempt(sb);
  await sleepMs(800);
  const files = () => readdirSync(sb.root).filter(f => f.startsWith(".ng-emu-")).sort();
  const both = files();
  a1.kill("SIGTERM");
  await exited(a1);
  const log = sb.log(), removals = log.split("\n").filter(l => /forward --remove|rm -f|shell kill/.test(l));
  eq("scrcpy.sh: two attempts have their own pid file, output file and device jar",
    [both, log.includes(`ng-scrcpy-s-1-${a1.pid}.jar`), log.includes(`ng-scrcpy-s-1-${a2.pid}.jar`)],
    [[`.ng-emu-s-1-${a1.pid}.out`, `.ng-emu-s-1-${a1.pid}.pid`, `.ng-emu-s-1-${a2.pid}.out`, `.ng-emu-s-1-${a2.pid}.pid`].sort(), true, true]);
  eq("scrcpy.sh: the older attempt's cleanup leaves the newer's files, jar and forward alone",
    [files(), a2.exitCode, removals.length, removals.every(l => !l.includes(`-${a2.pid}.jar`)), removals.filter(l => l.includes("forward --remove")).length],
    [[`.ng-emu-s-1-${a2.pid}.out`, `.ng-emu-s-1-${a2.pid}.pid`], null, 3, true, 1]);
  a2.kill("SIGTERM");
  await exited(a2);
});
job(async () => { // adb hangs in cleanup: the bounded calls (3 s, side by side) still let the attempt end within a few seconds
  const sb = scrcpySandbox({ hang: true });
  const a1 = startAttempt(sb);
  await sleepMs(800);
  const t0 = Date.now();
  a1.kill("SIGTERM");
  await exited(a1);
  const log = sb.log();
  eq("scrcpy.sh: adb hung in cleanup: ends within 5 s, every release still tried",
    [Date.now() - t0 < 5000, ["forward --remove", "rm -f", "shell kill"].map(k => log.includes(k))], [true, [true, true, true]]);
});
await Promise.all(jobs);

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
eq("self-close: two empty reads and more than 10 s", [closeDue(2, 0, 10001), closeDue(5, 0, 60000)], [true, true]);
// The props name the core as the window that split the dock does (desk: "build"); lap-ssh calls the same
// core "server". Each window must still find the dock's pane, so the dock can name itself and close when the leases
// end (2026-12-15: a dock split from desk stayed open on lap-ssh as "nightglass-emu, waiting for a device").
{
  const props = { tab: "build/tbadb8", terminal: "build/t18m" };
  const lap = [{ pane: "server/adopt:p:t18m", tab: "server/tbadb8", terminal: "server/t18m" },
    { pane: "server/p884", tab: "server/tbadb8", mod: "nightglass-emu" },
    { pane: "server/pbed", tab: "server/tbcede", mod: "nightglass-emu" }];
  const own = ownPane(lap, props.tab, props.terminal);
  eq("own pane: found in a window that names the core differently, with that window's addresses",
    own && [own.pane.pane, own.tab, own.terminal], ["server/p884", "server/tbadb8", "server/t18m"]);
  eq("own pane: the opening window's own names still match",
    ownPane([{ pane: "build/p884", tab: "build/tbadb8", mod: "nightglass-emu" }], props.tab, props.terminal)?.terminal, "build/t18m");
  eq("own pane: a local tab (no machine part) gives a bare terminal",
    ownPane([{ pane: "p1", tab: "tbadb8", mod: "nightglass-emu" }], props.tab, props.terminal)?.terminal, "t18m");
  eq("own pane: another tab's dock, a terminal pane, no tab: none",
    [ownPane(lap, "build/tbzzz", "x"), ownPane(lap.slice(0, 1), props.tab, "x"), ownPane(lap, null, null)],
    [null, null, null]);
}
{ // whose dock: by its name, else by its place right after the agent's pane
  const T = "server/tb", t = (id) => ({ pane: `server/p-${id}`, tab: T, terminal: `server/${id}` });
  const d = (id, name = null, o = {}) => ({ pane: `server/${id}`, tab: T, terminal: null, mod: "nightglass-emu", name, ...o });
  const at = (ps, id) => dockOf(ps, T, `server/${id}`)?.pane ?? null;
  const own = (ps, id) => ownPane(ps, "desk/tb", `desk/${id}`)?.pane.pane ?? null;
  eq("dock name and tag: the bare id, whatever the machine is called; others have none",
    [dockName("server/t142"), dockTag({ name: dockName("build/t142") }), dockTag({ name: "Emulators" }), dockTag({ name: null }), dockTag(null)], ["Emulators · t142", "t142", null, null, null]);
  const unnamed = [t("a"), d("d1"), t("b"), d("d2")];
  eq("dock of: not named yet: the one after the agent", [at(unnamed, "a"), at(unnamed, "b"), at([t("a"), t("b"), d("d1")], "a")], ["server/d1", "server/d2", null]);
  const moved = [d("d2", "Emulators · b"), t("a"), t("b"), d("d1", "Emulators · a")];
  eq("dock of: the name wins over the place", [at(moved, "a"), at(moved, "b")], ["server/d1", "server/d2"]);
  eq("own pane: two docks in the tab: each copy its own, not the first", [own(unnamed, "a"), own(unnamed, "b"), own(moved, "a")], ["server/d1", "server/d2", "server/d1"]);
  eq("own pane: moved before it was named: the one no agent has", own([d("d1"), t("a"), t("b"), d("d2", "Emulators · b")], "a"), "server/d1");
  eq("own pane: another agent's named dock only, or two it could be: none (it closes that pane)",
    [own([t("b"), d("d2", "Emulators · b")], "a"), own([d("d1"), d("d2"), t("a")], "a")], [null, null]);
  const J = [t("a"), d("d1"), t("b")], jt = (ps, id) => joinedTo(ps, ps.find(p => p.mod), id)?.pane ?? null;
  eq("joined: right after its agent (named differently per window) only", [jt(J, "desk/a"), jt(J, "desk/b"), jt([d("d1"), t("a")], "a"), jt([t("a"), t("b"), d("d1")], "a")], ["server/p-a", null, null, null]);
  eq("joined: not while one of them is zoomed, nor without a pane", [jt([t("a"), d("d1", null, { zoomed: true })], "a"), jt([{ ...t("a"), zoomed: true }, d("d1")], "a"), joinedTo(J, null, "a")], [null, null, null]);
  const sm = (...ps) => seamless(ps, ps[0]?.tab);
  eq("seamless: an agent and its dock alone in the tab; cards as soon as there is any other pane",
    [sm(t("a"), d("d1")), sm(t("a"), d("d1", "Emulators · a")), sm(t("a"), d("d1"), t("b")), sm(t("a"), d("d1"), t("b"), d("d2")), sm(t("b"), t("c"), t("a"), d("d1", "Emulators · a"), t("e"))], [true, true, false, false, false]);
  eq("block: an agent with its dock and a one-pane tab joined; those two beside another pane, a plain split, no tab, or a layout without the block: main",
    [blockFor(true, [t("a"), d("d1")], t("a").tab), blockFor(true, [t("a")], t("a").tab), blockFor(true, [t("a"), d("d1"), t("b")], t("a").tab), blockFor(true, [t("a"), t("b")], t("a").tab), blockFor(true, undefined, undefined), blockFor(false, [t("a")], t("a").tab)], ["joined", "joined", "main", "main", "main", "main"]);
  eq("block: a one-pane tab keeps the block that shows; the others go by what they hold, whatever shows",
    [...["main", "joined", "board"].map(s => blockFor(true, [t("a")], t("a").tab, s)), blockFor(true, [t("a"), d("d1")], t("a").tab, "main"), blockFor(true, [t("a"), t("b")], t("a").tab, "joined")], ["main", "joined", "joined", "joined", "main"]);
  {
    // Herdr sizes hidden tabs by the block that shows: with other sizes every terminal is resized at each switch.
    const find = (n, id) => n.id === id ? n : (n.children ?? []).map(c => find(c, id)).find(Boolean);
    const L = JSON.parse(readFileSync(new URL("../layouts/nightglass.json", import.meta.url), "utf8"));
    const size = (id) => { const b = find(L, id), p = b.content.pane; return { line: b.border?.width ?? 0, padding: b.padding ?? 0, gap: p.gap ?? 0, paneLine: p.border?.width ?? 0, lone: p.lone, header: p.header.height, at: p.header.position }; };
    eq("block: main and joined give a pane the same size", size("joined"), size("main"));
  }
  eq("seamless: not with a stray dock, no dock, a zoomed pane, no tab",
    [sm(d("d1"), t("a")), sm(t("b"), d("d1", "Emulators · a"), t("a")), sm(t("a"), t("b")), sm(t("a"), d("d1", null, { zoomed: true })), seamless([], null)], [false, false, false, false, false]);
}
eq("self-close: never inside the first 10 s, never on one read",[closeDue(9, 0, 10000), closeDue(9, 5000, 14999), closeDue(1, 0, 60000), closeDue(0, 0, 60000)], [false, false, false, false]);
{
  const dock = { pane: "p9", tab: "tb1" }, other = { pane: "p7", tab: "tb2" };
  eq("self-close: beside another pane it closes only itself", closeCommand(dock, [other, { pane: "p1", tab: "tb1" }, dock]), ["pane.close", { pane: "p9" }]);
  eq("alone in its tab: the tab goes, and Herdr does not ask about a space with nothing in it", closeCommand(dock, [other, dock]), ["tab.close", { id: "tb1", confirmed: true }]);
}
eq("total after a resize: scaled with the dock's width", [rescaleTotal(1000, 400, 500), rescaleTotal(1000, 400, 300), rescaleTotal(1000, 0, 300), rescaleTotal(null, 400, 300)], [1250, 750, 1000, null]);
eq("resize: narrower is right, wider is left", [resizeStep(546, 416), resizeStep(300, 416), resizeStep(415, 416)],
  [{ direction: "right", px: 130 }, { direction: "left", px: 116 }, null]);
eq("resize: corrected by the measured ratio", resizeStep(546, 416, 1.1), { direction: "right", px: 118 });
eq("fold: follows the width something else gave the pane; in between it stays as it was",
  [foldedAt(52, false), foldedAt(78, false), foldedAt(128, false), foldedAt(128, true), foldedAt(180, true), foldedAt(400, true)], [true, true, false, true, false, false]);
eq("fold: a strip that grew with its window (52 to 128) stays folded, its total grows along", (() => {
  const z = { ...newSizer(), total: 660, base: 52, sig: "true|1|2.10" };
  sizerSize(z, 128, 52, 1000, true);
  const f = foldedAt(128, true);
  return [f, sizerSettle(z, 128, 2000, f ? null : "x"), z.total, sizerStep(z, { w: 128, want: 380, hidden: f, sig: "true|1|2.10", shown: true, now: 2100 })];
})(), [true, true, 1625, null]);
{ // another window folds the dock: the total stays, and the dock asks for nothing back; its own unfolding still goes back to the old width
  const z = { ...newSizer(), total: 1000, base: 400, sig: "false|1|2.10" };
  sizerSize(z, 52, 400, 1000, true);
  eq("fold elsewhere: settles with the new state, total kept", [sizerSettle(z, 52, 2000, "true|1|2.10"), z.total, z.base, sizerStep(z, { w: 52, want: 380, hidden: true, sig: "true|1|2.10", shown: true, now: 2100 })], [true, 1000, 52, null]);
  const o = { ...newSizer(), total: 1000, base: 52, sig: "true|1|2.10" };
  sizerSize(o, 500, 52, 1000, true);
  eq("strip dragged open past 40%: accepted", [sizerSettle(o, 500, 2000, "false|1|2.10"), o.total, sizerStep(o, { w: 500, want: 380, hidden: false, sig: "false|1|2.10", shown: true, now: 2100 })], [true, 1250, null]);
  eq("fold elsewhere: the eye here opens it again", sizerStep(z, { w: 52, want: 380, hidden: false, sig: "false|1|2.10", shown: true, now: 3000 }), { direction: "left", px: 328 });
}
eq("press to device px", [toDevice(0, 0, { w: 1080, h: 2400 }), toDevice(0.5, 1.2, { w: 1080, h: 2400 })], [{ x: 0, y: 0 }, { x: 540, y: 2399 }]);

{ // every name a desktop mod file calls that a sibling exports is imported (or defined) there: a re-export binds nothing
  const dir = here + "mods/nightglass/", files = readdirSync(dir).filter(f => f.endsWith(".js"));
  const src = Object.fromEntries(files.map(f => [f, readFileSync(dir + f, "utf8").replace(/\/\/.*$/gm, "")]));
  const names = new Set(files.flatMap(f => [...src[f].matchAll(/^export (?:async )?(?:const|let|function) (\w+)/gm)].map(m => m[1])));
  const missing = [];
  for (const f of files) {
    const s = src[f], bound = new Set([...s.matchAll(/^import \{([^}]*)\} from/gm)].flatMap(m => m[1].split(",").map(x => x.trim().split(" as ").at(-1).trim())));
    for (const n of names) if (!bound.has(n) && new RegExp(`(?<![.\\w])${n}\\(`).test(s) && !new RegExp(`(?:const|let|function) (?:[^;=]*[,{ ])?${n}\\b|^  (?:async )?${n}\\(.*\\{`, "m").test(s)) missing.push(`${f}: ${n}`);
  }
  eq("desktop mod: every sibling function a file calls is imported there", missing, []);
}
console.log(fails ? `\n${fails} failed` : "\nall passed");
process.exit(fails ? 1 : 0);
